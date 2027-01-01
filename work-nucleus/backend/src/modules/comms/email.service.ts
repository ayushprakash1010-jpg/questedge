import { Injectable, Logger } from '@nestjs/common';
import { Resend } from 'resend';
import sgMail = require('@sendgrid/mail');
import {
  deliverEmail,
  EmailDeliveryState,
  isDeliverableEmail,
  maskEmail,
} from '../email/brevo-transport.util';

export interface SendConsentEmailParams {
  toEmail: string;
  candidateName: string;
  recruiterName: string;
  companyName: string;
  mandateTitle: string;
  consentToken: string;
}

/**
 * Escapes unsafe characters for HTML injection prevention (P0-11 / F-13).
 */
function escapeHtml(str: unknown): string {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeLogText(str: unknown): string {
  if (str === null || str === undefined) return '';
  return String(str).replace(/[\r\n\t]+/g, ' ').trim();
}

/**
 * Prevents attackers from injecting URLs, phishing lines, or long messages
 * into emails sent from QuestEdge's verified sender.
 */
function sanitizeGreetingName(raw: unknown, fallback = 'there'): string {
  const cleaned = sanitizeLogText(raw).replace(/\s+/g, ' ');
  if (!cleaned || cleaned.length > 80) return fallback;
  if (
    /https?:|www\.|@|[a-z0-9-]+\.(?:com|in|org|net|io|co|ai|xyz|me|info|biz|app|dev|link|click|site|online)\b/i.test(
      cleaned,
    )
  ) {
    return fallback;
  }
  return cleaned;
}

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);
  private readonly deliveryState: EmailDeliveryState = {
    resend: null,
    sendGridReady: false,
    resendCooldownUntil: 0,
  };
  private confirmationDayKey = '';
  private confirmationDayCount = 0;

  constructor() {
    const resendKey = process.env.RESEND_API_KEY?.trim();
    if (resendKey) {
      this.deliveryState.resend = new Resend(resendKey);
    }
    const sendGridKey = process.env.SENDGRID_API_KEY?.trim();
    if (!this.deliveryState.resend && sendGridKey) {
      sgMail.setApiKey(sendGridKey);
      this.deliveryState.sendGridReady = true;
    }
  }

  private async dispatchEmail(params: {
    fromName: string;
    toEmail: string;
    subject: string;
    text: string;
    html: string;
    label: string;
    onMock: () => void;
  }): Promise<boolean> {
    if (!isDeliverableEmail(params.toEmail)) {
      this.logger.debug(
        `Skipping non-deliverable email recipient: ${maskEmail(params.toEmail)}`,
      );
      return false;
    }
    return deliverEmail(
      {
        label: params.label,
        fromDisplayName: params.fromName,
        toEmail: params.toEmail,
        subject: params.subject,
        text: params.text,
        html: params.html,
        onMock: params.onMock,
      },
      this.deliveryState,
      this.logger,
    );
  }

  private getFrontendUrl(): string {
    const frontendUrl = process.env.FRONTEND_URL;
    if (!frontendUrl) {
      if (process.env.NODE_ENV === 'production') {
        this.logger.warn('FRONTEND_URL env var is not set in production! Defaulting to https://questedge.in');
        return 'https://questedge.in';
      }
      return 'http://localhost:3000';
    }
    return frontendUrl.replace(/\/+$/, '');
  }

  async sendConsentRequest(params: SendConsentEmailParams): Promise<boolean> {
    const frontendUrl = this.getFrontendUrl();
    const safeToken = encodeURIComponent(params.consentToken);
    const consentLink = `${frontendUrl}/consent/${safeToken}`;

    const cleanCandidate = sanitizeGreetingName(params.candidateName, 'there');
    const cleanRecruiter = sanitizeGreetingName(params.recruiterName, 'A talent scout');
    const safeCandidate = escapeHtml(cleanCandidate);
    const safeRecruiter = escapeHtml(cleanRecruiter);
    const safeCompany = escapeHtml(params.companyName);
    const safeMandate = escapeHtml(params.mandateTitle);

    return this.dispatchEmail({
      fromName: 'QuestEdge Referral',
      toEmail: params.toEmail,
      subject: `${cleanRecruiter} referred you for ${sanitizeLogText(params.mandateTitle)} at ${sanitizeLogText(params.companyName)}`,
      text: `Hi ${cleanCandidate},\n\n${cleanRecruiter} thinks you would be a great fit for the ${sanitizeLogText(params.mandateTitle)} role at ${sanitizeLogText(params.companyName)}.\n\nPlease review and accept the referral representation to proceed:\n${consentLink}\n\nIf you did not expect this referral, you can safely ignore this email.\n\n— QuestEdge Platform`,
      html: `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; line-height: 1.6; color: #1e293b;">
            <div style="padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px; background-color: #ffffff;">
              <h2 style="color: #0f172a; margin-top: 0;">You've been referred!</h2>
              <p>Hi ${safeCandidate},</p>
              <p><strong>${safeRecruiter}</strong> thinks you'd be a great fit for the <strong>${safeMandate}</strong> role at <strong>${safeCompany}</strong>.</p>
              <p>Please review and accept the referral representation to proceed:</p>
              <div style="margin: 28px 0;">
                <a href="${consentLink}" style="display: inline-block; padding: 12px 24px; background-color: #4f46e5; color: #ffffff; text-decoration: none; border-radius: 8px; font-weight: bold; font-size: 14px;">Review & Accept Referral</a>
              </div>
              <p style="font-size: 13px; color: #64748b; margin-top: 24px; border-top: 1px solid #f1f5f9; padding-top: 16px;">
                This email was sent via QuestEdge Verified Candidate Representation. If you did not expect this referral, you can safely ignore this email.
              </p>
            </div>
          </div>
        `,
      label: 'EMAIL',
      onMock: () => {
        this.logger.log('----------------------------------------------------');
        this.logger.log(`📧 MOCK EMAIL SENT TO: ${maskEmail(params.toEmail)}`);
        this.logger.log(
          `Subject: ${cleanRecruiter} referred you for ${sanitizeLogText(params.mandateTitle)} at ${sanitizeLogText(params.companyName)}`,
        );
        const maskedToken = params.consentToken ? `${params.consentToken.slice(0, 6)}...[REDACTED]` : '[NONE]';
        this.logger.log(`🔗 ${frontendUrl}/consent/${maskedToken}`);
        this.logger.log('----------------------------------------------------');
      },
    });
  }

  async sendReferralStatusUpdate(params: {
    toEmail: string;
    recruiterName: string;
    candidateName: string;
    mandateTitle: string;
    newStatus: string;
  }): Promise<boolean> {
    const cleanRecruiter = sanitizeGreetingName(params.recruiterName, 'there');
    const cleanCandidate = sanitizeGreetingName(params.candidateName, 'Candidate');
    const safeCandidate = escapeHtml(cleanCandidate);
    const safeRecruiter = escapeHtml(cleanRecruiter);
    const safeMandate = escapeHtml(params.mandateTitle);
    const safeStatus = escapeHtml(params.newStatus);

    return this.dispatchEmail({
      fromName: 'QuestEdge Updates',
      toEmail: params.toEmail,
      subject: `Update on your referral for ${cleanCandidate}`,
      text: `Hi ${cleanRecruiter},\n\nThe status of your referral ${cleanCandidate} for the ${sanitizeLogText(params.mandateTitle)} role has changed to: ${sanitizeLogText(params.newStatus)}.\n\n— QuestEdge Platform`,
      html: `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; line-height: 1.6; color: #1e293b;">
            <div style="padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px; background-color: #ffffff;">
              <h2 style="color: #0f172a; margin-top: 0;">Referral Status Update</h2>
              <p>Hi ${safeRecruiter},</p>
              <p>The status of your referral <strong>${safeCandidate}</strong> for the <strong>${safeMandate}</strong> role has changed to: <strong>${safeStatus}</strong>.</p>
              <p style="font-size: 13px; color: #64748b; margin-top: 24px; border-top: 1px solid #f1f5f9; padding-top: 16px;">
                QuestEdge Platform Notification
              </p>
            </div>
          </div>
        `,
      label: 'STATUS EMAIL',
      onMock: () => {
        this.logger.log(`📧 MOCK STATUS EMAIL SENT TO: ${maskEmail(params.toEmail)} (${safeStatus})`);
      },
    });
  }

  async sendCandidateStatusCheckEmail(params: {
    toEmail: string;
    candidateName: string;
    companyName: string;
    mandateTitle: string;
    checkToken: string;
  }): Promise<boolean> {
    const frontendUrl = this.getFrontendUrl();
    const safeToken = encodeURIComponent(params.checkToken);
    const checkLink = `${frontendUrl}/status-check/${safeToken}`;

    const cleanCandidate = sanitizeGreetingName(params.candidateName, 'there');
    const safeCandidate = escapeHtml(cleanCandidate);
    const safeCompany = escapeHtml(params.companyName);
    const safeMandate = escapeHtml(params.mandateTitle);

    return this.dispatchEmail({
      fromName: 'QuestEdge',
      toEmail: params.toEmail,
      subject: `Quick update on your application for ${sanitizeLogText(params.mandateTitle)}`,
      text: `Hi ${cleanCandidate},\n\nWe'd like to know the status of your application for the ${sanitizeLogText(params.mandateTitle)} role at ${sanitizeLogText(params.companyName)}.\n\nHave you received an offer or been hired? Please let us know:\n${checkLink}\n\nThis helps us ensure talent scouts are properly rewarded for connecting you with this opportunity.\n\n— QuestEdge Platform`,
      html: `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; line-height: 1.6; color: #1e293b;">
            <div style="padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px; background-color: #ffffff;">
              <h2 style="color: #0f172a; margin-top: 0;">Application Status Check</h2>
              <p>Hi ${safeCandidate},</p>
              <p>We'd like to know the status of your application for the <strong>${safeMandate}</strong> role at <strong>${safeCompany}</strong>.</p>
              <p>Have you received an offer or been hired? Please let us know — it only takes a moment.</p>
              <div style="margin: 28px 0;">
                <a href="${checkLink}" style="display: inline-block; padding: 12px 24px; background-color: #4f46e5; color: #ffffff; text-decoration: none; border-radius: 8px; font-weight: bold; font-size: 14px;">Update Your Status</a>
              </div>
              <p style="font-size: 13px; color: #64748b; margin-top: 24px; border-top: 1px solid #f1f5f9; padding-top: 16px;">
                This helps us ensure talent scouts are properly rewarded for connecting you with this opportunity.
              </p>
            </div>
          </div>
        `,
      label: 'STATUS CHECK EMAIL',
      onMock: () => {
        const maskedToken = params.checkToken ? `${params.checkToken.slice(0, 6)}...[REDACTED]` : '[NONE]';
        this.logger.log(`📧 MOCK STATUS CHECK EMAIL SENT TO: ${maskEmail(params.toEmail)} (${frontendUrl}/status-check/${maskedToken})`);
      },
    });
  }

  /**
   * `confirmToken` is set when a guest used the email of an existing account. The email then asks
   * its owner to confirm the application before it is added to their account.
   */
  async sendApplicationConfirmation(params: {
    toEmail: string;
    candidateName: string;
    companyName: string;
    mandateTitle: string;
    confirmToken?: string;
  }): Promise<boolean> {
    // M6: cap public application confirmation emails per UTC day so scripts cannot drain OTP/consent quota
    const rawCap = process.env.GUEST_CONFIRM_DAILY_CAP?.trim();
    const parsedCap = rawCap !== undefined && rawCap !== '' ? Number(rawCap) : NaN;
    const dailyCap =
      Number.isFinite(parsedCap) && parsedCap >= 0 ? Math.floor(parsedCap) : 60;
    const todayKey = new Date().toISOString().slice(0, 10);
    if (this.confirmationDayKey !== todayKey) {
      this.confirmationDayKey = todayKey;
      this.confirmationDayCount = 0;
    }
    if (this.confirmationDayCount >= dailyCap) {
      this.logger.warn(
        `Daily application confirmation email cap (${dailyCap}) reached; skipping confirmation for ${maskEmail(params.toEmail)} to preserve OTP/consent quota.`,
      );
      return false;
    }
    this.confirmationDayCount += 1;

    const frontendUrl = this.getFrontendUrl();
    const trackLink = `${frontendUrl}/auth/login?returnTo=${encodeURIComponent('/candidate/applications')}`;

    const greetingName = sanitizeGreetingName(params.candidateName);
    const safeCandidate = escapeHtml(greetingName);
    const safeCompany = escapeHtml(params.companyName || 'the hiring team');
    const safeMandate = escapeHtml(params.mandateTitle || 'this role');
    const logMandate = sanitizeLogText(params.mandateTitle || 'this role');
    const logCompany = sanitizeLogText(params.companyName || 'the hiring team');

    if (params.confirmToken) {
      const confirmLink = `${frontendUrl}/confirm-application/${encodeURIComponent(params.confirmToken)}`;
      return this.dispatchEmail({
        fromName: 'QuestEdge Careers',
        toEmail: params.toEmail,
        subject: `Confirm your application: ${logMandate} at ${logCompany}`,
        text: `Hi ${greetingName},\n\nWe received an application for the ${logMandate} role at ${logCompany} with this email address, and shared it with the hiring team.\n\nThis address already has a QuestEdge profile. If you sent the application, confirm it to add it to your profile:\n${confirmLink}\n\nThe link works for 7 days. If you didn't apply, ignore this email and nothing will be added to your profile.\n\n— QuestEdge`,
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; line-height: 1.6; color: #1e293b;">
            <div style="padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px; background-color: #ffffff;">
              <h2 style="color: #064e3b; margin-top: 0;">Did you send this application?</h2>
              <p>Hi ${safeCandidate},</p>
              <p>We received an application for the <strong>${safeMandate}</strong> role at <strong>${safeCompany}</strong> with this email address, and shared it with the hiring team.</p>
              <p>This address already has a QuestEdge profile. If you sent the application, confirm it to add it to your profile.</p>
              <div style="margin: 24px 0;">
                <a href="${confirmLink}" style="display: inline-block; padding: 12px 22px; background-color: #047857; color: #ffffff; text-decoration: none; border-radius: 8px; font-weight: bold; font-size: 14px;">Confirm my application</a>
              </div>
              <p style="font-size: 12px; color: #64748b; margin-top: 24px; border-top: 1px solid #f1f5f9; padding-top: 14px;">
                The link works for 7 days. If you didn&apos;t apply, ignore this email and nothing will be added to your profile. — QuestEdge
              </p>
            </div>
          </div>
        `,
        label: 'APPLICATION CONFIRMATION',
        onMock: () => {
          this.logger.log(
            `📧 MOCK APPLICATION CONFIRMATION SENT TO: ${maskEmail(params.toEmail)} (${logMandate} at ${logCompany}, link ${params.confirmToken!.slice(0, 6)}...[REDACTED])`,
          );
        },
      });
    }

    return this.dispatchEmail({
      fromName: 'QuestEdge Careers',
      toEmail: params.toEmail,
      subject: `Application received: ${logMandate} at ${logCompany}`,
      text: `Hi ${greetingName},\n\nThank you for applying for the ${logMandate} role at ${logCompany}. We have received your application and shared it with the hiring team.\n\nNo account is required for your application to be reviewed. Want to track your application status anytime? Create a free account or sign in using this email address:\n${trackLink}\n\n— QuestEdge`,
      html: `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; line-height: 1.6; color: #1e293b;">
            <div style="padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px; background-color: #ffffff;">
              <h2 style="color: #064e3b; margin-top: 0;">Application received!</h2>
              <p>Hi ${safeCandidate},</p>
              <p>Thank you for applying for the <strong>${safeMandate}</strong> role at <strong>${safeCompany}</strong>. We&apos;ve received your application and shared it directly with the hiring team.</p>
              <p style="font-size: 13px; color: #475569;">No account is needed for your application to be reviewed — the team will reach out if shortlisted.</p>
              <div style="margin: 24px 0;">
                <a href="${trackLink}" style="display: inline-block; padding: 12px 22px; background-color: #047857; color: #ffffff; text-decoration: none; border-radius: 8px; font-weight: bold; font-size: 14px;">Create account to track your application</a>
              </div>
              <p style="font-size: 12px; color: #64748b; margin-top: 24px; border-top: 1px solid #f1f5f9; padding-top: 14px;">
                Sign in with this same email address to see your status automatically. If you didn&apos;t apply for this role, you can safely ignore this email. — QuestEdge
              </p>
            </div>
          </div>
        `,
      label: 'APPLICATION CONFIRMATION',
      onMock: () => {
        this.logger.log(`📧 MOCK APPLICATION CONFIRMATION SENT TO: ${maskEmail(params.toEmail)} (${logMandate} at ${logCompany})`);
      },
    });
  }

  async sendReferralWithdrawn(params: {
    toEmail: string;
    candidateName: string;
    recruiterName: string;
    companyName: string;
    mandateTitle: string;
  }): Promise<boolean> {
    const cleanCandidate = sanitizeGreetingName(params.candidateName, 'there');
    const cleanRecruiter = sanitizeGreetingName(params.recruiterName, 'A talent scout');
    const safeCandidate = escapeHtml(cleanCandidate);
    const safeRecruiter = escapeHtml(cleanRecruiter);
    const safeCompany = escapeHtml(params.companyName || 'the company');
    const safeMandate = escapeHtml(params.mandateTitle || 'the role');
    const logMandate = sanitizeLogText(params.mandateTitle || 'the role');
    const logCompany = sanitizeLogText(params.companyName || 'the company');

    return this.dispatchEmail({
      fromName: 'QuestEdge Updates',
      toEmail: params.toEmail,
      subject: `Referral withdrawn: ${logMandate} at ${logCompany}`,
      text: `Hi ${cleanCandidate},\n\n${cleanRecruiter} has withdrawn the pending referral request for ${logMandate} at ${logCompany}. No action is needed from you, and the earlier consent link is no longer active.\n\n— QuestEdge`,
      html: `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; line-height: 1.6; color: #1e293b;">
            <div style="padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px; background-color: #ffffff;">
              <h2 style="color: #0f172a; margin-top: 0;">Referral request withdrawn</h2>
              <p>Hi ${safeCandidate},</p>
              <p><strong>${safeRecruiter}</strong> has withdrawn the pending referral request for the <strong>${safeMandate}</strong> role at <strong>${safeCompany}</strong>.</p>
              <p>No action is needed from you, and the earlier consent link is no longer active.</p>
              <p style="font-size: 13px; color: #64748b; margin-top: 24px; border-top: 1px solid #f1f5f9; padding-top: 16px;">
                QuestEdge Platform Notification
              </p>
            </div>
          </div>
        `,
      label: 'REFERRAL WITHDRAWN EMAIL',
      onMock: () => {
        this.logger.log(
          `📧 MOCK REFERRAL WITHDRAWN EMAIL TO: ${maskEmail(params.toEmail)} (${logMandate} at ${logCompany})`,
        );
      },
    });
  }
}

import { Injectable, Logger } from '@nestjs/common';
import { Resend } from 'resend';
import * as sgMail from '@sendgrid/mail';
import {
  isResendQuotaExceeded,
  RESEND_QUOTA_COOLDOWN_MS,
  sendViaBrevo,
  shouldFailoverFromResend,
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

function formatFromHeader(displayName: string, rawFrom: string): string {
  const trimmed = rawFrom.trim();
  if (trimmed.includes('<')) return trimmed;
  return `"${displayName}" <${trimmed}>`;
}

/**
 * Prevents public-form attackers from injecting URLs, phishing lines, or long messages
 * into confirmation emails sent from QuestEdge's verified sender.
 */
function sanitizeGreetingName(raw: unknown): string {
  const cleaned = sanitizeLogText(raw).replace(/\s+/g, ' ');
  if (!cleaned || cleaned.length > 80) return 'there';
  if (
    /https?:|www\.|@|[a-z0-9-]+\.(?:com|in|org|net|io|co|ai|xyz|me|info|biz|app|dev|link|click|site|online)\b/i.test(
      cleaned,
    )
  ) {
    return 'there';
  }
  return cleaned;
}

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);
  private resend: Resend | null = null;
  private sendGridReady = false;
  private resendCooldownUntil = 0;

  constructor() {
    const resendKey = process.env.RESEND_API_KEY?.trim();
    if (resendKey) {
      this.resend = new Resend(resendKey);
    }
    const sendGridKey = process.env.SENDGRID_API_KEY?.trim();
    if (!this.resend && sendGridKey) {
      sgMail.setApiKey(sendGridKey);
      this.sendGridReady = true;
    }
  }

  private isDeliverableEmail(email?: string | null): boolean {
    if (typeof email !== 'string') return false;
    const trimmed = email.trim().toLowerCase();
    return (
      trimmed.includes('@') &&
      !trimmed.endsWith('@placeholder.com') &&
      !trimmed.endsWith('@questedge.internal')
    );
  }

  private async dispatchEmail(params: {
    fromName: string;
    toEmail: string;
    subject: string;
    text: string;
    html: string;
    label: string;
    onMock: () => void;
  }): Promise<void> {
    if (!this.isDeliverableEmail(params.toEmail)) {
      this.logger.debug(
        `Skipping non-deliverable email recipient: ${sanitizeLogText(params.toEmail)}`,
      );
      return;
    }
    const safeTo = sanitizeLogText(params.toEmail);
    const resendKey = process.env.RESEND_API_KEY?.trim();
    const brevoKey = process.env.BREVO_API_KEY?.trim();
    const rawFrom =
      process.env.RESEND_FROM_EMAIL?.trim() ||
      process.env.BREVO_FROM_EMAIL?.trim() ||
      process.env.SENDGRID_FROM_EMAIL?.trim() ||
      'noreply@questedge.in';

    if (resendKey && Date.now() >= this.resendCooldownUntil) {
      if (!this.resend) {
        this.resend = new Resend(resendKey);
      }
      const from = formatFromHeader(params.fromName, rawFrom);
      let failoverToBrevo = false;
      try {
        const { data, error } = await this.resend.emails.send({
          from,
          to: [params.toEmail],
          subject: params.subject,
          text: params.text,
          html: params.html,
        });
        if (!error) {
          this.logger.log(
            `📧 RESEND ${params.label} SENT TO: ${safeTo} (ID: ${data?.id || 'ok'})`,
          );
          return;
        }

        if (isResendQuotaExceeded(error)) {
          this.resendCooldownUntil = Date.now() + RESEND_QUOTA_COOLDOWN_MS;
        }
        if (brevoKey && shouldFailoverFromResend(error)) {
          this.logger.warn(
            `Resend ${params.label.toLowerCase()} failed for ${safeTo} (${error.message}); failing over to Brevo.`,
          );
          failoverToBrevo = true;
        } else {
          this.logger.error(
            `Failed to send ${params.label.toLowerCase()} via Resend to ${safeTo}: ${error.message}`,
          );
        }
      } catch (error: any) {
        if (isResendQuotaExceeded(error)) {
          this.resendCooldownUntil = Date.now() + RESEND_QUOTA_COOLDOWN_MS;
        }
        if (brevoKey && shouldFailoverFromResend(error)) {
          this.logger.warn(
            `Resend ${params.label.toLowerCase()} threw for ${safeTo} (${error?.message || error}); failing over to Brevo.`,
          );
          failoverToBrevo = true;
        } else {
          this.logger.error(
            `Exception sending ${params.label.toLowerCase()} via Resend to ${safeTo}: ${error?.message || error}`,
          );
        }
      }
      if (!failoverToBrevo) {
        return;
      }
    }

    if (brevoKey) {
      const brevoFrom =
        process.env.BREVO_FROM_EMAIL?.trim() ||
        process.env.RESEND_FROM_EMAIL?.trim() ||
        process.env.SENDGRID_FROM_EMAIL?.trim() ||
        'noreply@questedge.in';
      const result = await sendViaBrevo({
        apiKey: brevoKey,
        fromRaw: brevoFrom,
        fromDisplayName: params.fromName,
        toEmail: params.toEmail,
        subject: params.subject,
        text: params.text,
        html: params.html,
      });
      if (result.ok) {
        this.logger.log(
          `📧 BREVO ${params.label} SENT TO: ${safeTo} (ID: ${result.messageId || 'ok'})`,
        );
      } else {
        this.logger.error(
          `Failed to send ${params.label.toLowerCase()} via Brevo to ${safeTo}: ${result.error}`,
        );
      }
      return;
    }

    const sendGridKey = process.env.SENDGRID_API_KEY?.trim();
    const fromEmail = process.env.SENDGRID_FROM_EMAIL?.trim();
    if (!sendGridKey || !fromEmail) {
      params.onMock();
      return;
    }

    if (!this.sendGridReady) {
      sgMail.setApiKey(sendGridKey);
      this.sendGridReady = true;
    }

    try {
      await sgMail.send({
        from: formatFromHeader(params.fromName, fromEmail),
        to: params.toEmail,
        subject: params.subject,
        text: params.text,
        html: params.html,
      });
      this.logger.log(`📧 SENDGRID ${params.label} SENT TO: ${safeTo}`);
    } catch (error: any) {
      this.logger.error(
        `Failed to send ${params.label.toLowerCase()} to ${safeTo}`,
      );
      if (error?.response) {
        this.logger.error(error.response.body);
      }
    }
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

  async sendConsentRequest(params: SendConsentEmailParams): Promise<void> {
    const frontendUrl = this.getFrontendUrl();
    const safeToken = encodeURIComponent(params.consentToken);
    const consentLink = `${frontendUrl}/consent/${safeToken}`;

    // Escaped values for safe HTML rendering
    const safeCandidate = escapeHtml(params.candidateName);
    const safeRecruiter = escapeHtml(params.recruiterName);
    const safeCompany = escapeHtml(params.companyName);
    const safeMandate = escapeHtml(params.mandateTitle);

    await this.dispatchEmail({
      fromName: 'QuestEdge Referral',
      toEmail: params.toEmail,
      subject: `${params.recruiterName} referred you for ${params.mandateTitle} at ${params.companyName}`,
      text: `Hi ${params.candidateName},\n\n${params.recruiterName} thinks you would be a great fit for the ${params.mandateTitle} role at ${params.companyName}.\n\nPlease review and accept the referral representation to proceed:\n${consentLink}\n\nIf you did not expect this referral, you can safely ignore this email.\n\n— QuestEdge Platform`,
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
        this.logger.log(`📧 MOCK EMAIL SENT TO: ${sanitizeLogText(params.toEmail)}`);
        this.logger.log(
          `Subject: ${sanitizeLogText(params.recruiterName)} referred you for ${sanitizeLogText(params.mandateTitle)} at ${sanitizeLogText(params.companyName)}`,
        );
        this.logger.log(`Hi ${safeCandidate},`);
        this.logger.log(
          `${safeRecruiter} thinks you'd be a great fit for the ${safeMandate} role at ${safeCompany}.`,
        );
        this.logger.log(`Please review and accept the referral to proceed:`);
        // P0-11: Redact raw token in logs to prevent token leakage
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
  }): Promise<void> {
    const safeCandidate = escapeHtml(params.candidateName);
    const safeRecruiter = escapeHtml(params.recruiterName);
    const safeMandate = escapeHtml(params.mandateTitle);
    const safeStatus = escapeHtml(params.newStatus);

    await this.dispatchEmail({
      fromName: 'QuestEdge Updates',
      toEmail: params.toEmail,
      subject: `Update on your referral for ${params.candidateName}`,
      text: `Hi ${params.recruiterName},\n\nThe status of your referral ${params.candidateName} for the ${params.mandateTitle} role has changed to: ${params.newStatus}.\n\n— QuestEdge Platform`,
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
        this.logger.log('----------------------------------------------------');
        this.logger.log(`📧 MOCK STATUS EMAIL SENT TO: ${sanitizeLogText(params.toEmail)}`);
        this.logger.log(
          `Subject: Update on your referral for ${sanitizeLogText(params.candidateName)}`,
        );
        this.logger.log(`Hi ${safeRecruiter},`);
        this.logger.log(
          `The status of your referral ${safeCandidate} for the ${safeMandate} role has changed to: ${safeStatus}.`,
        );
        this.logger.log('----------------------------------------------------');
      },
    });
  }

  async sendCandidateStatusCheckEmail(params: {
    toEmail: string;
    candidateName: string;
    companyName: string;
    mandateTitle: string;
    checkToken: string;
  }): Promise<void> {
    const frontendUrl = this.getFrontendUrl();
    const safeToken = encodeURIComponent(params.checkToken);
    const checkLink = `${frontendUrl}/status-check/${safeToken}`;

    const safeCandidate = escapeHtml(params.candidateName);
    const safeCompany = escapeHtml(params.companyName);
    const safeMandate = escapeHtml(params.mandateTitle);

    await this.dispatchEmail({
      fromName: 'QuestEdge',
      toEmail: params.toEmail,
      subject: `Quick update on your application for ${params.mandateTitle}`,
      text: `Hi ${params.candidateName},\n\nWe'd like to know the status of your application for the ${params.mandateTitle} role at ${params.companyName}.\n\nHave you received an offer or been hired? Please let us know:\n${checkLink}\n\nThis helps us ensure recruiters are properly rewarded for connecting you with this opportunity.\n\n— QuestEdge Platform`,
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
                This helps us ensure recruiters are properly rewarded for connecting you with this opportunity.
              </p>
            </div>
          </div>
        `,
      label: 'STATUS CHECK EMAIL',
      onMock: () => {
        this.logger.log('----------------------------------------------------');
        this.logger.log(`📧 MOCK STATUS CHECK EMAIL SENT TO: ${sanitizeLogText(params.toEmail)}`);
        this.logger.log(
          `Subject: Quick update on your application for ${sanitizeLogText(params.mandateTitle)}`,
        );
        this.logger.log(`Hi ${safeCandidate},`);
        this.logger.log(
          `We'd like to know the status of your application for ${safeMandate} at ${safeCompany}.`,
        );
        const maskedToken = params.checkToken ? `${params.checkToken.slice(0, 6)}...[REDACTED]` : '[NONE]';
        this.logger.log(`🔗 ${frontendUrl}/status-check/${maskedToken}`);
        this.logger.log('----------------------------------------------------');
      },
    });
  }

  async sendApplicationConfirmation(params: {
    toEmail: string;
    candidateName: string;
    companyName: string;
    mandateTitle: string;
  }): Promise<void> {
    const frontendUrl = this.getFrontendUrl();
    const trackLink = `${frontendUrl}/auth/login?returnTo=${encodeURIComponent('/candidate/applications')}`;

    const greetingName = sanitizeGreetingName(params.candidateName);
    const safeCandidate = escapeHtml(greetingName);
    const safeCompany = escapeHtml(params.companyName || 'the hiring team');
    const safeMandate = escapeHtml(params.mandateTitle || 'this role');
    const logMandate = sanitizeLogText(params.mandateTitle || 'this role');
    const logCompany = sanitizeLogText(params.companyName || 'the hiring team');

    await this.dispatchEmail({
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
        this.logger.log('----------------------------------------------------');
        this.logger.log(`📧 MOCK APPLICATION CONFIRMATION SENT TO: ${sanitizeLogText(params.toEmail)}`);
        this.logger.log(
          `Subject: Application received: ${logMandate} at ${logCompany}`,
        );
        this.logger.log(`Hi ${greetingName}, we received your application for ${logMandate} at ${logCompany}.`);
        this.logger.log(`Optional tracking link: ${trackLink}`);
        this.logger.log('----------------------------------------------------');
      },
    });
  }

  async sendReferralWithdrawn(params: {
    toEmail: string;
    candidateName: string;
    recruiterName: string;
    companyName: string;
    mandateTitle: string;
  }): Promise<void> {
    const safeCandidate = escapeHtml(params.candidateName || 'there');
    const safeRecruiter = escapeHtml(params.recruiterName || 'A talent scout');
    const safeCompany = escapeHtml(params.companyName || 'the company');
    const safeMandate = escapeHtml(params.mandateTitle || 'the role');
    const logMandate = sanitizeLogText(params.mandateTitle || 'the role');
    const logCompany = sanitizeLogText(params.companyName || 'the company');

    await this.dispatchEmail({
      fromName: 'QuestEdge Updates',
      toEmail: params.toEmail,
      subject: `Referral withdrawn: ${logMandate} at ${logCompany}`,
      text: `Hi ${sanitizeLogText(params.candidateName || 'there')},\n\n${sanitizeLogText(params.recruiterName || 'A talent scout')} has withdrawn the pending referral request for ${logMandate} at ${logCompany}. No action is needed from you, and the earlier consent link is no longer active.\n\n— QuestEdge`,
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
          `📧 MOCK REFERRAL WITHDRAWN EMAIL TO: ${sanitizeLogText(params.toEmail)} (${logMandate} at ${logCompany})`,
        );
      },
    });
  }
}

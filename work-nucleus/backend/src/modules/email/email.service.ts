import { Injectable, Logger } from '@nestjs/common';
import { Resend } from 'resend';
import sgMail = require('@sendgrid/mail');
import {
  isResendQuotaExceeded,
  RESEND_QUOTA_COOLDOWN_MS,
  sendViaBrevo,
  shouldFailoverFromResend,
} from './brevo-transport.util';

function escapeHtml(str: unknown): string {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function isDeliverableEmail(email?: string | null): email is string {
  if (typeof email !== 'string') return false;
  const trimmed = email.trim().toLowerCase();
  return (
    trimmed.includes('@') &&
    !trimmed.endsWith('@placeholder.com') &&
    !trimmed.endsWith('@questedge.internal')
  );
}

function sanitizeUrl(url?: string): string | null {
  if (!url) return null;
  if (url.startsWith('/') && !url.startsWith('//')) {
    const envBase = (process.env.FRONTEND_URL || '').trim().replace(/\/+$/, '');
    const baseUrl =
      envBase ||
      (process.env.NODE_ENV === 'production' ? 'https://questedge.in' : '');
    return baseUrl ? encodeURI(`${baseUrl}${url}`) : null;
  }
  if (url.startsWith('http://') || url.startsWith('https://')) {
    return encodeURI(url);
  }
  return null;
}

@Injectable()
export class EmailService {
  private resend: Resend | null = null;
  private sendGridReady = false;
  private resendCooldownUntil = 0;
  private readonly logger = new Logger(EmailService.name);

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

  async sendEmail(
    to: string,
    subject: string,
    html: string,
    options?: { replyTo?: string },
  ) {
    if (!isDeliverableEmail(to)) {
      this.logger.debug(`Skipping non-deliverable email recipient: ${to}`);
      return;
    }
    const fromAddress =
      process.env.RESEND_FROM_EMAIL?.trim() ||
      process.env.BREVO_FROM_EMAIL?.trim() ||
      process.env.SENDGRID_FROM_EMAIL?.trim() ||
      'QuestEdge <noreply@questedge.in>';
    const replyTo = options?.replyTo?.trim();

    const resendKey = process.env.RESEND_API_KEY?.trim();
    const brevoKey = process.env.BREVO_API_KEY?.trim();

    if (resendKey && Date.now() >= this.resendCooldownUntil) {
      if (!this.resend) {
        this.resend = new Resend(resendKey);
      }
      let failoverToBrevo = false;
      try {
        const { data, error } = await this.resend.emails.send({
          from: fromAddress,
          to: [to],
          subject,
          html,
          ...(replyTo ? { replyTo } : {}),
        });
        if (!error) {
          this.logger.log(`Email sent via Resend to ${to} (ID: ${data?.id})`);
          return;
        }

        if (isResendQuotaExceeded(error)) {
          this.resendCooldownUntil = Date.now() + RESEND_QUOTA_COOLDOWN_MS;
        }
        if (brevoKey && shouldFailoverFromResend(error)) {
          this.logger.warn(
            `Resend send failed for ${to} (${error.message}); failing over to Brevo.`,
          );
          failoverToBrevo = true;
        } else {
          this.logger.error(
            `Failed to send email via Resend to ${to}: ${error.message}`,
          );
        }
      } catch (err: any) {
        if (isResendQuotaExceeded(err)) {
          this.resendCooldownUntil = Date.now() + RESEND_QUOTA_COOLDOWN_MS;
        }
        if (brevoKey && shouldFailoverFromResend(err)) {
          this.logger.warn(
            `Resend send threw for ${to} (${err?.message || err}); failing over to Brevo.`,
          );
          failoverToBrevo = true;
        } else {
          this.logger.error(`Exception sending email via Resend: ${err.message}`);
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
        'QuestEdge <noreply@questedge.in>';
      const result = await sendViaBrevo({
        apiKey: brevoKey,
        fromRaw: brevoFrom,
        fromDisplayName: 'QuestEdge',
        toEmail: to,
        subject,
        html,
        replyTo,
      });
      if (result.ok) {
        this.logger.log(
          `Email sent via Brevo to ${to} (ID: ${result.messageId || 'ok'})`,
        );
      } else {
        this.logger.error(
          `Failed to send email via Brevo to ${to}: ${result.error}`,
        );
      }
      return;
    }

    const sendGridKey = process.env.SENDGRID_API_KEY?.trim();
    if (sendGridKey) {
      if (!this.sendGridReady) {
        sgMail.setApiKey(sendGridKey);
        this.sendGridReady = true;
      }
      try {
        await sgMail.send({
          to,
          from: fromAddress,
          subject,
          html,
          ...(replyTo ? { replyTo } : {}),
        });
        this.logger.log(`Email sent via SendGrid to ${to}`);
      } catch (err: any) {
        const detail = err?.response?.body
          ? JSON.stringify(err.response.body)
          : err.message;
        this.logger.error(`Failed to send email via SendGrid to ${to}: ${detail}`);
      }
      return;
    }

    this.logger.log(`[MOCK EMAIL to ${to}] Subject: ${subject}`);
  }

  async sendNotificationEmail(
    to: string,
    title: string,
    body: string,
    actionUrl?: string,
  ) {
    const safeTitle = escapeHtml(title);
    const safeBody = escapeHtml(body);
    const safeActionUrl = sanitizeUrl(actionUrl);

    const html = `
      <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 8px;">
        <h2 style="color: #0f172a; margin-top: 0;">${safeTitle}</h2>
        <p style="color: #475569; font-size: 16px; line-height: 1.5;">${safeBody}</p>
        ${
          safeActionUrl
            ? `<div style="margin-top: 30px;">
                 <a href="${safeActionUrl}" style="background-color: #4f46e5; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; font-weight: 600;">View Details</a>
               </div>`
            : ''
        }
        <div style="margin-top: 40px; padding-top: 20px; border-top: 1px solid #e2e8f0; color: #94a3b8; font-size: 12px;">
          <p>QuestEdge — The Referral-Based Hiring Marketplace</p>
        </div>
      </div>
    `;
    return this.sendEmail(to, title, html);
  }
}

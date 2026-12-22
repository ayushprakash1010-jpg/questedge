import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Resend } from 'resend';
import sgMail = require('@sendgrid/mail');
import {
  BREVO_KEEPALIVE_INTERVAL_MS,
  deliverEmail,
  EmailDeliveryState,
  isDeliverableEmail,
  pingBrevoKeepAlive,
} from './brevo-transport.util';

export { isDeliverableEmail };

function escapeHtml(str: unknown): string {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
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
export class EmailService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(EmailService.name);
  private readonly deliveryState: EmailDeliveryState = {
    resend: null,
    sendGridReady: false,
    resendCooldownUntil: 0,
  };
  private keepAliveTimer: ReturnType<typeof setInterval> | null = null;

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

  onModuleInit() {
    if (
      process.env.NODE_ENV === 'production' &&
      process.env.BREVO_API_KEY?.trim()
    ) {
      void pingBrevoKeepAlive(this.logger);
      this.keepAliveTimer = setInterval(() => {
        void pingBrevoKeepAlive(this.logger);
      }, BREVO_KEEPALIVE_INTERVAL_MS);
      if (typeof this.keepAliveTimer.unref === 'function') {
        this.keepAliveTimer.unref();
      }
    }
  }

  onModuleDestroy() {
    if (this.keepAliveTimer) {
      clearInterval(this.keepAliveTimer);
      this.keepAliveTimer = null;
    }
  }

  async sendEmail(
    to: string,
    subject: string,
    html: string,
    options?: { replyTo?: string },
  ): Promise<boolean> {
    return deliverEmail(
      {
        label: 'EMAIL',
        fromDisplayName: 'QuestEdge',
        toEmail: to,
        subject,
        html,
        replyTo: options?.replyTo,
      },
      this.deliveryState,
      this.logger,
    );
  }

  async sendNotificationEmail(
    to: string,
    title: string,
    body: string,
    actionUrl?: string,
  ): Promise<boolean> {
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

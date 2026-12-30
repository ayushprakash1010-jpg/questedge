import type { Logger } from '@nestjs/common';
import { Resend } from 'resend';
import sgMail = require('@sendgrid/mail');

export interface ParsedFromAddress {
  name: string;
  email: string;
}

export interface BrevoSendParams {
  apiKey: string;
  fromRaw: string;
  fromDisplayName?: string;
  toEmail: string;
  subject: string;
  html: string;
  text?: string;
  replyTo?: string;
}

export interface BrevoSendResult {
  ok: boolean;
  messageId?: string;
  error?: string;
}

export interface EmailDeliveryState {
  resend: Resend | null;
  sendGridReady: boolean;
  resendCooldownUntil: number;
}

export interface DeliverEmailParams {
  label: string;
  fromDisplayName: string;
  toEmail: string;
  subject: string;
  html: string;
  text?: string;
  replyTo?: string;
  onMock?: () => void;
}

export const RESEND_QUOTA_COOLDOWN_MS = 15 * 60 * 1000;
export const PROVIDER_TIMEOUT_MS = 10_000;
export const BREVO_KEEPALIVE_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000;
const BREVO_ENDPOINT = 'https://api.brevo.com/v3/smtp/email';
const BREVO_KEEPALIVE_ENDPOINT =
  'https://api.brevo.com/v3/smtp/statistics/aggregatedReport?days=1';

function cleanHeaderValue(raw: unknown): string {
  return String(raw ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .trim();
}

export function maskEmail(email?: string | null): string {
  if (typeof email !== 'string') return '***';
  const trimmed = cleanHeaderValue(email);
  const atIdx = trimmed.indexOf('@');
  if (atIdx <= 0) return '***';
  const local = trimmed.slice(0, atIdx);
  const domain = trimmed.slice(atIdx + 1);
  return `${local[0]}***@${domain}`;
}

export function isDeliverableEmail(email?: string | null): email is string {
  if (typeof email !== 'string') return false;
  const trimmed = email.trim().toLowerCase();
  return (
    trimmed.includes('@') &&
    !trimmed.endsWith('@placeholder.com') &&
    !trimmed.endsWith('@questedge.user') &&
    !trimmed.endsWith('@questedge.internal')
  );
}

export function formatFromHeader(displayName: string, rawFrom: string): string {
  const trimmed = cleanHeaderValue(rawFrom);
  if (trimmed.includes('<')) return trimmed;
  return `"${cleanHeaderValue(displayName) || 'QuestEdge'}" <${trimmed}>`;
}

export function parseFromAddress(
  rawFrom: string,
  defaultName = 'QuestEdge',
): ParsedFromAddress {
  const trimmed = cleanHeaderValue(rawFrom);
  const angleMatch = trimmed.match(/^(?:"?([^"<]*)"?\s*)?<([^>\s]+@[^>\s]+)>$/);
  if (angleMatch) {
    return {
      name: cleanHeaderValue(angleMatch[1]) || defaultName,
      email: angleMatch[2].trim(),
    };
  }
  return {
    name: cleanHeaderValue(defaultName) || 'QuestEdge',
    email: trimmed || 'noreply@questedge.in',
  };
}

export function isResendQuotaExceeded(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const err = error as Record<string, unknown>;
  const name = String(err.name ?? '').toLowerCase();
  const message = String(err.message ?? '').toLowerCase();

  if (name === 'daily_quota_exceeded' || name === 'monthly_quota_exceeded') {
    return true;
  }

  return (
    message.includes('daily_quota_exceeded') ||
    message.includes('monthly_quota_exceeded') ||
    message.includes('daily email sending quota') ||
    message.includes('monthly email sending quota') ||
    message.includes('quota exceeded')
  );
}

export function shouldCooldownResend(error: unknown): boolean {
  if (isResendQuotaExceeded(error)) return true;
  if (!error || typeof error !== 'object') return false;
  const err = error as Record<string, unknown>;
  const statusCode = Number(err.statusCode ?? err.status ?? 0);
  if (statusCode === 401 || statusCode === 403) return true;
  const name = String(err.name ?? '').toLowerCase();
  return (
    name === 'invalid_api_key' ||
    name === 'missing_api_key' ||
    name === 'restricted_api_key' ||
    name === 'invalid_access'
  );
}

export function shouldFailoverFromResend(error: unknown): boolean {
  if (!error) return false;
  if (isResendQuotaExceeded(error)) return true;

  if (typeof error === 'object') {
    const err = error as Record<string, unknown>;
    const statusCode = Number(err.statusCode ?? err.status ?? 0);
    // H2: fail over on 401/403 (invalid/suspended key or unverified domain), 429, and 5xx
    if (
      statusCode === 401 ||
      statusCode === 403 ||
      statusCode === 429 ||
      (statusCode >= 500 && statusCode <= 599)
    ) {
      return true;
    }
    if (statusCode >= 400 && statusCode < 500) {
      return false;
    }

    const name = String(err.name ?? '').toLowerCase();
    if (
      name === 'rate_limit_exceeded' ||
      name === 'application_error' ||
      name === 'internal_server_error' ||
      name === 'invalid_api_key' ||
      name === 'missing_api_key' ||
      name === 'restricted_api_key' ||
      name === 'invalid_access' ||
      name === 'aborterror' ||
      name === 'timeouterror'
    ) {
      return true;
    }
    if (
      name === 'validation_error' ||
      name === 'invalid_parameter' ||
      name === 'invalid_from_address' ||
      name === 'invalid_to_address' ||
      name === 'missing_required_field'
    ) {
      return false;
    }

    const message = String(err.message ?? '').toLowerCase();
    if (
      message.includes('rate limit') ||
      message.includes('too many requests') ||
      message.includes('limit exceeded') ||
      message.includes('timeout') ||
      message.includes('timed out') ||
      message.includes('fetch failed') ||
      message.includes('network') ||
      message.includes('econnreset') ||
      message.includes('etimedout') ||
      message.includes('502') ||
      message.includes('503') ||
      message.includes('504')
    ) {
      return true;
    }
  }

  return false;
}

function createTimeoutSignal(ms: number): AbortSignal | undefined {
  return typeof AbortSignal !== 'undefined' &&
    typeof AbortSignal.timeout === 'function'
    ? AbortSignal.timeout(ms)
    : undefined;
}

export async function sendViaBrevo(
  params: BrevoSendParams,
): Promise<BrevoSendResult> {
  const apiKey = params.apiKey.trim();
  if (!apiKey) {
    return { ok: false, error: 'Missing BREVO_API_KEY' };
  }

  const sender = parseFromAddress(params.fromRaw, params.fromDisplayName);
  const payload: Record<string, unknown> = {
    sender,
    to: [{ email: params.toEmail.trim() }],
    subject: cleanHeaderValue(params.subject),
    htmlContent: params.html,
  };
  if (params.text) {
    payload.textContent = params.text;
  }
  const replyTo = cleanHeaderValue(params.replyTo);
  if (replyTo && replyTo.includes('@')) {
    payload.replyTo = { email: replyTo };
  }

  try {
    const response = await fetch(BREVO_ENDPOINT, {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        'api-key': apiKey,
      },
      body: JSON.stringify(payload),
      signal: createTimeoutSignal(PROVIDER_TIMEOUT_MS),
    });

    const rawText = await response.text().catch(() => '');
    let parsed: Record<string, unknown> | null = null;
    if (rawText) {
      try {
        parsed = JSON.parse(rawText) as Record<string, unknown>;
      } catch {
        parsed = null;
      }
    }

    if (!response.ok) {
      const detail =
        typeof parsed?.message === 'string'
          ? parsed.message
          : rawText.slice(0, 300) || `HTTP ${response.status}`;
      return {
        ok: false,
        error: `HTTP ${response.status}: ${detail}`,
      };
    }

    return {
      ok: true,
      messageId:
        typeof parsed?.messageId === 'string' ? parsed.messageId : 'ok',
    };
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : String(err ?? 'Unknown error');
    return { ok: false, error: message };
  }
}

/**
 * Shared provider delivery with Resend primary (10s timeout), Brevo failover
 * on 401/403/429/5xx/quota/network errors, legacy SendGrid fallback, masked PII
 * logging, and an honest boolean delivery result.
 */
export async function deliverEmail(
  params: DeliverEmailParams,
  state: EmailDeliveryState,
  logger: Logger,
): Promise<boolean> {
  if (!isDeliverableEmail(params.toEmail)) {
    logger.debug(
      `Skipping non-deliverable email recipient: ${maskEmail(params.toEmail)}`,
    );
    return false;
  }

  const safeTo = maskEmail(params.toEmail);
  const resendKey = process.env.RESEND_API_KEY?.trim();
  const brevoKey = process.env.BREVO_API_KEY?.trim();
  const rawFrom =
    process.env.RESEND_FROM_EMAIL?.trim() ||
    process.env.BREVO_FROM_EMAIL?.trim() ||
    process.env.SENDGRID_FROM_EMAIL?.trim() ||
    'noreply@questedge.in';
  const replyTo = params.replyTo?.trim();

  if (resendKey && Date.now() >= state.resendCooldownUntil) {
    if (!state.resend) {
      state.resend = new Resend(resendKey);
    }
    const from = formatFromHeader(params.fromDisplayName, rawFrom);
    let failoverToBrevo = false;
    try {
      const timeoutSignal = createTimeoutSignal(PROVIDER_TIMEOUT_MS);
      const sendPayload = {
        from,
        to: [params.toEmail],
        subject: params.subject,
        html: params.html,
        ...(params.text ? { text: params.text } : {}),
        ...(replyTo ? { replyTo } : {}),
      };
      const { data, error } = await (timeoutSignal
        ? state.resend.emails.send(sendPayload, { signal: timeoutSignal })
        : state.resend.emails.send(sendPayload));

      if (!error) {
        logger.log(
          `📧 RESEND ${params.label} SENT TO: ${safeTo} (ID: ${data?.id || 'ok'})`,
        );
        return true;
      }

      if (shouldCooldownResend(error)) {
        state.resendCooldownUntil = Date.now() + RESEND_QUOTA_COOLDOWN_MS;
      }
      if (brevoKey && shouldFailoverFromResend(error)) {
        logger.warn(
          `Resend ${params.label.toLowerCase()} failed for ${safeTo} (${error.message}); failing over to Brevo.`,
        );
        failoverToBrevo = true;
      } else {
        logger.error(
          `Failed to send ${params.label.toLowerCase()} via Resend to ${safeTo}: ${error.message}`,
        );
      }
    } catch (error: any) {
      if (shouldCooldownResend(error)) {
        state.resendCooldownUntil = Date.now() + RESEND_QUOTA_COOLDOWN_MS;
      }
      if (brevoKey && shouldFailoverFromResend(error)) {
        logger.warn(
          `Resend ${params.label.toLowerCase()} threw for ${safeTo} (${error?.message || error}); failing over to Brevo.`,
        );
        failoverToBrevo = true;
      } else {
        logger.error(
          `Exception sending ${params.label.toLowerCase()} via Resend to ${safeTo}: ${error?.message || error}`,
        );
      }
    }
    if (!failoverToBrevo) {
      return false;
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
      fromDisplayName: params.fromDisplayName,
      toEmail: params.toEmail,
      subject: params.subject,
      html: params.html,
      text: params.text,
      replyTo,
    });
    if (result.ok) {
      logger.log(
        `📧 BREVO ${params.label} SENT TO: ${safeTo} (ID: ${result.messageId || 'ok'})`,
      );
      return true;
    }
    logger.error(
      `Failed to send ${params.label.toLowerCase()} via Brevo to ${safeTo}: ${result.error}`,
    );
    return false;
  }

  const sendGridKey = process.env.SENDGRID_API_KEY?.trim();
  const sendGridFrom =
    process.env.SENDGRID_FROM_EMAIL?.trim() ||
    (resendKey ? undefined : rawFrom);
  if (sendGridKey && sendGridFrom && !resendKey) {
    if (!state.sendGridReady) {
      sgMail.setApiKey(sendGridKey);
      state.sendGridReady = true;
    }
    try {
      await sgMail.send({
        from: formatFromHeader(params.fromDisplayName, sendGridFrom),
        to: params.toEmail,
        subject: params.subject,
        html: params.html,
        ...(params.text ? { text: params.text } : {}),
        ...(replyTo ? { replyTo } : {}),
      });
      logger.log(`📧 SENDGRID ${params.label} SENT TO: ${safeTo}`);
      return true;
    } catch (error: any) {
      const detail = error?.response?.body
        ? JSON.stringify(error.response.body)
        : error?.message || error;
      logger.error(
        `Failed to send ${params.label.toLowerCase()} via SendGrid to ${safeTo}: ${detail}`,
      );
      return false;
    }
  }

  if (process.env.NODE_ENV === 'production') {
    logger.error(
      `No available email provider to send ${params.label.toLowerCase()} to ${safeTo} (Resend cooldown active or keys missing).`,
    );
    return false;
  }

  if (params.onMock) {
    params.onMock();
  } else {
    logger.log(`[MOCK EMAIL to ${safeTo}] Subject: ${cleanHeaderValue(params.subject)}`);
  }
  return false;
}

/**
 * Lightweight keep-alive against Brevo's transactional stats endpoint so a
 * standby API key stays active past Brevo's 90-day inactivity cutoff.
 */
export async function pingBrevoKeepAlive(logger: Logger): Promise<boolean> {
  const apiKey = process.env.BREVO_API_KEY?.trim();
  if (!apiKey) return false;
  try {
    const response = await fetch(BREVO_KEEPALIVE_ENDPOINT, {
      method: 'GET',
      headers: {
        accept: 'application/json',
        'api-key': apiKey,
      },
      signal: createTimeoutSignal(PROVIDER_TIMEOUT_MS),
    });
    if (response.ok) {
      logger.log('Brevo standby key keep-alive check passed.');
      return true;
    }
    if (response.status === 401 || response.status === 403) {
      logger.error(
        `Brevo standby key keep-alive failed with HTTP ${response.status} — rotate BREVO_API_KEY or check Transactional email permission.`,
      );
    } else {
      logger.warn(`Brevo keep-alive returned HTTP ${response.status}.`);
    }
    return false;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    logger.warn(`Brevo keep-alive check failed: ${message}`);
    return false;
  }
}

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

export const RESEND_QUOTA_COOLDOWN_MS = 15 * 60 * 1000;
const BREVO_ENDPOINT = 'https://api.brevo.com/v3/smtp/email';
const BREVO_TIMEOUT_MS = 10_000;

function cleanHeaderValue(raw: unknown): string {
  return String(raw ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .trim();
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

  if (
    name === 'daily_quota_exceeded' ||
    name === 'monthly_quota_exceeded'
  ) {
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

export function shouldFailoverFromResend(error: unknown): boolean {
  if (!error) return false;
  if (isResendQuotaExceeded(error)) return true;

  if (typeof error === 'object') {
    const err = error as Record<string, unknown>;
    const statusCode = Number(err.statusCode ?? err.status ?? 0);
    if (statusCode === 429 || (statusCode >= 500 && statusCode <= 599)) {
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
      signal:
        typeof AbortSignal !== 'undefined' &&
        typeof AbortSignal.timeout === 'function'
          ? AbortSignal.timeout(BREVO_TIMEOUT_MS)
          : undefined,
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

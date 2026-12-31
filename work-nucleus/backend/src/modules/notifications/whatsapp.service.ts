import { Injectable, Logger } from '@nestjs/common';

/**
 * Turns a typed number into the +countrycode form WhatsApp needs. A bare 10-digit Indian mobile
 * number gets +91. Returns null for anything unclear, so we never message a stranger by guessing.
 */
export function toWhatsAppNumber(raw?: string | null): string | null {
  const typed = (raw ?? '').replace(/^whatsapp:/i, '').trim();
  if (/[^\d\s()+.-]/.test(typed)) return null;
  const digits = typed.replace(/\D/g, '');
  const international = typed.startsWith('+')
    ? digits
    : digits.startsWith('00')
      ? digits.slice(2)
      : null;
  if (international !== null) {
    return /^[1-9]\d{7,14}$/.test(international) ? `+${international}` : null;
  }
  const isIndianMobile = (value: string) => /^[6-9]\d{9}$/.test(value);
  if (isIndianMobile(digits)) return `+91${digits}`;
  if (digits.startsWith('0') && isIndianMobile(digits.slice(1))) return `+91${digits.slice(1)}`;
  if (digits.startsWith('91') && isIndianMobile(digits.slice(2))) return `+${digits}`;
  // Typed with another country's code but without the plus
  return /^[1-9]\d{10,14}$/.test(digits) ? `+${digits}` : null;
}

/** Keeps the last 4 digits, enough to recognise a number in the logs. */
export function maskPhone(phone?: string | null): string {
  const digits = (phone ?? '').replace(/\D/g, '');
  return digits.length > 4 ? `***${digits.slice(-4)}` : '***';
}

/** Twilio repeats the number it was given in its error messages. */
function maskPhonesInText(text: string): string {
  return text.replace(/\+?\d[\d\s-]{6,}\d/g, (match) => maskPhone(match));
}

export interface WhatsAppNotification {
  phone?: string | null;
  /** The person agreed to WhatsApp messages on this number. Without it nothing is sent. */
  hasOptedIn: boolean;
  managerName: string;
  title: string;
  status: string;
  link: string;
}

export interface WhatsAppResult {
  success: boolean;
  skipped?: boolean;
  mocked?: boolean;
  error?: string;
  sid?: string;
  status?: string;
}

@Injectable()
export class WhatsappService {
  private readonly logger = new Logger(WhatsappService.name);

  async sendWhatsAppNotification(message: WhatsAppNotification): Promise<WhatsAppResult> {
    // Checked before the test number too, so a test shows what a real manager would get
    if (message.hasOptedIn !== true) {
      return this.skip('the hiring manager has not agreed to WhatsApp messages');
    }
    const recipient = process.env.TWILIO_TEST_RECIPIENT_PHONE || message.phone;
    if (!recipient) return this.skip('no phone number');
    const to = toWhatsAppNumber(recipient);
    if (!to) return this.skip('the phone number is not valid. Add the country code, such as +91');

    const sid = process.env.TWILIO_ACCOUNT_SID;
    const token = process.env.TWILIO_AUTH_TOKEN;
    if (!sid || !token) {
      this.logger.log(`[WhatsApp mock] Message for ${maskPhone(to)} not sent: Twilio is not set up`);
      return { success: true, mocked: true };
    }

    const from = process.env.TWILIO_WHATSAPP_NUMBER || 'whatsapp:+17372508034';
    const contentSid = process.env.TWILIO_CONTENT_SID || 'HXfe5ab5f00277942d4d4200328b4d403c';
    try {
      const response = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`,
        {
          method: 'POST',
          headers: {
            Authorization: 'Basic ' + Buffer.from(`${sid}:${token}`).toString('base64'),
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: new URLSearchParams({
            To: `whatsapp:${to}`,
            From: from.startsWith('whatsapp:') ? from : `whatsapp:${from}`,
            ContentSid: contentSid,
            ContentVariables: JSON.stringify({
              '1': message.title,
              '2': `${message.status} on QuestEdge (${message.link})`,
            }),
          }).toString(),
        },
      );
      const responseText = await response.text();
      if (!response.ok) {
        throw new Error(`Twilio API Error: ${response.status} - ${responseText}`);
      }
      let result: { sid?: string; status?: string } = {};
      try {
        result = JSON.parse(responseText);
      } catch {
        // The message was accepted; only the receipt is unreadable
      }
      this.logger.log(`WhatsApp message to ${maskPhone(to)} queued. Twilio SID: ${result.sid}`);
      return { success: true, sid: result.sid, status: result.status };
    } catch (error: any) {
      const reason = maskPhonesInText(String(error?.message || error));
      this.logger.error(`WhatsApp message to ${maskPhone(to)} failed: ${reason}`);
      return { success: false, error: reason };
    }
  }

  private skip(reason: string): WhatsAppResult {
    this.logger.log(`WhatsApp message skipped: ${reason}.`);
    return { success: false, skipped: true, error: reason };
  }
}

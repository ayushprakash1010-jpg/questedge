import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { EmailService } from '../email/email.service';
import { TicketsService } from './tickets.service';
import type {
  PublicContactDto,
  PublicContactReason,
} from './dto/public-contact.dto';

interface ReasonMeta {
  label: string;
  category: string;
  priority: string;
  teamEmail: string;
}

const REASON_META: Record<PublicContactReason, ReasonMeta> = {
  'company-setup': {
    label: 'Company Setup Inquiry',
    category: 'ONBOARDING',
    priority: 'HIGH',
    teamEmail: 'companies@questedge.in',
  },
  'recruiter-join': {
    label: 'Talent Scout Onboarding',
    category: 'ONBOARDING',
    priority: 'MEDIUM',
    teamEmail: 'recruiters@questedge.in',
  },
  'candidate-help': {
    label: 'Candidate Application Help',
    category: 'GENERAL',
    priority: 'MEDIUM',
    teamEmail: 'candidates@questedge.in',
  },
  billing: {
    label: 'Billing or Payment Question',
    category: 'BILLING',
    priority: 'HIGH',
    teamEmail: 'companies@questedge.in',
  },
  support: {
    label: 'Technical Support',
    category: 'TECHNICAL',
    priority: 'MEDIUM',
    teamEmail: 'companies@questedge.in',
  },
  press: {
    label: 'Partnership / Press Inquiry',
    category: 'GENERAL',
    priority: 'LOW',
    teamEmail: 'companies@questedge.in',
  },
};

const SIMPLE_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function escapeHtml(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeHeader(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim();
}

function parseRecipientList(raw?: string): string[] {
  if (!raw) return [];
  return Array.from(
    new Set(
      raw
        .split(',')
        .map((entry) => entry.trim().toLowerCase())
        .filter((entry) => SIMPLE_EMAIL_RE.test(entry)),
    ),
  );
}

@Injectable()
export class PublicContactService {
  private readonly logger = new Logger(PublicContactService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly ticketsService: TicketsService,
    private readonly emailService: EmailService,
  ) {}

  private resolveNotificationRecipients(): string[] {
    const explicit = parseRecipientList(process.env.CONTACT_INBOX_EMAIL);
    if (explicit.length > 0) return explicit;
    return parseRecipientList(process.env.SUPPORT_ADMIN_EMAILS);
  }

  private async ensurePlatformOrgId(): Promise<string> {
    let platformOrg = await this.prisma.organization.findFirst({
      where: { name: 'QuestEdge Platform' },
      select: { id: true },
    });
    if (!platformOrg) {
      platformOrg = await this.prisma.organization.create({
        data: { name: 'QuestEdge Platform', industry: 'Platform Support' },
        select: { id: true },
      });
    }
    return platformOrg.id;
  }

  async submitContact(dto: PublicContactDto): Promise<{
    ok: true;
    referenceId?: string;
    received?: true;
  }> {
    // Silent no-op for bots filling the hidden honeypot field.
    if (dto.website && dto.website.trim().length > 0) {
      this.logger.debug('Ignored public contact submission (honeypot filled)');
      return { ok: true, received: true };
    }

    const meta = REASON_META[dto.reason];
    const fullName = `${dto.firstName} ${dto.lastName}`.trim();
    const orgId = await this.ensurePlatformOrgId();

    const description = [
      `Name: ${fullName}`,
      `Email: ${dto.email}`,
      `Topic: ${meta.label} (${dto.reason})`,
      `Public team address: ${meta.teamEmail}`,
      '',
      dto.message,
    ].join('\n');

    const ticket = await this.ticketsService.createTicket(
      {
        orgId,
        title: `[Contact] ${meta.label} — ${fullName}`.slice(0, 180),
        description,
        priority: meta.priority,
        category: meta.category,
        reportedBy: dto.email,
        tags: ['public-contact', dto.reason],
      },
      '',
    );

    const referenceId = ticket.id.slice(0, 8).toUpperCase();
    const recipients = this.resolveNotificationRecipients();

    if (recipients.length === 0) {
      this.logger.warn(
        `Public contact ticket ${referenceId} saved without email alert (configure CONTACT_INBOX_EMAIL or SUPPORT_ADMIN_EMAILS).`,
      );
    } else {
      const safeSubject = sanitizeHeader(
        `[QuestEdge Contact #${referenceId}] ${meta.label} — ${fullName}`,
      ).slice(0, 180);
      const html = `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif; max-width: 600px; margin: 0 auto; color: #0f172a; line-height: 1.6;">
          <div style="padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px; background: #ffffff;">
            <p style="margin: 0 0 8px; font-size: 12px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.08em; color: #047857;">
              Public Contact Inquiry · #${escapeHtml(referenceId)}
            </p>
            <h2 style="margin: 0 0 16px; font-size: 20px; color: #0f172a;">
              ${escapeHtml(meta.label)}
            </h2>
            <table style="width: 100%; border-collapse: collapse; margin-bottom: 16px; font-size: 14px;">
              <tr>
                <td style="padding: 6px 0; color: #64748b; width: 120px;">From</td>
                <td style="padding: 6px 0; font-weight: 600;">${escapeHtml(fullName)}</td>
              </tr>
              <tr>
                <td style="padding: 6px 0; color: #64748b;">Reply-to</td>
                <td style="padding: 6px 0;"><a href="mailto:${escapeHtml(dto.email)}" style="color: #047857;">${escapeHtml(dto.email)}</a></td>
              </tr>
              <tr>
                <td style="padding: 6px 0; color: #64748b;">Team mailbox</td>
                <td style="padding: 6px 0;">${escapeHtml(meta.teamEmail)}</td>
              </tr>
            </table>
            <div style="padding: 16px; border-radius: 8px; background: #f6fbf8; border: 1px solid #dce8e3; white-space: pre-wrap; font-size: 14px; color: #1e293b;">${escapeHtml(dto.message)}</div>
            <p style="margin: 16px 0 0; font-size: 12px; color: #64748b;">
              Saved as Support Ticket #${escapeHtml(referenceId)} in QuestEdge Platform. Reply directly to this email to respond to ${escapeHtml(dto.firstName)}.
            </p>
          </div>
        </div>
      `;

      for (const recipient of recipients) {
        try {
          await this.emailService.sendEmail(recipient, safeSubject, html, {
            replyTo: dto.email,
          });
        } catch (err: any) {
          this.logger.warn(
            `Failed to notify ${recipient} for contact ticket ${referenceId}: ${err?.message}`,
          );
        }
      }
    }

    return { ok: true, referenceId };
  }
}

import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  PutObjectCommand,
  S3Client,
  GetObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { randomUUID } from 'crypto';
import { offerEmployerName } from '../../../common/employer-snapshot';
import { MANDATE_PUBLIC_EMPLOYER_SELECT } from '../../../common/organization-profile';
import { PrismaService } from '../../../prisma/prisma.service';
import { PRIVATE_DOCUMENT_URL_SECONDS } from '../../file-upload/file-upload.service';
import { stripTrailingOfferSignOff } from './offer-ai.service';
import { renderOfferPdfBuffer } from './offer-pdf-renderer';
import { renderTemplate } from './template-renderer';

/**
 * Renders an offer letter into a versioned PDF artifact stored in S3 using pure-Node pdfkit.
 */
@Injectable()
export class OfferRenderService {
  private readonly logger = new Logger(OfferRenderService.name);
  private readonly s3: S3Client;
  private readonly bucket: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {
    this.bucket =
      this.config.get<string>('S3_OFFERS_BUCKET') ||
      this.config.get<string>('S3_BUCKET') ||
      this.config.get<string>('AWS_BUCKET_NAME') ||
      'questedge-offers';

    const accessKeyId =
      this.config.get<string>('S3_ACCESS_KEY') ||
      this.config.get<string>('S3_ACCESS_KEY_ID') ||
      this.config.get<string>('AWS_ACCESS_KEY_ID') ||
      'minioadmin';

    const secretAccessKey =
      this.config.get<string>('S3_SECRET_KEY') ||
      this.config.get<string>('S3_SECRET_ACCESS_KEY') ||
      this.config.get<string>('AWS_SECRET_ACCESS_KEY') ||
      'minioadmin';

    const region =
      this.config.get<string>('S3_REGION') ||
      this.config.get<string>('AWS_REGION') ||
      'us-east-1';

    const customEndpoint = this.config.get<string>('S3_ENDPOINT');
    const isAwsConfig = Boolean(
      this.config.get<string>('AWS_REGION') ||
        this.config.get<string>('AWS_ACCESS_KEY_ID'),
    );

    const s3Config: any = {
      region,
      credentials: { accessKeyId, secretAccessKey },
    };
    if (customEndpoint) {
      s3Config.endpoint = customEndpoint;
      s3Config.forcePathStyle = true;
    } else if (!isAwsConfig) {
      s3Config.endpoint = 'http://localhost:9000';
      s3Config.forcePathStyle = true;
    }

    this.s3 = new S3Client(s3Config);
  }

  async render(
    offerId: string,
    customBody?: string,
  ): Promise<{ s3Key: string; pdfUrl: string; version: number }> {
    const offer = await this.prisma.offer.findUnique({
      where: { id: offerId },
      include: {
        organization: true,
        template: true,
        compensation: true,
        application: {
          include: {
            candidate: true,
            mandate: { select: { title: true, ...MANDATE_PUBLIC_EMPLOYER_SELECT } },
            hiringPlan: {
              select: { title: true, designation: true, department: true },
            },
          },
        },
        docVersions: { orderBy: { version: 'desc' }, take: 1 },
      },
    });
    if (!offer) throw new NotFoundException('Offer not found');
    const employerName = offerEmployerName(offer);
    const roleTitle =
      offer.application.mandate?.title || offer.application.hiringPlan.designation;

    const fmtAmount = (d: { toString(): string } | undefined | null) => {
      const n = Number(d?.toString() ?? 0);
      return Number.isFinite(n) ? n.toLocaleString('en-IN') : '0';
    };
    const formattedExpiry = offer.expiresAt
      ? offer.expiresAt.toLocaleDateString('en-IN', {
          day: 'numeric',
          month: 'long',
          year: 'numeric',
        })
      : '';

    const rawCustomBody =
      customBody !== undefined
        ? customBody.trim()
        : (offer.customBody?.trim() ?? '');
    const effectiveCustomBody = rawCustomBody
      ? stripTrailingOfferSignOff(rawCustomBody)
      : '';

    const ctx: Record<string, unknown> = {
      candidate: {
        name: offer.application.candidate.name,
        email: offer.application.candidate.email,
      },
      role: {
        title: roleTitle,
        department: offer.application.hiringPlan.department,
      },
      org: { name: employerName },
      offer: {
        expiresAt: formattedExpiry,
        body: effectiveCustomBody,
      },
      compensation: offer.compensation
        ? {
            currency: offer.compensation.currency,
            fixedAnnual: fmtAmount(offer.compensation.fixedAnnual),
            variableAnnual: fmtAmount(offer.compensation.variableAnnual),
            joiningBonus: fmtAmount(offer.compensation.joiningBonus),
            retentionBonus: fmtAmount(offer.compensation.retentionBonus),
          }
        : null,
    };

    const templateHasCustomSlot = /\{\{\s*offer\.body\s*\}\}/.test(
      offer.template.body,
    );
    let bodyHtml = renderTemplate(offer.template.body, ctx);
    if (effectiveCustomBody && !templateHasCustomSlot) {
      // Render custom paragraphs directly so renderOfferPdfBuffer renders the styled Compensation Summary box below
      bodyHtml = renderTemplate(
        effectiveCustomBody
          .split(/\n{2,}/)
          .map((p) => `<p>${p.replace(/\n/g, '<br />')}</p>`)
          .join(''),
        ctx,
      );
    }
    const branding = (offer.template.brandingJson as any) ?? {};
    const compensation = offer.compensation
      ? {
          currency: offer.compensation.currency,
          fixedAnnual: offer.compensation.fixedAnnual.toString(),
          variableAnnual: offer.compensation.variableAnnual.toString(),
          joiningBonus: offer.compensation.joiningBonus.toString(),
          retentionBonus: offer.compensation.retentionBonus.toString(),
        }
      : null;

    const pdfBuffer = await renderOfferPdfBuffer({
      orgName: employerName,
      candidateName: offer.application.candidate.name,
      candidateEmail: offer.application.candidate.email,
      roleTitle,
      department: offer.application.hiringPlan.department,
      expiresAt: formattedExpiry,
      bodyHtml,
      branding,
      compensation,
    });

    const nextVersion = (offer.docVersions[0]?.version ?? 0) + 1;
    const key = `offers/${offer.orgId}/${offer.id}/${randomUUID()}.pdf`;

    await this.s3.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: pdfBuffer,
        ContentType: 'application/pdf',
      }),
    );

    await this.prisma.$transaction([
      this.prisma.offerDocVersion.create({
        data: { offerId: offer.id, version: nextVersion, s3Key: key },
      }),
      this.prisma.offer.update({
        where: { id: offer.id },
        data: {
          generatedDocUrl: key,
          // Offers from before the name was saved keep the one now on their letter
          ...(offer.employerDisplayName ? {} : { employerDisplayName: employerName }),
          ...(customBody !== undefined
            ? { customBody: effectiveCustomBody || null }
            : {}),
        },
      }),
    ]);

    const pdfUrl = await this.signedUrl(key);
    this.logger.log(`Rendered offer ${offer.id} v${nextVersion} → ${key}`);
    return { s3Key: key, pdfUrl, version: nextVersion };
  }

  async signedUrl(
    s3Key: string,
    ttlSeconds = PRIVATE_DOCUMENT_URL_SECONDS,
  ): Promise<string> {
    const cmd = new GetObjectCommand({ Bucket: this.bucket, Key: s3Key });
    return getSignedUrl(this.s3, cmd, { expiresIn: ttlSeconds });
  }

  async uploadHtml(s3Key: string, html: string): Promise<string> {
    await this.s3.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: s3Key,
        Body: Buffer.from(html, 'utf-8'),
        ContentType: 'text/html; charset=utf-8',
      }),
    );
    return this.signedUrl(s3Key);
  }

  async getBuffer(s3Key: string): Promise<Buffer> {
    const response = await this.s3.send(
      new GetObjectCommand({ Bucket: this.bucket, Key: s3Key }),
    );
    const stream = response.Body as NodeJS.ReadableStream;
    const chunks: Buffer[] = [];
    for await (const chunk of stream) {
      chunks.push(Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
  }
}

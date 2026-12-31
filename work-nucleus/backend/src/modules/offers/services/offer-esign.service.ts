import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  ESignProvider,
  ESignStatus,
  MandateStatus,
  OfferStatus,
  Prisma,
} from '@prisma/client';
import { createHash, randomInt, timingSafeEqual } from 'crypto';
import { FileUploadService } from '../../file-upload/file-upload.service';
import { JobQueueService } from '../../job-queue/job-queue.service';
import {
  CANDIDATE_CONTACT_SELECT,
  candidateContactEmail,
} from '../../../common/candidate-email';
import { offerEmployerName } from '../../../common/employer-snapshot';
import { countFilledRole } from '../../../common/filled-roles';
import { MANDATE_PUBLIC_EMPLOYER_SELECT } from '../../../common/organization-profile';
import { PrismaService } from '../../../prisma/prisma.service';
import { ESignService } from '../../../integrations/esign/esign.service';
import { BgvService } from '../../bgv/bgv.service';
import { EmailService } from '../../email/email.service';
import { maskEmail } from '../../email/brevo-transport.util';
import { NotificationsService } from '../../notifications/notifications.service';
import {
  calculateReferralReward,
  getHiredAnnualSalary,
  withAgreedReward,
} from '../../rewards/rewards.service';
import { OfferRenderService } from './offer-render.service';
import { assertOfferCanRespond } from '../offer-status.util';

const JOINING_AUTO_CREATE_QUEUE = 'joining.auto-create';

const ACCEPT_CODE_TTL_MS = 10 * 60 * 1000;
const ACCEPT_CODE_RESEND_MS = 30 * 1000;
/** Wrong codes allowed in total. Sending the offer again starts the count over. */
const ACCEPT_CODE_MAX_ATTEMPTS = 10;
const ACCEPT_CODE_LOCKED =
  'Too many incorrect codes. Please ask the hiring team to send you the offer again.';

/** What the acceptance form sends, plus where the request came from. */
export interface PortalAcceptance {
  signerName: string;
  code: string;
  ipAddress?: string;
  userAgent?: string;
}

/** The email is part of the hash, so a code stops working if the address changes. */
function hashAcceptCode(offerId: string, email: string, code: string): string {
  return createHash('sha256')
    .update(`offer-accept:${offerId}:${email.toLowerCase()}:${code.trim()}`)
    .digest('hex');
}

@Injectable()
export class OfferESignService {
  private readonly logger = new Logger(OfferESignService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly esign: ESignService,
    private readonly render: OfferRenderService,
    private readonly fileUpload: FileUploadService,
    private readonly queue: JobQueueService,
    private readonly bgvService: BgvService,
    @Optional() private readonly notifications?: NotificationsService,
    @Optional() private readonly email?: EmailService,
  ) {}

  private notifyCandidateOfferSent(orgId: string, offer: any) {
    const app = offer?.application;
    const candidateEmail = app?.candidate?.email;
    const candidateUserId = app?.candidateProfileId || app?.candidateId;
    if (!this.notifications || !candidateEmail || !candidateUserId) return;

    const roleTitle =
      app?.mandate?.title ||
      app?.hiringPlan?.designation ||
      app?.hiringPlan?.title ||
      'the role';
    const employerName = offerEmployerName(offer, 'the company');
    const actionUrl = offer?.candidateToken
      ? `/offer/${offer.candidateToken}`
      : '/candidate/applications';

    Promise.resolve(
      this.notifications.create({
        userId: candidateUserId,
        orgId,
        type: 'OFFER_SENT',
        title: `Offer Letter Ready: ${roleTitle}`,
        body: `${employerName} sent you an offer letter for ${roleTitle}. Review your compensation summary and respond online.`,
        entityType: 'OFFER',
        entityId: offer.id,
        actionUrl,
        toEmail: candidateEmail,
      }),
    ).catch(() => null);
  }

  async initiate(orgId: string, offerId: string) {
    const offer = await this.prisma.offer.findFirst({
      where: { id: offerId, orgId },
      // Only for the link emailed to the candidate. Never return it to staff
      omit: { candidateToken: false },
      include: {
        organization: { select: { name: true } },
        application: {
          include: {
            candidate: true,
            mandate: { select: { title: true, ...MANDATE_PUBLIC_EMPLOYER_SELECT } },
            hiringPlan: { select: { title: true, designation: true } },
          },
        },
        signatureRequest: true,
        docVersions: { orderBy: { version: 'desc' }, take: 1 },
      },
    });
    if (!offer) throw new NotFoundException('Offer not found');
    const sendable: OfferStatus[] = [
      OfferStatus.APPROVED,
      OfferStatus.SENT,
      OfferStatus.VIEWED,
    ];
    if (!sendable.includes(offer.status)) {
      throw new BadRequestException(
        'Offer must be APPROVED before requesting signature',
      );
    }
    if (
      offer.signatureRequest &&
      offer.signatureRequest.status === ESignStatus.SIGNED
    ) {
      throw new BadRequestException('Already signed');
    }

    let s3Key = offer.docVersions[0]?.s3Key;
    if (!s3Key || !s3Key.toLowerCase().endsWith('.pdf')) {
      const r = await this.render.render(offerId);
      s3Key = r.s3Key;
    }

    let pdfBuffer: Buffer;
    try {
      pdfBuffer = await this.render.getBuffer(s3Key);
    } catch (err) {
      if (process.env.NODE_ENV === 'production') {
        throw new ServiceUnavailableException(
          'Rendered offer document could not be fetched from storage for e-sign dispatch',
        );
      }
      this.logger.warn(
        `Could not fetch doc buffer (${err}); using dev placeholder`,
      );
      pdfBuffer = Buffer.from(`Offer ${offerId}`, 'utf-8');
    }

    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 14);

    const sentOffer = {
      // Sending again doesn't undo that the candidate has opened it
      status:
        offer.status === OfferStatus.VIEWED ? OfferStatus.VIEWED : OfferStatus.SENT,
      expiresAt: offer.expiresAt ?? expiresAt,
      acceptCodeAttempts: 0,
    };

    const provider = await this.esign.getProviderForOrg(orgId);
    let result: Awaited<ReturnType<typeof provider.createSignRequest>>;
    try {
      result = await provider.createSignRequest({
        pdfBuffer,
        fileName: `offer-${offerId}.pdf`,
        signers: [
          {
            name: offer.application.candidate.name,
            email: offer.application.candidate.email,
            phone: offer.application.candidate.phone ?? undefined,
          },
        ],
        expireInDays: 14,
      });
    } catch (err: any) {
      const msg = String(err?.message || '').toLowerCase();
      const isUnconfigured =
        msg.includes('not configured') || msg.includes('not yet implemented');
      if (!isUnconfigured) {
        throw err;
      }

      this.logger.warn(
        `External e-sign unavailable (${err.message}); dispatching offer ${offerId} via QuestEdge Candidate Portal`,
      );
      await this.prisma.offer.update({ where: { id: offerId }, data: sentOffer });
      this.notifyCandidateOfferSent(orgId, offer);
      return {
        mode: 'PORTAL',
        eSignRequest: null,
        message: 'Offer sent via QuestEdge Candidate Portal',
      };
    }

    const providerEnum: ESignProvider =
      provider.name === 'leegality' ? 'LEEGALITY' : 'DIGIO';

    const upserted = await this.prisma.eSignRequest.upsert({
      where: { offerId },
      update: {
        provider: providerEnum,
        providerReqId: result.providerReqId,
        signerEmail: offer.application.candidate.email,
        signerPhone: offer.application.candidate.phone ?? undefined,
        status: ESignStatus.SENT,
        sentAt: new Date(),
        expiresAt,
      },
      create: {
        offerId,
        provider: providerEnum,
        providerReqId: result.providerReqId,
        signerEmail: offer.application.candidate.email,
        signerPhone: offer.application.candidate.phone ?? undefined,
        status: ESignStatus.SENT,
        sentAt: new Date(),
        expiresAt,
      },
    });

    await this.prisma.offer.update({ where: { id: offerId }, data: sentOffer });
    this.notifyCandidateOfferSent(orgId, offer);

    // The provider's signing link goes to the candidate only: whoever opens it can sign
    return {
      mode: providerEnum,
      eSignRequest: upserted,
      message: 'Offer sent via e-sign',
    };
  }

  private async findOfferToAccept(token: string) {
    const offer = await this.prisma.offer.findFirst({
      where: { candidateToken: token },
      omit: {
        acceptCodeHash: false,
        acceptCodeExpiresAt: false,
        acceptCodeAttempts: false,
      },
      include: {
        application: {
          select: { candidateId: true, ...CANDIDATE_CONTACT_SELECT },
        },
      },
    });
    if (!offer) throw new NotFoundException('Offer not found');
    return assertOfferCanRespond(this.prisma, offer, 'accepted');
  }

  /**
   * Emails the code the candidate needs to accept. Having the link is not enough to sign: links
   * get forwarded, and staff could copy them before this step existed.
   */
  async sendAcceptCode(token: string) {
    const offer = await this.findOfferToAccept(token);
    if ((offer.acceptCodeAttempts ?? 0) >= ACCEPT_CODE_MAX_ATTEMPTS) {
      throw new BadRequestException(ACCEPT_CODE_LOCKED);
    }
    const email = candidateContactEmail(offer.application);
    if (!email) {
      throw new BadRequestException(
        "We don't have an email address to send your code to. Please contact the hiring team.",
      );
    }

    const now = new Date();
    const code = randomInt(100000, 1000000).toString();
    // The wait is checked in the write, so repeated clicks send one email
    const saved = await this.prisma.offer.updateMany({
      where: {
        id: offer.id,
        OR: [
          { acceptCodeSentAt: null },
          { acceptCodeSentAt: { lt: new Date(now.getTime() - ACCEPT_CODE_RESEND_MS) } },
        ],
      },
      data: {
        acceptCodeHash: hashAcceptCode(offer.id, email, code),
        acceptCodeSentAt: now,
        acceptCodeExpiresAt: new Date(now.getTime() + ACCEPT_CODE_TTL_MS),
      },
    });
    if (saved.count !== 1) {
      throw new BadRequestException(
        'We just sent you a code. Please wait 30 seconds before asking for another.',
      );
    }

    const sent = await this.email
      ?.sendNotificationEmail(
        email,
        'Your offer confirmation code',
        `Enter ${code} to confirm that you accept this offer. The code works for 10 minutes. If you did not ask for it, ignore this email. Do not share the code with anyone, including the hiring team.`,
      )
      .catch(() => false);
    if (!sent) {
      if (process.env.NODE_ENV === 'production') {
        // Let them ask again straight away
        await this.prisma.offer.update({
          where: { id: offer.id },
          data: { acceptCodeHash: null, acceptCodeSentAt: null, acceptCodeExpiresAt: null },
        });
        throw new ServiceUnavailableException(
          "We couldn't email your confirmation code. Please try again in a few minutes.",
        );
      }
      this.logger.warn(`[Offer code, development only] offer=${offer.id} code=${code}`);
    }
    return { sentTo: maskEmail(email), expiresInSec: ACCEPT_CODE_TTL_MS / 1000 };
  }

  /** Throws unless this is the code last emailed for the offer. Returns the email it went to. */
  private async verifyAcceptCode(
    offer: Awaited<ReturnType<OfferESignService['findOfferToAccept']>>,
    code: string,
  ): Promise<string> {
    const email = candidateContactEmail(offer.application);
    if (!offer.acceptCodeHash || !offer.acceptCodeExpiresAt || !email) {
      throw new BadRequestException(
        'Please request a confirmation code first. We will email it to you.',
      );
    }
    if (offer.acceptCodeExpiresAt < new Date()) {
      throw new BadRequestException('This code has expired. Please request a new one.');
    }
    // Counted before it is checked, so guesses sent at the same time can't pass the limit
    const counted = await this.prisma.offer.updateMany({
      where: {
        id: offer.id,
        acceptCodeHash: offer.acceptCodeHash,
        acceptCodeAttempts: { lt: ACCEPT_CODE_MAX_ATTEMPTS },
      },
      data: { acceptCodeAttempts: { increment: 1 } },
    });
    if (counted.count !== 1) {
      throw new BadRequestException(
        (offer.acceptCodeAttempts ?? 0) >= ACCEPT_CODE_MAX_ATTEMPTS
          ? ACCEPT_CODE_LOCKED
          : 'This code no longer works. Please use the latest one we emailed you.',
      );
    }
    const entered = Buffer.from(hashAcceptCode(offer.id, email, code));
    if (!timingSafeEqual(entered, Buffer.from(offer.acceptCodeHash))) {
      throw new BadRequestException(
        'That code is not correct. Please check the latest email from us.',
      );
    }
    return email;
  }

  async acceptViaPortal(token: string, acceptance: PortalAcceptance) {
    const offer = await this.findOfferToAccept(token);
    const confirmedEmail = await this.verifyAcceptCode(offer, acceptance.code);

    const acceptedAt = new Date();
    const log = (offer.negotiationLog as unknown as any[]) ?? [];
    log.push({
      type: 'ACCEPT_PORTAL',
      signerName: acceptance.signerName.trim(),
      confirmedEmail,
      at: acceptedAt.toISOString(),
    });

    const updated = await this.finalizeAcceptedOffer(
      {
        id: offer.id,
        orgId: offer.orgId,
        application: { candidateId: offer.application.candidateId },
      },
      acceptedAt,
      {
        negotiationLog: log,
        acceptedIp: acceptance.ipAddress ?? null,
        acceptedUserAgent: acceptance.userAgent?.slice(0, 500) ?? null,
        acceptCodeHash: null,
        acceptCodeExpiresAt: null,
      },
    );
    return updated;
  }

  private async finalizeAcceptedOffer(
    offer: {
      id: string;
      orgId: string;
      application: { candidateId: string };
    },
    acceptedAt: Date,
    evidence: Prisma.OfferUpdateManyMutationInput = {},
  ) {
    // M3: atomically transition only from SENT/VIEWED so duplicate Digio webhooks cannot double-finalize or double-email
    if (typeof this.prisma.offer.updateMany === 'function') {
      const claim = await this.prisma.offer.updateMany({
        where: {
          id: offer.id,
          status: { in: [OfferStatus.SENT, OfferStatus.VIEWED] },
        },
        data: {
          status: OfferStatus.ACCEPTED,
          acceptedAt,
          ...evidence,
        },
      });
      if (claim.count !== 1) {
        const existing = await this.prisma.offer.findUnique({
          where: { id: offer.id },
        });
        if (existing?.status === OfferStatus.ACCEPTED) {
          this.logger.log(
            `Skipping duplicate offer acceptance finalization for offer ${offer.id} (already ACCEPTED).`,
          );
        } else {
          this.logger.error(
            `Offer ${offer.id} could not transition to ACCEPTED from status ${existing?.status ?? 'UNKNOWN'} — manual review required.`,
          );
        }
        return existing;
      }
    } else {
      await this.prisma.offer.update({
        where: { id: offer.id },
        data: {
          status: OfferStatus.ACCEPTED,
          acceptedAt,
          ...evidence,
        },
      });
    }
    const updated = await this.prisma.offer.findUnique({
      where: { id: offer.id },
    });

    try {
      await this.queue.enqueue(JOINING_AUTO_CREATE_QUEUE, {
        offerId: offer.id,
      });
    } catch (err) {
      this.logger.warn(`Failed to enqueue joining auto-create: ${err}`);
    }

    // Auto-trigger BGV if configured
    try {
      const orgSettings = await this.prisma.orgSettings.findUnique({
        where: { orgId: offer.orgId },
      });
      const settings = (orgSettings?.settings as Record<string, any>) || {};
      if (settings.autoTriggerBgvOnOfferAccept) {
        await this.bgvService.initiate(offer.orgId, {
          candidateId: offer.application.candidateId,
          offerId: offer.id,
          checkTypes: [
            'PAN',
            'AADHAAR',
            'EMPLOYMENT_HISTORY',
            'EDUCATION',
          ] as any[],
        });
      }
    } catch (err) {
      this.logger.warn(`Failed to auto-trigger BGV: ${err}`);
    }

    await this.syncAcceptedOfferToHiringState(offer.id, offer.orgId, acceptedAt);

    return updated;
  }

  private async syncAcceptedOfferToHiringState(
    offerId: string,
    orgId: string,
    acceptedAt: Date,
  ) {
    try {
      const fullOffer = await this.prisma.offer.findUnique({
        where: { id: offerId },
        include: {
          compensation: true,
          application: {
            include: {
              candidate: { select: { name: true, email: true } },
              mandate: {
                select: { title: true, organization: { select: { name: true } } },
              },
              hiringPlan: {
                select: {
                  title: true,
                  designation: true,
                  organization: { select: { name: true } },
                },
              },
            },
          },
        },
      });

      const app = fullOffer?.application;
      if (!app) return;

      const roleTitle =
        app.mandate?.title ||
        app.hiringPlan?.designation ||
        app.hiringPlan?.title ||
        'the role';
      const candidateName = app.candidate?.name || 'The candidate';

      // Notify Company Admins/HR when an offer is accepted/signed (high-signal event)
      if (this.notifications && this.prisma.user?.findMany) {
        const admins = await this.prisma.user
          .findMany({
            where: {
              orgId,
              isActive: true,
              role: { in: ['ADMIN', 'HR'] },
            },
            select: { id: true },
            take: 5,
          })
          .catch(() => []);
        for (const admin of admins || []) {
          Promise.resolve(
            this.notifications.create({
              userId: admin.id,
              orgId,
              type: 'OFFER_ACCEPTED',
              title: `Offer Accepted: ${candidateName} — ${roleTitle}`,
              body: `${candidateName} has accepted the offer for ${roleTitle}. Open the offer to review next steps and onboarding.`,
              entityType: 'OFFER',
              entityId: offerId,
              actionUrl: `/offers/${offerId}`,
            }),
          ).catch(() => null);
        }
      }

      // The application, referral, reward and job change together or not at all
      const recruiter = await this.prisma.$transaction((tx) =>
        this.markOfferAsHire(tx, { app, orgId, acceptedAt, compensation: fullOffer.compensation }),
      );
      if (!recruiter || !app.referralId) return;

      if (this.notifications && recruiter.auth0Sub) {
        const recruiterEmail =
          typeof recruiter.email === 'string' &&
          !recruiter.email.toLowerCase().endsWith('@placeholder.com') &&
          !recruiter.email.toLowerCase().endsWith('@questedge.internal')
            ? recruiter.email
            : undefined;
        Promise.resolve(
          this.notifications.create({
            userId: recruiter.auth0Sub,
            orgId,
            type: 'OFFER_ACCEPTED',
            title: `Offer Accepted: ${roleTitle}`,
            body: `Great news! ${candidateName} has accepted the offer for ${roleTitle}. Your referral reward is now pending approval.`,
            entityType: 'REFERRAL',
            entityId: app.referralId,
            actionUrl: '/recruiter/dashboard',
            ...(recruiterEmail ? { toEmail: recruiterEmail } : {}),
          }),
        ).catch(() => null);
      }
    } catch (err) {
      this.logger.warn(
        `Failed to sync accepted offer ${offerId} to referral/reward state: ${err}`,
      );
    }
  }

  /** Records the hire that an accepted offer means. Returns the scout who referred the candidate. */
  private async markOfferAsHire(
    tx: Prisma.TransactionClient,
    params: {
      app: { id: string; status: string; hiringPlanId: string; referralId: string | null };
      orgId: string;
      acceptedAt: Date;
      compensation: any;
    },
  ): Promise<{ email: string; auth0Sub: string } | null> {
    const { app, orgId, acceptedAt } = params;
    if (app.status !== 'SELECTED') {
      await tx.candidateApplication.update({
        where: { id: app.id },
        data: { status: 'SELECTED', completedAt: acceptedAt },
      });
      await countFilledRole(tx, app.hiringPlanId, { from: app.status, to: 'SELECTED' });
    }
    if (!app.referralId) return null;
    const ref = await tx.referral.findUnique({
      where: { id: app.referralId },
      include: {
        mandate: true,
        recruiter: { select: { name: true, email: true, auth0Sub: true } },
      },
    });
    if (!ref) return null;

    if (ref.status !== 'HIRED') {
      await tx.referral.update({ where: { id: ref.id }, data: { status: 'HIRED' } });
    }

    const terms = ref.mandate && withAgreedReward(ref, ref.mandate);
    // Already this referral's own offer: `ref` was loaded from its application
    const actualSalary = getHiredAnnualSalary(params.compensation, terms?.currency);
    const calculatedReward = terms ? calculateReferralReward(terms, actualSalary) : 0;

    const existingReward = await tx.rewardTracking.findUnique({
      where: { referralId: ref.id },
    });
    if (existingReward) {
      // The status is checked in the write itself, so a reward approved,
      // paid or disputed in the meantime is left alone
      await tx.rewardTracking.updateMany({
        where: {
          id: existingReward.id,
          status: { in: ['POTENTIAL', 'PENDING_APPROVAL'] },
        },
        data: {
          status: 'PENDING_APPROVAL',
          rewardAmount: calculatedReward || existingReward.rewardAmount,
          eligibleAt: existingReward.eligibleAt || acceptedAt,
          hiredAt: existingReward.hiredAt || acceptedAt,
        },
      });
    } else if (ref.mandateId) {
      await tx.rewardTracking.create({
        data: {
          referralId: ref.id,
          recruiterId: ref.recruiterId,
          mandateId: ref.mandateId,
          orgId,
          rewardAmount: calculatedReward,
          currency: terms?.currency || 'INR',
          status: 'PENDING_APPROVAL',
          eligibleAt: acceptedAt,
          hiredAt: acceptedAt,
        },
      });
    }

    if (ref.mandateId && ref.mandate && ref.mandate.status !== MandateStatus.FILLED) {
      const hiredCount = await tx.referral.count({
        where: { mandateId: ref.mandateId, status: 'HIRED' },
      });
      if (hiredCount >= (ref.mandate.numberOfOpenings || 1)) {
        await tx.mandate.update({
          where: { id: ref.mandateId },
          data: { status: MandateStatus.FILLED, filledAt: acceptedAt },
        });
      }
    }
    return ref.recruiter;
  }

  async refreshStatus(offerId: string) {
    const req = await this.prisma.eSignRequest.findUnique({
      where: { offerId },
      include: { offer: true },
    });
    if (!req) throw new NotFoundException('No e-sign request for offer');
    const provider = this.esign.getProviderByName(req.provider);
    const status = await provider.getStatus(req.providerReqId);
    return this.applyStatus(
      req.id,
      status.status,
      status.signedAt,
      status.auditTrailUrl,
    );
  }

  async applyStatus(
    requestId: string,
    status: ESignStatus | string,
    signedAt?: Date,
    auditTrailUrl?: string,
  ) {
    const req = await this.prisma.eSignRequest.findUnique({
      where: { id: requestId },
      include: { offer: { include: { application: true } } },
    });
    if (!req) return null;

    const newStatus = (
      typeof status === 'string' ? status.toUpperCase() : status
    ) as ESignStatus;
    const events = (req.webhookEvents as unknown as any[]) ?? [];
    events.push({
      at: new Date().toISOString(),
      status: newStatus,
      auditTrailUrl,
    });

    await this.prisma.eSignRequest.update({
      where: { id: requestId },
      data: {
        status: newStatus,
        signedAt:
          newStatus === ESignStatus.SIGNED
            ? (signedAt ?? new Date())
            : req.signedAt,
        auditTrailUrl: auditTrailUrl ?? req.auditTrailUrl,
        webhookEvents: events as any,
        lastPolledAt: new Date(),
      },
    });

    if (newStatus === ESignStatus.SIGNED) {
      await this.finalizeAcceptedOffer(req.offer, signedAt ?? new Date());
    } else if (newStatus === ESignStatus.EXPIRED) {
      if (typeof this.prisma.offer.updateMany === 'function') {
        await this.prisma.offer.updateMany({
          where: {
            id: req.offerId,
            status: { in: [OfferStatus.SENT, OfferStatus.VIEWED] },
          },
          data: { status: OfferStatus.EXPIRED },
        });
      } else {
        await this.prisma.offer.update({
          where: { id: req.offerId },
          data: { status: OfferStatus.EXPIRED },
        });
      }
    }

    return this.prisma.eSignRequest.findUnique({ where: { id: requestId } });
  }
}

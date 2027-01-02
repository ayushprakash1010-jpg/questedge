import {
  Injectable,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { EmailService } from '../comms/email.service';
import { NotificationsService } from '../notifications/notifications.service';
import { agreedRewardTerms } from '../rewards/rewards.service';
import { FileUploadService } from '../file-upload/file-upload.service';
import { isPlaceholderEmail, sameEmail } from '../../common/account-email';
import { isDeadlineOver } from '../../common/application-deadline';
import { CreateReferralDto } from './dto/create-referral.dto';
import { randomBytes, createHash } from 'crypto';
import {
  OwnershipStatus,
  ReferralStatus,
  SourceType,
  ConsentStatus,
} from '@prisma/client';
import {
  MANDATE_PUBLIC_EMPLOYER_INCLUDE,
  MANDATE_PUBLIC_EMPLOYER_SELECT,
  resolvePublicEmployer,
  sanitizeNestedMandateEmployer,
} from '../../common/organization-profile';

@Injectable()
export class ReferralsService {
  constructor(
    private prisma: PrismaService,
    private emailService: EmailService,
    private notificationsService: NotificationsService,
    @Optional() private fileUploadService?: FileUploadService,
  ) {}

  private sanitizeRecruiterPrefix(recruiterId: string): string {
    return `referral-${recruiterId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  }

  async uploadReferralResume(
    recruiterIdOrSub: string,
    file: Express.Multer.File,
  ): Promise<{ resumeUrl: string }> {
    if (!this.fileUploadService) {
      throw new ServiceUnavailableException('File storage service is unavailable');
    }
    const recruiter = await this.findRecruiter(recruiterIdOrSub);
    if (!recruiter) {
      throw new BadRequestException('Talent scout profile not found');
    }
    const resumeUrl = await this.fileUploadService.uploadResume(
      file,
      this.sanitizeRecruiterPrefix(recruiter.id),
    );
    return { resumeUrl };
  }

  private async findRecruiter(recruiterIdOrAuth0Sub: string) {
    if (!recruiterIdOrAuth0Sub) return null;
    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        recruiterIdOrAuth0Sub,
      );
    let recruiter = await this.prisma.recruiterProfile.findFirst({
      where: isUuid
        ? { OR: [{ id: recruiterIdOrAuth0Sub }, { auth0Sub: recruiterIdOrAuth0Sub }] }
        : { auth0Sub: recruiterIdOrAuth0Sub },
      omit: { unverifiedEmail: false },
    });

    const demoSub = process.env.DEMO_AUTH0_SUB?.trim();
    if (!recruiter && demoSub && recruiterIdOrAuth0Sub === demoSub) {
      recruiter = await this.prisma.recruiterProfile.findFirst({
        where: { isDemoAccount: true },
        omit: { unverifiedEmail: false },
      });
    }

    return recruiter;
  }

  async createReferral(recruiterId: string, dto: CreateReferralDto) {
    // 1. Get recruiter profile
    const recruiter = await this.findRecruiter(recruiterId);
    if (!recruiter) {
      throw new BadRequestException('Talent scout profile not found');
    }

    if (dto.resumeUrl) {
      const expectedPrefix = `resumes/${this.sanitizeRecruiterPrefix(recruiter.id)}/`;
      if (!dto.resumeUrl.startsWith(expectedPrefix)) {
        throw new BadRequestException('Invalid referral resume key for this talent scout');
      }
    }

    // 2. Get mandate
    const mandate = await this.prisma.mandate.findUnique({
      where: { id: dto.mandateId },
      include: MANDATE_PUBLIC_EMPLOYER_INCLUDE,
    });
    if (!mandate) {
      throw new BadRequestException('Mandate not found');
    }

    if (!mandate.acceptsReferrals || mandate.status !== 'ACTIVE') {
      throw new BadRequestException(
        'This mandate is not currently accepting referrals',
      );
    }

    if (
      mandate.participationType === 'INVITE_ONLY' &&
      (this.prisma as any).mandateParticipation?.findUnique
    ) {
      const participation = await (this.prisma as any).mandateParticipation.findUnique({
        where: {
          mandateId_recruiterId: {
            mandateId: mandate.id,
            recruiterId: recruiter.id,
          },
        },
      });
      if (!participation || participation.status !== 'ACTIVE') {
        throw new ForbiddenException(
          'This mandate is invite-only. You must be invited before submitting referrals.',
        );
      }
    }

    if (isDeadlineOver(mandate.applicationDeadline)) {
      throw new BadRequestException(
        'The application deadline for this mandate has passed.',
      );
    }

    // 3. Resolve candidate profile (Unified Identity by SHA-256)
    const cleanEmail = dto.candidateEmail.toLowerCase().trim();
    // Also the address they typed but haven't confirmed: it still says who they are
    const recruiterEmails = [recruiter.email, recruiter.unverifiedEmail]
      .map((email) => email?.toLowerCase().trim())
      .filter((email) => email && !isPlaceholderEmail(email));

    if (recruiterEmails.includes(cleanEmail)) {
      throw new BadRequestException(
        'You cannot refer yourself for a mandate. Use "Apply for Myself" to apply directly.',
      );
    }

    const emailHash = createHash('sha256')
      .update(cleanEmail)
      .digest('hex');

    const demoEmailEnv = process.env.DEMO_EMAIL?.trim().toLowerCase();
    const isDemoEmail = Boolean(demoEmailEnv && cleanEmail === demoEmailEnv);

    let candidate = await this.prisma.candidateProfile.findFirst({
      where: {
        OR: [
          { emailHash },
          { email: sameEmail(cleanEmail) },
          ...(isDemoEmail ? [{ isDemoAccount: true }] : []),
        ],
      },
      orderBy: { auth0Sub: 'desc' },
    });

    if (
      candidate &&
      recruiter.auth0Sub &&
      candidate.auth0Sub === recruiter.auth0Sub
    ) {
      throw new BadRequestException(
        'You cannot refer yourself for a mandate. Use "Apply for Myself" to apply directly.',
      );
    }

    if (!candidate) {
      candidate = await this.prisma.candidateProfile.create({
        data: {
          email: cleanEmail,
          emailHash,
          name: dto.candidateName,
          phone: dto.candidatePhone,
          ...(dto.resumeUrl ? { resumeUrl: dto.resumeUrl } : {}),
          ...(isDemoEmail ? { isDemoAccount: true } : {}),
        },
      });
    } else {
      const updates: Record<string, any> = {};
      if (!candidate.name && dto.candidateName) {
        updates.name = dto.candidateName;
      }
      if (!candidate.phone && dto.candidatePhone) {
        updates.phone = dto.candidatePhone;
      }
      // Attach referral PDF if candidate has no resume yet, or is still an unverified referral stub.
      if (dto.resumeUrl && (!candidate.resumeUrl || !candidate.auth0Sub)) {
        updates.resumeUrl = dto.resumeUrl;
      }
      if (Object.keys(updates).length > 0 && this.prisma.candidateProfile.update) {
        candidate = await this.prisma.candidateProfile.update({
          where: { id: candidate.id },
          data: updates,
        });
      }
    }

    // 4. Check ClaimScope (Ownership Lock) & existing referral state
    const existingClaim = await this.prisma.claimScope.findUnique({
      where: {
        candidateProfileId_mandateId: {
          candidateProfileId: candidate.id,
          mandateId: mandate.id,
        },
      },
    });
    let existingReferral = await this.prisma.referral.findFirst({
      where: {
        mandateId: mandate.id,
        candidateProfileId: candidate.id,
      },
      include: { consent: true },
    });

    // Release unanswered expired 7-day consent invitations so candidates are not locked for 180 days
    if (
      existingReferral &&
      existingReferral.status === ReferralStatus.PENDING_CONSENT &&
      existingReferral.consent?.status === ConsentStatus.PENDING &&
      new Date(existingReferral.consent.expiresAt).getTime() < Date.now()
    ) {
      const now = new Date();
      await this.prisma.candidateConsent
        ?.update?.({
          where: { id: existingReferral.consent.id },
          data: { status: ConsentStatus.EXPIRED },
        })
        ?.catch?.(() => undefined);
      await this.prisma.referral
        ?.update?.({
          where: { id: existingReferral.id },
          data: { status: ReferralStatus.WITHDRAWN },
        })
        ?.catch?.(() => undefined);
      await this.prisma.claimScope
        ?.updateMany?.({
          where: { referralId: existingReferral.id, status: OwnershipStatus.ACTIVE },
          data: { status: OwnershipStatus.EXPIRED, ownershipExpiresAt: now },
        })
        ?.catch?.(() => undefined);
      existingReferral = { ...existingReferral, status: ReferralStatus.WITHDRAWN };
    }

    const isReferralInactive = Boolean(
      existingReferral &&
        (existingReferral.status === ReferralStatus.CANDIDATE_DECLINED ||
          existingReferral.status === ReferralStatus.WITHDRAWN),
    );

    if (existingReferral && !isReferralInactive) {
      throw new ConflictException(
        'This candidate already has an active or completed referral for this mandate.',
      );
    }

    const isPriorClaimFromThisInactiveReferral =
      Boolean(isReferralInactive && existingClaim) &&
      (existingClaim!.sourceType === SourceType.RECRUITER_REFERRAL ||
        existingClaim!.sourceType === SourceType.EMPLOYEE_REFERRAL) &&
      (!existingClaim!.referralId ||
        existingClaim!.referralId === existingReferral?.id);

    if (
      existingClaim &&
      existingClaim.status === OwnershipStatus.ACTIVE &&
      new Date(existingClaim.ownershipExpiresAt) > new Date() &&
      !isPriorClaimFromThisInactiveReferral
    ) {
      throw new ConflictException(
        'This candidate is already locked by another talent scout or direct application for this mandate.',
      );
    }

    if ((this.prisma as any).candidateApplication?.findFirst) {
      const activeDirectApp = await (this.prisma as any).candidateApplication.findFirst({
        where: {
          candidateProfileId: candidate.id,
          mandateId: mandate.id,
          referralId: null,
          status: { notIn: ['WITHDRAWN', 'REJECTED'] },
        },
        select: { id: true },
      });
      if (activeDirectApp) {
        throw new ConflictException(
          'This candidate already has an active direct application for this mandate.',
        );
      }
    }

    // 5. Generate secure consent token
    const token = randomBytes(32).toString('hex');
    const ownershipExpiresAt = new Date();
    ownershipExpiresAt.setDate(
      ownershipExpiresAt.getDate() + mandate.ownershipPeriodDays,
    );

    // 6. Transaction: Create or reassign Referral, Consent, and ClaimScope
    const result = await this.prisma.$transaction(async (tx) => {
      const expiresAt = new Date();
      expiresAt.setDate(expiresAt.getDate() + 7); // Consent expires in 7 days

      let referral;
      if (existingReferral) {
        referral = await tx.referral.update({
          where: { id: existingReferral.id },
          data: {
            recruiterId: recruiter.id,
            status: ReferralStatus.PENDING_CONSENT,
            recruiterNote: dto.recruiterNote,
            consentToken: token,
            consentRequestedAt: new Date(),
            activatedAt: null,
            ...agreedRewardTerms(mandate),
          },
        });

        await tx.candidateConsent.update({
          where: { referralId: referral.id },
          data: {
            candidateProfileId: candidate.id,
            status: ConsentStatus.PENDING,
            consentToken: token,
            requestedAt: new Date(),
            respondedAt: null,
            ipAddress: null,
            expiresAt,
          },
        });
      } else {
        referral = await tx.referral.create({
          data: {
            mandateId: mandate.id,
            recruiterId: recruiter.id,
            candidateProfileId: candidate.id,
            status: ReferralStatus.PENDING_CONSENT,
            recruiterNote: dto.recruiterNote,
            consentToken: token, // Note: storing token here too based on schema
            consentRequestedAt: new Date(),
            ...agreedRewardTerms(mandate),
          },
        });

        await tx.candidateConsent.create({
          data: {
            referralId: referral.id,
            candidateProfileId: candidate.id,
            status: ConsentStatus.PENDING,
            consentToken: token,
            expiresAt,
          },
        });
      }

      // Ensure the referring recruiter is tracked as an active participant on non-invite-only mandates
      if (
        mandate.participationType !== 'INVITE_ONLY' &&
        (tx as any).mandateParticipation?.upsert
      ) {
        await (tx as any).mandateParticipation.upsert({
          where: {
            mandateId_recruiterId: {
              mandateId: mandate.id,
              recruiterId: recruiter.id,
            },
          },
          update: { status: 'ACTIVE' },
          create: {
            mandateId: mandate.id,
            recruiterId: recruiter.id,
            status: 'ACTIVE',
          },
        });
      }

      if (existingClaim) {
        await tx.claimScope.update({
          where: { id: existingClaim.id },
          data: {
            referralId: referral.id,
            sourceType: SourceType.RECRUITER_REFERRAL,
            ownedByRecruiterId: recruiter.id,
            status: OwnershipStatus.ACTIVE,
            ownershipStartsAt: new Date(),
            ownershipExpiresAt,
          },
        });
      } else {
        await tx.claimScope.create({
          data: {
            candidateProfileId: candidate.id,
            mandateId: mandate.id,
            orgId: mandate.orgId,
            referralId: referral.id,
            sourceType: SourceType.RECRUITER_REFERRAL,
            ownedByRecruiterId: recruiter.id,
            status: OwnershipStatus.ACTIVE,
            ownershipExpiresAt,
          },
        });
      }

      return referral;
    });

    const resolvedEmployerName =
      resolvePublicEmployer(mandate as any)?.name || mandate.organization.name;

    // 7. Dispatch Email (Fire and forget, don't await so the frontend doesn't hang)
    this.emailService
      .sendConsentRequest({
        toEmail: dto.candidateEmail || candidate.email,
        candidateName: dto.candidateName || candidate.name,
        recruiterName: recruiter.name,
        companyName: resolvedEmployerName,
        mandateTitle: mandate.title,
        consentToken: token,
      })
      .catch((e) => console.error('Email sending failed:', e));

    // 8. In-app notification event for Candidate (email already sent via sendConsentRequest above)
    if (candidate.auth0Sub || candidate.isDemoAccount || isDemoEmail) {
      void this.notificationsService.create({
        userId: candidate.id,
        orgId: mandate.orgId,
        type: 'CONSENT_REQUESTED',
        title: 'New Referral Request',
        body: `${recruiter.name} has referred you for ${mandate.title} at ${resolvedEmployerName}.`,
        entityType: 'REFERRAL',
        entityId: result.id,
        actionUrl: `/candidate/referrals`,
      });
    }

    // 9. Create in-app Notification for Company Admins (M2: no per-referral email spam)
    this.prisma.user
      .findMany({
        where: {
          orgId: mandate.orgId,
          isActive: true,
          role: { in: ['ADMIN', 'HR'] },
        },
        select: { id: true, email: true },
        take: 5,
      })
      .then((admins) => {
        for (const admin of admins) {
          void this.notificationsService.create({
            userId: admin.id,
            orgId: mandate.orgId,
            type: 'REFERRAL_SUBMITTED',
            title: 'New Candidate Referral',
            body: `${recruiter.name} referred a candidate for ${mandate.title}. You will see their details once they accept.`,
            entityType: 'REFERRAL',
            entityId: result.id,
            actionUrl: `/mandates/${mandate.id}/referrals`,
            email: false,
          });
        }
      })
      .catch(() => null);

    return {
      success: true,
      referralId: result.id,
      message: 'Referral submitted and consent email sent.',
    };
  }

  // Get recruiter's referrals (capped with pagination defaults)
  async getMyReferrals(recruiterId: string, limit = 50, offset = 0) {
    const take = Math.min(Math.max(limit || 50, 1), 100);
    const skip = Math.max(offset || 0, 0);
    const recruiter = await this.findRecruiter(recruiterId);
    const resolvedRecruiterId = recruiter ? recruiter.id : recruiterId;

    const rows = await this.prisma.referral.findMany({
      where: { recruiterId: resolvedRecruiterId },
      take,
      skip,
      include: {
        mandate: {
          select: {
            orgId: true,
            title: true,
            ...MANDATE_PUBLIC_EMPLOYER_SELECT,
            compensationMin: true,
            compensationMax: true,
            referralRewardAmount: true,
            referralRewardType: true,
            currency: true,
          },
        },
        candidateProfile: {
          select: { id: true, name: true, email: true, headline: true, resumeUrl: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((row) => sanitizeNestedMandateEmployer(row));
  }

  async resendConsent(recruiterIdOrSub: string, referralId: string) {
    const recruiter = await this.findRecruiter(recruiterIdOrSub);
    if (!recruiter) {
      throw new BadRequestException('Talent scout profile not found');
    }

    const referral = await this.prisma.referral.findFirst({
      where: { id: referralId, recruiterId: recruiter.id },
      omit: { consentToken: false }, // needed for the email below, never returned
      include: {
        mandate: { include: MANDATE_PUBLIC_EMPLOYER_INCLUDE },
        candidateProfile: true,
        consent: true,
      },
    });
    if (!referral) {
      throw new NotFoundException('Referral not found');
    }

    if (
      referral.status !== ReferralStatus.PENDING_CONSENT &&
      referral.status !== ReferralStatus.CONSENT_REQUESTED
    ) {
      throw new BadRequestException(
        'Can only resend consent requests while waiting for candidate response.',
      );
    }

    if (
      referral.consentRequestedAt &&
      Date.now() - new Date(referral.consentRequestedAt).getTime() < 5 * 60 * 1000
    ) {
      throw new BadRequestException(
        'Consent email was already sent recently. Please wait a few minutes before resending.',
      );
    }

    const consentToken = referral.consent?.consentToken || referral.consentToken;
    if (!consentToken) {
      throw new BadRequestException('No consent token exists for this referral');
    }

    const nextExpiresAt = new Date();
    nextExpiresAt.setDate(nextExpiresAt.getDate() + 7);

    await this.prisma.$transaction(async (tx) => {
      await tx.referral.update({
        where: { id: referral.id },
        data: { consentRequestedAt: new Date() },
      });
      if (referral.consent && tx.candidateConsent?.update) {
        await tx.candidateConsent.update({
          where: { id: referral.consent.id },
          data: {
            status: ConsentStatus.PENDING,
            expiresAt: nextExpiresAt,
          },
        });
      }
    });

    const sent = await this.emailService
      .sendConsentRequest({
        toEmail: referral.candidateProfile.email,
        candidateName: referral.candidateProfile.name,
        recruiterName: recruiter.name,
        companyName:
          resolvePublicEmployer(referral.mandate as any)?.name ||
          referral.mandate.organization.name,
        mandateTitle: referral.mandate.title,
        consentToken,
      })
      .catch((e) => {
        console.error('Resend consent email failed:', e);
        return false;
      });

    if (sent === false) {
      await this.prisma.referral
        .update({
          where: { id: referral.id },
          data: { consentRequestedAt: referral.consentRequestedAt },
        })
        .catch(() => null);
      throw new ServiceUnavailableException(
        'Could not resend the consent email right now. Please try again in a moment.',
      );
    }

    return {
      success: true,
      message: 'Consent request resent to candidate.',
    };
  }

  async withdrawReferral(recruiterIdOrSub: string, referralId: string) {
    const recruiter = await this.findRecruiter(recruiterIdOrSub);
    if (!recruiter) {
      throw new BadRequestException('Talent scout profile not found');
    }

    const referral = await this.prisma.referral.findFirst({
      where: { id: referralId, recruiterId: recruiter.id },
      include: {
        consent: true,
        candidateProfile: { select: { name: true, email: true } },
        mandate: {
          select: {
            orgId: true,
            title: true,
            ...MANDATE_PUBLIC_EMPLOYER_SELECT,
          },
        },
      },
    });
    if (!referral) {
      throw new NotFoundException('Referral not found');
    }

    if (
      referral.status !== ReferralStatus.PENDING_CONSENT &&
      referral.status !== ReferralStatus.CONSENT_REQUESTED
    ) {
      throw new BadRequestException(
        'Cannot withdraw a referral once the candidate has already responded.',
      );
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.referral.update({
        where: { id: referral.id },
        data: { status: ReferralStatus.WITHDRAWN },
      });

      if (referral.consent && tx.candidateConsent?.update) {
        await tx.candidateConsent.update({
          where: { id: referral.consent.id },
          data: { status: ConsentStatus.EXPIRED },
        });
      }

      if (tx.claimScope?.deleteMany) {
        await tx.claimScope.deleteMany({
          where: {
            referralId: referral.id,
            candidateProfileId: referral.candidateProfileId,
            mandateId: referral.mandateId,
          },
        });
      }
    });

    if (referral.candidateProfile?.email && this.emailService?.sendReferralWithdrawn) {
      void this.emailService
        .sendReferralWithdrawn({
          toEmail: referral.candidateProfile.email,
          candidateName: referral.candidateProfile.name || 'there',
          recruiterName: recruiter.name || 'A talent scout',
          companyName:
            resolvePublicEmployer(referral.mandate as any)?.name ||
            referral.mandate?.organization?.name ||
            'the company',
          mandateTitle: referral.mandate?.title || 'the role',
        })
        ?.catch((e) => console.error('Withdrawal email failed:', e));
    }

    return {
      success: true,
      message: 'Pending referral withdrawn.',
    };
  }
}

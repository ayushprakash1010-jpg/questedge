import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  GoneException,
  ForbiddenException,
  Logger,
  Optional,
} from '@nestjs/common';
import * as crypto from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import {
  accountEmailFields,
  contactEmail,
  hashEmail,
  isPlaceholderEmail,
} from '../../common/account-email';
import { CONSENTED_REFERRAL_WHERE } from '../../common/candidate-consent';
import {
  CLAIM_REFERRAL_INCLUDE,
  claimForDirectApplication,
  isClaimInForce,
  isOwnApplicationClaim,
  isUnansweredInviteExpired,
} from '../../common/claim-scope';
import { reopenedApplication, saveApplication } from '../../common/save-application';
import { AiScreeningService } from '../ai-screening/ai-screening.service';
import { EmailService } from '../comms/email.service';
import { NotificationsService } from '../notifications/notifications.service';
import { FileCleanupService } from '../file-upload/file-cleanup.service';
import { FileUploadService } from '../file-upload/file-upload.service';
import { JobQueueService } from '../job-queue/job-queue.service';
import {
  buildCandidateBackgroundPatch,
  extractApplicationAttribution,
  formatEducationSummary,
  healDemoHeadlineRecord,
} from '../../common/candidate-profile.util';
import { hasSupportStaffPrivilege } from '../../auth/support-role.util';
import {
  CandidateProfile as CandidateProfileRow,
  ConsentStatus,
  OwnershipStatus,
  Prisma,
  Role,
  SourceType,
} from '@prisma/client';
import {
  UpsertCandidateProfileDto,
  DirectApplyDto,
} from './dto/candidate-portal.dto';
import {
  ERASED_COMPANY_RECORD,
  ERASED_PROFILE,
  erasedEmail,
  planErasure,
} from './candidate-erasure';
import { FilterMandateDto } from '../mandates/dto/filter-mandate.dto';
import { PaginatedResult } from '../mandates/mandates.service';
import { calculateReferralReward, withAgreedReward } from '../rewards/rewards.service';
import { Auth0JwtStrategy } from '../../auth/strategies/auth0-jwt.strategy';
import {
  BGV_EMPLOYER_SELECT,
  bgvEmployerName,
  OFFER_EMPLOYER_SELECT,
} from '../../common/employer-snapshot';
import {
  CANDIDATE_MANDATE_SELECT,
  listedMandateWhere,
} from '../../common/mandate-projection';
import {
  MANDATE_PUBLIC_EMPLOYER_INCLUDE,
  MANDATE_PUBLIC_EMPLOYER_SELECT,
  resolvePublicEmployer,
  sanitizeMandateEmployer,
  sanitizeNestedMandateEmployer,
  shownEmployerMatches,
} from '../../common/organization-profile';

/**
 * What candidates may read about their own applications. The row also holds HR's notes and
 * rejection reason and the AI score, so never return it whole.
 */
const CANDIDATE_APPLICATION_SELECT = {
  id: true,
  status: true,
  appliedAt: true,
  mandateId: true,
  coverLetter: true,
} satisfies Prisma.CandidateApplicationSelect;

/**
 * An application as its owner sees it. Roles published from a hiring plan have no job, so those
 * show the plan's title. The plan behind a job is internal and can name a client the job hides.
 */
function ownApplication<T extends { mandate?: unknown; hiringPlan?: unknown }>(application: T) {
  return {
    ...sanitizeNestedMandateEmployer(application as any),
    hiringPlan: application.mandate ? null : (application.hiringPlan ?? null),
  };
}

/** A profile as queries return it: the unconfirmed email is left out unless asked for. */
type CandidateProfile = Omit<CandidateProfileRow, 'unverifiedEmail'>;

/**
 * Applications made while signed in. A confirmed guest application belongs to whoever owns the
 * email, which an account that never confirmed it hasn't proven to be.
 */
const OWN_APPLICATIONS_ONLY = {
  guestConfirmedAt: null,
} satisfies Prisma.CandidateApplicationWhereInput;

@Injectable()
export class CandidatePortalService {
  private readonly logger = new Logger(CandidatePortalService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly aiScreening: AiScreeningService,
    private readonly notifications: NotificationsService,
    @Optional() private readonly emailService?: EmailService,
    @Optional() private readonly fileUpload?: FileUploadService,
    @Optional() private readonly queue?: JobQueueService,
    @Optional() private readonly fileCleanup?: FileCleanupService,
  ) { }

  // ── Profile ─────────────────────────────────────────────────────

  private assertCanClaimOrRelink(
    target: { auth0Sub?: string | null; email?: string | null },
    callerSub: string,
    cleanEmail: string,
    emailVerified: boolean,
  ): void {
    if (target.auth0Sub === callerSub) {
      return;
    }
    const isVerifiedOwner =
      emailVerified === true &&
      Boolean(cleanEmail) &&
      Boolean(target.email) &&
      target.email!.toLowerCase() === cleanEmail.toLowerCase();

    if (!isVerifiedOwner) {
      throw new ConflictException(
        'This email is associated with a different account. ' +
          'Please verify your email or log in with the original account.',
      );
    }
  }

  /**
   * The email part of saving a profile. An unconfirmed address never goes in `email`: scouts'
   * referrals are matched on that column, so whoever typed the address would receive them.
   */
  private emailFieldsForUpdate(
    current: { email?: string | null },
    cleanEmail: string,
    emailVerified: boolean,
    typedEmail?: string,
  ) {
    if (emailVerified && !isPlaceholderEmail(cleanEmail)) {
      return { email: cleanEmail, emailHash: hashEmail(cleanEmail), unverifiedEmail: null };
    }
    const unconfirmed = isPlaceholderEmail(cleanEmail) ? typedEmail : cleanEmail;
    if (!unconfirmed || current.email?.toLowerCase() === unconfirmed) return {};
    return { unverifiedEmail: unconfirmed };
  }

  /** `unverifiedEmail` is what the person typed at sign-up, while `email` is still a placeholder. */
  async upsertProfile(
    auth0Sub: string,
    email: string,
    dto: UpsertCandidateProfileDto,
    emailVerified: boolean = false,
    unverifiedEmail?: string,
  ): Promise<CandidateProfile> {
    const cleanEmail = email ? email.toLowerCase().trim() : '';
    if (!cleanEmail)
      throw new BadRequestException('Email is required to create a profile.');
    const typedEmail = isPlaceholderEmail(unverifiedEmail)
      ? undefined
      : unverifiedEmail?.toLowerCase().trim();

    const emailHash = hashEmail(cleanEmail);
    const cleanPhone = dto.phone ? dto.phone.trim() : null;
    const phoneHash = cleanPhone
      ? crypto.createHash('sha256').update(cleanPhone).digest('hex')
      : null;

    // 1. Resolve existing profile across auth0Sub, emailHash, or cleanEmail
    const existingBySub = auth0Sub
      ? await this.prisma.candidateProfile.findUnique({ where: { auth0Sub } })
      : null;

    if (auth0Sub && !existingBySub) {
      if (this.prisma.user) {
        const existingUser = await this.prisma.user.findUnique({
          where: { auth0Sub },
        });
        if (existingUser) {
          throw new ConflictException(
            'User is already registered as a company user',
          );
        }
      }
      // Note: Recruiter users are permitted to hold a candidate profile to support recruiter self-apply.
    }

    let existingByHash = await this.prisma.candidateProfile.findUnique({
      where: { emailHash },
    });

    if (!existingByHash) {
      existingByHash = await this.prisma.candidateProfile.findFirst({
        where: { email: { equals: cleanEmail, mode: 'insensitive' } },
      });
    }

    const rawSkills = dto.skills ?? [];
    const normalizedSkills = Array.isArray(rawSkills)
      ? rawSkills
        .map((s: any) =>
          typeof s === 'string' ? s.trim() : s?.name?.trim() || '',
        )
        .filter(Boolean)
      : [];

    const cleanHeadline =
      typeof dto.headline === 'string'
        ? dto.headline.trim().slice(0, 1000)
        : dto.headline;

    const cleanResumeSummary =
      typeof dto.resumeSummary === 'string'
        ? dto.resumeSummary.trim().slice(0, 2000)
        : undefined;

    const data = {
      name: dto.name,
      phone: cleanPhone,
      headline: cleanHeadline,
      currentCompany: dto.currentCompany,
      currentDesignation: dto.currentDesignation,
      experienceYears: dto.experienceYears ?? undefined,
      skills: normalizedSkills,
      education: dto.education ?? [],
      certifications: dto.certifications ?? [],
      projects: dto.projects ?? [],
      currentLocation: dto.currentLocation,
      preferredLocations: dto.preferredLocations ?? [],
      currentCtc: dto.currentCtc ?? undefined,
      expectedCtc: dto.expectedCtc ?? undefined,
      noticePeriodDays: dto.noticePeriodDays,
      preferredRoles: dto.preferredRoles ?? [],
      preferredIndustries: dto.preferredIndustries ?? [],
      workModel: dto.workModel,
      profileLinks: dto.profileLinks ?? {},
      ...(cleanResumeSummary !== undefined
        ? { resumeSummary: cleanResumeSummary || null }
        : {}),
    };

    // 2. Resolve target canonical profile and handle merging if needed
    let canonical = existingByHash || existingBySub;

    if (
      existingBySub &&
      existingByHash &&
      existingBySub.id !== existingByHash.id
    ) {
      this.assertCanClaimOrRelink(
        existingByHash,
        auth0Sub,
        cleanEmail,
        emailVerified,
      );

      // Reassign foreign key dependencies from existingBySub to existingByHash
      const tempId = existingBySub.id;
      const targetId = existingByHash.id;

      await Promise.allSettled([
        this.prisma.candidateApplication.updateMany({
          where: { candidateProfileId: tempId },
          data: { candidateProfileId: targetId },
        }),
        this.prisma.candidateConsent.updateMany({
          where: { candidateProfileId: tempId },
          data: { candidateProfileId: targetId },
        }),
        this.prisma.savedJob.updateMany({
          where: { candidateProfileId: tempId },
          data: { candidateProfileId: targetId },
        }),
        this.prisma.referral.updateMany({
          where: { candidateProfileId: tempId },
          data: { candidateProfileId: targetId },
        }),
        this.prisma.claimScope.updateMany({
          where: { candidateProfileId: tempId },
          data: { candidateProfileId: targetId },
        }),
      ]);

      // Safely delete temporary profile
      await this.prisma.candidateProfile
        .delete({ where: { id: tempId } })
        .catch(() => { });
      canonical = existingByHash;
    }

    // 3. Prevent phoneHash unique constraint collisions across candidate profiles
    let safePhoneHash = phoneHash;
    if (phoneHash) {
      const phoneConflict = await this.prisma.candidateProfile.findUnique({
        where: { phoneHash },
      });
      if (phoneConflict && phoneConflict.id !== canonical?.id) {
        safePhoneHash = canonical?.phoneHash ?? null;
      }
    }

    // 4. Update existing profile
    if (canonical) {
      // Never link/overwrite an existing profile (claimed OR unclaimed referral stub) unless
      // the caller already owns auth0Sub OR proved ownership via a verified matching email.
      if (canonical.auth0Sub !== auth0Sub) {
        this.assertCanClaimOrRelink(
          canonical,
          auth0Sub,
          cleanEmail,
          emailVerified,
        );
        this.logger.log(
          `Linking verified account email ${cleanEmail}: ${canonical.auth0Sub ?? 'unclaimed'} -> ${auth0Sub}`,
        );
      }

      const saved = await this.prisma.candidateProfile.update({
        where: { id: canonical.id },
        data: {
          auth0Sub,
          ...this.emailFieldsForUpdate(canonical, cleanEmail, emailVerified, typedEmail),
          phoneHash: safePhoneHash ?? canonical.phoneHash,
          ...data,
          isProfileComplete: this.isProfileComplete(dto),
        },
      });
      if (auth0Sub) Auth0JwtStrategy.invalidateCache(auth0Sub);
      await this.linkGuestApplicationsForVerifiedProfile(saved, emailVerified);
      return saved;
    }

    // 5. Create new profile with P2002 conflict fallback
    const newEmail = isPlaceholderEmail(cleanEmail)
      ? { email: cleanEmail, unverifiedEmail: typedEmail ?? null }
      : accountEmailFields(`${auth0Sub}@placeholder.com`, cleanEmail, emailVerified);
    try {
      const created = await this.prisma.candidateProfile.create({
        data: {
          auth0Sub,
          ...newEmail,
          emailHash: hashEmail(newEmail.email),
          phoneHash: safePhoneHash,
          ...data,
          isProfileComplete: this.isProfileComplete(dto),
        },
      });
      if (auth0Sub) Auth0JwtStrategy.invalidateCache(auth0Sub);
      await this.linkGuestApplicationsForVerifiedProfile(created, emailVerified);
      return created;
    } catch (err: any) {
      if (err?.code === 'P2002') {
        const fallback = await this.prisma.candidateProfile.findFirst({
          where: {
            OR: [
              { emailHash },
              { email: { equals: cleanEmail, mode: 'insensitive' } },
              ...(auth0Sub ? [{ auth0Sub }] : []),
            ],
          },
        });
        if (fallback) {
          this.assertCanClaimOrRelink(
            fallback,
            auth0Sub,
            cleanEmail,
            emailVerified,
          );

          const relinked = await this.prisma.candidateProfile.update({
            where: { id: fallback.id },
            data: {
              auth0Sub,
              ...this.emailFieldsForUpdate(fallback, cleanEmail, emailVerified, typedEmail),
              ...data,
              isProfileComplete: this.isProfileComplete(dto),
            },
          });
          if (auth0Sub) Auth0JwtStrategy.invalidateCache(auth0Sub);
          await this.linkGuestApplicationsForVerifiedProfile(relinked, emailVerified);
          return relinked;
        }
      }
      throw err;
    }
  }

  /**
   * Safely links prior unauthenticated Guest Apply applications matching a verified
   * candidate email so users can track their status after creating an account.
   * Explicitly skips HR manual-intake rows (`Medium: manual_intake`) so org-private
   * manual records never auto-expose a user's global profile/resume (H1 invariant).
   */
  private async linkGuestApplicationsForVerifiedProfile(
    profile: { id: string; email?: string | null },
    emailVerified: boolean,
  ): Promise<void> {
    if (!emailVerified || !profile?.id || !profile?.email) return;
    const cleanEmail = profile.email.trim().toLowerCase();
    if (!cleanEmail || isPlaceholderEmail(cleanEmail)) return;
    if (
      !this.prisma.candidateApplication?.findMany ||
      !this.prisma.candidateApplication?.updateMany
    ) {
      return;
    }

    try {
      const candidates = await this.prisma.candidateApplication.findMany({
        where: {
          candidateProfileId: null,
          referralId: null,
          sourceType: 'DIRECT_APPLICATION',
          // The account already existed, so only the link we emailed may add these to it
          guestConfirmTokenHash: null,
          candidate: {
            email: { equals: cleanEmail, mode: 'insensitive' },
          },
        },
        select: {
          id: true,
          mandateId: true,
          hiringPlanId: true,
          candidate: { select: { notes: true } },
        },
      });

      const eligible = candidates
        .filter((app) => {
          const scopeId =
            app.mandateId || (app.hiringPlanId ? `hp_${app.hiringPlanId}` : null);
          const attr = extractApplicationAttribution(app.candidate?.notes, scopeId);
          return attr.utmMedium !== 'manual_intake';
        });

      if (eligible.length > 0) {
        await this.prisma.candidateApplication.updateMany({
          where: {
            id: { in: eligible.map((app) => app.id) },
            candidateProfileId: null,
            referralId: null,
          },
          data: { candidateProfileId: profile.id, guestConfirmedAt: new Date() },
        });
      }
    } catch (err: any) {
      this.logger.warn(
        `Failed to link guest applications for profile ${profile.id}: ${err?.message || err}`,
      );
    }
  }

  async getMyProfile(
    auth0Sub: string,
    email?: string,
    emailVerified: boolean = false,
  ): Promise<CandidateProfile> {
    let profile = await this.prisma.candidateProfile.findUnique({
      where: { auth0Sub },
      include: {
        _count: {
          select: {
            referrals: true,
            applications: true,
            savedJobs: true,
            consents: true,
          },
        },
      },
    });

    if (
      profile &&
      emailVerified &&
      email &&
      !isPlaceholderEmail(email) &&
      isPlaceholderEmail(profile.email)
    ) {
      await this.saveConfirmedEmail(profile, email.toLowerCase().trim());
    }

    if (!profile && emailVerified && email && !isPlaceholderEmail(email)) {
      const cleanEmail = email.toLowerCase().trim();
      const emailHash = hashEmail(cleanEmail);

      const matchedByEmail = await this.prisma.candidateProfile.findFirst({
        where: {
          OR: [
            { emailHash },
            { email: { equals: cleanEmail, mode: 'insensitive' } },
          ],
        },
        include: {
          _count: {
            select: {
              referrals: true,
              applications: true,
              savedJobs: true,
              consents: true,
            },
          },
        },
      });

      if (matchedByEmail && (!matchedByEmail.auth0Sub || matchedByEmail.auth0Sub === auth0Sub)) {
        // Only link an unclaimed stub (or own profile) after confirmed email verification
        profile = !matchedByEmail.auth0Sub
          ? await this.prisma.candidateProfile.update({
              where: { id: matchedByEmail.id },
              data: { auth0Sub },
              include: {
                _count: {
                  select: {
                    referrals: true,
                    applications: true,
                    savedJobs: true,
                    consents: true,
                  },
                },
              },
            })
          : matchedByEmail;
      }
    }

    if (!profile)
      throw new NotFoundException(
        'Candidate profile not found. Please create one first.',
      );

    await this.consolidateCandidateProfiles(profile.id, emailVerified).catch((err) =>
      this.logger.warn(`Failed to consolidate candidate profiles: ${err.message}`),
    );

    await healDemoHeadlineRecord(profile, (id, headline) =>
      this.prisma.candidateProfile.update({ where: { id }, data: { headline } }),
    );

    return profile;
  }

  async getOrCreateProfile(
    auth0Sub: string,
    email?: string,
    name?: string,
    emailVerified: boolean = false,
    unverifiedEmail?: string,
  ): Promise<CandidateProfile> {
    try {
      return await this.getMyProfile(auth0Sub, email, emailVerified);
    } catch (err) {
      if (!(err instanceof NotFoundException)) {
        throw err;
      }
      const cleanEmail =
        email && emailVerified && !isPlaceholderEmail(email)
          ? email.toLowerCase().trim()
          : `${(auth0Sub || 'user').replace(/[^a-zA-Z0-9]/g, '_')}@questedge.user`;
      const fallbackName = name || (unverifiedEmail || cleanEmail).split('@')[0] || 'User';
      return await this.upsertProfile(
        auth0Sub,
        cleanEmail,
        { name: fallbackName } as any,
        emailVerified,
        unverifiedEmail,
      );
    }
  }

  /**
   * The person has now confirmed their email. If a scout referred that address in the meantime,
   * the referral sits on a separate unclaimed profile, so bring its records over first.
   */
  private async saveConfirmedEmail(
    profile: CandidateProfile,
    cleanEmail: string,
  ): Promise<void> {
    const emailHash = hashEmail(cleanEmail);
    try {
      const holder = await this.prisma.candidateProfile.findFirst({
        where: {
          id: { not: profile.id },
          OR: [{ emailHash }, { email: { equals: cleanEmail, mode: 'insensitive' } }],
        },
      });
      // Another login already owns this address, so leave both accounts as they are
      if (holder?.auth0Sub) return;
      if (holder) await this.absorbProfiles(profile, [holder]);
      await this.prisma.candidateProfile.update({
        where: { id: profile.id },
        data: { email: cleanEmail, emailHash, unverifiedEmail: null },
      });
      Object.assign(profile, { email: cleanEmail, emailHash });
    } catch (err: any) {
      this.logger.warn(
        `Could not save the confirmed email of profile ${profile.id}: ${err?.code || err?.message}`,
      );
    }
  }

  /** Merges profiles that belong to the same person. Matches by email only once it is confirmed. */
  async consolidateCandidateProfiles(
    canonicalId: string,
    emailVerified = false,
  ): Promise<string[]> {
    const canonical = await this.prisma.candidateProfile.findUnique({
      where: { id: canonicalId },
    });
    if (!canonical) return [canonicalId];

    const demoEmailEnv = process.env.DEMO_EMAIL?.trim().toLowerCase();
    const isDemo =
      canonical.isDemoAccount ||
      Boolean(demoEmailEnv && canonical.email?.toLowerCase() === demoEmailEnv) ||
      Boolean(
        process.env.DEMO_AUTH0_SUB?.trim() &&
        canonical.auth0Sub === process.env.DEMO_AUTH0_SUB?.trim(),
      );

    const duplicates = await this.prisma.candidateProfile.findMany({
      where: {
        id: { not: canonical.id },
        OR: [
          ...(canonical.auth0Sub ? [{ auth0Sub: canonical.auth0Sub }] : []),
          ...(emailVerified || isDemo
            ? [
                { emailHash: canonical.emailHash },
                { email: { equals: canonical.email, mode: 'insensitive' as const } },
              ]
            : []),
          ...(isDemo ? [{ isDemoAccount: true }] : []),
        ],
      },
    });

    if (duplicates.length === 0) return [canonical.id];
    await this.absorbProfiles(canonical, duplicates);
    return [canonical.id];
  }

  /** Moves everything on the duplicates to the canonical profile, then deletes them. */
  private async absorbProfiles(
    canonical: CandidateProfile,
    duplicates: CandidateProfile[],
  ): Promise<void> {
    for (const dup of duplicates) {
      await this.prisma.referral
        .updateMany({
          where: { candidateProfileId: dup.id },
          data: { candidateProfileId: canonical.id },
        })
        .catch((e) => this.logger.warn(`Referral reassign error: ${e.message}`));

      await this.prisma.candidateConsent
        .updateMany({
          where: { candidateProfileId: dup.id },
          data: { candidateProfileId: canonical.id },
        })
        .catch((e) => this.logger.warn(`Consent reassign error: ${e.message}`));

      await this.prisma.candidateApplication
        .updateMany({
          where: { candidateProfileId: dup.id },
          data: { candidateProfileId: canonical.id },
        })
        .catch((e) => this.logger.warn(`Application reassign error: ${e.message}`));

      await this.prisma.candidateApplication
        .updateMany({
          where: { guestConfirmProfileId: dup.id },
          data: { guestConfirmProfileId: canonical.id },
        })
        .catch((e) => this.logger.warn(`Guest application reassign error: ${e.message}`));

      const dupJobs = await this.prisma.savedJob
        .findMany({ where: { candidateProfileId: dup.id } })
        .catch(() => []);
      for (const job of dupJobs) {
        const exists = await this.prisma.savedJob.findUnique({
          where: {
            candidateProfileId_mandateId: {
              candidateProfileId: canonical.id,
              mandateId: job.mandateId,
            },
          },
        });
        if (exists) {
          await this.prisma.savedJob.delete({ where: { id: job.id } }).catch(() => { });
        } else {
          await this.prisma.savedJob
            .update({
              where: { id: job.id },
              data: { candidateProfileId: canonical.id },
            })
            .catch(() => { });
        }
      }

      const dupClaims = await this.prisma.claimScope
        .findMany({ where: { candidateProfileId: dup.id } })
        .catch(() => []);
      for (const claim of dupClaims) {
        const exists = await this.prisma.claimScope.findUnique({
          where: {
            candidateProfileId_mandateId: {
              candidateProfileId: canonical.id,
              mandateId: claim.mandateId,
            },
          },
        });
        if (exists) {
          await this.prisma.claimScope.delete({ where: { id: claim.id } }).catch(() => { });
        } else {
          await this.prisma.claimScope
            .update({
              where: { id: claim.id },
              data: { candidateProfileId: canonical.id },
            })
            .catch(() => { });
        }
      }

      if (dup.resumeUrl && !canonical.resumeUrl) {
        await this.prisma.candidateProfile
          .update({
            where: { id: canonical.id },
            data: { resumeUrl: dup.resumeUrl },
          })
          .catch(() => { });
      }

      await this.prisma.candidateProfile
        .delete({ where: { id: dup.id } })
        .catch((e) => this.logger.warn(`CandidateProfile delete dup error: ${e.message}`));
    }
  }

  async parseResumeText(text: string, orgId?: string): Promise<any> {
    return this.aiScreening.parseResumeToProfile(text, orgId);
  }

  async updateResume(
    candidateId: string,
    resumeUrl: string,
  ): Promise<CandidateProfile> {
    const cleanKey = (resumeUrl || '').trim();
    const safeCandidateId = candidateId.replace(/[^a-zA-Z0-9_-]/g, '');
    const expectedPrefix = `resumes/${safeCandidateId}/`;
    if (
      !cleanKey ||
      !cleanKey.startsWith(expectedPrefix) ||
      cleanKey.includes('..') ||
      cleanKey.includes('\\') ||
      cleanKey.includes('?') ||
      cleanKey.includes('\0')
    ) {
      throw new BadRequestException(
        'Invalid resume storage key. Please upload your resume via the resume upload endpoint.',
      );
    }
    return this.prisma.candidateProfile.update({
      where: { id: candidateId },
      data: { resumeUrl: cleanKey },
    });
  }

  async deleteMyResume(candidateId: string, emailVerified = false) {
    const profile = await this.prisma.candidateProfile.findUnique({
      where: { id: candidateId },
    });
    if (!profile) {
      throw new NotFoundException('Candidate profile not found');
    }

    const duplicateProfiles = await this.findDuplicateProfiles(profile, false, emailVerified);
    const allProfileIds = [candidateId, ...duplicateProfiles.map((d) => d.id)];
    const resumeKeysToDelete = Array.from(
      new Set(
        [profile.resumeUrl, ...duplicateProfiles.map((d) => d.resumeUrl)].filter(
          (k): k is string => Boolean(k),
        ),
      ),
    );
    for (const resumeKey of resumeKeysToDelete) {
      await this.deleteOwnedResumeFileIfUnused(resumeKey);
    }

    await this.prisma.candidateProfile.update({
      where: { id: candidateId },
      data: { resumeUrl: null, resumeSummary: null },
    });
    if (
      duplicateProfiles.length > 0 &&
      (this.prisma.candidateProfile as any).updateMany
    ) {
      await this.prisma.candidateProfile
        .updateMany({
          where: { id: { in: duplicateProfiles.map((d) => d.id) } },
          data: { resumeUrl: null, resumeSummary: null },
        })
        .catch((err: any) =>
          this.logger.warn(
            `Failed to clear duplicate profile resume fields for ${candidateId}: ${err?.message || err}`,
          ),
        );
    }

    const linkedIds = await this.collectLinkedRankingIds(
      allProfileIds,
      this.companyRecordsOf(allProfileIds, profile.email, emailVerified),
      false,
    );
    await this.scrubCachedResumeFromRankings(linkedIds);

    return { success: true, resumeUrl: null };
  }

  private async deleteOwnedResumeFileIfUnused(
    resumeKey?: string | null,
  ): Promise<void> {
    if (
      !resumeKey ||
      !resumeKey.startsWith('resumes/') ||
      resumeKey.includes('..')
    ) {
      return;
    }
    const sharedRecruiterCount = this.prisma.recruiterProfile?.count
      ? await this.prisma.recruiterProfile
          .count({ where: { resumeUrl: resumeKey } })
          .catch(() => 1)
      : 0;
    if (sharedRecruiterCount === 0) {
      await this.fileUpload
        ?.deleteFile(resumeKey)
        .catch((err: any) =>
          this.logger.warn(
            `Failed to delete resume object ${resumeKey}: ${err?.message || err}`,
          ),
        );
    }
  }

  private async findDuplicateProfiles(
    profile: {
      id: string;
      auth0Sub?: string | null;
      emailHash?: string | null;
      email?: string | null;
    },
    strict = false,
    emailVerified = false,
  ): Promise<CandidateProfile[]> {
    const duplicateFilters: any[] = [];
    if (profile.auth0Sub) duplicateFilters.push({ auth0Sub: profile.auth0Sub });
    if (emailVerified && profile.emailHash) {
      duplicateFilters.push({ emailHash: profile.emailHash });
    }
    if (emailVerified && profile.email && !profile.email.endsWith('@deleted.questedge.local')) {
      duplicateFilters.push({
        email: { equals: profile.email, mode: 'insensitive' },
      });
    }
    if (
      duplicateFilters.length === 0 ||
      !(this.prisma.candidateProfile as any).findMany
    ) {
      return [];
    }
    try {
      const dups = await this.prisma.candidateProfile.findMany({
        where: { id: { not: profile.id }, OR: duplicateFilters },
      });
      return Array.isArray(dups) ? dups : [];
    } catch (err: any) {
      this.logger.warn(
        `Duplicate profile lookup failed for ${profile.id}: ${err?.message || err}`,
      );
      if (strict) throw err;
      return [];
    }
  }

  /**
   * The records companies hold about this person: those made by their own applications and, once
   * they have confirmed their email, any others that use it.
   */
  private companyRecordsOf(
    profileIds: string[],
    email: string | null | undefined,
    emailVerified: boolean,
  ): Prisma.CandidateWhereInput {
    const isTheirs = { candidateProfileId: { in: profileIds } };
    const fromApplications: Prisma.CandidateWhereInput = {
      applications: { some: isTheirs, every: isTheirs },
    };
    return emailVerified && email && !email.endsWith('@deleted.questedge.local')
      ? { OR: [{ email: { equals: email, mode: 'insensitive' } }, fromApplications] }
      : fromApplications;
  }

  /**
   * Collects CandidateProfile, Referral, and legacy Candidate IDs associated with a candidate
   * so resume-ranking cache scrubbing hits every possible reference row.
   */
  private async collectLinkedRankingIds(
    profileIds: string[],
    companyRecords: Prisma.CandidateWhereInput,
    strict = false,
  ): Promise<string[]> {
    const linkedIds = new Set<string>(profileIds);
    if ((this.prisma as any).referral?.findMany) {
      try {
        const linkedReferrals = await this.prisma.referral.findMany({
          where: { candidateProfileId: { in: profileIds } },
          select: { id: true },
        });
        for (const r of linkedReferrals || []) {
          if (r?.id) linkedIds.add(r.id);
        }
      } catch (err: any) {
        this.logger.warn(
          `Referral ID lookup failed during cleanup for ${profileIds.join(',')}: ${err?.message || err}`,
        );
        if (strict) throw err;
      }
    }
    if ((this.prisma as any).candidate?.findMany) {
      try {
        const legacyCandidates = await this.prisma.candidate.findMany({
          where: companyRecords,
          select: { id: true },
        });
        for (const lc of legacyCandidates || []) {
          if (lc?.id) linkedIds.add(lc.id);
        }
      } catch (err: any) {
        this.logger.warn(
          `Legacy candidate ID lookup failed during cleanup: ${err?.message || err}`,
        );
        if (strict) throw err;
      }
    }
    return Array.from(linkedIds);
  }

  /**
   * Removes cached raw CV text (`_cachedResumeText`, `_cachedResumeSource`) from
   * `resumeRankingResult.scoreBreakdown` rows on resume deletion or GDPR/DPDP erasure.
   */
  private async scrubCachedResumeFromRankings(
    candidateIds: string[],
    anonymizeCandidateName = false,
  ): Promise<void> {
    const rankingRepo = (this.prisma as any).resumeRankingResult;
    if (!rankingRepo?.findMany || !rankingRepo?.update || candidateIds.length === 0) {
      return;
    }
    try {
      const matchingRows = await rankingRepo.findMany({
        where: {
          OR: [
            { candidateId: { in: candidateIds } },
            { referralId: { in: candidateIds } },
          ],
        },
        select: { id: true, scoreBreakdown: true },
      });
      if (!Array.isArray(matchingRows) || matchingRows.length === 0) return;

      for (const row of matchingRows) {
        const bd =
          row?.scoreBreakdown && typeof row.scoreBreakdown === 'object'
            ? { ...(row.scoreBreakdown as Record<string, any>) }
            : {};
        delete bd._cachedResumeText;
        delete bd._cachedResumeSource;
        if (anonymizeCandidateName) {
          for (const key of Object.keys(bd)) {
            const val = bd[key];
            if (
              val &&
              typeof val === 'object' &&
              !Array.isArray(val) &&
              ('evidence' in val || 'comment' in val)
            ) {
              bd[key] = {
                ...val,
                ...('evidence' in val ? { evidence: [] } : {}),
                ...('comment' in val ? { comment: '' } : {}),
              };
            }
          }
          if (Array.isArray(bd.knockoutChecks)) {
            bd.knockoutChecks = bd.knockoutChecks.map((c: any) =>
              c && typeof c === 'object' ? { ...c, reason: '' } : c,
            );
          }
          if ('disqualificationReason' in bd) {
            bd.disqualificationReason = null;
          }
          if ('verificationFlags' in bd) {
            bd.verificationFlags = [];
          }
        }
        try {
          await rankingRepo.update({
            where: { id: row.id },
            data: {
              scoreBreakdown: bd as any,
              ...(anonymizeCandidateName
                ? {
                    candidateName: 'Deleted Candidate',
                    strengths: [],
                    gaps: [],
                    standoutFactors: [],
                    comparisonNote: null,
                    recommendation: null,
                  }
                : {}),
            },
          });
        } catch (err: any) {
          this.logger.warn(
            `Failed to scrub ranking result row ${row.id}: ${err?.message || err}`,
          );
        }
      }
    } catch (err: any) {
      this.logger.warn(
        `Failed to scrub cached resume texts from rankings: ${err?.message || err}`,
      );
    }
  }

  /**
   * Retrieves candidate resume key after verifying that the caller is authorized to view it (P2-06).
   * - Candidate can view their own resume.
   * - Company users can view resumes of candidates who applied to their company, or who accepted
   *   a referral to it.
   * - Recruiters can view resumes of candidates they referred.
   */
  async getCandidateResumeKeyWithAuth(
    user: any,
    candidateId: string,
  ): Promise<{ resumeKey: string; candidateName: string }> {
    // 1. Check CandidateProfile first (referrals & candidate portal users)
    const profile = await this.prisma.candidateProfile.findUnique({
      where: { id: candidateId },
    });

    if (profile && profile.resumeUrl) {
      const candidateName = profile.name || 'Candidate';
      // Candidate themselves
      if (user.auth0Sub && profile.auth0Sub === user.auth0Sub) {
        return { resumeKey: profile.resumeUrl, candidateName };
      }

      // Company user: Candidate has an application or referral with their organization
      if (user.orgId) {
        const hasApplication = await this.prisma.candidateApplication.findFirst({
          where: {
            OR: [
              { candidateProfileId: candidateId, hiringPlan: { orgId: user.orgId } },
              { candidateProfileId: candidateId, mandate: { orgId: user.orgId } },
              { candidateId, hiringPlan: { orgId: user.orgId } },
              { candidateId, mandate: { orgId: user.orgId } },
            ],
            // An application made from a referral depends on that referral's consent, below
            referralId: null,
          },
        });
        if (hasApplication) return { resumeKey: profile.resumeUrl, candidateName };

        const hasReferral = await this.prisma.referral.findFirst({
          where: {
            candidateProfileId: candidateId,
            mandate: { orgId: user.orgId },
            AND: [CONSENTED_REFERRAL_WHERE],
          },
        });
        if (hasReferral) return { resumeKey: profile.resumeUrl, candidateName };
      }

      // Recruiter: Recruiter referred this candidate
      if (user.auth0Sub) {
        const recruiterProfile = await this.prisma.recruiterProfile.findUnique({
          where: { auth0Sub: user.auth0Sub },
        });
        if (recruiterProfile) {
          const hasReferral = await this.prisma.referral.findFirst({
            where: {
              candidateProfileId: candidateId,
              recruiterId: recruiterProfile.id,
            },
          });
          if (hasReferral) return { resumeKey: profile.resumeUrl, candidateName };
        }
      }

      // Platform / Support Admin
      if (hasSupportStaffPrivilege(user)) {
        return { resumeKey: profile.resumeUrl, candidateName };
      }
    }

    // 2. Check Candidate table (direct ATS / job board applications)
    const directCandidate = await this.prisma.candidate.findUnique({
      where: { id: candidateId },
    });

    if (directCandidate && directCandidate.resumeUrl) {
      const candidateName = directCandidate.name || 'Candidate';
      if (user.orgId && directCandidate.orgId === user.orgId) {
        return { resumeKey: directCandidate.resumeUrl, candidateName };
      }
      if (hasSupportStaffPrivilege(user)) {
        return { resumeKey: directCandidate.resumeUrl, candidateName };
      }
      if (
        user.emailVerified === true &&
        user.email &&
        !user.email.includes('@placeholder.com') &&
        user.email.toLowerCase() === directCandidate.email.toLowerCase()
      ) {
        return { resumeKey: directCandidate.resumeUrl, candidateName };
      }
    }

    if ((!profile || !profile.resumeUrl) && (!directCandidate || !directCandidate.resumeUrl)) {
      throw new NotFoundException('No resume uploaded for this candidate.');
    }

    throw new ForbiddenException(
      'You do not have permission to access this candidate resume.',
    );
  }

  // ── Job Discovery ────────────────────────────────────────────────

  async discoverJobs(
    candidateId: string,
    filter: FilterMandateDto,
    viewerIsDemo = false,
  ): Promise<PaginatedResult<any>> {
    const page = filter.page ?? 1;
    const limit = Math.min(filter.limit ?? 20, 100);
    const skip = (page - 1) * limit;

    const now = new Date();
    const where: any = {
      status: 'ACTIVE',
      ...listedMandateWhere(viewerIsDemo),
      AND: [
        {
          OR: [
            { applicationDeadline: null },
            { applicationDeadline: { gte: now } },
          ],
        },
      ],
    };

    if (filter.q) {
      where.AND.push({
        OR: [
          { title: { contains: filter.q, mode: 'insensitive' } },
          { description: { contains: filter.q, mode: 'insensitive' } },
          ...shownEmployerMatches(filter.q),
        ],
      });
    }
    if (filter.location)
      where.location = { contains: filter.location, mode: 'insensitive' };
    if (filter.workModel) where.workModel = filter.workModel;
    // Candidate job discovery intentionally ignores minReward/reward filters so
    // candidates cannot infer undisclosed referral bounty tiers via search params.

    const [mandates, total, savedJobIds] = await Promise.all([
      this.prisma.mandate.findMany({
        where,
        skip,
        take: limit,
        orderBy: { publishedAt: 'desc' },
        select: CANDIDATE_MANDATE_SELECT,
      }),
      this.prisma.mandate.count({ where }),
      this.prisma.savedJob.findMany({
        where: { candidateProfileId: candidateId },
        select: { mandateId: true },
      }),
    ]);

    const savedSet = new Set(savedJobIds.map((s) => s.mandateId));

    return {
      data: mandates.map((m) => ({
        ...sanitizeMandateEmployer(m),
        isSaved: savedSet.has(m.id),
      })),
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
        hasNextPage: skip + limit < total,
        hasPreviousPage: page > 1,
      },
    };
  }

  // ── Saved Jobs ───────────────────────────────────────────────────

  async toggleSaveJob(
    candidateId: string,
    mandateId: string,
  ): Promise<{ saved: boolean }> {
    const mandate = await this.prisma.mandate.findUnique({
      where: { id: mandateId },
    });
    if (!mandate) throw new NotFoundException('Mandate not found.');

    const existing = await this.prisma.savedJob.findUnique({
      where: {
        candidateProfileId_mandateId: {
          candidateProfileId: candidateId,
          mandateId,
        },
      },
    });

    if (existing) {
      await this.prisma.savedJob.delete({ where: { id: existing.id } });
      return { saved: false };
    }
    if (mandate.participationType === 'INVITE_ONLY') {
      throw new NotFoundException('Mandate not found.');
    }

    await this.prisma.savedJob.create({
      data: { candidateProfileId: candidateId, mandateId },
    });
    return { saved: true };
  }

  async getSavedJobs(candidateId: string) {
    const candidateIds = await this.consolidateCandidateProfiles(candidateId).catch(() => [candidateId]);
    const rows = await this.prisma.savedJob.findMany({
      where: {
        candidateProfileId: { in: candidateIds },
        // Saved while it was open to everyone
        mandate: { participationType: { not: 'INVITE_ONLY' } },
      },
      orderBy: { savedAt: 'desc' },
      include: {
        mandate: {
          select: CANDIDATE_MANDATE_SELECT,
        },
      },
    });
    return rows.map((row) => sanitizeNestedMandateEmployer(row));
  }

  /**
   * The company's own record of this person. Found by email only once the email is confirmed, so
   * nobody can attach themselves to someone else's record by typing that person's address.
   */
  private async findCompanyRecord(
    orgId: string,
    profile: { id: string; email: string },
    emailVerified: boolean,
  ) {
    const byEmail =
      emailVerified || isPlaceholderEmail(profile.email)
        ? await this.prisma.candidate.findFirst({ where: { orgId, email: profile.email } })
        : null;
    return (
      byEmail ??
      this.prisma.candidate.findFirst({
        where: { orgId, applications: { some: { candidateProfileId: profile.id } } },
      })
    );
  }

  /**
   * The email a company sees for an applicant. While it is unconfirmed, the company still needs a
   * way to reach them, but it must not take over a record that already uses the address.
   */
  private async companyRecordContact(
    orgId: string,
    profile: { id: string; email: string; unverifiedEmail?: string | null },
    record: { email: string } | null,
    emailVerified: boolean,
  ): Promise<{ email?: string; notes?: string }> {
    if (emailVerified) {
      return record && isPlaceholderEmail(record.email) && !isPlaceholderEmail(profile.email)
        ? { email: profile.email }
        : {};
    }
    if (record) return {};
    const contact = contactEmail(profile);
    if (!contact) return {};
    const taken = await this.prisma.candidate.findFirst({
      where: { orgId, email: { equals: contact, mode: 'insensitive' } },
      select: { id: true },
    });
    if (!taken) return { email: contact };
    return {
      email: isPlaceholderEmail(profile.email) ? profile.email : `${profile.id}@placeholder.com`,
      notes: `Email given at sign-up, not confirmed yet: ${contact}`,
    };
  }

  async applyDirectly(
    candidateProfileId: string,
    mandateId: string,
    dto: DirectApplyDto,
    isRecruiter: boolean = false,
    emailVerified: boolean = false,
  ) {
    const [mandate, candidateProfile, existingApp] = await Promise.all([
      this.prisma.mandate.findUnique({
        where: { id: mandateId },
        include: MANDATE_PUBLIC_EMPLOYER_INCLUDE,
      }),
      this.prisma.candidateProfile.findUnique({
        where: { id: candidateProfileId },
        omit: { unverifiedEmail: false },
      }),
      this.prisma.candidateApplication.findFirst({
        where: {
          candidateProfileId,
          mandateId,
          status: { not: 'WITHDRAWN' },
        },
      }),
    ]);

    if (!mandate || mandate.participationType === 'INVITE_ONLY')
      throw new NotFoundException('Mandate not found.');
    if (mandate.status !== 'ACTIVE')
      throw new BadRequestException(
        'This mandate is no longer accepting applications.',
      );
    if (
      mandate.applicationDeadline &&
      new Date(mandate.applicationDeadline).getTime() < Date.now()
    )
      throw new BadRequestException(
        'The application deadline for this mandate has passed.',
      );
    if (!mandate.acceptsDirectApply)
      throw new BadRequestException(
        'This mandate only accepts recruiter referrals.',
      );
    if (!candidateProfile)
      throw new NotFoundException('Candidate profile not found.');
    if (existingApp)
      throw new ConflictException('You have already applied to this mandate.');

    const existingClaim = await this.prisma.claimScope.findFirst({
      where: { candidateProfileId, mandateId },
      include: CLAIM_REFERRAL_INCLUDE,
    });
    if (isClaimInForce(existingClaim)) {
      throw new ConflictException(
        isOwnApplicationClaim(existingClaim)
          ? 'You have already applied to this mandate.'
          : 'You already have an active recruiter referral for this mandate. Respond via Referral Requests instead of applying directly.',
      );
    }

    // CandidateApplication.candidateId requires a Candidate (org-scoped ATS model), so reuse the
    // company's record of this person or create a light one.
    const legacyCandidate = await this.findCompanyRecord(
      mandate.orgId,
      candidateProfile,
      emailVerified,
    );

    const profileBackground = {
      currentRole: candidateProfile.currentDesignation ?? undefined,
      currentCompany: candidateProfile.currentCompany ?? undefined,
      experienceYears:
        candidateProfile.experienceYears !== null &&
        candidateProfile.experienceYears !== undefined
          ? Number(candidateProfile.experienceYears)
          : undefined,
      expectedCtc:
        candidateProfile.expectedCtc !== null &&
        candidateProfile.expectedCtc !== undefined
          ? Number(candidateProfile.expectedCtc)
          : undefined,
      noticePeriodDays: candidateProfile.noticePeriodDays ?? undefined,
      education: formatEducationSummary(candidateProfile.education) ?? undefined,
    };

    const contact = await this.companyRecordContact(
      mandate.orgId,
      candidateProfile,
      legacyCandidate,
      emailVerified,
    );

    // Reuse or provision the mandate's dedicated internal pipeline HiringPlan + default stages
    const pipelineMarker = `[MANDATE_PIPELINE:${mandate.id}]`;
    let hiringPlan = await this.prisma.hiringPlan.findFirst({
      where: { orgId: mandate.orgId, notes: pipelineMarker },
    });

    if (!hiringPlan) {
      let orgUser = await this.prisma.user.findFirst({
        where: { orgId: mandate.orgId },
      });
      if (!orgUser) {
        orgUser = await this.prisma.user.create({
          data: {
            orgId: mandate.orgId,
            email: `hiring-${mandate.orgId.slice(0, 8)}@questedge.internal`,
            auth0Sub: `internal|system-${mandate.orgId.slice(0, 8)}`,
            name: `${mandate.organization?.name || 'Company'} Hiring Lead`,
            role: 'ADMIN',
            userType: 'COMPANY_USER',
          },
        });
      }
      hiringPlan = await this.prisma.hiringPlan.create({
        data: {
          orgId: mandate.orgId,
          title: mandate.title,
          industry: 'Technology',
          department: mandate.department || 'Engineering',
          quarter: Math.floor(new Date().getMonth() / 3) + 1,
          year: new Date().getFullYear(),
          totalRoles: mandate.numberOfOpenings || 1,
          status: 'ACTIVE',
          budgetMin: mandate.compensationMin || 0,
          budgetMax: mandate.compensationMax || 0,
          currency: mandate.currency || 'INR',
          hiringManagerId: orgUser.id,
          reportingManagerName: mandate.hiringManagerName || 'Hiring Manager',
          hodName: mandate.department || 'Department Lead',
          designation: mandate.title,
          notes: pipelineMarker,
          createdById: orgUser.id,
        },
      });
    }

    let firstStage = await this.prisma.pipelineStage.findFirst({
      where: { mandateId: mandate.id },
      orderBy: { stageOrder: 'asc' },
    });

    if (!firstStage) {
      await this.prisma.pipelineStage.createMany({
        data: [
          { hiringPlanId: hiringPlan.id, mandateId: mandate.id, name: 'Sourced', stageType: 'SCREENING', stageOrder: 1, maxDurationDays: 3, skillsToEvaluate: [] },
          { hiringPlanId: hiringPlan.id, mandateId: mandate.id, name: 'Screening', stageType: 'SCREENING', stageOrder: 2, maxDurationDays: 3, skillsToEvaluate: [] },
          { hiringPlanId: hiringPlan.id, mandateId: mandate.id, name: 'Shortlisted', stageType: 'TECHNICAL', stageOrder: 3, maxDurationDays: 5, skillsToEvaluate: [] },
          { hiringPlanId: hiringPlan.id, mandateId: mandate.id, name: 'Interview', stageType: 'HR', stageOrder: 4, maxDurationDays: 5, skillsToEvaluate: [] },
          { hiringPlanId: hiringPlan.id, mandateId: mandate.id, name: 'Offer / Hired', stageType: 'OFFER', stageOrder: 5, maxDurationDays: 7, skillsToEvaluate: [] },
        ],
      });
      firstStage = await this.prisma.pipelineStage.findFirst({
        where: { mandateId: mandate.id },
        orderBy: { stageOrder: 'asc' },
      });
    }

    // Save the application and everything that depends on it together, so a failure part-way
    // can't leave the company with half an application or the candidate without their claim.
    const { createdApp, savedCandidate } = await this.prisma
      .$transaction(async (tx) => {
        if (isUnansweredInviteExpired(existingClaim) && existingClaim?.referral) {
          const { id: referralId, consent } = existingClaim.referral;
          await tx.candidateConsent.updateMany({
            where: { id: consent!.id, status: ConsentStatus.PENDING },
            data: { status: ConsentStatus.EXPIRED },
          });
          await tx.referral.updateMany({
            where: { id: referralId, status: 'PENDING_CONSENT' },
            data: { status: 'WITHDRAWN' },
          });
        }

        const savedCandidate = legacyCandidate
          ? await tx.candidate.update({
              where: { id: legacyCandidate.id },
              data: {
                ...buildCandidateBackgroundPatch(legacyCandidate, profileBackground),
                ...(isRecruiter && legacyCandidate.source === 'DIRECT'
                  ? { source: 'RECRUITER_DIRECT' as const }
                  : {}),
                ...(candidateProfile.resumeUrl
                  ? { resumeUrl: candidateProfile.resumeUrl }
                  : {}),
                ...contact,
              },
            })
          : await tx.candidate.create({
              data: {
                orgId: mandate.orgId,
                name: candidateProfile.name,
                email: candidateProfile.email,
                phone: candidateProfile.phone ?? undefined,
                resumeUrl: candidateProfile.resumeUrl ?? undefined,
                source: isRecruiter ? 'RECRUITER_DIRECT' : 'DIRECT',
                ...buildCandidateBackgroundPatch({}, profileBackground),
                ...contact,
              },
            });

        const { id: applicationId } = await saveApplication(tx, {
          candidateId: savedCandidate.id,
          hiringPlanId: hiringPlan.id,
          mandateId,
          candidateProfileId,
          currentStageId: firstStage?.id,
          sourceType: isRecruiter
            ? SourceType.RECRUITER_SELF_APPLY
            : SourceType.DIRECT_APPLICATION,
          coverLetter: dto.coverLetter,
          status: 'ACTIVE',
        });
        await claimForDirectApplication(tx, {
          candidateProfileId,
          mandateId,
          orgId: mandate.orgId,
          ownershipPeriodDays: mandate.ownershipPeriodDays,
          sourceType: isRecruiter
            ? SourceType.RECRUITER_SELF_APPLY
            : SourceType.DIRECT_APPLICATION,
        });
        const createdApp = await tx.candidateApplication.findUniqueOrThrow({
          where: { id: applicationId },
          select: CANDIDATE_APPLICATION_SELECT,
        });
        return { createdApp, savedCandidate };
      })
      .catch((err: any) => {
        if (err?.code === 'P2002') {
          throw new ConflictException('You have already applied to this mandate.');
        }
        throw err;
      });

    if (this.queue && savedCandidate.resumeUrl) {
      await this.queue
        .enqueue('resume-score-one', {
          applicationId: createdApp.id,
          candidateId: savedCandidate.id,
          hiringPlanId: hiringPlan.id,
          candidateName: candidateProfile.name,
          resumeKey: savedCandidate.resumeUrl,
        })
        .catch((err) =>
          this.logger.warn(
            `Failed to enqueue resume scoring for direct apply: ${err.message}`,
          ),
        );
    }

    const confirmationEmail = contactEmail(candidateProfile);
    if (this.emailService?.sendApplicationConfirmation && confirmationEmail) {
      void this.emailService
        .sendApplicationConfirmation({
          toEmail: confirmationEmail,
          candidateName: candidateProfile.name || 'there',
          companyName:
            resolvePublicEmployer(mandate as any)?.name || 'the hiring team',
          mandateTitle: mandate.title || 'this role',
        })
        ?.catch((err) =>
          this.logger.warn(
            `Failed to send direct application confirmation email: ${err?.message || err}`,
          ),
        );
    }

    return createdApp;
  }

  /**
   * Until the email is confirmed, only shows what the person applied for from this account. Offers,
   * referrals and background checks may be someone else's and contain private links.
   */
  async getMyApplications(candidateId: string, emailVerified = false) {
    if (emailVerified && this.prisma.candidateProfile?.findUnique) {
      const canonical = await this.prisma.candidateProfile
        .findUnique({
          where: { id: candidateId },
          select: { id: true, email: true },
        })
        .catch(() => null);
      if (canonical) {
        await this.linkGuestApplicationsForVerifiedProfile(canonical, true);
      }
    }
    const candidateIds = await this.consolidateCandidateProfiles(
      candidateId,
      emailVerified,
    ).catch(() => [candidateId]);
    const [applications, referrals] = await Promise.all([
      this.prisma.candidateApplication.findMany({
        where: {
          candidateProfileId: { in: candidateIds },
          referralId: null,
          ...(emailVerified ? {} : OWN_APPLICATIONS_ONLY),
        },
        select: {
          ...CANDIDATE_APPLICATION_SELECT,
          mandate: {
            select: {
              id: true,
              orgId: true,
              title: true,
              ...MANDATE_PUBLIC_EMPLOYER_SELECT,
              location: true,
              workModel: true,
            },
          },
          hiringPlan: { select: { title: true, organization: { select: { name: true } } } },
        },
        orderBy: { appliedAt: 'desc' },
      }),
      !emailVerified ? [] : this.prisma.referral.findMany({
        where: {
          candidateProfileId: { in: candidateIds },
          status: {
            notIn: [
              'PENDING_CONSENT',
              'CONSENT_REQUESTED',
              'CANDIDATE_DECLINED',
              'WITHDRAWN',
            ],
          },
        },
        // The row also holds AI summaries and bypass risk scores
        select: {
          id: true,
          status: true,
          mandateId: true,
          createdAt: true,
          updatedAt: true,
          mandate: {
            select: {
              id: true,
              orgId: true,
              title: true,
              ...MANDATE_PUBLIC_EMPLOYER_SELECT,
              location: true,
              workModel: true,
            },
          },
          recruiter: {
            select: { name: true },
          },
        },
        orderBy: { createdAt: 'desc' },
      }),
    ]);
    if (!emailVerified) {
      return {
        applications: applications.map((a) => ({
          ...ownApplication(a),
          offer: null,
        })),
        referrals: [],
        bgvRequests: [],
        emailVerificationRequired: true,
      };
    }
    const referralIds = referrals.map((r) => r.id);
    const appIds = applications.map((a) => a.id);
    const visibleOffers =
      (this.prisma as any).offer?.findMany && (referralIds.length > 0 || appIds.length > 0)
        ? await this.prisma.offer.findMany({
            where: {
              status: { in: ['SENT', 'VIEWED', 'ACCEPTED', 'DECLINED', 'EXPIRED'] },
              OR: [
                { application: { candidateProfileId: { in: candidateIds } } },
                ...(referralIds.length > 0
                  ? [{ application: { referralId: { in: referralIds } } }]
                  : []),
              ],
            },
            select: {
              id: true,
              status: true,
              candidateToken: true,
              expiresAt: true,
              acceptedAt: true,
              application: { select: { id: true, referralId: true } },
              joining: {
                select: {
                  id: true,
                  status: true,
                  candidateToken: true,
                  joinDate: true,
                },
              },
              bgvProfile: {
                select: {
                  id: true,
                  status: true,
                  vendor: true,
                  consentToken: true,
                  consentedAt: true,
                  retentionDays: true,
                },
              },
            },
          })
        : [];

    const rawBgvProfiles =
      (this.prisma as any).bgvProfile?.findMany &&
      (candidateIds.length > 0 || referralIds.length > 0)
        ? await this.prisma.bgvProfile.findMany({
            where: {
              status: { not: 'CANCELLED' },
              OR: [
                {
                  offer: {
                    application: { candidateProfileId: { in: candidateIds } },
                  },
                },
                ...(referralIds.length > 0
                  ? [{ offer: { application: { referralId: { in: referralIds } } } }]
                  : []),
                {
                  candidate: {
                    applications: {
                      some: {
                        OR: [
                          { candidateProfileId: { in: candidateIds } },
                          ...(referralIds.length > 0
                            ? [{ referralId: { in: referralIds } }]
                            : []),
                        ],
                      },
                    },
                  },
                },
              ],
            },
            select: {
              id: true,
              status: true,
              vendor: true,
              consentToken: true,
              consentedAt: true,
              retentionDays: true,
              offerId: true,
              createdAt: true,
              ...BGV_EMPLOYER_SELECT,
              offer: {
                select: {
                  ...OFFER_EMPLOYER_SELECT,
                  application: {
                    select: {
                      mandate: {
                        select: { title: true, ...MANDATE_PUBLIC_EMPLOYER_SELECT },
                      },
                    },
                  },
                },
              },
            },
            orderBy: { createdAt: 'desc' },
          })
        : [];

    const offerByAppId = new Map<string, any>();
    const offerByReferralId = new Map<string, any>();
    for (const o of visibleOffers) {
      const summary = {
        id: o.id,
        status: o.status,
        candidateToken: o.candidateToken,
        expiresAt: o.expiresAt,
        acceptedAt: o.acceptedAt,
        joining:
          o.status === 'ACCEPTED' && o.joining
            ? {
                id: o.joining.id,
                status: o.joining.status,
                candidateToken: o.joining.candidateToken,
                joinDate: o.joining.joinDate,
              }
            : null,
        bgv:
          o.bgvProfile && o.bgvProfile.status !== 'CANCELLED'
            ? {
                id: o.bgvProfile.id,
                status: o.bgvProfile.status,
                vendor: o.bgvProfile.vendor,
                consentToken: o.bgvProfile.consentToken,
                consentedAt: o.bgvProfile.consentedAt,
                retentionDays: o.bgvProfile.retentionDays,
              }
            : null,
      };
      if (o.application?.id) offerByAppId.set(o.application.id, summary);
      if (o.application?.referralId) {
        offerByReferralId.set(o.application.referralId, summary);
      }
    }

    const bgvRequests = (Array.isArray(rawBgvProfiles) ? rawBgvProfiles : []).map(
      (b: any) => ({
        id: b.id,
        status: b.status,
        vendor: b.vendor,
        consentToken: b.consentToken,
        consentedAt: b.consentedAt,
        retentionDays: b.retentionDays,
        offerId: b.offerId ?? null,
        company: bgvEmployerName(b),
        roleTitle: b.offer?.application?.mandate?.title || null,
        createdAt: b.createdAt,
      }),
    );

    return {
      applications: applications.map((a) => ({
        ...ownApplication(a),
        offer: offerByAppId.get(a.id) ?? null,
      })),
      referrals: referrals.map((r) => ({
        ...sanitizeNestedMandateEmployer(r),
        offer: offerByReferralId.get(r.id) ?? null,
      })),
      bgvRequests,
      emailVerificationRequired: false,
    };
  }

  // ── Consent ──────────────────────────────────────────────────────

  /** Empty until the email is confirmed. The link we emailed still works without signing in. */
  async getPendingConsents(candidateId: string, emailVerified = false) {
    if (!emailVerified) return [];
    const candidateIds = await this.consolidateCandidateProfiles(
      candidateId,
      emailVerified,
    ).catch(() => [candidateId]);
    const consents = await this.prisma.candidateConsent.findMany({
      where: {
        candidateProfileId: { in: candidateIds },
        status: 'PENDING',
        expiresAt: { gt: new Date() },
      },
      select: {
        id: true,
        status: true,
        consentToken: true,
        requestedAt: true,
        expiresAt: true,
        referral: {
          select: {
            id: true,
            recruiterNote: true, // the scout writes this for the candidate
            mandate: {
              select: CANDIDATE_MANDATE_SELECT,
            },
            recruiter: {
              select: {
                id: true,
                name: true,
                headline: true,
                isVerified: true,
              },
            },
          },
        },
      },
      orderBy: { requestedAt: 'desc' },
    });
    return consents.map((c: any) =>
      c?.referral?.mandate
        ? {
            ...c,
            referral: sanitizeNestedMandateEmployer(c.referral),
          }
        : c,
    );
  }

  /** Anyone with the link can read this, so it returns only what the consent page shows. */
  async previewConsent(consentToken: string) {
    const consent = await this.prisma.candidateConsent.findUnique({
      where: { consentToken },
      select: {
        id: true,
        status: true,
        expiresAt: true,
        referral: {
          select: {
            recruiterNote: true,
            mandate: {
              select: CANDIDATE_MANDATE_SELECT,
            },
            recruiter: {
              select: { name: true, headline: true, isVerified: true },
            },
          },
        },
      },
    });

    if (!consent) throw new NotFoundException('Consent request not found.');
    if (consent.expiresAt < new Date())
      throw new GoneException('Consent request has expired.');

    return consent.referral?.mandate
      ? {
          ...consent,
          referral: sanitizeNestedMandateEmployer(consent.referral),
        }
      : consent;
  }

  async respondToConsent(
    consentToken: string,
    accepted: boolean,
    ipAddress: string,
  ) {
    const consent = await this.prisma.candidateConsent.findUnique({
      where: { consentToken },
      include: {
        referral: {
          include: { mandate: true, recruiter: true, candidateProfile: true },
        },
      },
    });

    if (!consent)
      throw new NotFoundException(
        'Consent request not found. The link may be invalid.',
      );
    if (consent.status !== 'PENDING') {
      throw new BadRequestException(
        `This consent request has already been ${consent.status.toLowerCase()}.`,
      );
    }
    if (consent.expiresAt < new Date()) {
      await this.prisma.candidateConsent.update({
        where: { id: consent.id },
        data: { status: 'EXPIRED' },
      });
      throw new GoneException(
        'This consent request has expired. Ask the recruiter to re-send.',
      );
    }

    if (accepted) {
      const mandate = consent.referral?.mandate;
      if (mandate?.status && mandate.status !== 'ACTIVE') {
        throw new BadRequestException(
          'This mandate is no longer accepting referral acceptances.',
        );
      }
      if (
        mandate?.applicationDeadline &&
        new Date(mandate.applicationDeadline).getTime() < Date.now()
      ) {
        throw new BadRequestException(
          'The application deadline for this mandate has passed.',
        );
      }
    }

    const newConsentStatus: ConsentStatus = accepted ? 'ACCEPTED' : 'DECLINED';
    const newReferralStatus = accepted
      ? 'CANDIDATE_ACCEPTED'
      : 'CANDIDATE_DECLINED';

    // Build transaction operations
    const txOps: any[] = [
      this.prisma.candidateConsent.update({
        where: { id: consent.id },
        data: {
          status: newConsentStatus,
          respondedAt: new Date(),
          ipAddress,
        },
      }),
      this.prisma.referral.update({
        where: { id: consent.referralId },
        data: {
          status: newReferralStatus,
          ...(accepted ? { activatedAt: new Date() } : {}),
        },
      }),
    ];

    // If accepted and the mandate has a reward, upsert RewardTracking so re-accepted referrals never collide on referralId
    const terms = withAgreedReward(consent.referral, consent.referral.mandate);
    if (accepted && Number(terms.referralRewardAmount) > 0) {
      const calculatedReward = calculateReferralReward(terms);
      const rewardDelegate: any = this.prisma.rewardTracking;
      const rewardData = {
        referralId: consent.referralId,
        mandateId: consent.referral.mandate.id,
        orgId: consent.referral.mandate.orgId,
        recruiterId: consent.referral.recruiterId,
        rewardAmount: calculatedReward,
        currency: terms.currency,
        status: 'POTENTIAL',
      };
      if (typeof rewardDelegate?.upsert === 'function') {
        txOps.push(
          rewardDelegate.upsert({
            where: { referralId: consent.referralId },
            update: {
              mandateId: rewardData.mandateId,
              orgId: rewardData.orgId,
              recruiterId: rewardData.recruiterId,
              rewardAmount: rewardData.rewardAmount,
              currency: rewardData.currency,
              status: 'POTENTIAL',
              notes: null,
            },
            create: rewardData,
          }),
        );
      } else {
        txOps.push(rewardDelegate.create({ data: rewardData }));
      }
    }

    if (accepted) {
      // They withdrew from this role earlier. Accepting puts them back in, now through the scout
      const withdrawn = {
        candidateProfileId: consent.candidateProfileId,
        mandateId: consent.referral.mandateId,
        status: 'WITHDRAWN',
      } satisfies Prisma.CandidateApplicationWhereInput;
      txOps.push(
        this.prisma.candidateStageHistory.updateMany({
          where: { application: withdrawn, exitedAt: null },
          data: { exitedAt: new Date() },
        }),
        this.prisma.candidateApplication.updateMany({
          where: withdrawn,
          data: {
            ...reopenedApplication(),
            candidateProfileId: consent.candidateProfileId,
            referralId: consent.referralId,
            sourceType: SourceType.RECRUITER_REFERRAL,
            // The job's pipeline puts them in its first stage
            currentStageId: null,
          },
        }),
      );
    }

    if (!accepted && (this.prisma as any).claimScope?.updateMany) {
      txOps.push(
        (this.prisma as any).claimScope.updateMany({
          where: {
            referralId: consent.referralId,
            status: OwnershipStatus.ACTIVE,
          },
          data: {
            status: OwnershipStatus.EXPIRED,
            ownershipExpiresAt: new Date(),
          },
        }),
      );
    }

    // Update both consent, referral, and reward atomically
    const [updatedConsent] = await this.prisma.$transaction(txOps);

    // Email the referring recruiter on consent accept or decline
    const recruiterEmail = consent.referral.recruiter?.email;
    if (
      this.emailService &&
      recruiterEmail &&
      !recruiterEmail.includes('@placeholder.com')
    ) {
      this.emailService
        .sendReferralStatusUpdate({
          toEmail: recruiterEmail,
          recruiterName: consent.referral.recruiter?.name || 'Recruiter',
          candidateName: consent.referral.candidateProfile?.name || 'Candidate',
          mandateTitle: consent.referral.mandate?.title || 'Mandate',
          newStatus: accepted ? 'Candidate Accepted Consent' : 'Candidate Declined Consent',
        })
        .catch((err) => {
          console.error('Failed to notify recruiter of consent response:', err);
        });
    }

    // Notify Company Admins and trigger single AI Screening run when accepted
    if (accepted) {
      this.aiScreening.evaluateReferralFit(consent.referralId).catch((err) => {
        console.error('Failed to trigger AI scoring for referral:', err);
      });

      const admins = await this.prisma.user.findMany({
        where: {
          orgId: consent.referral.mandate.orgId,
          isActive: true,
          OR: [{ role: Role.ADMIN }, { userType: 'COMPANY_ADMIN' }],
        },
        take: 5,
      });
      for (const admin of admins) {
        await this.notifications
          .create({
            userId: admin.id,
            orgId: admin.orgId,
            type: 'NEW_REFERRAL',
            title: 'New Candidate Referral!',
            body: `${consent.referral.candidateProfile?.name} was just referred for ${consent.referral.mandate?.title}. AI Scoring is in progress.`,
            entityType: 'REFERRAL',
            entityId: consent.referral.id,
            actionUrl: `/mandates/${consent.referral.mandate.id}`,
          })
          .catch((err) =>
            console.error('Failed to create admin notification:', err),
          );
      }
    }

    return {
      accepted,
      status: updatedConsent.status,
      message: accepted
        ? 'You have accepted the referral. The company has been notified and your profile is now active in their pipeline.'
        : 'You have declined the referral. No further action is needed.',
    };
  }

  // ── Helper ───────────────────────────────────────────────────────

  private isProfileComplete(dto: UpsertCandidateProfileDto): boolean {
    return !!(
      dto.name &&
      dto.currentDesignation &&
      dto.experienceYears !== undefined &&
      dto.skills &&
      dto.skills.length > 0 &&
      dto.currentLocation
    );
  }

  // ── P2-12: Privacy & Data-Subject Rights (GDPR / DPDP) ───────────

  /**
   * Export all personal data belonging to candidate
   * Complies with GDPR Art. 20 (Data Portability) and DPDP Act 2023 Sec. 11.
   */
  async exportCandidateData(profileId: string, emailVerified = false) {
    const profile: any = await this.prisma.candidateProfile.findUnique({
      where: { id: profileId },
      omit: { unverifiedEmail: false },
      include: {
        applications: {
          ...(emailVerified ? {} : { where: OWN_APPLICATIONS_ONLY }),
          select: {
            id: true,
            status: true,
            appliedAt: true,
            hiringPlan: {
              select: {
                id: true,
                title: true,
                designation: true,
                department: true,
                organization: { select: { id: true, name: true } },
              },
            },
            mandate: { select: { orgId: true, title: true, ...MANDATE_PUBLIC_EMPLOYER_SELECT } },
          },
        },
        referrals: {
          select: {
            id: true,
            status: true,
            recruiterNote: true,
            createdAt: true,
            mandate: {
              select: {
                id: true,
                orgId: true,
                title: true,
                ...MANDATE_PUBLIC_EMPLOYER_SELECT,
              },
            },
            recruiter: {
              select: {
                id: true,
                name: true,
              },
            },
          },
        },
        consents: {
          select: {
            id: true,
            status: true,
            respondedAt: true,
            expiresAt: true,
            requestedAt: true,
          },
        },
        savedJobs: {
          select: {
            id: true,
            savedAt: true,
            mandate: {
              select: {
                id: true,
                orgId: true,
                title: true,
                ...MANDATE_PUBLIC_EMPLOYER_SELECT,
              },
            },
          },
        },
      },
    });

    if (!profile) {
      throw new NotFoundException('Candidate profile not found');
    }

    if (Array.isArray(profile.applications)) {
      // The mandate is only loaded for the employer and job title the candidate is allowed to
      // see. The plan keeps the title the job had when its first candidate was added.
      profile.applications = profile.applications.map(({ mandate, ...app }: any) => {
        const employer = resolvePublicEmployer(mandate);
        if (!employer || !app.hiringPlan) return app;
        const organization = { id: employer.id, name: employer.name };
        const title = mandate.title || app.hiringPlan.title;
        const designation = mandate.title || app.hiringPlan.designation;
        return { ...app, hiringPlan: { ...app.hiringPlan, title, designation, organization } };
      });
    }
    if (Array.isArray(profile.referrals)) {
      profile.referrals = profile.referrals.map((r: any) =>
        sanitizeNestedMandateEmployer(r),
      );
    }
    if (Array.isArray(profile.savedJobs)) {
      profile.savedJobs = profile.savedJobs.map((s: any) =>
        sanitizeNestedMandateEmployer(s),
      );
    }

    return {
      exportDate: new Date().toISOString(),
      formatVersion: '1.0',
      compliance: 'GDPR_ARTICLE_20_AND_DPDP_SECTION_11',
      dataSubject: {
        id: profile.id,
        auth0Sub: profile.auth0Sub,
        email: profile.email,
        ...(profile.unverifiedEmail ? { unverifiedEmail: profile.unverifiedEmail } : {}),
        name: profile.name,
        phone: profile.phone,
        headline: profile.headline,
        currentCompany: profile.currentCompany,
        currentDesignation: profile.currentDesignation,
        experienceYears: profile.experienceYears,
        skills: profile.skills,
        education: profile.education,
        certifications: profile.certifications,
        projects: profile.projects,
        currentLocation: profile.currentLocation,
        preferredLocations: profile.preferredLocations,
        currentCtc: profile.currentCtc,
        expectedCtc: profile.expectedCtc,
        noticePeriodDays: profile.noticePeriodDays,
        preferredRoles: profile.preferredRoles,
        preferredIndustries: profile.preferredIndustries,
        workModel: profile.workModel,
        profileLinks: profile.profileLinks,
        resumeUrl: profile.resumeUrl,
        createdAt: profile.createdAt,
        updatedAt: profile.updatedAt,
      },
      applications: profile.applications,
      referrals: emailVerified ? profile.referrals : [],
      consents: emailVerified ? profile.consents : [],
      savedJobs: profile.savedJobs,
      ...(emailVerified
        ? {}
        : { notice: 'Confirm your email address to include referrals and consent requests.' }),
    };
  }

  /**
   * Right to erasure / Anonymization
   * Cryptographically anonymizes and scrubs candidate PII while maintaining auditability.
   * Complies with GDPR Art. 17 (Right to Erasure) and DPDP Act 2023 Sec. 12.
   */
  async eraseCandidateData(profileId: string, emailVerified = false) {
    const profile = await this.prisma.candidateProfile.findUnique({
      where: { id: profileId },
    });

    if (!profile) {
      throw new NotFoundException('Candidate profile not found');
    }

    const duplicateProfiles = await this.findDuplicateProfiles(profile, true, emailVerified);
    const allProfileIds = [profileId, ...duplicateProfiles.map((d) => d.id)];
    const companyRecords = this.companyRecordsOf(allProfileIds, profile.email, emailVerified);
    const companyRecordRows = await this.prisma.candidate.findMany({
      where: companyRecords,
      select: { id: true, name: true, resumeUrl: true },
    });
    const companyRecordIds = companyRecordRows.map((record) => record.id);
    const erasure = await planErasure(this.prisma, {
      profileIds: allProfileIds,
      profileResumeKeys: [profile, ...duplicateProfiles].flatMap(({ resumeUrl }) =>
        resumeUrl ? [resumeUrl] : [],
      ),
      companyRecords: companyRecordRows,
      names: [profile, ...duplicateProfiles, ...companyRecordRows].map(({ name }) => name),
    });

    const anonymizedEmail = `erased-${profile.id.slice(0, 8)}@deleted.questedge.local`;
    const anonymizedEmailHash = crypto
      .createHash('sha256')
      .update(anonymizedEmail)
      .digest('hex');

    const txOps: any[] = [
      // 1. Remove saved jobs
      this.prisma.savedJob.deleteMany({
        where: { candidateProfileId: { in: allProfileIds } },
      }),
    ];

    if ((this.prisma as any).externalSavedJob?.deleteMany) {
      txOps.push(
        (this.prisma as any).externalSavedJob.deleteMany({
          where: { candidateProfileId: { in: allProfileIds } },
        }),
      );
    }
    if ((this.prisma as any).externalJobClick?.deleteMany) {
      txOps.push(
        (this.prisma as any).externalJobClick.deleteMany({
          where: { candidateProfileId: { in: allProfileIds } },
        }),
      );
    }
    if ((this.prisma as any).externalJobMatch?.deleteMany) {
      txOps.push(
        (this.prisma as any).externalJobMatch.deleteMany({
          where: { candidateProfileId: { in: allProfileIds } },
        }),
      );
    }

    // 2. Expire any pending consents & active ownership claims
    txOps.push(
      this.prisma.candidateConsent.updateMany({
        where: { candidateProfileId: { in: allProfileIds }, status: ConsentStatus.PENDING },
        data: { status: ConsentStatus.EXPIRED },
      }),
    );

    if ((this.prisma as any).claimScope?.updateMany) {
      txOps.push(
        (this.prisma as any).claimScope.updateMany({
          where: {
            candidateProfileId: { in: allProfileIds },
            status: OwnershipStatus.ACTIVE,
          },
          data: {
            status: OwnershipStatus.EXPIRED,
            ownershipExpiresAt: new Date(),
          },
        }),
      );
    }

    // 3. Scrub the records companies hold, and any guest application still waiting to be confirmed
    if (companyRecordIds.length > 0) {
      txOps.push(
        this.prisma.candidateApplication.updateMany({
          where: { candidateId: { in: companyRecordIds } },
          data: {
            guestResumeUrl: null,
            guestConfirmTokenHash: null,
            guestConfirmExpiresAt: null,
            guestConfirmProfileId: null,
          },
        }),
        // One at a time: a company can hold two records of them, and their emails must differ
        ...companyRecordIds.map((id) =>
          this.prisma.candidate.update({
            where: { id },
            data: {
              ...ERASED_COMPANY_RECORD,
              email: erasedEmail(id),
            },
          }),
        ),
      );
    }

    // 4. Anonymize primary + any unmerged duplicate CandidateProfile PII
    txOps.push(
      this.prisma.candidateProfile.update({
        where: { id: profileId },
        data: {
          ...ERASED_PROFILE,
          email: anonymizedEmail,
          emailHash: anonymizedEmailHash,
        },
      }),
    );
    for (const dup of duplicateProfiles) {
      const dupAnonEmail = `erased-${dup.id.slice(0, 8)}@deleted.questedge.local`;
      const dupAnonHash = crypto
        .createHash('sha256')
        .update(dupAnonEmail)
        .digest('hex');
      txOps.push(
        this.prisma.candidateProfile.update({
          where: { id: dup.id },
          data: {
            ...ERASED_PROFILE,
            email: dupAnonEmail,
            emailHash: dupAnonHash,
          },
        }),
      );
    }

    // 5. Clear the applications, offers, checks and joining records about them
    txOps.push(...erasure.writes);

    const linkedIds = await this.collectLinkedRankingIds(allProfileIds, companyRecords, true);

    await this.prisma.$transaction(txOps);
    await this.fileCleanup?.deleteFiles(erasure.files);
    await this.scrubCachedResumeFromRankings(linkedIds, true);
    if (profile.auth0Sub) {
      Auth0JwtStrategy.invalidateCache(profile.auth0Sub);
    }
    for (const dup of duplicateProfiles) {
      if (dup.auth0Sub) {
        Auth0JwtStrategy.invalidateCache(dup.auth0Sub);
      }
    }

    this.logger.log(
      `Candidate profile ${profileId} personal data successfully scrubbed and anonymized.`,
    );

    return {
      success: true,
      message:
        'Your personal data has been removed and anonymized. Your files are deleted within a few minutes. If you accepted an offer, that employer keeps the letter as its legal record.',
      erasedAt: new Date().toISOString(),
    };
  }

  async withdrawDirectApplication(
    candidateProfileId: string,
    applicationId: string,
    emailVerified = false,
  ) {
    const candidateIds = await this.consolidateCandidateProfiles(
      candidateProfileId,
      emailVerified,
    ).catch(() => [candidateProfileId]);

    const app = await (this.prisma as any).candidateApplication.findFirst({
      where: {
        id: applicationId,
        candidateProfileId: { in: candidateIds },
        ...(emailVerified ? {} : OWN_APPLICATIONS_ONLY),
      },
      include: {
        offer: { select: { id: true, status: true } },
      },
    });

    if (!app) {
      throw new NotFoundException('Application not found.');
    }
    if (app.referralId) {
      throw new BadRequestException(
        'Referral applications must be withdrawn via referral consent withdrawal.',
      );
    }
    if (['WITHDRAWN', 'REJECTED', 'SELECTED'].includes(String(app.status))) {
      throw new BadRequestException(
        `Cannot withdraw an application that is already ${app.status}.`,
      );
    }
    if (
      app.offer &&
      !['REVOKED', 'DECLINED', 'EXPIRED'].includes(String(app.offer.status))
    ) {
      throw new BadRequestException(
        'Cannot withdraw after an offer has been generated.',
      );
    }

    const now = new Date();
    const txOps: any[] = [
      (this.prisma as any).candidateApplication.update({
        where: { id: app.id },
        data: { status: 'WITHDRAWN', completedAt: now },
      }),
    ];

    if (app.mandateId && (this.prisma as any).claimScope?.updateMany) {
      txOps.push(
        (this.prisma as any).claimScope.updateMany({
          where: {
            candidateProfileId: app.candidateProfileId || candidateProfileId,
            mandateId: app.mandateId,
            sourceType: {
              in: [
                SourceType.DIRECT_APPLICATION,
                (SourceType as any).RECRUITER_SELF_APPLY,
              ],
            },
            status: OwnershipStatus.ACTIVE,
          },
          data: {
            status: OwnershipStatus.EXPIRED,
            ownershipExpiresAt: now,
          },
        }),
      );
    }

    await this.prisma.$transaction(txOps);
    return { success: true, status: 'WITHDRAWN' };
  }

  async withdrawReferralConsent(
    candidateProfileId: string,
    referralId: string,
    emailVerified = false,
  ) {
    if (!emailVerified) {
      throw new ForbiddenException('Please verify your email address before you withdraw a referral.');
    }
    const candidateIds = await this.consolidateCandidateProfiles(
      candidateProfileId,
      emailVerified,
    ).catch(() => [candidateProfileId]);

    const ref = await (this.prisma as any).referral.findFirst({
      where: {
        id: referralId,
        candidateProfileId: { in: candidateIds },
      },
      include: {
        consent: true,
        mandate: { select: { id: true, orgId: true, title: true } },
        recruiter: { select: { id: true, email: true, name: true, auth0Sub: true } },
        candidateProfile: { select: { name: true } },
      },
    });

    if (!ref) {
      throw new NotFoundException('Referral not found.');
    }
    if (
      ['SELECTED', 'HIRED', 'REJECTED', 'CANDIDATE_DECLINED', 'WITHDRAWN'].includes(
        String(ref.status),
      )
    ) {
      throw new BadRequestException(
        `Cannot withdraw consent when referral is ${ref.status}.`,
      );
    }

    const linkedApp = await (this.prisma as any).candidateApplication?.findFirst?.({
      where: { referralId: ref.id },
      include: { offer: { select: { id: true, status: true } } },
    });
    if (
      linkedApp?.offer &&
      !['REVOKED', 'DECLINED', 'EXPIRED'].includes(String(linkedApp.offer.status))
    ) {
      throw new BadRequestException(
        'Cannot withdraw consent after an offer has been made.',
      );
    }

    const now = new Date();
    const txOps: any[] = [
      (this.prisma as any).referral.update({
        where: { id: ref.id },
        data: { status: 'WITHDRAWN' },
      }),
    ];

    if (ref.consent?.id && (this.prisma as any).candidateConsent?.update) {
      txOps.push(
        (this.prisma as any).candidateConsent.update({
          where: { id: ref.consent.id },
          data: { status: ConsentStatus.EXPIRED },
        }),
      );
    }
    if ((this.prisma as any).claimScope?.updateMany) {
      txOps.push(
        (this.prisma as any).claimScope.updateMany({
          where: {
            referralId: ref.id,
            status: OwnershipStatus.ACTIVE,
          },
          data: {
            status: OwnershipStatus.EXPIRED,
            ownershipExpiresAt: now,
          },
        }),
      );
    }
    if ((this.prisma as any).rewardTracking?.updateMany) {
      txOps.push(
        (this.prisma as any).rewardTracking.updateMany({
          where: {
            referralId: ref.id,
            status: { in: ['POTENTIAL', 'PENDING_APPROVAL'] },
          },
          data: {
            status: 'CANCELLED',
            notes: 'Candidate withdrew consent',
          },
        }),
      );
    }
    if (linkedApp?.id && (this.prisma as any).candidateApplication?.update) {
      txOps.push(
        (this.prisma as any).candidateApplication.update({
          where: { id: linkedApp.id },
          data: { status: 'WITHDRAWN', completedAt: now },
        }),
      );
    }

    await this.prisma.$transaction(txOps);

    if (
      this.emailService &&
      ref.recruiter?.email &&
      !ref.recruiter.email.includes('@placeholder.com')
    ) {
      this.emailService
        .sendReferralStatusUpdate({
          toEmail: ref.recruiter.email,
          recruiterName: ref.recruiter.name || 'Recruiter',
          candidateName: ref.candidateProfile?.name || 'Candidate',
          mandateTitle: ref.mandate?.title || 'Mandate',
          newStatus: 'Candidate Withdrew Consent',
        })
        .catch(() => undefined);
    }

    if (ref.recruiter?.auth0Sub && ref.mandate?.orgId) {
      Promise.resolve(
        this.notifications.create({
          userId: ref.recruiter.auth0Sub,
          orgId: ref.mandate.orgId,
          type: 'REFERRAL_STATUS_UPDATED',
          title: 'Referral Consent Withdrawn',
          body: `${ref.candidateProfile?.name || 'Candidate'} withdrew consent for ${ref.mandate?.title || 'a mandate'}.`,
          entityType: 'REFERRAL',
          entityId: ref.id,
          actionUrl: '/recruiter/referrals',
        }),
      ).catch(() => undefined);
    }

    return { success: true, status: 'WITHDRAWN' };
  }
}

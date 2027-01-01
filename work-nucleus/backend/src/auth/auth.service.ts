import {
  Injectable,
  ConflictException,
  ForbiddenException,
  UnauthorizedException,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { ProvisionDto } from './dto/provision.dto';
import { SyncDto } from './dto/sync.dto';
import { Role, UserType } from '@prisma/client';
import { createHash, timingSafeEqual } from 'crypto';
import { DemoProvisionDto } from './dto/demo-provision.dto';
import { DemoRoleTarget } from './dto/demo-switch-role.dto';
import { Auth0JwtStrategy } from './strategies/auth0-jwt.strategy';
import { getEffectiveSupportRole } from './support-role.util';
import {
  normalizeOrganizationWebsite,
  serializePublicOrganization,
  trimNullableOrgField,
} from '../common/organization-profile';
import { healDemoHeadlineRecord } from '../common/candidate-profile.util';
import { hashEmail, isPlaceholderEmail } from '../common/account-email';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly syncSecret: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
  ) {
    this.syncSecret = this.configService.get<string>('AUTH0_SYNC_SECRET') || '';
  }

  async provision(auth0Sub: string, email: string, dto: ProvisionDto) {
    // Check if user is already provisioned by auth0Sub or email
    const normalizedEmail = email.toLowerCase().trim();
    const existingBySub = await this.prisma.user.findUnique({
      where: { auth0Sub },
    });

    if (existingBySub) {
      throw new ConflictException('User is already provisioned');
    }

    const existingByEmail = await this.prisma.user.findUnique({
      where: { email: normalizedEmail },
    });

    if (existingByEmail) {
      if (existingByEmail.isActive === false) {
        throw new ForbiddenException(
          'This account has been deactivated. Please contact support for assistance.',
        );
      }
      throw new ConflictException(
        'An account with this email already exists under another login method. Please verify your email or sign in using your original method.',
      );
    }

    const existingRecruiter = await this.prisma.recruiterProfile.findUnique({
      where: { auth0Sub },
    });
    if (existingRecruiter) {
      throw new ConflictException('User is already registered as a talent scout');
    }

    const existingCandidate = await this.prisma.candidateProfile.findUnique({
      where: { auth0Sub },
    });
    if (existingCandidate) {
      throw new ConflictException('User is already registered as a candidate');
    }

    const normalizedWebsite = normalizeOrganizationWebsite(dto.website);
    const trimmedOrgName = dto.orgName.trim();
    const trimmedUserName = dto.name.trim();

    // Create org + admin user in a transaction
    const result = await this.prisma.$transaction(async (tx) => {
      const organization = await tx.organization.create({
        data: {
          name: trimmedOrgName,
          industry: trimNullableOrgField(dto.industry),
          description: trimNullableOrgField(dto.description),
          website: normalizedWebsite,
          location: trimNullableOrgField(dto.location),
          companySize: trimNullableOrgField(dto.companySize),
        },
      });

      const user = await tx.user.create({
        data: {
          orgId: organization.id,
          email: normalizedEmail,
          auth0Sub,
          name: trimmedUserName,
          role: Role.ADMIN,
        },
      });

      return { user, organization };
    });

    Auth0JwtStrategy.invalidateCache(auth0Sub);

    this.logger.log(
      `Provisioned org "${result.organization.name}" with admin user "${result.user.email}"`,
    );

    return result;
  }

  async resetRole(auth0Sub: string) {
    try {
      Auth0JwtStrategy.invalidateCache(auth0Sub);
      // 1. Attempt to cleanup / delete Company user
      const user = await this.prisma.user.findUnique({
        where: { auth0Sub },
        include: { organization: true },
      });
      if (user) {
        if (user.role === Role.ADMIN && user.isActive) {
          const [
            otherActiveAdmins,
            otherUsers,
            mandateCount,
            assessmentCount,
            offerCount,
            bgvCount,
            rewardCount,
          ] = await Promise.all([
            this.prisma.user.count({
              where: {
                orgId: user.orgId,
                role: Role.ADMIN,
                isActive: true,
                id: { not: user.id },
              },
            }),
            this.prisma.user.count({
              where: {
                orgId: user.orgId,
                isActive: true,
                id: { not: user.id },
              },
            }),
            this.prisma.mandate.count({ where: { orgId: user.orgId } }),
            this.prisma.hiringAssessment.count({ where: { orgId: user.orgId } }),
            this.prisma.offer.count({ where: { orgId: user.orgId } }),
            this.prisma.bgvProfile.count({ where: { orgId: user.orgId } }),
            this.prisma.rewardTracking.count({ where: { orgId: user.orgId } }),
          ]);

          const hasLiveOrgActivity =
            otherUsers > 0 ||
            mandateCount > 0 ||
            assessmentCount > 0 ||
            offerCount > 0 ||
            bgvCount > 0 ||
            rewardCount > 0;

          if (otherActiveAdmins === 0 && hasLiveOrgActivity) {
            throw new ForbiddenException(
              'Cannot reset role while you are the sole active administrator of an organization with active team members or hiring data. Promote another team member to ADMIN first.',
            );
          }
        }

        // Delete user record cleanly only if no audit/referential history exists; otherwise unlink both sub & email so re-onboarding doesn't 409 and audit logs remain intact
        await this.prisma.user.delete({ where: { id: user.id } }).catch(async (e) => {
          this.logger.warn(`Could not hard-delete user ${user.id}, unlinking auth0Sub & email: ${e.message}`);
          const suffix = `${Date.now()}_${Math.random().toString(36).substring(7)}`;
          await this.prisma.user.update({
            where: { id: user.id },
            data: {
              auth0Sub: `unlinked_${suffix}`,
              email: `unlinked_${suffix}_${user.email}`,
              isActive: false,
            },
          });
        });

        // If organization has no more users and no mandates/assessments, clean it up
        const orgUsers = await this.prisma.user.count({
          where: { orgId: user.orgId },
        });
        if (orgUsers === 0) {
          const mandateCount = await this.prisma.mandate.count({
            where: { orgId: user.orgId },
          });
          const assessmentCount = await this.prisma.hiringAssessment.count({
            where: { orgId: user.orgId },
          });
          if (mandateCount === 0 && assessmentCount === 0) {
            await this.prisma.organization
              .delete({ where: { id: user.orgId } })
              .catch(() => null);
          }
        }
      }

      // 2. Attempt to cleanup Recruiter profile
      const recruiter = await this.prisma.recruiterProfile.findUnique({
        where: { auth0Sub },
      });
      if (recruiter) {
        const referralCount = await this.prisma.referral.count({
          where: { recruiterId: recruiter.id },
        });
        // If has referrals or is demo account, unlink instead of hard deleting (to prevent FK constraint violation)
        if (referralCount > 0 || recruiter.isDemoAccount) {
          await this.prisma.recruiterProfile.update({
            where: { id: recruiter.id },
            data: {
              auth0Sub: `unlinked_${Date.now()}_${Math.random().toString(36).substring(7)}`,
            },
          });
        } else {
          await this.prisma.recruiterProfile.delete({ where: { id: recruiter.id } }).catch(async () => {
            await this.prisma.recruiterProfile.update({
              where: { id: recruiter.id },
              data: {
                auth0Sub: `unlinked_${Date.now()}_${Math.random().toString(36).substring(7)}`,
              },
            });
          });
        }
      }

      // 3. Attempt to cleanup Candidate profile
      const candidate = await this.prisma.candidateProfile.findUnique({
        where: { auth0Sub },
      });
      if (candidate) {
        const appCount = await this.prisma.candidateApplication.count({
          where: { candidateProfileId: candidate.id },
        });
        const refCount = await this.prisma.referral.count({
          where: { candidateProfileId: candidate.id },
        });
        if (appCount > 0 || refCount > 0 || candidate.isDemoAccount) {
          await this.prisma.candidateProfile.update({
            where: { id: candidate.id },
            data: {
              auth0Sub: `unlinked_${Date.now()}_${Math.random().toString(36).substring(7)}`,
            },
          });
        } else {
          await this.prisma.candidateProfile.delete({ where: { id: candidate.id } }).catch(async () => {
            await this.prisma.candidateProfile.update({
              where: { id: candidate.id },
              data: {
                auth0Sub: `unlinked_${Date.now()}_${Math.random().toString(36).substring(7)}`,
              },
            });
          });
        }
      }

      this.logger.log(`Reset role for auth0Sub: ${auth0Sub}`);
      return { success: true };
    } catch (err) {
      if (err instanceof ForbiddenException) {
        throw err;
      }
      this.logger.error(`Failed to reset role for ${auth0Sub}: ${err.message}`);
      throw new ConflictException(
        'Cannot reset role. Please contact support if the issue persists.',
      );
    }
  }

  async getMe(auth0Sub: string, callerEmail?: string, isEmailVerified = false) {
    let user = await this.prisma.user.findUnique({
      where: { auth0Sub },
      include: { organization: true },
    });

    const supportAdminEmails = (process.env.SUPPORT_ADMIN_EMAILS || '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);

    const supportAdminSubs = (process.env.SUPPORT_ADMIN_SUBS || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const normalizedCallerEmail = callerEmail?.trim().toLowerCase();

    // 1. Reconnect any unlinked account from previous placeholder era (e.g. GCC in Quest)
    const unlinkedOriginalUser = await this.prisma.user.findFirst({
      where: {
        email: `${auth0Sub}@placeholder.com`,
        auth0Sub: { startsWith: 'unlinked_' },
      },
      include: { organization: true },
    });

    if (unlinkedOriginalUser) {
      if (unlinkedOriginalUser.isActive === false) {
        throw new UnauthorizedException('User account is deactivated');
      }
      this.logger.log(
        `Restoring unlinked original user account ${unlinkedOriginalUser.id} (${unlinkedOriginalUser.email}) for sub ${auth0Sub}`,
      );
      // Clean up empty newly-created dummy user/org if one was created during accidental onboarding
      if (user && user.id !== unlinkedOriginalUser.id) {
        const dummyOrgId = user.orgId;
        await this.prisma.user.update({
          where: { id: user.id },
          data: {
            auth0Sub: `dummy_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            email: `dummy_${Date.now()}_${Math.random().toString(36).slice(2, 7)}@placeholder.com`,
          },
        }).catch(() => null);
        await this.prisma.user.delete({ where: { id: user.id } }).catch(() => null);
        const remainingUsers = await this.prisma.user.count({ where: { orgId: dummyOrgId } });
        if (remainingUsers === 0) {
          await this.prisma.organization.delete({ where: { id: dummyOrgId } }).catch(() => null);
        }
      }

      // Reconnect original user
      user = await this.prisma.user.update({
        where: { id: unlinkedOriginalUser.id },
        data: {
          auth0Sub,
          ...(isEmailVerified === true &&
          normalizedCallerEmail &&
          !isPlaceholderEmail(normalizedCallerEmail)
            ? { email: normalizedCallerEmail }
            : {}),
        },
        include: { organization: true },
      });
    }

    // 2. Placeholder email auto-upgrade, only to an address Auth0 has confirmed
    if (
      user &&
      isEmailVerified === true &&
      normalizedCallerEmail &&
      !isPlaceholderEmail(normalizedCallerEmail) &&
      isPlaceholderEmail(user.email)
    ) {
      user = await this.prisma.user.update({
        where: { id: user.id },
        data: { email: normalizedCallerEmail },
        include: { organization: true },
      }).catch((err: any) => {
        this.logger.warn(
          `Skipped placeholder email upgrade for user ${user!.id}: ${err?.message || err}`,
        );
        return user!;
      });
    }

    // 3. Safety guard against admin sub corruption:
    // Unlink if the database record belongs to a configured support admin email
    // but the authenticated token email does not match
    if (
      user &&
      normalizedCallerEmail &&
      !normalizedCallerEmail.includes('@placeholder.com') &&
      user.email?.toLowerCase() !== normalizedCallerEmail &&
      supportAdminEmails.includes(user.email?.toLowerCase() || '')
    ) {
      this.logger.warn(
        `Auth0 sub mismatch on admin account (${user.email}) for token (${normalizedCallerEmail}). Unlinking sub.`,
      );
      await this.prisma.user.update({
        where: { id: user.id },
        data: { auth0Sub: `unlinked_${Date.now()}_${Math.random().toString(36).substring(7)}` },
      });
      user = null;
    }

    // 4. Auto-link an existing User record by Auth0-verified email (supports
    // support staff pre-provisioning as well as switching Auth0 login methods, e.g.
    // Email+Password <-> Google OAuth, or accepting an org invite via Google).
    // CRITICAL SECURITY GUARD: Unverified emails must NEVER auto-link or escalate roles.
    if (!user && normalizedCallerEmail && !normalizedCallerEmail.includes('@placeholder.com')) {
      let isDesignatedAdmin =
        supportAdminSubs.includes(auth0Sub) ||
        (isEmailVerified === true &&
          supportAdminEmails.includes(normalizedCallerEmail));

      let preProvisionedRole: Role | null = null;
      let existingEmailLookup: { role: Role; isActive: boolean } | null = null;
      if (!isDesignatedAdmin && isEmailVerified === true) {
        existingEmailLookup = await this.prisma.user.findUnique({
          where: { email: normalizedCallerEmail },
          select: { role: true, isActive: true },
        });
        if (
          existingEmailLookup &&
          (existingEmailLookup.role === Role.SUPPORT_ADMIN ||
            existingEmailLookup.role === Role.SUPPORT_REP)
        ) {
          isDesignatedAdmin = true;
          preProvisionedRole = existingEmailLookup.role;
        }
      }

      if (isDesignatedAdmin) {
        user = await this.prisma.user.findUnique({
          where: { email: normalizedCallerEmail },
          include: { organization: true },
        });

        if (user && user.auth0Sub !== auth0Sub) {
          if (user.isActive === false) {
            throw new UnauthorizedException('User account is deactivated');
          }
          const previousSub = user.auth0Sub;
          user = await this.prisma.user.update({
            where: { id: user.id },
            data: {
              auth0Sub,
              role: preProvisionedRole || Role.SUPPORT_ADMIN,
            },
            include: { organization: true },
          });
          if (previousSub && previousSub !== auth0Sub) {
            Auth0JwtStrategy.invalidateCache(previousSub);
          }
          Auth0JwtStrategy.invalidateCache(auth0Sub);
        }
      } else if (isEmailVerified === true && existingEmailLookup) {
        if (existingEmailLookup.isActive === false) {
          throw new UnauthorizedException('User account is deactivated');
        }
        const existingUser = await this.prisma.user.findUnique({
          where: { email: normalizedCallerEmail },
          include: { organization: true },
        });
        if (existingUser) {
          if (existingUser.isActive === false) {
            throw new UnauthorizedException('User account is deactivated');
          }
          if (!existingUser.auth0Sub?.startsWith('unlinked_')) {
            if (existingUser.auth0Sub !== auth0Sub) {
              const previousSub = existingUser.auth0Sub;
              user = await this.prisma.user.update({
                where: { id: existingUser.id },
                data: { auth0Sub },
                include: { organization: true },
              });
              if (previousSub && previousSub !== auth0Sub) {
                Auth0JwtStrategy.invalidateCache(previousSub);
              }
              Auth0JwtStrategy.invalidateCache(auth0Sub);
            } else {
              user = existingUser;
            }
          }
        }
      }
    }

    if (!user) {
      return null;
    }

    if (user.isActive === false) {
      throw new UnauthorizedException('User account is deactivated');
    }

    const isDesignatedAdmin =
      supportAdminSubs.includes(auth0Sub) ||
      (isEmailVerified === true &&
        Boolean(user.email && supportAdminEmails.includes(user.email.toLowerCase())));

    if (isDesignatedAdmin && user.role !== Role.SUPPORT_ADMIN) {
      user = await this.prisma.user.update({
        where: { id: user.id },
        data: { role: Role.SUPPORT_ADMIN },
        include: { organization: true },
      });
    }

    const supportRole = getEffectiveSupportRole(user);

    return {
      id: user.id,
      orgId: user.orgId,
      email: user.email,
      name: user.name,
      role: user.role,
      supportRole,
      isPlatformOnly: Boolean((user as any).isPlatformOnly),
      avatarUrl: user.avatarUrl,
      isActive: user.isActive,
      isDemoAccount: user.isDemoAccount,
      organization: serializePublicOrganization(user.organization),
    };
  }

  async getRecruiterMe(
    auth0Sub: string,
    callerEmail?: string,
    isEmailVerified = false,
  ) {
    let recruiter = await this.prisma.recruiterProfile.findUnique({
      where: { auth0Sub },
    });

    const normalizedCallerEmail = callerEmail?.trim().toLowerCase();

    if (
      !recruiter &&
      isEmailVerified === true &&
      normalizedCallerEmail &&
      !normalizedCallerEmail.includes('@placeholder.com')
    ) {
      const candidateBySub = this.prisma.candidateProfile
        ? await this.prisma.candidateProfile.findUnique({ where: { auth0Sub } })
        : null;
      if (!candidateBySub) {
        const existingByEmail = await this.prisma.recruiterProfile.findUnique({
          where: { email: normalizedCallerEmail },
        });
        if (existingByEmail) {
          if (existingByEmail.isActive === false) {
            throw new UnauthorizedException('User account is deactivated');
          }
          if (!existingByEmail.auth0Sub?.startsWith('unlinked_')) {
            const previousSub = existingByEmail.auth0Sub;
            recruiter = await this.prisma.recruiterProfile.update({
              where: { id: existingByEmail.id },
              data: { auth0Sub },
            });
            if (previousSub && previousSub !== auth0Sub) {
              Auth0JwtStrategy.invalidateCache(previousSub);
            }
            Auth0JwtStrategy.invalidateCache(auth0Sub);
          }
        }
      }
    }

    if (!recruiter) {
      return null;
    }

    if (recruiter.isActive === false) {
      throw new UnauthorizedException('User account is deactivated');
    }

    if (
      isEmailVerified === true &&
      normalizedCallerEmail &&
      !isPlaceholderEmail(normalizedCallerEmail) &&
      recruiter.email?.toLowerCase() !== normalizedCallerEmail
    ) {
      // Auto-heal: update placeholder or outdated email to the verified Auth0 email
      await this.prisma.recruiterProfile
        .update({
          where: { id: recruiter.id },
          data: { email: normalizedCallerEmail },
        })
        .then(() => {
          recruiter!.email = normalizedCallerEmail;
        })
        .catch((err: any) => {
          this.logger.warn(
            `Skipped recruiter email auto-heal for ${recruiter!.id}: ${err?.message || err}`,
          );
        });
    }

    await healDemoHeadlineRecord(recruiter, (id, headline) =>
      this.prisma.recruiterProfile.update({ where: { id }, data: { headline } }),
    );

    return {
      id: recruiter.id,
      email: recruiter.email,
      name: recruiter.name,
      phone: recruiter.phone,
      headline: recruiter.headline,
      specializations: recruiter.specializations,
      experienceYears: recruiter.experienceYears,
      linkedinUrl: recruiter.linkedinUrl,
      isVerified: recruiter.isVerified,
      isActive: recruiter.isActive,
      isDemoAccount: recruiter.isDemoAccount,
    };
  }

  async getCandidateMe(
    auth0Sub: string,
    callerEmail?: string,
    isEmailVerified = false,
  ) {
    const candidate = await this.prisma.candidateProfile.findUnique({
      where: { auth0Sub },
    });

    if (!candidate) {
      return null;
    }

    if (candidate.isActive === false) {
      throw new UnauthorizedException('User account is deactivated');
    }

    const normalizedCallerEmail = callerEmail?.trim().toLowerCase();
    if (
      isEmailVerified === true &&
      normalizedCallerEmail &&
      !isPlaceholderEmail(normalizedCallerEmail) &&
      candidate.email?.toLowerCase() !== normalizedCallerEmail
    ) {
      // Auto-heal: update placeholder or outdated email to the verified Auth0 email
      await this.prisma.candidateProfile
        .update({
          where: { id: candidate.id },
          data: {
            email: normalizedCallerEmail,
            emailHash: hashEmail(normalizedCallerEmail),
          },
        })
        .then(() => {
          candidate.email = normalizedCallerEmail;
        })
        .catch((err: any) => {
          this.logger.warn(
            `Skipped candidate email auto-heal for ${candidate.id}: ${err?.message || err}`,
          );
        });
    }

    await healDemoHeadlineRecord(candidate, (id, headline) =>
      this.prisma.candidateProfile.update({ where: { id }, data: { headline } }),
    );

    return {
      id: candidate.id,
      email: candidate.email,
      name: candidate.name,
      headline: candidate.headline,
      currentDesignation: candidate.currentDesignation,
      experienceYears: candidate.experienceYears,
      skills: candidate.skills,
      workModel: candidate.workModel,
      isProfileComplete: candidate.isProfileComplete,
      isActive: candidate.isActive,
      isDemoAccount: candidate.isDemoAccount,
    };
  }

  async syncFromAuth0(dto: SyncDto, webhookSecret: string) {
    if (!this.syncSecret || !webhookSecret) {
      throw new UnauthorizedException('Invalid webhook secret');
    }
    const providedBuf = Buffer.from(webhookSecret, 'utf8');
    const expectedBuf = Buffer.from(this.syncSecret, 'utf8');
    if (
      providedBuf.length !== expectedBuf.length ||
      !timingSafeEqual(providedBuf, expectedBuf)
    ) {
      throw new UnauthorizedException('Invalid webhook secret');
    }

    const updateData: Record<string, string> = {};
    // Accounts are found by email, so only an address Auth0 has confirmed may replace one. Sign-in
    // picks up the rest once they are confirmed.
    if (dto.email && dto.emailVerified === true) {
      updateData.email = dto.email.trim().toLowerCase();
    }
    if (dto.name) updateData.name = dto.name;
    if (dto.avatarUrl) updateData.avatarUrl = dto.avatarUrl;

    if (Object.keys(updateData).length === 0) {
      return { updated: false };
    }

    const [userRes, recRes, candRes] = await Promise.all([
      this.prisma.user.updateMany({
        where: { auth0Sub: dto.auth0Sub },
        data: updateData,
      }),
      this.prisma.recruiterProfile.updateMany({
        where: { auth0Sub: dto.auth0Sub },
        data: {
          ...(updateData.email ? { email: updateData.email } : {}),
          ...(updateData.name ? { name: updateData.name } : {}),
          ...(updateData.avatarUrl ? { avatarUrl: updateData.avatarUrl } : {}),
        },
      }),
      this.prisma.candidateProfile.updateMany({
        where: { auth0Sub: dto.auth0Sub },
        data: {
          ...(updateData.email
            ? { email: updateData.email, emailHash: hashEmail(updateData.email) }
            : {}),
          ...(updateData.name ? { name: updateData.name } : {}),
        },
      }),
    ]);

    Auth0JwtStrategy.invalidateCache(dto.auth0Sub);

    const updatedCount = userRes.count + recRes.count + candRes.count;
    this.logger.log(`Synced Auth0 profile for sub "${dto.auth0Sub}" (${updatedCount} profile(s))`);

    return { updated: updatedCount > 0, updatedCount };
  }

  // -------------------------------------------------------------------------
  // DEMO ACCOUNT — provision all 3 profiles for a single Auth0 sub
  // -------------------------------------------------------------------------

  async provisionDemo(auth0Sub: string, email: string, dto: DemoProvisionDto) {
    if (
      process.env.NODE_ENV === 'production' &&
      process.env.ENABLE_DEMO_MODE !== 'true'
    ) {
      throw new ForbiddenException(
        'Demo account provisioning is disabled in production.',
      );
    }
    auth0Sub = auth0Sub.trim();
    email = email.trim().toLowerCase();
    const [existingUser, existingRecruiter, existingCandidate] =
      await Promise.all([
        this.prisma.user.findUnique({ where: { auth0Sub } }),
        this.prisma.recruiterProfile.findUnique({ where: { auth0Sub } }),
        this.prisma.candidateProfile.findUnique({ where: { auth0Sub } }),
      ]);

    const hasNonDemo =
      (existingUser && !existingUser.isDemoAccount) ||
      (existingRecruiter && !existingRecruiter.isDemoAccount) ||
      (existingCandidate && !existingCandidate.isDemoAccount);

    if (hasNonDemo) {
      throw new ConflictException(
        'This Auth0 account already has a real (non-demo) profile. Cannot provision demo on a real account.',
      );
    }

    if (
      existingUser?.isDemoAccount &&
      existingRecruiter?.isDemoAccount &&
      existingCandidate?.isDemoAccount
    ) {
      await Promise.all([
        healDemoHeadlineRecord(existingRecruiter, (id, headline) =>
          this.prisma.recruiterProfile.update({ where: { id }, data: { headline } }),
        ),
        healDemoHeadlineRecord(existingCandidate, (id, headline) =>
          this.prisma.candidateProfile.update({ where: { id }, data: { headline } }),
        ),
      ]);
      throw new ConflictException('Demo account is already fully provisioned.');
    }

    const domain = email.split('@')[1] ?? 'demo.questedge.com';
    const localPart = email.split('@')[0];
    const recruiterEmail = `${localPart}+recruiter@${domain}`;
    const candidateEmail = `${localPart}+candidate@${domain}`;

    const result = await this.prisma.$transaction(async (tx) => {
      let companyUser = existingUser;
      let organization: any = null;

      if (!companyUser) {
        organization = await tx.organization.create({
          data: { name: dto.orgName, industry: dto.industry ?? 'Technology' },
        });
        companyUser = await tx.user.create({
          data: {
            orgId: organization.id,
            email,
            auth0Sub,
            name: dto.name,
            role: Role.ADMIN,
            userType: UserType.COMPANY_ADMIN,
            isDemoAccount: true,
          },
        });
      } else {
        organization = await tx.organization.findUnique({
          where: { id: companyUser.orgId },
        });
      }

      let recruiterProfile = existingRecruiter;
      if (!recruiterProfile) {
        recruiterProfile = await tx.recruiterProfile.create({
          data: {
            auth0Sub,
            email: recruiterEmail,
            name: `${dto.name} (Talent Scout)`,
            headline: 'Demo Talent Scout — Technical Talent Acquisition',
            experienceYears: 5,
            isVerified: true,
            verifiedAt: new Date(),
            isDemoAccount: true,
          },
        });
      }

      let candidateProfile = existingCandidate;
      if (!candidateProfile) {
        const emailHash = createHash('sha256')
          .update(candidateEmail.toLowerCase().trim())
          .digest('hex');
        candidateProfile = await tx.candidateProfile.create({
          data: {
            auth0Sub,
            email: candidateEmail,
            emailHash,
            name: `${dto.name} (Candidate)`,
            headline: 'Demo Candidate — Full-Stack Engineer',
            experienceYears: 4,
            currentCompany: 'Previous Corp',
            currentDesignation: 'Software Engineer',
            skills: ['TypeScript', 'React', 'Node.js', 'PostgreSQL'],
            isProfileComplete: true,
            isDemoAccount: true,
          },
        });
      }

      return { companyUser, organization, recruiterProfile, candidateProfile };
    });

    this.logger.log(
      `Demo account provisioned for auth0Sub: ${auth0Sub} | email: ${email}`,
    );

    return {
      message: 'Demo account fully provisioned with all 3 role profiles.',
      companyUser: {
        id: result.companyUser.id,
        email: result.companyUser.email,
        role: result.companyUser.role,
        userType: result.companyUser.userType,
        isDemoAccount: true,
      },
      organization: serializePublicOrganization(result.organization),
      recruiterProfile: {
        id: result.recruiterProfile.id,
        email: result.recruiterProfile.email,
        isDemoAccount: true,
      },
      candidateProfile: {
        id: result.candidateProfile.id,
        email: result.candidateProfile.email,
        isDemoAccount: true,
      },
    };
  }

  async getDemoRoleProfile(auth0Sub: string, targetRole: DemoRoleTarget) {
    switch (targetRole) {
      case DemoRoleTarget.COMPANY: {
        const user = await this.prisma.user.findUnique({
          where: { auth0Sub },
          include: { organization: true },
        });
        if (!user?.isDemoAccount) return null;
        return {
          userType: 'COMPANY_USER',
          activeRole: 'COMPANY',
          isProvisioned: true,
          profile: {
            id: user.id,
            email: user.email,
            name: user.name,
            role: user.role,
            avatarUrl: user.avatarUrl,
            isActive: user.isActive,
isDemoAccount: true,
            organization: serializePublicOrganization(user.organization),
          },
        };
      }
      case DemoRoleTarget.RECRUITER: {
        const recruiter = await this.prisma.recruiterProfile.findUnique({
          where: { auth0Sub },
        });
        if (!recruiter?.isDemoAccount) return null;
        await healDemoHeadlineRecord(recruiter, (id, headline) =>
          this.prisma.recruiterProfile.update({ where: { id }, data: { headline } }),
        );
        return {
          userType: 'RECRUITER',
          activeRole: 'RECRUITER',
          isProvisioned: true,
          profile: {
            id: recruiter.id,
            email: recruiter.email,
            name: recruiter.name,
            phone: recruiter.phone,
            headline: recruiter.headline,
            specializations: recruiter.specializations,
            experienceYears: recruiter.experienceYears,
            linkedinUrl: recruiter.linkedinUrl,
            isVerified: recruiter.isVerified,
            isActive: recruiter.isActive,
isDemoAccount: true,
          },
        };
      }
      case DemoRoleTarget.CANDIDATE: {
        const candidate = await this.prisma.candidateProfile.findUnique({
          where: { auth0Sub },
        });
        if (!candidate?.isDemoAccount) return null;
        await healDemoHeadlineRecord(candidate, (id, headline) =>
          this.prisma.candidateProfile.update({ where: { id }, data: { headline } }),
        );
        return {
          userType: 'CANDIDATE',
          activeRole: 'CANDIDATE',
          isProvisioned: true,
          profile: {
            id: candidate.id,
            email: candidate.email,
            name: candidate.name,
            headline: candidate.headline,
            isActive: candidate.isActive,
isDemoAccount: true,
          },
        };
      }
    }
  }
}
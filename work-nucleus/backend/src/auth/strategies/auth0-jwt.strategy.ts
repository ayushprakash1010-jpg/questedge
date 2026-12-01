import { Injectable, UnauthorizedException, Logger } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { passportJwtSecret } from 'jwks-rsa';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service';
import { Role } from '@prisma/client';
import {
  buildTrustedAuth0Issuers,
  normalizeAuth0Domain,
  resolveTrustedUserInfoOrigin,
} from '../auth0-domain.util';
import { BoundedTtlMap } from '../../common/cache/bounded-ttl-map';
import {
  getEffectiveSupportRole,
  isPlatformSupportRole,
} from '../support-role.util';

interface Auth0JwtPayload {
  sub: string;
  iss?: string;
  email?: string;
  email_verified?: boolean;
  name?: string;
  picture?: string;
  // Namespaced custom claims added via Auth0 Login Action
  'https://api.questedge.com/email'?: string;
  'https://api.questedge.com/name'?: string;
  'https://api.questedge.com/user_type'?: string;
}

@Injectable()
export class Auth0JwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  private readonly logger = new Logger(Auth0JwtStrategy.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
  ) {
    const domain = normalizeAuth0Domain(
      configService.get<string>('AUTH0_DOMAIN'),
    );
    const managementDomain = normalizeAuth0Domain(
      configService.get<string>('AUTH0_MANAGEMENT_DOMAIN'),
    );
    const audience = configService.get<string>('AUTH0_AUDIENCE');
    const trustedIssuers = buildTrustedAuth0Issuers(domain, managementDomain);
    const issuerOption =
      trustedIssuers.length > 1
        ? (trustedIssuers as [string, ...string[]])
        : trustedIssuers[0] ?? `https://${domain}/`;

    super({
      secretOrKeyProvider: passportJwtSecret({
        cache: true,
        rateLimit: true,
        jwksRequestsPerMinute: 5,
        jwksUri: `https://${domain}/.well-known/jwks.json`,
      }),
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      issuer: issuerOption,
      audience,
      algorithms: ['RS256'],
      passReqToCallback: true,
    });
    Auth0JwtStrategy.activeInstances.add(this);
  }

  private static activeInstances = new Set<Auth0JwtStrategy>();
  private authCache = new BoundedTtlMap<string, any>(2000, 60_000);

  public static invalidateCache(auth0Sub?: string) {
    for (const instance of Auth0JwtStrategy.activeInstances) {
      if (auth0Sub) {
        instance.authCache.delete(auth0Sub);
      } else {
        instance.authCache.clear();
      }
    }
  }

  async validate(req: any, payload: Auth0JwtPayload) {
    const auth0Sub = payload.sub?.trim();
    const userType =
      payload['https://api.questedge.com/user_type'] || 'COMPANY_USER';

    if (!auth0Sub) {
      throw new UnauthorizedException('Invalid token: missing sub claim');
    }

    let isEmailVerified = payload.email_verified === true;
    let tokenEmail = (
      payload['https://api.questedge.com/email'] ||
      payload.email ||
      ''
    ).toLowerCase().trim();

    // If token email is empty or not yet confirmed verified, fetch Auth0 /userinfo
    if (!tokenEmail || !isEmailVerified) {
      const userInfoOrigin = resolveTrustedUserInfoOrigin(
        payload.iss,
        this.configService.get<string>('AUTH0_DOMAIN'),
        this.configService.get<string>('AUTH0_MANAGEMENT_DOMAIN'),
      );
      const authHeader = req?.headers?.authorization;
      if (userInfoOrigin && authHeader) {
        try {
          const userInfoRes = await fetch(`${userInfoOrigin}/userinfo`, {
            headers: { Authorization: authHeader },
          });
          if (userInfoRes.ok) {
            const userInfo = (await userInfoRes.json()) as any;
            if (userInfo?.email) {
              tokenEmail = userInfo.email.toLowerCase().trim();
            }
            if (userInfo?.email_verified === true) {
              isEmailVerified = true;
            }
          }
        } catch (e: any) {
          this.logger.warn(`Could not fetch userinfo from Auth0: ${e?.message}`);
        }
      }
    }

    // Verified email: strictly requires email_verified === true
    const verifiedEmail = isEmailVerified ? tokenEmail : '';
    const trustedEmail = tokenEmail;

    // Client header email: NEVER used for admin checks or privilege grants.
    // In non-production development only, can be a fallback for general user profile lookups.
    const isDev = process.env.NODE_ENV !== 'production';
    const headerEmail = (
      (req?.headers?.['x-user-email'] as string) || ''
    ).toLowerCase().trim();

    let rawEmail = trustedEmail;
    if (!rawEmail && isDev && headerEmail) {
      rawEmail = headerEmail;
    }

    const supportAdminEmails = (process.env.SUPPORT_ADMIN_EMAILS || '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);

    const supportAdminSubs = (process.env.SUPPORT_ADMIN_SUBS || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    // CRITICAL SECURITY GUARD:
    // Only strictly verified email (email_verified === true) or immutable sub can qualify for admin privileges.
    // Pre-provisioned SUPPORT_REP users must NOT be promoted to SUPPORT_ADMIN on login.
    const isEnvRootAdmin =
      supportAdminSubs.includes(auth0Sub) ||
      (Boolean(verifiedEmail) && supportAdminEmails.includes(verifiedEmail));
    let isDesignatedAdmin = isEnvRootAdmin;
    let preProvisionedSupportRole: Role | null = null;
    let emailLookupUser: {
      role: Role;
      supportRole?: Role | null;
      isPlatformOnly?: boolean;
      isActive: boolean;
    } | null = null;

    if (!isDesignatedAdmin && verifiedEmail) {
      emailLookupUser = await this.prisma.user.findUnique({
        where: { email: verifiedEmail },
        select: { role: true, supportRole: true, isPlatformOnly: true, isActive: true },
      });
      if (emailLookupUser?.role === Role.SUPPORT_ADMIN) {
        isDesignatedAdmin = true;
        preProvisionedSupportRole = Role.SUPPORT_ADMIN;
      } else if (emailLookupUser?.role === Role.SUPPORT_REP) {
        preProvisionedSupportRole = Role.SUPPORT_REP;
      } else {
        const decoupledSupportRole = getEffectiveSupportRole(emailLookupUser);
        if (decoupledSupportRole) {
          preProvisionedSupportRole = decoupledSupportRole;
        }
      }
    }

    const demoEmailEnv = process.env.DEMO_EMAIL?.trim().toLowerCase();
    const isDemoAccount =
      (demoEmailEnv ? rawEmail === demoEmailEnv : false) ||
      (process.env.DEMO_AUTH0_SUB &&
        auth0Sub === process.env.DEMO_AUTH0_SUB.trim());

    // Check cache (bypassed for demo accounts and support staff for instant updates)
    const isSupportStaff = isDesignatedAdmin || preProvisionedSupportRole !== null;
    if (!isDemoAccount && !isSupportStaff) {
      const cached = this.authCache.get(auth0Sub);
      if (cached) {
        if (cached.isActive === false) {
          throw new UnauthorizedException('User account is deactivated');
        }
        return cached;
      }
    }

    let resolvedProfile: any = null;
    let actualUserType = userType;

    if (userType === 'CANDIDATE') {
      resolvedProfile = await this.prisma.candidateProfile.findUnique({
        where: { auth0Sub },
      });
      if (
        resolvedProfile &&
        rawEmail &&
        !rawEmail.includes('@placeholder.com') &&
        resolvedProfile.email?.includes('@placeholder.com')
      ) {
        resolvedProfile.email = rawEmail;
        await this.prisma.candidateProfile.update({
          where: { id: resolvedProfile.id },
          data: { email: rawEmail },
        }).catch(() => null);
      }
    } else if (userType === 'RECRUITER') {
      resolvedProfile = await this.prisma.recruiterProfile.findUnique({
        where: { auth0Sub },
      });
      if (
        resolvedProfile &&
        rawEmail &&
        !rawEmail.includes('@placeholder.com') &&
        resolvedProfile.email?.includes('@placeholder.com')
      ) {
        resolvedProfile.email = rawEmail;
        await this.prisma.recruiterProfile.update({
          where: { id: resolvedProfile.id },
          data: { email: rawEmail },
        }).catch(() => null);
      }
    } else {
      // Defaulted to COMPANY_USER, but let's double check if they are actually a Recruiter or Candidate
      resolvedProfile = await this.prisma.user.findUnique({
        where: { auth0Sub },
        include: { organization: true },
      });

      // 1. Reconnect any unlinked account from previous placeholder era (e.g. GCC in Quest)
      const unlinkedOriginalUser = await this.prisma.user.findFirst({
        where: {
          email: `${auth0Sub}@placeholder.com`,
          auth0Sub: { startsWith: 'unlinked_' },
        },
        include: { organization: true },
      });

      if (unlinkedOriginalUser) {
        if (resolvedProfile && resolvedProfile.id !== unlinkedOriginalUser.id) {
          const dummyOrgId = resolvedProfile.orgId;
          await this.prisma.user.update({
            where: { id: resolvedProfile.id },
            data: {
              auth0Sub: `dummy_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
              email: `dummy_${Date.now()}_${Math.random().toString(36).slice(2, 7)}@placeholder.com`,
            },
          }).catch(() => null);
          await this.prisma.user.delete({ where: { id: resolvedProfile.id } }).catch(() => null);
          const remainingUsers = await this.prisma.user.count({ where: { orgId: dummyOrgId } });
          if (remainingUsers === 0) {
            await this.prisma.organization.delete({ where: { id: dummyOrgId } }).catch(() => null);
          }
        }
        resolvedProfile = await this.prisma.user.update({
          where: { id: unlinkedOriginalUser.id },
          data: {
            auth0Sub,
            ...(rawEmail && !rawEmail.includes('@placeholder.com') ? { email: rawEmail } : {}),
          },
          include: { organization: true },
        });
      }

      // Safety check: protect configured support admins from accidental auth0Sub hijack
      if (
        resolvedProfile &&
        rawEmail &&
        !rawEmail.includes('@placeholder.com') &&
        resolvedProfile.email &&
        resolvedProfile.email.toLowerCase() !== rawEmail &&
        supportAdminEmails.includes(resolvedProfile.email.toLowerCase())
      ) {
        this.logger.warn(
          `Sub mismatch in strategy: admin record ${resolvedProfile.email} does not match token email ${rawEmail}. Clearing.`,
        );
        resolvedProfile = null;
      }

      // Auto-upgrade placeholder email if rawEmail is available
      if (
        resolvedProfile &&
        rawEmail &&
        !rawEmail.includes('@placeholder.com') &&
        resolvedProfile.email?.includes('@placeholder.com')
      ) {
        resolvedProfile = await this.prisma.user.update({
          where: { id: resolvedProfile.id },
          data: { email: rawEmail },
          include: { organization: true },
        }).catch((err: any) => {
          this.logger.warn(
            `Skipped placeholder email upgrade for user ${resolvedProfile.id}: ${err?.message || err}`,
          );
          return resolvedProfile;
        });
      }

      if (!resolvedProfile) {
        const portalHint = (
          (req?.headers?.['x-demo-role'] || req?.headers?.['x-portal-role']) as string | undefined
        )
          ?.toUpperCase()
          ?.trim();
        const preferCandidate = portalHint === 'CANDIDATE';

        const tryRecruiter = async () => {
          const recruiterProfile = await this.prisma.recruiterProfile.findUnique({
            where: { auth0Sub },
          });
          if (
            recruiterProfile &&
            (!rawEmail ||
              recruiterProfile.email?.includes('@placeholder.com') ||
              rawEmail.includes('@placeholder.com') ||
              recruiterProfile.email?.toLowerCase() === rawEmail)
          ) {
            if (
              rawEmail &&
              !rawEmail.includes('@placeholder.com') &&
              recruiterProfile.email?.includes('@placeholder.com')
            ) {
              recruiterProfile.email = rawEmail;
              await this.prisma.recruiterProfile
                .update({
                  where: { id: recruiterProfile.id },
                  data: { email: rawEmail },
                })
                .catch(() => null);
            }
            resolvedProfile = recruiterProfile;
            actualUserType = 'RECRUITER';
            return true;
          }
          return false;
        };

        const tryCandidate = async () => {
          const candidateProfile = await this.prisma.candidateProfile.findUnique({
            where: { auth0Sub },
          });
          if (
            candidateProfile &&
            (!rawEmail ||
              candidateProfile.email?.includes('@placeholder.com') ||
              rawEmail.includes('@placeholder.com') ||
              candidateProfile.email?.toLowerCase() === rawEmail)
          ) {
            if (
              rawEmail &&
              !rawEmail.includes('@placeholder.com') &&
              candidateProfile.email?.includes('@placeholder.com')
            ) {
              candidateProfile.email = rawEmail;
              await this.prisma.candidateProfile
                .update({
                  where: { id: candidateProfile.id },
                  data: { email: rawEmail },
                })
                .catch(() => null);
            }
            resolvedProfile = candidateProfile;
            actualUserType = 'CANDIDATE';
            return true;
          }
          return false;
        };

        if (preferCandidate) {
          if (!(await tryCandidate())) {
            await tryRecruiter();
          }
        } else {
          if (!(await tryRecruiter())) {
            await tryCandidate();
          }
        }
      }
    }

    if (!rawEmail && resolvedProfile?.email) {
      rawEmail = resolvedProfile.email.toLowerCase().trim();
    }

    // ── P0-03: Support admin / pre-provisioned support rep linking ───────
    const isSupportAdmin = isDesignatedAdmin;

    if (isSupportAdmin || preProvisionedSupportRole) {
      const adminEmail = verifiedEmail || `${auth0Sub}@placeholder.com`;
      const adminName =
        payload['https://api.questedge.com/name'] ||
        payload.name ||
        (isDev ? req?.headers?.['x-user-name'] : undefined) ||
        'Platform Admin';

      if (resolvedProfile && 'role' in resolvedProfile) {
        if (resolvedProfile.isActive === false) {
          throw new UnauthorizedException('User account is deactivated');
        }
        if (isSupportAdmin && resolvedProfile.role !== Role.SUPPORT_ADMIN) {
          resolvedProfile = await this.prisma.user.update({
            where: { id: resolvedProfile.id },
            data: {
              role: Role.SUPPORT_ADMIN,
              ...(adminEmail && !resolvedProfile.email ? { email: adminEmail } : {}),
            },
            include: { organization: true },
          });
        }
      } else {
        // Check if user exists by email
        const existingUser = await this.prisma.user.findUnique({
          where: { email: adminEmail },
          include: { organization: true },
        });

        if (existingUser) {
          if (existingUser.isActive === false) {
            throw new UnauthorizedException('User account is deactivated');
          }
          const keepTenantRole =
            !isEnvRootAdmin &&
            Boolean(existingUser.supportRole) &&
            !isPlatformSupportRole(existingUser.role);
          const linkedRole = keepTenantRole
            ? existingUser.role
            : existingUser.role === Role.SUPPORT_REP && !isSupportAdmin
              ? Role.SUPPORT_REP
              : Role.SUPPORT_ADMIN;
          resolvedProfile = await this.prisma.user.update({
            where: { id: existingUser.id },
            data: {
              auth0Sub,
              role: linkedRole,
            },
            include: { organization: true },
          });
        } else if (isSupportAdmin) {
          let platformOrg = await this.prisma.organization.findFirst({
            where: { name: 'QuestEdge Platform' },
          });
          if (!platformOrg) {
            platformOrg = await this.prisma.organization.create({
              data: {
                name: 'QuestEdge Platform',
                industry: 'Technology',
              },
            });
          }

          resolvedProfile = await this.prisma.user.upsert({
            where: { auth0Sub },
            update: {
              role: Role.SUPPORT_ADMIN,
              email: adminEmail,
            },
            create: {
              auth0Sub,
              email: adminEmail,
              name: adminName,
              role: Role.SUPPORT_ADMIN,
              orgId: platformOrg.id,
              isActive: true,
            },
            include: { organization: true },
          });
          if (resolvedProfile.isActive === false) {
            throw new UnauthorizedException('User account is deactivated');
          }
        }
      }
      actualUserType = 'COMPANY_USER';
    }

    // Relink an existing Company user or Recruiter profile when the caller signed in
    // with a different Auth0 connection/sub sharing the same Auth0-verified email.
    // Never auto-link CandidateProfile stubs here so new users still choose a portal.
    if (
      !resolvedProfile &&
      !isSupportAdmin &&
      !preProvisionedSupportRole &&
      isEmailVerified === true &&
      verifiedEmail &&
      !verifiedEmail.includes('@placeholder.com')
    ) {
      if (emailLookupUser) {
        if (emailLookupUser.isActive === false) {
          throw new UnauthorizedException('User account is deactivated');
        }
        const existingUser = await this.prisma.user.findUnique({
          where: { email: verifiedEmail },
          include: { organization: true },
        });
        if (existingUser) {
          if (existingUser.isActive === false) {
            throw new UnauthorizedException('User account is deactivated');
          }
          if (!existingUser.auth0Sub?.startsWith('unlinked_')) {
            const previousSub = existingUser.auth0Sub;
            resolvedProfile =
              existingUser.auth0Sub === auth0Sub
                ? existingUser
                : await this.prisma.user.update({
                    where: { id: existingUser.id },
                    data: { auth0Sub },
                    include: { organization: true },
                  });
            if (previousSub && previousSub !== auth0Sub) {
              Auth0JwtStrategy.invalidateCache(previousSub);
            }
            actualUserType = 'COMPANY_USER';
          }
        }
      } else if (this.prisma.recruiterProfile) {
        const existingRecruiter = await this.prisma.recruiterProfile.findUnique({
          where: { email: verifiedEmail },
        });
        if (existingRecruiter) {
          if (existingRecruiter.isActive === false) {
            throw new UnauthorizedException('User account is deactivated');
          }
          if (!existingRecruiter.auth0Sub?.startsWith('unlinked_')) {
            const previousSub = existingRecruiter.auth0Sub;
            resolvedProfile =
              existingRecruiter.auth0Sub === auth0Sub
                ? existingRecruiter
                : await this.prisma.recruiterProfile.update({
                    where: { id: existingRecruiter.id },
                    data: { auth0Sub },
                  });
            if (previousSub && previousSub !== auth0Sub) {
              Auth0JwtStrategy.invalidateCache(previousSub);
            }
            actualUserType = 'RECRUITER';
          }
        }
      }
    }

    if (!resolvedProfile) {
      const unprovisioned = {
        auth0Sub,
        email:
          verifiedEmail ||
          (isDev ? rawEmail : undefined) ||
          `${auth0Sub}@placeholder.com`,
        emailVerified: isEmailVerified,
        name: payload['https://api.questedge.com/name'] || payload.name,
        userType: undefined,
        isProvisioned: false,
      };
      return unprovisioned;
    }

    if (resolvedProfile.isActive === false) {
      throw new UnauthorizedException('User account is deactivated');
    }

    const supportRole =
      actualUserType === 'COMPANY_USER'
        ? getEffectiveSupportRole(resolvedProfile)
        : null;
    let supportUserId =
      actualUserType === 'COMPANY_USER' && supportRole
        ? resolvedProfile.id
        : undefined;
    let supportOrgId =
      actualUserType === 'COMPANY_USER' && supportRole
        ? resolvedProfile.orgId
        : undefined;
    let isPlatformOnly =
      actualUserType === 'COMPANY_USER' &&
      Boolean((resolvedProfile as any).isPlatformOnly);

    // If a shadow platform-only User row exists for an existing Recruiter or Candidate,
    // keep their native Recruiter/Candidate portal active while preserving supportRole.
    if (
      actualUserType === 'COMPANY_USER' &&
      isPlatformOnly &&
      !isDemoAccount &&
      !isEnvRootAdmin
    ) {
      const subMatches = Array.from(
        new Set([resolvedProfile.auth0Sub, auth0Sub].filter(Boolean)),
      );
      const findActiveCompanion = async <
        T extends { isActive?: boolean; auth0Sub?: string | null },
      >(
        delegate?: {
          findUnique: (args: { where: { auth0Sub?: string; email?: string } }) => Promise<T | null>;
        },
      ): Promise<T | null> => {
        if (!delegate) return null;
        for (const sub of subMatches) {
          const record = await delegate.findUnique({ where: { auth0Sub: sub } });
          if (record && record.isActive !== false) return record;
        }
        if (isEmailVerified && verifiedEmail && !verifiedEmail.includes('@placeholder.com')) {
          const byEmail = await delegate.findUnique({ where: { email: verifiedEmail } });
          if (
            byEmail &&
            byEmail.isActive !== false &&
            !byEmail.auth0Sub?.startsWith('unlinked_')
          ) {
            return byEmail;
          }
        }
        return null;
      };

      const companionRecruiter = await findActiveCompanion(this.prisma.recruiterProfile);
      if (companionRecruiter) {
        resolvedProfile = companionRecruiter;
        actualUserType = 'RECRUITER';
        isPlatformOnly = false;
      } else {
        const companionCandidate = await findActiveCompanion(this.prisma.candidateProfile);
        if (companionCandidate) {
          resolvedProfile = companionCandidate;
          actualUserType = 'CANDIDATE';
          isPlatformOnly = false;
        }
      }
    }

    const resolvedUserType =
      actualUserType === 'RECRUITER' || actualUserType === 'CANDIDATE'
        ? actualUserType
        : 'role' in resolvedProfile && resolvedProfile.role === Role.SUPPORT_ADMIN
          ? 'PLATFORM_ADMIN'
          : actualUserType === 'COMPANY_USER' &&
              'role' in resolvedProfile &&
              resolvedProfile.role === Role.ADMIN
            ? 'COMPANY_ADMIN'
            : actualUserType;

    const finalProfile = {
      ...resolvedProfile,
      emailVerified: isEmailVerified,
      userType: resolvedUserType,
      ...(supportRole ? { supportRole, supportUserId, supportOrgId } : {}),
      ...(actualUserType === 'COMPANY_USER' ? { isPlatformOnly } : {}),
      isProvisioned: true,
    };

    // Cache the resolved profile for 60 seconds (skip demo accounts)
    if (!isDemoAccount && !finalProfile.isDemoAccount) {
      this.authCache.set(auth0Sub, finalProfile, 60_000);
    }

    return finalProfile;
  }
}

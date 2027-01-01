import { Injectable, NotFoundException, BadRequestException, Optional } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { Role, UserType } from '@prisma/client';
import { Auth0JwtStrategy } from '../../auth/strategies/auth0-jwt.strategy';
import { Auth0ManagementService } from '../../auth/auth0-management.service';
import { syncAuth0ActivationState } from '../../auth/auth0-activation.util';
import {
  getEffectiveSupportRole,
  isPlatformSupportRole,
} from '../../auth/support-role.util';

export interface ListUsersQuery {
  page?: number;
  limit?: number;
  search?: string;
  role?: Role;
  userType?: UserType;
  isActive?: boolean;
  orgId?: string;
}

@Injectable()
export class PlatformUsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    @Optional() private readonly auth0Management?: Auth0ManagementService,
  ) {}

  private async getValidOrgId(actorId: string): Promise<string> {
    const actor = await this.prisma.user.findUnique({
      where: { id: actorId },
      select: { orgId: true },
    });
    if (actor?.orgId) return actor.orgId;
    const fallbackOrg = await this.prisma.organization.findFirst({
      select: { id: true },
    });
    if (!fallbackOrg) throw new Error('No valid organization found for audit trail');
    return fallbackOrg.id;
  }

  private async getOrCreatePlatformOrg() {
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
    return platformOrg;
  }

  private async findCompanionPortalProfile(email?: string | null) {
    const normalized = email?.trim().toLowerCase();
    if (!normalized) return null;
    if (this.prisma.recruiterProfile?.findUnique) {
      const recruiter = await this.prisma.recruiterProfile.findUnique({
        where: { email: normalized },
      });
      if (recruiter) return { kind: 'RECRUITER' as const, profile: recruiter };
    }
    if (this.prisma.candidateProfile?.findUnique) {
      const candidate = await this.prisma.candidateProfile.findUnique({
        where: { email: normalized },
      });
      if (candidate) return { kind: 'CANDIDATE' as const, profile: candidate };
    }
    return null;
  }

  private async loadShadowSupportRoleMap(emails: string[]) {
    const normalized = Array.from(
      new Set(emails.map((e) => e.trim().toLowerCase()).filter(Boolean)),
    );
    const map = new Map<string, { id: string; supportRole: Role | null }>();
    if (!normalized.length || !this.prisma.user?.findMany) {
      return map;
    }
    const shadows = await this.prisma.user.findMany({
      where: {
        email: { in: normalized },
        OR: [
          { supportRole: { in: [Role.SUPPORT_ADMIN, Role.SUPPORT_REP] } },
          { role: { in: [Role.SUPPORT_ADMIN, Role.SUPPORT_REP] } },
        ],
      },
      select: { id: true, email: true, role: true, supportRole: true },
    });
    for (const u of shadows) {
      map.set(u.email.toLowerCase(), {
        id: u.id,
        supportRole: getEffectiveSupportRole(u),
      });
    }
    return map;
  }

  async listUsers(query: ListUsersQuery) {
    const {
      page = 1,
      limit = 20,
      search,
      role,
      userType,
      isActive,
      orgId,
    } = query;
    const skip = (page - 1) * limit;

    // 1. Recruiter profile filter
    if (userType === UserType.RECRUITER) {
      const recWhere: any = {};
      if (search) {
        recWhere.OR = [
          { name: { contains: search, mode: 'insensitive' } },
          { email: { contains: search, mode: 'insensitive' } },
          { unverifiedEmail: { contains: search, mode: 'insensitive' } },
        ];
      }
      if (isActive !== undefined) recWhere.isActive = isActive;

      const [recruiters, total] = await this.prisma.$transaction([
        this.prisma.recruiterProfile.findMany({
          where: recWhere,
          omit: { unverifiedEmail: false },
          skip,
          take: limit,
          orderBy: { createdAt: 'desc' },
        }),
        this.prisma.recruiterProfile.count({ where: recWhere }),
      ]);

      const supportMap = await this.loadShadowSupportRoleMap(recruiters.map((r) => r.email));

      return {
        data: recruiters.map((r) => ({
          id: r.id,
          name: r.name,
          email: r.email,
          unverifiedEmail: r.unverifiedEmail ?? null,
          role: r.isVerified ? 'VERIFIED_RECRUITER' : 'RECRUITER',
          supportRole: supportMap.get(r.email.toLowerCase())?.supportRole ?? null,
          userType: 'RECRUITER',
          isActive: r.isActive,
          orgId: null,
          orgName: 'Talent Scout Marketplace',
          createdAt: r.createdAt,
          updatedAt: r.updatedAt,
        })),
        meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
      };
    }

    // 2. Candidate profile filter
    if (userType === UserType.CANDIDATE) {
      const candWhere: any = {};
      if (search) {
        candWhere.OR = [
          { name: { contains: search, mode: 'insensitive' } },
          { email: { contains: search, mode: 'insensitive' } },
          { unverifiedEmail: { contains: search, mode: 'insensitive' } },
        ];
      }
      if (isActive !== undefined) candWhere.isActive = isActive;

      const [candidates, total] = await this.prisma.$transaction([
        this.prisma.candidateProfile.findMany({
          where: candWhere,
          omit: { unverifiedEmail: false },
          skip,
          take: limit,
          orderBy: { createdAt: 'desc' },
        }),
        this.prisma.candidateProfile.count({ where: candWhere }),
      ]);

      const supportMap = await this.loadShadowSupportRoleMap(candidates.map((c) => c.email));

      return {
        data: candidates.map((c) => ({
          id: c.id,
          name: c.name,
          email: c.email,
          unverifiedEmail: c.unverifiedEmail ?? null,
          role: 'CANDIDATE',
          supportRole: supportMap.get(c.email.toLowerCase())?.supportRole ?? null,
          userType: 'CANDIDATE',
          isActive: c.isActive,
          orgId: null,
          orgName: 'Candidate Portal',
          createdAt: c.createdAt,
          updatedAt: c.updatedAt,
        })),
        meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
      };
    }

    // 3. Specific Company role or org filter
    const userWhere: any = {};
    const andFilters: any[] = [];
    if (search) {
      andFilters.push({
        OR: [
          { name: { contains: search, mode: 'insensitive' } },
          { email: { contains: search, mode: 'insensitive' } },
          { unverifiedEmail: { contains: search, mode: 'insensitive' } },
        ],
      });
    }
    if (role) {
      if (isPlatformSupportRole(role)) {
        andFilters.push({ OR: [{ role }, { supportRole: role }] });
      } else {
        userWhere.role = role;
      }
    }
    if (andFilters.length > 0) {
      userWhere.AND = andFilters;
    }
    if (userType) userWhere.userType = userType;
    if (isActive !== undefined) userWhere.isActive = isActive;
    if (orgId) userWhere.orgId = orgId;

    if (role || orgId || userType) {
      const [users, total] = await this.prisma.$transaction([
        this.prisma.user.findMany({
          where: userWhere,
          skip,
          take: limit,
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            name: true,
            email: true,
            unverifiedEmail: true,
            role: true,
            supportRole: true,
            isPlatformOnly: true,
            userType: true,
            isActive: true,
            orgId: true,
            createdAt: true,
            updatedAt: true,
            organization: { select: { id: true, name: true } },
          },
        }),
        this.prisma.user.count({ where: userWhere }),
      ]);

      return {
        data: users.map((u) => ({
          ...u,
          supportRole: getEffectiveSupportRole(u),
          orgName: u.organization?.name ?? null,
          organization: undefined,
        })),
        meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
      };
    }

    // 4. Default: Cross-platform directory (Users + Recruiters + Candidates)
    const recWhere: any = {};
    const candWhere: any = {};
    if (search) {
      recWhere.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
        { unverifiedEmail: { contains: search, mode: 'insensitive' } },
      ];
      candWhere.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
        { unverifiedEmail: { contains: search, mode: 'insensitive' } },
      ];
    }
    if (isActive !== undefined) {
      recWhere.isActive = isActive;
      candWhere.isActive = isActive;
    }

    const [users, recruiters, candidates, totalUsers, totalRecruiters, totalCandidates] =
      await Promise.all([
        this.prisma.user.findMany({
          where: userWhere,
          orderBy: { createdAt: 'desc' },
          take: limit + skip,
          select: {
            id: true,
            name: true,
            email: true,
            unverifiedEmail: true,
            role: true,
            supportRole: true,
            isPlatformOnly: true,
            userType: true,
            isActive: true,
            orgId: true,
            createdAt: true,
            updatedAt: true,
            organization: { select: { id: true, name: true } },
          },
        }),
        this.prisma.recruiterProfile.findMany({
          where: recWhere,
          omit: { unverifiedEmail: false },
          orderBy: { createdAt: 'desc' },
          take: limit + skip,
        }),
        this.prisma.candidateProfile.findMany({
          where: candWhere,
          omit: { unverifiedEmail: false },
          orderBy: { createdAt: 'desc' },
          take: limit + skip,
        }),
        this.prisma.user.count({ where: userWhere }),
        this.prisma.recruiterProfile.count({ where: recWhere }),
        this.prisma.candidateProfile.count({ where: candWhere }),
      ]);

    const shadowEmails = users
      .filter((u) => u.isPlatformOnly)
      .map((u) => u.email.toLowerCase());
    const [companionRecEmails, companionCandEmails, shadowSupportMap] =
      await Promise.all([
        shadowEmails.length && this.prisma.recruiterProfile?.findMany
          ? this.prisma.recruiterProfile.findMany({
              where: { email: { in: shadowEmails } },
              select: { email: true },
            })
          : [],
        shadowEmails.length && this.prisma.candidateProfile?.findMany
          ? this.prisma.candidateProfile.findMany({
              where: { email: { in: shadowEmails } },
              select: { email: true },
            })
          : [],
        this.loadShadowSupportRoleMap([
          ...recruiters.map((r) => r.email),
          ...candidates.map((c) => c.email),
        ]),
      ]);
    const shadowedCompanionEmails = new Set([
      ...companionRecEmails.map((r) => r.email.toLowerCase()),
      ...companionCandEmails.map((c) => c.email.toLowerCase()),
    ]);

    const visibleUsers = users.filter(
      (u) => !(u.isPlatformOnly && shadowedCompanionEmails.has(u.email.toLowerCase())),
    );

    const combined = [
      ...visibleUsers.map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        unverifiedEmail: u.unverifiedEmail ?? null,
        role: u.role,
        supportRole: getEffectiveSupportRole(u),
        isPlatformOnly: u.isPlatformOnly,
        userType: u.userType || 'COMPANY_USER',
        isActive: u.isActive,
        orgId: u.orgId,
        orgName: u.organization?.name ?? null,
        createdAt: u.createdAt,
        updatedAt: u.updatedAt,
      })),
      ...recruiters.map((r) => ({
        id: r.id,
        name: r.name,
        email: r.email,
        unverifiedEmail: r.unverifiedEmail ?? null,
        role: r.isVerified ? 'VERIFIED_RECRUITER' : 'RECRUITER',
        supportRole: shadowSupportMap.get(r.email.toLowerCase())?.supportRole ?? null,
        userType: 'RECRUITER',
        isActive: r.isActive,
        orgId: null,
        orgName: 'Talent Scout Marketplace',
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
      })),
      ...candidates.map((c) => ({
        id: c.id,
        name: c.name,
        email: c.email,
        unverifiedEmail: c.unverifiedEmail ?? null,
        role: 'CANDIDATE',
        supportRole: shadowSupportMap.get(c.email.toLowerCase())?.supportRole ?? null,
        userType: 'CANDIDATE',
        isActive: c.isActive,
        orgId: null,
        orgName: 'Candidate Portal',
        createdAt: c.createdAt,
        updatedAt: c.updatedAt,
      })),
    ];

    combined.sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
    const pagedData = combined.slice(skip, skip + limit);
    const total = totalUsers + totalRecruiters + totalCandidates;

    return {
      data: pagedData,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async getUserDetail(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        supportRole: true,
        isPlatformOnly: true,
        userType: true,
        isActive: true,
        orgId: true,
        createdAt: true,
        updatedAt: true,
        organization: { select: { id: true, name: true, industry: true } },
      },
    });

    if (user) {
      const recentActivity = await this.prisma.auditLog.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 20,
        select: {
          id: true,
          action: true,
          entityType: true,
          entityId: true,
          ipAddress: true,
          createdAt: true,
        },
      });
      return {
        ...user,
        supportRole: getEffectiveSupportRole(user),
        recentActivity,
      };
    }

    const recruiter = await this.prisma.recruiterProfile.findUnique({
      where: { id: userId },
    });
    if (recruiter) {
      const companion = this.prisma.user?.findUnique
        ? await this.prisma.user.findUnique({
            where: { email: recruiter.email.toLowerCase() },
            select: { id: true, role: true, supportRole: true },
          })
        : null;
      return {
        id: recruiter.id,
        name: recruiter.name,
        email: recruiter.email,
        role: recruiter.isVerified ? 'VERIFIED_RECRUITER' : 'RECRUITER',
        supportRole: getEffectiveSupportRole(companion),
        supportUserId: companion?.id ?? null,
        userType: 'RECRUITER',
        isActive: recruiter.isActive,
        orgId: null,
        createdAt: recruiter.createdAt,
        updatedAt: recruiter.updatedAt,
        organization: { id: '', name: 'Talent Scout Marketplace', industry: 'Staffing & Recruiting' },
        recentActivity: [],
      };
    }

    const candidate = await this.prisma.candidateProfile.findUnique({
      where: { id: userId },
    });
    if (candidate) {
      const companion = this.prisma.user?.findUnique
        ? await this.prisma.user.findUnique({
            where: { email: candidate.email.toLowerCase() },
            select: { id: true, role: true, supportRole: true },
          })
        : null;
      return {
        id: candidate.id,
        name: candidate.name,
        email: candidate.email,
        role: 'CANDIDATE',
        supportRole: getEffectiveSupportRole(companion),
        supportUserId: companion?.id ?? null,
        userType: 'CANDIDATE',
        isActive: candidate.isActive,
        orgId: null,
        createdAt: candidate.createdAt,
        updatedAt: candidate.updatedAt,
        organization: { id: '', name: 'Candidate Portal', industry: 'Job Seeker' },
        recentActivity: [],
      };
    }

    throw new NotFoundException(`User with ID ${userId} not found`);
  }

  private isProtectedRootOwner(user: {
    email?: string | null;
    auth0Sub?: string | null;
  }): boolean {
    const supportAdminEmails = (process.env.SUPPORT_ADMIN_EMAILS || '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    const supportAdminSubs = (process.env.SUPPORT_ADMIN_SUBS || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    return Boolean(
      (user.email && supportAdminEmails.includes(user.email.toLowerCase())) ||
        (user.auth0Sub && supportAdminSubs.includes(user.auth0Sub)),
    );
  }

  private async assertCanDemoteOrDeactivateUser(
    target: {
      id: string;
      email?: string | null;
      auth0Sub?: string | null;
      role?: Role | null;
      supportRole?: Role | null;
      isActive?: boolean;
    },
    actorId: string,
    operation: 'demote' | 'deactivate',
  ): Promise<void> {
    if (actorId && actorId === target.id) {
      throw new BadRequestException(
        operation === 'demote'
          ? 'You cannot remove your own admin access'
          : 'You cannot deactivate your own account',
      );
    }

    if (this.isProtectedRootOwner(target)) {
      throw new BadRequestException(
        operation === 'demote'
          ? 'Root platform owner cannot be demoted'
          : 'Root platform owner cannot be deactivated',
      );
    }

    if (getEffectiveSupportRole(target) === Role.SUPPORT_ADMIN && target.isActive !== false) {
      const activeSupportAdmins = await this.prisma.user.count({
        where: {
          isActive: true,
          OR: [{ role: Role.SUPPORT_ADMIN }, { supportRole: Role.SUPPORT_ADMIN }],
        },
      });
      if (activeSupportAdmins <= 1) {
        throw new BadRequestException(
          operation === 'demote'
            ? 'Cannot demote the last active SUPPORT_ADMIN'
            : 'Cannot deactivate the last active SUPPORT_ADMIN',
        );
      }
    }
  }

  private async syncCompanionShadowActivation(email: string, isActive: boolean) {
    if (!this.prisma.user?.findUnique) return;
    const shadow = await this.prisma.user.findUnique({
      where: { email: email.toLowerCase() },
      select: { id: true, auth0Sub: true, isPlatformOnly: true, isActive: true },
    });
    if (shadow && shadow.isPlatformOnly && shadow.isActive !== isActive) {
      await this.prisma.user.update({
        where: { id: shadow.id },
        data: { isActive },
      });
      Auth0JwtStrategy.invalidateCache(shadow.auth0Sub);
    }
  }

  private async setProfileActiveState(
    userId: string,
    actorId: string,
    isActive: boolean,
    reason: string,
  ) {
    const action = isActive ? 'ADMIN_USER_ACTIVATED' : 'ADMIN_USER_DEACTIVATED';
    const verb = isActive ? 'activated' : 'deactivated';
    const syncAction = isActive ? 'unblock' : 'block';
    const changes = {
      before: { isActive: !isActive },
      after: { isActive },
      reason,
    };

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        auth0Sub: true,
        email: true,
        name: true,
        isActive: true,
        orgId: true,
        role: true,
        supportRole: true,
      },
    });
    if (user) {
      if (!isActive) {
        await this.assertCanDemoteOrDeactivateUser(user, actorId, 'deactivate');
      }
      await this.prisma.user.update({
        where: { id: userId },
        data: { isActive },
      });
      Auth0JwtStrategy.invalidateCache(user.auth0Sub);
      await syncAuth0ActivationState(user.auth0Sub, syncAction, this.auth0Management);
      await this.auditService.log({
        orgId: user.orgId,
        userId: actorId,
        action,
        entityType: 'USER',
        entityId: userId,
        changes: { ...changes, targetEmail: user.email, targetName: user.name },
      });
      return { success: true, message: `User ${user.email} ${verb}` };
    }

    const recruiter = await this.prisma.recruiterProfile.findUnique({
      where: { id: userId },
    });
    if (recruiter) {
      await this.prisma.recruiterProfile.update({
        where: { id: userId },
        data: { isActive },
      });
      Auth0JwtStrategy.invalidateCache(recruiter.auth0Sub);
      await this.syncCompanionShadowActivation(recruiter.email, isActive);
      await syncAuth0ActivationState(recruiter.auth0Sub, syncAction, this.auth0Management);
      const orgId = await this.getValidOrgId(actorId);
      await this.auditService.log({
        orgId,
        userId: actorId,
        action,
        entityType: 'RECRUITER_PROFILE',
        entityId: userId,
        changes: { ...changes, targetEmail: recruiter.email, targetName: recruiter.name },
      });
      return { success: true, message: `Talent scout ${recruiter.email} ${verb}` };
    }

    const candidate = await this.prisma.candidateProfile.findUnique({
      where: { id: userId },
    });
    if (candidate) {
      await this.prisma.candidateProfile.update({
        where: { id: userId },
        data: { isActive },
      });
      if (candidate.auth0Sub) {
        Auth0JwtStrategy.invalidateCache(candidate.auth0Sub);
      }
      await this.syncCompanionShadowActivation(candidate.email, isActive);
      await syncAuth0ActivationState(candidate.auth0Sub, syncAction, this.auth0Management);
      const orgId = await this.getValidOrgId(actorId);
      await this.auditService.log({
        orgId,
        userId: actorId,
        action,
        entityType: 'CANDIDATE_PROFILE',
        entityId: userId,
        changes: { ...changes, targetEmail: candidate.email, targetName: candidate.name },
      });
      return { success: true, message: `Candidate ${candidate.email} ${verb}` };
    }

    throw new NotFoundException(`User with ID ${userId} not found`);
  }

  async deactivateUser(userId: string, actorId: string, reason: string) {
    return this.setProfileActiveState(userId, actorId, false, reason);
  }

  async activateUser(userId: string, actorId: string, reason: string) {
    return this.setProfileActiveState(userId, actorId, true, reason);
  }

  async bulkUpdateUsers(
    userIds: string[],
    action: 'activate' | 'deactivate',
    actorId: string,
    reason: string,
  ) {
    const uniqueIds = Array.from(new Set(userIds));
    const isActive = action === 'activate';
    const syncAction = isActive ? 'unblock' : 'block';
    const auditAction = isActive
      ? 'ADMIN_USER_BULK_ACTIVATED'
      : 'ADMIN_USER_BULK_DEACTIVATED';

    const users = await this.prisma.user.findMany({
      where: { id: { in: uniqueIds } },
      select: {
        id: true,
        auth0Sub: true,
        email: true,
        name: true,
        orgId: true,
        isActive: true,
        role: true,
        supportRole: true,
      },
    });
    const toUpdateUsers = users.filter((u) => u.isActive !== isActive);

    if (!isActive && toUpdateUsers.length > 0) {
      for (const user of toUpdateUsers) {
        if (actorId && actorId === user.id) {
          throw new BadRequestException('You cannot deactivate your own account');
        }
        if (this.isProtectedRootOwner(user)) {
          throw new BadRequestException('Root platform owner cannot be deactivated');
        }
      }
      const supportAdminsToDisable = toUpdateUsers.filter(
        (u) => getEffectiveSupportRole(u) === Role.SUPPORT_ADMIN && u.isActive !== false,
      ).length;
      if (supportAdminsToDisable > 0) {
        const activeSupportAdmins = await this.prisma.user.count({
          where: {
            isActive: true,
            OR: [{ role: Role.SUPPORT_ADMIN }, { supportRole: Role.SUPPORT_ADMIN }],
          },
        });
        if (activeSupportAdmins - supportAdminsToDisable <= 0) {
          throw new BadRequestException(
            'Cannot deactivate the last active SUPPORT_ADMIN',
          );
        }
      }
    }

    const matchedUserIds = new Set(users.map((u) => u.id));
    const remainingIds = uniqueIds.filter((id) => !matchedUserIds.has(id));

    const recruiters =
      remainingIds.length > 0 && this.prisma.recruiterProfile
        ? await this.prisma.recruiterProfile.findMany({
            where: { id: { in: remainingIds } },
            select: { id: true, auth0Sub: true, email: true, name: true, isActive: true },
          })
        : [];
    const matchedRecIds = new Set(recruiters.map((r) => r.id));
    const candidateIds = remainingIds.filter((id) => !matchedRecIds.has(id));

    const candidates =
      candidateIds.length > 0 && this.prisma.candidateProfile
        ? await this.prisma.candidateProfile.findMany({
            where: { id: { in: candidateIds } },
            select: { id: true, auth0Sub: true, email: true, name: true, isActive: true },
          })
        : [];

    const toUpdateRecruiters = recruiters.filter((r) => r.isActive !== isActive);
    const toUpdateCandidates = candidates.filter((c) => c.isActive !== isActive);

    const totalMatched = users.length + recruiters.length + candidates.length;
    const totalUpdated =
      toUpdateUsers.length + toUpdateRecruiters.length + toUpdateCandidates.length;

    if (totalUpdated === 0) {
      return { updated: 0, skipped: totalMatched };
    }

    if (toUpdateUsers.length > 0) {
      await this.prisma.user.updateMany({
        where: { id: { in: toUpdateUsers.map((u) => u.id) } },
        data: { isActive },
      });
    }
    if (toUpdateRecruiters.length > 0) {
      await this.prisma.recruiterProfile.updateMany({
        where: { id: { in: toUpdateRecruiters.map((r) => r.id) } },
        data: { isActive },
      });
    }
    if (toUpdateCandidates.length > 0) {
      await this.prisma.candidateProfile.updateMany({
        where: { id: { in: toUpdateCandidates.map((c) => c.id) } },
        data: { isActive },
      });
    }

    const authTargets = [
      ...toUpdateUsers,
      ...toUpdateRecruiters,
      ...toUpdateCandidates,
    ];
    await Promise.all(
      authTargets.map((target) =>
        syncAuth0ActivationState(target.auth0Sub, syncAction, this.auth0Management),
      ),
    );

    const auditFallbackOrgId =
      toUpdateRecruiters.length > 0 || toUpdateCandidates.length > 0
        ? await this.getValidOrgId(actorId)
        : undefined;

    await Promise.all([
      ...toUpdateUsers.map((user) =>
        this.auditService.log({
          orgId: user.orgId,
          userId: actorId,
          action: auditAction,
          entityType: 'USER',
          entityId: user.id,
          changes: {
            before: { isActive: !isActive },
            after: { isActive },
            reason,
            targetEmail: user.email,
            bulkOperation: true,
          },
        }),
      ),
      ...toUpdateRecruiters.map((recruiter) =>
        this.auditService.log({
          orgId: auditFallbackOrgId!,
          userId: actorId,
          action: auditAction,
          entityType: 'RECRUITER_PROFILE',
          entityId: recruiter.id,
          changes: {
            before: { isActive: !isActive },
            after: { isActive },
            reason,
            targetEmail: recruiter.email,
            bulkOperation: true,
          },
        }),
      ),
      ...toUpdateCandidates.map((candidate) =>
        this.auditService.log({
          orgId: auditFallbackOrgId!,
          userId: actorId,
          action: auditAction,
          entityType: 'CANDIDATE_PROFILE',
          entityId: candidate.id,
          changes: {
            before: { isActive: !isActive },
            after: { isActive },
            reason,
            targetEmail: candidate.email,
            bulkOperation: true,
          },
        }),
      ),
    ]);

    return {
      updated: totalUpdated,
      skipped: totalMatched - totalUpdated,
      message: `${totalUpdated} user(s) ${action}d successfully`,
    };
  }

  async exportUsers(query: ListUsersQuery) {
    const { search, role, userType, isActive, orgId } = query;

    if (userType === UserType.RECRUITER) {
      const recWhere: any = {};
      if (search) {
        recWhere.OR = [
          { name: { contains: search, mode: 'insensitive' } },
          { email: { contains: search, mode: 'insensitive' } },
        ];
      }
      if (isActive !== undefined) recWhere.isActive = isActive;
      const recruiters = await this.prisma.recruiterProfile.findMany({
        where: recWhere,
        take: 5000,
        orderBy: { createdAt: 'desc' },
      });
      return recruiters.map((r) => ({
        id: r.id,
        name: r.name,
        email: r.email,
        role: r.isVerified ? 'VERIFIED_RECRUITER' : 'RECRUITER',
        userType: 'RECRUITER',
        isActive: r.isActive,
        createdAt: r.createdAt,
        organization: { name: 'Talent Scout Marketplace' },
      }));
    }

    if (userType === UserType.CANDIDATE) {
      const candWhere: any = {};
      if (search) {
        candWhere.OR = [
          { name: { contains: search, mode: 'insensitive' } },
          { email: { contains: search, mode: 'insensitive' } },
        ];
      }
      if (isActive !== undefined) candWhere.isActive = isActive;
      const candidates = await this.prisma.candidateProfile.findMany({
        where: candWhere,
        take: 5000,
        orderBy: { createdAt: 'desc' },
      });
      return candidates.map((c) => ({
        id: c.id,
        name: c.name,
        email: c.email,
        role: 'CANDIDATE',
        userType: 'CANDIDATE',
        isActive: c.isActive,
        createdAt: c.createdAt,
        organization: { name: 'Candidate Portal' },
      }));
    }

    const where: any = {};
    const exportAnd: any[] = [];
    if (search) {
      exportAnd.push({
        OR: [
          { name: { contains: search, mode: 'insensitive' } },
          { email: { contains: search, mode: 'insensitive' } },
        ],
      });
    }
    if (role) {
      if (isPlatformSupportRole(role)) {
        exportAnd.push({ OR: [{ role }, { supportRole: role }] });
      } else {
        where.role = role;
      }
    }
    if (exportAnd.length > 0) where.AND = exportAnd;
    if (userType) where.userType = userType;
    if (isActive !== undefined) where.isActive = isActive;
    if (orgId) where.orgId = orgId;

    return this.prisma.user.findMany({
      where,
      take: 5000,
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        supportRole: true,
        userType: true,
        isActive: true,
        createdAt: true,
        organization: { select: { name: true } },
      },
    });
  }

  private async grantSupportAccessInternal(
    dto: { email: string; name?: string; role: Role; reason: string; actorId: string },
    existingUser?: any,
  ) {
    const normalizedEmail = dto.email.trim().toLowerCase();
    const platformOrg = await this.getOrCreatePlatformOrg();

    let user =
      existingUser ??
      (await this.prisma.user.findUnique({
        where: { email: normalizedEmail },
        include: { organization: { select: { id: true, name: true } } },
      }));

    const companion = await this.findCompanionPortalProfile(normalizedEmail);
    const previousRole = user?.role ?? null;
    const previousSupportRole = user ? getEffectiveSupportRole(user) : null;

    if (user) {
      if (user.isActive === false) {
        throw new BadRequestException(
          'Cannot grant admin access to a deactivated user. Reactivate the account first.',
        );
      }
      const isPlatformUser =
        Boolean(user.isPlatformOnly) ||
        user.organization?.name === 'QuestEdge Platform' ||
        isPlatformSupportRole(user.role);

      if (companion) {
        // Existing Recruiter or Candidate: keep shadow row platform-only and preserve their native portal
        const nextRole = isPlatformSupportRole(user.role) ? Role.VIEWER : user.role;
        user = await this.prisma.user.update({
          where: { id: user.id },
          data: {
            role: nextRole,
            supportRole: dto.role,
            isPlatformOnly: true,
            ...(dto.name ? { name: dto.name } : {}),
          },
        });
      } else if (!isPlatformUser) {
        // Tenant Company member (ADMIN, HR, HIRING_MANAGER, VIEWER, etc.): preserve tenant role
        user = await this.prisma.user.update({
          where: { id: user.id },
          data: {
            supportRole: dto.role,
            ...(dto.name ? { name: dto.name } : {}),
          },
        });
      } else {
        // Dedicated QuestEdge Platform staff member with no other portal
        user = await this.prisma.user.update({
          where: { id: user.id },
          data: {
            role: dto.role,
            supportRole: dto.role,
            isPlatformOnly: true,
            ...(dto.name ? { name: dto.name } : {}),
          },
        });
      }
    } else if (companion) {
      if (companion.profile.isActive === false) {
        throw new BadRequestException(
          'Cannot grant admin access to a deactivated account. Reactivate the account first.',
        );
      }
      const shadowSub =
        companion.profile.auth0Sub ||
        `${companion.kind.toLowerCase()}_support_${companion.profile.id}`;
      user = await this.prisma.user.create({
        data: {
          email: normalizedEmail,
          name: dto.name || companion.profile.name,
          auth0Sub: shadowSub,
          role: Role.VIEWER,
          supportRole: dto.role,
          isPlatformOnly: true,
          orgId: platformOrg.id,
          isActive: true,
        },
      });
    } else {
      const tempAuth0Sub = `pending_admin_${Date.now()}_${Math.random().toString(36).substring(7)}`;
      user = await this.prisma.user.create({
        data: {
          email: normalizedEmail,
          name: dto.name || normalizedEmail.split('@')[0],
          auth0Sub: tempAuth0Sub,
          role: dto.role,
          supportRole: dto.role,
          isPlatformOnly: true,
          orgId: platformOrg.id,
          isActive: true,
        },
      });
    }

    if (user?.auth0Sub) Auth0JwtStrategy.invalidateCache(user.auth0Sub);
    if (companion?.profile?.auth0Sub && companion.profile.auth0Sub !== user?.auth0Sub) {
      Auth0JwtStrategy.invalidateCache(companion.profile.auth0Sub);
    }

    return {
      user,
      companion,
      previousRole,
      previousSupportRole,
    };
  }

  async addSupportAdmin(
    dto: { email: string; name?: string; role: Role; reason: string },
    actorId: string,
  ) {
    const normalizedEmail = dto.email.trim().toLowerCase();
    if (!isPlatformSupportRole(dto.role)) {
      throw new BadRequestException('Role must be SUPPORT_ADMIN or SUPPORT_REP');
    }
    if (!dto.reason || dto.reason.trim().length < 5) {
      throw new BadRequestException('Reason must be at least 5 characters');
    }

    const { user, companion, previousRole, previousSupportRole } =
      await this.grantSupportAccessInternal({
        email: normalizedEmail,
        name: dto.name,
        role: dto.role,
        reason: dto.reason,
        actorId,
      });

    const orgId = await this.getValidOrgId(actorId);
    await this.auditService.log({
      orgId,
      userId: actorId,
      action: 'GRANT_SUPPORT_ROLE',
      entityType: 'USER',
      entityId: user.id,
      changes: {
        before: { role: previousRole, supportRole: previousSupportRole },
        after: { role: user.role, supportRole: dto.role },
        reason: dto.reason,
        targetEmail: user.email,
        targetName: user.name,
        preservedPortal: companion?.kind ?? (user.role !== dto.role ? 'COMPANY' : 'PLATFORM'),
      },
    });

    return {
      success: true,
      message: `Successfully granted ${dto.role} access to ${user.email}`,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        supportRole: user.supportRole ?? getEffectiveSupportRole(user),
      },
    };
  }

  async updateSupportRole(
    userId: string,
    supportRole: Role | null,
    actorId: string,
    reason: string,
  ) {
    if (!reason || reason.trim().length < 5) {
      throw new BadRequestException('Reason must be at least 5 characters');
    }
    if (supportRole !== null && !isPlatformSupportRole(supportRole)) {
      throw new BadRequestException('supportRole must be SUPPORT_ADMIN, SUPPORT_REP, or null');
    }

    let user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { organization: { select: { id: true, name: true } } },
    });
    let targetEmail = user?.email;
    let targetName = user?.name;

    if (!user) {
      const recruiter = this.prisma.recruiterProfile?.findUnique
        ? await this.prisma.recruiterProfile.findUnique({ where: { id: userId } })
        : null;
      const candidate = !recruiter && this.prisma.candidateProfile?.findUnique
        ? await this.prisma.candidateProfile.findUnique({ where: { id: userId } })
        : null;
      const companion = recruiter ?? candidate;
      if (!companion) {
        throw new NotFoundException(`User with ID ${userId} not found`);
      }
      targetEmail = companion.email;
      targetName = companion.name;
      user = await this.prisma.user.findUnique({
        where: { email: companion.email.toLowerCase() },
        include: { organization: { select: { id: true, name: true } } },
      });
      if (!user && supportRole === null) {
        return { success: true, message: `${companion.email} does not have platform support access` };
      }
    }

    if (supportRole !== null) {
      const { user: granted, previousRole, previousSupportRole } =
        await this.grantSupportAccessInternal(
          {
            email: (targetEmail || user!.email).toLowerCase(),
            name: targetName,
            role: supportRole,
            reason,
            actorId,
          },
          user,
        );
      const orgId = await this.getValidOrgId(actorId);
      await this.auditService.log({
        orgId,
        userId: actorId,
        action: 'GRANT_SUPPORT_ROLE',
        entityType: 'USER',
        entityId: granted.id,
        changes: {
          before: { role: previousRole, supportRole: previousSupportRole },
          after: { role: granted.role, supportRole },
          reason,
          targetEmail: granted.email,
          targetName: granted.name,
        },
      });
      return {
        success: true,
        message: `Granted ${supportRole} Admin Portal access to ${granted.email} while preserving their existing portal`,
        user: granted,
      };
    }

    // Revoking support access (supportRole === null)
    if (!user) {
      throw new NotFoundException(`User with ID ${userId} not found`);
    }
    const previousRole = user.role;
    const previousSupportRole = getEffectiveSupportRole(user);
    if (!previousSupportRole) {
      return { success: true, message: `User does not have support privileges`, user };
    }

    await this.assertCanDemoteOrDeactivateUser(user, actorId, 'demote');

    const nextRole = isPlatformSupportRole(user.role) ? Role.VIEWER : user.role;
    const updated = await this.prisma.user.update({
      where: { id: user.id },
      data: {
        supportRole: null,
        role: nextRole,
      },
    });
    Auth0JwtStrategy.invalidateCache(user.auth0Sub);

    const orgId = await this.getValidOrgId(actorId);
    await this.auditService.log({
      orgId,
      userId: actorId,
      action: 'REVOKE_SUPPORT_ROLE',
      entityType: 'USER',
      entityId: user.id,
      changes: {
        before: { role: previousRole, supportRole: previousSupportRole },
        after: { role: nextRole, supportRole: null },
        reason,
        targetEmail: user.email,
        targetName: user.name,
      },
    });

    return {
      success: true,
      message: `Removed Support Admin Portal access for ${user.email}`,
      user: updated,
    };
  }

  async updateUserRole(
    userId: string,
    role: Role,
    actorId: string,
    reason: string,
  ) {
    if (!reason || reason.trim().length < 5) {
      throw new BadRequestException('Reason must be at least 5 characters');
    }

    let user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { organization: { select: { id: true, name: true } } },
    });

    let targetEmail = user?.email;
    let targetName = user?.name;

    if (!user) {
      const recruiter = this.prisma.recruiterProfile?.findUnique
        ? await this.prisma.recruiterProfile.findUnique({ where: { id: userId } })
        : null;
      const candidate =
        !recruiter && this.prisma.candidateProfile?.findUnique
          ? await this.prisma.candidateProfile.findUnique({ where: { id: userId } })
          : null;
      const companion = recruiter ?? candidate;
      if (companion) {
        targetEmail = companion.email.toLowerCase();
        targetName = companion.name;
        user = await this.prisma.user.findUnique({
          where: { email: targetEmail },
          include: { organization: { select: { id: true, name: true } } },
        });
        if (!user && !isPlatformSupportRole(role)) {
          const platformOrg = await this.getOrCreatePlatformOrg();
          user = await this.prisma.user.create({
            data: {
              email: targetEmail,
              name: companion.name,
              auth0Sub: companion.auth0Sub || `promoted_${companion.id}`,
              role,
              supportRole: null,
              isPlatformOnly: false,
              orgId: platformOrg.id,
              isActive: companion.isActive,
            },
            include: { organization: { select: { id: true, name: true } } },
          });
        }
      }
    }

    if (!user && !targetEmail) {
      throw new NotFoundException(`User with ID ${userId} not found`);
    }

    // Assigning a platform support role decouples into supportRole so Recruiter/Candidate/Company access stays intact
    if (isPlatformSupportRole(role)) {
      const previousEffectiveSupport = user ? getEffectiveSupportRole(user) : null;
      if (
        previousEffectiveSupport === Role.SUPPORT_ADMIN &&
        role !== Role.SUPPORT_ADMIN &&
        user
      ) {
        await this.assertCanDemoteOrDeactivateUser(user, actorId, 'demote');
      }

      const previousRole = user?.role ?? null;
      const { user: granted } = await this.grantSupportAccessInternal(
        {
          email: (targetEmail || user!.email).toLowerCase(),
          name: targetName,
          role,
          reason,
          actorId,
        },
        user,
      );

      const orgId = await this.getValidOrgId(actorId);
      await this.auditService.log({
        orgId,
        userId: actorId,
        action: 'CHANGE_USER_ROLE',
        entityType: 'USER',
        entityId: granted.id,
        changes: {
          before: { role: previousRole, supportRole: previousEffectiveSupport },
          after: { role: granted.role, supportRole: role },
          reason,
          targetEmail: granted.email,
          targetName: granted.name,
        },
      });

      return {
        success: true,
        message: `Granted ${role} Admin Portal access to ${granted.email} while preserving workspace role`,
        user: granted,
      };
    }

    if (!user) {
      throw new NotFoundException(`User with ID ${userId} not found`);
    }

    // Assigning a standard workspace role revokes any prior platform support privilege cleanly
    await this.assertCanDemoteOrDeactivateUser(user, actorId, 'demote');

    const previousRole = user.role;
    const previousSupportRole = getEffectiveSupportRole(user);
    if (previousRole === role && !previousSupportRole) {
      return { success: true, message: `User already has role ${role}`, user };
    }

    const updated = await this.prisma.user.update({
      where: { id: user.id },
      data: { role, supportRole: null },
    });
    Auth0JwtStrategy.invalidateCache(user.auth0Sub);

    const orgId = await this.getValidOrgId(actorId);
    await this.auditService.log({
      orgId,
      userId: actorId,
      action: 'CHANGE_USER_ROLE',
      entityType: 'USER',
      entityId: user.id,
      changes: {
        before: { role: previousRole, supportRole: previousSupportRole },
        after: { role, supportRole: null },
        reason,
        targetEmail: user.email,
        targetName: user.name,
      },
    });

    return {
      success: true,
      message: `User role updated from ${previousRole} to ${role}`,
      user: updated,
    };
  }
}

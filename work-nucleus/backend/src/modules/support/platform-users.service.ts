import { Injectable, NotFoundException, BadRequestException, Optional } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { Role, UserType } from '@prisma/client';
import { Auth0JwtStrategy } from '../../auth/strategies/auth0-jwt.strategy';
import { Auth0ManagementService } from '../../auth/auth0-management.service';
import { syncAuth0ActivationState } from '../../auth/auth0-activation.util';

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
        ];
      }
      if (isActive !== undefined) recWhere.isActive = isActive;

      const [recruiters, total] = await this.prisma.$transaction([
        this.prisma.recruiterProfile.findMany({
          where: recWhere,
          skip,
          take: limit,
          orderBy: { createdAt: 'desc' },
        }),
        this.prisma.recruiterProfile.count({ where: recWhere }),
      ]);

      return {
        data: recruiters.map((r) => ({
          id: r.id,
          name: r.name,
          email: r.email,
          role: r.isVerified ? 'VERIFIED_RECRUITER' : 'RECRUITER',
          userType: 'RECRUITER',
          isActive: r.isActive,
          orgId: null,
          orgName: 'Marketplace Recruiter',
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
        ];
      }
      if (isActive !== undefined) candWhere.isActive = isActive;

      const [candidates, total] = await this.prisma.$transaction([
        this.prisma.candidateProfile.findMany({
          where: candWhere,
          skip,
          take: limit,
          orderBy: { createdAt: 'desc' },
        }),
        this.prisma.candidateProfile.count({ where: candWhere }),
      ]);

      return {
        data: candidates.map((c) => ({
          id: c.id,
          name: c.name,
          email: c.email,
          role: 'CANDIDATE',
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
    if (search) {
      userWhere.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
      ];
    }
    if (role) userWhere.role = role;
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
            role: true,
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
      ];
      candWhere.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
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
            role: true,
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
          orderBy: { createdAt: 'desc' },
          take: limit + skip,
        }),
        this.prisma.candidateProfile.findMany({
          where: candWhere,
          orderBy: { createdAt: 'desc' },
          take: limit + skip,
        }),
        this.prisma.user.count({ where: userWhere }),
        this.prisma.recruiterProfile.count({ where: recWhere }),
        this.prisma.candidateProfile.count({ where: candWhere }),
      ]);

    const combined = [
      ...users.map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        role: u.role,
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
        role: r.isVerified ? 'VERIFIED_RECRUITER' : 'RECRUITER',
        userType: 'RECRUITER',
        isActive: r.isActive,
        orgId: null,
        orgName: 'Recruiter Marketplace',
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
      })),
      ...candidates.map((c) => ({
        id: c.id,
        name: c.name,
        email: c.email,
        role: 'CANDIDATE',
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
      return { ...user, recentActivity };
    }

    const recruiter = await this.prisma.recruiterProfile.findUnique({
      where: { id: userId },
    });
    if (recruiter) {
      return {
        id: recruiter.id,
        name: recruiter.name,
        email: recruiter.email,
        role: recruiter.isVerified ? 'VERIFIED_RECRUITER' : 'RECRUITER',
        userType: 'RECRUITER',
        isActive: recruiter.isActive,
        orgId: null,
        createdAt: recruiter.createdAt,
        updatedAt: recruiter.updatedAt,
        organization: { id: '', name: 'Recruiter Marketplace', industry: 'Staffing & Recruiting' },
        recentActivity: [],
      };
    }

    const candidate = await this.prisma.candidateProfile.findUnique({
      where: { id: userId },
    });
    if (candidate) {
      return {
        id: candidate.id,
        name: candidate.name,
        email: candidate.email,
        role: 'CANDIDATE',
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

    if (target.role === Role.SUPPORT_ADMIN && target.isActive !== false) {
      const activeSupportAdmins = await this.prisma.user.count({
        where: { role: Role.SUPPORT_ADMIN, isActive: true },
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
      return { success: true, message: `Recruiter ${recruiter.email} ${verb}` };
    }

    const candidate = await this.prisma.candidateProfile.findUnique({
      where: { id: userId },
    });
    if (candidate) {
      await this.prisma.candidateProfile.update({
        where: { id: userId },
        data: { isActive },
      });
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
        (u) => u.role === Role.SUPPORT_ADMIN && u.isActive !== false,
      ).length;
      if (supportAdminsToDisable > 0) {
        const activeSupportAdmins = await this.prisma.user.count({
          where: { role: Role.SUPPORT_ADMIN, isActive: true },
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
        organization: { name: 'Recruiter Marketplace' },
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
    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
      ];
    }
    if (role) where.role = role;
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
        userType: true,
        isActive: true,
        createdAt: true,
        organization: { select: { name: true } },
      },
    });
  }

  async addSupportAdmin(
    dto: { email: string; name?: string; role: Role; reason: string },
    actorId: string,
  ) {
    const normalizedEmail = dto.email.trim().toLowerCase();
    if (!([Role.SUPPORT_ADMIN, Role.SUPPORT_REP] as Role[]).includes(dto.role)) {
      throw new BadRequestException('Role must be SUPPORT_ADMIN or SUPPORT_REP');
    }
    if (!dto.reason || dto.reason.trim().length < 5) {
      throw new BadRequestException('Reason must be at least 5 characters');
    }

    // Get or create QuestEdge Platform organization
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

    let user = await this.prisma.user.findUnique({
      where: { email: normalizedEmail },
    });

    const previousRole = user?.role ?? null;

    if (user) {
      if (user.isActive === false) {
        throw new BadRequestException('Cannot grant admin access to a deactivated user. Reactivate the account first.');
      }
      user = await this.prisma.user.update({
        where: { id: user.id },
        data: {
          role: dto.role,
          ...(dto.name ? { name: dto.name } : {}),
        },
      });
    } else {
      // Pre-provision user record so that when they sign in with verified Auth0 email, they auto-link
      const tempAuth0Sub = `pending_admin_${Date.now()}_${Math.random().toString(36).substring(7)}`;
      user = await this.prisma.user.create({
        data: {
          email: normalizedEmail,
          name: dto.name || normalizedEmail.split('@')[0],
          auth0Sub: tempAuth0Sub,
          role: dto.role,
          orgId: platformOrg.id,
          isActive: true,
        },
      });
    }

    const orgId = await this.getValidOrgId(actorId);
    await this.auditService.log({
      orgId,
      userId: actorId,
      action: 'GRANT_SUPPORT_ROLE',
      entityType: 'USER',
      entityId: user.id,
      changes: {
        before: { role: previousRole },
        after: { role: dto.role },
        reason: dto.reason,
        targetEmail: user.email,
        targetName: user.name,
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
      },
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
    });

    if (!user) {
      // Check if target is a candidate or recruiter being promoted to platform user / admin
      const candidate = await this.prisma.candidateProfile.findUnique({
        where: { id: userId },
      });
      if (candidate) {
        let platformOrg = await this.prisma.organization.findFirst({
          where: { name: 'QuestEdge Platform' },
        });
        if (!platformOrg) {
          platformOrg = await this.prisma.organization.create({
            data: { name: 'QuestEdge Platform', industry: 'Technology' },
          });
        }
        user = await this.prisma.user.upsert({
          where: { email: candidate.email.toLowerCase() },
          update: {
            role,
            isActive: candidate.isActive,
          },
          create: {
            email: candidate.email.toLowerCase(),
            name: candidate.name,
            auth0Sub: candidate.auth0Sub || `candidate_promoted_${candidate.id}`,
            role,
            orgId: platformOrg.id,
            isActive: candidate.isActive,
          },
        });
      } else {
        const recruiter = await this.prisma.recruiterProfile.findUnique({
          where: { id: userId },
        });
        if (recruiter) {
          let platformOrg = await this.prisma.organization.findFirst({
            where: { name: 'QuestEdge Platform' },
          });
          if (!platformOrg) {
            platformOrg = await this.prisma.organization.create({
              data: { name: 'QuestEdge Platform', industry: 'Technology' },
            });
          }
          user = await this.prisma.user.upsert({
            where: { email: recruiter.email.toLowerCase() },
            update: {
              role,
              isActive: recruiter.isActive,
            },
            create: {
              email: recruiter.email.toLowerCase(),
              name: recruiter.name,
              auth0Sub: recruiter.auth0Sub,
              role,
              orgId: platformOrg.id,
              isActive: recruiter.isActive,
            },
          });
        }
      }
    }

    if (!user) {
      throw new NotFoundException(`User with ID ${userId} not found`);
    }

    // Protect root owners, last active SUPPORT_ADMIN, and self-lockout on demotion
    if (role !== Role.SUPPORT_ADMIN) {
      await this.assertCanDemoteOrDeactivateUser(user, actorId, 'demote');
    }

    const previousRole = user.role;
    if (previousRole === role) {
      return { success: true, message: `User already has role ${role}`, user };
    }

    const updated = await this.prisma.user.update({
      where: { id: user.id },
      data: { role },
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
        before: { role: previousRole },
        after: { role },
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

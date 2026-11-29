import { Test, TestingModule } from '@nestjs/testing';
import { PlatformUsersService } from './platform-users.service';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Role } from '@prisma/client';

describe('PlatformUsersService - Admin Role Management', () => {
  let service: PlatformUsersService;
  let prismaMock: any;
  let auditMock: any;

  beforeEach(async () => {
    prismaMock = {
      user: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        count: jest.fn().mockResolvedValue(2),
      },
      organization: {
        findFirst: jest.fn(),
        create: jest.fn(),
      },
    };

    auditMock = {
      log: jest.fn().mockResolvedValue(true),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PlatformUsersService,
        { provide: PrismaService, useValue: prismaMock },
        { provide: AuditService, useValue: auditMock },
      ],
    }).compile();

    service = module.get<PlatformUsersService>(PlatformUsersService);
  });

  afterEach(() => {
    jest.clearAllMocks();
    delete process.env.SUPPORT_ADMIN_EMAILS;
    delete process.env.SUPPORT_ADMIN_SUBS;
  });

  describe('addSupportAdmin', () => {
    it('creates and pre-provisions a new support admin when user does not exist', async () => {
      prismaMock.organization.findFirst.mockResolvedValueOnce({
        id: 'platform-org-id',
        name: 'QuestEdge Platform',
      });
      prismaMock.user.findUnique
        .mockResolvedValueOnce(null) // target user does not exist
        .mockResolvedValueOnce({ orgId: 'actor-org-id' }); // getValidOrgId for actor

      prismaMock.user.create.mockResolvedValueOnce({
        id: 'new-user-id',
        email: 'ops@questedge.in',
        name: 'Ops Lead',
        role: Role.SUPPORT_ADMIN,
        orgId: 'platform-org-id',
        isActive: true,
      });

      const result = await service.addSupportAdmin(
        {
          email: 'ops@questedge.in',
          name: 'Ops Lead',
          role: Role.SUPPORT_ADMIN,
          reason: 'Onboarding platform lead',
        },
        'actor-admin-id',
      );

      expect(result.success).toBe(true);
      expect(result.user.role).toBe(Role.SUPPORT_ADMIN);
      expect(prismaMock.user.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            email: 'ops@questedge.in',
            role: Role.SUPPORT_ADMIN,
            orgId: 'platform-org-id',
            isActive: true,
          }),
        }),
      );
      expect(auditMock.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'GRANT_SUPPORT_ROLE',
          userId: 'actor-admin-id',
          changes: expect.objectContaining({
            after: { role: Role.SUPPORT_ADMIN },
            reason: 'Onboarding platform lead',
          }),
        }),
      );
    });

    it('rejects adding an invalid role', async () => {
      await expect(
        service.addSupportAdmin(
          {
            email: 'test@example.com',
            role: Role.VIEWER,
            reason: 'Test reason',
          },
          'actor-id',
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects granting admin access to a deactivated account', async () => {
      prismaMock.organization.findFirst.mockResolvedValueOnce({ id: 'org-id' });
      prismaMock.user.findUnique.mockResolvedValueOnce({
        id: 'deactivated-user-id',
        email: 'deactivated@example.com',
        isActive: false,
      });

      await expect(
        service.addSupportAdmin(
          {
            email: 'deactivated@example.com',
            role: Role.SUPPORT_ADMIN,
            reason: 'Promote deactivated user',
          },
          'actor-id',
        ),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('updateUserRole', () => {
    it('updates role and creates audit log', async () => {
      const existingUser = {
        id: 'target-user-id',
        email: 'sarah@example.com',
        name: 'Sarah',
        role: Role.HR,
      };

      prismaMock.user.findUnique
        .mockResolvedValueOnce(existingUser) // target user
        .mockResolvedValueOnce({ orgId: 'actor-org-id' }); // getValidOrgId

      prismaMock.user.update.mockResolvedValueOnce({
        ...existingUser,
        role: Role.SUPPORT_ADMIN,
      });

      const result = await service.updateUserRole(
        'target-user-id',
        Role.SUPPORT_ADMIN,
        'actor-admin-id',
        'Promoted to platform support lead',
      );

      expect(result.success).toBe(true);
      expect(prismaMock.user.update).toHaveBeenCalledWith({
        where: { id: 'target-user-id' },
        data: { role: Role.SUPPORT_ADMIN },
      });
      expect(auditMock.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'CHANGE_USER_ROLE',
          userId: 'actor-admin-id',
          changes: expect.objectContaining({
            before: { role: Role.HR },
            after: { role: Role.SUPPORT_ADMIN },
            reason: 'Promoted to platform support lead',
          }),
        }),
      );
    });

    it('protects root owner from being demoted', async () => {
      process.env.SUPPORT_ADMIN_EMAILS = 'root-owner@questedge.in';
      prismaMock.user.findUnique.mockResolvedValueOnce({
        id: 'root-owner-id',
        email: 'root-owner@questedge.in',
        role: Role.SUPPORT_ADMIN,
      });

      await expect(
        service.updateUserRole(
          'root-owner-id',
          Role.VIEWER,
          'other-admin-id',
          'Attempting demotion',
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('protects admin from removing their own admin access', async () => {
      prismaMock.user.findUnique.mockResolvedValueOnce({
        id: 'my-admin-id',
        email: 'admin@example.com',
        role: Role.SUPPORT_ADMIN,
      });

      await expect(
        service.updateUserRole(
          'my-admin-id',
          Role.VIEWER,
          'my-admin-id', // self
          'Demoting myself',
        ),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('deactivation & cache invalidation', () => {
    it('invalidates Auth0 JWT cache and blocks/unblocks user on deactivate/activate/bulkUpdate', async () => {
      const { Auth0JwtStrategy } = await import('../../auth/strategies/auth0-jwt.strategy');
      const invalidateSpy = jest.spyOn(Auth0JwtStrategy, 'invalidateCache');
      const auth0MgmtMock = {
        blockUser: jest.fn().mockResolvedValue(undefined),
        unblockUser: jest.fn().mockResolvedValue(undefined),
      };
      prismaMock.user.findMany = jest.fn().mockResolvedValue([
        {
          id: 'u-1',
          auth0Sub: 'auth0|u-1',
          email: 'u1@org.com',
          name: 'U1',
          orgId: 'org-1',
          isActive: true,
        },
        {
          id: 'u-2',
          auth0Sub: 'pending_123',
          email: 'u2@org.com',
          name: 'U2',
          orgId: 'org-1',
          isActive: true,
        },
      ]);
      prismaMock.user.updateMany = jest.fn().mockResolvedValue({ count: 2 });

      const svc = new PlatformUsersService(
        prismaMock,
        auditMock,
        auth0MgmtMock as any,
      );

      prismaMock.user.findUnique.mockResolvedValueOnce({
        id: 'u-1',
        auth0Sub: 'auth0|u-1',
        email: 'u1@org.com',
        name: 'U1',
        orgId: 'org-1',
        isActive: true,
        role: Role.HR,
      });
      await svc.deactivateUser('u-1', 'admin-1', 'Offboarding');
      expect(invalidateSpy).toHaveBeenCalledWith('auth0|u-1');
      expect(auth0MgmtMock.blockUser).toHaveBeenCalledWith('auth0|u-1');

      prismaMock.user.findUnique.mockResolvedValueOnce({
        id: 'u-1',
        auth0Sub: 'auth0|u-1',
        email: 'u1@org.com',
        name: 'U1',
        orgId: 'org-1',
        isActive: false,
      });
      await svc.activateUser('u-1', 'admin-1', 'Rehired');
      expect(invalidateSpy).toHaveBeenCalledWith('auth0|u-1');
      expect(auth0MgmtMock.unblockUser).toHaveBeenCalledWith('auth0|u-1');

      auth0MgmtMock.blockUser.mockClear();
      await svc.bulkUpdateUsers(['u-1', 'u-2'], 'deactivate', 'admin-1', 'Bulk disable');
      expect(auth0MgmtMock.blockUser).toHaveBeenCalledTimes(1);
      expect(auth0MgmtMock.blockUser).toHaveBeenCalledWith('auth0|u-1');
      invalidateSpy.mockRestore();
    });

    it('blocks self-deactivation, root-owner deactivation, and last active SUPPORT_ADMIN deactivation', async () => {
      prismaMock.user.findUnique.mockResolvedValueOnce({
        id: 'admin-self',
        auth0Sub: 'auth0|self',
        email: 'self@questedge.in',
        name: 'Self',
        orgId: 'org-1',
        isActive: true,
        role: Role.SUPPORT_ADMIN,
      });
      await expect(
        service.deactivateUser('admin-self', 'admin-self', 'Self disable test'),
      ).rejects.toThrow(BadRequestException);

      process.env.SUPPORT_ADMIN_EMAILS = 'root@questedge.in';
      prismaMock.user.findUnique.mockResolvedValueOnce({
        id: 'root-id',
        auth0Sub: 'auth0|root',
        email: 'root@questedge.in',
        name: 'Root',
        orgId: 'org-1',
        isActive: true,
        role: Role.SUPPORT_ADMIN,
      });
      await expect(
        service.deactivateUser('root-id', 'other-admin', 'Attempt root disable'),
      ).rejects.toThrow(BadRequestException);
      delete process.env.SUPPORT_ADMIN_EMAILS;

      prismaMock.user.findUnique.mockResolvedValueOnce({
        id: 'last-admin',
        auth0Sub: 'auth0|last',
        email: 'last@questedge.in',
        name: 'Last',
        orgId: 'org-1',
        isActive: true,
        role: Role.SUPPORT_ADMIN,
      });
      prismaMock.user.count.mockResolvedValueOnce(1);
      await expect(
        service.deactivateUser('last-admin', 'other-admin', 'Disable last admin'),
      ).rejects.toThrow(BadRequestException);
    });

    it('supports RecruiterProfile and CandidateProfile IDs in bulkUpdateUsers', async () => {
      prismaMock.user.findMany = jest.fn().mockResolvedValue([]);
      prismaMock.user.findUnique.mockResolvedValue({ orgId: 'platform-org' });
      prismaMock.recruiterProfile = {
        findMany: jest.fn().mockResolvedValue([
          { id: 'rec-1', auth0Sub: 'auth0|rec-1', email: 'rec@test.com', name: 'Rec', isActive: true },
        ]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      };
      prismaMock.candidateProfile = {
        findMany: jest.fn().mockResolvedValue([
          { id: 'cand-1', auth0Sub: 'auth0|cand-1', email: 'cand@test.com', name: 'Cand', isActive: true },
        ]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      };

      const res = await service.bulkUpdateUsers(
        ['rec-1', 'cand-1'],
        'deactivate',
        'admin-1',
        'Policy enforcement',
      );
      expect(res.updated).toBe(2);
      expect(prismaMock.recruiterProfile.updateMany).toHaveBeenCalledWith({
        where: { id: { in: ['rec-1'] } },
        data: { isActive: false },
      });
      expect(prismaMock.candidateProfile.updateMany).toHaveBeenCalledWith({
        where: { id: { in: ['cand-1'] } },
        data: { isActive: false },
      });
      expect(auditMock.log).toHaveBeenCalledTimes(2);
    });
  });
});

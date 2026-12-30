import { Test, TestingModule } from '@nestjs/testing';
import { AuthService } from './auth.service';
import { PrismaService } from '../prisma/prisma.service';
import { ConfigService } from '@nestjs/config';
import {
  ConflictException,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { Role } from '@prisma/client';

describe('AuthService - Admin Protection and Identity Verification', () => {
  let authService: AuthService;
  let prismaMock: any;

  beforeEach(async () => {
    prismaMock = {
      user: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        count: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
        create: jest.fn(),
      },
      organization: {
        findFirst: jest.fn(),
        delete: jest.fn(),
        create: jest.fn(),
      },
      mandate: { count: jest.fn() },
      hiringAssessment: { count: jest.fn() },
      offer: { count: jest.fn() },
      bgvProfile: { count: jest.fn() },
      rewardTracking: { count: jest.fn() },
      recruiterProfile: { findUnique: jest.fn() },
      candidateProfile: { findUnique: jest.fn() },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        {
          provide: PrismaService,
          useValue: prismaMock,
        },
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn((key: string, defaultVal?: string) => {
              if (key === 'AUTH0_SYNC_SECRET') return 'test-secret';
              return defaultVal;
            }),
          },
        },
      ],
    }).compile();

    authService = module.get<AuthService>(AuthService);
  });

  afterEach(() => {
    jest.clearAllMocks();
    delete process.env.SUPPORT_ADMIN_EMAILS;
    delete process.env.SUPPORT_ADMIN_SUBS;
  });

  it('rejects auto-linking designated admin if email is not verified', async () => {
    process.env.SUPPORT_ADMIN_EMAILS = 'admin@questedge.in';

    // No user currently mapped to caller sub
    prismaMock.user.findUnique.mockResolvedValueOnce(null);
    prismaMock.user.findFirst.mockResolvedValueOnce(null); // No unlinked placeholder

    const result = await authService.getMe(
      'auth0|unverified-attacker',
      'admin@questedge.in',
      false, // NOT verified!
    );

    // Must return null, NOT link the account or grant SUPPORT_ADMIN
    expect(result).toBeNull();
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it('allows auto-linking designated admin if email is verified', async () => {
    process.env.SUPPORT_ADMIN_EMAILS = 'admin@questedge.in';

    const existingAdminRecord = {
      id: 'admin-user-uuid',
      auth0Sub: 'auth0|old-sub',
      email: 'admin@questedge.in',
      name: 'Admin User',
      role: Role.ADMIN,
      isActive: true,
      orgId: 'org-uuid',
      organization: { id: 'org-uuid', name: 'QuestEdge Platform' },
    };

    // First lookup by sub returns null
    prismaMock.user.findUnique
      .mockResolvedValueOnce(null) // by sub
      .mockResolvedValueOnce(existingAdminRecord); // by email during step 4

    prismaMock.user.findFirst.mockResolvedValueOnce(null); // step 1 unlinked

    prismaMock.user.update.mockResolvedValueOnce({
      ...existingAdminRecord,
      auth0Sub: 'auth0|verified-admin',
      role: Role.SUPPORT_ADMIN,
    });

    const result = await authService.getMe(
      'auth0|verified-admin',
      'admin@questedge.in',
      true, // VERIFIED!
    );

    expect(result).toBeDefined();
    expect(result?.role).toBe(Role.SUPPORT_ADMIN);
    expect(prismaMock.user.update).toHaveBeenCalledWith({
      where: { id: 'admin-user-uuid' },
      data: {
        auth0Sub: 'auth0|verified-admin',
        role: Role.SUPPORT_ADMIN,
      },
      include: { organization: true },
    });
  });

  it('refuses to link or activate a deactivated admin account', async () => {
    process.env.SUPPORT_ADMIN_EMAILS = 'admin@questedge.in';

    const deactivatedAdmin = {
      id: 'admin-user-uuid',
      auth0Sub: 'auth0|old-sub',
      email: 'admin@questedge.in',
      name: 'Admin User',
      role: Role.SUPPORT_ADMIN,
      isActive: false, // DEACTIVATED
      orgId: 'org-uuid',
      organization: { id: 'org-uuid', name: 'QuestEdge Platform' },
    };

    prismaMock.user.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(deactivatedAdmin);

    prismaMock.user.findFirst.mockResolvedValueOnce(null);

    await expect(
      authService.getMe('auth0|new-sub', 'admin@questedge.in', true),
    ).rejects.toThrow(UnauthorizedException);

    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it('refuses access to an existing deactivated user found by sub', async () => {
    const deactivatedUser = {
      id: 'user-uuid',
      auth0Sub: 'auth0|deactivated-sub',
      email: 'user@example.com',
      role: Role.VIEWER,
      isActive: false,
      orgId: 'org-uuid',
      organization: { id: 'org-uuid', name: 'Some Org' },
    };

    prismaMock.user.findUnique.mockResolvedValueOnce(deactivatedUser);
    prismaMock.user.findFirst.mockResolvedValueOnce(null);

    await expect(
      authService.getMe('auth0|deactivated-sub', 'user@example.com', true),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('grants admin to subject in SUPPORT_ADMIN_SUBS even without email', async () => {
    process.env.SUPPORT_ADMIN_SUBS = 'auth0|trusted-root-admin';

    const existingUser = {
      id: 'root-admin-uuid',
      auth0Sub: 'auth0|trusted-root-admin',
      email: 'auth0|trusted-root-admin@placeholder.com',
      name: 'Root Admin',
      role: Role.ADMIN,
      isActive: true,
      orgId: 'org-uuid',
      organization: { id: 'org-uuid', name: 'Platform Org' },
    };

    prismaMock.user.findUnique.mockResolvedValueOnce(existingUser);
    prismaMock.user.findFirst.mockResolvedValueOnce(null);
    prismaMock.user.update.mockResolvedValueOnce({
      ...existingUser,
      role: Role.SUPPORT_ADMIN,
    });

    const result = await authService.getMe('auth0|trusted-root-admin');
    expect(result).toBeDefined();
    expect(result?.role).toBe(Role.SUPPORT_ADMIN);
    expect(prismaMock.user.update).toHaveBeenCalledWith({
      where: { id: 'root-admin-uuid' },
      data: { role: Role.SUPPORT_ADMIN },
      include: { organization: true },
    });
  });

  it('allows auto-linking a UI pre-provisioned support admin when email is verified', async () => {
    delete process.env.SUPPORT_ADMIN_EMAILS;

    const preProvisionedAdmin = {
      id: 'pre-admin-uuid',
      auth0Sub: 'pending_admin_123',
      email: 'newadmin@questedge.in',
      name: 'New Admin',
      role: Role.SUPPORT_ADMIN,
      isActive: true,
      orgId: 'org-uuid',
      organization: { id: 'org-uuid', name: 'QuestEdge Platform' },
    };

    prismaMock.user.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ role: Role.SUPPORT_ADMIN, isActive: true })
      .mockResolvedValueOnce(preProvisionedAdmin);

    prismaMock.user.findFirst.mockResolvedValueOnce(null);

    prismaMock.user.update.mockResolvedValueOnce({
      ...preProvisionedAdmin,
      auth0Sub: 'auth0|verified-new-admin',
      role: Role.SUPPORT_ADMIN,
    });

    const result = await authService.getMe(
      'auth0|verified-new-admin',
      'newadmin@questedge.in',
      true,
    );

    expect(result).toBeDefined();
    expect(result?.role).toBe(Role.SUPPORT_ADMIN);
    expect(prismaMock.user.update).toHaveBeenCalledWith({
      where: { id: 'pre-admin-uuid' },
      data: {
        auth0Sub: 'auth0|verified-new-admin',
        role: Role.SUPPORT_ADMIN,
      },
      include: { organization: true },
    });
  });

  it('blocks resetRole when caller is the sole active ADMIN of an org with live data', async () => {
    prismaMock.user.findUnique.mockResolvedValueOnce({
      id: 'sole-admin-1',
      auth0Sub: 'auth0|sole-admin',
      email: 'admin@acme.com',
      role: Role.ADMIN,
      isActive: true,
      orgId: 'org-acme',
      organization: { id: 'org-acme', name: 'Acme' },
    });
    prismaMock.user.count
      .mockResolvedValueOnce(0) // otherActiveAdmins
      .mockResolvedValueOnce(1); // otherUsers
    prismaMock.mandate.count.mockResolvedValueOnce(1);
    prismaMock.hiringAssessment.count.mockResolvedValueOnce(0);
    prismaMock.offer.count.mockResolvedValueOnce(1);
    prismaMock.bgvProfile.count.mockResolvedValueOnce(0);
    prismaMock.rewardTracking.count.mockResolvedValueOnce(0);

    await expect(authService.resetRole('auth0|sole-admin')).rejects.toThrow(
      ForbiddenException,
    );
    expect(prismaMock.user.delete).not.toHaveBeenCalled();
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it('blocks AuthService.provisionDemo in production unless ENABLE_DEMO_MODE=true', async () => {
    const prevEnv = process.env.NODE_ENV;
    const prevDemo = process.env.ENABLE_DEMO_MODE;
    process.env.NODE_ENV = 'production';
    delete process.env.ENABLE_DEMO_MODE;

    try {
      await expect(
        authService.provisionDemo('auth0|user-1', 'user@example.com', {
          orgName: 'Acme',
          name: 'User',
        } as any),
      ).rejects.toThrow(ForbiddenException);
    } finally {
      process.env.NODE_ENV = prevEnv;
      if (prevDemo === undefined) delete process.env.ENABLE_DEMO_MODE;
      else process.env.ENABLE_DEMO_MODE = prevDemo;
    }
  });

  it('sets userType=PLATFORM_ADMIN when Auth0JwtStrategy resolves a SUPPORT_ADMIN profile', async () => {
    process.env.SUPPORT_ADMIN_SUBS = 'auth0|platform-support-1';
    const { Auth0JwtStrategy } = await import('./strategies/auth0-jwt.strategy');
    const strategyPrisma: any = {
      organization: {
        findFirst: jest.fn().mockResolvedValue({ id: 'org-platform', name: 'QuestEdge Platform' }),
      },
      user: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'u-sup-1',
          auth0Sub: 'auth0|platform-support-1',
          email: 'support@questedge.in',
          name: 'Platform Support',
          role: Role.SUPPORT_ADMIN,
          isActive: true,
          isDemoAccount: false,
          orgId: 'org-platform',
          organization: { id: 'org-platform', name: 'QuestEdge Platform' },
        }),
        findFirst: jest.fn().mockResolvedValue(null),
      },
    };
    const strategy = new Auth0JwtStrategy(
      strategyPrisma,
      {
        get: jest.fn((key: string) => {
          if (key === 'AUTH0_DOMAIN') return 'auth.example.com';
          if (key === 'AUTH0_AUDIENCE') return 'https://api.example.com';
          return undefined;
        }),
      } as any,
    );

    const validated = await strategy.validate(
      { headers: {} },
      {
        sub: 'auth0|platform-support-1',
        email: 'support@questedge.in',
        email_verified: true,
      },
    );

    expect(validated.role).toBe(Role.SUPPORT_ADMIN);
    expect(validated.userType).toBe('PLATFORM_ADMIN');
  });

  it('keeps pre-provisioned SUPPORT_REP as COMPANY_USER without promoting to SUPPORT_ADMIN, and marks unprovisioned callers userType=undefined', async () => {
    const prevSubs = process.env.SUPPORT_ADMIN_SUBS;
    const prevEmails = process.env.SUPPORT_ADMIN_EMAILS;
    delete process.env.SUPPORT_ADMIN_SUBS;
    delete process.env.SUPPORT_ADMIN_EMAILS;
    try {
      const { Auth0JwtStrategy } = await import('./strategies/auth0-jwt.strategy');
      const strategyPrisma: any = {
        organization: { findFirst: jest.fn() },
        user: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'u-rep-1',
            auth0Sub: 'auth0|support-rep-1',
            email: 'rep@questedge.in',
            name: 'Support Rep',
            role: Role.SUPPORT_REP,
            isActive: true,
            isDemoAccount: false,
            orgId: 'org-platform',
            organization: { id: 'org-platform', name: 'QuestEdge Platform' },
          }),
          findFirst: jest.fn().mockResolvedValue(null),
        },
        recruiterProfile: { findUnique: jest.fn().mockResolvedValue(null) },
        candidateProfile: { findUnique: jest.fn().mockResolvedValue(null) },
      };
      const strategy = new Auth0JwtStrategy(
        strategyPrisma,
        {
          get: jest.fn((key: string) => {
            if (key === 'AUTH0_DOMAIN') return 'auth.example.com';
            if (key === 'AUTH0_AUDIENCE') return 'https://api.example.com';
            return undefined;
          }),
        } as any,
      );

      const repValidated = await strategy.validate(
        { headers: {} },
        {
          sub: 'auth0|support-rep-1',
          email: 'rep@questedge.in',
          email_verified: true,
        },
      );
      expect(repValidated.role).toBe(Role.SUPPORT_REP);
      expect(repValidated.userType).toBe('COMPANY_USER');
      expect(repValidated.isProvisioned).toBe(true);

      strategyPrisma.user.findUnique.mockResolvedValue(null);
      const unprovisioned = await strategy.validate(
        { headers: {} },
        {
          sub: 'auth0|brand-new',
          email: 'new@example.com',
          email_verified: true,
        },
      );
      expect(unprovisioned.isProvisioned).toBe(false);
      expect(unprovisioned.userType).toBeUndefined();
    } finally {
      if (prevSubs === undefined) delete process.env.SUPPORT_ADMIN_SUBS;
      else process.env.SUPPORT_ADMIN_SUBS = prevSubs;
      if (prevEmails === undefined) delete process.env.SUPPORT_ADMIN_EMAILS;
      else process.env.SUPPORT_ADMIN_EMAILS = prevEmails;
    }
  });

  it('AuthController.me maps SUPPORT_ADMIN, ADMIN, and SUPPORT_REP to distinct userTypes', async () => {
    const { AuthController } = await import('./auth.controller');
    const mockAuthService: any = {
      getMe: jest.fn(),
      getRecruiterMe: jest.fn().mockResolvedValue(null),
      getCandidateMe: jest.fn().mockResolvedValue(null),
    };
    const controller = new AuthController(mockAuthService);

    mockAuthService.getMe.mockResolvedValueOnce({
      id: 'u-admin',
      role: Role.SUPPORT_ADMIN,
    });
    const plat: any = await controller.me({
      auth0Sub: 'auth0|sup-admin',
      email: 'admin@questedge.in',
      emailVerified: true,
    });
    expect(plat.userType).toBe('PLATFORM_ADMIN');

    mockAuthService.getMe.mockResolvedValueOnce({
      id: 'u-org-admin',
      role: Role.ADMIN,
    });
    const compAdmin: any = await controller.me({
      auth0Sub: 'auth0|org-admin',
      email: 'ceo@acme.com',
      emailVerified: true,
    });
    expect(compAdmin.userType).toBe('COMPANY_ADMIN');

    mockAuthService.getMe.mockResolvedValueOnce({
      id: 'u-rep',
      role: Role.SUPPORT_REP,
    });
    const rep: any = await controller.me({
      auth0Sub: 'auth0|rep',
      email: 'rep@questedge.in',
      emailVerified: true,
    });
    expect(rep.userType).toBe('COMPANY_USER');
  });

  it('rejects deactivated recruiter and candidate profiles in getRecruiterMe/getCandidateMe', async () => {
    prismaMock.recruiterProfile = {
      findUnique: jest.fn().mockResolvedValue({
        id: 'rec-1',
        auth0Sub: 'auth0|rec-disabled',
        email: 'rec@example.com',
        isActive: false,
      }),
    };
    prismaMock.candidateProfile = {
      findUnique: jest.fn().mockResolvedValue({
        id: 'cand-1',
        auth0Sub: 'auth0|cand-disabled',
        email: 'cand@example.com',
        isActive: false,
      }),
    };

    await expect(
      authService.getRecruiterMe('auth0|rec-disabled', 'rec@example.com'),
    ).rejects.toThrow(/deactivated/i);
    await expect(
      authService.getCandidateMe('auth0|cand-disabled', 'cand@example.com'),
    ).rejects.toThrow(/deactivated/i);
  });

  it('links existing active company user by verified email in getMe without escalating role', async () => {
    const existingCompanyAdmin = {
      id: 'comp-user-1',
      auth0Sub: 'auth0|old-password-sub',
      email: 'founder@suntech.com',
      name: 'Ayush Prakash',
      role: Role.ADMIN,
      isActive: true,
      isDemoAccount: false,
      orgId: 'org-1',
      organization: { id: 'org-1', name: 'Sun Tech', industry: 'Software' },
    };

    prismaMock.user.findFirst.mockResolvedValueOnce(null);
    prismaMock.user.findUnique
      .mockResolvedValueOnce(null) // by new google sub
      .mockResolvedValueOnce({ role: Role.ADMIN, isActive: true }) // email role lookup
      .mockResolvedValueOnce(existingCompanyAdmin); // full user fetch by email

    prismaMock.user.update.mockResolvedValueOnce({
      ...existingCompanyAdmin,
      auth0Sub: 'google-oauth2|new-sub',
    });

    const result = await authService.getMe(
      'google-oauth2|new-sub',
      'founder@suntech.com',
      true,
    );

    expect(result).toBeDefined();
    expect(result?.role).toBe(Role.ADMIN);
    expect(prismaMock.user.update).toHaveBeenCalledWith({
      where: { id: 'comp-user-1' },
      data: { auth0Sub: 'google-oauth2|new-sub' },
      include: { organization: true },
    });
  });

  it('refuses to link a deactivated regular user by verified email in getMe', async () => {
    prismaMock.user.findFirst.mockResolvedValueOnce(null);
    prismaMock.user.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ role: Role.HR, isActive: false });

    await expect(
      authService.getMe('google-oauth2|new-sub', 'hr@suntech.com', true),
    ).rejects.toThrow(UnauthorizedException);
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it('does not link regular company user in getMe when email is unverified', async () => {
    prismaMock.user.findFirst.mockResolvedValueOnce(null);
    prismaMock.user.findUnique.mockResolvedValueOnce(null);

    const result = await authService.getMe(
      'auth0|unverified-new',
      'founder@suntech.com',
      false,
    );

    expect(result).toBeNull();
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it('returns clear conflict in provision when email exists under another login sub', async () => {
    prismaMock.user.findUnique
      .mockResolvedValueOnce(null) // by auth0Sub
      .mockResolvedValueOnce({
        id: 'existing-u1',
        auth0Sub: 'auth0|original-sub',
        email: 'founder@suntech.com',
        isActive: true,
      });

    await expect(
      authService.provision('google-oauth2|other-sub', 'founder@suntech.com', {
        orgName: 'Sun Tech',
        name: 'Founder',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('links existing active recruiter by verified email in getRecruiterMe', async () => {
    const existingRec = {
      id: 'rec-2',
      auth0Sub: 'auth0|old-rec',
      email: 'recruiter@suntech.com',
      name: 'Recruiter One',
      phone: null,
      headline: null,
      specializations: [],
      experienceYears: 4,
      linkedinUrl: null,
      isVerified: true,
      isActive: true,
      isDemoAccount: false,
    };
    prismaMock.candidateProfile = {
      findUnique: jest.fn().mockResolvedValue(null),
    };
    prismaMock.recruiterProfile = {
      findUnique: jest
        .fn()
        .mockResolvedValueOnce(null) // by sub
        .mockResolvedValueOnce(existingRec), // by email
      update: jest.fn().mockResolvedValueOnce({
        ...existingRec,
        auth0Sub: 'google-oauth2|rec-new',
      }),
    };

    const result = await authService.getRecruiterMe(
      'google-oauth2|rec-new',
      'recruiter@suntech.com',
      true,
    );

    expect(result?.id).toBe('rec-2');
    expect(prismaMock.recruiterProfile.update).toHaveBeenCalledWith({
      where: { id: 'rec-2' },
      data: { auth0Sub: 'google-oauth2|rec-new' },
    });
  });

  it('links existing active company user in Auth0JwtStrategy when verified email matches another sub', async () => {
    const { Auth0JwtStrategy } = await import('./strategies/auth0-jwt.strategy');
    const existingUser = {
      id: 'comp-user-2',
      auth0Sub: 'auth0|old-sub-2',
      email: 'ceo@suntech.com',
      name: 'CEO',
      role: Role.ADMIN,
      isActive: true,
      isDemoAccount: false,
      orgId: 'org-2',
      organization: { id: 'org-2', name: 'Sun Tech' },
    };
    const strategyPrisma: any = {
      user: {
        findUnique: jest
          .fn()
          .mockResolvedValueOnce({ role: Role.ADMIN, isActive: true }) // preProvisioned lookup
          .mockResolvedValueOnce(null) // by new sub
          .mockResolvedValueOnce(existingUser), // full user by email
        findFirst: jest.fn().mockResolvedValue(null),
        update: jest.fn().mockResolvedValue({
          ...existingUser,
          auth0Sub: 'google-oauth2|ceo-new',
        }),
      },
      recruiterProfile: { findUnique: jest.fn().mockResolvedValue(null) },
      candidateProfile: { findUnique: jest.fn().mockResolvedValue(null) },
    };

    const strategy = new Auth0JwtStrategy(
      strategyPrisma,
      {
        get: jest.fn((key: string) => {
          if (key === 'AUTH0_DOMAIN') return 'auth.example.com';
          if (key === 'AUTH0_AUDIENCE') return 'https://api.example.com';
          return undefined;
        }),
      } as any,
    );

    const validated = await strategy.validate(
      { headers: {} },
      {
        sub: 'google-oauth2|ceo-new',
        email: 'ceo@suntech.com',
        email_verified: true,
      },
    );

    expect(validated.isProvisioned).toBe(true);
    expect(validated.userType).toBe('COMPANY_ADMIN');
    expect(strategyPrisma.user.update).toHaveBeenCalledWith({
      where: { id: 'comp-user-2' },
      data: { auth0Sub: 'google-oauth2|ceo-new' },
      include: { organization: true },
    });
  });

  it('does not auto-resurrect an unlinked recruiter profile after role reset', async () => {
    prismaMock.candidateProfile = {
      findUnique: jest.fn().mockResolvedValue(null),
    };
    prismaMock.recruiterProfile = {
      findUnique: jest
        .fn()
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({
          id: 'rec-reset-1',
          auth0Sub: 'unlinked_1700000000_abc',
          email: 'switched@suntech.com',
          isActive: true,
        }),
      update: jest.fn(),
    };

    const result = await authService.getRecruiterMe(
      'auth0|new-login',
      'switched@suntech.com',
      true,
    );

    expect(result).toBeNull();
    expect(prismaMock.recruiterProfile.update).not.toHaveBeenCalled();
  });

  it('Auth0JwtStrategy preserves RECRUITER primary portal while attaching supportRole from platform-only shadow User', async () => {
    const { Auth0JwtStrategy } = await import('./strategies/auth0-jwt.strategy');
    const strategyPrisma: any = {
      organization: {
        findFirst: jest.fn().mockResolvedValue({ id: 'org-platform', name: 'QuestEdge Platform' }),
      },
      user: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'shadow-sup-1',
          auth0Sub: 'auth0|dual-rec-1',
          email: 'manager@recruiter.com',
          name: 'Manager Scout',
          role: Role.SUPPORT_ADMIN,
          supportRole: Role.SUPPORT_ADMIN,
          isPlatformOnly: true,
          isActive: true,
          isDemoAccount: false,
          orgId: 'org-platform',
          organization: { id: 'org-platform', name: 'QuestEdge Platform' },
        }),
        findFirst: jest.fn().mockResolvedValue(null),
      },
      recruiterProfile: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'rec-dual-1',
          auth0Sub: 'auth0|dual-rec-1',
          email: 'manager@recruiter.com',
          name: 'Manager Scout',
          isActive: true,
        }),
      },
      candidateProfile: {
        findUnique: jest.fn().mockResolvedValue(null),
      },
    };
    const strategy = new Auth0JwtStrategy(
      strategyPrisma,
      {
        get: jest.fn((key: string) => {
          if (key === 'AUTH0_DOMAIN') return 'auth.example.com';
          if (key === 'AUTH0_AUDIENCE') return 'https://api.example.com';
          return undefined;
        }),
      } as any,
    );

    const validated = await strategy.validate(
      { headers: {} },
      {
        sub: 'auth0|dual-rec-1',
        email: 'manager@recruiter.com',
        email_verified: true,
      },
    );

    expect(validated.id).toBe('rec-dual-1');
    expect(validated.userType).toBe('RECRUITER');
    expect(validated.isPlatformOnly).toBeUndefined();
    expect(validated.supportRole).toBe(Role.SUPPORT_ADMIN);
    expect(validated.supportUserId).toBe('shadow-sup-1');
    expect(validated.supportOrgId).toBe('org-platform');
  });

  it('Auth0JwtStrategy keeps Company ADMIN tenant role while attaching supportRole when granted support access', async () => {
    const { Auth0JwtStrategy } = await import('./strategies/auth0-jwt.strategy');
    const strategyPrisma: any = {
      organization: {
        findFirst: jest.fn().mockResolvedValue({ id: 'org-platform', name: 'QuestEdge Platform' }),
      },
      user: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'u-dual-comp-1',
          auth0Sub: 'auth0|dual-comp-1',
          email: 'cto@acme.com',
          name: 'Acme CTO',
          role: Role.ADMIN,
          supportRole: Role.SUPPORT_ADMIN,
          isPlatformOnly: false,
          isActive: true,
          isDemoAccount: false,
          orgId: 'org-acme',
          organization: { id: 'org-acme', name: 'Acme Corp' },
        }),
        findFirst: jest.fn().mockResolvedValue(null),
      },
    };
    const strategy = new Auth0JwtStrategy(
      strategyPrisma,
      {
        get: jest.fn((key: string) => {
          if (key === 'AUTH0_DOMAIN') return 'auth.example.com';
          if (key === 'AUTH0_AUDIENCE') return 'https://api.example.com';
          return undefined;
        }),
      } as any,
    );

    const validated = await strategy.validate(
      { headers: {} },
      {
        sub: 'auth0|dual-comp-1',
        email: 'cto@acme.com',
        email_verified: true,
      },
    );

    expect(validated.role).toBe(Role.ADMIN);
    expect(validated.userType).toBe('COMPANY_ADMIN');
    expect(validated.isPlatformOnly).toBe(false);
    expect(validated.supportRole).toBe(Role.SUPPORT_ADMIN);
    expect(validated.supportUserId).toBe('u-dual-comp-1');
    expect(validated.supportOrgId).toBe('org-acme');
  });

  it('AuthController.me keeps RECRUITER portal and returns supportRole metadata for shadow platform users', async () => {
    const { AuthController } = await import('./auth.controller');
    const mockAuthService: any = {
      getMe: jest.fn().mockResolvedValueOnce({
        id: 'shadow-sup-2',
        orgId: 'org-platform',
        role: Role.SUPPORT_ADMIN,
        supportRole: Role.SUPPORT_ADMIN,
        isPlatformOnly: true,
        isDemoAccount: false,
      }),
      getRecruiterMe: jest.fn().mockResolvedValueOnce({
        id: 'rec-dual-2',
        email: 'manager@recruiter.com',
        name: 'Manager Scout',
        isActive: true,
      }),
      getCandidateMe: jest.fn().mockResolvedValue(null),
    };
    const controller = new AuthController(mockAuthService);

    const result: any = await controller.me({
      auth0Sub: 'auth0|dual-rec-2',
      email: 'manager@recruiter.com',
      emailVerified: true,
    });

    expect(result.userType).toBe('RECRUITER');
    expect(result.id).toBe('rec-dual-2');
    expect(result.supportRole).toBe(Role.SUPPORT_ADMIN);
    expect(result.supportUserId).toBe('shadow-sup-2');
    expect(result.supportOrgId).toBe('org-platform');
    expect(result.isPlatformOnly).toBe(false);
  });

  it('saves an email from the Auth0 sync only when Auth0 says it is confirmed', async () => {
    prismaMock.$transaction = jest.fn(async (writes: any[]) => Promise.all(writes));
    for (const model of ['user', 'recruiterProfile', 'candidateProfile']) {
      prismaMock[model].updateMany = jest.fn().mockResolvedValue({ count: 1 });
    }
    const saved = () =>
      ['user', 'recruiterProfile', 'candidateProfile'].map(
        (model) => prismaMock[model].updateMany.mock.calls.at(-1)[0].data.email,
      );
    const sync = (extra: object) =>
      authService.syncFromAuth0({ auth0Sub: 'auth0|1', email: 'New@Example.com', name: 'Asha', ...extra } as any, 'test-secret');

    await sync({});
    expect(saved()).toEqual([undefined, undefined, undefined]);
    await sync({ emailVerified: false });
    expect(saved()).toEqual([undefined, undefined, undefined]);
    await sync({ emailVerified: true });
    expect(saved()).toEqual(['new@example.com', 'new@example.com', 'new@example.com']);
  });

  it('never replaces the email of a scout or candidate with an unconfirmed one', async () => {
    const account = { id: 'account-1', auth0Sub: 'auth0|1', email: 'own@example.com', isActive: true };
    for (const [model, load] of [
      ['candidateProfile', 'getCandidateMe'],
      ['recruiterProfile', 'getRecruiterMe'],
    ] as const) {
      prismaMock[model].findUnique.mockImplementation(async () => ({ ...account }));
      prismaMock[model].update = jest.fn().mockResolvedValue({});
      await (authService as any)[load]('auth0|1', 'victim@example.com', false);
      expect(prismaMock[model].update).not.toHaveBeenCalled();

      await (authService as any)[load]('auth0|1', 'new@example.com', true);
      expect(prismaMock[model].update.mock.calls[0][0].data.email).toBe('new@example.com');
    }
  });
});

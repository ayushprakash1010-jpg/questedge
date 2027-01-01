import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role, UserType } from '@prisma/client';
import { RolesGuard } from './roles.guard';

describe('RolesGuard', () => {
  let reflector: jest.Mocked<Reflector>;
  let guard: RolesGuard;

  const makeContext = (user: any): ExecutionContext =>
    ({
      getHandler: () => ({}),
      getClass: () => ({}),
      switchToHttp: () => ({
        getRequest: () => ({ user }),
      }),
    }) as unknown as ExecutionContext;

  beforeEach(() => {
    reflector = {
      getAllAndOverride: jest.fn(),
    } as unknown as jest.Mocked<Reflector>;
    guard = new RolesGuard(reflector);
  });

  it('denies demo account from company endpoints when persona is switched to RECRUITER', () => {
    reflector.getAllAndOverride
      .mockReturnValueOnce([Role.ADMIN])
      .mockReturnValueOnce([UserType.COMPANY_ADMIN, UserType.COMPANY_USER]);

    const allowed = guard.canActivate(
      makeContext({
        email: 'platform.owner@example.test',
        isDemoAccount: true,
        userType: UserType.RECRUITER,
      }),
    );

    expect(allowed).toBe(false);
  });

  it('denies VIEWER user when route requires ADMIN even for demo accounts', () => {
    reflector.getAllAndOverride
      .mockReturnValueOnce([Role.ADMIN])
      .mockReturnValueOnce([UserType.COMPANY_ADMIN, UserType.COMPANY_USER]);

    const allowed = guard.canActivate(
      makeContext({
        isDemoAccount: true,
        role: Role.VIEWER,
        userType: UserType.COMPANY_USER,
      }),
    );

    expect(allowed).toBe(false);
  });

  it('allows matching role and userType', () => {
    reflector.getAllAndOverride
      .mockReturnValueOnce([Role.ADMIN])
      .mockReturnValueOnce([UserType.COMPANY_ADMIN]);

    const allowed = guard.canActivate(
      makeContext({
        isDemoAccount: true,
        role: Role.ADMIN,
        userType: UserType.COMPANY_ADMIN,
      }),
    );

    expect(allowed).toBe(true);
  });

  it('denies unprovisioned caller when route requires roles or userTypes even with forged claims', () => {
    reflector.getAllAndOverride
      .mockReturnValueOnce([Role.ADMIN])
      .mockReturnValueOnce([UserType.COMPANY_ADMIN]);

    const allowed = guard.canActivate(
      makeContext({
        isProvisioned: false,
        role: Role.ADMIN,
        userType: UserType.COMPANY_ADMIN,
      }),
    );

    expect(allowed).toBe(false);
  });

  it('allows dual-role RECRUITER with supportRole SUPPORT_ADMIN on support-admin and PLATFORM_ADMIN routes', () => {
    reflector.getAllAndOverride
      .mockReturnValueOnce([Role.SUPPORT_ADMIN])
      .mockReturnValueOnce([UserType.PLATFORM_ADMIN]);

    const allowed = guard.canActivate(
      makeContext({
        isProvisioned: true,
        supportRole: Role.SUPPORT_ADMIN,
        userType: UserType.RECRUITER,
      }),
    );

    expect(allowed).toBe(true);
  });

  it('still denies dual-role RECRUITER with supportRole SUPPORT_ADMIN from company tenant ADMIN routes', () => {
    reflector.getAllAndOverride
      .mockReturnValueOnce([Role.ADMIN])
      .mockReturnValueOnce([UserType.COMPANY_ADMIN, UserType.COMPANY_USER]);

    const allowed = guard.canActivate(
      makeContext({
        isProvisioned: true,
        supportRole: Role.SUPPORT_ADMIN,
        userType: UserType.RECRUITER,
      }),
    );

    expect(allowed).toBe(false);
  });

  it('allows company VIEWER with supportRole SUPPORT_REP on support routes but denies PLATFORM_ADMIN routes', () => {
    reflector.getAllAndOverride
      .mockReturnValueOnce([Role.SUPPORT_REP, Role.SUPPORT_ADMIN])
      .mockReturnValueOnce(undefined);

    const staffAllowed = guard.canActivate(
      makeContext({
        isProvisioned: true,
        role: Role.VIEWER,
        supportRole: Role.SUPPORT_REP,
        userType: UserType.COMPANY_USER,
      }),
    );
    expect(staffAllowed).toBe(true);

    reflector.getAllAndOverride
      .mockReturnValueOnce([Role.SUPPORT_ADMIN])
      .mockReturnValueOnce([UserType.PLATFORM_ADMIN]);

    const adminAllowed = guard.canActivate(
      makeContext({
        isProvisioned: true,
        role: Role.VIEWER,
        supportRole: Role.SUPPORT_REP,
        userType: UserType.COMPANY_USER,
      }),
    );
    expect(adminAllowed).toBe(false);
  });
});

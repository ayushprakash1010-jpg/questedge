import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role, UserType } from '@prisma/client';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { SkillsController } from './skills.controller';

const guard = new RolesGuard(new Reflector());
const canCall = (
  handler: keyof SkillsController,
  user: Record<string, unknown>,
) =>
  guard.canActivate({
    getHandler: () => SkillsController.prototype[handler],
    getClass: () => SkillsController,
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as unknown as ExecutionContext);

const companyUser = (role: Role) => ({ role, userType: UserType.COMPANY_USER });
const supportAdmin = {
  role: Role.SUPPORT_ADMIN,
  userType: UserType.PLATFORM_ADMIN,
};

describe('SkillsController access', () => {
  it.each(['findAll', 'create', 'update', 'remove'] as const)(
    'lets only support admins call the global skill handler "%s"',
    (handler) => {
      expect(canCall(handler, supportAdmin)).toBe(true);
      for (const role of [Role.ADMIN, Role.HR, Role.HIRING_MANAGER]) {
        expect(canCall(handler, companyUser(role))).toBe(false);
      }
    },
  );

  it('keeps skill search and skill creation open to company users', () => {
    for (const role of [Role.ADMIN, Role.HR, Role.HIRING_MANAGER]) {
      expect(canCall('search', companyUser(role))).toBe(true);
      expect(canCall('findOrCreate', companyUser(role))).toBe(true);
    }
  });
});

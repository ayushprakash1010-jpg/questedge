import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role, UserType } from '@prisma/client';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { JobDashboardController } from './job-dashboard.controller';

describe('JobDashboardController access', () => {
  const canListQueues = (role: Role, userType: UserType) =>
    new RolesGuard(new Reflector()).canActivate({
      getHandler: () => JobDashboardController.prototype.listQueues,
      getClass: () => JobDashboardController,
      switchToHttp: () => ({ getRequest: () => ({ user: { role, userType } }) }),
    } as unknown as ExecutionContext);

  it('lets support admins inspect the queues', () => {
    expect(canListQueues(Role.SUPPORT_ADMIN, UserType.PLATFORM_ADMIN)).toBe(true);
  });

  it.each([Role.ADMIN, Role.HR, Role.VIEWER])(
    'turns away company role %s',
    (role) => {
      expect(canListQueues(role, UserType.COMPANY_ADMIN)).toBe(false);
    },
  );
});

import { Injectable, CanActivate, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role, UserType } from '@prisma/client';
import { ROLES_KEY } from '../decorators/roles.decorator';
import { USER_TYPES_KEY } from '../decorators/user-types.decorator';
import { getEffectiveSupportRole, isPlatformSupportRole } from '../support-role.util';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<Role[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    const requiredUserTypes = this.reflector.getAllAndOverride<UserType[]>(
      USER_TYPES_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!requiredRoles?.length && !requiredUserTypes?.length) {
      return true;
    }

    const req = context.switchToHttp().getRequest();
    const { user } = req;

    if (!user || user.isProvisioned === false) {
      return false;
    }

    const effectiveSupportRole = getEffectiveSupportRole(user);
    let hasRole = true;
    let hasUserType = true;

    if (requiredRoles?.length) {
      const roleMatches = user.role ? requiredRoles.includes(user.role) : false;
      const supportRoleMatches = Boolean(
        effectiveSupportRole &&
          isPlatformSupportRole(effectiveSupportRole) &&
          requiredRoles.includes(effectiveSupportRole),
      );
      hasRole = roleMatches || supportRoleMatches;
    }

    if (requiredUserTypes?.length) {
      const userTypeMatches = user.userType
        ? requiredUserTypes.includes(user.userType)
        : false;
      const platformTypeMatches = Boolean(
        effectiveSupportRole === Role.SUPPORT_ADMIN &&
          requiredUserTypes.includes(UserType.PLATFORM_ADMIN),
      );
      hasUserType = userTypeMatches || platformTypeMatches;
    }

    return hasRole && hasUserType;
  }
}

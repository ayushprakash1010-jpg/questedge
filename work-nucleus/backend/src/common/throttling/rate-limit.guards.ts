import { ExecutionContext, Injectable } from '@nestjs/common';
import { ThrottlerGuard, ThrottlerRequest } from '@nestjs/throttler';
import { IS_PUBLIC_KEY } from '../../auth/decorators/public.decorator';
import { visitorIp } from './visitor-ip';

/** One address can stand for an office or our own website, so it gets more room than one person. */
const SIGNED_IN_ROOM_PER_IP = 10;

const TOO_MANY_REQUESTS = 'Too many requests. Please wait a minute and try again.';

/**
 * Runs before sign-in and counts by address. On public routes this is the route's own limit. On the
 * others it only stops floods, because the guard below counts each person.
 */
@Injectable()
export class IpRateLimitGuard extends ThrottlerGuard {
  protected errorMessage = TOO_MANY_REQUESTS;

  protected async getTracker(req: Record<string, any>): Promise<string> {
    return super.getTracker({ ip: visitorIp(req) });
  }

  protected handleRequest(request: ThrottlerRequest): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      request.context.getHandler(),
      request.context.getClass(),
    ]);
    return super.handleRequest(
      isPublic ? request : { ...request, limit: request.limit * SIGNED_IN_ROOM_PER_IP },
    );
  }
}

/** Runs after sign-in and holds each person to the route's limit, wherever they connect from. */
@Injectable()
export class UserRateLimitGuard extends ThrottlerGuard {
  protected errorMessage = TOO_MANY_REQUESTS;

  protected async shouldSkip(context: ExecutionContext): Promise<boolean> {
    return !context.switchToHttp().getRequest().user?.auth0Sub;
  }

  protected async getTracker(req: Record<string, any>): Promise<string> {
    const { auth0Sub, isDemoAccount } = req.user;
    // Many visitors share the demo account
    return `user:${auth0Sub}${isDemoAccount ? `:${visitorIp(req)}` : ''}`;
  }
}

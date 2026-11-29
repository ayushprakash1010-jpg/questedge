import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { UserType } from '@prisma/client';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { UserTypes } from '../../auth/decorators/user-types.decorator';
import { PrismaService } from '../../prisma/prisma.service';
import { SubscribePushDto, UnsubscribePushDto } from './dto/push-subscription.dto';

@ApiTags('Push Notifications (v2)')
@ApiBearerAuth()
@Controller('api/v2/push')
// PushSubscription.userId FK references users.id (Company/Platform users only).
@UserTypes(
  UserType.COMPANY_ADMIN,
  UserType.COMPANY_USER,
  UserType.PLATFORM_ADMIN,
)
export class PushController {
  constructor(private readonly prisma: PrismaService) {}

  private requireProvisionedUserId(user: any): string {
    if (!user || user.isProvisioned === false || !user.id) {
      throw new UnauthorizedException(
        'Provisioned user account required for push subscriptions',
      );
    }
    return user.id;
  }

  private updateOwnedSubscription(endpoint: string, body: SubscribePushDto) {
    return this.prisma.pushSubscription.update({
      where: { endpoint },
      data: {
        p256dh: body.keys.p256dh,
        auth: body.keys.auth,
        userAgent: body.userAgent,
      },
    });
  }

  @Post('subscribe')
  @ApiOperation({
    summary: 'Register a web-push subscription for the current user',
  })
  async subscribe(@CurrentUser() user: any, @Body() body: SubscribePushDto) {
    const userId = this.requireProvisionedUserId(user);
    const existing = await this.prisma.pushSubscription.findUnique({
      where: { endpoint: body.endpoint },
      select: { userId: true },
    });

    if (existing) {
      if (existing.userId !== userId) {
        throw new ForbiddenException(
          'Push endpoint is already registered to another user',
        );
      }
      return this.updateOwnedSubscription(body.endpoint, body);
    }

    try {
      return await this.prisma.pushSubscription.create({
        data: {
          userId,
          endpoint: body.endpoint,
          p256dh: body.keys.p256dh,
          auth: body.keys.auth,
          userAgent: body.userAgent,
        },
      });
    } catch (err: any) {
      if (err?.code === 'P2002') {
        const raced = await this.prisma.pushSubscription.findUnique({
          where: { endpoint: body.endpoint },
          select: { userId: true },
        });
        if (raced && raced.userId !== userId) {
          throw new ForbiddenException(
            'Push endpoint is already registered to another user',
          );
        }
        return this.updateOwnedSubscription(body.endpoint, body);
      }
      throw err;
    }
  }

  @Delete('subscribe')
  @ApiOperation({ summary: 'Unsubscribe a push endpoint' })
  async unsubscribe(
    @CurrentUser() user: any,
    @Body() body: UnsubscribePushDto,
  ) {
    const userId = this.requireProvisionedUserId(user);
    await this.prisma.pushSubscription.deleteMany({
      where: { userId, endpoint: body.endpoint },
    });
    return { ok: true };
  }

  @Get('mine')
  @ApiOperation({ summary: 'List my push subscriptions' })
  mine(@CurrentUser() user: any) {
    const userId = this.requireProvisionedUserId(user);
    return this.prisma.pushSubscription.findMany({
      where: { userId },
      select: { id: true, endpoint: true, userAgent: true, createdAt: true },
    });
  }
}

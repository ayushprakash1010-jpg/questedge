import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  Logger,
  Patch,
  Post,
  Query,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Prisma, Role, UserType } from '@prisma/client';
import { Request } from 'express';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Public } from '../../auth/decorators/public.decorator';
import { Roles } from '../../auth/decorators/roles.decorator';
import { UserTypes } from '../../auth/decorators/user-types.decorator';
import { Msg91Client } from '../../integrations/msg91/msg91.client';
import { PrismaService } from '../../prisma/prisma.service';
import { CommsService } from './comms.service';
import { SetCommsPreferenceDto } from './dto/comms-preference.dto';

@ApiTags('Communications (v2)')
@ApiBearerAuth()
@Controller('api/v2/comms')
// UserNotificationPref.userId FK references users.id (Company/Platform users only).
@UserTypes(
  UserType.COMPANY_ADMIN,
  UserType.COMPANY_USER,
  UserType.PLATFORM_ADMIN,
)
export class CommsController {
  constructor(private readonly service: CommsService) {}

  private requireProvisionedUserId(user: any): string {
    if (!user || user.isProvisioned === false || !user.id) {
      throw new UnauthorizedException('Provisioned user account required');
    }
    return user.id;
  }

  private parseOptionalDate(value: string | undefined, field: string): Date | undefined {
    if (!value) return undefined;
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) {
      throw new BadRequestException(`Invalid ${field} date`);
    }
    return parsed;
  }

  @Get('preferences')
  @ApiOperation({ summary: "Get the current user's notification preferences" })
  myPrefs(@CurrentUser() user: any) {
    return this.service.listPrefs(this.requireProvisionedUserId(user));
  }

  @Patch('preferences')
  @ApiOperation({ summary: 'Set/clear preference for (eventType, channel)' })
  setPref(@CurrentUser() user: any, @Body() body: SetCommsPreferenceDto) {
    return this.service.setPref(
      this.requireProvisionedUserId(user),
      body.eventType,
      body.channel,
      body.enabled,
    );
  }

  @Get('cost-report')
  @ApiOperation({ summary: 'Notification cost by channel' })
  @Roles(Role.ADMIN, Role.HR)
  cost(
    @CurrentUser('orgId') orgId: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    if (!orgId) {
      throw new ForbiddenException('Organization scope required');
    }
    return this.service.costReport(orgId, {
      from: this.parseOptionalDate(from, 'from'),
      to: this.parseOptionalDate(to, 'to'),
    });
  }
}

@ApiTags('Webhooks (v2)')
@Public()
@Controller('api/v2/webhooks/msg91')
export class Msg91WebhookController {
  private readonly logger = new Logger(Msg91WebhookController.name);

  constructor(
    private readonly msg91: Msg91Client,
    private readonly prisma: PrismaService,
  ) {}

  @Post()
  @ApiOperation({ summary: 'MSG91 delivery-receipt webhook' })
  async receive(
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Req() req: Request,
    @Body() body: any,
  ) {
    const raw: Buffer =
      (req as any).rawBody ?? Buffer.from(JSON.stringify(body ?? {}), 'utf-8');
    if (!this.msg91.verifyWebhook(headers, raw)) {
      this.logger.warn('MSG91 webhook signature failed');
      throw new BadRequestException('Invalid signature');
    }
    const evt = this.msg91.parseDeliveryReceipt(body);
    if (!evt) return { ok: true, parsed: false };
    const log = await this.prisma.notificationLog.findFirst({
      where: { providerId: evt.providerId },
    });
    if (!log) return { ok: true, matched: false };
    await this.prisma.notificationLog.update({
      where: { id: log.id },
      data: {
        status: evt.status as Prisma.NotificationLogUpdateInput['status'],
        deliveredAt: evt.status === 'DELIVERED' ? new Date() : log.deliveredAt,
      },
    });
    return { ok: true, matched: true };
  }
}

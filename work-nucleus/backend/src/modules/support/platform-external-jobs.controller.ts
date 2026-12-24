import {
  Controller,
  Get,
  Post,
  Patch,
  Param,
  Query,
  Body,
  Req,
  ParseUUIDPipe,
  Logger,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { Roles } from '../../auth/decorators/roles.decorator';
import { getSupportActorId, getSupportActorOrgId } from '../../auth/support-role.util';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import {
  AggregationService,
  HIDDEN_BY_ADMIN,
  RETIRED_SOURCES,
} from '../external-jobs/services/aggregation.service';
import { ExternalJobsService } from '../external-jobs/external-jobs.service';
import {
  ToggleExternalJobDto,
  VerifyExternalUrlsDto,
} from './dto/support-operations.dto';

/** Reads a number from the address. Missing or invalid text gives the default. */
function readNumber(text: string | undefined, fallback: number, max: number): number {
  const value = parseInt(text || '', 10);
  return Number.isNaN(value) ? fallback : Math.min(Math.max(value, 1), max);
}

/** Boards whose last sync reported a problem. Boards that are no longer synced do not count. */
const BOARDS_WITH_ERRORS = {
  isActive: true,
  errorMessage: { not: null },
  sourceName: { notIn: RETIRED_SOURCES },
};

@ApiTags('Platform External Jobs (Support Admin)')
@ApiBearerAuth()
@Roles(Role.SUPPORT_REP, Role.SUPPORT_ADMIN)
@Controller('api/v1/support/external-jobs')
export class PlatformExternalJobsController {
  private readonly logger = new Logger(PlatformExternalJobsController.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly aggregation: AggregationService,
    private readonly externalJobsService: ExternalJobsService,
  ) {}

  @Get('stats')
  @ApiOperation({ summary: 'Get external jobs platform statistics' })
  async getStats() {
    const [
      total,
      active,
      inactive,
      sourcesBreakdown,
      boardErrorCount,
      boardsWithErrors,
    ] = await Promise.all([
      this.prisma.externalJob.count(),
      this.prisma.externalJob.count({ where: { isActive: true } }),
      this.prisma.externalJob.count({ where: { isActive: false } }),
      this.prisma.externalJob.groupBy({
        by: ['sourceName'],
        _count: { id: true },
      }),
      this.prisma.jobSourceConfig.count({ where: BOARDS_WITH_ERRORS }),
      this.prisma.jobSourceConfig.findMany({
        where: BOARDS_WITH_ERRORS,
        orderBy: [{ sourceName: 'asc' }, { companyName: 'asc' }],
        take: 100,
        select: {
          id: true,
          sourceName: true,
          companySlug: true,
          companyName: true,
          lastSyncAt: true,
          lastSyncCount: true,
          errorMessage: true,
        },
      }),
    ]);

    const circuitBreakers = this.aggregation.getCircuitBreakerStatus();
    const syncStatus = this.externalJobsService.getManualSyncStatus();

    return {
      total,
      active,
      inactive,
      sources: sourcesBreakdown.map((s) => ({
        sourceName: s.sourceName,
        count: s._count.id,
      })),
      circuitBreakers,
      syncStatus,
      boardErrors: { total: boardErrorCount, boards: boardsWithErrors },
    };
  }

  @Get()
  @ApiOperation({ summary: 'List external jobs with filters' })
  @ApiQuery({ name: 'page', required: false })
  @ApiQuery({ name: 'limit', required: false })
  @ApiQuery({ name: 'search', required: false })
  @ApiQuery({ name: 'sourceName', required: false })
  @ApiQuery({ name: 'isActive', required: false })
  async listJobs(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('sourceName') sourceName?: string,
    @Query('isActive') isActive?: string,
  ) {
    const pageNum = readNumber(page, 1, 10_000);
    const limitNum = readNumber(limit, 20, 100);
    const skip = (pageNum - 1) * limitNum;

    const where: any = {};
    if (search) {
      where.OR = [
        { title: { contains: search, mode: 'insensitive' } },
        { companyName: { contains: search, mode: 'insensitive' } },
      ];
    }
    if (sourceName) {
      where.sourceName = sourceName;
    }
    if (isActive !== undefined && isActive !== '') {
      where.isActive = isActive === 'true';
    }

    const [jobs, total] = await Promise.all([
      this.prisma.externalJob.findMany({
        where,
        skip,
        take: limitNum,
        orderBy: [{ postedAt: 'desc' }, { createdAt: 'desc' }],
        select: {
          id: true,
          title: true,
          companyName: true,
          companyLogoUrl: true,
          location: true,
          isRemote: true,
          workplaceType: true,
          sourceName: true,
          applyUrl: true,
          isActive: true,
          postedAt: true,
          lastVerifiedAt: true,
          lastSyncedAt: true,
        },
      }),
      this.prisma.externalJob.count({ where }),
    ]);

    return {
      data: jobs,
      meta: {
        total,
        page: pageNum,
        limit: limitNum,
        totalPages: Math.ceil(total / limitNum),
      },
    };
  }

  @Post('verify-urls')
  @Roles(Role.SUPPORT_ADMIN)
  @ApiOperation({ summary: 'Run on-demand URL health verification & deactivation' })
  async verifyUrls(@Body() body: VerifyExternalUrlsDto, @Req() req?: any) {
    const batchSize = body?.batchSize;
    const count = batchSize && batchSize > 0 ? Math.min(batchSize, 100) : 30;
    const startTime = Date.now();
    const result = await this.aggregation.verifyJobUrls(count);
    const durationMs = Date.now() - startTime;

    const actorId = getSupportActorId(req?.user);
    if (actorId) {
      let orgId = getSupportActorOrgId(req?.user);
      if (!orgId) {
        const platformOrg = await this.prisma.organization.findFirst({ select: { id: true } });
        orgId = platformOrg?.id;
      }
      if (orgId) {
        await this.audit
          .log({
            orgId,
            userId: actorId,
            action: 'EXTERNAL_JOBS_VERIFY_URLS',
            entityType: 'EXTERNAL_JOB',
            entityId: 'batch',
            changes: { batchSize: count, ...result, durationMs },
          })
          .catch((err) => this.logger.warn(`Failed to write verify-urls audit log: ${err?.message}`));
      }
    }

    return {
      ...result,
      durationMs,
      timestamp: new Date().toISOString(),
    };
  }

  @Post('sync')
  @Roles(Role.SUPPORT_ADMIN)
  @ApiOperation({ summary: 'Trigger market sync across all job sources' })
  async triggerSync(@Req() req?: any) {
    const result = await this.externalJobsService.triggerManualSync();

    const actorId = getSupportActorId(req?.user);
    if (actorId) {
      let orgId = getSupportActorOrgId(req?.user);
      if (!orgId) {
        const platformOrg = await this.prisma.organization.findFirst({ select: { id: true } });
        orgId = platformOrg?.id;
      }
      if (orgId) {
        await this.audit
          .log({
            orgId,
            userId: actorId,
            action: 'EXTERNAL_JOBS_MANUAL_SYNC',
            entityType: 'EXTERNAL_JOB',
            entityId: 'sync',
            changes: { result },
          })
          .catch((err) => this.logger.warn(`Failed to write manual-sync audit log: ${err?.message}`));
      }
    }

    return result;
  }

  @Get('sync-status')
  @ApiOperation({ summary: 'Get current status of market sync' })
  async getSyncStatus() {
    return this.externalJobsService.getManualSyncStatus();
  }

  @Patch(':id/toggle')
  @Roles(Role.SUPPORT_ADMIN)
  @ApiOperation({ summary: 'Toggle active status of an external job' })
  async toggleActive(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ToggleExternalJobDto,
    @Req() req: any,
  ) {
    const reason = body?.reason;
    const job = await this.prisma.externalJob.findUniqueOrThrow({
      where: { id },
    });

    const newStatus = !job.isActive;
    const updated = await this.prisma.externalJob.update({
      where: { id },
      data: {
        isActive: newStatus,
        // Without this mark the next sync would switch the job on again.
        applyType: newStatus ? 'redirect' : HIDDEN_BY_ADMIN,
        lastVerifiedAt: new Date(),
      },
    });

    const actorId = getSupportActorId(req?.user);
    const actor = actorId
      ? await this.prisma.user.findUnique({
          where: { id: actorId },
          select: { orgId: true },
        })
      : null;
    let orgId = actor?.orgId || getSupportActorOrgId(req?.user);
    if (!orgId) {
      const fallbackOrg = await this.prisma.organization.findFirst({
        select: { id: true },
      });
      orgId = fallbackOrg?.id;
    }

    if (orgId && actorId) {
      await this.audit.log({
        orgId,
        userId: actorId,
        action: newStatus ? 'EXTERNAL_JOB_ACTIVATED' : 'EXTERNAL_JOB_DEACTIVATED',
        entityType: 'EXTERNAL_JOB',
        entityId: id,
        changes: {
          before: { isActive: job.isActive },
          after: { isActive: newStatus },
          title: job.title,
          companyName: job.companyName,
          reason: reason || 'Manual toggle from Support Admin',
        },
      });
    }

    return { success: true, job: updated };
  }
}

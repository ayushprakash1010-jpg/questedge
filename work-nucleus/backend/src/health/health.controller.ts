import { Controller, Get, Query, Res, HttpStatus } from '@nestjs/common';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import type { Response } from 'express';
import { Public } from '../auth/decorators/public.decorator';
import { PrismaService } from '../prisma/prisma.service';

/** A database that doesn't answer in this time counts as down, so the check itself can't hang. */
const DB_CHECK_TIMEOUT_MS = 3_000;

@ApiTags('Health')
@Controller('api/v1/health')
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  private getStorageStatus(): string {
    const hasS3Config = Boolean(
      (process.env.S3_BUCKET || process.env.AWS_BUCKET_NAME) &&
      (process.env.S3_ACCESS_KEY ||
       process.env.S3_ACCESS_KEY_ID ||
       process.env.AWS_ACCESS_KEY_ID ||
       process.env.AWS_REGION ||
       process.env.S3_ENDPOINT),
    );
    return hasS3Config ? 'configured' : 'not_configured';
  }

  private async isDatabaseUp(): Promise<boolean> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(false), DB_CHECK_TIMEOUT_MS);
    });
    try {
      return await Promise.race([
        this.prisma.$queryRaw`SELECT 1`.then(
          () => true,
          () => false,
        ),
        timeout,
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  private async runHealthPayload(
    includeDb: boolean,
    res?: Response,
  ) {
    let dbStatus = 'skipped';
    if (includeDb) {
      dbStatus = (await this.isDatabaseUp()) ? 'ok' : 'down';
    }

    const overall = dbStatus === 'down' ? 'degraded' : 'ok';

    if (dbStatus === 'down' && res) {
      res.status(HttpStatus.SERVICE_UNAVAILABLE);
    }

    return {
      status: overall,
      db: dbStatus,
      redis: 'in-memory',
      storage: this.getStorageStatus(),
      timestamp: new Date().toISOString(),
      service: 'questedge-backend',
    };
  }

  @Get()
  @Public()
  @ApiOperation({ summary: 'Lightweight health check (pass ?db=true to probe DB)' })
  async check(
    @Query('db') db?: string,
    @Res({ passthrough: true }) res?: Response,
  ) {
    return this.runHealthPayload(db === 'true', res);
  }

  @Get('live')
  @Public()
  @ApiOperation({ summary: 'Process liveness check without database query' })
  async live() {
    return this.runHealthPayload(false);
  }

  @Get('ready')
  @Public()
  @ApiOperation({ summary: 'Readiness check including database connectivity' })
  async ready(@Res({ passthrough: true }) res?: Response) {
    return this.runHealthPayload(true, res);
  }
}

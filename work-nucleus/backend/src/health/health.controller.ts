import { Controller, Get, Query, Res, HttpStatus } from '@nestjs/common';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import type { Response } from 'express';
import { Public } from '../auth/decorators/public.decorator';
import { PrismaService } from '../prisma/prisma.service';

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

  private async runHealthPayload(
    includeDb: boolean,
    res?: Response,
  ) {
    let dbStatus = 'skipped';
    if (includeDb) {
      dbStatus = 'ok';
      try {
        await this.prisma.$queryRaw`SELECT 1`;
      } catch {
        dbStatus = 'down';
      }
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

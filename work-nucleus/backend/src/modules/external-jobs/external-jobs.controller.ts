import {
  Controller,
  Get,
  Post,
  Patch,
  Param,
  Query,
  ParseUUIDPipe,
  BadRequestException,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ExternalJobsService } from './external-jobs.service';
import { SearchExternalJobsDto } from './dto/search-external-jobs.dto';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { UserTypes } from '../../auth/decorators/user-types.decorator';

/** Reads a number from the address. Missing or invalid text gives the default. */
function readNumber(text: string | undefined, fallback: number, max: number): number {
  const value = parseInt(text || '', 10);
  return Number.isNaN(value) ? fallback : Math.min(Math.max(value, 1), max);
}

const MAX_PAGE = 10_000;
const MAX_PAGE_SIZE = 50;

@Controller('api/v1/external-jobs')
export class ExternalJobsController {
  constructor(private readonly service: ExternalJobsService) {}

  private async getCandidateId(user: any): Promise<string | null> {
    if (!user) return null;
    if (this.service.resolveCandidateId) {
      return this.service.resolveCandidateId(user);
    }
    return user.candidateProfileId || null;
  }

  @Get()
  @UserTypes('CANDIDATE', 'RECRUITER')
  async searchJobs(
    @Query() dto: SearchExternalJobsDto,
    @CurrentUser() user: any,
  ) {
    const candidateId = await this.getCandidateId(user);
    return this.service.searchJobs(dto, candidateId || undefined);
  }

  @Get('recommended')
  @UserTypes('CANDIDATE', 'RECRUITER')
  async getRecommended(@CurrentUser() user: any) {
    const candidateId = await this.getCandidateId(user);
    if (!candidateId) {
      return { jobs: [], message: 'Complete your profile to get recommendations' };
    }
    const jobs = await this.service.getRecommendedJobs(candidateId);
    return { jobs };
  }

  @Get('saved')
  @UserTypes('CANDIDATE', 'RECRUITER')
  async getSavedJobs(
    @CurrentUser() user: any,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    const candidateId = await this.getCandidateId(user);
    if (!candidateId) {
      return {
        savedJobs: [],
        pagination: { page: 1, limit: 20, total: 0, totalPages: 1 },
      };
    }
    return this.service.getSavedJobs(
      candidateId,
      readNumber(page, 1, MAX_PAGE),
      readNumber(limit, 20, MAX_PAGE_SIZE),
    );
  }

  @Get('history')
  @UserTypes('CANDIDATE', 'RECRUITER')
  async getClickHistory(
    @CurrentUser() user: any,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    const candidateId = await this.getCandidateId(user);
    if (!candidateId) {
      return {
        history: [],
        pagination: { page: 1, limit: 20, total: 0, totalPages: 1 },
      };
    }
    return this.service.getClickHistory(
      candidateId,
      readNumber(page, 1, MAX_PAGE),
      readNumber(limit, 20, MAX_PAGE_SIZE),
    );
  }

  @Get('stats')
  @UserTypes('PLATFORM_ADMIN')
  async getStats() {
    return this.service.getStats();
  }

  @Post('sync')
  @UserTypes('PLATFORM_ADMIN')
  async triggerSync() {
    return this.service.triggerManualSync();
  }

  @Get('sync/status')
  @UserTypes('CANDIDATE', 'RECRUITER', 'PLATFORM_ADMIN')
  getSyncStatus() {
    return this.service.getManualSyncStatus();
  }

  @Get(':id')
  @UserTypes('CANDIDATE', 'RECRUITER')
  async getJobById(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: any,
  ) {
    const candidateId = await this.getCandidateId(user);
    return this.service.getJobById(id, candidateId || undefined);
  }

  @Post(':id/save')
  @UserTypes('CANDIDATE', 'RECRUITER')
  async toggleSave(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: any,
  ) {
    const candidateId = await this.getCandidateId(user);
    if (!candidateId) {
      throw new BadRequestException(
        'Complete your resume profile under Profile to save external jobs.',
      );
    }
    return this.service.toggleSave(candidateId, id);
  }

  @Post(':id/click')
  @UserTypes('CANDIDATE', 'RECRUITER')
  async recordClick(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: any,
  ) {
    const candidateId = await this.getCandidateId(user);
    if (!candidateId) {
      // Recruiter browsing external jobs without a CandidateProfile can still apply externally
      // without tracking clicks under another candidate's profile.
      const job = await this.service.getJobById(id);
      return { applyUrl: job.applyUrl };
    }
    return this.service.recordClick(candidateId, id);
  }

  @Patch(':id/applied')
  @UserTypes('CANDIDATE', 'RECRUITER')
  async reportApplied(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: any,
  ) {
    const candidateId = await this.getCandidateId(user);
    if (!candidateId) {
      throw new BadRequestException(
        'Complete your resume profile under Profile to track external applications.',
      );
    }
    return this.service.reportApplied(candidateId, id);
  }

  // Every report opens the employer's page from our server.
  @Post(':id/report-inactive')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @UserTypes('CANDIDATE', 'RECRUITER')
  async reportInactive(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: any,
  ) {
    const candidateId = await this.getCandidateId(user);
    return this.service.reportInactive(id, candidateId || undefined);
  }
}

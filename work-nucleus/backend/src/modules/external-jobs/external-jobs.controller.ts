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
import { ExternalJobsService } from './external-jobs.service';
import { SearchExternalJobsDto } from './dto/search-external-jobs.dto';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { UserTypes } from '../../auth/decorators/user-types.decorator';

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
      page ? parseInt(page, 10) : 1,
      limit ? parseInt(limit, 10) : 20,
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
      page ? parseInt(page, 10) : 1,
      limit ? parseInt(limit, 10) : 20,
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

  @Post(':id/report-inactive')
  @UserTypes('CANDIDATE', 'RECRUITER')
  async reportInactive(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: any,
  ) {
    const candidateId = await this.getCandidateId(user);
    return this.service.reportInactive(id, candidateId || undefined);
  }
}

import {
  Controller,
  Get,
  Post,
  Patch,
  Body,
  Param,
  ParseUUIDPipe,
  UseGuards,
  HttpCode,
  HttpStatus,
  Query,
  UseInterceptors,
  UploadedFile,
  BadRequestException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
  ApiParam,
  ApiConsumes,
} from '@nestjs/swagger';
import { RecruiterService } from './recruiter.service';
import {
  AnalyzeRecruiterResumeDto,
  CreateRecruiterProfileDto,
  UpdateRecruiterProfileDto,
} from './dto/recruiter-profile.dto';
import {
  CreateVerificationRequestDto,
  ReviewVerificationDto,
} from './dto/verification-request.dto';
import { isPlaceholderEmail } from '../../common/account-email';
import { readNumber, readOffset } from '../../common/read-number.util';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { UserTypes } from '../../auth/decorators/user-types.decorator';
import { Roles } from '../../auth/decorators/roles.decorator';
import { UserType, Role } from '@prisma/client';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';

@ApiTags('Recruiter')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('api/v1/recruiter')
export class RecruiterController {
  constructor(private readonly recruiterService: RecruiterService) {}

  @Post('profile')
  @ApiOperation({
    summary: 'Recruiter: Create profile (called after first Auth0 login)',
  })
  @ApiResponse({ status: 201, description: 'Profile created' })
  @ApiResponse({ status: 409, description: 'Profile already exists' })
  async createProfile(
    @CurrentUser() user: any,
    @Body() dto: CreateRecruiterProfileDto,
  ) {
    const hasTokenEmail = Boolean(
      user.email && !isPlaceholderEmail(user.email),
    );
    const allowClientFallback = process.env.NODE_ENV !== 'production';
    const emailToUse = hasTokenEmail
      ? user.email
      : allowClientFallback
        ? dto.fallbackEmail || dto.email || user.email
        : user.email;
    const isEmailVerified = hasTokenEmail && user.emailVerified === true;
    const serverEval = dto.aiResumeEval
      ? this.recruiterService.consumePendingResumeEval?.(user.auth0Sub, false)
      : undefined;
    const safeDto: CreateRecruiterProfileDto = {
      ...dto,
      aiResumeEval: serverEval as Record<string, any> | undefined,
    };
    return this.recruiterService.createProfile(
      user.auth0Sub,
      emailToUse,
      safeDto,
      isEmailVerified,
      user.unverifiedEmail,
    );
  }

  @Get('profile')
  @ApiOperation({ summary: 'Recruiter: Get own profile with stats' })
  async getMyProfile(@CurrentUser() user: any) {
    return this.recruiterService.getMyProfile(user.id || user.auth0Sub);
  }

  @Post('analyze-resume')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 25, ttl: 60000 } })
  @ApiOperation({
    summary:
      'Recruiter: Parse and AI-evaluate resume text for Talent Scout onboarding/profile',
  })
  async analyzeResume(
    @CurrentUser() user: any,
    @Body() body: AnalyzeRecruiterResumeDto,
  ) {
    return this.recruiterService.analyzeResume(body?.text || '', user?.auth0Sub);
  }

  @Post('profile/upload-resume')
  @ApiOperation({
    summary:
      'Recruiter: Upload PDF/DOCX resume directly — stores to S3 and saves key on RecruiterProfile',
  })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(
    FileInterceptor('resume', {
      limits: { fileSize: 10 * 1024 * 1024, files: 1 },
    }),
  )
  async uploadResumeDirect(
    @CurrentUser() user: any,
    @UploadedFile() file: Express.Multer.File,
  ) {
    if (!file) throw new BadRequestException('No file uploaded');
    return this.recruiterService.uploadMyResume(user.id || user.auth0Sub, file);
  }

  @Get('profile/resume')
  @ApiOperation({
    summary: 'Recruiter: Get short-lived presigned URL for own uploaded resume',
  })
  async getMyResumeUrl(@CurrentUser() user: any) {
    return this.recruiterService.getMyResumeUrl(user.id || user.auth0Sub);
  }

  @Patch('profile')
  @UserTypes(UserType.RECRUITER)
  @ApiOperation({ summary: 'Recruiter: Update own profile' })
  async updateProfile(
    @CurrentUser() user: any,
    @Body() dto: UpdateRecruiterProfileDto,
  ) {
    const serverEval = dto.aiResumeEval
      ? this.recruiterService.consumePendingResumeEval?.(user.auth0Sub, false)
      : undefined;
    const safeDto: UpdateRecruiterProfileDto = {
      ...dto,
      aiResumeEval: serverEval as Record<string, any> | undefined,
    };
    return this.recruiterService.updateProfile(user.id || user.auth0Sub, safeDto);
  }

  @Get('dashboard')
  @UserTypes(UserType.RECRUITER)
  @ApiOperation({
    summary:
      'Recruiter: Get full dashboard (earnings, referrals, active mandates)',
  })
  async getDashboard(@CurrentUser() user: any) {
    return this.recruiterService.getDashboard(user.id || user.auth0Sub);
  }

  @Get('leaderboard')
  @UserTypes(
    UserType.RECRUITER,
    UserType.COMPANY_ADMIN,
    UserType.COMPANY_USER,
    UserType.PLATFORM_ADMIN,
  )
  @ApiOperation({ summary: 'Recruiter: Get global leaderboard' })
  async getLeaderboard(@Query('limit') limit?: string) {
    return this.recruiterService.getLeaderboard(
      readNumber(limit, 10, 50),
    );
  }

  // ── P4-01: Verification Workflow & Trust Profile ─────────────────

  @Post('verification-request')
  @UserTypes(UserType.RECRUITER)
  @ApiOperation({
    summary: 'Recruiter: Submit verification application for trust badge',
  })
  async submitVerificationRequest(
    @CurrentUser() user: any,
    @Body() dto: CreateVerificationRequestDto,
  ) {
    return this.recruiterService.submitVerificationRequest(user.id || user.auth0Sub, dto);
  }

  @Get('trust-profile')
  @UserTypes(UserType.RECRUITER)
  @ApiOperation({
    summary: 'Recruiter: Get own trust profile with score & tier breakdown',
  })
  async getMyTrustProfile(@CurrentUser() user: any) {
    return this.recruiterService.getTrustProfile(user.id || user.auth0Sub, {
      includeResumeEval: true,
    });
  }

  @Get('verification/queue')
  @Roles(Role.SUPPORT_ADMIN)
  @ApiOperation({
    summary: 'Support Admin: Get verification review queue',
  })
  async getVerificationQueue(
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    return this.recruiterService.getVerificationQueue(
      readNumber(limit, 20, 50),
      readOffset(offset),
    );
  }

  @Patch(':id/verify-decision')
  @Roles(Role.SUPPORT_ADMIN)
  @ApiOperation({
    summary: 'Support Admin: Approve or reject recruiter verification',
  })
  @ApiParam({ name: 'id', type: 'string', format: 'uuid' })
  async reviewVerification(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReviewVerificationDto,
  ) {
    return this.recruiterService.reviewVerification(
      id,
      dto.decision,
      dto.adminNotes,
    );
  }

  @Get(':id/trust-profile')
  @UserTypes(
    UserType.RECRUITER,
    UserType.COMPANY_ADMIN,
    UserType.COMPANY_USER,
    UserType.PLATFORM_ADMIN,
  )
  @ApiOperation({
    summary: 'Public/Company: View recruiter trust profile and score breakdown',
  })
  @ApiParam({ name: 'id', type: 'string', format: 'uuid' })
  async getRecruiterTrustProfile(@Param('id', ParseUUIDPipe) id: string) {
    return this.recruiterService.getTrustProfile(id);
  }

  @Get(':id/public')
  @UserTypes(
    UserType.RECRUITER,
    UserType.COMPANY_ADMIN,
    UserType.COMPANY_USER,
    UserType.PLATFORM_ADMIN,
  )
  @ApiOperation({ summary: 'Public: View a recruiter public profile' })
  @ApiParam({ name: 'id', type: 'string', format: 'uuid' })
  async getPublicProfile(@Param('id', ParseUUIDPipe) id: string) {
    return this.recruiterService.getPublicProfile(id);
  }
}

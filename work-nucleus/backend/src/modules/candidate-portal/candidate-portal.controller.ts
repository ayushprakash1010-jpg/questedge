import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  HttpCode,
  HttpStatus,
  Req,
  UseInterceptors,
  UploadedFile,
  BadRequestException,
  NotFoundException,
  ParseUUIDPipe,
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
import { Request } from 'express';
import { CandidatePortalService } from './candidate-portal.service';
import { FileUploadService } from '../file-upload/file-upload.service';
import {
  UpsertCandidateProfileDto,
  DirectApplyDto,
  ConsentResponseDto,
  ParseResumeTextDto,
  UpdateResumeDto,
} from './dto/candidate-portal.dto';
import { FilterMandateDto } from '../mandates/dto/filter-mandate.dto';
import { canOpenPrivateLinks, isPlaceholderEmail } from '../../common/account-email';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { buildResumeDownloadFilename } from '../../common/candidate-profile.util';
import { Public } from '../../auth/decorators/public.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';

@ApiTags('Candidate Portal')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('api/v1/candidate')
export class CandidatePortalController {
  constructor(
    private readonly candidatePortalService: CandidatePortalService,
    private readonly fileUploadService: FileUploadService,
  ) {}

  // ── Profile ──────────────────────────────────────────────────────
  // No @UserTypes restriction — any authenticated user can manage their own
  // CandidateProfile. The service isolates by auth0Sub; a user without a
  // CandidateProfile will receive a 404 from getMyProfile().

  @Post('profile')
  @ApiOperation({
    summary: 'Create or update global candidate profile (idempotent upsert)',
  })
  async upsertProfile(
    @CurrentUser() user: any,
    @Body() dto: UpsertCandidateProfileDto,
  ) {
    const isTokenEmail = !!(user.email && !isPlaceholderEmail(user.email));
    const allowClientFallback = process.env.NODE_ENV !== 'production';
    const emailToUse = isTokenEmail
      ? user.email
      : allowClientFallback
        ? dto.fallbackEmail || user.email
        : user.email;
    const isEmailVerified = isTokenEmail && user.emailVerified === true;
    return this.candidatePortalService.upsertProfile(
      user.auth0Sub,
      emailToUse,
      dto,
      isEmailVerified,
      user.unverifiedEmail,
    );
  }

  @Post('profile/parse-resume')
  @Throttle({ default: { limit: 25, ttl: 60000 } })
  @ApiOperation({ summary: 'Parse raw resume text using Gemini AI' })
  async parseResume(
    @CurrentUser('orgId') orgId: string | undefined,
    @Body() body: ParseResumeTextDto,
  ) {
    if (!body.text) return {};
    return this.candidatePortalService.parseResumeText(body.text, orgId);
  }

  @Get('profile')
  @ApiOperation({ summary: 'Get own candidate profile' })
  async getMyProfile(@CurrentUser() user: any) {
    return this.candidatePortalService.getMyProfile(
      user.auth0Sub,
      user.email,
      user.emailVerified === true,
    );
  }

  @Get(['profile/resume', 'profile/my/resume'])
  @ApiOperation({
    summary: 'Get short-lived presigned download URL for own resume (Candidate)',
  })
  async getMyResumeUrl(@CurrentUser() user: any) {
    const profile = await this.candidatePortalService.getMyProfile(
      user.auth0Sub,
      user.email,
      user.emailVerified === true,
    );
    if (!profile.resumeUrl) {
      throw new NotFoundException('No resume uploaded for this profile.');
    }
    let downloadUrl: string;
    if (
      profile.resumeUrl.startsWith('http://') ||
      profile.resumeUrl.startsWith('https://')
    ) {
      downloadUrl = profile.resumeUrl;
    } else {
      if (
        !profile.resumeUrl.startsWith('resumes/') ||
        profile.resumeUrl.includes('..') ||
        profile.resumeUrl.includes('\\')
      ) {
        throw new BadRequestException('Invalid resume storage key.');
      }
      downloadUrl = await this.fileUploadService.getPresignedUrl(
        profile.resumeUrl,
        buildResumeDownloadFilename(profile.name, profile.resumeUrl, 'My'),
      );
    }
    return { url: downloadUrl, expiresInSeconds: 3600 };
  }

  @Get('profile/:id/resume')
  @ApiOperation({
    summary:
      'Get short-lived presigned download URL for candidate resume (authorized candidate, recruiter, or company member)',
  })
  @ApiParam({ name: 'id', type: 'string', format: 'uuid' })
  async getCandidateResumeUrl(
    @CurrentUser() user: any,
    @Param('id') candidateId: string,
  ) {
    const { resumeKey, candidateName } =
      await this.candidatePortalService.getCandidateResumeKeyWithAuth(
        user,
        candidateId,
      );
    let downloadUrl: string;
    if (resumeKey.startsWith('http://') || resumeKey.startsWith('https://')) {
      downloadUrl = resumeKey;
    } else {
      if (
        !resumeKey.startsWith('resumes/') ||
        resumeKey.includes('..') ||
        resumeKey.includes('\\')
      ) {
        throw new BadRequestException('Invalid resume storage key.');
      }
      downloadUrl = await this.fileUploadService.getPresignedUrl(
        resumeKey,
        buildResumeDownloadFilename(candidateName, resumeKey, 'Candidate'),
      );
    }
    return { url: downloadUrl, expiresInSeconds: 3600 };
  }

  @Patch('profile/resume')
  @ApiOperation({ summary: 'Update resume URL after file upload' })
  async updateResume(
    @CurrentUser() user: any,
    @Body() dto: UpdateResumeDto,
  ) {
    const profile = await this.candidatePortalService.getMyProfile(
      user.auth0Sub,
      user.email,
      user.emailVerified === true,
    );
    return this.candidatePortalService.updateResume(profile.id, dto.resumeUrl);
  }

  @Delete('profile/resume')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Delete uploaded candidate resume from S3 and profile' })
  async deleteMyResume(@CurrentUser() user: any) {
    const profile = await this.candidatePortalService.getMyProfile(
      user.auth0Sub,
      user.email,
      user.emailVerified === true,
    );
    return this.candidatePortalService.deleteMyResume(profile.id, canOpenPrivateLinks(user));
  }

  @Post('profile/upload-resume')
  @ApiOperation({
    summary: 'Upload resume PDF/DOCX directly — stores to S3 and saves URL',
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
    const profile = await this.candidatePortalService.getOrCreateProfile(
      user.auth0Sub,
      user.email,
      user.name,
      user.emailVerified === true,
      user.unverifiedEmail,
    );
    const resumeKey = await this.fileUploadService.uploadResume(
      file,
      profile.id,
    );
    await this.candidatePortalService.updateResume(profile.id, resumeKey);
    return { resumeUrl: resumeKey, message: 'Resume uploaded successfully' };
  }

  // ── Job Discovery ─────────────────────────────────────────────────

  @Get('jobs')
  @ApiOperation({
    summary: 'Browse active mandates with filters and saved status',
  })
  async discoverJobs(
    @CurrentUser() user: any,
    @Query() filter: FilterMandateDto,
  ) {
    const profile = await this.candidatePortalService.getMyProfile(
      user.auth0Sub,
      user.email,
      user.emailVerified === true,
    );
    return this.candidatePortalService.discoverJobs(
      profile.id,
      filter,
      user.isDemoAccount === true,
    );
  }

  @Post('jobs/:mandateId/save')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Toggle save/unsave a job' })
  @ApiParam({ name: 'mandateId', type: 'string', format: 'uuid' })
  async toggleSaveJob(
    @CurrentUser() user: any,
    @Param('mandateId') mandateId: string,
  ) {
    const profile = await this.candidatePortalService.getMyProfile(
      user.auth0Sub,
      user.email,
      user.emailVerified === true,
    );
    return this.candidatePortalService.toggleSaveJob(profile.id, mandateId);
  }

  @Get('jobs/saved')
  @ApiOperation({ summary: 'Get saved jobs list' })
  async getSavedJobs(@CurrentUser() user: any) {
    const profile = await this.candidatePortalService.getMyProfile(
      user.auth0Sub,
      user.email,
      user.emailVerified === true,
    );
    return this.candidatePortalService.getSavedJobs(profile.id);
  }

  @Post('jobs/:mandateId/apply')
  @ApiOperation({ summary: 'Apply directly to a mandate' })
  @ApiParam({ name: 'mandateId', type: 'string', format: 'uuid' })
  async applyDirectly(
    @CurrentUser() user: any,
    @Param('mandateId') mandateId: string,
    @Body() dto: DirectApplyDto,
  ) {
    const profile = await this.candidatePortalService.getOrCreateProfile(
      user.auth0Sub,
      user.email,
      user.name,
      user.emailVerified === true,
      user.unverifiedEmail,
    );
    const isRecruiter = user.userType === 'RECRUITER';
    return this.candidatePortalService.applyDirectly(
      profile.id,
      mandateId,
      dto,
      isRecruiter,
      canOpenPrivateLinks(user),
    );
  }

  @Get('applications')
  @ApiOperation({
    summary: 'Get all applications and active referrals for candidate',
  })
  async getMyApplications(@CurrentUser() user: any) {
    const canSeeEverything = canOpenPrivateLinks(user);
    let profile;
    try {
      profile = await this.candidatePortalService.getMyProfile(
        user.auth0Sub,
        user.email,
        user.emailVerified === true,
      );
    } catch {
      return {
        applications: [],
        referrals: [],
        bgvRequests: [],
        emailVerificationRequired: !canSeeEverything,
      };
    }
    return this.candidatePortalService.getMyApplications(profile.id, canSeeEverything);
  }

  @Post('applications/:applicationId/withdraw')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Withdraw a direct job application before an offer is made' })
  async withdrawDirectApplication(
    @CurrentUser() user: any,
    @Param('applicationId', ParseUUIDPipe) applicationId: string,
  ) {
    const profile = await this.candidatePortalService.getMyProfile(
      user.auth0Sub,
      user.email,
      user.emailVerified === true,
    );
    return this.candidatePortalService.withdrawDirectApplication(
      profile.id,
      applicationId,
      canOpenPrivateLinks(user),
    );
  }

  @Post('referrals/:referralId/withdraw')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Withdraw previously accepted referral consent before an offer is made' })
  async withdrawReferralConsent(
    @CurrentUser() user: any,
    @Param('referralId', ParseUUIDPipe) referralId: string,
  ) {
    const profile = await this.candidatePortalService.getMyProfile(
      user.auth0Sub,
      user.email,
      user.emailVerified === true,
    );
    return this.candidatePortalService.withdrawReferralConsent(
      profile.id,
      referralId,
      canOpenPrivateLinks(user),
    );
  }

  // ── Consent ───────────────────────────────────────────────────────

  @Get('consents')
  @ApiOperation({
    summary:
      'Get all pending consent requests (referrals waiting for response)',
  })
  async getPendingConsents(@CurrentUser() user: any) {
    const profile = await this.candidatePortalService.getMyProfile(
      user.auth0Sub,
      user.email,
      user.emailVerified === true,
    );
    return this.candidatePortalService.getPendingConsents(
      profile.id,
      canOpenPrivateLinks(user),
    );
  }

  @Get('consents/:token/preview')
  @Public()
  @ApiOperation({
    summary: 'PUBLIC: Preview a consent request (no auth required)',
  })
  @ApiResponse({ status: 200, description: 'Consent request details returned' })
  @ApiResponse({ status: 404, description: 'Invalid consent token' })
  @ApiResponse({ status: 410, description: 'Consent request has expired' })
  async previewConsent(@Param('token') token: string) {
    return this.candidatePortalService.previewConsent(token);
  }

  @Post('consents/:token/respond')
  @Public()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'PUBLIC: Respond to a referral consent via tokenized email link (no auth required)',
    description:
      'Candidates respond via a secure link emailed to them. The consent token is single-use and expires after 7 days.',
  })
  @ApiResponse({
    status: 200,
    description: 'Consent response recorded successfully',
  })
  @ApiResponse({
    status: 400,
    description: 'Already responded to this consent',
  })
  @ApiResponse({ status: 404, description: 'Invalid consent token' })
  @ApiResponse({ status: 410, description: 'Consent request has expired' })
  async respondToConsent(
    @Param('token') token: string,
    @Body() dto: ConsentResponseDto,
    @Req() req: Request,
  ) {
    // Express `trust proxy = 1` resolves req.ip cleanly without trusting spoofable forwarded headers.
    const ipAddress = req.ip || 'unknown';
    return this.candidatePortalService.respondToConsent(
      token,
      dto.accepted,
      ipAddress,
    );
  }

  // ── Privacy & Data-Subject Rights (GDPR / DPDP) ───────────────────

  @Get('privacy/export')
  @ApiOperation({
    summary:
      'Data Portability: Export all personal data belonging to candidate (GDPR Art. 20 / DPDP Sec. 11)',
  })
  async exportMyData(@CurrentUser() user: any) {
    const profile = await this.candidatePortalService.getMyProfile(
      user.auth0Sub,
      user.email,
      user.emailVerified === true,
    );
    return this.candidatePortalService.exportCandidateData(
      profile.id,
      canOpenPrivateLinks(user),
    );
  }

  @Post('privacy/erasure')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Right to Erasure: Cryptographically anonymize and scrub candidate personal data (GDPR Art. 17 / DPDP Sec. 12)',
  })
  async eraseMyData(@CurrentUser() user: any) {
    const profile = await this.candidatePortalService.getMyProfile(
      user.auth0Sub,
      user.email,
      user.emailVerified === true,
    );
    return this.candidatePortalService.eraseCandidateData(
      profile.id,
      canOpenPrivateLinks(user),
    );
  }
}

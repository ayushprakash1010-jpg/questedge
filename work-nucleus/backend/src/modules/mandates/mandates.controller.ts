import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  ParseUUIDPipe,
  HttpCode,
  HttpStatus,
  UseGuards,
  UseInterceptors,
  UploadedFile,
  BadRequestException,
  Optional,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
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
import { MandatesService } from './mandates.service';
import { SubmitApplicationDto } from '../public-apply/dto/submit-application.dto';
import { AddMandateCandidateDto } from './dto/add-mandate-candidate.dto';
import { CreateMandateDto } from './dto/create-mandate.dto';
import { CheckPublicContentDto, UpdateMandateDto } from './dto/update-mandate.dto';
import { FilterMandateDto } from './dto/filter-mandate.dto';
import { ExportPipelineDto } from './dto/export-pipeline.dto';
import { GenerateMandateDto } from './dto/generate-mandate.dto';
import { UpdateReferralStatusDto } from './dto/update-referral-status.dto';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Roles } from '../../auth/decorators/roles.decorator';
import { UserTypes } from '../../auth/decorators/user-types.decorator';
import { Public } from '../../auth/decorators/public.decorator';
import { Role, UserType } from '@prisma/client';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';

import { AiScreeningService } from '../ai-screening/ai-screening.service';
import { WhatsappService } from '../notifications/whatsapp.service';
import { AuditService } from '../audit/audit.service';

@ApiTags('Mandates')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('api/v1/mandates')
export class MandatesController {
  constructor(
    private readonly mandatesService: MandatesService,
    private readonly aiScreening: AiScreeningService,
    private readonly whatsappService: WhatsappService,
    @Optional() private readonly audit?: AuditService,
  ) {}

  // ── Public: Browse active mandates (no auth required) ─────────

  @Get('public')
  @Public()
  @ApiOperation({
    summary:
      'Public: Browse all ACTIVE mandates on the marketplace (no auth required)',
  })
  async publicDiscover(@Query() filter: FilterMandateDto) {
    return this.mandatesService.publicDiscover(filter);
  }

  @Get('public/:idOrSlug')
  @Public()
  @ApiOperation({
    summary:
      'Public: View a single shareable mandate by UUID or publicSlug (no auth required)',
  })
  async findPublicMandate(@Param('idOrSlug') idOrSlug: string) {
    return this.mandatesService.findPublicMandate(idOrSlug);
  }

  @Post('public/:idOrSlug/apply')
  @Public()
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary:
      'Public: Guest direct application to a shareable mandate (no auth required)',
  })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(
    FileInterceptor('resume', {
      limits: { fileSize: 10 * 1024 * 1024 },
    }),
  )
  async applyToPublicMandate(
    @Param('idOrSlug') idOrSlug: string,
    @Body() dto: SubmitApplicationDto,
    @UploadedFile() file: Express.Multer.File,
  ) {
    return this.mandatesService.applyToPublicMandate(idOrSlug, dto, file);
  }

  // ── Company: Generate Mandate ────────────────────────────────

  @Post('generate')
  @UserTypes(UserType.COMPANY_ADMIN, UserType.COMPANY_USER)
  @Roles(Role.ADMIN, Role.HR, Role.HIRING_MANAGER)
  @ApiOperation({ summary: 'Company: Generate a mandate using AI' })
  async generateMandate(
    @CurrentUser('orgId') orgId: string,
    @Body() body: GenerateMandateDto,
  ) {
    if (typeof body?.prompt !== 'string' || body.prompt.trim().length === 0) {
      throw new BadRequestException('Prompt is required');
    }
    return this.aiScreening.generateMandate(
      body.prompt,
      orgId,
      body.hideClientIdentity === true,
    );
  }

  // ── Company: Check public text before publishing ─────────────

  @Post('check-public-content')
  @UserTypes(UserType.COMPANY_ADMIN, UserType.COMPANY_USER)
  @Roles(Role.ADMIN, Role.HR, Role.HIRING_MANAGER)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Company: Check unsaved mandate text for internal details (saves nothing)',
  })
  async checkPublicContent(
    @CurrentUser('orgId') orgId: string,
    @Body() dto: CheckPublicContentDto,
  ) {
    return this.mandatesService.checkPublicContent(orgId, dto);
  }

  // ── Company: Create ──────────────────────────────────────────

  @Post()
  @UserTypes(UserType.COMPANY_ADMIN, UserType.COMPANY_USER)
  @Roles(Role.ADMIN, Role.HR, Role.HIRING_MANAGER)
  @ApiOperation({ summary: 'Company: Create a new mandate (starts as DRAFT)' })
  @ApiResponse({ status: 201, description: 'Mandate created successfully' })
  @ApiResponse({ status: 403, description: 'Not a company user' })
  async create(@CurrentUser() user: any, @Body() dto: CreateMandateDto) {
    const created = await this.mandatesService.create(user.orgId, dto);
    await this.audit?.logSafe({
      orgId: user.orgId,
      userId: user.id,
      action: 'MANDATE_CREATED',
      entityType: 'MANDATE',
      entityId: created?.id,
      changes: { title: dto.title },
    });
    return created;
  }

  // ── Company: Get own mandates ────────────────────────────────

  @Get()
  @UserTypes(UserType.COMPANY_ADMIN, UserType.COMPANY_USER)
  @ApiOperation({
    summary: 'Company: List own mandates with filters and pagination',
  })
  async findByOrg(@CurrentUser() user: any, @Query() filter: FilterMandateDto) {
    return this.mandatesService.findByOrg(user.orgId, filter, user.role);
  }

  // ── Recruiter: Discovery ─────────────────────────────────────

  @Get('discover')
  @UserTypes(UserType.RECRUITER, UserType.CANDIDATE)
  @ApiOperation({
    summary:
      'Recruiter/Candidate: Browse all ACTIVE mandates on the marketplace',
  })
  async discover(@CurrentUser() user: any, @Query() filter: FilterMandateDto) {
    const recruiterId =
      user.userType === UserType.RECRUITER ? user.id : undefined;
    return this.mandatesService.discover(
      recruiterId ?? '',
      filter,
      user.isDemoAccount === true,
    );
  }

  // ── Recruiter: My active mandates ───────────────────────────

  @Get('my-active')
  @UserTypes(UserType.RECRUITER)
  @ApiOperation({ summary: 'Recruiter: Get mandates I am actively working on' })
  async findByRecruiter(
    @CurrentUser() user: any,
    @Query() filter: FilterMandateDto,
  ) {
    return this.mandatesService.findByRecruiter(user.id, filter);
  }

  // ── Company: Get single mandate with stats ───────────────────

  @Get(':id')
  @UserTypes(
    UserType.COMPANY_ADMIN,
    UserType.COMPANY_USER,
    UserType.RECRUITER,
    UserType.CANDIDATE,
  )
  @ApiOperation({
    summary:
      'Get mandate detail (Company sees full stats, Recruiters see marketplace details)',
  })
  @ApiParam({ name: 'id', type: 'string', format: 'uuid' })
  async findOne(
    @CurrentUser() user: any,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    if (
      user.userType === UserType.RECRUITER ||
      user.userType === UserType.CANDIDATE
    ) {
      const recruiterId =
        user.userType === UserType.RECRUITER ? user.id : undefined;
      return this.mandatesService.findForMarketplace(id, recruiterId);
    }
    return this.mandatesService.findOne(user.orgId, id, user.role);
  }

  // ── Company: Update mandate ──────────────────────────────────

  @Patch(':id')
  @UserTypes(UserType.COMPANY_ADMIN, UserType.COMPANY_USER)
  @Roles(Role.ADMIN, Role.HR, Role.HIRING_MANAGER)
  @ApiOperation({
    summary: 'Company: Update a mandate (not allowed when CLOSED/FILLED)',
  })
  @ApiParam({ name: 'id', type: 'string', format: 'uuid' })
  async update(
    @CurrentUser() user: any,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateMandateDto,
  ) {
    const updated = await this.mandatesService.update(user.orgId, id, dto);
    await this.audit?.logSafe({
      orgId: user.orgId,
      userId: user.id,
      action: 'MANDATE_UPDATED',
      entityType: 'MANDATE',
      entityId: id,
      changes: dto,
    });
    return updated;
  }

  // ── Company: Publish ─────────────────────────────────────────

  @Post(':id/publish')
  @UserTypes(UserType.COMPANY_ADMIN, UserType.COMPANY_USER)
  @Roles(Role.ADMIN, Role.HR, Role.HIRING_MANAGER)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Company Admin: Publish a DRAFT or PAUSED mandate to the marketplace',
  })
  @ApiParam({ name: 'id', type: 'string', format: 'uuid' })
  async publish(
    @CurrentUser() user: any,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    const result = await this.mandatesService.publish(user.orgId, id, user);
    await this.audit?.logSafe({
      orgId: user.orgId,
      userId: user.id,
      action: 'MANDATE_PUBLISHED',
      entityType: 'MANDATE',
      entityId: id,
    });
    return result;
  }

  // ── Company: Pause ───────────────────────────────────────────

  @Post(':id/pause')
  @UserTypes(UserType.COMPANY_ADMIN, UserType.COMPANY_USER)
  @Roles(Role.ADMIN, Role.HR, Role.HIRING_MANAGER)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Company Admin: Pause an ACTIVE mandate' })
  @ApiParam({ name: 'id', type: 'string', format: 'uuid' })
  async pause(
    @CurrentUser() user: any,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    const result = await this.mandatesService.pause(user.orgId, id);
    await this.audit?.logSafe({
      orgId: user.orgId,
      userId: user.id,
      action: 'MANDATE_PAUSED',
      entityType: 'MANDATE',
      entityId: id,
    });
    return result;
  }

  // ── Company: Close ───────────────────────────────────────────

  @Post(':id/close')
  @UserTypes(UserType.COMPANY_ADMIN, UserType.COMPANY_USER)
  @Roles(Role.ADMIN, Role.HR, Role.HIRING_MANAGER)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Company Admin: Close a mandate permanently' })
  @ApiParam({ name: 'id', type: 'string', format: 'uuid' })
  async close(
    @CurrentUser() user: any,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    const result = await this.mandatesService.close(user.orgId, id);
    await this.audit?.logSafe({
      orgId: user.orgId,
      userId: user.id,
      action: 'MANDATE_CLOSED',
      entityType: 'MANDATE',
      entityId: id,
    });
    return result;
  }

  // ── Company: Mark mandate as filled ───────────────────────────

  @Post(':id/fill')
  @UserTypes(UserType.COMPANY_ADMIN, UserType.COMPANY_USER)
  @Roles(Role.ADMIN, Role.HR, Role.HIRING_MANAGER)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Company Admin: Mark a mandate as FILLED (positions have been hired)' })
  @ApiParam({ name: 'id', type: 'string', format: 'uuid' })
  async fill(
    @CurrentUser() user: any,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    const result = await this.mandatesService.fill(user.orgId, id);
    await this.audit?.logSafe({
      orgId: user.orgId,
      userId: user.id,
      action: 'MANDATE_FILLED',
      entityType: 'MANDATE',
      entityId: id,
    });
    return result;
  }

  // ── Company: Delete ──────────────────────────────────────────

  @Delete(':id')
  @UserTypes(UserType.COMPANY_ADMIN, UserType.COMPANY_USER)
  @Roles(Role.ADMIN, Role.HR, Role.HIRING_MANAGER)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Company: Delete a DRAFT mandate (cannot delete published)',
  })
  @ApiParam({ name: 'id', type: 'string', format: 'uuid' })
  async remove(
    @CurrentUser() user: any,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    const result = await this.mandatesService.remove(user.orgId, id);
    await this.audit?.logSafe({
      orgId: user.orgId,
      userId: user.id,
      action: 'MANDATE_DELETED',
      entityType: 'MANDATE',
      entityId: id,
    });
    return result;
  }

  // ── Recruiter: Join mandate ──────────────────────────────────

  @Post(':id/join')
  @UserTypes(UserType.RECRUITER)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Recruiter: Opt-in to work on a mandate (appear in its recruiter pool)',
  })
  @ApiParam({ name: 'id', type: 'string', format: 'uuid' })
  async joinMandate(
    @CurrentUser() user: any,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.mandatesService.joinMandate(user.id, id);
  }

  // ── Recruiter: Leave mandate ─────────────────────────────────

  @Delete(':id/leave')
  @UserTypes(UserType.RECRUITER)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Recruiter: Leave a mandate (stop working on it)' })
  @ApiParam({ name: 'id', type: 'string', format: 'uuid' })
  async leaveMandate(
    @CurrentUser() user: any,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.mandatesService.leaveMandate(user.id, id);
  }

  // ── Company: View participants ───────────────────────────────

  @Get(':id/participants')
  @UserTypes(UserType.COMPANY_ADMIN, UserType.COMPANY_USER)
  @ApiOperation({
    summary: 'Company: View recruiters currently working on a mandate',
  })
  @ApiParam({ name: 'id', type: 'string', format: 'uuid' })
  async getParticipants(
    @CurrentUser() user: any,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.mandatesService.getParticipants(user.orgId, id);
  }

  // ── Company: Pipeline ──────────────────────────────────────────

  @Get(':id/stages')
  @UserTypes(UserType.COMPANY_ADMIN, UserType.COMPANY_USER)
  @ApiOperation({
    summary: 'Company: Fetch or provision pipeline stages for a mandate',
  })
  @ApiParam({ name: 'id', type: 'string', format: 'uuid' })
  async getStages(
    @CurrentUser() user: any,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.mandatesService.getStages(user.orgId, id);
  }

  @Get(':id/pipeline')
  @UserTypes(UserType.COMPANY_ADMIN, UserType.COMPANY_USER)
  @ApiOperation({
    summary: 'Company: Fetch all applications/referrals for a mandate pipeline',
  })
  @ApiParam({ name: 'id', type: 'string', format: 'uuid' })
  async getPipeline(
    @CurrentUser() user: any,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.mandatesService.getPipeline(user.orgId, id);
  }

  @Post(':id/candidates')
  @UserTypes(UserType.COMPANY_ADMIN, UserType.COMPANY_USER)
  @Roles(Role.ADMIN, Role.HR, Role.HIRING_MANAGER)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary:
      'Company: Manually add a candidate (e.g. LinkedIn Easy Apply or DM) directly to Stage 1 of the mandate pipeline',
  })
  @ApiParam({ name: 'id', type: 'string', format: 'uuid' })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(
    FileInterceptor('resume', {
      limits: { fileSize: 10 * 1024 * 1024 },
    }),
  )
  async addCandidate(
    @CurrentUser() user: any,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AddMandateCandidateDto,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    const result = await this.mandatesService.addCandidateToMandate(
      user.orgId,
      id,
      dto,
      file,
    );
    await this.audit?.logSafe({
      orgId: user.orgId,
      userId: user.id,
      action: 'MANDATE_CANDIDATE_ADDED',
      entityType: 'MANDATE',
      entityId: id,
      changes: {
        applicationId: result.applicationId,
        sourceChannel: dto.sourceChannel || 'linkedin_easy_apply',
        hasResume: Boolean(file),
      },
    });
    return result;
  }

  @Get(':id/pipeline/export/pdf')
  @UserTypes(UserType.COMPANY_ADMIN, UserType.COMPANY_USER)
  @ApiOperation({
    summary:
      'Company: Download branded PDF summary report of mandate pipeline candidates',
  })
  @ApiParam({ name: 'id', type: 'string', format: 'uuid' })
  async exportPipelinePdf(
    @CurrentUser() user: any,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: ExportPipelineDto,
    @Res() res: Response,
  ) {
    const { buffer, filename } = await this.mandatesService.exportPipelinePdf(
      user.orgId,
      id,
      query,
    );
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(buffer);
  }

  // Company: Referral Inbox

  @Get(':id/referrals')
  @UserTypes(UserType.COMPANY_ADMIN, UserType.COMPANY_USER)
  @ApiOperation({
    summary:
      'Company: List all referrals for a mandate with candidate and recruiter details',
  })
  @ApiParam({ name: 'id', type: 'string', format: 'uuid' })
  async getMandateReferrals(
    @CurrentUser() user: any,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.mandatesService.getMandateReferrals(user.orgId, id);
  }

  @Patch(':id/referrals/:referralId/status')
  @UserTypes(UserType.COMPANY_ADMIN, UserType.COMPANY_USER)
  @Roles(Role.ADMIN, Role.HR, Role.HIRING_MANAGER)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Company: Move a referral through the hiring pipeline',
  })
  @ApiParam({ name: 'id', type: 'string', format: 'uuid' })
  @ApiParam({ name: 'referralId', type: 'string', format: 'uuid' })
  async updateReferralStatus(
    @CurrentUser() user: any,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('referralId', ParseUUIDPipe) referralId: string,
    @Body() body: UpdateReferralStatusDto,
  ) {
    const result = await this.mandatesService.updateReferralStatus(
      user.orgId,
      id,
      referralId,
      body.status,
      body.notes,
    );
    await this.audit?.logSafe({
      orgId: user.orgId,
      userId: user.id,
      action: 'REFERRAL_STATUS_UPDATED',
      entityType: 'REFERRAL',
      entityId: referralId,
      changes: { status: body.status },
    });
    return result;
  }

  @Post(':id/referrals/:referralId/trigger-ai')
  @UserTypes(UserType.COMPANY_ADMIN, UserType.COMPANY_USER)
  @Roles(Role.ADMIN, Role.HR, Role.HIRING_MANAGER)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Company: Retry AI Scoring for a Referral' })
  @ApiParam({ name: 'id', type: 'string', format: 'uuid' })
  @ApiParam({ name: 'referralId', type: 'string', format: 'uuid' })
  async retryAiScoring(
    @CurrentUser() user: any,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('referralId', ParseUUIDPipe) referralId: string,
  ) {
    await this.mandatesService.assertReferralInMandateOrg(
      user.orgId,
      id,
      referralId,
    );
    await this.aiScreening.evaluateReferralFit(referralId);
    return { success: true };
  }
}

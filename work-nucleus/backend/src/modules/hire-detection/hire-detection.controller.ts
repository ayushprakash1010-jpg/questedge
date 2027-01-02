import {
  Controller,
  Get,
  Post,
  Patch,
  Body,
  Param,
  Query,
  Req,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { readNumber, readOffset } from '../../common/read-number.util';
import { BYPASS_RESOLUTIONS, HireDetectionService } from './hire-detection.service';
import { Public } from '../../auth/decorators/public.decorator';
import { Roles } from '../../auth/decorators/roles.decorator';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import {
  getSupportActorId,
  hasSupportStaffPrivilege,
  isPlatformSupportRole,
} from '../../auth/support-role.util';
import { StatusCheckResponse, Role } from '@prisma/client';
import { IsEnum, IsIn, IsNotEmpty, IsOptional, IsString } from 'class-validator';

// ── DTOs ─────────────────────────────────────────────────────────

export class CandidateStatusResponseDto {
  @IsEnum(StatusCheckResponse)
  @IsNotEmpty()
  response: StatusCheckResponse;

  @IsOptional()
  @IsString()
  responseDetails?: string;
}

export class ResolveBypassFlagDto {
  @IsIn(BYPASS_RESOLUTIONS)
  resolution: string;

  @IsString()
  @IsNotEmpty()
  notes: string;
}

export class ConfirmReferralStatusDto {
  @IsString()
  @IsNotEmpty()
  status: string; // HIRED | REJECTED | IN_PROCESS

  @IsOptional()
  @IsString()
  notes?: string;
}

// ── Controller ───────────────────────────────────────────────────

@Controller('api/v1')
export class HireDetectionController {
  constructor(private readonly hireDetection: HireDetectionService) {}

  // ── Public: Candidate responds to status check (token-based) ──

  @Public()
  @Get('candidate-status-check/:token')
  async getStatusCheck(@Param('token') token: string) {
    return this.hireDetection.getStatusCheckByToken(token);
  }

  @Public()
  @Post('candidate-status-check/:token/respond')
  @HttpCode(HttpStatus.OK)
  async respondToStatusCheck(
    @Param('token') token: string,
    @Body() dto: CandidateStatusResponseDto,
  ) {
    return this.hireDetection.processCandidateResponse(
      token,
      dto.response,
      dto.responseDetails,
    );
  }

  // ── Company: Confirm referral hire status ──────────────────────

  @Roles(Role.ADMIN, Role.HR)
  @Post('mandates/:mandateId/referrals/:referralId/confirm-status')
  @HttpCode(HttpStatus.OK)
  async confirmReferralStatus(
    @CurrentUser() user: any,
    @Param('mandateId') mandateId: string,
    @Param('referralId') referralId: string,
    @Body() dto: ConfirmReferralStatusDto,
  ) {
    return this.hireDetection.confirmReferralStatus(
      user.orgId,
      mandateId,
      referralId,
      dto.status,
      dto.notes,
    );
  }

  // ── Company: View own trust score ──────────────────────────────

  @Roles(Role.ADMIN, Role.HR)
  @Get('trust-score')
  async getMyTrustScore(@CurrentUser() user: any) {
    return this.hireDetection.getTrustScore(user.orgId);
  }

  // ── Support Admin: Bypass flags dashboard ──────────────────────

  @Roles(Role.SUPPORT_REP, Role.SUPPORT_ADMIN, Role.ADMIN)
  @Get(['bypass-flags', 'support/bypass-flags'])
  async getBypassFlags(
    @CurrentUser() user: any,
    @Query('orgId') orgId?: string,
    @Query('riskLevel') riskLevel?: string,
    @Query('isResolved') isResolved?: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
    @Req() req?: any,
  ) {
    const isSupportPath = Boolean(req?.path?.includes('/support/'));
    const isPlatformRole =
      isPlatformSupportRole(user.role) ||
      (hasSupportStaffPrivilege(user) &&
        (isSupportPath || user.isPlatformOnly || !user.orgId));
    const scopedOrgId = isPlatformRole ? orgId : user.orgId;
    if (!isPlatformRole && !scopedOrgId) {
      return { data: [], meta: { total: 0, page: 1, limit: 20, totalPages: 0 } };
    }
    return this.hireDetection.getBypassFlags({
      forCompany: !isPlatformRole,
      orgId: scopedOrgId,
      riskLevel: riskLevel as any,
      isResolved:
        isResolved === 'true'
          ? true
          : isResolved === 'false'
            ? false
            : undefined,
      limit: readNumber(limit, 20, 50),
      offset: readOffset(offset),
    });
  }

  @Roles(Role.SUPPORT_REP, Role.SUPPORT_ADMIN, Role.ADMIN)
  @Get(['bypass-flags/stats', 'support/bypass-flags/stats'])
  async getBypassStats(@CurrentUser() user: any, @Req() req?: any) {
    const isSupportPath = Boolean(req?.path?.includes('/support/'));
    const isPlatformRole =
      isPlatformSupportRole(user.role) ||
      (hasSupportStaffPrivilege(user) &&
        (isSupportPath || user.isPlatformOnly || !user.orgId));
    return this.hireDetection.getBypassStats(isPlatformRole ? undefined : user.orgId);
  }

  @Roles(Role.SUPPORT_ADMIN)
  @Patch(['bypass-flags/:flagId/resolve', 'support/bypass-flags/:flagId/resolve'])
  async resolveBypassFlag(
    @CurrentUser() user: any,
    @Param('flagId') flagId: string,
    @Body() dto: ResolveBypassFlagDto,
  ) {
    return this.hireDetection.resolveBypassFlag(
      flagId,
      dto.resolution,
      dto.notes,
      getSupportActorId(user) || user.id,
    );
  }

  // ── Support Admin: Trust scores ────────────────────────────────

  @Roles(Role.SUPPORT_REP, Role.SUPPORT_ADMIN)
  @Get(['trust-scores', 'support/trust-scores'])
  async getAllTrustScores(
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    return this.hireDetection.getAllTrustScores(
      readNumber(limit, 50, 100),
      readOffset(offset),
    );
  }

  // ── Support Admin: Manual scan trigger ─────────────────────────

  @Roles(Role.SUPPORT_ADMIN)
  @Post(['bypass-detection/run-scan', 'support/bypass-flags/scan'])
  @HttpCode(HttpStatus.OK)
  async triggerManualScan() {
    const [scan, confirm, checkins, trust] = await Promise.all([
      this.hireDetection.runStaleReferralScan(),
      this.hireDetection.runHireConfirmationChecks(),
      this.hireDetection.runCandidateCheckIns(),
      this.hireDetection.recalculateTrustScores(),
    ]);

    return {
      staleReferralScan: scan,
      hireConfirmation: confirm,
      candidateCheckIns: checkins,
      trustScores: trust,
    };
  }
}

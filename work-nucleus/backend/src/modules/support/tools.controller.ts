import { Controller, Get, Post, Patch, Param, Body, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ToolsService } from './tools.service';
import { Roles } from '../../auth/decorators/roles.decorator';
import { getSupportActorId } from '../../auth/support-role.util';
import { Role } from '@prisma/client';
import {
  BulkToolActionDto,
  ExportOrgDataDto,
  UpdateFeatureFlagsDto,
} from './dto/support-operations.dto';

@ApiTags('Support Tools')
@ApiBearerAuth()
@Roles(Role.SUPPORT_REP, Role.SUPPORT_ADMIN)
@Controller('api/v1/support/tools')
export class ToolsController {
  constructor(private readonly toolsService: ToolsService) {}

  @Post('export-data')
  @Roles(Role.SUPPORT_ADMIN)
  @ApiOperation({ summary: 'Export org data for compliance/GDPR requests' })
  exportData(@Body() body: ExportOrgDataDto, @Req() req: any) {
    return this.toolsService.exportData(
      body.orgId,
      body.dataTypes,
      getSupportActorId(req.user),
    );
  }

  @Get('feature-flags/:orgId')
  @ApiOperation({ summary: 'Get feature flags for an organization' })
  getFeatureFlags(@Param('orgId') orgId: string) {
    return this.toolsService.getFeatureFlags(orgId);
  }

  @Patch('feature-flags/:orgId')
  @Roles(Role.SUPPORT_ADMIN)
  @ApiOperation({ summary: 'Update feature flags for an organization' })
  updateFeatureFlags(
    @Param('orgId') orgId: string,
    @Body() flags: UpdateFeatureFlagsDto,
    @Req() req: any,
  ) {
    const cleanFlags = Object.fromEntries(
      Object.entries(flags).filter(([, v]) => typeof v === 'boolean'),
    ) as Record<string, boolean>;
    return this.toolsService.updateFeatureFlags(
      orgId,
      cleanFlags,
      getSupportActorId(req.user),
    );
  }

  @Post('bulk-action')
  @Roles(Role.SUPPORT_ADMIN)
  @ApiOperation({ summary: 'Execute bulk operations' })
  bulkAction(@Body() payload: BulkToolActionDto, @Req() req: any) {
    return this.toolsService.bulkAction(
      payload.action,
      payload.params,
      getSupportActorId(req.user),
      payload.reason,
    );
  }
}

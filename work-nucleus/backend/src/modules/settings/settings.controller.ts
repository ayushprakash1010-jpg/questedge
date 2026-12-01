import { Controller, Get, Patch, Body, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { SettingsService } from './settings.service';
import { UpdateOrgSettingsDto } from './dto/update-org-settings.dto';
import { UpdateOrganizationDto } from './dto/update-organization.dto';
import { Roles } from '../../auth/decorators/roles.decorator';
import { Role } from '@prisma/client';

@ApiTags('Settings')
@ApiBearerAuth()
@Roles(Role.ADMIN)
@Controller('api/v1/admin/settings')
export class SettingsController {
  constructor(private readonly settingsService: SettingsService) {}

  @Get()
  @ApiOperation({ summary: 'Get organization settings' })
  get(@Req() req: any) {
    return this.settingsService.get(req.user.orgId);
  }

  @Patch()
  @ApiOperation({ summary: 'Update organization settings' })
  update(@Req() req: any, @Body() body: UpdateOrgSettingsDto) {
    return this.settingsService.update(req.user.orgId, body, req.user.id);
  }
}

@ApiTags('Organization Profile')
@ApiBearerAuth()
@Roles(Role.ADMIN)
@Controller('api/v1/admin/organization')
export class OrganizationController {
  constructor(private readonly settingsService: SettingsService) {}

  @Get()
  @ApiOperation({ summary: 'Get active organization profile' })
  getProfile(@Req() req: any) {
    return this.settingsService.getOrganization(req.user.orgId);
  }

  @Patch()
  @ApiOperation({ summary: 'Update active organization profile details' })
  updateProfile(@Req() req: any, @Body() body: UpdateOrganizationDto) {
    return this.settingsService.updateOrganization(
      req.user.orgId,
      body,
      req.user.id,
    );
  }
}

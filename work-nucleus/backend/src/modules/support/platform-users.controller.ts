import {
  Controller,
  Get,
  Patch,
  Post,
  Param,
  Query,
  Body,
  Req,
  ParseUUIDPipe,
  BadRequestException,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { Role, UserType } from '@prisma/client';
import { Roles } from '../../auth/decorators/roles.decorator';
import { getSupportActorId } from '../../auth/support-role.util';
import { csvCell } from '../../common/csv.util';
import { readNumber, readPage } from '../../common/read-number.util';
import { PlatformUsersService } from './platform-users.service';
import {
  AddSupportAdminDto,
  UpdateSupportRoleDto,
  UpdateUserRoleDto,
} from './dto/add-support-admin.dto';
import {
  ActivateAccountDto,
  BulkUpdateUsersDto,
  DeactivateAccountDto,
} from './dto/support-operations.dto';

@ApiTags('Platform Users (Support Admin)')
@ApiBearerAuth()
@Roles(Role.SUPPORT_REP, Role.SUPPORT_ADMIN)
@Controller('api/v1/support/users')
export class PlatformUsersController {
  constructor(private readonly platformUsersService: PlatformUsersService) {}

  @Get()
  @ApiOperation({ summary: 'Platform: Cross-org user directory' })
  @ApiQuery({ name: 'page', required: false })
  @ApiQuery({ name: 'limit', required: false })
  @ApiQuery({ name: 'search', required: false })
  @ApiQuery({ name: 'role', required: false, enum: Role })
  @ApiQuery({ name: 'userType', required: false, enum: UserType })
  @ApiQuery({ name: 'isActive', required: false })
  @ApiQuery({ name: 'orgId', required: false })
  listUsers(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('role') role?: Role,
    @Query('userType') userType?: UserType,
    @Query('isActive') isActive?: string,
    @Query('orgId') orgId?: string,
  ) {
    return this.platformUsersService.listUsers({
      page: readPage(page),
      limit: readNumber(limit, 20, 100),
      search,
      role,
      userType,
      isActive: isActive !== undefined ? isActive === 'true' : undefined,
      orgId,
    });
  }

  @Get('export')
  @Roles(Role.SUPPORT_ADMIN)
  @ApiOperation({ summary: 'Platform: Export users as CSV (SUPPORT_ADMIN only)' })
  async exportUsers(
    @Query('search') search?: string,
    @Query('role') role?: Role,
    @Query('userType') userType?: UserType,
    @Query('isActive') isActive?: string,
    @Query('orgId') orgId?: string,
    @Res() res?: Response,
  ) {
    const users = await this.platformUsersService.exportUsers({
      search,
      role,
      userType,
      isActive: isActive !== undefined ? isActive === 'true' : undefined,
      orgId,
    });

    const rows = [
      ['ID', 'Name', 'Email', 'Role', 'Type', 'Status', 'Organization', 'Created At'],
      ...users.map((u: any) => [
        u.id,
        u.name,
        u.email,
        u.role,
        u.userType,
        u.isActive ? 'Active' : 'Inactive',
        u.organization?.name ?? '',
        new Date(u.createdAt).toISOString(),
      ]),
    ];

    const csv = rows.map((r) => r.map(csvCell).join(',')).join('\n');

    res!.setHeader('Content-Type', 'text/csv');
    res!.setHeader('Content-Disposition', `attachment; filename="users-export-${Date.now()}.csv"`);
    res!.send(csv);
  }

  @Post('bulk-action')
  @Roles(Role.SUPPORT_ADMIN)
  @ApiOperation({ summary: 'Platform: Bulk activate or deactivate users (SUPPORT_ADMIN only)' })
  bulkUpdateUsers(
    @Body() body: BulkUpdateUsersDto,
    @Req() req: any,
  ) {
    if (!body.reason || body.reason.trim().length < 5) {
      throw new BadRequestException('Reason is required');
    }
    return this.platformUsersService.bulkUpdateUsers(
      body.userIds,
      body.action,
      getSupportActorId(req.user) || req.user.id,
      body.reason,
    );
  }

  @Get(':userId')
  @ApiOperation({ summary: 'Platform: User detail with recent activity' })
  getUserDetail(@Param('userId', ParseUUIDPipe) userId: string) {
    return this.platformUsersService.getUserDetail(userId);
  }

  @Patch(':userId/deactivate')
  @Roles(Role.SUPPORT_ADMIN)
  @ApiOperation({
    summary: 'Platform: Deactivate a user account (SUPPORT_ADMIN only)',
  })
  deactivateUser(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() body: DeactivateAccountDto,
    @Req() req: any,
  ) {
    if (!body.reason || body.reason.trim().length < 10) {
      throw new BadRequestException('Reason must be at least 10 characters');
    }
    return this.platformUsersService.deactivateUser(
      userId,
      getSupportActorId(req.user) || req.user.id,
      body.reason,
    );
  }

  @Patch(':userId/activate')
  @Roles(Role.SUPPORT_ADMIN)
  @ApiOperation({
    summary: 'Platform: Reactivate a user account (SUPPORT_ADMIN only)',
  })
  activateUser(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() body: ActivateAccountDto,
    @Req() req: any,
  ) {
    if (!body.reason || body.reason.trim().length < 5) {
      throw new BadRequestException('Reason is required');
    }
    return this.platformUsersService.activateUser(
      userId,
      getSupportActorId(req.user) || req.user.id,
      body.reason,
    );
  }

  @Post('admins')
  @Roles(Role.SUPPORT_ADMIN)
  @ApiOperation({
    summary: 'Platform: Add or pre-provision a Support Admin / Rep (SUPPORT_ADMIN only)',
  })
  addSupportAdmin(@Body() body: AddSupportAdminDto, @Req() req: any) {
    return this.platformUsersService.addSupportAdmin(
      body,
      getSupportActorId(req.user) || req.user.id,
    );
  }

  @Patch(':userId/role')
  @Roles(Role.SUPPORT_ADMIN)
  @ApiOperation({
    summary: 'Platform: Update user role (SUPPORT_ADMIN only)',
  })
  updateUserRole(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() body: UpdateUserRoleDto,
    @Req() req: any,
  ) {
    return this.platformUsersService.updateUserRole(
      userId,
      body.role,
      getSupportActorId(req.user) || req.user.id,
      body.reason,
    );
  }

  @Patch(':userId/support-role')
  @Roles(Role.SUPPORT_ADMIN)
  @ApiOperation({
    summary: 'Platform: Grant or revoke decoupled Admin Portal supportRole without overwriting tenant role',
  })
  updateSupportRole(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() body: UpdateSupportRoleDto,
    @Req() req: any,
  ) {
    return this.platformUsersService.updateSupportRole(
      userId,
      body.supportRole ?? null,
      getSupportActorId(req.user) || req.user.id,
      body.reason,
    );
  }
}

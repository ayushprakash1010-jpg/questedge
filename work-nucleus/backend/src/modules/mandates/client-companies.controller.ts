import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { ClientCompanyKind, UserType } from '@prisma/client';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Roles } from '../../auth/decorators/roles.decorator';
import { UserTypes } from '../../auth/decorators/user-types.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { CLIENT_DETAIL_ROLES } from '../../common/organization-profile';
import { ClientCompaniesService } from './client-companies.service';
import {
  CreateClientCompanyDto,
  MergeClientCompanyDto,
  SimilarClientCompaniesDto,
  UpdateClientCompanyDto,
} from './dto/client-company.dto';

@ApiTags('Client Companies & Partner Agencies')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@UserTypes(UserType.COMPANY_ADMIN, UserType.COMPANY_USER)
@Roles(...CLIENT_DETAIL_ROLES)
@Controller('api/v1/client-companies')
export class ClientCompaniesController {
  constructor(private readonly clientCompanies: ClientCompaniesService) {}

  @Get()
  @ApiOperation({
    summary: 'List client companies and partner agencies for the active organization',
  })
  @ApiQuery({ name: 'kind', required: false, enum: ClientCompanyKind })
  @ApiQuery({ name: 'parentId', required: false })
  @ApiQuery({ name: 'includeInactive', required: false })
  list(
    @CurrentUser('orgId') orgId: string,
    @Query('kind') kind?: ClientCompanyKind,
    @Query('parentId') parentId?: string,
    @Query('includeInactive') includeInactive?: string,
  ) {
    return this.clientCompanies.list(orgId, {
      kind:
        kind === ClientCompanyKind.CLIENT_COMPANY ||
        kind === ClientCompanyKind.PARTNER_AGENCY
          ? kind
          : undefined,
      parentId: parentId?.trim() || undefined,
      includeInactive: includeInactive === 'true',
    });
  }

  @Get('similar')
  @ApiOperation({
    summary: 'Saved companies with the same name, however it is typed, including inactive ones',
  })
  similar(@CurrentUser('orgId') orgId: string, @Query() query: SimilarClientCompaniesDto) {
    return this.clientCompanies.findSimilar(orgId, query);
  }

  @Post()
  @ApiOperation({ summary: 'Create a client company or partner agency profile' })
  create(
    @CurrentUser('orgId') orgId: string,
    @Body() dto: CreateClientCompanyDto,
  ) {
    return this.clientCompanies.create(orgId, dto);
  }

  @Post(':id/merge')
  @ApiOperation({
    summary: 'Move a duplicate’s jobs and notes to this record, then deactivate the duplicate',
  })
  merge(
    @CurrentUser() user: { id: string; orgId: string },
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: MergeClientCompanyDto,
  ) {
    return this.clientCompanies.merge(user.orgId, user.id, id, dto.duplicateId);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a client company or partner agency profile' })
  update(
    @CurrentUser('orgId') orgId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateClientCompanyDto,
  ) {
    return this.clientCompanies.update(orgId, id, dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Deactivate (soft-archive) a client company or partner agency' })
  deactivate(
    @CurrentUser('orgId') orgId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.clientCompanies.deactivate(orgId, id);
  }
}

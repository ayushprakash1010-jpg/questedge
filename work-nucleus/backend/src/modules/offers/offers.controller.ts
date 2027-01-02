import {
  Body,
  Controller,
  Get,
  Optional,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Roles } from '../../auth/decorators/roles.decorator';
import { readNumber, readPage } from '../../common/read-number.util';
import { AuditService } from '../audit/audit.service';
import { ApproveOfferDto } from './dto/approve-offer.dto';
import { CreateOfferDto } from './dto/create-offer.dto';
import { DraftOfferBodyDto, RenderOfferDto } from './dto/render-offer.dto';
import { OfferAiService } from './services/offer-ai.service';
import { OfferApprovalService } from './services/offer-approval.service';
import { OfferESignService } from './services/offer-esign.service';
import { OfferRenderService } from './services/offer-render.service';
import { OffersService } from './offers.service';

@ApiTags('Offers (v2)')
@ApiBearerAuth()
@Controller('api/v2/offers')
@Roles(Role.ADMIN, Role.HR, Role.HIRING_MANAGER)
export class OffersController {
  constructor(
    private readonly service: OffersService,
    private readonly approval: OfferApprovalService,
    private readonly render: OfferRenderService,
    private readonly esign: OfferESignService,
    private readonly ai: OfferAiService,
    @Optional() private readonly audit?: AuditService,
  ) {}

  @Post()
  @ApiOperation({ summary: 'Create a draft offer for a SELECTED application' })
  async create(
    @CurrentUser('orgId') orgId: string,
    @CurrentUser('id') userId: string,
    @Body() dto: CreateOfferDto,
  ) {
    const created = await this.service.create(orgId, userId, dto);
    await this.audit?.logSafe({
      orgId,
      userId,
      action: 'OFFER_CREATED',
      entityType: 'OFFER',
      entityId: created?.id,
      changes: { applicationId: dto.applicationId, templateId: dto.templateId },
    });
    return created;
  }

  @Get()
  @ApiOperation({ summary: 'List offers' })
  list(
    @CurrentUser('orgId') orgId: string,
    @Query('status') status?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.service.list(orgId, {
      status,
      page: readPage(page),
      limit: readNumber(limit, 20, 100),
    });
  }

  @Get('eligible-applications')
  @ApiOperation({
    summary: 'List SELECTED applications eligible for offer creation',
  })
  eligibleApplications(@CurrentUser('orgId') orgId: string) {
    return this.service.listEligibleApplications(orgId);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get one offer with full detail' })
  findOne(
    @CurrentUser('orgId') orgId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.findOne(orgId, id);
  }

  @Post(':id/submit')
  @ApiOperation({ summary: 'Submit a DRAFT offer into the approval chain' })
  async submit(
    @CurrentUser('orgId') orgId: string,
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    const result = await this.approval.submitForApproval(orgId, id);
    await this.audit?.logSafe({
      orgId,
      userId,
      action: 'OFFER_SUBMITTED',
      entityType: 'OFFER',
      entityId: id,
    });
    return result;
  }

  @Post(':id/approve')
  @ApiOperation({
    summary:
      'Act on the current pending approval step (approve / changes / reject)',
  })
  async approve(
    @CurrentUser('orgId') orgId: string,
    @CurrentUser('id') userId: string,
    @CurrentUser('role') userRole: Role,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ApproveOfferDto,
  ) {
    const result = await this.approval.act(
      orgId,
      id,
      userId,
      dto.decision,
      dto.comment,
      userRole,
    );
    await this.audit?.logSafe({
      orgId,
      userId,
      action: 'OFFER_APPROVAL_ACTION',
      entityType: 'OFFER',
      entityId: id,
      changes: { decision: dto.decision },
    });
    return result;
  }

  @Post(':id/render')
  @ApiOperation({
    summary: 'Render the offer letter (creates a new doc version)',
  })
  async renderDoc(
    @CurrentUser('orgId') orgId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body?: RenderOfferDto,
  ) {
    await this.service.findOne(orgId, id);
    return this.render.render(id, body?.customBody);
  }

  @Get(':id/document')
  @ApiOperation({ summary: 'Get a signed download URL for the rendered offer' })
  async getDocument(
    @CurrentUser('orgId') orgId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    const offer = await this.service.findOne(orgId, id);
    if (!offer.generatedDocUrl) {
      const rendered = await this.render.render(id);
      return { url: rendered.pdfUrl };
    }
    return { url: await this.render.signedUrl(offer.generatedDocUrl) };
  }

  @Post(':id/draft-body')
  @ApiOperation({
    summary: 'Generate AI draft for the offer body free-text section',
  })
  async draftBody(
    @CurrentUser('orgId') orgId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: DraftOfferBodyDto,
  ) {
    await this.service.findOne(orgId, id);
    return this.ai.draftOfferBody(id, body?.tone);
  }

  @Post(':id/send')
  @ApiOperation({
    summary: 'Send the approved offer to the candidate via e-sign',
  })
  async send(
    @CurrentUser('orgId') orgId: string,
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    const result = await this.esign.initiate(orgId, id);
    await this.audit?.logSafe({
      orgId,
      userId,
      action: 'OFFER_SENT',
      entityType: 'OFFER',
      entityId: id,
    });
    return result;
  }

  @Post(':id/refresh-esign')
  @ApiOperation({
    summary: 'Force-poll the e-sign provider for current status',
  })
  async refresh(
    @CurrentUser('orgId') orgId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.service.findOne(orgId, id);
    return this.esign.refreshStatus(id);
  }

  @Post(':id/revoke')
  @ApiOperation({ summary: 'Revoke an offer that has not yet been accepted' })
  async revoke(
    @CurrentUser('orgId') orgId: string,
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    const result = await this.service.revoke(orgId, id);
    await this.audit?.logSafe({
      orgId,
      userId,
      action: 'OFFER_REVOKED',
      entityType: 'OFFER',
      entityId: id,
    });
    return result;
  }
}

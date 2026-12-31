import {
  Body,
  Controller,
  Get,
  Headers,
  Ip,
  NotFoundException,
  Param,
  Post,
  Redirect,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Offer } from '@prisma/client';
import { Public } from '../../auth/decorators/public.decorator';
import {
  AcceptOfferDto,
  DeclineOfferDto,
  NegotiateOfferDto,
} from './dto/decline-offer.dto';
import { OffersService } from './offers.service';
import { OfferESignService } from './services/offer-esign.service';
import { OfferRenderService } from './services/offer-render.service';

/** What the page needs after an action. The full row holds approver comments and HR data. */
function candidateResponse(
  offer: Pick<Offer, 'status' | 'acceptedAt' | 'declinedAt'> | null,
) {
  return {
    status: offer?.status,
    acceptedAt: offer?.acceptedAt,
    declinedAt: offer?.declinedAt,
  };
}

@ApiTags('Public Offer Portal (v2)')
@Public()
@Controller('api/v2/public/offers')
export class OffersPublicController {
  constructor(
    private readonly service: OffersService,
    private readonly render: OfferRenderService,
    private readonly offerESign: OfferESignService,
  ) {}

  @Get(':token')
  @ApiOperation({ summary: 'Fetch offer by candidate token (sanitised view)' })
  get(@Param('token') token: string) {
    return this.service.findByToken(token);
  }

  @Get(':token/document')
  @ApiOperation({ summary: 'Get a signed URL to the latest offer document' })
  async document(@Param('token') token: string) {
    const key = await this.service.findDocumentKeyByToken(token);
    return { url: key ? await this.render.signedUrl(key) : null };
  }

  /** The page links here, so the letter still opens when the page has been open for hours. */
  @Get(':token/document/open')
  @Redirect()
  @ApiOperation({ summary: 'Open the latest offer document' })
  async openDocument(@Param('token') token: string) {
    const { url } = await this.document(token);
    if (!url) throw new NotFoundException('The offer letter is not ready yet');
    return { url, statusCode: 302 };
  }

  @Post(':token/viewed')
  @ApiOperation({ summary: 'Track that the candidate has viewed the offer' })
  async viewed(@Param('token') token: string) {
    return candidateResponse(await this.service.markViewed(token));
  }

  @Post(':token/accept-code')
  @ApiOperation({ summary: 'Email the candidate the code needed to accept' })
  sendAcceptCode(@Param('token') token: string) {
    return this.offerESign.sendAcceptCode(token);
  }

  @Post(':token/accept')
  @ApiOperation({
    summary: 'Candidate accepts and electronically signs the offer via portal',
  })
  async accept(
    @Param('token') token: string,
    @Body() dto: AcceptOfferDto,
    @Ip() ipAddress?: string,
    @Headers('user-agent') userAgent?: string,
  ) {
    return candidateResponse(
      await this.offerESign.acceptViaPortal(token, {
        signerName: dto.signerName,
        code: dto.code,
        ipAddress,
        userAgent,
      }),
    );
  }

  @Post(':token/decline')
  @ApiOperation({ summary: 'Candidate declines the offer with a reason' })
  async decline(@Param('token') token: string, @Body() dto: DeclineOfferDto) {
    return candidateResponse(
      await this.service.candidateDecline(token, dto.reason, dto.comment),
    );
  }

  @Post(':token/negotiate')
  @ApiOperation({
    summary: 'Candidate sends a counter-proposal — HR is notified',
  })
  async negotiate(@Param('token') token: string, @Body() dto: NegotiateOfferDto) {
    return candidateResponse(
      await this.service.candidateNegotiate(token, dto.comment, dto.counter),
    );
  }
}

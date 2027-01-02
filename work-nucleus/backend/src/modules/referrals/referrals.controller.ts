import {
  Controller,
  Post,
  Body,
  UseGuards,
  Req,
  Get,
  Query,
  Param,
  ParseUUIDPipe,
  UseInterceptors,
  UploadedFile,
  BadRequestException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { readNumber, readOffset } from '../../common/read-number.util';
import { ReferralsService } from './referrals.service';
import { CreateReferralDto } from './dto/create-referral.dto';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
  ApiConsumes,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { UserTypes } from '../../auth/decorators/user-types.decorator';

@ApiTags('Referrals')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('api/v1/referrals')
export class ReferralsController {
  constructor(private readonly referralsService: ReferralsService) {}

  @Post('upload-resume')
  @UserTypes('RECRUITER')
  @ApiOperation({
    summary: 'Upload candidate resume PDF/DOCX for a referral to S3 (Recruiter only)',
  })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(
    FileInterceptor('resume', {
      limits: { fileSize: 10 * 1024 * 1024, files: 1 },
    }),
  )
  uploadResume(
    @Req() req: any,
    @UploadedFile() file: Express.Multer.File,
  ) {
    if (!file) {
      throw new BadRequestException('No file uploaded');
    }
    return this.referralsService.uploadReferralResume(
      req.user.id || req.user.auth0Sub,
      file,
    );
  }

  @Post()
  @UserTypes('RECRUITER')
  @ApiOperation({ summary: 'Submit a new referral (Recruiter only)' })
  @ApiResponse({
    status: 201,
    description: 'Referral submitted and consent requested.',
  })
  @ApiResponse({ status: 409, description: 'Candidate already locked.' })
  create(@Req() req: any, @Body() createReferralDto: CreateReferralDto) {
    return this.referralsService.createReferral(
      req.user.id || req.user.auth0Sub,
      createReferralDto,
    );
  }

  @Get('my')
  @UserTypes('RECRUITER')
  @ApiOperation({
    summary: 'Get all referrals submitted by the current recruiter',
  })
  @ApiResponse({ status: 200, description: 'List of referrals returned.' })
  getMyReferrals(
    @Req() req: any,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    return this.referralsService.getMyReferrals(
      req.user.id || req.user.auth0Sub,
      readNumber(limit, 50, 100),
      readOffset(offset),
    );
  }

  @Post(':id/resend-consent')
  @UserTypes('RECRUITER')
  @ApiOperation({
    summary: 'Resend consent email for a pending referral (Recruiter only)',
  })
  resendConsent(
    @Req() req: any,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.referralsService.resendConsent(
      req.user.id || req.user.auth0Sub,
      id,
    );
  }

  @Post(':id/withdraw')
  @UserTypes('RECRUITER')
  @ApiOperation({
    summary: 'Withdraw a pending consent referral before candidate accepts (Recruiter only)',
  })
  withdrawReferral(
    @Req() req: any,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.referralsService.withdrawReferral(
      req.user.id || req.user.auth0Sub,
      id,
    );
  }
}

import { Controller, Get, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Public } from '../../auth/decorators/public.decorator';
import { GuestApplicationService } from './guest-application.service';

@ApiTags('Mandates')
@Controller('api/v1/mandates/public/applications')
export class GuestApplicationController {
  constructor(private readonly guestApplications: GuestApplicationService) {}

  @Get('confirm/:token')
  @Public()
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @ApiOperation({ summary: 'Public: Show the guest application an emailed link belongs to' })
  @ApiResponse({ status: 404, description: 'Unknown link' })
  @ApiResponse({ status: 410, description: 'Link has expired' })
  preview(@Param('token') token: string) {
    return this.guestApplications.preview(token);
  }

  @Post('confirm/:token')
  @Public()
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Public: Confirm a guest application from the emailed link and add it to the account',
  })
  @ApiResponse({ status: 404, description: 'Unknown link' })
  @ApiResponse({ status: 409, description: 'A talent scout already referred this candidate' })
  @ApiResponse({ status: 410, description: 'Link has expired' })
  confirm(@Param('token') token: string) {
    return this.guestApplications.confirm(token);
  }

  @Post('confirm/:token/resend')
  @Public()
  @Throttle({ default: { limit: 3, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Public: Email a new link to replace an expired one' })
  @ApiResponse({ status: 404, description: 'Unknown link' })
  resend(@Param('token') token: string) {
    return this.guestApplications.resend(token);
  }
}

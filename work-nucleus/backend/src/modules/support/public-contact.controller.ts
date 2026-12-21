import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Public } from '../../auth/decorators/public.decorator';
import { PublicContactDto } from './dto/public-contact.dto';
import { PublicContactService } from './public-contact.service';

@ApiTags('Public Contact')
@Public()
@Controller('api/v1/public/contact')
export class PublicContactController {
  constructor(private readonly publicContactService: PublicContactService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @ApiOperation({ summary: 'Submit a public contact inquiry' })
  submit(@Body() dto: PublicContactDto) {
    return this.publicContactService.submitContact(dto);
  }
}

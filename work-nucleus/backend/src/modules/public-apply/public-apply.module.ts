import { Module } from '@nestjs/common';
import { CommsModule } from '../comms/comms.module';
import { PublicApplyController } from './public-apply.controller';
import { PublicApplyService } from './public-apply.service';

@Module({
  imports: [CommsModule],
  controllers: [PublicApplyController],
  providers: [PublicApplyService],
})
export class PublicApplyModule {}

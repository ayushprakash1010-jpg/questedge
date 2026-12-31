import { Module } from '@nestjs/common';
import { MandatesService } from './mandates.service';
import { MandatesController } from './mandates.controller';
import { ClientCompaniesController } from './client-companies.controller';
import { ClientCompaniesService } from './client-companies.service';
import { GuestApplicationController } from './guest-application.controller';
import { GuestApplicationService } from './guest-application.service';
import { PrismaModule } from '../../prisma/prisma.module';

import { CommsModule } from '../comms/comms.module';
import { AiScreeningModule } from '../ai-screening/ai-screening.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { HireDetectionModule } from '../hire-detection/hire-detection.module';

@Module({
  imports: [PrismaModule, CommsModule, AiScreeningModule, NotificationsModule, HireDetectionModule],
  controllers: [MandatesController, ClientCompaniesController, GuestApplicationController],
  providers: [MandatesService, ClientCompaniesService, GuestApplicationService],
  exports: [MandatesService, ClientCompaniesService],
})
export class MandatesModule {}

import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/auth.module';
import { AuditModule } from '../audit/audit.module';
import { ExternalJobsModule } from '../external-jobs/external-jobs.module';

import { SupportController } from './support.controller';
import { SupportService } from './support.service';
import { TicketsController } from './tickets.controller';
import { TicketsService } from './tickets.service';
import { UserTicketsController } from './user-tickets.controller';
import { SupportAnalyticsController } from './support-analytics.controller';
import { SupportAnalyticsService } from './support-analytics.service';
import { SessionsController } from './sessions.controller';
import { SessionsService } from './sessions.service';
import { ToolsController } from './tools.controller';
import { ToolsService } from './tools.service';

// Phase 2 — New platform admin controllers/services
import { PlatformUsersController } from './platform-users.controller';
import { PlatformUsersService } from './platform-users.service';
import { PlatformMarketplaceController } from './platform-marketplace.controller';
import { PlatformMarketplaceService } from './platform-marketplace.service';
import { PlatformObservabilityController } from './platform-observability.controller';
import { PlatformObservabilityService } from './platform-observability.service';
import { PlatformExternalJobsController } from './platform-external-jobs.controller';

@Module({
  imports: [AuthModule, AuditModule, ExternalJobsModule],
  controllers: [
    SupportController,
    TicketsController,
    UserTicketsController,
    SupportAnalyticsController,
    SessionsController,
    ToolsController,
    // Phase 2 additions
    PlatformUsersController,
    PlatformMarketplaceController,
    PlatformObservabilityController,
    PlatformExternalJobsController,
  ],
  providers: [
    SupportService,
    TicketsService,
    SupportAnalyticsService,
    SessionsService,
    ToolsService,
    // Phase 2 additions
    PlatformUsersService,
    PlatformMarketplaceService,
    PlatformObservabilityService,
  ],
})
export class SupportModule {}

import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { IpRateLimitGuard, UserRateLimitGuard } from './common/throttling/rate-limit.guards';
import { PrismaModule } from './prisma/prisma.module';
import { HealthModule } from './health/health.module';
import { AuthModule } from './auth/auth.module';
import { UsersModule } from './users/users.module';
import { HiringPlansModule } from './modules/hiring-plans/hiring-plans.module';
import { SkillsModule } from './modules/skills/skills.module';
import { JobDescriptionsModule } from './modules/job-descriptions/job-descriptions.module';
import { PipelineModule } from './modules/pipeline/pipeline.module';
import { CandidatesModule } from './modules/candidates/candidates.module';
import { ApplicationsModule } from './modules/applications/applications.module';
import { FeedbackModule } from './modules/feedback/feedback.module';
import { DecisionsModule } from './modules/decisions/decisions.module';
import { TrainingModule } from './modules/training/training.module';
import { AnalyticsModule } from './modules/analytics/analytics.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { AuditModule } from './modules/audit/audit.module';
import { SettingsModule } from './modules/settings/settings.module';
import { SearchModule } from './modules/search/search.module';
import { FileUploadModule } from './modules/file-upload/file-upload.module';
import { PublicApplyModule } from './modules/public-apply/public-apply.module';
import { JobQueueModule } from './modules/job-queue/job-queue.module';
import { Msg91Module } from './integrations/msg91/msg91.module';
import { CommsModule } from './modules/comms/comms.module';
import { ReportsModule } from './modules/reports/reports.module';
import { SecurityModule } from './modules/security/security.module';
import { HotCacheModule } from './modules/cache/cache.module';
import { AiCostModule } from './modules/ai-cost/ai-cost.module';
import { PushModule } from './modules/push/push.module';
import { JwtAuthGuard } from './auth/guards/jwt-auth.guard';
import { RolesGuard } from './auth/guards/roles.guard';
import { MandatesModule } from './modules/mandates/mandates.module';
import { RecruiterModule } from './modules/recruiter/recruiter.module';
import { ReferralsModule } from './modules/referrals/referrals.module';
import { CandidatePortalModule } from './modules/candidate-portal/candidate-portal.module';
import { ClaimScopeModule } from './modules/claim-scope/claim-scope.module';
import { RewardsModule } from './modules/rewards/rewards.module';
import { AiScreeningModule } from './modules/ai-screening/ai-screening.module';
import { EmailModule } from './modules/email/email.module';
import { BgvIntegrationsModule } from './integrations/bgv/bgv.module';
import { ESignModule } from './integrations/esign/esign.module';
import { AppraisalCyclesModule } from './modules/appraisal-cycles/appraisal-cycles.module';
import { AssessmentsModule } from './modules/assessments/assessments.module';
import { BgvModule } from './modules/bgv/bgv.module';
import { CalibrationModule } from './modules/calibration/calibration.module';
import { CompBudgetModule } from './modules/comp-budget/comp-budget.module';
import { CompRevisionsModule } from './modules/comp-revisions/comp-revisions.module';
import { CompensationModule } from './modules/compensation/compensation.module';
import { GoalsModule } from './modules/goals/goals.module';
import { JoiningModule } from './modules/joining/joining.module';
import { OfferTemplatesModule } from './modules/offer-templates/offer-templates.module';
import { OffersModule } from './modules/offers/offers.module';
import { PeerFeedbackModule } from './modules/peer-feedback/peer-feedback.module';
import { PublishingModule } from './modules/publishing/publishing.module';
import { SupportModule } from './modules/support/support.module';
import { AiMatchingModule } from './modules/ai-matching/ai-matching.module';
import { HireDetectionModule } from './modules/hire-detection/hire-detection.module';
import { AssessmentEngineModule } from './modules/assessment-engine/assessment-engine.module';
import { ExternalJobsModule } from './modules/external-jobs/external-jobs.module';
import { ResumeRankingModule } from './modules/resume-ranking/resume-ranking.module';
import { PrismaService } from './prisma/prisma.service';
@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
    }),
    // Default rate limit for each route: 100 requests per 60 seconds, counted by the guards below
    ThrottlerModule.forRoot([
      {
        ttl: 60000, // 60 seconds
        limit: 100, // 100 requests per window
      },
    ]),
    PrismaModule,
    AuthModule,
    UsersModule,
    HiringPlansModule,
    SkillsModule,
    JobDescriptionsModule,
    PipelineModule,
    CandidatesModule,
    ApplicationsModule,
    FeedbackModule,
    DecisionsModule,
    TrainingModule,
    AnalyticsModule,
    NotificationsModule,
    AuditModule,
    SettingsModule,
    SearchModule,
    FileUploadModule,
    PublicApplyModule,
    JobQueueModule,
    Msg91Module,
    CommsModule,
    ReportsModule,
    SecurityModule,
    HotCacheModule,
    AiCostModule,
    PushModule,
    HealthModule,
    MandatesModule,
    RecruiterModule,
    ReferralsModule,
    CandidatePortalModule,
    ClaimScopeModule,
    RewardsModule,
    AiScreeningModule,
    AiMatchingModule,
    EmailModule,
    BgvIntegrationsModule,
    ESignModule,
    AppraisalCyclesModule,
    AssessmentsModule,
    BgvModule,
    CalibrationModule,
    CompBudgetModule,
    CompRevisionsModule,
    CompensationModule,
    GoalsModule,
    JoiningModule,
    OfferTemplatesModule,
    OffersModule,
    PeerFeedbackModule,
    PublishingModule,
    SupportModule,
    HireDetectionModule,
    AssessmentEngineModule,
    ExternalJobsModule,
    ResumeRankingModule,
  ],
  providers: [
    // These run in order: the user limit needs the user that JwtAuthGuard finds
    {
      provide: APP_GUARD,
      useClass: IpRateLimitGuard,
    },
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
    {
      provide: APP_GUARD,
      useClass: UserRateLimitGuard,
    },
    {
      provide: APP_GUARD,
      useClass: RolesGuard,
    },
    PrismaService,
  ],
})
export class AppModule {}

import './instrument'; // keep this first
import { NestFactory } from '@nestjs/core';
import { ValidationPipe, Logger } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import * as express from 'express';
import { AppModule } from './app.module';
import { AuthService } from './auth/auth.service';
import { PrismaService } from './prisma/prisma.service';
import { LoggingInterceptor } from './common/interceptors/logging.interceptor';
import { GlobalExceptionFilter } from './common/filters/global-exception.filter';
import { validationException } from './common/validation/validation-errors';
import { validateEnvironment } from './config/env.validation';

async function bootstrap() {
  // P0-09: Fail-fast boot-time environment validation
  validateEnvironment();

  const app = await NestFactory.create(AppModule, { bodyParser: false });
  // On a deploy or restart, let services finish and close the database connection
  app.enableShutdownHooks();
  const logger = new Logger('Bootstrap');
  const isProduction = process.env.NODE_ENV === 'production';

  // P1-04: Trust reverse proxy (Render, Vercel, ALB) & disable server fingerprinting
  const expressApp = app.getHttpAdapter().getInstance();
  expressApp.set('trust proxy', 1);
  expressApp.disable('x-powered-by');

  // P1-04: Security headers middleware
  app.use((_req: express.Request, res: express.Response, next: express.NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('X-XSS-Protection', '0');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    if (isProduction) {
      res.setHeader(
        'Strict-Transport-Security',
        'max-age=31536000; includeSubDomains; preload',
      );
    }
    next();
  });

  // CORS — allow local dev origins, Vercel deployments, and custom questedge.in domain.
  // Before the body is read: without these headers a browser hides the answer "too large".
  app.enableCors({
    origin: [
      'http://localhost:3001', // frontend (dev)
      'http://localhost:3002', // support-admin (dev)
      'https://questedge.vercel.app', // production frontend (Vercel default)
      'https://questedge-admin.vercel.app', // production support-admin (Vercel default)
      'https://questedge.in', // custom production domain
      'https://www.questedge.in', // custom production domain (www)
      'https://admin.questedge.in', // custom support-admin domain
      // Add additional preview/staging URLs as needed:
      ...(process.env.EXTRA_CORS_ORIGINS
        ? process.env.EXTRA_CORS_ORIGINS.split(',')
        : []),
    ],
    credentials: true,
  });

  // Capture raw body on every JSON request so webhook HMAC verification has access
  app.use(
    express.json({
      limit: '5mb',
      verify: (req: any, _res, buf) => {
        req.rawBody = buf;
      },
    }),
  );
  app.use(express.urlencoded({ extended: true }));

  // Global validation pipe — reject unknown fields to prevent mass-assignment
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true, // P0-09: reject unknown fields
      exceptionFactory: validationException,
    }),
  );

  // Global exception filter
  app.useGlobalFilters(new GlobalExceptionFilter());

  // Global logging interceptor (with request ID and redaction)
  app.useGlobalInterceptors(new LoggingInterceptor());

  // P1-04: Gate Swagger — enabled in dev or when explicitly opted in via ENABLE_SWAGGER=true
  const enableSwagger = !isProduction || process.env.ENABLE_SWAGGER === 'true';
  if (enableSwagger) {
    const config = new DocumentBuilder()
      .setTitle('QuestEdge API')
      .setDescription('QuestEdge HR Platform API')
      .setVersion('1.0')
      .addBearerAuth()
      .build();
    const document = SwaggerModule.createDocument(app, config);
    SwaggerModule.setup('api/docs', app, document);
    logger.log('Swagger documentation enabled at /api/docs');
  } else {
    logger.log('Swagger documentation disabled in production (set ENABLE_SWAGGER=true to override)');
  }

  // Auto-provision & trim demo account on boot only outside production (or when ENABLE_DEMO_MODE=true)
  const demoSub = process.env.DEMO_AUTH0_SUB?.trim();
  const demoEmail = process.env.DEMO_EMAIL?.trim().toLowerCase();
  const allowDemoBoot =
    process.env.NODE_ENV !== 'production' ||
    process.env.ENABLE_DEMO_MODE === 'true';
  if (allowDemoBoot && demoSub && demoEmail) {
    try {
      const prisma = app.get(PrismaService);
      const [local, domain] = demoEmail.split('@');
      const recruiterEmail = local && domain ? `${local}+recruiter@${domain}` : demoEmail;
      const candidateEmail = local && domain ? `${local}+candidate@${domain}` : demoEmail;

      // Ensure existing records for the configured demo account are trimmed
      await prisma.user.updateMany({
        where: { email: demoEmail, isDemoAccount: true },
        data: { auth0Sub: demoSub },
      });
      await prisma.recruiterProfile.updateMany({
        where: {
          isDemoAccount: true,
          OR: [{ email: demoEmail }, { email: recruiterEmail }, { auth0Sub: demoSub }],
        },
        data: { auth0Sub: demoSub },
      });
      await prisma.candidateProfile.updateMany({
        where: {
          isDemoAccount: true,
          OR: [{ email: demoEmail }, { email: candidateEmail }, { auth0Sub: demoSub }],
        },
        data: { auth0Sub: demoSub },
      });

      // Find the primary demo candidate profile with auth0Sub
      const primaryCandidate = await prisma.candidateProfile.findUnique({
        where: { auth0Sub: demoSub },
      });
      if (primaryCandidate) {
        const candidateEmails = [demoEmail, ...(local && domain ? [candidateEmail] : [])];
        const dupCandidates = await prisma.candidateProfile.findMany({
          where: {
            id: { not: primaryCandidate.id },
            isDemoAccount: true,
            email: { in: candidateEmails },
          },
        });
        for (const dup of dupCandidates) {
          await prisma.referral.updateMany({
            where: { candidateProfileId: dup.id },
            data: { candidateProfileId: primaryCandidate.id },
          }).catch(() => {});
          await prisma.candidateConsent.updateMany({
            where: { candidateProfileId: dup.id },
            data: { candidateProfileId: primaryCandidate.id },
          }).catch(() => {});
          await prisma.candidateApplication.updateMany({
            where: { candidateProfileId: dup.id },
            data: { candidateProfileId: primaryCandidate.id },
          }).catch(() => {});
          const dupClaims = await prisma.claimScope.findMany({
            where: { candidateProfileId: dup.id },
          }).catch(() => []);
          for (const claim of dupClaims) {
            const exists = await prisma.claimScope.findUnique({
              where: {
                candidateProfileId_mandateId: {
                  candidateProfileId: primaryCandidate.id,
                  mandateId: claim.mandateId,
                },
              },
            });
            if (exists) {
              await prisma.claimScope.delete({ where: { id: claim.id } }).catch(() => {});
            } else {
              await prisma.claimScope.update({
                where: { id: claim.id },
                data: { candidateProfileId: primaryCandidate.id },
              }).catch(() => {});
            }
          }
          await prisma.candidateProfile.delete({ where: { id: dup.id } }).catch(() => {});
        }
        logger.log(`Demo candidate data consolidated onto ${primaryCandidate.id}`);
      }

      const authService = app.get(AuthService);
      await authService.provisionDemo(demoSub, demoEmail, {
        orgName: process.env.DEMO_ORG_NAME ?? 'QuestEdge Demo Corp',
        industry: 'Technology',
        name: process.env.DEMO_NAME ?? 'Demo Admin',
      });
      logger.log(`Demo account auto-provisioned for ${demoEmail} (sub: ${demoSub})`);
    } catch (err: any) {
      if (err.status === 409) {
        logger.log(`Demo account already provisioned (${demoEmail})`);
      } else {
        logger.warn(`Demo account auto-provision notice: ${err.message}`);
      }
    }
  }

  const port = process.env.PORT ?? 3000;
  await app.listen(port);
  logger.log(`Application running on http://localhost:${port}`);
}
void bootstrap();

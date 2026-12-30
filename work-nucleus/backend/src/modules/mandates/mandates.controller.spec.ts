import { ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { Role, UserType } from '@prisma/client';
import { ROLES_KEY } from '../../auth/decorators/roles.decorator';
import { USER_TYPES_KEY } from '../../auth/decorators/user-types.decorator';
import { CreateMandateDto } from './dto/create-mandate.dto';
import { GenerateMandateDto } from './dto/generate-mandate.dto';
import { CheckPublicContentDto, UpdateMandateDto } from './dto/update-mandate.dto';
import { MandatesController } from './mandates.controller';
import { MandatesService } from './mandates.service';
import { AiScreeningService } from '../ai-screening/ai-screening.service';
import { WhatsappService } from '../notifications/whatsapp.service';

describe('MandatesController', () => {
  let controller: MandatesController;
  let mandatesService: {
    create: jest.Mock;
    findByOrg: jest.Mock;
    findOne: jest.Mock;
    remove: jest.Mock;
    exportPipelinePdf: jest.Mock;
    addCandidateToMandate: jest.Mock;
  };

  beforeEach(async () => {
    mandatesService = {
      create: jest.fn(),
      findByOrg: jest.fn(),
      findOne: jest.fn(),
      remove: jest.fn(),
      exportPipelinePdf: jest.fn(),
      addCandidateToMandate: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [MandatesController],
      providers: [
        {
          provide: MandatesService,
          useValue: mandatesService,
        },
        {
          provide: AiScreeningService,
          useValue: {
            generateMandate: jest.fn(),
          },
        },
        {
          provide: WhatsappService,
          useValue: {
            sendNotification: jest.fn(),
          },
        },
      ],
    }).compile();

    controller = module.get<MandatesController>(MandatesController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  describe('an employer found in an uploaded JD', () => {
    // The options main.ts uses.
    const pipe = new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    });
    const validate = (metatype: any, body: any) => pipe.transform(body, { type: 'body', metatype });
    const job = { title: 'Sales Manager', description: 'Lead.', mandatorySkills: ['Sales'] };
    const detected = {
      detectedEmployerName: 'Farrow Technologies',
      detectedEmployerWebsite: 'farrow.example',
    };

    it('can be checked against the text, but never saved with the mandate', async () => {
      await expect(validate(CheckPublicContentDto, { ...job, ...detected })).resolves.toMatchObject(
        detected,
      );
      const hints = { employerName: 'Farrow Technologies', isConfidential: true };
      for (const dto of [CreateMandateDto, UpdateMandateDto]) {
        await expect(validate(dto, job)).resolves.toMatchObject(job);
        await expect(validate(dto, { ...job, ...detected })).rejects.toThrow();
        await expect(validate(dto, { ...job, ...hints })).rejects.toThrow();
      }
    });

    it('is kept out of the generated fields when the job hides its client', async () => {
      const generateMandate = jest.spyOn((controller as any).aiScreening, 'generateMandate');
      const body = await validate(GenerateMandateDto, { prompt: 'JD', hideClientIdentity: true });
      await controller.generateMandate('org-1', body);
      expect(generateMandate).toHaveBeenLastCalledWith('JD', 'org-1', true);
      await controller.generateMandate('org-1', await validate(GenerateMandateDto, { prompt: 'JD' }));
      expect(generateMandate).toHaveBeenLastCalledWith('JD', 'org-1', false);
    });
  });

  it('allows ADMIN, HR, and HIRING_MANAGER company users to delete DRAFT mandates', async () => {
    const allowedUserTypes = Reflect.getMetadata(
      USER_TYPES_KEY,
      MandatesController.prototype.remove,
    );
    const allowedRoles = Reflect.getMetadata(
      ROLES_KEY,
      MandatesController.prototype.remove,
    );

    expect(allowedUserTypes).toEqual(
      expect.arrayContaining([UserType.COMPANY_ADMIN, UserType.COMPANY_USER]),
    );
    expect(allowedRoles).toEqual(
      expect.arrayContaining([Role.ADMIN, Role.HR, Role.HIRING_MANAGER]),
    );

    await controller.remove(
      { orgId: 'org-1', id: 'user-hr-1' },
      '00000000-0000-4000-8000-000000000001',
    );
    expect(mandatesService.remove).toHaveBeenCalledWith(
      'org-1',
      '00000000-0000-4000-8000-000000000001',
    );
  });

  it('allows company users to download pipeline PDF report with secure headers', async () => {
    const allowedUserTypes = Reflect.getMetadata(
      USER_TYPES_KEY,
      MandatesController.prototype.exportPipelinePdf,
    );
    expect(allowedUserTypes).toEqual(
      expect.arrayContaining([UserType.COMPANY_ADMIN, UserType.COMPANY_USER]),
    );

    const pdfBuf = Buffer.from('%PDF-1.4\n%%EOF');
    mandatesService.exportPipelinePdf.mockResolvedValue({
      buffer: pdfBuf,
      filename: 'frontend-pipeline-2026-12-12.pdf',
      count: 2,
    });
    const resMock: any = {
      setHeader: jest.fn(),
      send: jest.fn(),
    };

    await controller.exportPipelinePdf(
      { orgId: 'org-1', id: 'user-1' },
      '00000000-0000-4000-8000-000000000001',
      { outcome: 'MADE_IT' },
      resMock,
    );

    expect(mandatesService.exportPipelinePdf).toHaveBeenCalledWith(
      'org-1',
      '00000000-0000-4000-8000-000000000001',
      { outcome: 'MADE_IT' },
    );
    expect(resMock.setHeader).toHaveBeenCalledWith('Content-Type', 'application/pdf');
    expect(resMock.setHeader).toHaveBeenCalledWith(
      'Content-Disposition',
      'attachment; filename="frontend-pipeline-2026-12-12.pdf"',
    );
    expect(resMock.setHeader).toHaveBeenCalledWith('Cache-Control', 'no-store');
    expect(resMock.send).toHaveBeenCalledWith(pdfBuf);
  });

  it('restricts manual candidate intake to ADMIN, HR, and HIRING_MANAGER company users', async () => {
    const allowedUserTypes = Reflect.getMetadata(
      USER_TYPES_KEY,
      MandatesController.prototype.addCandidate,
    );
    const allowedRoles = Reflect.getMetadata(
      ROLES_KEY,
      MandatesController.prototype.addCandidate,
    );

    expect(allowedUserTypes).toEqual(
      expect.arrayContaining([UserType.COMPANY_ADMIN, UserType.COMPANY_USER]),
    );
    expect(allowedRoles).toEqual(
      expect.arrayContaining([Role.ADMIN, Role.HR, Role.HIRING_MANAGER]),
    );

    mandatesService.addCandidateToMandate.mockResolvedValue({
      message: 'Candidate added to pipeline',
      applicationId: 'app-1',
      candidateId: 'cand-1',
      aiScoringQueued: false,
    });

    const res = await controller.addCandidate(
      { orgId: 'org-1', id: 'user-hr-1' },
      '00000000-0000-4000-8000-000000000001',
      {
        name: 'Riya Verma',
        email: 'riya@example.com',
        sourceChannel: 'linkedin_easy_apply',
      },
      undefined,
    );

    expect(mandatesService.addCandidateToMandate).toHaveBeenCalledWith(
      'org-1',
      '00000000-0000-4000-8000-000000000001',
      {
        name: 'Riya Verma',
        email: 'riya@example.com',
        sourceChannel: 'linkedin_easy_apply',
      },
      undefined,
    );
    expect(res.applicationId).toBe('app-1');
  });
});

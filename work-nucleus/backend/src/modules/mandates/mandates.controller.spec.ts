import { Test, TestingModule } from '@nestjs/testing';
import { Role, UserType } from '@prisma/client';
import { ROLES_KEY } from '../../auth/decorators/roles.decorator';
import { USER_TYPES_KEY } from '../../auth/decorators/user-types.decorator';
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

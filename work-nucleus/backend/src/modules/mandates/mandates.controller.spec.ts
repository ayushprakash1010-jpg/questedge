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
  };

  beforeEach(async () => {
    mandatesService = {
      create: jest.fn(),
      findByOrg: jest.fn(),
      findOne: jest.fn(),
      remove: jest.fn(),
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
});

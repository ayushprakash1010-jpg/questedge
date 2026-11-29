import { ForbiddenException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { Role, UserType } from '@prisma/client';
import { AiMatchingController } from './ai-matching.controller';
import { AiMatchingService } from './ai-matching.service';
import { PrismaService } from '../../prisma/prisma.service';

describe('AiMatchingController', () => {
  let controller: AiMatchingController;
  let aiMatchingService: { syncReferralMatchScore: jest.Mock };

  beforeEach(async () => {
    aiMatchingService = {
      syncReferralMatchScore: jest.fn().mockResolvedValue({ synced: true }),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [AiMatchingController],
      providers: [
        { provide: AiMatchingService, useValue: aiMatchingService },
        { provide: PrismaService, useValue: {} },
      ],
    }).compile();

    controller = module.get<AiMatchingController>(AiMatchingController);
  });

  it('allows recruiters without company Role to sync their own referral AI score', async () => {
    await controller.syncReferralMatch(
      { userType: UserType.RECRUITER, id: 'rec-1', auth0Sub: 'auth0|rec-1' },
      '11111111-1111-4111-8111-111111111111',
    );

    expect(aiMatchingService.syncReferralMatchScore).toHaveBeenCalledWith(
      '11111111-1111-4111-8111-111111111111',
      expect.objectContaining({ userType: UserType.RECRUITER, id: 'rec-1' }),
    );
  });

  it('blocks company VIEWER and INTERVIEWER from syncing referral AI scores', async () => {
    await expect(
      controller.syncReferralMatch(
        { userType: UserType.COMPANY_USER, orgId: 'org-1', role: Role.VIEWER },
        '11111111-1111-4111-8111-111111111111',
      ),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      controller.syncReferralMatch(
        { userType: UserType.COMPANY_USER, orgId: 'org-1', role: Role.INTERVIEWER },
        '11111111-1111-4111-8111-111111111111',
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('allows company ADMIN/HR/HIRING_MANAGER to sync referral AI scores', async () => {
    await controller.syncReferralMatch(
      { userType: UserType.COMPANY_USER, orgId: 'org-1', role: Role.HR },
      '11111111-1111-4111-8111-111111111111',
    );
    expect(aiMatchingService.syncReferralMatchScore).toHaveBeenCalledTimes(1);
  });
});

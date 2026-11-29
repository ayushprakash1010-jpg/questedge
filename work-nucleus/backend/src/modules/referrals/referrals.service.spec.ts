import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException } from '@nestjs/common';
import { ReferralsService } from './referrals.service';
import { PrismaService } from '../../prisma/prisma.service';
import { EmailService } from '../comms/email.service';
import { NotificationsService } from '../notifications/notifications.service';

describe('ReferralsService', () => {
  let service: ReferralsService;
  let prisma: any;

  beforeEach(async () => {
    prisma = {
      recruiterProfile: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        update: jest.fn(),
      },
      mandate: { findUnique: jest.fn() },
      candidateProfile: { findFirst: jest.fn(), findUnique: jest.fn(), create: jest.fn() },
      referral: { create: jest.fn(), findMany: jest.fn() },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ReferralsService,
        {
          provide: PrismaService,
          useValue: prisma,
        },
        {
          provide: EmailService,
          useValue: {
            sendConsentRequest: jest.fn().mockResolvedValue(undefined),
          },
        },
        {
          provide: NotificationsService,
          useValue: {
            create: jest.fn(),
          },
        },
      ],
    }).compile();

    service = module.get<ReferralsService>(ReferralsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('blocks referring after mandate applicationDeadline has passed', async () => {
    prisma.recruiterProfile.findFirst.mockResolvedValue({
      id: 'rec-1',
      auth0Sub: 'auth0|rec-1',
      email: 'recruiter@example.com',
      name: 'Recruiter One',
    });
    prisma.mandate.findUnique.mockResolvedValue({
      id: 'mandate-1',
      acceptsReferrals: true,
      status: 'ACTIVE',
      applicationDeadline: new Date(Date.now() - 60_000),
      organization: { name: 'Acme' },
    });

    await expect(
      service.createReferral('rec-1', {
        mandateId: 'mandate-1',
        candidateEmail: 'candidate@example.com',
        candidateName: 'Jane Candidate',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('blocks recruiter self-referral when email matches recruiter email', async () => {
    prisma.recruiterProfile.findFirst.mockResolvedValue({
      id: 'rec-1',
      auth0Sub: 'auth0|rec-1',
      email: 'ayush@example.com',
      name: 'Ayush',
    });
    prisma.mandate.findUnique.mockResolvedValue({
      id: 'mandate-1',
      acceptsReferrals: true,
      status: 'ACTIVE',
      applicationDeadline: null,
      organization: { name: 'Acme' },
    });

    await expect(
      service.createReferral('rec-1', {
        mandateId: 'mandate-1',
        candidateEmail: 'AYUSH@example.com',
        candidateName: 'Ayush',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('blocks recruiter self-referral when candidate profile shares auth0Sub', async () => {
    prisma.recruiterProfile.findFirst.mockResolvedValue({
      id: 'rec-1',
      auth0Sub: 'auth0|same-user',
      email: 'recruiter@example.com',
      name: 'Ayush',
    });
    prisma.mandate.findUnique.mockResolvedValue({
      id: 'mandate-1',
      acceptsReferrals: true,
      status: 'ACTIVE',
      applicationDeadline: null,
      organization: { name: 'Acme' },
    });
    prisma.candidateProfile.findFirst.mockResolvedValue({
      id: 'cand-1',
      auth0Sub: 'auth0|same-user',
      email: 'alias@example.com',
      name: 'Ayush',
    });

    await expect(
      service.createReferral('rec-1', {
        mandateId: 'mandate-1',
        candidateEmail: 'alias@example.com',
        candidateName: 'Ayush',
      }),
    ).rejects.toThrow(BadRequestException);
  });
});

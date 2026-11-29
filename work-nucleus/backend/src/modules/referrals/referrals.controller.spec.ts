import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { ReferralsController } from './referrals.controller';
import { ReferralsService } from './referrals.service';
import { CreateReferralDto } from './dto/create-referral.dto';

describe('ReferralsController', () => {
  let controller: ReferralsController;
  let service: { createReferral: jest.Mock; getMyReferrals: jest.Mock; uploadReferralResume: jest.Mock };

  beforeEach(async () => {
    service = {
      createReferral: jest.fn(),
      getMyReferrals: jest.fn(),
      uploadReferralResume: jest.fn().mockResolvedValue({
        resumeUrl: 'resumes/referral-rec-1/cv.pdf',
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [ReferralsController],
      providers: [
        {
          provide: ReferralsService,
          useValue: service,
        },
      ],
    }).compile();

    controller = module.get<ReferralsController>(ReferralsController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('uploads referral resume via service and rejects missing file', async () => {
    expect(() => controller.uploadResume({ user: { id: 'rec-1' } }, undefined as any)).toThrow(
      BadRequestException,
    );

    const file = { originalname: 'cv.pdf', mimetype: 'application/pdf' } as any;
    const res = await controller.uploadResume({ user: { id: 'rec-1' } }, file);
    expect(res.resumeUrl).toBe('resumes/referral-rec-1/cv.pdf');
    expect(service.uploadReferralResume).toHaveBeenCalledWith('rec-1', file);
  });

  it('validates resumeUrl key pattern in CreateReferralDto under ValidationPipe', async () => {
    const pipe = new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
    });

    const valid = await pipe.transform(
      {
        mandateId: '11111111-1111-4111-8111-111111111111',
        candidateEmail: 'jane@example.com',
        candidateName: 'Jane Doe',
        resumeUrl: 'resumes/referral-rec-1/1700-cv.pdf',
      },
      { type: 'body', metatype: CreateReferralDto },
    );
    expect(valid.resumeUrl).toBe('resumes/referral-rec-1/1700-cv.pdf');

    await expect(
      pipe.transform(
        {
          mandateId: '11111111-1111-4111-8111-111111111111',
          candidateEmail: 'jane@example.com',
          candidateName: 'Jane Doe',
          resumeUrl: 'offers/org-1/offer.html',
        },
        { type: 'body', metatype: CreateReferralDto },
      ),
    ).rejects.toThrow();
  });
});

import { ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { RecruiterController } from './recruiter.controller';
import { RecruiterService } from './recruiter.service';
import {
  CreateRecruiterProfileDto,
  UpdateRecruiterProfileDto,
} from './dto/recruiter-profile.dto';

describe('RecruiterController', () => {
  let controller: RecruiterController;
  let recruiterService: {
    createProfile: jest.Mock;
    updateProfile: jest.Mock;
    consumePendingResumeEval: jest.Mock;
  };

  beforeEach(async () => {
    recruiterService = {
      createProfile: jest.fn().mockResolvedValue({ id: 'rec-1' }),
      updateProfile: jest.fn().mockResolvedValue({ id: 'rec-1' }),
      consumePendingResumeEval: jest.fn().mockReturnValue(undefined),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [RecruiterController],
      providers: [
        {
          provide: RecruiterService,
          useValue: {
            getProfile: jest.fn(),
            createProfile: recruiterService.createProfile,
            updateProfile: recruiterService.updateProfile,
            consumePendingResumeEval: recruiterService.consumePendingResumeEval,
          },
        },
      ],
    }).compile();

    controller = module.get<RecruiterController>(RecruiterController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('accepts recruiter creation payload both with and without optional email under global ValidationPipe', async () => {
    const pipe = new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
    });

    const withoutEmail = await pipe.transform(
      {
        name: 'Dhruvin Mehta',
        headline: 'Software engineer',
        experienceYears: 2,
        specializations: ['Software Engineering'],
      },
      { type: 'body', metatype: CreateRecruiterProfileDto },
    );
    expect(withoutEmail.name).toBe('Dhruvin Mehta');

    const withEmail = await pipe.transform(
      {
        name: 'Dhruvin Mehta',
        email: 'dhruvin@example.com',
        experienceYears: 2,
      },
      { type: 'body', metatype: CreateRecruiterProfileDto },
    );
    expect(withEmail.email).toBe('dhruvin@example.com');

    await expect(
      pipe.transform(
        { name: 'Dhruvin Mehta', email: 'dhruvin@example.com' },
        { type: 'body', metatype: UpdateRecruiterProfileDto },
      ),
    ).rejects.toThrow();
  });

  it('passes verified token email to createProfile and uses fallback only when token has placeholder email', async () => {
    await controller.createProfile(
      {
        auth0Sub: 'auth0|1',
        email: 'token@example.com',
        emailVerified: true,
      },
      { name: 'User', email: 'spoof@example.com' },
    );
    expect(recruiterService.createProfile).toHaveBeenCalledWith(
      'auth0|1',
      'token@example.com',
      expect.any(Object),
      true,
      undefined,
    );

    await controller.createProfile(
      {
        auth0Sub: 'auth0|2',
        email: 'auth0|2@placeholder.com',
        emailVerified: false,
      },
      { name: 'User', fallbackEmail: 'session@example.com' },
    );
    expect(recruiterService.createProfile).toHaveBeenLastCalledWith(
      'auth0|2',
      'session@example.com',
      expect.any(Object),
      false,
      undefined,
    );
  });

  it('ignores client-supplied aiResumeEval and attaches server-verified evaluation instead', async () => {
    await controller.createProfile(
      {
        auth0Sub: 'auth0|forge',
        email: 'forge@example.com',
        emailVerified: true,
      },
      {
        name: 'Forger',
        aiResumeEval: { readinessScore: 100, domainFocus: 'Forged' },
      } as any,
    );

    expect(recruiterService.createProfile).toHaveBeenLastCalledWith(
      'auth0|forge',
      'forge@example.com',
      expect.objectContaining({
        name: 'Forger',
        aiResumeEval: undefined,
      }),
      true,
      undefined,
    );

    recruiterService.consumePendingResumeEval.mockReturnValueOnce({
      readinessScore: 78,
      domainFocus: 'Technical Recruiting',
    });
    await controller.updateProfile(
      { id: 'rec-1', auth0Sub: 'auth0|verified' },
      {
        name: 'Verified Scout',
        aiResumeEval: { readinessScore: 100 },
      } as any,
    );

    expect(recruiterService.updateProfile).toHaveBeenLastCalledWith(
      'rec-1',
      expect.objectContaining({
        name: 'Verified Scout',
        aiResumeEval: {
          readinessScore: 78,
          domainFocus: 'Technical Recruiting',
        },
      }),
    );

    // If client omitted aiResumeEval (e.g. clicked Remove), cached server eval is NOT attached
    recruiterService.consumePendingResumeEval.mockReturnValueOnce({
      readinessScore: 78,
    });
    await controller.createProfile(
      {
        auth0Sub: 'auth0|removed',
        email: 'removed@example.com',
        emailVerified: true,
      },
      { name: 'Removed Resume Scout' } as any,
    );
    expect(recruiterService.createProfile).toHaveBeenLastCalledWith(
      'auth0|removed',
      'removed@example.com',
      expect.objectContaining({
        name: 'Removed Resume Scout',
        aiResumeEval: undefined,
      }),
      true,
      undefined,
    );
  });
});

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
  let recruiterService: { createProfile: jest.Mock };

  beforeEach(async () => {
    recruiterService = {
      createProfile: jest.fn().mockResolvedValue({ id: 'rec-1' }),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [RecruiterController],
      providers: [
        {
          provide: RecruiterService,
          useValue: {
            getProfile: jest.fn(),
            createProfile: recruiterService.createProfile,
            updateProfile: jest.fn(),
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
    );
  });
});

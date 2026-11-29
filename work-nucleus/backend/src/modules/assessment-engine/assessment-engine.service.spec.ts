import {
  BadRequestException,
  ConflictException,
  UnauthorizedException,
} from '@nestjs/common';
import { AssessmentEngineService } from './assessment-engine.service';
import { VideoInterviewService } from './video/video-interview.service';
import {
  WebRtcSignalingService,
  computeVideoInterviewerToken,
} from './video/webrtc-signaling.service';

describe('AssessmentEngineService & Video Signaling Security', () => {
  it('blocks sendInvite and publicSelfRegister for VIDEO_INTERVIEW assessments', async () => {
    const mockPrisma: any = {
      hiringAssessment: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'assm-video-1',
          orgId: 'org-1',
          type: 'VIDEO_INTERVIEW',
        }),
      },
    };
    const service = new AssessmentEngineService(mockPrisma);

    await expect(
      service.sendInvite('assm-video-1', { candidateEmail: 'a@b.com' }, 'org-1'),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.publicSelfRegister('assm-video-1', {
        name: 'Alice',
        email: 'a@b.com',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects publicSelfRegister with ConflictException instead of returning existing accessToken on unverified email lookup', async () => {
    const mockPrisma: any = {
      hiringAssessment: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'assm-quiz-1',
          orgId: 'org-1',
          type: 'QUIZ',
        }),
      },
      candidateProfile: {
        findFirst: jest.fn().mockResolvedValue({ id: 'cand-1', email: 'victim@test.com' }),
      },
      assessmentAttempt: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'att-1',
          status: 'IN_PROGRESS',
          accessToken: 'secret-token',
        }),
      },
    };
    const service = new AssessmentEngineService(mockPrisma);

    await expect(
      service.publicSelfRegister('assm-quiz-1', {
        name: 'Attacker',
        email: 'victim@test.com',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('enforces WebRTC participant tokens and keeps interviewerSignalToken out of candidate view', async () => {
    const mockPrisma: any = {
      videoInterview: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'vid-1',
          roomName: 'qe_room_1234',
          candidateAccessToken: 'cand-secret-tok',
          scheduledAt: new Date('2026-12-01T10:00:00Z'),
          status: 'SCHEDULED',
          candidateProfile: { name: 'Alice' },
        }),
      },
    };

    const videoService = new VideoInterviewService(mockPrisma);
    const candidateView = await videoService.getByToken('cand-secret-tok');
    expect((candidateView as any).interviewerSignalToken).toBeUndefined();

    const signaling = new WebRtcSignalingService(mockPrisma);
    const validInterviewerToken = computeVideoInterviewerToken(
      'vid-1',
      'qe_room_1234',
    );

    await expect(
      signaling.sendSignal('qe_room_1234', 'candidate', 'ready', {}, 'wrong-token'),
    ).rejects.toThrow(UnauthorizedException);

    await expect(
      signaling.getSignals('qe_room_1234', 'interviewer', 0, undefined),
    ).rejects.toThrow(UnauthorizedException);

    const sent = await signaling.sendSignal(
      'qe_room_1234',
      'candidate',
      'ready',
      { name: 'Alice' },
      'cand-secret-tok',
    );
    expect(sent.ok).toBe(true);

    const received = await signaling.getSignals(
      'qe_room_1234',
      'interviewer',
      0,
      validInterviewerToken,
    );
    expect(received).toHaveLength(1);
    expect(received[0].sender).toBe('candidate');
  });
});

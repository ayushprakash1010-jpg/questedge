import {
  BadRequestException,
  ConflictException,
  UnauthorizedException,
} from '@nestjs/common';
import { AssessmentEngineService } from './assessment-engine.service';
import { QuizService } from './quiz/quiz.service';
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

    // Simulate a second attempt (rejoin with new sessionId + reset) after prior session signals and bye
    await signaling.sendSignal(
      'qe_room_1234',
      'candidate',
      'ready',
      { name: 'Alice', sessionId: 'cand-sess-1', reset: true },
      'cand-secret-tok',
    );
    await signaling.sendSignal(
      'qe_room_1234',
      'interviewer',
      'offer',
      { sdp: 'v=0-old', type: 'offer', sessionId: 'int-sess-1', targetSessionId: 'cand-sess-1' },
      validInterviewerToken,
    );
    await signaling.sendSignal(
      'qe_room_1234',
      'candidate',
      'chat',
      { senderName: 'Alice', text: 'Hello before refresh' },
      'cand-secret-tok',
    );
    await signaling.sendSignal(
      'qe_room_1234',
      'candidate',
      'bye',
      { sessionId: 'cand-sess-1' },
      'cand-secret-tok',
    );
    // Candidate rejoins with fresh sessionId -> stale session signals/bye cleared, chat preserved
    const rejoin = await signaling.sendSignal(
      'qe_room_1234',
      'candidate',
      'ready',
      { name: 'Alice', sessionId: 'cand-sess-2', reset: true },
      'cand-secret-tok',
    );
    expect(rejoin.ok).toBe(true);

    const interviewerInboxOnRejoin = await signaling.getSignals(
      'qe_room_1234',
      'interviewer',
      0,
      validInterviewerToken,
    );
    expect(interviewerInboxOnRejoin.map((m) => m.type)).toEqual(['chat', 'ready']);
    expect(interviewerInboxOnRejoin[1].payload.sessionId).toBe('cand-sess-2');

    // Candidate rejoining from since=0 must not see stale offers addressed to cand-sess-1
    const candidateInboxOnRejoin = await signaling.getSignals(
      'qe_room_1234',
      'candidate',
      0,
      'cand-secret-tok',
    );
    expect(candidateInboxOnRejoin.some((m) => m.type === 'offer')).toBe(false);
  });

  it('requires isActive: true and blocks public self-registration on existing authenticated accounts', async () => {
    const mockPrisma: any = {
      hiringAssessment: {
        findFirst: jest.fn().mockResolvedValueOnce(null).mockResolvedValueOnce({
          id: 'assm-quiz-1',
          orgId: 'org-1',
          type: 'QUIZ',
          isActive: true,
        }),
      },
      candidateProfile: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'cand-auth-1',
          email: 'real@example.com',
          auth0Sub: 'auth0|real-user',
        }),
      },
    };
    const service = new AssessmentEngineService(mockPrisma);

    await expect(service.getPublicAssessmentInfo('assm-inactive')).rejects.toThrow();
    expect(mockPrisma.hiringAssessment.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'assm-inactive', isActive: true },
      }),
    );

    await expect(
      service.publicSelfRegister('assm-quiz-1', {
        name: 'Impersonator',
        email: 'real@example.com',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('enforces monotonic anti-cheat counters and expiry on updateAntiCheat', async () => {
    const future = new Date(Date.now() + 60_000);
    const past = new Date(Date.now() - 60_000);
    const mockPrisma: any = {
      assessmentAttempt: {
        findFirst: jest
          .fn()
          .mockResolvedValueOnce({
            id: 'att-exp',
            status: 'IN_PROGRESS',
            expiresAt: past,
            tabSwitchCount: 2,
            fullscreenExits: 1,
          })
          .mockResolvedValueOnce({
            id: 'att-live',
            status: 'IN_PROGRESS',
            expiresAt: future,
            startedAt: new Date(),
            tabSwitchCount: 5,
            fullscreenExits: 2,
          }),
        update: jest.fn().mockResolvedValue({
          id: 'att-live',
          tabSwitchCount: 5,
          fullscreenExits: 4,
        }),
      },
    };
    const service = new AssessmentEngineService(mockPrisma);

    await expect(
      service.updateAntiCheat('tok-exp', { tabSwitchCount: 1 }),
    ).rejects.toThrow(BadRequestException);

    await service.updateAntiCheat('tok-live', {
      tabSwitchCount: 0,
      fullscreenExits: 4,
    });
    expect(mockPrisma.assessmentAttempt.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'att-live' },
        data: expect.objectContaining({
          tabSwitchCount: 5,
          fullscreenExits: 4,
        }),
      }),
    );
  });

  it('QuizService enforces expiresAt TIMED_OUT transition and masks scores when showResults is false', async () => {
    const mockTx: any = {
      hiringAssessment: { update: jest.fn() },
      assessmentResponse: { upsert: jest.fn() },
      assessmentAttempt: { update: jest.fn() },
    };
    const mockPrisma: any = {
      assessmentAttempt: {
        findFirst: jest
          .fn()
          .mockResolvedValueOnce({
            id: 'att-expired',
            assessmentId: 'assm-1',
            status: 'IN_PROGRESS',
            expiresAt: new Date(Date.now() - 10_000),
            assessment: { questions: [], totalPoints: 10 },
          })
          .mockResolvedValueOnce({
            id: 'att-hidden',
            assessmentId: 'assm-2',
            status: 'IN_PROGRESS',
            startedAt: new Date(),
            expiresAt: new Date(Date.now() + 60_000),
            assessment: {
              totalPoints: 10,
              passingPercentage: 60,
              durationMinutes: 30,
              showResults: false,
              questions: [
                {
                  id: 'q-1',
                  type: 'MCQ',
                  points: 10,
                  options: [
                    { id: 'a', text: 'Yes', isCorrect: true },
                    { id: 'b', text: 'No', isCorrect: false },
                  ],
                },
              ],
            },
          }),
        update: jest.fn().mockResolvedValue({ id: 'att-expired', status: 'TIMED_OUT' }),
      },
      $transaction: jest.fn(async (cb: any) => cb(mockTx)),
    };
    const quizService = new QuizService(mockPrisma, {} as any);

    await expect(
      quizService.submitQuiz('tok-exp', { responses: [] } as any),
    ).rejects.toThrow(/expired/i);
    expect(mockPrisma.assessmentAttempt.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'att-expired' },
        data: expect.objectContaining({ status: 'TIMED_OUT' }),
      }),
    );

    const hiddenResult = await quizService.submitQuiz('tok-hidden', {
      responses: [{ questionId: 'q-1', selectedOptions: ['a'] }],
    } as any);
    expect(hiddenResult.resultsHidden).toBe(true);
    expect(hiddenResult.score).toBeNull();
    expect(hiddenResult.percentage).toBeNull();
    expect(hiddenResult.passed).toBeNull();
  });
});

import { VideoInterviewService } from './video-interview.service';

describe('VideoInterviewService email notifications', () => {
  it('emails both candidate and interviewer when scheduling an interview', async () => {
    const prisma: any = {
      videoInterview: {
        create: jest.fn().mockResolvedValue({
          id: 'iv-1',
          roomName: 'qe_test_room',
          scheduledAt: new Date('2026-12-25T10:00:00.000Z'),
          candidateAccessToken: 'cand-tok-1',
          candidateProfile: {
            id: 'cand-1',
            name: 'Priya Nair',
            email: 'priya@example.com',
          },
          interviewer: {
            id: 'usr-1',
            name: 'Rohan',
            email: 'rohan@example.com',
          },
          pipelineStage: { id: 'stg-1', name: 'Technical Round' },
          mandate: { id: 'mnd-1', title: 'Senior Backend Engineer' },
        }),
      },
    };
    const emailService: any = {
      sendNotificationEmail: jest.fn().mockResolvedValue(undefined),
    };

    const service = new VideoInterviewService(prisma, emailService);
    await service.schedule('org-1', {
      candidateId: 'cand-1',
      interviewerId: 'usr-1',
      mandateId: 'mnd-1',
      scheduledAt: '2026-12-25T10:00:00.000Z',
    });

    expect(emailService.sendNotificationEmail).toHaveBeenCalledTimes(2);
    expect(emailService.sendNotificationEmail).toHaveBeenNthCalledWith(
      1,
      'priya@example.com',
      'Video Interview Scheduled: Senior Backend Engineer',
      expect.stringContaining('Technical Round'),
      '/interview/cand-tok-1',
    );
    expect(emailService.sendNotificationEmail).toHaveBeenNthCalledWith(
      2,
      'rohan@example.com',
      'Interview Assigned: Priya Nair — Senior Backend Engineer',
      expect.stringContaining('Priya Nair'),
      '/assessments/video/iv-1',
    );
  });

  it('emails both parties on cancellation and skips placeholder emails', async () => {
    const prisma: any = {
      videoInterview: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'iv-2',
          status: 'SCHEDULED',
          scheduledAt: new Date('2026-12-25T10:00:00.000Z'),
          candidateProfile: { name: 'Guest', email: 'guest@placeholder.com' },
          interviewer: { name: 'Rohan', email: 'rohan@example.com' },
          mandate: { title: 'Product Designer' },
        }),
        update: jest.fn().mockResolvedValue({ id: 'iv-2', status: 'CANCELLED' }),
      },
    };
    const emailService: any = {
      sendNotificationEmail: jest.fn().mockResolvedValue(undefined),
    };

    const service = new VideoInterviewService(prisma, emailService);
    await service.cancel('iv-2', 'org-1');

    expect(emailService.sendNotificationEmail).toHaveBeenCalledTimes(1);
    expect(emailService.sendNotificationEmail).toHaveBeenCalledWith(
      'rohan@example.com',
      'Interview Cancelled: Guest — Product Designer',
      expect.stringContaining('cancelled'),
    );
  });
});

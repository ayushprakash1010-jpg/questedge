import { BadRequestException } from '@nestjs/common';
import { JoiningService } from './joining.service';
import { BgvWorkers } from '../bgv/services/bgv.workers';

describe('Joining & BGV Worker Retry Propagation', () => {
  it('rethrows worker errors in JoiningService instead of swallowing failures', async () => {
    let registeredHandler: ((jobs: Array<{ data: { offerId: string } }>) => Promise<void>) | undefined;
    const mockQueue: any = {
      ensureQueue: jest.fn().mockResolvedValue(undefined),
      registerWorker: jest.fn((_name: string, fn: any) => {
        registeredHandler = fn;
        return Promise.resolve();
      }),
    };
    const joining = new JoiningService({} as any, mockQueue);
    jest
      .spyOn(joining, 'autoCreateForOffer')
      .mockRejectedValue(new Error('DB transient error'));

    await joining.onModuleInit();
    await expect(
      registeredHandler!([{ data: { offerId: 'offer-1' } }]),
    ).rejects.toThrow('DB transient error');
  });

  it('rethrows worker errors in BgvWorkers for start and poll queues', async () => {
    const handlers: Record<string, (jobs?: any[]) => Promise<void>> = {};
    const mockQueue: any = {
      ensureQueue: jest.fn().mockResolvedValue(undefined),
      scheduleCron: jest.fn().mockResolvedValue(undefined),
      registerWorker: jest.fn((name: string, fn: any) => {
        handlers[name] = fn;
        return Promise.resolve();
      }),
    };
    const mockBgv: any = {
      dispatchPendingChecks: jest.fn().mockRejectedValue(new Error('Vendor timeout')),
      pollOpenChecks: jest.fn().mockRejectedValue(new Error('Poll timeout')),
    };

    const workers = new BgvWorkers(mockQueue, mockBgv);
    await workers.onModuleInit();

    await expect(
      handlers['bgv.start']([{ data: { profileId: 'prof-1' } }]),
    ).rejects.toThrow('Vendor timeout');
    await expect(handlers['bgv.poll']()).rejects.toThrow('Poll timeout');
  });

  it('rejects arbitrary or cross-session S3 keys in submitDocument and getDocumentUrl', async () => {
    const joiningRecord = {
      id: 'join-1',
      orgId: 'org-1',
      candidateToken: 'tok-abc123',
      status: 'IN_PROGRESS',
      checklist: {
        items: [{ key: 'pan_card', owner: 'CANDIDATE', required: true }],
      },
      submissions: {
        pan_card: { fileUrl: 'resumes/victim-1/secret.pdf' },
      },
    };
    const mockPrisma: any = {
      candidateJoining: {
        findFirst: jest.fn().mockResolvedValue(joiningRecord),
        update: jest.fn().mockResolvedValue({ id: 'join-1' }),
      },
    };
    const service = new JoiningService(mockPrisma, {} as any);

    await expect(
      service.submitDocument('tok-abc123', {
        itemKey: 'pan_card',
        fileUrl: 'resumes/victim-1/secret.pdf',
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.submitDocument('tok-abc123', {
        itemKey: 'pan_card',
        fileUrl: 'joining/other-session/secret.pdf',
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.getDocumentUrl('org-1', 'join-1', 'pan_card'),
    ).rejects.toThrow(BadRequestException);

    await service.submitDocument('tok-abc123', {
      itemKey: 'pan_card',
      fileUrl: 'joining/tok-abc123/1234-pan.pdf',
    });
    expect(mockPrisma.candidateJoining.update).toHaveBeenCalled();
  });

  it('rejects cross-org or inactive buddyUserId and reportingMgrId in setBuddyAndManager', async () => {
    const mockPrisma: any = {
      candidateJoining: {
        findFirst: jest.fn().mockResolvedValue({ id: 'join-1', offer: { orgId: 'org-1' } }),
        update: jest.fn().mockResolvedValue({ id: 'join-1' }),
      },
      user: {
        findFirst: jest.fn(),
      },
    };
    const service = new JoiningService(mockPrisma, {} as any);

    mockPrisma.user.findFirst.mockResolvedValueOnce(null);
    await expect(
      service.setBuddyAndManager('org-1', 'join-1', {
        buddyUserId: 'other-org-user',
      }),
    ).rejects.toThrow(BadRequestException);
    expect(mockPrisma.candidateJoining.update).not.toHaveBeenCalled();

    mockPrisma.user.findFirst
      .mockResolvedValueOnce({ id: 'buddy-1' })
      .mockResolvedValueOnce(null);
    await expect(
      service.setBuddyAndManager('org-1', 'join-1', {
        buddyUserId: 'buddy-1',
        reportingMgrId: 'inactive-or-cross-org-mgr',
      }),
    ).rejects.toThrow(BadRequestException);
    expect(mockPrisma.candidateJoining.update).not.toHaveBeenCalled();

    mockPrisma.user.findFirst
      .mockResolvedValueOnce({ id: 'buddy-1' })
      .mockResolvedValueOnce({ id: 'mgr-1' });
    await service.setBuddyAndManager('org-1', 'join-1', {
      buddyUserId: 'buddy-1',
      reportingMgrId: 'mgr-1',
    });
    expect(mockPrisma.candidateJoining.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'join-1' },
        data: expect.objectContaining({
          buddyUserId: 'buddy-1',
          reportingMgrId: 'mgr-1',
        }),
      }),
    );
  });
});

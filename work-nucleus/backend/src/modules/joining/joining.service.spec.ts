import { BadRequestException } from '@nestjs/common';
import { prismaTable } from '../../../test/mocks/prisma-rows';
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

describe('the public joining page', () => {
  /** Every value the page must never receive contains "QZ". */
  const SECRET = /qz/i;
  const joinDate = new Date('2027-01-20T00:00:00Z');
  const panItem = { key: 'pan', label: 'PAN card', required: true, docTypes: ['application/pdf'], owner: 'CANDIDATE' };
  const record = {
    id: 'join-1',
    offerId: 'QZ-offer',
    checklistId: 'QZ-list',
    status: 'IN_PROGRESS',
    candidateToken: 'tok',
    joinDate,
    buddyUserId: 'QZ-buddy',
    reportingMgrId: 'QZ-manager',
    employerDisplayName: 'Confidential Lender',
    checklist: {
      id: 'QZ-list',
      orgId: 'QZ-org',
      name: 'QZCLIENT onboarding',
      items: [panItem, { key: 'invoice', label: 'Raise QZCLIENT invoice', owner: 'HR' }],
    },
    submissions: {
      pan: {
        status: 'SUBMITTED',
        fileUrl: 'joining/tok/QZ.pdf',
        submittedAt: '2026-12-29',
        reviewStatus: 'NEEDS_REVISION',
        reviewedAt: 'QZ',
        reviewerNotes: 'Please upload a clearer copy',
      },
      invoice: { status: 'COMPLETED', reviewerNotes: 'QZCLIENT billed' },
    },
    offer: {
      employerDisplayName: 'Confidential Lender',
      organization: { name: 'QZACCOUNT' },
      application: { candidate: { id: 'QZ-cand', name: 'Asha Rao', email: 'asha@example.com' }, mandate: null },
    },
  };
  const service = new JoiningService({ candidateJoining: prismaTable([record]) } as any, {} as any);

  it('returns only what the page shows, without the checklist items HR handles', async () => {
    const view = await service.findByToken('tok');

    expect(view).toEqual({
      id: 'join-1',
      status: 'IN_PROGRESS',
      joinDate,
      checklist: { items: [panItem] },
      submissions: {
        pan: {
          status: 'SUBMITTED',
          submittedAt: '2026-12-29',
          reviewStatus: 'NEEDS_REVISION',
          reviewerNotes: 'Please upload a clearer copy',
        },
      },
      offer: {
        organization: { name: 'Confidential Lender' },
        application: { candidate: { name: 'Asha Rao', email: 'asha@example.com' } },
      },
    });
    expect(JSON.stringify(view)).not.toMatch(SECRET);
  });

  it("stores documents by record, and accepts only this person's own folders", async () => {
    const files = {
      uploadOnboardingDoc: jest.fn(async (_file: any, id: string) => `joining/${id}/new.pdf`),
      getPresignedUrl: jest.fn(async (..._args: any[]) => 'https://files.example/pan'),
    };
    const withFiles = new JoiningService(
      {
        candidateJoining: prismaTable([{ ...record, offer: { ...record.offer, orgId: 'org-1' } }]),
      } as any,
      {} as any,
      files as any,
    );
    await withFiles.getDocumentUrl('org-1', 'join-1', 'pan');
    expect(files.getPresignedUrl).toHaveBeenCalledWith('joining/tok/QZ.pdf', undefined, 300);

    const { fileUrl } = await withFiles.uploadDocument('tok', {} as any);
    expect(fileUrl).toBe('joining/join-1/new.pdf');

    // The second is where documents were stored before
    for (const own of [fileUrl, 'joining/tok/old.pdf']) {
      await expect(
        withFiles.submitDocument('tok', { itemKey: 'pan', fileUrl: own }),
      ).resolves.toMatchObject({ id: 'join-1' });
    }
    for (const other of ['joining/join-2/new.pdf', 'joining/join-1/../join-2/new.pdf', 'joining/', '']) {
      await expect(
        withFiles.submitDocument('tok', { itemKey: 'pan', fileUrl: other }),
      ).rejects.toThrow(BadRequestException);
    }
  });

  it('returns only the status after a document is submitted', async () => {
    expect(
      await service.submitDocument('tok', { itemKey: 'pan', fileUrl: 'joining/tok/new.pdf' }),
    ).toEqual({ id: 'join-1', status: 'DOCUMENTS_PENDING' });
  });

  it('records where a document was submitted from, without showing it on the page', async () => {
    const update = jest.fn(async (_args: any) => ({ id: 'join-1', status: 'DOCUMENTS_PENDING' }));
    const table = { ...prismaTable([record]), update };
    await new JoiningService({ candidateJoining: table } as any, {} as any).submitDocument(
      'tok',
      { itemKey: 'pan', fileUrl: 'joining/tok/new.pdf' },
      { ipAddress: '203.0.113.7', userAgent: 'Firefox' },
    );
    const { submissions } = update.mock.calls[0][0].data;
    expect(submissions.pan).toMatchObject({
      submittedIp: '203.0.113.7',
      submittedUserAgent: 'Firefox',
    });

    const saved = new JoiningService(
      { candidateJoining: prismaTable([{ ...record, submissions }]) } as any,
      {} as any,
    );
    expect(JSON.stringify(await saved.findByToken('tok'))).not.toContain('203.0.113.7');
  });
});

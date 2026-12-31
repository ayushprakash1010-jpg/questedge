import { Prisma } from '@prisma/client';
import { savingClient } from '../../../test/mocks/prisma-rows';
import { CandidatePortalService } from './candidate-portal.service';
import { nameRemover } from './candidate-erasure';

const at = new Date('2026-12-01T09:00:00Z');
const PROFILE = 'profile-000000000001';
const RECORD = 'record-0000000000001';
const ORG = 'org-00000000000000001';

/** Every detail about the person that must be gone afterwards contains "QZ". */
const PRIVATE = /qz/i;

const offer = (id: string, status: string, over: Record<string, any> = {}) => ({
  id,
  orgId: ORG,
  status,
  candidateToken: `${id}-token`,
  acceptCodeHash: 'hash',
  customBody: 'Dear QZ',
  generatedDocUrl: `offers/${ORG}/${id}/v2.pdf`,
  signedDocUrl: null,
  declineReason: 'QZ family reasons',
  negotiationLog: [
    { type: 'NEGOTIATE', comment: 'QZ asked for more' },
    { type: 'ACCEPTED', by: 'candidate' },
  ],
  acceptedIp: null,
  acceptedUserAgent: null,
  docVersions: [
    { id: `${id}-doc-1`, s3Key: `offers/${ORG}/${id}/v1.pdf` },
    { id: `${id}-doc-2`, s3Key: `offers/${ORG}/${id}/v2.pdf` },
  ],
  joining: null,
  ...over,
});

function setup(changes: { offers?: any[]; recruiterProfile?: any[]; candidate?: any[] } = {}) {
  const offers = changes.offers ?? [offer('offer-accepted-00001', 'ACCEPTED')];
  const data: Record<string, any[]> = {
    candidateProfile: [
      {
        id: PROFILE,
        name: 'Asha QZRao',
        email: 'asha.qz@example.com',
        auth0Sub: 'auth0|asha',
        phone: '+91 QZ',
        currentCtc: 900000,
        expectedCtc: 1200000,
        noticePeriodDays: 30,
        currentLocation: 'QZ Pune',
        resumeUrl: `resumes/${PROFILE}/111-qz-cv.pdf`,
        resumeSummary: 'QZ',
        skills: ['QZ'],
        isActive: true,
      },
    ],
    candidate: [
      {
        id: RECORD,
        orgId: ORG,
        name: 'Asha QZRao',
        email: 'asha.qz@example.com',
        expectedCtc: 1200000,
        noticePeriodDays: 30,
        resumeUrl: `resumes/${RECORD}/222-qz-cv.pdf`,
        notes: 'QZ',
        applications: offers.map(() => ({ candidateProfileId: PROFILE })),
      },
      ...(changes.candidate ?? []),
    ],
    candidateApplication: offers.map((item, i) => ({
      id: `app-${i + 1}`,
      candidateId: RECORD,
      candidateProfileId: PROFILE,
      status: 'SELECTED',
      totalScore: 82,
      coverLetter: 'QZ letter',
      aiSummary: 'QZ',
      aiMatchSummary: 'QZ',
      selectionNotes: 'QZ',
      rejectionReason: 'QZ',
      guestResumeUrl: null,
      offer: item,
    })),
    offer: offers,
    offerDocVersion: offers.flatMap((item) =>
      item.docVersions.map((version: any) => ({ ...version, offerId: item.id })),
    ),
    recruiterProfile: changes.recruiterProfile ?? [],
    ...Object.fromEntries(
      ['selectionDecision', 'interviewFeedback', 'rewardTracking', 'auditLog'].map((m) => [m, []]),
    ),
  };
  const prisma = savingClient(data);
  const files = { deleteFiles: jest.fn(async (_files: any) => undefined) };
  const service = new CandidatePortalService(prisma, {} as any, {} as any);
  (service as any).fileCleanup = files;
  const erase = async () => {
    await service.eraseCandidateData(PROFILE, true);
    return files.deleteFiles.mock.calls[0][0];
  };
  return { data, prisma, files, erase };
}

describe('deleting a candidate account', () => {
  it('clears pay, notice period, cover letters and every note, and keeps outcomes and scores', async () => {
    const { data, erase } = setup();
    data.interviewFeedback = [
      { id: 'fb-1', applicationId: 'app-1', overallScore: 4, qualitativeNotes: 'QZ', strengths: 'QZ', concerns: 'QZ' },
    ];
    data.selectionDecision = [
      { id: 'dec-1', applicationId: 'app-1', decision: 'SELECTED', offerCtc: 1500000, decisionNotes: 'QZ', communicationDraft: { body: 'Dear QZ' } },
    ];
    data.videoInterview = [{ id: 'vid-1', applicationId: 'app-1', candidateId: PROFILE, score: 7, notes: 'QZ', strengths: 'QZ', weaknesses: 'QZ' }];
    await erase();

    expect(data.candidateProfile[0]).toMatchObject({
      name: 'Deleted Candidate',
      auth0Sub: null,
      phone: null,
      currentCtc: null,
      expectedCtc: null,
      noticePeriodDays: null,
      currentLocation: null,
      resumeUrl: null,
      isActive: false,
    });
    expect(data.candidate[0]).toMatchObject({
      name: 'Deleted Candidate',
      email: `erased-${RECORD}@deleted.questedge.local`,
      expectedCtc: null,
      noticePeriodDays: null,
      resumeUrl: null,
      notes: null,
    });
    expect(data.candidateApplication[0]).toMatchObject({
      status: 'SELECTED',
      totalScore: 82,
      coverLetter: null,
      selectionNotes: null,
      rejectionReason: null,
    });
    expect(data.interviewFeedback[0]).toMatchObject({ overallScore: 4, qualitativeNotes: null });
    expect(data.selectionDecision[0]).toMatchObject({
      decision: 'SELECTED',
      offerCtc: 1500000,
      decisionNotes: null,
      communicationDraft: Prisma.DbNull,
    });
    expect(data.videoInterview[0]).toMatchObject({ score: 7, notes: null });
    const { offer: _offer, ...application } = data.candidateApplication[0];
    expect(
      JSON.stringify([data.candidateProfile, data.candidate[0].name, application, data.videoInterview]),
    ).not.toMatch(PRIVATE);
  });

  it('keeps the accepted letter and proof of acceptance, and deletes earlier versions', async () => {
    const { data, erase } = setup({
      offers: [
        offer('offer-accepted-00001', 'ACCEPTED', {
          acceptedIp: '203.0.113.9',
          signedDocUrl: `offers/${ORG}/offer-accepted-00001/v2-signed.pdf`,
        }),
      ],
    });
    data.eSignRequest = [{ id: 'sign-1', offerId: 'offer-accepted-00001', status: 'SIGNED', signerEmail: 'asha@example.com' }];
    const { keys, folders } = await erase();

    expect(data.offer[0]).toMatchObject({
      status: 'ACCEPTED',
      customBody: 'Dear QZ',
      generatedDocUrl: `offers/${ORG}/offer-accepted-00001/v2.pdf`,
      signedDocUrl: `offers/${ORG}/offer-accepted-00001/v2-signed.pdf`,
      acceptedIp: '203.0.113.9',
      candidateToken: null,
      declineReason: null,
      negotiationLog: [{ type: 'ACCEPTED', by: 'candidate' }],
    });
    expect(data.eSignRequest[0]).toMatchObject({ status: 'SIGNED', signerEmail: 'asha@example.com' });
    expect(data.offerDocVersion.map(({ id }) => id)).toEqual(['offer-accepted-00001-doc-2']);
    expect(keys).toContain(`offers/${ORG}/offer-accepted-00001/v1.pdf`);
    expect(keys).not.toContain(`offers/${ORG}/offer-accepted-00001/v2.pdf`);
    // Emptying the folder would delete the contract
    expect(folders.some((folder: string) => folder.startsWith('offers/'))).toBe(false);
  });

  it.each([
    ['SENT', 'REVOKED'],
    ['DECLINED', 'DECLINED'],
  ])('deletes the letter of an offer that is %s', async (status, after) => {
    const { data, erase } = setup({ offers: [offer('offer-open-0000000001', status)] });
    data.eSignRequest = [
      { id: 'sign-1', offerId: 'offer-open-0000000001', status: 'SENT', signerEmail: 'asha.qz@example.com', signerPhone: 'QZ', webhookEvents: ['QZ'] },
    ];
    const { keys, folders } = await erase();

    expect(data.offer[0]).toMatchObject({
      status: after,
      candidateToken: null,
      customBody: null,
      generatedDocUrl: null,
      declineReason: null,
      negotiationLog: [],
    });
    expect(data.offerDocVersion).toEqual([]);
    expect(data.eSignRequest[0].status).toBe('EXPIRED');
    expect(JSON.stringify(data.eSignRequest)).not.toMatch(PRIVATE);
    expect(keys).toEqual(
      expect.arrayContaining([
        `offers/${ORG}/offer-open-0000000001/v1.pdf`,
        `offers/${ORG}/offer-open-0000000001/v2.pdf`,
      ]),
    );
    expect(folders).toContain(`offers/${ORG}/offer-open-0000000001/`);
  });

  it('deletes identity papers from joining, in both places they can be stored', async () => {
    const token = 't'.repeat(48);
    const joining = {
      id: 'joining-000000000001',
      candidateToken: token,
      submissions: {
        pan_card: {
          status: 'SUBMITTED',
          submittedAt: '2026-12-02',
          reviewStatus: 'APPROVED',
          fileUrl: `joining/${token.slice(0, 32)}/123-qz-pan.pdf`,
          submittedIp: 'QZ',
          note: 'QZ',
        },
      },
    };
    const { data, erase } = setup({ offers: [offer('offer-accepted-00001', 'ACCEPTED', { joining })] });
    data.candidateJoining = [joining];
    const { keys, folders } = await erase();

    expect(data.candidateJoining[0].submissions).toEqual({
      pan_card: { status: 'SUBMITTED', submittedAt: '2026-12-02', reviewStatus: 'APPROVED' },
    });
    expect(data.candidateJoining[0].candidateToken).not.toBe(token);
    expect(keys).toContain(`joining/${token.slice(0, 32)}/123-qz-pan.pdf`);
    expect(folders).toEqual(
      expect.arrayContaining(['joining/joining-000000000001/', `joining/${token.slice(0, 32)}/`]),
    );
  });

  it('empties background checks and stops unfinished ones, keeping result, cost and consent date', async () => {
    const { data, erase } = setup();
    const check = { profileId: 'bgv-1', request: { pan: 'QZ' }, response: { name: 'QZ' }, reportUrl: 'https://vendor.example/qz', failureReason: 'QZ', vendorRefId: 'QZ' };
    data.bgvProfile = [
      { id: 'bgv-1', offerId: 'offer-accepted-00001', candidateId: 'other', status: 'IN_PROGRESS', consentedAt: at, consentToken: 'QZ', consentSignedName: 'QZ', consentIp: 'QZ', finalReportUrl: 'QZ', aiSummary: { text: 'QZ' }, totalCost: 500 },
      { id: 'bgv-2', offerId: 'another-offer', candidateId: 'another-person', status: 'IN_PROGRESS', consentSignedName: 'Meera' },
    ];
    data.bgvCheck = [
      { ...check, id: 'check-1', status: 'CLEAR', cost: 250 },
      { ...check, id: 'check-2', status: 'QUEUED', cost: 250 },
      { ...check, id: 'check-3', profileId: 'bgv-2', status: 'QUEUED' },
    ];
    data.supportTicket = [
      { id: 't-1', category: 'BGV_DISCREPANCY', tags: ['bgv', 'profile:bgv-1'], description: 'QZ on the PAN' },
      { id: 't-2', category: 'BGV_DISCREPANCY', tags: ['bgv', 'profile:bgv-2'], description: 'Meera on the PAN' },
    ];
    await erase();

    expect(data.bgvProfile[0]).toMatchObject({ status: 'CANCELLED', consentedAt: at, totalCost: 500 });
    expect(data.bgvCheck.map(({ status, cost }) => [status, cost])).toEqual([
      ['CLEAR', 250],
      ['CANCELLED', 250],
      ['QUEUED', undefined],
    ]);
    expect(
      JSON.stringify([data.bgvProfile[0], data.bgvCheck.slice(0, 2), data.supportTicket[0]]),
    ).not.toMatch(PRIVATE);
    // Someone else's records are untouched
    expect(data.bgvProfile[1]).toMatchObject({ status: 'IN_PROGRESS', consentSignedName: 'Meera' });
    expect(data.bgvCheck[2].vendorRefId).toBe('QZ');
    expect(data.supportTicket[1].description).toBe('Meera on the PAN');
  });

  it("leaves referral rewards alone and takes the name out of other people's alerts", async () => {
    const { data, erase } = setup();
    const reward = { id: 'rew-1', referralId: 'ref-1', status: 'PAID', rewardAmount: 50000, notes: 'Paid' };
    data.rewardTracking = [{ ...reward }];
    data.referral = [
      { id: 'ref-1', candidateProfileId: PROFILE, status: 'HIRED', recruiterNote: 'QZ', aiSummary: 'QZ', aiMatchSummary: 'QZ' },
    ];
    data.notification = [
      { id: 'n-1', entityId: 'ref-1', title: 'Hired', body: 'Asha QZRao was hired' },
      { id: 'n-2', entityId: 'ref-1', title: 'Paid', body: 'Your reward was paid' },
      { id: 'n-3', entityId: 'ref-9', title: 'Hired', body: 'Asha QZRao of another role' },
    ];
    await erase();

    expect(data.rewardTracking).toEqual([reward]);
    expect(data.referral[0]).toMatchObject({ status: 'HIRED', recruiterNote: null, aiSummary: null });
    expect(data.notification.map(({ body }) => body)).toEqual([
      'Deleted Candidate was hired',
      'Your reward was paid',
      'Asha QZRao of another role',
    ]);
  });

  it('keeps files somebody else still uses', async () => {
    const shared = `resumes/${PROFILE}/111-qz-cv.pdf`;
    const { data, erase } = setup({
      // They are also a scout, with the same résumé on that profile
      recruiterProfile: [{ id: 'scout-1', resumeUrl: shared }],
      candidate: [{ id: 'someone-else', name: 'Meera', resumeUrl: 'resumes/someone-else/cv.pdf' }],
    });
    // Staff typed another person's file on this record
    data.candidate[0].resumeUrl = 'resumes/someone-else/cv.pdf';
    const { keys, folders, keep } = await erase();

    expect(keys).not.toContain(shared);
    expect(keep).toEqual([shared]);
    expect(keys).not.toContain('resumes/someone-else/cv.pdf');
    expect(folders).toEqual([`resumes/${PROFILE}/`, `resumes/${RECORD}/`]);
    expect(data.candidate[1]).toMatchObject({ name: 'Meera', resumeUrl: 'resumes/someone-else/cv.pdf' });
  });

  it('saves everything at once, and deletes no file if that fails', async () => {
    const { prisma, files, erase } = setup();
    prisma.offer.updateMany.mockRejectedValueOnce(new Error('database went away'));

    await expect(erase()).rejects.toThrow('database went away');

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(files.deleteFiles).not.toHaveBeenCalled();
  });
});

describe('nameRemover', () => {
  it('replaces whole names in any case, the longest first', () => {
    const remove = nameRemover(['Ann', 'Ann Lee', ' ', 'A']);
    expect(remove('ann lee joined. Annual plan for Ann.')).toBe(
      'Deleted Candidate joined. Annual plan for Deleted Candidate.',
    );
  });

  it('treats a name as text, not as a pattern', () => {
    expect(nameRemover(['R. (Ravi) K*'])('R. (Ravi) K* applied, Rx did not')).toBe(
      'Deleted Candidate applied, Rx did not',
    );
    expect(nameRemover([])('Nothing to replace')).toBe('Nothing to replace');
  });
});

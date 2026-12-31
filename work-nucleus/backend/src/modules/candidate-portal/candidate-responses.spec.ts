import { prismaClient, prismaTable, savingTable } from '../../../test/mocks/prisma-rows';
import { CandidatePortalService } from './candidate-portal.service';

/** Every value a candidate must never receive contains "QZ". */
const SECRET = /qz/i;

const at = new Date('2026-12-01T09:00:00Z');
const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
const mandate = {
  id: 'job-1',
  orgId: 'org-1',
  title: 'Area Manager',
  status: 'ACTIVE',
  location: 'Pune',
  workModel: 'HYBRID',
  acceptsDirectApply: true,
  internalRefCode: 'QZ-REF',
  internalNotes: 'QZ-NOTES',
  hideClientIdentity: true,
  displayCompanyName: 'Confidential Lender',
  organization: { id: 'org-1', name: 'QZACCOUNT' },
  clientCompany: { id: 'client-1', name: 'QZCLIENT' },
  partnerAgency: { name: 'QZAGENCY' },
};
const shownMandate = expect.objectContaining({
  id: 'job-1',
  title: 'Area Manager',
  location: 'Pune',
  workModel: 'HYBRID',
  organization: expect.objectContaining({ name: 'Confidential Lender' }),
});
const ai = { aiSummary: 'QZ', aiMatchScore: 'QZ', aiMatchSummary: 'QZCLIENT fit is low' };

const applicationRow = {
  id: 'app-1',
  status: 'REJECTED',
  appliedAt: at,
  mandateId: 'job-1',
  coverLetter: 'I would like to join',
  candidateProfileId: 'profile-1',
  referralId: null,
  candidateId: 'QZ-candidate',
  hiringPlanId: 'QZ-plan',
  currentStageId: 'QZ-stage',
  selectionNotes: 'QZCLIENT liked them',
  rejectionReason: 'QZCLIENT wants someone cheaper',
  totalScore: 'QZ',
  ...ai,
  decision: { decision: 'REJECTED', decisionNotes: 'QZ', decidedById: 'QZ-user' },
  // Made before the job was renamed for publishing
  hiringPlan: {
    id: 'plan-1',
    title: 'QZCLIENT Area Manager',
    designation: 'QZCLIENT Area Manager',
    department: 'Sales',
    notes: 'QZ',
    organization: { id: 'org-1', name: 'QZACCOUNT' },
  },
  mandate,
};
const recruiter = {
  id: 'scout-1',
  name: 'Meera Iyer',
  headline: 'Finance hiring',
  isVerified: true,
  email: 'qz-scout@example.com',
};
const referralRow = {
  id: 'ref-1',
  status: 'INTERVIEW',
  mandateId: 'job-1',
  createdAt: at,
  updatedAt: at,
  candidateProfileId: 'profile-1',
  recruiterId: 'QZ-scout',
  recruiterNote: 'You would be a great fit',
  consentToken: 'QZ-token',
  bypassRiskScore: 'QZ',
  candidateReportedHire: 'QZ',
  ...ai,
  mandate,
  recruiter,
};
const consentRow = {
  id: 'consent-1',
  status: 'PENDING',
  consentToken: 'consent-token',
  requestedAt: at,
  expiresAt,
  candidateProfileId: 'profile-1',
  ipAddress: 'QZ-ip',
  referral: referralRow,
};

const service = new CandidatePortalService(
  prismaClient({
    candidateProfile: prismaTable([
      {
        id: 'profile-1',
        name: 'Asha Rao',
        email: 'asha@example.com',
        applications: [applicationRow],
        referrals: [referralRow],
        consents: [consentRow],
        savedJobs: [],
      },
    ]),
    candidateApplication: savingTable([applicationRow]),
    referral: prismaTable([referralRow]),
    candidateConsent: prismaTable([consentRow]),
    mandate: prismaTable([mandate, { ...mandate, id: 'job-2' }]),
    hiringPlan: prismaTable([{ id: 'QZ-plan', orgId: 'org-1', notes: '[MANDATE_PIPELINE:job-2]' }]),
    pipelineStage: prismaTable([{ id: 'QZ-stage', mandateId: 'job-2' }]),
  }),
  {} as any,
  {} as any,
);

describe('what the candidate portal returns', () => {
  it('lists applications and referrals without HR notes, scores or risk flags', async () => {
    const result = await service.getMyApplications('profile-1', true);

    expect(result.applications).toEqual([
      {
        id: 'app-1',
        status: 'REJECTED',
        appliedAt: at,
        mandateId: 'job-1',
        coverLetter: 'I would like to join',
        // The job says it all. A plan's own title is internal here
        hiringPlan: null,
        mandate: shownMandate,
        offer: null,
      },
    ]);
    expect(result.referrals).toEqual([
      {
        id: 'ref-1',
        status: 'INTERVIEW',
        mandateId: 'job-1',
        createdAt: at,
        updatedAt: at,
        mandate: shownMandate,
        recruiter: { name: 'Meera Iyer' },
        offer: null,
      },
    ]);
    expect(JSON.stringify(result)).not.toMatch(SECRET);
  });

  it('lists pending consents with what the candidate needs to answer them', async () => {
    const consents = await service.getPendingConsents('profile-1', true);

    expect(consents).toEqual([
      {
        id: 'consent-1',
        status: 'PENDING',
        consentToken: 'consent-token',
        requestedAt: at,
        expiresAt,
        referral: {
          id: 'ref-1',
          recruiterNote: 'You would be a great fit',
          mandate: shownMandate,
          recruiter: { id: 'scout-1', name: 'Meera Iyer', headline: 'Finance hiring', isVerified: true },
        },
      },
    ]);
    expect(JSON.stringify(consents)).not.toMatch(SECRET);
  });

  it('shows only the consent page details to anyone who opens the link', async () => {
    const preview = await service.previewConsent('consent-token');

    expect(preview).toEqual({
      id: 'consent-1',
      status: 'PENDING',
      expiresAt,
      referral: {
        recruiterNote: 'You would be a great fit',
        mandate: shownMandate,
        recruiter: { name: 'Meera Iyer', headline: 'Finance hiring', isVerified: true },
      },
    });
    expect(JSON.stringify(preview)).not.toMatch(SECRET);
  });

  it('returns only the application details after a direct application', async () => {
    const created = await service.applyDirectly('profile-1', 'job-2', { coverLetter: 'Hello' });

    expect(created).toEqual({
      id: expect.any(String),
      status: 'ACTIVE',
      mandateId: 'job-2',
      coverLetter: 'Hello',
    });
  });

  it('exports personal data with the job title candidates see, and no HR fields', async () => {
    const result = await service.exportCandidateData('profile-1', true);

    expect(result.applications).toEqual([
      {
        id: 'app-1',
        status: 'REJECTED',
        appliedAt: at,
        hiringPlan: {
          id: 'plan-1',
          title: 'Area Manager',
          designation: 'Area Manager',
          department: 'Sales',
          organization: { id: '', name: 'Confidential Lender' },
        },
      },
    ]);
    expect(result.referrals[0]).toMatchObject({ recruiterNote: 'You would be a great fit' });
    expect(JSON.stringify(result)).not.toMatch(SECRET);
  });
});

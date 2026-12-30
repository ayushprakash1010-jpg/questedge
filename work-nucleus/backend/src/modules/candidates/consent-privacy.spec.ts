import { ConsentStatus, ReferralStatus } from '@prisma/client';
import { matchesWhere, prismaClient, prismaTable } from '../../../test/mocks/prisma-rows';
import {
  anonymousCandidate,
  CONSENTED_REFERRAL_WHERE,
  hasCandidateConsent,
} from '../../common/candidate-consent';
import { AiMatchingService } from '../ai-matching/ai-matching.service';
import { AnalyticsService } from '../analytics/analytics.service';
import { CandidatePortalService } from '../candidate-portal/candidate-portal.service';
import { HireDetectionService } from '../hire-detection/hire-detection.service';
import { MandatesService } from '../mandates/mandates.service';
import { NotificationsService } from '../notifications/notifications.service';
import { CandidatesService } from './candidates.service';

/**
 * The rule: until a referred candidate accepts, the hiring company can read what they do, but not
 * who they are, on any screen. The candidate here is made up.
 */
const PERSON = /zara|quill|90000|secret/i;

type State = [status: ReferralStatus, consent: ConsentStatus | null];

const HIDDEN: State[] = [
  ['PENDING_CONSENT', 'PENDING'],
  ['CONSENT_REQUESTED', 'PENDING'],
  ['PENDING_CONSENT', null],
  ['CANDIDATE_DECLINED', 'DECLINED'],
  ['WITHDRAWN', 'EXPIRED'],
  // Turned down by the company, or moved on, without the candidate ever accepting
  ['REJECTED', 'PENDING'],
  ['REJECTED', null],
  ['ACTIVATED', 'EXPIRED'],
];
const VISIBLE: State[] = [
  ['ACTIVATED', 'ACCEPTED'],
  ['REJECTED', 'ACCEPTED'],
  // Older referrals have no consent row, but only got this far by being accepted
  ['SHORTLISTED', null],
];

function setup([status, consentStatus]: State) {
  const at = new Date(Date.now() - 60_000);
  const mandate = {
    id: 'mandate-1',
    orgId: 'org-1',
    title: 'Backend Engineer',
    status: 'ACTIVE',
    numberOfOpenings: 1,
    createdAt: at,
    updatedAt: at,
  };
  const candidateProfile = {
    id: 'profile-secret',
    auth0Sub: 'auth0|secret',
    name: 'Zara Quill',
    email: 'zara@example.com',
    phone: '+91 90000 12345',
    resumeUrl: 'resumes/secret/cv.pdf',
    linkedinUrl: 'https://linkedin.com/in/zara',
    headline: 'Payments engineer',
    currentDesignation: 'Senior Engineer',
    currentCompany: 'Quill Systems',
    experienceYears: 6,
    skills: ['Go'],
  };
  const referral = {
    id: 'ref-1',
    mandateId: 'mandate-1',
    recruiterId: 'rec-1',
    candidateProfileId: 'profile-secret',
    status,
    recruiterNote: 'Zara led payments at Quill',
    aiSummary: 'Zara is a strong match',
    aiMatchSummary: 'Zara knows Go',
    aiMatchScore: 91,
    createdAt: at,
    updatedAt: at,
    mandate,
    candidateProfile,
    recruiter: { id: 'rec-1', name: 'Scout One', email: 'scout@example.com' },
    consent: consentStatus && { status: consentStatus, requestedAt: at, respondedAt: at },
  };
  const flag = {
    id: 'flag-1',
    orgId: 'org-1',
    mandateId: 'mandate-1',
    referralId: 'ref-1',
    description: 'No decision about Zara Quill',
    signals: [{ type: 'STALE', description: 'Zara Quill has waited 30 days' }],
    createdAt: at,
    referral,
  };
  const prisma = prismaClient({
    mandate: prismaTable([mandate]),
    referral: prismaTable([referral]),
    candidateProfile: prismaTable([candidateProfile]),
    hireBypassFlag: prismaTable([flag]),
    // Saved when the scout referred them, by a version that put the name in the text
    notification: prismaTable([
      {
        id: 'note-1',
        orgId: 'org-1',
        userId: 'user-1',
        type: 'REFERRAL_SUBMITTED',
        title: 'New Candidate Referral',
        body: 'Scout One referred Zara Quill for Backend Engineer.',
        entityType: 'REFERRAL',
        entityId: 'ref-other',
        createdAt: at,
      },
    ]),
  });
  return {
    prisma,
    mandates: new MandatesService(prisma, {} as any, {} as any, {} as any, {} as any),
    candidates: new CandidatesService(prisma),
    portal: new CandidatePortalService(prisma, {} as any, {} as any),
  };
}

const user = { id: 'user-1', orgId: 'org-1', userType: 'COMPANY_USER', role: 'VIEWER' };

const SCREENS: [string, (state: State) => Promise<unknown>][] = [
  ['referral inbox', (s) => setup(s).mandates.getMandateReferrals('org-1', 'mandate-1')],
  ['candidates list', (s) => setup(s).candidates.findAll('org-1', {} as any)],
  ['notifications', (s) => new NotificationsService(setup(s).prisma, {} as any).findAll(user)],
  [
    'dashboard',
    (s) =>
      new AnalyticsService(setup(s).prisma, { get: () => undefined } as any).getOverview('org-1'),
  ],
  [
    'hire alerts',
    (s) =>
      new HireDetectionService(setup(s).prisma, {} as any, {} as any).getBypassFlags({
        orgId: 'org-1',
        forCompany: true,
      }),
  ],
];

describe('candidate consent', () => {
  it('is the same rule in code and in database filters, for every combination', () => {
    for (const status of Object.values(ReferralStatus)) {
      for (const consent of [null, ...Object.values(ConsentStatus)]) {
        const referral = { status, consent: consent && { status: consent } };
        expect([status, consent, matchesWhere(referral, CONSENTED_REFERRAL_WHERE)]).toEqual([
          status,
          consent,
          hasCandidateConsent(referral),
        ]);
      }
    }
  });

  describe.each(HIDDEN)('while a referral is %s with consent %s', (...state) => {
    it.each(SCREENS)('the %s does not say who it is', async (_name, load) => {
      expect(JSON.stringify(await load(state))).not.toMatch(PERSON);
    });

    it('the resume cannot be downloaded', async () => {
      await expect(
        setup(state).portal.getCandidateResumeKeyWithAuth(user, 'profile-secret'),
      ).rejects.toThrow();
    });

    it('a search cannot confirm the name', async () => {
      const { data } = await setup(state).candidates.findAll('org-1', { q: 'zara' } as any);
      expect(data).toEqual([]);
    });

    it('the person is not copied into the company\'s own candidates', async () => {
      const { mandates, prisma } = setup(state);
      jest
        .spyOn(mandates as any, 'ensureMandatePipelineSetup')
        .mockResolvedValue({ backingPlanId: 'plan-1', stages: [{ id: 'stage-1', name: 'Sourced' }] });

      expect(JSON.stringify(await mandates.getPipeline('org-1', 'mandate-1'))).not.toMatch(PERSON);
      expect(prisma.candidate.create).not.toHaveBeenCalled();
    });

    it('company staff cannot start an AI match, which would describe the person', async () => {
      const service = new AiMatchingService(setup(state).prisma, { get: () => undefined } as any);
      await expect(service.syncReferralMatchScore('ref-1', user as any)).rejects.toThrow(
        'has not accepted',
      );
    });
  });

  describe.each(VISIBLE)('once a referral is %s with consent %s', (...state) => {
    it.each(SCREENS)('the %s names the person', async (_name, load) => {
      expect(JSON.stringify(await load(state))).toContain('Zara Quill');
    });

    it('the resume can be downloaded and a search finds them', async () => {
      const { portal, candidates } = setup(state);
      expect(await portal.getCandidateResumeKeyWithAuth(user, 'profile-secret')).toEqual({
        resumeKey: 'resumes/secret/cv.pdf',
        candidateName: 'Zara Quill',
      });
      expect((await candidates.findAll('org-1', { q: 'zara' } as any)).data).toHaveLength(1);
    });
  });

  it('still shows the company what a waiting candidate does', async () => {
    const waiting: State = ['PENDING_CONSENT', 'PENDING'];
    const work = {
      headline: 'Payments engineer',
      experienceYears: 6,
      skills: ['Go'],
      name: null,
      email: null,
      phone: null,
      resumeUrl: null,
    };

    const [referral] = await setup(waiting).mandates.getMandateReferrals('org-1', 'mandate-1');
    expect(referral).toMatchObject({
      id: 'ref-1',
      isCandidateHidden: true,
      consent: { status: 'PENDING' },
      candidateProfile: { ...work, currentDesignation: 'Senior Engineer' },
    });

    const { data } = await setup(waiting).candidates.findAll('org-1', {} as any);
    expect(data[0]).toMatchObject({
      id: 'ref-1',
      isCandidateHidden: true,
      consentStatus: 'PENDING',
      currentRole: 'Senior Engineer',
      name: null,
      email: null,
      phone: null,
      resumeUrl: null,
    });
  });

  it('counts an application made from a referral only when that referral was accepted', async () => {
    const { prisma, portal } = setup(['CANDIDATE_DECLINED', 'DECLINED']);
    const application = {
      candidateProfileId: 'profile-secret',
      mandate: { orgId: 'org-1' },
      hiringPlan: { orgId: 'org-1' },
    };
    const download = () => portal.getCandidateResumeKeyWithAuth(user, 'profile-secret');

    prisma.candidateApplication = prismaTable([{ ...application, referralId: 'ref-1' }]);
    await expect(download()).rejects.toThrow();

    prisma.candidateApplication = prismaTable([{ ...application, referralId: null }]);
    expect((await download()).resumeKey).toBe('resumes/secret/cv.pdf');
  });

  it.each([
    ['an email address', 'Engineer, zara@example.com'],
    ['a phone number', 'Call +91 90000 12345'],
    ['a profile link', 'linkedin.com/in/someone'],
    ['part of the name', 'Quill, payments engineer'],
  ])('drops a headline with %s', (_what, headline) => {
    expect(anonymousCandidate({ name: 'Zara Quill', headline }).headline).toBeNull();
  });
});

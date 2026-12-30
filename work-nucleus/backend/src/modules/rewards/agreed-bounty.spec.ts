import { prismaClient, prismaTable } from '../../../test/mocks/prisma-rows';
import { CandidatePortalService } from '../candidate-portal/candidate-portal.service';
import { HireDetectionService } from '../hire-detection/hire-detection.service';
import { MandatesService } from '../mandates/mandates.service';
import { OfferESignService } from '../offers/services/offer-esign.service';
import { RewardsService } from './rewards.service';

/**
 * The rule: whichever way a referral ends in a payout, the scout gets the bounty that was on the
 * role when they made the referral, even if the company has edited the role since.
 */
function setup(agreed: object) {
  const mandate = {
    id: 'mandate-1',
    orgId: 'org-1',
    title: 'Backend Engineer',
    status: 'ACTIVE',
    numberOfOpenings: 5,
    // Cut after the referral was made
    referralRewardAmount: 100,
    referralRewardType: 'FIXED',
    currency: 'USD',
  };
  const recruiter = { id: 'rec-1', name: 'Scout One', email: 'scout@example.com', auth0Sub: null };
  const candidateProfile = { id: 'cand-1', name: 'Asha Rao', email: 'asha@example.com', applications: [] };
  const referral = (status: string): any => ({
    id: 'ref-1',
    mandateId: 'mandate-1',
    recruiterId: 'rec-1',
    candidateProfileId: 'cand-1',
    status,
    mandate,
    recruiter,
    candidateProfile,
    consent: { status: 'ACCEPTED' },
    updatedAt: new Date(),
    ...agreed,
  });
  const rewards = { ...prismaTable([]), upsert: jest.fn(async ({ create }: any) => create) };
  const client = (status: string, tables: object = {}) =>
    prismaClient({
      mandate: prismaTable([mandate]),
      referral: prismaTable([referral(status)]),
      rewardTracking: rewards,
      ...tables,
    });
  const email = { sendReferralStatusUpdate: jest.fn(async () => true) } as any;
  const notifications = { create: jest.fn(async () => ({})) } as any;

  const paths: Record<string, () => Promise<unknown>> = {
    'the candidate accepts': () =>
      new CandidatePortalService(
        client('PENDING_CONSENT', {
          candidateConsent: prismaTable([
            {
              id: 'consent-1',
              consentToken: 'tok',
              referralId: 'ref-1',
              status: 'PENDING',
              expiresAt: new Date(Date.now() + 60_000),
              referral: referral('PENDING_CONSENT'),
            },
          ]),
        }),
        { evaluateReferralFit: jest.fn(async () => undefined) } as any,
        notifications,
        email,
      ).respondToConsent('tok', true, '203.0.113.7'),
    'the company marks them hired': () =>
      new MandatesService(
        client('ACTIVATED'),
        email,
        notifications,
        {} as any,
        {} as any,
      ).updateReferralStatus('org-1', 'mandate-1', 'ref-1', 'HIRED'),
    'the company confirms the hire': () =>
      new HireDetectionService(client('SELECTED'), email, notifications).confirmReferralStatus(
        'org-1',
        'mandate-1',
        'ref-1',
        'HIRED',
      ),
    'the offer is accepted': () =>
      (
        new OfferESignService(
          client('SELECTED', {
            offer: {
              ...prismaTable([
                {
                  id: 'offer-1',
                  compensation: null,
                  application: {
                    id: 'app-1',
                    referralId: 'ref-1',
                    status: 'ACTIVE',
                    candidate: { name: 'Asha Rao' },
                  },
                },
              ]),
              updateMany: jest.fn(async () => ({ count: 1 })),
            },
          }),
          {} as any,
          {} as any,
          {} as any,
          { enqueue: jest.fn() } as any,
          {} as any,
        ) as any
      ).finalizeAcceptedOffer(
        { id: 'offer-1', orgId: 'org-1', application: { candidateId: 'cand-1' } },
        new Date(),
      ),
    'the reward is triggered': () =>
      new RewardsService(client('HIRED')).triggerRewardEligibility('ref-1'),
    'a missing reward is repaired': () => new RewardsService(client('HIRED')).fixMissingRewards(),
  };
  const paid = () => {
    const { create, upsert } = rewards;
    const { rewardAmount, currency } =
      create.mock.calls[0]?.[0].data ?? upsert.mock.calls[0][0].create;
    return [Number(rewardAmount), currency];
  };
  return { paths, paid };
}

const AGREED = { agreedRewardAmount: 50000, agreedRewardType: 'FIXED', agreedCurrency: 'INR' };
const OLDER = { agreedRewardAmount: null, agreedRewardType: null, agreedCurrency: null };

describe.each(Object.keys(setup({}).paths))('the bounty when %s', (path) => {
  it('is the one agreed at referral time', async () => {
    const { paths, paid } = setup(AGREED);
    await paths[path]();
    expect(paid()).toEqual([50000, 'INR']);
  });

  it("is the role's current one for a referral made before terms were saved", async () => {
    const { paths, paid } = setup(OLDER);
    await paths[path]();
    expect(paid()).toEqual([100, 'USD']);
  });
});

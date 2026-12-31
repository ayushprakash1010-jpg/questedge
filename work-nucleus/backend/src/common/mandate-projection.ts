import { Prisma } from '@prisma/client';
import { MANDATE_PUBLIC_EMPLOYER_SELECT } from './organization-profile';

/**
 * Candidate-safe mandate projection shared across candidate job discovery,
 * saved jobs, AI recommendations, and referral consent endpoints.
 *
 * Referral bounty details (`referralRewardAmount`, `referralRewardType`),
 * recruiter attribution windows (`ownershipPeriodDays`, `participationType`),
 * internal hiring-manager contacts (`hiringManagerPhone`), internal agency/client
 * metadata (`internalRefCode`, `internalNotes`, `contact*`), and pipeline/scout
 * counts must NEVER be exposed on candidate-facing routes.
 *
 * Always pass queried mandates through `sanitizeMandateEmployer` before returning.
 */
export const CANDIDATE_MANDATE_SELECT = {
  id: true,
  publicSlug: true,
  orgId: true,
  title: true,
  department: true,
  description: true,
  requiredExperience: true,
  educationRequirement: true,
  mandatorySkills: true,
  preferredSkills: true,
  numberOfOpenings: true,
  location: true,
  workModel: true,
  employmentType: true,
  compensationMin: true,
  compensationMax: true,
  currency: true,
  noticePeriodPref: true,
  acceptsDirectApply: true,
  acceptsReferrals: true,
  applicationDeadline: true,
  status: true,
  publishedAt: true,
  createdAt: true,
  updatedAt: true,
  ...MANDATE_PUBLIC_EMPLOYER_SELECT,
} satisfies Prisma.MandateSelect;

/**
 * Which roles may be listed to people who were not invited: not invite-only ones, and not the
 * sample roles of demo accounts. Only a demo account still sees those.
 */
export function listedMandateWhere(viewerIsDemo = false) {
  return {
    participationType: { not: 'INVITE_ONLY' },
    ...(viewerIsDemo
      ? {}
      : { organization: { users: { none: { isDemoAccount: true } } } }),
  } satisfies Prisma.MandateWhereInput;
}

export type CandidateMandate = Prisma.MandateGetPayload<{
  select: typeof CANDIDATE_MANDATE_SELECT;
}>;

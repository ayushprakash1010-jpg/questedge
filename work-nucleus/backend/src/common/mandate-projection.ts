import { Prisma } from '@prisma/client';
import { PUBLIC_ORG_SELECT } from './organization-profile';

/**
 * Candidate-safe mandate projection shared across candidate job discovery,
 * saved jobs, AI recommendations, and referral consent endpoints.
 *
 * Referral bounty details (`referralRewardAmount`, `referralRewardType`),
 * recruiter attribution windows (`ownershipPeriodDays`, `participationType`),
 * internal hiring-manager contacts (`hiringManagerPhone`), and pipeline/scout
 * counts must NEVER be exposed on candidate-facing routes.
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
  organization: { select: PUBLIC_ORG_SELECT },
} satisfies Prisma.MandateSelect;

export type CandidateMandate = Prisma.MandateGetPayload<{
  select: typeof CANDIDATE_MANDATE_SELECT;
}>;

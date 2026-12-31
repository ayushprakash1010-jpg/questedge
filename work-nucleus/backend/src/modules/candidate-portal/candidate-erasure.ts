import { randomBytes } from 'crypto';
import {
  BgvCheckStatus,
  BgvProfileStatus,
  ESignStatus,
  OfferStatus,
  Prisma,
  TicketCategory,
} from '@prisma/client';
import { joiningFolders } from '../../common/joining-files';
import type { PrismaService } from '../../prisma/prisma.service';
import type { FilesToDelete } from '../file-upload/file-cleanup.service';

/**
 * Clears a person out of the hiring records companies hold when they delete their account.
 *
 * What stays, and why:
 * - An accepted offer keeps its current letter, pay and proof of acceptance. It is the employer's
 *   contract, which they must keep by law.
 * - Outcomes, dates, scores and costs stay on every record, without the person.
 * - Referral, claim, reward and audit rows stay, because scouts' payouts depend on them.
 * Everything else that describes the person, and every identity paper, goes.
 */

export const DELETED_CANDIDATE_NAME = 'Deleted Candidate';
const ERASED_EMAIL_DOMAIN = 'deleted.questedge.local';

export const erasedEmail = (id: string) => `erased-${id}@${ERASED_EMAIL_DOMAIN}`;

/** Offers the person could still have answered. */
const OPEN_OFFERS: OfferStatus[] = [
  OfferStatus.DRAFT,
  OfferStatus.PENDING_APPROVAL,
  OfferStatus.APPROVED,
  OfferStatus.SENT,
  OfferStatus.VIEWED,
];
const OPEN_SIGNATURES: ESignStatus[] = [
  ESignStatus.PENDING,
  ESignStatus.SENT,
  ESignStatus.VIEWED,
];
const OPEN_BGV_PROFILES: BgvProfileStatus[] = [
  BgvProfileStatus.NOT_STARTED,
  BgvProfileStatus.CONSENT_PENDING,
  BgvProfileStatus.IN_PROGRESS,
];
const OPEN_BGV_CHECKS: BgvCheckStatus[] = [
  BgvCheckStatus.QUEUED,
  BgvCheckStatus.IN_PROGRESS,
];

/** What is left of a joining item once its document is gone. */
const JOINING_OUTCOME_FIELDS = [
  'status',
  'submittedAt',
  'reviewStatus',
  'reviewedAt',
  'completedAt',
];

const ERASED_BACKGROUND = {
  phone: null,
  resumeUrl: null,
  currentCompany: null,
  experienceYears: null,
  expectedCtc: null,
  noticePeriodDays: null,
};

export const ERASED_COMPANY_RECORD = {
  ...ERASED_BACKGROUND,
  name: DELETED_CANDIDATE_NAME,
  currentRole: null,
  education: null,
  notes: null,
} satisfies Prisma.CandidateUpdateInput;

export const ERASED_PROFILE = {
  ...ERASED_BACKGROUND,
  name: DELETED_CANDIDATE_NAME,
  unverifiedEmail: null,
  phoneHash: null,
  auth0Sub: null,
  headline: null,
  currentDesignation: null,
  currentLocation: null,
  currentCtc: null,
  workModel: null,
  resumeSummary: null,
  skills: [],
  education: [],
  certifications: [],
  projects: [],
  preferredLocations: [],
  preferredRoles: [],
  preferredIndustries: [],
  profileLinks: {},
  isProfileComplete: false,
  isActive: false,
} satisfies Prisma.CandidateProfileUpdateInput;

export interface PersonToErase {
  profileIds: string[];
  /** Files their own profiles point to. */
  profileResumeKeys: string[];
  companyRecords: { id: string; name: string; resumeUrl: string | null }[];
  names: string[];
}

export interface ErasurePlan {
  /** Run these in one transaction. */
  writes: Prisma.PrismaPromise<unknown>[];
  /** Delete these once the transaction has been saved. */
  files: FilesToDelete;
}

type Client = Pick<
  PrismaService,
  | 'assessmentAttempt'
  | 'assessmentResponse'
  | 'bgvCheck'
  | 'bgvProfile'
  | 'candidate'
  | 'candidateApplication'
  | 'candidateConsent'
  | 'candidateJoining'
  | 'candidateProfile'
  | 'candidateStatusCheck'
  | 'codeSubmission'
  | 'eSignRequest'
  | 'feedbackSkillRating'
  | 'hireBypassFlag'
  | 'interviewFeedback'
  | 'notification'
  | 'offer'
  | 'offerDocVersion'
  | 'recruiterProfile'
  | 'referral'
  | 'selectionDecision'
  | 'supportTicket'
  | 'videoInterview'
>;

export async function planErasure(prisma: Client, person: PersonToErase): Promise<ErasurePlan> {
  const recordIds = person.companyRecords.map(({ id }) => id);
  const [applications, referrals] = await Promise.all([
    prisma.candidateApplication.findMany({
      where: {
        OR: [
          { candidateId: { in: recordIds } },
          { candidateProfileId: { in: person.profileIds } },
        ],
      },
      select: {
        id: true,
        candidateId: true,
        guestResumeUrl: true,
        offer: {
          select: {
            id: true,
            orgId: true,
            status: true,
            generatedDocUrl: true,
            signedDocUrl: true,
            negotiationLog: true,
            docVersions: { select: { id: true, s3Key: true } },
            joining: { select: { id: true, candidateToken: true, submissions: true } },
          },
        },
      },
    }),
    prisma.referral.findMany({
      where: { candidateProfileId: { in: person.profileIds } },
      select: { id: true },
    }),
  ]);
  const applicationIds = applications.map(({ id }) => id);
  const referralIds = referrals.map(({ id }) => id);
  const offers = applications.flatMap(({ offer }) => (offer ? [offer] : []));
  const bgvIds = (
    await prisma.bgvProfile.findMany({
      where: {
        OR: [
          { candidateId: { in: recordIds } },
          { offerId: { in: offers.map(({ id }) => id) } },
        ],
      },
      select: { id: true },
    })
  ).map(({ id }) => id);

  const offerPlan = planOffers(prisma, offers);
  const joiningPlan = planJoining(
    prisma,
    offers.flatMap(({ joining }) => (joining ? [joining] : [])),
  );
  const linkedIds = [
    ...applicationIds,
    ...referralIds,
    ...bgvIds,
    ...offers.flatMap(({ id, joining }) => (joining ? [id, joining.id] : [id])),
  ];

  return {
    writes: [
      ...eraseApplications(prisma, person.profileIds, applicationIds),
      ...eraseReferrals(prisma, person.profileIds, referralIds),
      ...offerPlan.writes,
      ...joiningPlan.writes,
      ...eraseBackgroundChecks(prisma, bgvIds),
      ...(await eraseNames(prisma, person.names, linkedIds, referralIds)),
    ],
    files: await planFiles(prisma, person, {
      heldForRecords: applications
        .filter(({ candidateId }) => recordIds.includes(candidateId))
        .map(({ guestResumeUrl }) => guestResumeUrl),
      documents: [...offerPlan.keys, ...joiningPlan.keys],
      folders: [...offerPlan.folders, ...joiningPlan.folders],
    }),
  };
}

function eraseApplications(prisma: Client, profileIds: string[], applicationIds: string[]) {
  const ofApplications = { applicationId: { in: applicationIds } };
  const theirs = { OR: [{ candidateId: { in: profileIds } }, ofApplications] };
  return [
    prisma.candidateApplication.updateMany({
      where: { id: { in: applicationIds } },
      data: {
        coverLetter: null,
        aiSummary: null,
        aiMatchSummary: null,
        selectionNotes: null,
        rejectionReason: null,
      },
    }),
    prisma.interviewFeedback.updateMany({
      where: ofApplications,
      data: { qualitativeNotes: null, strengths: null, concerns: null },
    }),
    prisma.feedbackSkillRating.updateMany({
      where: { feedback: ofApplications },
      data: { notes: null },
    }),
    prisma.selectionDecision.updateMany({
      where: ofApplications,
      data: { decisionNotes: null, communicationDraft: Prisma.DbNull },
    }),
    prisma.videoInterview.updateMany({
      where: theirs,
      data: { notes: null, strengths: null, weaknesses: null },
    }),
    prisma.assessmentAttempt.updateMany({
      where: theirs,
      data: { ipAddress: null, userAgent: null, metadata: Prisma.DbNull },
    }),
    prisma.assessmentResponse.updateMany({
      where: { attempt: theirs },
      data: { textAnswer: null },
    }),
    prisma.codeSubmission.updateMany({
      where: { attempt: theirs },
      data: { sourceCode: '', stdout: null, stderr: null, compileOutput: null },
    }),
  ];
}

function eraseReferrals(prisma: Client, profileIds: string[], referralIds: string[]) {
  return [
    prisma.referral.updateMany({
      where: { id: { in: referralIds } },
      data: { recruiterNote: null, aiSummary: null, aiMatchSummary: null },
    }),
    prisma.candidateConsent.updateMany({
      where: { candidateProfileId: { in: profileIds } },
      data: { ipAddress: null },
    }),
    prisma.candidateStatusCheck.updateMany({
      where: { candidateProfileId: { in: profileIds } },
      data: { responseDetails: null },
    }),
  ];
}

interface OfferToErase {
  id: string;
  orgId: string;
  status: OfferStatus;
  generatedDocUrl: string | null;
  signedDocUrl: string | null;
  negotiationLog: Prisma.JsonValue;
  docVersions: { id: string; s3Key: string }[];
}

function planOffers(prisma: Client, offers: OfferToErase[]) {
  const accepted = offers.filter(({ status }) => status === OfferStatus.ACCEPTED);
  const others = offers.filter(({ status }) => status !== OfferStatus.ACCEPTED);
  const otherIds = others.map(({ id }) => id);
  const superseded = accepted.flatMap(({ generatedDocUrl, signedDocUrl, docVersions }) =>
    generatedDocUrl
      ? docVersions.filter(({ s3Key }) => s3Key !== generatedDocUrl && s3Key !== signedDocUrl)
      : [],
  );
  // The private links stop working for every offer
  const closedLink = {
    candidateToken: null,
    acceptCodeHash: null,
    acceptCodeSentAt: null,
    acceptCodeExpiresAt: null,
    declineReason: null,
  };

  const writes: Prisma.PrismaPromise<unknown>[] = [
    ...accepted.map(({ id, negotiationLog }) =>
      prisma.offer.updateMany({
        where: { id },
        data: { ...closedLink, negotiationLog: acceptanceEntries(negotiationLog) },
      }),
    ),
    prisma.offer.updateMany({
      where: { id: { in: otherIds } },
      data: {
        ...closedLink,
        customBody: null,
        generatedDocUrl: null,
        signedDocUrl: null,
        negotiationLog: [],
        acceptedIp: null,
        acceptedUserAgent: null,
      },
    }),
    prisma.offer.updateMany({
      where: { id: { in: otherIds }, status: { in: OPEN_OFFERS } },
      data: { status: OfferStatus.REVOKED },
    }),
    prisma.offerDocVersion.deleteMany({
      where: { OR: [{ offerId: { in: otherIds } }, { id: { in: superseded.map(({ id }) => id) } }] },
    }),
    prisma.eSignRequest.updateMany({
      where: { offerId: { in: otherIds } },
      data: {
        signerEmail: `erased@${ERASED_EMAIL_DOMAIN}`,
        signerPhone: null,
        auditTrailUrl: null,
        webhookEvents: [],
      },
    }),
    prisma.eSignRequest.updateMany({
      where: { offerId: { in: otherIds }, status: { in: OPEN_SIGNATURES } },
      data: { status: ESignStatus.EXPIRED },
    }),
  ];
  return {
    writes,
    keys: [
      ...superseded.map(({ s3Key }) => s3Key),
      ...others.flatMap(({ generatedDocUrl, signedDocUrl, docVersions }) => [
        generatedDocUrl,
        signedDocUrl,
        ...docVersions.map(({ s3Key }) => s3Key),
      ]),
    ],
    folders: others.map(({ id, orgId }) => `offers/${orgId}/${id}/`),
  };
}

/** Who accepted and when is part of the contract. The haggling before it is not. */
function acceptanceEntries(log: Prisma.JsonValue): Prisma.InputJsonValue {
  return (Array.isArray(log) ? log : []).filter((entry: any) =>
    String(entry?.type ?? '').startsWith('ACCEPT'),
  ) as Prisma.InputJsonValue;
}

function planJoining(
  prisma: Client,
  joinings: { id: string; candidateToken: string; submissions: Prisma.JsonValue }[],
) {
  const itemsOf = (submissions: Prisma.JsonValue) =>
    Object.entries((submissions ?? {}) as Record<string, any>);
  return {
    writes: joinings.map(({ id, submissions }) =>
      prisma.candidateJoining.update({
        where: { id },
        data: {
          candidateToken: newPrivateToken(),
          submissions: Object.fromEntries(
            itemsOf(submissions).map(([key, item]) => [
              key,
              Object.fromEntries(
                JOINING_OUTCOME_FIELDS.filter((field) => item?.[field] !== undefined).map(
                  (field) => [field, item[field]],
                ),
              ),
            ]),
          ),
        },
        select: { id: true },
      }),
    ),
    keys: joinings.flatMap(({ submissions }) =>
      itemsOf(submissions).map(([, item]) => item?.fileUrl as string | undefined),
    ),
    folders: joinings.flatMap(joiningFolders),
  };
}

function eraseBackgroundChecks(
  prisma: Client,
  profileIds: string[],
): Prisma.PrismaPromise<unknown>[] {
  if (profileIds.length === 0) return [];
  return [
    ...profileIds.map((id) =>
      prisma.bgvProfile.update({
        where: { id },
        data: {
          consentToken: newPrivateToken(),
          consentOtp: null,
          consentDocUrl: null,
          consentSignedName: null,
          consentIp: null,
          consentUserAgent: null,
          finalReportUrl: null,
          aiSummary: Prisma.DbNull,
        },
        select: { id: true },
      }),
    ),
    prisma.bgvProfile.updateMany({
      where: { id: { in: profileIds }, status: { in: OPEN_BGV_PROFILES } },
      data: { status: BgvProfileStatus.CANCELLED },
    }),
    prisma.bgvCheck.updateMany({
      where: { profileId: { in: profileIds } },
      data: {
        request: {},
        response: Prisma.DbNull,
        reportUrl: null,
        failureReason: null,
        // Results the vendor sends from now on have nothing to attach to
        vendorRefId: null,
      },
    }),
    prisma.bgvCheck.updateMany({
      where: { profileId: { in: profileIds }, status: { in: OPEN_BGV_CHECKS } },
      data: { status: BgvCheckStatus.CANCELLED },
    }),
    // The mismatch itself, such as the name on their papers, is written into the ticket
    prisma.supportTicket.updateMany({
      where: {
        category: TicketCategory.BGV_DISCREPANCY,
        OR: profileIds.map((id) => ({ tags: { array_contains: [`profile:${id}`] } })),
      },
      data: { description: 'Details removed because the candidate deleted their account.' },
    }),
  ];
}

/** Alerts and payout flags stay, but they name the person in their text. */
async function eraseNames(
  prisma: Client,
  names: string[],
  linkedIds: string[],
  referralIds: string[],
): Promise<Prisma.PrismaPromise<unknown>[]> {
  const withoutNames = nameRemover(names);
  const [alerts, flags] = await Promise.all([
    prisma.notification.findMany({
      where: { entityId: { in: linkedIds } },
      select: { id: true, title: true, body: true },
    }),
    prisma.hireBypassFlag.findMany({
      where: { referralId: { in: referralIds } },
      select: { id: true, description: true, notes: true, signals: true },
    }),
  ]);
  const changes = <T extends object>(before: T, after: T) =>
    JSON.stringify(before) !== JSON.stringify(after);

  return [
    ...alerts.flatMap(({ id, ...text }) => {
      const data = { title: withoutNames(text.title), body: withoutNames(text.body) };
      return changes(text, data)
        ? [prisma.notification.update({ where: { id }, data, select: { id: true } })]
        : [];
    }),
    ...flags.flatMap(({ id, ...text }) => {
      const data = {
        description: withoutNames(text.description),
        notes: text.notes && withoutNames(text.notes),
        signals: JSON.parse(withoutNames(JSON.stringify(text.signals))),
      };
      return changes(text, data)
        ? [prisma.hireBypassFlag.update({ where: { id }, data, select: { id: true } })]
        : [];
    }),
  ];
}

/** Replaces whole names only, so clearing "Ann" leaves "Annual" alone. */
export function nameRemover(names: string[]): (text: string) => string {
  const patterns = Array.from(new Set(names.map((name) => name.trim())))
    .filter((name) => name.length > 1 && name !== DELETED_CANDIDATE_NAME)
    .sort((a, b) => b.length - a.length)
    .map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (patterns.length === 0) return (text) => text;
  const anyName = new RegExp(
    `(?<![\\p{L}\\p{N}])(?:${patterns.join('|')})(?![\\p{L}\\p{N}])`,
    'giu',
  );
  return (text) => text.replace(anyName, DELETED_CANDIDATE_NAME);
}

async function planFiles(
  prisma: Client,
  person: PersonToErase,
  found: {
    heldForRecords: (string | null)[];
    documents: (string | null | undefined)[];
    folders: string[];
  },
): Promise<FilesToDelete> {
  const recordIds = person.companyRecords.map(({ id }) => id);
  const ownResumes = person.profileResumeKeys.filter(isStoredFile);
  const recordResumes = [
    ...person.companyRecords.map(({ resumeUrl }) => resumeUrl),
    ...found.heldForRecords,
  ].filter(isStoredFile);
  const resumeFolders = [...person.profileIds, ...recordIds].map((id) => `resumes/${id}/`);

  // Staff can type the résumé key of a record, so it may be somebody else's file
  const usedBySomeoneElse = { resumeUrl: { in: recordResumes } };
  const [scouts, otherRecords, otherProfiles] = await Promise.all([
    // One person can be a scout and a candidate, with the same résumé on both
    prisma.recruiterProfile.findMany({
      where: {
        OR: [
          { resumeUrl: { in: [...ownResumes, ...recordResumes] } },
          ...resumeFolders.map((folder) => ({ resumeUrl: { startsWith: folder } })),
        ],
      },
      select: { resumeUrl: true },
    }),
    prisma.candidate.findMany({
      where: { ...usedBySomeoneElse, id: { notIn: recordIds } },
      select: { resumeUrl: true },
    }),
    prisma.candidateProfile.findMany({
      where: { ...usedBySomeoneElse, id: { notIn: person.profileIds } },
      select: { resumeUrl: true },
    }),
  ]);
  const keysOf = (rows: { resumeUrl: string | null }[]) =>
    rows.flatMap(({ resumeUrl }) => (resumeUrl ? [resumeUrl] : []));
  const keep = keysOf(scouts);
  const notTheirs = keysOf([...otherRecords, ...otherProfiles]);

  const keys = [
    ...ownResumes,
    ...recordResumes.filter((key) => ownResumes.includes(key) || !notTheirs.includes(key)),
    ...found.documents.filter(isStoredFile),
  ].filter((key) => !keep.includes(key));
  return {
    keys: Array.from(new Set(keys)),
    folders: Array.from(new Set([...resumeFolders, ...found.folders])),
    keep,
  };
}

/** Older rows can hold a web address, or a placeholder for a file that never arrived. */
function isStoredFile(key: string | null | undefined): key is string {
  return Boolean(key && /^(?:resumes|joining|offers)\//.test(key) && !key.includes('..'));
}

function newPrivateToken(): string {
  return randomBytes(24).toString('hex');
}

import { Prisma } from '@prisma/client';
import { consentedReferralSql } from '../../common/candidate-consent';

/**
 * Counts unread notifications in one query, for the badge that every open tab asks for.
 *
 * Notifications are made from live records, so each part below repeats one source of the list in
 * NotificationsService: the same filter, order and limit, and the same item id and date. When you
 * change what the list shows, change it here too, or the badge and the list will disagree.
 */

/** Saved in place of an item id: everything up to its `read_at` is read. */
export const READ_ALL_SENTINEL = '__ALL_BEFORE__';

export interface ReadState {
  principalKey: string;
  /** Read marks kept in memory, in case they could not be saved. */
  readBefore: Date | null;
  readItemIds: string[];
}

export interface CandidateIdentity {
  candidateIds: string[];
  candidateEmails: string[];
  canSeePrivateLinks: boolean;
}

/** `tables` are the shared subqueries, `items` select (item_id, created_at, is_read). */
interface Source {
  tables: Prisma.Sql[];
  items: Prisma.Sql[];
}

function countUnread({ tables, items }: Source, readState: ReadState): Prisma.Sql {
  const itemsTable = Prisma.sql`items (item_id, created_at, is_read) AS (${Prisma.join(items, ' UNION ALL ')})`;
  // Dates are stored as UTC without a time zone, so the text is read the same way.
  const readBefore = readState.readBefore?.toISOString().replace('Z', '') ?? null;
  return Prisma.sql`
    WITH ${Prisma.join([...tables, itemsTable], ', ')}
    SELECT COUNT(*)::int AS "unreadCount"
    FROM items
    WHERE NOT is_read
      AND item_id <> ALL(${readState.readItemIds}::text[])
      AND (${readBefore}::text IS NULL OR created_at > ${readBefore}::text::timestamp)
      AND NOT EXISTS (
        SELECT 1 FROM notification_read_states s
        WHERE s.principal_key = ${readState.principalKey}
          AND (
            s.item_id = items.item_id
            OR (s.item_id = ${READ_ALL_SENTINEL} AND items.created_at <= s.read_at)
          )
      )`;
}

// ── Company ───────────────────────────────────────────────────────

export function companyUnreadCountSql(
  user: { id: string; orgId?: string | null },
  access: { isAdminOrHr: boolean; isOpsOrManager: boolean },
  readState: ReadState,
): Prisma.Sql {
  const { orgId } = user;
  const ownRows = Prisma.sql`own_rows AS (
    SELECT id, type, entity_id, read, "createdAt"
    FROM notifications
    WHERE user_id = ${user.id}::uuid
      ${orgId ? Prisma.sql`AND "orgId" = ${orgId}::uuid` : Prisma.empty}
    ORDER BY "createdAt" DESC
    LIMIT 50
  )`;
  if (!orgId) {
    return countUnread(
      {
        tables: [ownRows],
        items: [Prisma.sql`SELECT id::text, "createdAt", read FROM own_rows`],
      },
      readState,
    );
  }

  const isReferralRow = Prisma.sql`n.type IN ('REFERRAL_SUBMITTED', 'NEW_REFERRAL')`;
  const tables = [
    ownRows,
    Prisma.sql`refs AS (
      SELECT r.id, r.status, r.consent_requested_at, r.activated_at, r."createdAt", r."updatedAt",
        c.status AS consent_status, c.responded_at,
        COALESCE((
          SELECT bool_and(n.read) FROM own_rows n
          WHERE n.entity_id = r.id::text AND ${isReferralRow}
        ), false) AS is_read
      FROM referrals r
      JOIN mandates m ON m.id = r.mandate_id
      LEFT JOIN candidate_consents c ON c.referral_id = r.id
      WHERE m."orgId" = ${orgId}::uuid
      ORDER BY r."updatedAt" DESC
      LIMIT 30
    )`,
    Prisma.sql`apps AS (
      SELECT a.id, a.referral_id, a.status, a.applied_at, a.stage_entered_at, a.completed_at
      FROM candidate_applications a
      LEFT JOIN mandates m ON m.id = a.mandate_id
      LEFT JOIN hiring_plans h ON h.id = a.hiring_plan_id
      WHERE m."orgId" = ${orgId}::uuid OR h."orgId" = ${orgId}::uuid
      ORDER BY a.stage_entered_at DESC
      LIMIT 30
    )`,
  ];

  const items = [
    Prisma.sql`
      SELECT 'comp-ref-pending-' || id, COALESCE(consent_requested_at, "createdAt"), is_read
      FROM refs WHERE status IN ('PENDING_CONSENT', 'CONSENT_REQUESTED')`,
    Prisma.sql`
      SELECT 'comp-ref-declined-' || id, COALESCE(responded_at, "updatedAt"), is_read
      FROM refs WHERE status = 'CANDIDATE_DECLINED'`,
    Prisma.sql`
      SELECT 'comp-ref-active-' || id, COALESCE(activated_at, responded_at, "createdAt"), is_read
      FROM refs
      WHERE ${consentedReferralSql(Prisma.sql`status`, Prisma.sql`consent_status`)}`,
    // Rows that the referrals above already stand for are not counted twice
    Prisma.sql`
      SELECT n.id::text, n."createdAt", n.read
      FROM own_rows n
      WHERE NOT (
        ${isReferralRow}
        AND n.entity_id IS NOT NULL
        AND n.entity_id IN (SELECT id::text FROM refs)
      )`,
    // Sorted by m."updatedAt": without the "m." it would mean the computed date in the select
    Prisma.sql`(
      SELECT 'comp-mandate-' || lower(m.status::text) || '-' || m.id,
        CASE m.status
          WHEN 'ACTIVE' THEN COALESCE(m.published_at, m."createdAt")
          WHEN 'FILLED' THEN COALESCE(m.filled_at, m."updatedAt")
          ELSE m."updatedAt"
        END,
        false
      FROM mandates m
      WHERE m."orgId" = ${orgId}::uuid AND m.status IN ('ACTIVE', 'FILLED', 'PAUSED', 'CLOSED')
      ORDER BY m."updatedAt" DESC
      LIMIT 20
    )`,
    Prisma.sql`(
      SELECT 'comp-rec-joined-' || p.id, p.joined_at, false
      FROM mandate_participations p
      JOIN mandates m ON m.id = p.mandate_id
      WHERE p.status = 'ACTIVE' AND m."orgId" = ${orgId}::uuid
      ORDER BY p.joined_at DESC
      LIMIT 20
    )`,
    Prisma.sql`
      SELECT 'comp-direct-app-' || id, applied_at, false FROM apps WHERE referral_id IS NULL`,
    Prisma.sql`
      SELECT 'comp-feedback-' || f.id, COALESCE(f.submitted_at, f."updatedAt"), false
      FROM interview_feedbacks f
      JOIN apps ON apps.id = f.application_id
      WHERE f.is_submitted`,
    Prisma.sql`(
      SELECT 'comp-assess-done-' || t.id, COALESCE(t.completed_at, t."updatedAt"), false
      FROM assessment_attempts t
      JOIN hiring_assessments h ON h.id = t.assessment_id
      WHERE t.status = 'COMPLETED' AND h."orgId" = ${orgId}::uuid
      ORDER BY t.completed_at DESC
      LIMIT 20
    )`,
    Prisma.sql`(
      SELECT 'comp-video-done-' || id, COALESCE(ended_at, "updatedAt"), false
      FROM video_interviews
      WHERE status = 'COMPLETED' AND "orgId" = ${orgId}::uuid
      ORDER BY "updatedAt" DESC
      LIMIT 15
    )`,
  ];

  if (access.isOpsOrManager) {
    items.push(
      Prisma.sql`
        SELECT 'comp-decision-sel-' || COALESCE(d.id, a.id),
          COALESCE(d."createdAt", a.completed_at, a.stage_entered_at),
          false
        FROM apps a
        LEFT JOIN selection_decisions d ON d.application_id = a.id
        WHERE d.decision = 'SELECTED' OR a.status = 'SELECTED'`,
      Prisma.sql`
        SELECT 'comp-offer-' ||
            CASE o.status WHEN 'PENDING_APPROVAL' THEN 'pending' ELSE lower(o.status::text) END ||
            '-' || o.id,
          CASE o.status
            WHEN 'VIEWED' THEN COALESCE(o.first_viewed_at, o."updatedAt")
            WHEN 'ACCEPTED' THEN COALESCE(o.accepted_at, o."updatedAt")
            WHEN 'DECLINED' THEN COALESCE(o.declined_at, o."updatedAt")
            ELSE o."updatedAt"
          END,
          false
        FROM offers o
        JOIN apps ON apps.id = o.application_id
        WHERE o.status IN ('PENDING_APPROVAL', 'SENT', 'VIEWED', 'ACCEPTED', 'DECLINED', 'EXPIRED')`,
      Prisma.sql`
        SELECT 'comp-joining-' || j.id || '-' || j.status, j."updatedAt", false
        FROM candidate_joinings j
        JOIN offers o ON o.id = j.offer_id
        JOIN apps ON apps.id = o.application_id
        WHERE j.status IN ('READY_TO_JOIN', 'JOINED')`,
    );
  }

  if (access.isAdminOrHr) {
    items.push(
      Prisma.sql`
        SELECT 'comp-bgv-' ||
            CASE status WHEN 'IN_PROGRESS' THEN 'progress' WHEN 'NEEDS_REVIEW' THEN 'review' ELSE 'done' END ||
            '-' || id,
          CASE status
            WHEN 'IN_PROGRESS' THEN COALESCE(consented_at, "updatedAt")
            WHEN 'COMPLETED' THEN COALESCE(completed_at, "updatedAt")
            ELSE "updatedAt"
          END,
          false
        FROM (
          SELECT id, status, consented_at, completed_at, "updatedAt"
          FROM bgv_profiles
          WHERE "orgId" = ${orgId}::uuid AND status <> 'NOT_STARTED'
          ORDER BY "updatedAt" DESC
          LIMIT 20
        ) bgv
        WHERE status IN ('IN_PROGRESS', 'NEEDS_REVIEW', 'COMPLETED')`,
      Prisma.sql`(
        SELECT 'comp-rew-' || id || '-' || status,
          COALESCE(paid_at, approved_at, eligible_at, "updatedAt"),
          false
        FROM reward_tracking
        WHERE "orgId" = ${orgId}::uuid
          AND status IN ('ELIGIBLE', 'PENDING_APPROVAL', 'APPROVED', 'PAID', 'DISPUTED')
        ORDER BY "updatedAt" DESC
        LIMIT 25
      )`,
      Prisma.sql`(
        SELECT 'comp-bypass-' || id, "createdAt", false
        FROM hire_bypass_flags
        WHERE "orgId" = ${orgId}::uuid AND NOT is_resolved
        ORDER BY "createdAt" DESC
        LIMIT 10
      )`,
    );
  }

  return countUnread({ tables, items }, readState);
}

// ── The person's own applications (candidates, and scouts who apply) ──

function ownApplications(
  identity: CandidateIdentity,
  prefix: 'cand' | 'rec-self',
  limit: number,
): Source {
  const { candidateIds, candidateEmails, canSeePrivateLinks } = identity;
  const itemId = (kind: string) => Prisma.sql`${`${prefix}-${kind}-`}::text`;
  const withoutReferral = Prisma.sql`referral_id IS NULL`;

  const tables = [
    Prisma.sql`latest_apps AS (
      SELECT a.id, a.candidate_id, a.referral_id, a.status, a.stage_entered_at, a.completed_at
      FROM candidate_applications a
      JOIN candidates c ON c.id = a.candidate_id
      WHERE (
          a.candidate_profile_id = ANY(${candidateIds}::uuid[])
          OR lower(c.email) = ANY(${candidateEmails}::text[])
        )
        ${prefix === 'rec-self' ? Prisma.sql`AND a.${withoutReferral}` : Prisma.empty}
      ORDER BY a.stage_entered_at DESC
      LIMIT ${limit}
    )`,
    Prisma.sql`own_apps AS (
      SELECT * FROM latest_apps ${canSeePrivateLinks ? Prisma.empty : Prisma.sql`WHERE ${withoutReferral}`}
    )`,
  ];

  const items = [
    Prisma.sql`
      SELECT ${itemId('app')} || a.id, a.stage_entered_at, false
      FROM own_apps a
      WHERE NOT EXISTS (SELECT 1 FROM candidate_stage_history h WHERE h.application_id = a.id)`,
    Prisma.sql`
      SELECT ${itemId('stage')} || h.id, h.entered_at, false
      FROM candidate_stage_history h
      JOIN own_apps a ON a.id = h.application_id`,
    Prisma.sql`
      SELECT ${itemId('decision')} || COALESCE(d.id, a.id) || '-' ||
          lower(COALESCE(d.decision::text, a.status::text)),
        COALESCE(d."createdAt", a.completed_at, a.stage_entered_at),
        false
      FROM own_apps a
      LEFT JOIN selection_decisions d ON d.application_id = a.id
      WHERE COALESCE(d.decision::text, a.status::text) IN ('SELECTED', 'REJECTED')`,
    Prisma.sql`(
      SELECT CASE t.status WHEN 'COMPLETED' THEN ${itemId('assess-done')} ELSE ${itemId('assess-invite')} END || t.id,
        CASE t.status
          WHEN 'COMPLETED' THEN COALESCE(t.completed_at, t."updatedAt")
          ELSE COALESCE(t.started_at, t."createdAt")
        END,
        false
      FROM (
        SELECT id, status, started_at, completed_at, "createdAt", "updatedAt"
        FROM assessment_attempts
        WHERE candidate_id = ANY(${canSeePrivateLinks ? candidateIds : []}::uuid[])
          OR application_id IN (SELECT id FROM own_apps)
        ORDER BY "createdAt" DESC
        LIMIT 20
      ) t
      WHERE t.status IN ('NOT_STARTED', 'IN_PROGRESS', 'COMPLETED')
    )`,
  ];

  if (canSeePrivateLinks) {
    const shownOffer = Prisma.sql`o.status IN ('SENT', 'VIEWED', 'ACCEPTED', 'DECLINED', 'EXPIRED', 'REVOKED')`;
    items.push(
      Prisma.sql`
        SELECT ${itemId('offer')} ||
            CASE o.status WHEN 'VIEWED' THEN 'sent' ELSE lower(o.status::text) END || '-' || o.id,
          CASE o.status
            WHEN 'ACCEPTED' THEN COALESCE(o.accepted_at, o."updatedAt")
            WHEN 'DECLINED' THEN COALESCE(o.declined_at, o."updatedAt")
            ELSE o."updatedAt"
          END,
          false
        FROM offers o
        JOIN own_apps a ON a.id = o.application_id
        WHERE ${shownOffer}`,
      Prisma.sql`
        SELECT ${itemId('joining')} || j.id || '-' || j.status, j."updatedAt", false
        FROM candidate_joinings j
        JOIN offers o ON o.id = j.offer_id
        JOIN own_apps a ON a.id = o.application_id
        WHERE ${shownOffer} AND j.status <> 'CANCELLED'`,
      Prisma.sql`
        SELECT ${itemId('bgv')} || b.id || '-' || b.status, b."updatedAt", false
        FROM bgv_profiles b
        WHERE b.status <> 'NOT_STARTED'
          AND (
            b.candidate_id IN (SELECT candidate_id FROM own_apps)
            OR b.offer_id IN (
              SELECT o.id FROM offers o JOIN own_apps a ON a.id = o.application_id
            )
          )`,
    );
  }

  return { tables, items };
}

// ── Scout ─────────────────────────────────────────────────────────

export function recruiterUnreadCountSql(
  recruiterId: string,
  identity: CandidateIdentity,
  readState: ReadState,
): Prisma.Sql {
  const own = ownApplications(identity, 'rec-self', 25);
  const tables = [
    ...own.tables,
    Prisma.sql`refs AS (
      SELECT r.id, r.status, r.consent_requested_at, r.activated_at, r."createdAt", r."updatedAt",
        c.status AS consent_status, c.responded_at
      FROM referrals r
      LEFT JOIN candidate_consents c ON c.referral_id = r.id
      WHERE r.recruiter_id = ${recruiterId}::uuid
      ORDER BY r."updatedAt" DESC
      LIMIT 30
    )`,
    Prisma.sql`ref_apps AS (
      SELECT DISTINCT ON (a.referral_id) a.id, a.referral_id, a.completed_at
      FROM candidate_applications a
      WHERE a.referral_id IN (SELECT id FROM refs)
    )`,
    // Every stage after the first one the candidate was placed in
    Prisma.sql`ref_stages AS (
      SELECT id, referral_id, entered_at
      FROM (
        SELECT h.id, a.referral_id, h.entered_at, s.stage_order,
          row_number() OVER (PARTITION BY a.id ORDER BY h.entered_at) AS position
        FROM candidate_stage_history h
        JOIN ref_apps a ON a.id = h.application_id
        JOIN pipeline_stages s ON s.id = h.stage_id
      ) history
      WHERE position > 1 OR stage_order > 1
    )`,
  ];
  const items = [
    ...own.items,
    Prisma.sql`
      SELECT 'ref-pending-' || id, COALESCE(consent_requested_at, "createdAt"), false
      FROM refs WHERE status IN ('PENDING_CONSENT', 'CONSENT_REQUESTED')`,
    Prisma.sql`
      SELECT 'ref-decline-' || id, "updatedAt", false
      FROM refs WHERE status = 'CANDIDATE_DECLINED'`,
    Prisma.sql`
      SELECT 'ref-consent-' || id, COALESCE(activated_at, responded_at, "updatedAt"), false
      FROM refs
      WHERE status NOT IN ('PENDING_CONSENT', 'CONSENT_REQUESTED', 'CANDIDATE_DECLINED')
        AND (
          status IN (
            'ACTIVATED', 'CANDIDATE_ACCEPTED', 'UNDER_REVIEW', 'SHORTLISTED', 'INTERVIEW',
            'SELECTED', 'HIRED', 'REJECTED'
          )
          OR consent_status = 'ACCEPTED'
        )`,
    Prisma.sql`SELECT 'rec-ref-stage-' || id, entered_at, false FROM ref_stages`,
    Prisma.sql`
      SELECT CASE r.status WHEN 'REJECTED' THEN 'rec-ref-rejected-' ELSE 'rec-ref-selected-' END || r.id,
        COALESCE(d."createdAt", a.completed_at, r."updatedAt"),
        false
      FROM refs r
      LEFT JOIN ref_apps a ON a.referral_id = r.id
      LEFT JOIN selection_decisions d ON d.application_id = a.id
      WHERE r.status IN ('SELECTED', 'HIRED', 'REJECTED')`,
    Prisma.sql`
      SELECT 'rec-ref-status-' || r.id || '-' || r.status, r."updatedAt", false
      FROM refs r
      WHERE r.status IN ('UNDER_REVIEW', 'SHORTLISTED', 'INTERVIEW')
        AND NOT EXISTS (SELECT 1 FROM ref_stages s WHERE s.referral_id = r.id)`,
    Prisma.sql`
      SELECT 'rew-' || w.id || '-' || w.status, w."updatedAt", false
      FROM reward_tracking w
      JOIN refs r ON r.id = w.referral_id
      WHERE w.status IN ('ELIGIBLE', 'PENDING_APPROVAL', 'APPROVED', 'PAID', 'DISPUTED')`,
    // The list rounds to whole hours and shows a lock with 12 or fewer left
    Prisma.sql`
      SELECT 'scope-exp-' || id, "createdAt", false
      FROM (
        SELECT id, "createdAt", ownership_expires_at
        FROM claim_scopes
        WHERE owned_by_recruiter_id = ${recruiterId}::uuid
          AND ownership_expires_at > (now() AT TIME ZONE 'UTC')
        ORDER BY ownership_expires_at
        LIMIT 10
      ) scopes
      WHERE ownership_expires_at < (now() AT TIME ZONE 'UTC') + interval '12 hours 30 minutes'`,
    Prisma.sql`(
      SELECT 'rec-mandate-' || id, joined_at, false
      FROM mandate_participations
      WHERE recruiter_id = ${recruiterId}::uuid AND status = 'ACTIVE'
      ORDER BY joined_at DESC
      LIMIT 15
    )`,
  ];
  return countUnread({ tables, items }, readState);
}

// ── Candidate ─────────────────────────────────────────────────────

export function candidateUnreadCountSql(
  identity: CandidateIdentity,
  readState: ReadState,
): Prisma.Sql {
  const { tables, items } = ownApplications(identity, 'cand', 30);
  if (identity.canSeePrivateLinks) {
    items.push(
      Prisma.sql`
        SELECT 'cand-consent-' ||
            CASE status WHEN 'PENDING' THEN '' ELSE lower(status::text) || '-' END || id,
          CASE status WHEN 'PENDING' THEN requested_at ELSE COALESCE(responded_at, requested_at) END,
          false
        FROM (
          SELECT id, status, requested_at, responded_at
          FROM candidate_consents
          WHERE candidate_profile_id = ANY(${identity.candidateIds}::uuid[])
          ORDER BY requested_at DESC
          LIMIT 25
        ) consents
        WHERE status IN ('PENDING', 'ACCEPTED', 'DECLINED')`,
      Prisma.sql`
        SELECT 'cand-ref-status-' || id || '-' || status, "updatedAt", false
        FROM (
          SELECT id, status, "updatedAt"
          FROM referrals
          WHERE candidate_profile_id = ANY(${identity.candidateIds}::uuid[])
          ORDER BY "updatedAt" DESC
          LIMIT 25
        ) refs
        WHERE status IN ('UNDER_REVIEW', 'SHORTLISTED', 'INTERVIEW', 'SELECTED', 'REJECTED', 'HIRED')
          AND NOT EXISTS (SELECT 1 FROM own_apps a WHERE a.referral_id = refs.id)`,
    );
  }
  return countUnread({ tables, items }, readState);
}

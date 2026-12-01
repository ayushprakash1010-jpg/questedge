-- Decouple platform support privileges (SUPPORT_ADMIN / SUPPORT_REP) from tenant/portal roles
ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "support_role" "Role",
  ADD COLUMN IF NOT EXISTS "is_platform_only" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS "users_support_role_idx" ON "users"("support_role");

-- Safely backfill existing support staff so dedicated QuestEdge Platform accounts
-- are marked is_platform_only=true and shadow rows stop overriding Recruiter/Candidate portals.
UPDATE "users" AS u
SET
  "support_role" = COALESCE(u."support_role", u."role"),
  "is_platform_only" = CASE
    WHEN o."name" = 'QuestEdge Platform' THEN true
    ELSE u."is_platform_only"
  END
FROM "organizations" AS o
WHERE u."orgId" = o."id"
  AND u."role" IN ('SUPPORT_ADMIN', 'SUPPORT_REP');

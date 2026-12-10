-- Add shareable public URL slug to mandates and backfill existing rows
ALTER TABLE "mandates" ADD COLUMN IF NOT EXISTS "public_slug" TEXT;

UPDATE "mandates"
SET "public_slug" = COALESCE(
  NULLIF(
    TRIM(BOTH '-' FROM LEFT(TRIM(BOTH '-' FROM regexp_replace(lower("title"), '[^a-z0-9]+', '-', 'g')), 60)),
    ''
  ),
  'role'
) || '-' || LEFT("id"::text, 8)
WHERE "public_slug" IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "mandates_public_slug_key" ON "mandates"("public_slug");

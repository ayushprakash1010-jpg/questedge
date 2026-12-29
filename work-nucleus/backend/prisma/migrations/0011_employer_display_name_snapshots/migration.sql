-- Additive migration: save the employer name shown to the candidate on offers, background checks
-- and joining records, so letters and links keep it when a client profile is edited later.
-- Nullable with no default: existing rows stay NULL and the app falls back to the job's current
-- public employer name.
ALTER TABLE "offers" ADD COLUMN IF NOT EXISTS "employer_display_name" TEXT;
ALTER TABLE "bgv_profiles" ADD COLUMN IF NOT EXISTS "employer_display_name" TEXT;
ALTER TABLE "candidate_joinings" ADD COLUMN IF NOT EXISTS "employer_display_name" TEXT;

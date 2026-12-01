-- Add optional public company profile fields for onboarding, workspace profile, and marketplace visibility
ALTER TABLE "organizations"
  ADD COLUMN IF NOT EXISTS "description" TEXT,
  ADD COLUMN IF NOT EXISTS "website" TEXT,
  ADD COLUMN IF NOT EXISTS "location" TEXT,
  ADD COLUMN IF NOT EXISTS "company_size" TEXT;

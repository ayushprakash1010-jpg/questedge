-- Add education summary to candidates table so Job Board & AI-parsed resumes populate Profile -> Background
ALTER TABLE "candidates" ADD COLUMN IF NOT EXISTS "education" TEXT;

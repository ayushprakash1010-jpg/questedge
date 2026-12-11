-- Additive nullable columns for resume-first onboarding & resume-backed AI evaluation
ALTER TABLE "candidate_profiles" ADD COLUMN IF NOT EXISTS "resume_summary" TEXT;
ALTER TABLE "recruiter_profiles" ADD COLUMN IF NOT EXISTS "resume_url" TEXT;
ALTER TABLE "recruiter_profiles" ADD COLUMN IF NOT EXISTS "ai_resume_eval" JSONB;

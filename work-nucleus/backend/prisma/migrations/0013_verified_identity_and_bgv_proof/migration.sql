-- Additive migration: every column is nullable or has a default, nothing is rewritten or dropped,
-- so it can run before the new code is live and existing rows keep working.

-- Accounts: the address someone typed at sign-up but hasn't confirmed. It is kept apart from "email",
-- which is used to find accounts and referrals, and is only for contacting the person.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "unverified_email" TEXT;
ALTER TABLE "recruiter_profiles" ADD COLUMN IF NOT EXISTS "unverified_email" TEXT;
ALTER TABLE "candidate_profiles" ADD COLUMN IF NOT EXISTS "unverified_email" TEXT;

-- Guest applications that use an existing account's email: the emailed confirmation link (stored
-- hashed), which account it was sent for, and the resume held back until it is confirmed. No foreign
-- key on the account, so deleting an account can't block on an unconfirmed application.
ALTER TABLE "candidate_applications" ADD COLUMN IF NOT EXISTS "guest_confirm_token_hash" TEXT;
ALTER TABLE "candidate_applications" ADD COLUMN IF NOT EXISTS "guest_confirm_expires_at" TIMESTAMP(3);
ALTER TABLE "candidate_applications" ADD COLUMN IF NOT EXISTS "guest_confirm_profile_id" UUID;
ALTER TABLE "candidate_applications" ADD COLUMN IF NOT EXISTS "guest_confirmed_at" TIMESTAMP(3);
ALTER TABLE "candidate_applications" ADD COLUMN IF NOT EXISTS "guest_resume_url" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "candidate_applications_guest_confirm_token_hash_key" ON "candidate_applications"("guest_confirm_token_hash");

-- Background checks: who consented, to which notice and from where, and how many codes were tried.
-- Consents given earlier stay NULL.
ALTER TABLE "bgv_profiles" ADD COLUMN IF NOT EXISTS "consent_otp_sent_at" TIMESTAMP(3);
ALTER TABLE "bgv_profiles" ADD COLUMN IF NOT EXISTS "consent_otp_attempts" INTEGER DEFAULT 0;
ALTER TABLE "bgv_profiles" ADD COLUMN IF NOT EXISTS "consent_signed_name" TEXT;
ALTER TABLE "bgv_profiles" ADD COLUMN IF NOT EXISTS "consent_notice_version" TEXT;
ALTER TABLE "bgv_profiles" ADD COLUMN IF NOT EXISTS "consent_ip" TEXT;
ALTER TABLE "bgv_profiles" ADD COLUMN IF NOT EXISTS "consent_user_agent" TEXT;

-- Roles: whether the hiring manager agreed to WhatsApp updates. Off for every existing role.
ALTER TABLE "mandates" ADD COLUMN IF NOT EXISTS "hiring_manager_whatsapp_opt_in" BOOLEAN NOT NULL DEFAULT false;

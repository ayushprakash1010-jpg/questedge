-- Additive migration: every column is nullable, nothing is rewritten or dropped, so it can run
-- before the new code is live and existing rows keep working.

-- Offer acceptance: the one-time code emailed to the candidate (stored hashed) and where the
-- acceptance came from. Offers accepted earlier stay NULL.
ALTER TABLE "offers" ADD COLUMN IF NOT EXISTS "accept_code_hash" TEXT;
ALTER TABLE "offers" ADD COLUMN IF NOT EXISTS "accept_code_sent_at" TIMESTAMP(3);
ALTER TABLE "offers" ADD COLUMN IF NOT EXISTS "accept_code_expires_at" TIMESTAMP(3);
ALTER TABLE "offers" ADD COLUMN IF NOT EXISTS "accept_code_attempts" INTEGER DEFAULT 0;
ALTER TABLE "offers" ADD COLUMN IF NOT EXISTS "accepted_ip" TEXT;
ALTER TABLE "offers" ADD COLUMN IF NOT EXISTS "accepted_user_agent" TEXT;

-- Referral: the bounty terms agreed when the scout referred the candidate. A NULL amount marks a
-- referral made before this migration, which keeps using the role's current terms.
ALTER TABLE "referrals" ADD COLUMN IF NOT EXISTS "agreed_reward_amount" DECIMAL(12,2);
ALTER TABLE "referrals" ADD COLUMN IF NOT EXISTS "agreed_reward_type" TEXT;
ALTER TABLE "referrals" ADD COLUMN IF NOT EXISTS "agreed_currency" TEXT;

-- Referral: how many times the company has answered "still in process" to a hire check.
ALTER TABLE "referrals" ADD COLUMN IF NOT EXISTS "in_process_replies" INTEGER DEFAULT 0;

-- Reward: who approved the payout. Rewards approved earlier stay NULL. No foreign key, so removing
-- a staff account later can't block on this record or clear it.
ALTER TABLE "reward_tracking" ADD COLUMN IF NOT EXISTS "approved_by_id" UUID;

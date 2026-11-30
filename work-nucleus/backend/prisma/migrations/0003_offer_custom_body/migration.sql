-- Persist finalized AI or custom offer letter body alongside rendered PDF
ALTER TABLE "offers" ADD COLUMN IF NOT EXISTS "custom_body" TEXT;

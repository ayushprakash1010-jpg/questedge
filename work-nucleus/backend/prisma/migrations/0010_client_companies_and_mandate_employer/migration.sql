-- Additive migration: support recruitment agencies & client companies under a single Organization
-- plus confidential/blind posting overrides and internal-only mandate notes.

DO $$ BEGIN
  CREATE TYPE "ClientCompanyKind" AS ENUM ('CLIENT_COMPANY', 'PARTNER_AGENCY');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "client_companies" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "org_id" UUID NOT NULL,
  "kind" "ClientCompanyKind" NOT NULL DEFAULT 'CLIENT_COMPANY',
  "parent_id" UUID,
  "name" TEXT NOT NULL,
  "industry" TEXT,
  "description" TEXT,
  "website" TEXT,
  "location" TEXT,
  "company_size" TEXT,
  "internal_code" TEXT,
  "contact_name" TEXT,
  "contact_email" TEXT,
  "contact_phone" TEXT,
  "internal_notes" TEXT,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "client_companies_pkey" PRIMARY KEY ("id")
);

DO $$ BEGIN
  ALTER TABLE "client_companies"
    ADD CONSTRAINT "client_companies_org_id_fkey"
    FOREIGN KEY ("org_id") REFERENCES "organizations"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "client_companies"
    ADD CONSTRAINT "client_companies_parent_id_fkey"
    FOREIGN KEY ("parent_id") REFERENCES "client_companies"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS "client_companies_org_id_kind_idx" ON "client_companies"("org_id", "kind");
CREATE INDEX IF NOT EXISTS "client_companies_org_id_is_active_idx" ON "client_companies"("org_id", "is_active");
CREATE INDEX IF NOT EXISTS "client_companies_parent_id_idx" ON "client_companies"("parent_id");

ALTER TABLE "mandates"
  ADD COLUMN IF NOT EXISTS "client_company_id" UUID,
  ADD COLUMN IF NOT EXISTS "partner_agency_id" UUID,
  ADD COLUMN IF NOT EXISTS "hide_client_identity" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "display_company_name" TEXT,
  ADD COLUMN IF NOT EXISTS "display_company_description" TEXT,
  ADD COLUMN IF NOT EXISTS "show_posted_via" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "internal_ref_code" TEXT,
  ADD COLUMN IF NOT EXISTS "internal_notes" TEXT;

DO $$ BEGIN
  ALTER TABLE "mandates"
    ADD CONSTRAINT "mandates_client_company_id_fkey"
    FOREIGN KEY ("client_company_id") REFERENCES "client_companies"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "mandates"
    ADD CONSTRAINT "mandates_partner_agency_id_fkey"
    FOREIGN KEY ("partner_agency_id") REFERENCES "client_companies"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS "mandates_org_id_client_company_id_idx" ON "mandates"("org_id", "client_company_id");
CREATE INDEX IF NOT EXISTS "mandates_org_id_partner_agency_id_idx" ON "mandates"("org_id", "partner_agency_id");

-- Persist read states & mark-all-read watermarks for virtual notifications (Recruiter / Candidate)
CREATE TABLE IF NOT EXISTS "notification_read_states" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "principal_key" TEXT NOT NULL,
    "item_id" TEXT NOT NULL,
    "read_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_read_states_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "notification_read_states_principal_key_item_id_key"
    ON "notification_read_states"("principal_key", "item_id");

CREATE INDEX IF NOT EXISTS "notification_read_states_principal_key_idx"
    ON "notification_read_states"("principal_key");

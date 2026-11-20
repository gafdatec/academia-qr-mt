-- B11 · notifications and email outbox (ARQUITECTURA §7.4)

-- AlterTable
ALTER TABLE "notifications" ADD COLUMN "dedupe_key" VARCHAR(200);

-- CreateIndex
CREATE UNIQUE INDEX "notifications_dedupe_key_key" ON "notifications"("dedupe_key");

-- CreateIndex
CREATE INDEX "notifications_user_id_created_at_idx" ON "notifications"("user_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "email_outbox_status_sent_at_idx" ON "email_outbox"("status", "sent_at");

-- A sending row (PROCESSING) always has an attempt counted; SENT rows always have a send time.
ALTER TABLE public.email_outbox
  ADD CONSTRAINT email_outbox_processing_attempt_chk CHECK (status <> 'PROCESSING' OR attempts >= 1),
  ADD CONSTRAINT email_outbox_sent_at_chk CHECK (status <> 'SENT' OR sent_at IS NOT NULL);

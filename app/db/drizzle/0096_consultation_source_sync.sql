-- Before main was merged in, this branch shipped the same changes as migration 0094. Some
-- databases (preview deployments, the test database) applied it under that number, so this one
-- must also work when the table, columns and indexes already exist.
CREATE TABLE IF NOT EXISTS "parked_source_consultation" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "parked_source_consultation_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"tenant_id" varchar(255) NOT NULL,
	"source_id" integer NOT NULL,
	"source_version" integer NOT NULL,
	"source_hash" varchar(64) NOT NULL,
	"visit_source_id" integer NOT NULL,
	"message" jsonb NOT NULL,
	"parked_on" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "clinical_note" ADD COLUMN IF NOT EXISTS "source_id" integer;--> statement-breakpoint
ALTER TABLE "clinical_note" ADD COLUMN IF NOT EXISTS "source_version" integer;--> statement-breakpoint
ALTER TABLE "clinical_note" ADD COLUMN IF NOT EXISTS "source_hash" varchar(64);--> statement-breakpoint
ALTER TABLE "clinical_note" ADD COLUMN IF NOT EXISTS "source_consultation_id" integer;--> statement-breakpoint
ALTER TABLE "patient_vital_sign" ADD COLUMN IF NOT EXISTS "source_consultation_id" integer;--> statement-breakpoint
ALTER TABLE "visit_diagnosis" ADD COLUMN IF NOT EXISTS "source_consultation_id" integer;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "parked_source_consultation_tenant_source_idx" ON "parked_source_consultation" USING btree ("tenant_id","source_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "parked_source_consultation_tenant_visit_idx" ON "parked_source_consultation" USING btree ("tenant_id","visit_source_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "clinical_note_tenant_source_idx" ON "clinical_note" USING btree ("tenant_id","source_id") WHERE "clinical_note"."source_id" is not null;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "clinical_note_tenant_source_consultation_idx" ON "clinical_note" USING btree ("tenant_id","source_consultation_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "patient_vital_sign_tenant_source_consultation_idx" ON "patient_vital_sign" USING btree ("tenant_id","source_consultation_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "visit_diagnosis_tenant_source_consultation_idx" ON "visit_diagnosis" USING btree ("tenant_id","source_consultation_id");
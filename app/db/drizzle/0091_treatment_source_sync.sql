CREATE TABLE "parked_source_treatment_record" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "parked_source_treatment_record_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"tenant_id" varchar(255) NOT NULL,
	"record_type" varchar(20) NOT NULL,
	"source_id" integer NOT NULL,
	"source_version" integer NOT NULL,
	"source_hash" varchar(64) NOT NULL,
	"waits_for" varchar(20) NOT NULL,
	"waits_for_source_id" integer NOT NULL,
	"mrn" varchar(20),
	"message" jsonb NOT NULL,
	"parked_on" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "patient_treatment_plan_session" DROP CONSTRAINT "patient_treatment_plan_session_completion_check";--> statement-breakpoint
ALTER TABLE "patient_treatment_plan" ADD COLUMN "source_id" integer;--> statement-breakpoint
ALTER TABLE "patient_treatment_plan" ADD COLUMN "source_version" integer;--> statement-breakpoint
ALTER TABLE "patient_treatment_plan" ADD COLUMN "source_hash" varchar(64);--> statement-breakpoint
ALTER TABLE "patient_treatment_plan_session" ADD COLUMN "source_id" integer;--> statement-breakpoint
ALTER TABLE "patient_treatment_plan_session" ADD COLUMN "source_version" integer;--> statement-breakpoint
ALTER TABLE "patient_treatment_plan_session" ADD COLUMN "source_hash" varchar(64);--> statement-breakpoint
CREATE UNIQUE INDEX "parked_source_treatment_record_tenant_record_idx" ON "parked_source_treatment_record" USING btree ("tenant_id","record_type","source_id");--> statement-breakpoint
CREATE INDEX "parked_source_treatment_record_tenant_waits_for_idx" ON "parked_source_treatment_record" USING btree ("tenant_id","waits_for","waits_for_source_id");--> statement-breakpoint
CREATE INDEX "parked_source_treatment_record_tenant_mrn_idx" ON "parked_source_treatment_record" USING btree ("tenant_id",lower("mrn"));--> statement-breakpoint
CREATE UNIQUE INDEX "patient_treatment_plan_tenant_source_idx" ON "patient_treatment_plan" USING btree ("tenant_id","source_id") WHERE "patient_treatment_plan"."source_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "patient_treatment_plan_session_tenant_source_idx" ON "patient_treatment_plan_session" USING btree ("tenant_id","source_id") WHERE "patient_treatment_plan_session"."source_id" is not null;--> statement-breakpoint
ALTER TABLE "patient_treatment_plan_session" ADD CONSTRAINT "patient_treatment_plan_session_completion_check" CHECK ((
    "patient_treatment_plan_session"."completion_status" = 'PENDING' and "patient_treatment_plan_session"."completion_source" is null
    and "patient_treatment_plan_session"."completed_visit_id" is null and "patient_treatment_plan_session"."completed_at" is null
  ) or (
    "patient_treatment_plan_session"."completion_status" = 'COMPLETED' and "patient_treatment_plan_session"."completion_source" is not null and (
      ("patient_treatment_plan_session"."completion_source" = 'VISIT' and "patient_treatment_plan_session"."completed_visit_id" is not null and "patient_treatment_plan_session"."completed_at" is not null)
      or ("patient_treatment_plan_session"."completion_source" = 'LEGACY_IMPORT' and "patient_treatment_plan_session"."completed_visit_id" is null)
      or "patient_treatment_plan_session"."completion_source" = 'SOURCE_SYNC'
    )
  ));
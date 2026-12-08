CREATE TABLE "parked_source_visit" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "parked_source_visit_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"tenant_id" varchar(255) NOT NULL,
	"source_id" integer NOT NULL,
	"source_version" integer NOT NULL,
	"source_hash" varchar(64) NOT NULL,
	"patient_source_id" integer NOT NULL,
	"mrn" varchar(20),
	"message" jsonb NOT NULL,
	"parked_on" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "patient" ADD COLUMN "source_id" integer;--> statement-breakpoint
ALTER TABLE "patient" ADD COLUMN "source_version" integer;--> statement-breakpoint
ALTER TABLE "patient" ADD COLUMN "source_hash" varchar(64);--> statement-breakpoint
CREATE UNIQUE INDEX "parked_source_visit_tenant_source_idx" ON "parked_source_visit" USING btree ("tenant_id","source_id");--> statement-breakpoint
CREATE INDEX "parked_source_visit_tenant_patient_idx" ON "parked_source_visit" USING btree ("tenant_id","patient_source_id");--> statement-breakpoint
CREATE INDEX "parked_source_visit_tenant_mrn_idx" ON "parked_source_visit" USING btree ("tenant_id",lower("mrn"));--> statement-breakpoint
CREATE UNIQUE INDEX "patient_tenant_source_idx" ON "patient" USING btree ("tenant_id","source_id") WHERE "patient"."source_id" is not null;
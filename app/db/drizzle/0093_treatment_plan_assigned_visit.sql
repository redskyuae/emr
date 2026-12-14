ALTER TABLE "patient_treatment_plan" ADD COLUMN "assigned_visit_id" integer;--> statement-breakpoint
ALTER TABLE "patient_treatment_plan" ADD COLUMN "source_visit_id" integer;--> statement-breakpoint
ALTER TABLE "patient_treatment_plan" ADD CONSTRAINT "patient_treatment_plan_assigned_visit_id_visit_id_fk" FOREIGN KEY ("assigned_visit_id") REFERENCES "public"."visit"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "patient_treatment_plan_tenant_assigned_visit_idx" ON "patient_treatment_plan" USING btree ("tenant_id","assigned_visit_id");
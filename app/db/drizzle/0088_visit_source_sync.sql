ALTER TABLE "visit" ADD COLUMN "source_id" integer;--> statement-breakpoint
ALTER TABLE "visit" ADD COLUMN "source_version" integer;--> statement-breakpoint
ALTER TABLE "visit" ADD COLUMN "source_hash" varchar(64);--> statement-breakpoint
CREATE UNIQUE INDEX "visit_tenant_source_idx" ON "visit" USING btree ("tenant_id","source_id") WHERE "visit"."source_id" is not null;
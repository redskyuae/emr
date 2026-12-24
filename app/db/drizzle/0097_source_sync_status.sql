CREATE TABLE "source_sync_status" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "source_sync_status_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"tenant_id" varchar(255) NOT NULL,
	"last_outcome" varchar(20) NOT NULL,
	"last_synced_on" timestamp with time zone NOT NULL,
	"last_succeeded_on" timestamp with time zone,
	CONSTRAINT "source_sync_status_last_outcome_check" CHECK ("source_sync_status"."last_outcome" in ('SUCCEEDED', 'FAILED'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "source_sync_status_tenant_idx" ON "source_sync_status" USING btree ("tenant_id");
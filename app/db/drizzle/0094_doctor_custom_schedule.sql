CREATE TABLE "doctor_custom_schedule" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "doctor_custom_schedule_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"type" varchar(20) NOT NULL,
	"reason" varchar(100),
	"tenant_id" varchar(255) NOT NULL,
	"doctor_id" integer NOT NULL,
	"to_date" date NOT NULL,
	"from_date" date NOT NULL,
	"is_deleted" boolean DEFAULT false NOT NULL,
	"created_on" timestamp with time zone DEFAULT now() NOT NULL,
	"modified_on" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_on" timestamp with time zone,
	CONSTRAINT "doctor_custom_schedule_type_check" CHECK ("doctor_custom_schedule"."type" in ('HOURS', 'WEEK_OFF', 'LEAVE')),
	CONSTRAINT "doctor_custom_schedule_dates_check" CHECK ("doctor_custom_schedule"."to_date" >= "doctor_custom_schedule"."from_date")
);
--> statement-breakpoint
CREATE TABLE "doctor_custom_schedule_rota" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "doctor_custom_schedule_rota_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"tenant_id" varchar(255) NOT NULL,
	"doctor_rota_id" integer NOT NULL,
	"doctor_custom_schedule_id" integer NOT NULL,
	"is_deleted" boolean DEFAULT false NOT NULL,
	"created_on" timestamp with time zone DEFAULT now() NOT NULL,
	"modified_on" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_on" timestamp with time zone
);
--> statement-breakpoint
DROP INDEX "doctor_schedule_rota_active_idx";--> statement-breakpoint
ALTER TABLE "doctor_schedule" ADD COLUMN "cycle_weeks" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "doctor_schedule_rota" ADD COLUMN "cycle_day" integer;--> statement-breakpoint
ALTER TABLE "doctor_custom_schedule" ADD CONSTRAINT "doctor_custom_schedule_doctor_id_doctor_id_fk" FOREIGN KEY ("doctor_id") REFERENCES "public"."doctor"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "doctor_custom_schedule_rota" ADD CONSTRAINT "doctor_custom_schedule_rota_doctor_rota_id_doctor_rota_id_fk" FOREIGN KEY ("doctor_rota_id") REFERENCES "public"."doctor_rota"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "doctor_custom_schedule_rota" ADD CONSTRAINT "doctor_custom_schedule_rota_doctor_custom_schedule_id_doctor_custom_schedule_id_fk" FOREIGN KEY ("doctor_custom_schedule_id") REFERENCES "public"."doctor_custom_schedule"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "doctor_custom_schedule_tenant_doctor_dates_idx" ON "doctor_custom_schedule" USING btree ("tenant_id","doctor_id","to_date");--> statement-breakpoint
CREATE UNIQUE INDEX "doctor_custom_schedule_rota_active_idx" ON "doctor_custom_schedule_rota" USING btree ("doctor_custom_schedule_id","doctor_rota_id") WHERE "doctor_custom_schedule_rota"."is_deleted" = false;--> statement-breakpoint
CREATE UNIQUE INDEX "doctor_schedule_rota_active_idx" ON "doctor_schedule_rota" USING btree ("doctor_schedule_id","doctor_rota_id",coalesce("cycle_day", -1)) WHERE "doctor_schedule_rota"."is_deleted" = false;--> statement-breakpoint
ALTER TABLE "doctor_schedule" ADD CONSTRAINT "doctor_schedule_cycle_weeks_check" CHECK ("doctor_schedule"."cycle_weeks" in (1, 2));--> statement-breakpoint
ALTER TABLE "doctor_schedule_rota" ADD CONSTRAINT "doctor_schedule_rota_cycle_day_check" CHECK ("doctor_schedule_rota"."cycle_day" between 0 and 13);
ALTER TABLE "treatment" ADD COLUMN "charge_item_id" integer;--> statement-breakpoint
ALTER TABLE "treatment" ADD CONSTRAINT "treatment_charge_item_id_charge_item_id_fk" FOREIGN KEY ("charge_item_id") REFERENCES "public"."charge_item"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "treatment_charge_item_idx" ON "treatment" USING btree ("charge_item_id");--> statement-breakpoint
-- A Charge Item now has one price. Patients were charged the Cash Price where one was set, so it becomes the price.
UPDATE "charge_item" SET "unit_price" = "cash_price" WHERE "cash_price" IS NOT NULL AND "cash_price" <> "unit_price";

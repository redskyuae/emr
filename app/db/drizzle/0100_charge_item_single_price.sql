-- Before main was merged in, this branch shipped the same changes under earlier numbers (0094,
-- 0096 and 0097). Some databases applied them then and run them again under this number, so each
-- step must also work when it is already done.
-- A Charge Item now has one price. Patients were charged the Cash Price where one was set, so it
-- becomes the price. This happens only together with adding the column: on a second run it would
-- undo every price changed since the first.
DO $$
BEGIN
	IF NOT EXISTS (
		SELECT 1 FROM "pg_attribute"
		WHERE "attrelid" = '"treatment"'::regclass AND "attname" = 'charge_item_id' AND NOT "attisdropped"
	) THEN
		UPDATE "charge_item" SET "unit_price" = "cash_price" WHERE "cash_price" IS NOT NULL AND "cash_price" <> "unit_price";
		ALTER TABLE "treatment" ADD COLUMN "charge_item_id" integer;
		ALTER TABLE "treatment" ADD CONSTRAINT "treatment_charge_item_id_charge_item_id_fk" FOREIGN KEY ("charge_item_id") REFERENCES "public"."charge_item"("id") ON DELETE no action ON UPDATE no action;
	END IF;
END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "treatment_charge_item_idx" ON "treatment" USING btree ("charge_item_id");

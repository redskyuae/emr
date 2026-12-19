-- Adds the Permissions behind editing and deleting an Appointment. New onboardings seed these
-- via seedPermissionCatalogue(); this migration keeps existing databases in sync.
-- Idempotent via ON CONFLICT DO NOTHING.
INSERT INTO "permission" ("module", "resource", "action", "name", "description")
VALUES
  ('appointments', 'appointment', 'update', 'appointment:update', 'Edit Appointment booking details.'),
  ('appointments', 'appointment', 'delete', 'appointment:delete', 'Delete Appointments.')
ON CONFLICT ("name") DO NOTHING;
--> statement-breakpoint
-- A Role (System or custom) that books Appointments may also correct the details it booked.
-- Deleting stays with the Tenant Admin until a Tenant grants it in the Role editor.
INSERT INTO "role_permission" ("tenant_id", "role_id", "permission_id")
SELECT "role"."tenant_id", "role"."id", "granted"."id"
FROM "permission" AS "source"
INNER JOIN "role_permission" AS "existing" ON "existing"."permission_id" = "source"."id"
INNER JOIN "role" ON "role"."id" = "existing"."role_id" AND "role"."is_deleted" = false
INNER JOIN "permission" AS "granted"
  ON "granted"."name" = 'appointment:update' AND "granted"."is_active" = true
WHERE "source"."name" = 'appointment:create'
  AND "source"."is_active" = true
ON CONFLICT ("role_id", "permission_id") DO NOTHING;
--> statement-breakpoint
-- Tenant Admin System Roles get both, matching the full-access default onboarding applies.
INSERT INTO "role_permission" ("tenant_id", "role_id", "permission_id")
SELECT "role"."tenant_id", "role"."id", "permission"."id"
FROM "role"
CROSS JOIN "permission"
WHERE "role"."code" = 'TENANT_ADMIN'
  AND "role"."is_system" = true
  AND "role"."is_deleted" = false
  AND "permission"."is_active" = true
  AND "permission"."name" IN ('appointment:update', 'appointment:delete')
ON CONFLICT ("role_id", "permission_id") DO NOTHING;

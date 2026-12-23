import { sql } from 'drizzle-orm';
import { boolean, check, date, integer, pgTable, uniqueIndex, varchar } from 'drizzle-orm/pg-core';

import { doctor as doctorTable } from './doctor';
import { doctorRota as doctorRotaTable } from './doctor-rota';
import { masterColumns } from './helpers';

const { id, isDeleted, createdOn, modifiedOn, deletedOn } = masterColumns();

export const doctorSchedule = pgTable(
  'doctor_schedule',
  {
    id,
    tenantId: varchar('tenant_id', { length: 255 }).notNull(),
    doctorId: integer('doctor_id')
      .notNull()
      .references(() => doctorTable.id),
    slotToDate: date('slot_to_date').notNull(),
    slotFromDate: date('slot_from_date').notNull(),
    // How many weeks the pattern of working days runs before it repeats.
    cycleWeeks: integer('cycle_weeks').notNull().default(1),
    slotDurationMinutes: integer('slot_duration_minutes').notNull(),
    isActive: boolean('is_active').notNull().default(true),
    isDeleted,
    createdOn,
    modifiedOn,
    deletedOn,
  },
  (table) => ({
    cycleWeeksCheck: check('doctor_schedule_cycle_weeks_check', sql`${table.cycleWeeks} in (1, 2)`),
  })
);

export const doctorScheduleRota = pgTable(
  'doctor_schedule_rota',
  {
    id,
    tenantId: varchar('tenant_id', { length: 255 }).notNull(),
    doctorRotaId: integer('doctor_rota_id')
      .notNull()
      .references(() => doctorRotaTable.id),
    doctorScheduleId: integer('doctor_schedule_id')
      .notNull()
      .references(() => doctorSchedule.id),
    // The day of the cycle this DoctorRota is worked, 0 being its first Monday. Null means every
    // day, which is what every link made before Regular Schedules had a pattern means.
    cycleDay: integer('cycle_day'),
    isDeleted,
    createdOn,
    modifiedOn,
    deletedOn,
  },
  (table) => ({
    scheduleRotaUniqueIdx: uniqueIndex('doctor_schedule_rota_active_idx')
      .on(table.doctorScheduleId, table.doctorRotaId, sql`coalesce(${table.cycleDay}, -1)`)
      .where(sql`${table.isDeleted} = false`),
    cycleDayCheck: check(
      'doctor_schedule_rota_cycle_day_check',
      sql`${table.cycleDay} between 0 and 13`
    ),
  })
);

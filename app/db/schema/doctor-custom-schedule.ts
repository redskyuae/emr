import { sql } from 'drizzle-orm';
import { check, date, index, integer, pgTable, uniqueIndex, varchar } from 'drizzle-orm/pg-core';

import { doctor as doctorTable } from './doctor';
import { doctorRota as doctorRotaTable } from './doctor-rota';
import { masterColumns } from './helpers';

const { id, isDeleted, createdOn, modifiedOn, deletedOn } = masterColumns();

export const doctorCustomSchedule = pgTable(
  'doctor_custom_schedule',
  {
    id,
    type: varchar({ length: 20, enum: ['HOURS', 'WEEK_OFF', 'LEAVE'] }).notNull(),
    reason: varchar({ length: 100 }),
    tenantId: varchar('tenant_id', { length: 255 }).notNull(),
    doctorId: integer('doctor_id')
      .notNull()
      .references(() => doctorTable.id),
    toDate: date('to_date').notNull(),
    fromDate: date('from_date').notNull(),
    isDeleted,
    createdOn,
    modifiedOn,
    deletedOn,
  },
  (table) => ({
    typeCheck: check(
      'doctor_custom_schedule_type_check',
      sql`${table.type} in ('HOURS', 'WEEK_OFF', 'LEAVE')`
    ),
    datesCheck: check(
      'doctor_custom_schedule_dates_check',
      sql`${table.toDate} >= ${table.fromDate}`
    ),
    tenantDoctorDatesIdx: index('doctor_custom_schedule_tenant_doctor_dates_idx').on(
      table.tenantId,
      table.doctorId,
      table.toDate
    ),
  })
);

export const doctorCustomScheduleRota = pgTable(
  'doctor_custom_schedule_rota',
  {
    id,
    tenantId: varchar('tenant_id', { length: 255 }).notNull(),
    doctorRotaId: integer('doctor_rota_id')
      .notNull()
      .references(() => doctorRotaTable.id),
    doctorCustomScheduleId: integer('doctor_custom_schedule_id')
      .notNull()
      .references(() => doctorCustomSchedule.id),
    isDeleted,
    createdOn,
    modifiedOn,
    deletedOn,
  },
  (table) => ({
    scheduleRotaUniqueIdx: uniqueIndex('doctor_custom_schedule_rota_active_idx')
      .on(table.doctorCustomScheduleId, table.doctorRotaId)
      .where(sql`${table.isDeleted} = false`),
  })
);

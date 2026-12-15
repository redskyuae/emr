// The Therapist Day Schedule download: one day of the Therapist Day View as a PDF (a section per
// Therapist) or an Excel workbook (a Summary sheet and the whole Schedule). Times, durations and
// services read exactly as they do on the board.

import type { Worksheet } from 'exceljs';

import type { ExportBrand } from '@/app/api/lib/export/export-brand';
import { createPdfReport, type PdfReportColumn } from '@/app/api/lib/export/pdf-report';
import {
  appointmentServiceLabel,
  appointmentTimeRange,
  formatBookingTime,
  formatClockTime,
  formatDuration,
  patientFullName,
} from '../appointment-schedule-time';
import type { TherapistDaySchedule } from '../queries/get-therapist-day-schedule-query';
import type { Appointment } from '../schemas/appointment-schema';
import type { AppointmentExportFile, AppointmentExportFormat } from './appointment-export';

const REPORT_TITLE = 'Therapist Day Schedule';
const NO_THERAPIST = 'No Therapist assigned';
const NO_APPOINTMENTS = 'No Appointments booked on this day.';
const EXCEL_PRIMARY = 'FF193E68';
const EXCEL_MUTED = 'FF526170';

const scheduleHeaders = [
  'Time',
  'Duration',
  'Patient',
  'MRN',
  'Phone',
  'Service',
  'Booking',
  'Status',
] as const;

type ScheduleRow = Record<(typeof scheduleHeaders)[number], string>;

type TherapistDayGroup = {
  therapist: { id: number; name: string } | null;
  rows: ScheduleRow[];
  bookedMinutes: number;
  /** The first start, or null when no booking has a time. */
  firstStart: number | null;
  /** The last end, or null when any booking has no recorded end. */
  lastEnd: number | null;
};

const pdfColumns: PdfReportColumn[] = [
  { header: 'Time', width: 120 },
  { header: 'Duration', width: 58 },
  { header: 'Patient' },
  { header: 'MRN', width: 74 },
  { header: 'Phone', width: 74 },
  { header: 'Service' },
  { header: 'Booking', width: 74 },
  { header: 'Status', width: 64 },
];

function toScheduleRow(
  appointment: Appointment,
  range: ReturnType<typeof appointmentTimeRange>
): ScheduleRow {
  const duration =
    range && range.endMinutes !== null ? formatDuration(range.endMinutes - range.startMinutes) : '';

  return {
    Time: range ? formatBookingTime(range.startMinutes, range.endMinutes) : 'Time not recorded',
    Duration: duration || '—',
    Patient: patientFullName(appointment),
    MRN: appointment.patient.mrn,
    Phone: appointment.patient.phone || '—',
    Service: appointmentServiceLabel(appointment),
    Booking: appointment.bookingNumber,
    Status: appointment.appointmentStatus.name,
  };
}

function toGroup(
  therapist: TherapistDayGroup['therapist'],
  appointments: Appointment[]
): TherapistDayGroup {
  const timed = appointments
    .map((appointment) => ({ appointment, range: appointmentTimeRange(appointment) }))
    // Bookings with no time go last, in the order they were read.
    .sort((left, right) => {
      if (!left.range || !right.range) return Number(!left.range) - Number(!right.range);

      return (
        left.range.startMinutes - right.range.startMinutes ||
        left.appointment.id - right.appointment.id
      );
    });
  const ranges = timed.flatMap(({ range }) => (range ? [range] : []));
  const ends = ranges.flatMap(({ endMinutes }) => (endMinutes === null ? [] : [endMinutes]));

  return {
    therapist,
    rows: timed.map(({ appointment, range }) => toScheduleRow(appointment, range)),
    bookedMinutes: ranges.reduce(
      (total, { startMinutes, endMinutes }) =>
        endMinutes === null ? total : total + (endMinutes - startMinutes),
      0
    ),
    firstStart:
      ranges.length > 0 ? Math.min(...ranges.map(({ startMinutes }) => startMinutes)) : null,
    lastEnd: ends.length > 0 && ends.length === appointments.length ? Math.max(...ends) : null,
  };
}

/**
 * A group per Therapist in name order. Picked Therapists each get one, even with nothing booked;
 * without a pick, every Therapist with a booking does, and the Appointments with no Therapist
 * come last.
 */
export function buildTherapistDayGroups(schedule: TherapistDaySchedule): TherapistDayGroup[] {
  const byTherapist = new Map<
    number,
    { therapist: { id: number; name: string }; items: Appointment[] }
  >();
  const unassigned: Appointment[] = [];

  for (const therapist of schedule.therapists ?? []) {
    byTherapist.set(therapist.id, { therapist, items: [] });
  }

  for (const appointment of schedule.appointments) {
    if (!appointment.therapist) {
      unassigned.push(appointment);
      continue;
    }

    const entry = byTherapist.get(appointment.therapist.id) ?? {
      therapist: appointment.therapist,
      items: [],
    };
    entry.items.push(appointment);
    byTherapist.set(appointment.therapist.id, entry);
  }

  const groups = [...byTherapist.values()]
    .map(({ therapist, items }) => ({
      therapist: { ...therapist, name: singleLine(therapist.name) },
      items,
    }))
    .sort((left, right) => left.therapist.name.localeCompare(right.therapist.name))
    .map(({ therapist, items }) => toGroup(therapist, items));

  return unassigned.length > 0 && !schedule.therapists
    ? [...groups, toGroup(null, unassigned)]
    : groups;
}

function groupSummary(group: TherapistDayGroup) {
  const count = group.rows.length;
  const parts = [`${count} ${count === 1 ? 'Appointment' : 'Appointments'}`];

  if (group.bookedMinutes > 0) parts.push(`${formatDuration(group.bookedMinutes)} booked`);
  if (group.firstStart !== null) {
    parts.push(
      group.lastEnd === null
        ? `from ${formatClockTime(group.firstStart)}`
        : `${formatClockTime(group.firstStart)} – ${formatClockTime(group.lastEnd)}`
    );
  }

  return parts.join(' · ');
}

/** `Wednesday, 16 December 2026` from `2026-12-16`. */
function longDate(isoDate: string) {
  return new Date(`${isoDate}T00:00:00Z`).toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

// The PDF filter detail names at most this many Therapists, so it always fits on the first page;
// every picked Therapist still has a section of their own.
const PDF_FILTER_NAMES = 12;
// ...and at most this many characters of each, so 12 names stay within a few lines.
const PDF_FILTER_NAME_LENGTH = 60;
// Excel's default row height, in points, for one line of 11pt text.
const EXCEL_LINE_HEIGHT = 15;
// A column's width counts default-font digits; names are wider on average, so a merged cell holds
// fewer characters a line than its width. Underestimating only leaves spare space in the row.
const EXCEL_CHARACTERS_PER_WIDTH = 0.8;

/** A name on one line: a line break or run of spaces in it becomes one space. */
function singleLine(value: string) {
  return value.replace(/\s+/g, ' ').trim();
}

function shortened(value: string, maxLength: number) {
  return value.length > maxLength ? `${value.slice(0, maxLength - 1).trimEnd()}…` : value;
}

/** `All Therapists`, or the picked names, cut to `maxNames` with a count of the rest. */
function therapistFilterSummary(
  schedule: TherapistDaySchedule,
  { maxNames = Infinity, maxNameLength = Infinity } = {}
) {
  if (!schedule.therapists) return 'All Therapists';

  const names = schedule.therapists.map(({ name }) => shortened(singleLine(name), maxNameLength));

  if (names.length <= maxNames) return names.join(', ');

  return `${names.slice(0, maxNames).join(', ')} and ${names.length - maxNames} more (${names.length} Therapists)`;
}

// The Therapist column grows to fit its longest label up to this width; a longer name wraps.
const EXCEL_THERAPIST_COLUMN_MAX = 60;

/** A Therapist column wide enough for its longest label, between `minimum` and the cap. */
function therapistColumnWidth(labels: string[], minimum: number) {
  const longest = Math.max(0, ...labels.map((label) => label.length));

  return Math.min(
    EXCEL_THERAPIST_COLUMN_MAX,
    Math.max(minimum, Math.ceil(longest / EXCEL_CHARACTERS_PER_WIDTH) + 2)
  );
}

/** How many lines `text` takes when word-wrapped at `lineLength` characters. */
function wrappedLineCount(text: string, lineLength: number) {
  let lines = 1;
  let used = 0;

  for (const word of text.split(' ')) {
    const needed = used === 0 ? word.length : used + 1 + word.length;

    if (needed <= lineLength) {
      used = needed;
      continue;
    }

    // The word starts a new line, and a word longer than a line breaks across several.
    lines += used === 0 ? 0 : 1;
    lines += Math.max(0, Math.ceil(word.length / lineLength) - 1);
    used = word.length % lineLength || lineLength;
  }

  return lines;
}

export function therapistDayExportFilename(format: AppointmentExportFormat, isoDate: string) {
  return `therapist-day-schedule-${isoDate}.${format === 'excel' ? 'xlsx' : 'pdf'}`;
}

function totalBookedMinutes(groups: TherapistDayGroup[]) {
  return groups.reduce((total, group) => total + group.bookedMinutes, 0);
}

async function createTherapistDayPdf(
  schedule: TherapistDaySchedule,
  groups: TherapistDayGroup[],
  brand: ExportBrand
) {
  const date = longDate(schedule.slotDate);
  const therapistCount = groups.filter(({ therapist }) => therapist !== null).length;

  return createPdfReport({
    title: REPORT_TITLE,
    subject: `${REPORT_TITLE} for ${date}`,
    brand,
    details: [
      { label: 'Schedule date', value: date },
      { label: 'Therapists', value: String(therapistCount) },
      { label: 'Appointments', value: String(schedule.appointments.length) },
      { label: 'Booked time', value: formatDuration(totalBookedMinutes(groups)) },
      {
        label: 'Therapist filter',
        value: therapistFilterSummary(schedule, {
          maxNames: PDF_FILTER_NAMES,
          maxNameLength: PDF_FILTER_NAME_LENGTH,
        }),
        wide: true,
      },
    ],
    sections:
      groups.length > 0
        ? groups.map((group) => ({
            heading: group.therapist?.name ?? NO_THERAPIST,
            note: groupSummary(group),
            columns: pdfColumns,
            rows: group.rows.map((row) => scheduleHeaders.map((header) => row[header])),
            emptyText: NO_APPOINTMENTS,
          }))
        : [{ columns: pdfColumns, rows: [], emptyText: NO_APPOINTMENTS }],
    footerNote: `Confidential · ${brand.organizationName} · ${brand.organizationSubtitle}`,
  });
}

async function createTherapistDayExcel(
  schedule: TherapistDaySchedule,
  groups: TherapistDayGroup[],
  brand: ExportBrand
) {
  const { Workbook } = await import('exceljs');
  const workbook = new Workbook();
  workbook.company = brand.organizationName;
  workbook.creator = brand.organizationName;
  workbook.created = new Date();

  const pageSetup = {
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    orientation: 'landscape' as const,
    paperSize: 9,
    horizontalCentered: true,
    margins: { top: 0.5, bottom: 0.5, left: 0.3, right: 0.3, header: 0.2, footer: 0.2 },
  };
  const footer = `&L${brand.organizationName.replaceAll('&', '&&')}&C${REPORT_TITLE}&RPage &P of &N`;

  // Both sheets open with the same report heading: organization, title, date and filter.
  function addHeading(worksheet: Worksheet, lastColumn: string) {
    worksheet.mergeCells(`A1:${lastColumn}1`);
    worksheet.getCell('A1').value = brand.organizationName;
    worksheet.getCell('A1').font = { bold: true, size: 16, color: { argb: EXCEL_PRIMARY } };
    worksheet.mergeCells(`A2:${lastColumn}2`);
    worksheet.getCell('A2').value = `${brand.organizationSubtitle} · ${REPORT_TITLE}`;
    worksheet.getCell('A2').font = { bold: true, color: { argb: EXCEL_MUTED } };

    worksheet.getCell('A4').value = 'Schedule date';
    worksheet.getCell('A4').font = { bold: true, color: { argb: EXCEL_MUTED } };
    worksheet.getCell('B4').value = longDate(schedule.slotDate);
    worksheet.getCell('B4').font = { bold: true, color: { argb: EXCEL_PRIMARY } };
    worksheet.getCell('A5').value = 'Therapist filter';
    worksheet.getCell('A5').font = { bold: true, color: { argb: EXCEL_MUTED } };
    worksheet.mergeCells(`B5:${lastColumn}5`);
    const filter = therapistFilterSummary(schedule);
    worksheet.getCell('B5').value = filter;
    worksheet.getCell('B5').alignment = { wrapText: true, vertical: 'top' };
    // Excel does not grow a merged cell's row to fit wrapped text, so size it from the merged
    // width to show every picked Therapist, erring towards a taller row.
    const mergedWidth = worksheet.columns
      .slice(1)
      .reduce((total, column) => total + (column.width ?? 10), 0);
    const lineLength = Math.floor(mergedWidth * EXCEL_CHARACTERS_PER_WIDTH);
    worksheet.getRow(5).height = EXCEL_LINE_HEIGHT * wrappedLineCount(filter, lineLength);
    worksheet.headerFooter.oddFooter = footer;
    worksheet.headerFooter.evenFooter = footer;
  }

  // The first column of both tables: each Therapist's name, or the empty-day note.
  const therapistLabels =
    groups.length > 0
      ? groups.map((group) => group.therapist?.name ?? NO_THERAPIST)
      : [NO_APPOINTMENTS];

  // A name too long for the capped column wraps within its cell instead of being cut off.
  function wrapTherapistColumn(worksheet: Worksheet, rowCount: number) {
    for (let row = 8; row < 8 + rowCount; row += 1) {
      worksheet.getCell(row, 1).alignment = { wrapText: true, vertical: 'top' };
    }
  }

  const summary = workbook.addWorksheet('Summary', {
    views: [{ state: 'frozen', ySplit: 7 }],
    pageSetup: { ...pageSetup, printTitlesRow: '7:7' },
  });
  summary.columns = [
    { width: therapistColumnWidth(therapistLabels, 28) },
    { width: 34 },
    { width: 16 },
    { width: 14 },
    { width: 14 },
  ];
  addHeading(summary, 'E');
  summary.addTable({
    name: 'TherapistDaySummary',
    ref: 'A7',
    headerRow: true,
    totalsRow: false,
    style: { theme: 'TableStyleMedium2', showRowStripes: true },
    columns: ['Therapist', 'Appointments', 'Booked Time', 'First Start', 'Last End'].map(
      (name) => ({ name, filterButton: false })
    ),
    rows:
      groups.length > 0
        ? groups.map((group) => [
            group.therapist?.name ?? NO_THERAPIST,
            group.rows.length,
            formatDuration(group.bookedMinutes),
            group.firstStart === null ? '—' : formatClockTime(group.firstStart),
            group.lastEnd === null ? '—' : formatClockTime(group.lastEnd),
          ])
        : [[NO_APPOINTMENTS, 0, formatDuration(0), '—', '—']],
  });
  wrapTherapistColumn(summary, Math.max(1, groups.length));

  const scheduleSheet = workbook.addWorksheet('Schedule', {
    views: [{ state: 'frozen', ySplit: 7 }],
    pageSetup: { ...pageSetup, printTitlesRow: '7:7' },
  });
  scheduleSheet.columns = [
    { width: therapistColumnWidth(therapistLabels, 26) },
    { width: 30 },
    { width: 14 },
    { width: 26 },
    { width: 16 },
    { width: 16 },
    { width: 28 },
    { width: 16 },
    { width: 14 },
  ];
  addHeading(scheduleSheet, 'I');
  const scheduleRows = groups.flatMap((group) =>
    group.rows.map((row) => [
      group.therapist?.name ?? NO_THERAPIST,
      ...scheduleHeaders.map((header) => row[header]),
    ])
  );
  scheduleSheet.addTable({
    name: 'TherapistDaySchedule',
    ref: 'A7',
    headerRow: true,
    totalsRow: false,
    style: { theme: 'TableStyleMedium2', showRowStripes: true },
    columns: ['Therapist', ...scheduleHeaders].map((name) => ({ name, filterButton: true })),
    // An Excel table needs a row; an empty day says so in it.
    rows:
      scheduleRows.length > 0 ? scheduleRows : [[NO_APPOINTMENTS, '', '', '', '', '', '', '', '']],
  });
  wrapTherapistColumn(scheduleSheet, Math.max(1, scheduleRows.length));

  return new Uint8Array(await workbook.xlsx.writeBuffer());
}

export async function createTherapistDayExport(
  format: AppointmentExportFormat,
  schedule: TherapistDaySchedule,
  brand: ExportBrand
): Promise<AppointmentExportFile> {
  const groups = buildTherapistDayGroups(schedule);
  const filename = therapistDayExportFilename(format, schedule.slotDate);

  if (format === 'excel') {
    return {
      body: await createTherapistDayExcel(schedule, groups, brand),
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      filename,
    };
  }

  return {
    body: await createTherapistDayPdf(schedule, groups, brand),
    contentType: 'application/pdf',
    filename,
  };
}

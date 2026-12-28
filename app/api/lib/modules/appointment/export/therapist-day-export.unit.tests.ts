import { Buffer } from 'node:buffer';

import { Workbook } from 'exceljs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { clearRecordedPdfText, recordedPdfText } from '@/test/pdf/recorded-pdf-text';
import type { TherapistDaySchedule } from '../queries/get-therapist-day-schedule-query';
import type { Appointment } from '../schemas/appointment-schema';
import {
  buildTherapistDayGroups,
  createTherapistDayExport,
  therapistDayExportFilename,
} from './therapist-day-export';

vi.mock('jspdf', async (importOriginal) =>
  (await import('@/test/pdf/recorded-pdf-text')).withRecordedText(await importOriginal())
);

const SHANTHI = { id: 1, name: 'Shanthi' };
const ARJUN = { id: 2, name: 'Arjun' };
const brand = { organizationName: 'Dhathri Gram', organizationSubtitle: 'Ayurveda Medical Centre' };

function appointment(overrides: Partial<Appointment> = {}): Appointment {
  return {
    id: 1,
    tenantId: 'tenant-test',
    cancelledAt: null,
    remarks: null,
    rescheduleReason: null,
    notesForTherapist: null,
    rotaName: null,
    doctorRotaId: null,
    roomId: null,
    bookingNumber: 'APT-1001',
    bookingPath: 'PROCEDURE',
    slotDate: '2026-12-16',
    startTime: '09:00',
    endTime: '09:30',
    createdOn: new Date('2026-12-15T09:00:00Z'),
    slots: [],
    patient: {
      id: 7,
      firstName: 'Meera',
      lastName: 'Nair',
      mrn: 'MRN-1007',
      phone: '0555941937',
      registrationStatus: 'registered',
    },
    doctor: null,
    therapist: SHANTHI,
    appointmentType: null,
    appointmentMode: null,
    appointmentReason: null,
    appointmentCancelledReason: null,
    appointmentStatus: { id: 2, code: 'CNF', category: 'confirmed', name: 'Confirmed' },
    treatment: { id: 3, name: 'Abhyanga', code: 'ABH' },
    treatmentSession: null,
    ...overrides,
  };
}

function schedule(overrides: Partial<TherapistDaySchedule> = {}): TherapistDaySchedule {
  return {
    slotDate: '2026-12-16',
    appointments: [
      appointment({ id: 1, startTime: '14:00', endTime: '15:00', bookingNumber: 'APT-1003' }),
      appointment({ id: 2, therapist: ARJUN, bookingNumber: 'APT-1002' }),
      appointment({ id: 3, startTime: '10:00', endTime: '10:45', bookingNumber: 'APT-1001' }),
      appointment({
        id: 4,
        therapist: null,
        startTime: null,
        endTime: null,
        slots: [{ slotTime: '11:00', status: 'Booked' }],
        bookingNumber: 'APT-1004',
      }),
    ],
    ...overrides,
  };
}

describe('buildTherapistDayGroups', () => {
  it('should group by Therapist in name order with No Therapist last, each in time order', () => {
    const groups = buildTherapistDayGroups(schedule());

    expect(groups.map(({ therapist }) => therapist?.name ?? null)).toEqual([
      'Arjun',
      'Shanthi',
      null,
    ]);
    expect(groups[1].rows.map(({ Booking }) => Booking)).toEqual(['APT-1001', 'APT-1003']);
    expect(groups[1]).toMatchObject({ bookedMinutes: 105, firstStart: 600, lastEnd: 900 });
  });

  it('should write each booking the way the board reads it', () => {
    const [arjun, , unassigned] = buildTherapistDayGroups(schedule());

    expect(arjun.rows[0]).toEqual({
      Time: '9:00 AM – 9:30 AM',
      Duration: '30 min',
      Patient: 'Meera Nair',
      MRN: 'MRN-1007',
      Phone: '0555941937',
      Service: 'Abhyanga',
      Booking: 'APT-1002',
      Status: 'Confirmed',
    });
    expect(unassigned.rows[0]).toMatchObject({
      Time: '11:00 AM – end not recorded',
      Duration: '—',
    });
    expect(unassigned).toMatchObject({ bookedMinutes: 0, firstStart: 660, lastEnd: null });
  });

  it('should keep every picked Therapist, even with nothing booked, and no unassigned group', () => {
    const groups = buildTherapistDayGroups(
      schedule({
        therapists: [SHANTHI, { id: 9, name: 'Bindu' }],
        appointments: [appointment({ id: 1 }), appointment({ id: 2, therapist: null })],
      })
    );

    expect(groups.map(({ therapist }) => therapist?.name)).toEqual(['Bindu', 'Shanthi']);
    expect(groups[0]).toMatchObject({
      rows: [],
      bookedMinutes: 0,
      firstStart: null,
      lastEnd: null,
    });
  });

  it('should put bookings with no time last', () => {
    const groups = buildTherapistDayGroups(
      schedule({
        appointments: [
          appointment({ id: 1, startTime: null, endTime: null, bookingNumber: 'APT-1009' }),
          appointment({ id: 2, bookingNumber: 'APT-1002' }),
        ],
      })
    );

    expect(groups[0].rows.map(({ Booking, Time }) => [Booking, Time])).toEqual([
      ['APT-1002', '9:00 AM – 9:30 AM'],
      ['APT-1009', 'Time not recorded'],
    ]);
    expect(groups[0].lastEnd).toBeNull();
  });
});

describe('Therapist Day Schedule export', () => {
  beforeEach(() => {
    clearRecordedPdfText();
  });

  it('should name the file after the day', () => {
    expect(therapistDayExportFilename('excel', '2026-12-16')).toBe(
      'therapist-day-schedule-2026-12-16.xlsx'
    );
    expect(therapistDayExportFilename('pdf', '2026-12-16')).toBe(
      'therapist-day-schedule-2026-12-16.pdf'
    );
  });

  it('should write a PDF with a section per Therapist and its day summary', async () => {
    const file = await createTherapistDayExport('pdf', schedule(), brand);
    const drawn = recordedPdfText();

    expect(file.contentType).toBe('application/pdf');
    expect(file.filename).toBe('therapist-day-schedule-2026-12-16.pdf');
    expect(Buffer.from(file.body).subarray(0, 5).toString('ascii')).toBe('%PDF-');
    expect(drawn).toEqual(
      expect.arrayContaining([
        'Therapist Day Schedule',
        'Wednesday, 16 December 2026',
        'All Therapists',
        'Arjun',
        'Shanthi',
        'No Therapist assigned',
        '2 Appointments · 1 h 45 min booked · 10:00 AM – 3:00 PM',
        '1 Appointment · from 11:00 AM',
        'APT-1003',
        'Confidential · Dhathri Gram · Ayurveda Medical Centre',
      ])
    );
  });

  it('should list the picked Therapists as the filter and say when one has nothing booked', async () => {
    await createTherapistDayExport(
      'pdf',
      schedule({ therapists: [{ id: 9, name: 'Bindu' }], appointments: [] }),
      brand
    );

    expect(recordedPdfText()).toEqual(
      expect.arrayContaining(['Bindu', '0 Appointments', 'No Appointments booked on this day.'])
    );
  });

  it('should write an Excel workbook with a Summary and the whole Schedule', async () => {
    const file = await createTherapistDayExport(
      'excel',
      schedule({ therapists: [SHANTHI, ARJUN], appointments: schedule().appointments.slice(0, 3) }),
      brand
    );
    const workbook = new Workbook();
    await workbook.xlsx.load(file.body as never);
    const summary = workbook.getWorksheet('Summary');
    const scheduleSheet = workbook.getWorksheet('Schedule');

    expect(file).toMatchObject({
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      filename: 'therapist-day-schedule-2026-12-16.xlsx',
    });
    expect(summary?.getCell('A1').value).toBe('Dhathri Gram');
    expect(summary?.getCell('A2').value).toBe('Ayurveda Medical Centre · Therapist Day Schedule');
    expect(summary?.getCell('B4').value).toBe('Wednesday, 16 December 2026');
    expect(summary?.getCell('B5').value).toBe('Shanthi, Arjun');
    expect(summary?.getRow(8).values).toEqual([
      undefined,
      'Arjun',
      1,
      '30 min',
      '9:00 AM',
      '9:30 AM',
    ]);
    expect(summary?.getRow(9).values).toEqual([
      undefined,
      'Shanthi',
      2,
      '1 h 45 min',
      '10:00 AM',
      '3:00 PM',
    ]);
    expect(scheduleSheet?.getRow(7).values).toEqual([
      undefined,
      'Therapist',
      'Time',
      'Duration',
      'Patient',
      'MRN',
      'Phone',
      'Service',
      'Booking',
      'Status',
    ]);
    expect(
      [8, 9, 10].map((row) => [
        scheduleSheet?.getCell(row, 1).value,
        scheduleSheet?.getCell(row, 8).value,
      ])
    ).toEqual([
      ['Arjun', 'APT-1002'],
      ['Shanthi', 'APT-1001'],
      ['Shanthi', 'APT-1003'],
    ]);
  });

  it('should name at most 12 picked Therapists in the PDF filter, while each keeps a section', async () => {
    const therapists = Array.from({ length: 15 }, (_, index) => ({
      id: index + 10,
      name: `Therapist ${String(index + 1).padStart(2, '0')}`,
    }));
    await createTherapistDayExport('pdf', schedule({ therapists, appointments: [] }), brand);
    const drawn = recordedPdfText().join('\n');

    expect(drawn).toContain('Therapist 12 and 3 more (15 Therapists)');
    expect(drawn).toContain('Therapist 15');
  });

  it('should size the Excel filter row to show every picked Therapist', async () => {
    const therapists = Array.from({ length: 20 }, (_, index) => ({
      id: index + 10,
      name: `Therapist with a long name ${index + 1}`,
    }));
    const file = await createTherapistDayExport(
      'excel',
      schedule({ therapists, appointments: [] }),
      brand
    );
    const workbook = new Workbook();
    await workbook.xlsx.load(file.body as never);
    const summary = workbook.getWorksheet('Summary');
    const scheduleSheet = workbook.getWorksheet('Schedule');
    const filter = String(summary?.getCell('B5').value);

    expect(filter.split(', ')).toHaveLength(20);
    // The Summary merges B:E (78 wide), the Schedule B:I (160); each line is taken to hold 80%
    // of that in characters, wrapped at word boundaries, so the row is never shorter than needed.
    expect(summary?.getRow(5).height).toBeGreaterThanOrEqual(15 * Math.ceil(filter.length / 62));
    expect(scheduleSheet?.getRow(5).height).toBeGreaterThanOrEqual(
      15 * Math.ceil(filter.length / 128)
    );
    expect(summary?.getRow(5).height).toBeGreaterThan(scheduleSheet?.getRow(5).height ?? 0);
  });

  it('should give one picked Therapist a one-line filter row', async () => {
    const file = await createTherapistDayExport(
      'excel',
      schedule({ therapists: [SHANTHI], appointments: [] }),
      brand
    );
    const workbook = new Workbook();
    await workbook.xlsx.load(file.body as never);

    expect(workbook.getWorksheet('Summary')?.getRow(5).height).toBe(15);
  });

  it('should keep a Therapist name with line breaks on one line in the PDF filter and heading', async () => {
    const broken = { id: 9, name: `Bindu${'\nX'.repeat(49)}` };
    await createTherapistDayExport(
      'pdf',
      schedule({ therapists: [broken], appointments: [] }),
      brand
    );
    const drawn = recordedPdfText();
    const flattened = `Bindu${' X'.repeat(49)}`;

    expect(drawn.some((line) => line.includes('\n'))).toBe(false);
    // The section heading keeps the whole name, on one line.
    expect(drawn).toContain(flattened);
    // The filter detail cuts each name to 60 characters.
    expect(drawn).toContain(`${flattened.slice(0, 59).trimEnd()}…`);
  });

  it('should collapse line breaks in Therapist names in the Excel sheets', async () => {
    const file = await createTherapistDayExport(
      'excel',
      schedule({
        therapists: [{ id: 1, name: 'Shanthi\nMenon' }],
        appointments: [appointment({ therapist: { id: 1, name: 'Shanthi\nMenon' } })],
      }),
      brand
    );
    const workbook = new Workbook();
    await workbook.xlsx.load(file.body as never);

    expect(workbook.getWorksheet('Summary')?.getCell('B5').value).toBe('Shanthi Menon');
    expect(workbook.getWorksheet('Summary')?.getCell('A8').value).toBe('Shanthi Menon');
    expect(workbook.getWorksheet('Schedule')?.getCell('A8').value).toBe('Shanthi Menon');
  });

  it('should widen the Therapist column to its longest name and wrap one past the cap', async () => {
    const longName = `Dr. ${'Ananthapadmanabhan Krishnamoorthy '.repeat(3).trim()}`.slice(0, 100);
    const therapists = [SHANTHI, { id: 9, name: longName }];
    const file = await createTherapistDayExport(
      'excel',
      schedule({
        therapists,
        appointments: therapists.map((therapist, index) =>
          appointment({ id: index + 1, therapist })
        ),
      }),
      brand
    );
    const workbook = new Workbook();
    await workbook.xlsx.load(file.body as never);

    for (const name of ['Summary', 'Schedule']) {
      const sheet = workbook.getWorksheet(name);

      // Capped at 60; the long name ("Dr. …", first in name order) wraps within its cell.
      expect(sheet?.getColumn(1).width).toBe(60);
      expect(sheet?.getCell('A8').value).toBe(longName);
      expect(sheet?.getCell('A8').alignment).toMatchObject({ wrapText: true });
    }
  });

  it('should keep the default Therapist column for short names and fit the empty-day note', async () => {
    // Shanthi and Arjun only: no "No Therapist assigned" row.
    const short = await createTherapistDayExport(
      'excel',
      schedule({ appointments: schedule().appointments.slice(0, 3) }),
      brand
    );
    const empty = await createTherapistDayExport('excel', schedule({ appointments: [] }), brand);
    const shortBook = new Workbook();
    const emptyBook = new Workbook();
    await shortBook.xlsx.load(short.body as never);
    await emptyBook.xlsx.load(empty.body as never);

    expect(shortBook.getWorksheet('Summary')?.getColumn(1).width).toBe(28);
    expect(shortBook.getWorksheet('Schedule')?.getColumn(1).width).toBe(26);
    // "No Appointments booked on this day." is 35 characters.
    expect(emptyBook.getWorksheet('Schedule')?.getColumn(1).width).toBeGreaterThanOrEqual(35);
  });

  it('should still write a workbook for an empty day', async () => {
    const file = await createTherapistDayExport('excel', schedule({ appointments: [] }), brand);
    const workbook = new Workbook();
    await workbook.xlsx.load(file.body as never);

    expect(workbook.getWorksheet('Summary')?.getCell('A8').value).toBe(
      'No Appointments booked on this day.'
    );
    expect(workbook.getWorksheet('Schedule')?.getCell('A8').value).toBe(
      'No Appointments booked on this day.'
    );
  });
});

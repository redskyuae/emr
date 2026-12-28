// @vitest-environment jsdom

import { createElement, type ComponentProps } from 'react';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { Appointment } from '@/app/api/lib/modules/appointment/schemas/appointment-schema';
import { TherapistDayBoard } from './therapist-day-board';

afterEach(cleanup);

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
    bookingNumber: 'APT-1001',
    bookingPath: 'PROCEDURE',
    slotDate: '2026-12-13',
    startTime: '09:00',
    endTime: '10:00',
    createdOn: new Date('2026-12-12T09:00:00Z'),
    slots: [],
    patient: {
      id: 7,
      firstName: 'Jasmina',
      lastName: 'Baniyas',
      mrn: 'MRN-1007',
      phone: '0555941937',
      registrationStatus: 'registered',
    },
    doctor: null,
    therapist: { id: 1, name: 'Neethu' },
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

function renderBoard(overrides: Partial<ComponentProps<typeof TherapistDayBoard>> = {}) {
  return render(
    createElement(TherapistDayBoard, {
      appointments: [],
      dateLabel: 'Sunday, 13 December 2026',
      isLoading: false,
      isFetching: false,
      isFiltered: false,
      canCreate: true,
      dateKey: '13-12-2026',
      timeZone: 'UTC',
      onOpen: () => undefined,
      ...overrides,
    })
  );
}

describe('Therapist Day View board', () => {
  it('should head the board with the day on show', () => {
    renderBoard();

    expect(
      screen.getByRole('heading', { level: 2, name: 'Sunday, 13 December 2026' })
    ).toBeTruthy();
  });

  it('should offer Book Appointment when nothing is booked on the day', () => {
    renderBoard();

    expect(screen.getByText('No Appointments on this day')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Book Appointment' }).getAttribute('href')).toBe(
      '/appointments/new'
    );
  });

  it('should show No results found without a create action when a Therapist filter matches nothing', () => {
    renderBoard({ isFiltered: true });

    expect(screen.getByText('No results found')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Book Appointment' })).toBeNull();
  });

  it('should give every Therapist a column with their workload for the day', () => {
    renderBoard({
      appointments: [
        appointment({ id: 1 }),
        appointment({ id: 2, startTime: '11:00', endTime: '11:30' }),
        appointment({ id: 3, therapist: { id: 2, name: 'Archana' } }),
      ],
    });

    const grid = screen.getByRole('region', { name: 'Therapist Day View grid' });

    expect(
      within(grid).getByRole('group', { name: 'Neethu: 2 Appointments · 1 h 30 min' })
    ).toBeTruthy();
    expect(within(grid).getByRole('group', { name: 'Archana: 1 Appointment · 1 h' })).toBeTruthy();
  });

  it('should show the Patient, time, Procedure and phone on each booking', () => {
    renderBoard({ appointments: [appointment()] });

    const grid = screen.getByRole('region', { name: 'Therapist Day View grid' });
    const block = within(grid).getByRole('button', {
      name: '9:00 AM – 10:00 AM, Jasmina Baniyas, Abhyanga, Confirmed. Open Appointment details',
    });

    expect(block.textContent).toContain('Jasmina Baniyas');
    expect(block.textContent).toContain('9:00 AM – 10:00 AM');
    expect(block.textContent).toContain('Abhyanga');
    expect(block.textContent).toContain('0555941937');
    expect(block.textContent).toContain('Confirmed');
  });

  it('should name the status in words on short bookings too', () => {
    renderBoard({
      appointments: [
        appointment({ id: 1, startTime: '09:00', endTime: '09:15' }),
        appointment({
          id: 2,
          startTime: '11:00',
          endTime: '11:30',
          appointmentStatus: { id: 1, code: 'SCH', category: 'scheduled', name: 'Scheduled' },
        }),
      ],
    });

    const grid = screen.getByRole('region', { name: 'Therapist Day View grid' });
    const [fifteen, thirty] = within(grid).getAllByRole('button');

    expect(fifteen.textContent).toContain('Confirmed');
    expect(thirty.textContent).toContain('Scheduled');
  });

  it('should say a single-slot booking has no recorded end and leave it out of booked time', () => {
    renderBoard({
      appointments: [
        appointment({
          startTime: null,
          endTime: null,
          slots: [{ status: 'Booked', slotTime: '10:00' }],
        }),
      ],
    });

    const agenda = screen.getByRole('list', { name: 'Neethu Appointments' });

    expect(within(agenda).getByText('10:00 AM – end not recorded')).toBeTruthy();
    expect(screen.getByText('Leaves out 1 with no recorded end')).toBeTruthy();
    expect(screen.getByText('Last end not recorded')).toBeTruthy();
    expect(
      within(screen.getByRole('region', { name: 'Therapist Day View grid' })).getByText(
        '10:00 AM – end not recorded'
      )
    ).toBeTruthy();
    expect(screen.queryByText(/10:00 AM – 10:00 AM/)).toBeNull();
  });

  it('should mark only the bookings that have Notes for Therapist', () => {
    renderBoard({
      appointments: [
        appointment({ notesForTherapist: 'Warm oil only' }),
        appointment({ id: 2, startTime: '11:00', endTime: '12:00' }),
        appointment({
          id: 3,
          startTime: '13:00',
          endTime: '13:15',
          notesForTherapist: 'Avoid the left knee',
        }),
      ],
    });

    const grid = screen.getByRole('region', { name: 'Therapist Day View grid' });
    expect(within(grid).getAllByText('Notes')).toHaveLength(2);
    expect(within(grid).getAllByRole('button', { name: /has Notes for Therapist/ })).toHaveLength(
      2
    );
    expect(
      within(screen.getByRole('list', { name: 'Neethu Appointments' })).getAllByText('Notes')
    ).toHaveLength(2);
  });

  it('should open the Appointment when its booking is chosen', async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    const booked = appointment();

    renderBoard({ appointments: [booked], onOpen });

    const grid = screen.getByRole('region', { name: 'Therapist Day View grid' });
    await user.click(within(grid).getAllByRole('button')[0]);

    expect(onOpen).toHaveBeenCalledWith(booked);
  });

  it('should list each Therapist in time order for narrow screens with a call link', () => {
    renderBoard({
      appointments: [
        appointment({ id: 1, startTime: '14:00', endTime: '14:30' }),
        appointment({ id: 2, startTime: '09:00', endTime: '09:30' }),
      ],
    });

    const agenda = screen.getByRole('list', { name: 'Neethu Appointments' });
    const items = within(agenda).getAllByRole('listitem');

    expect(items[0].textContent).toContain('9:00 AM – 9:30 AM');
    expect(items[1].textContent).toContain('2:00 PM – 2:30 PM');
    expect(
      within(items[0])
        .getByRole('link', { name: 'Call Jasmina Baniyas at 0555941937' })
        .getAttribute('href')
    ).toBe('tel:0555941937');
  });

  // Fakes the clock (and its ticks) at `iso`, runs `body`, then restores real time.
  function atTime(iso: string, body: () => void) {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date(iso));

    try {
      body();
    } finally {
      vi.useRealTimers();
    }
  }

  function nowMarker() {
    // The marker itself, not its screen-reader "Now, " prefix inside it.
    return screen.queryByText(
      (_, element) =>
        !element?.classList.contains('sr-only') &&
        (element?.textContent?.startsWith('Now, ') ?? false)
    );
  }

  it("should mark the current time on today's grid", () => {
    atTime('2026-12-13T09:30:00Z', () => {
      renderBoard({ appointments: [appointment()], dateKey: '13-12-2026', timeZone: 'UTC' });

      expect(
        screen.getByText((_, element) => element?.textContent === 'Now, 9:30 AM')
      ).toBeTruthy();
    });
  });

  it('should not mark the current time on another day', () => {
    atTime('2026-12-13T09:30:00Z', () => {
      renderBoard({ appointments: [appointment()], dateKey: '14-12-2026', timeZone: 'UTC' });

      expect(nowMarker()).toBeNull();
    });
  });

  it('should drop the current time from a day once Tenant midnight passes', () => {
    atTime('2026-12-13T23:59:50Z', () => {
      renderBoard({
        appointments: [appointment({ startTime: '23:30', endTime: '23:59' })],
        dateKey: '13-12-2026',
        timeZone: 'UTC',
      });
      expect(nowMarker()?.textContent).toBe('Now, 11:59 PM');

      act(() => vi.advanceTimersByTime(30_000));

      expect(nowMarker()).toBeNull();
    });
  });

  it('should start marking the current time when the day on show becomes today', () => {
    atTime('2026-12-13T23:59:50Z', () => {
      renderBoard({
        appointments: [appointment({ startTime: '00:00', endTime: '00:30' })],
        dateKey: '14-12-2026',
        timeZone: 'UTC',
      });
      expect(nowMarker()).toBeNull();

      act(() => vi.advanceTimersByTime(30_000));

      expect(nowMarker()?.textContent).toBe('Now, 12:00 AM');
    });
  });

  it('should label the time column at hours and half hours only', () => {
    renderBoard({ appointments: [appointment()] });
    const grid = screen.getByRole('region', { name: 'Therapist Day View grid' });

    expect(within(grid).getAllByText('8:00 AM').length).toBeGreaterThan(0);
    expect(within(grid).getAllByText('8:30 AM').length).toBeGreaterThan(0);
    expect(within(grid).queryByText('8:15 AM')).toBeNull();
    expect(within(grid).queryByText('8:45 AM')).toBeNull();
  });

  it('should total the day in the summary cards', () => {
    renderBoard({
      appointments: [
        appointment({ id: 1, startTime: '08:30', endTime: '09:00' }),
        appointment({
          id: 2,
          startTime: '16:00',
          endTime: '17:00',
          therapist: { id: 2, name: 'Archana' },
        }),
      ],
    });

    expect(
      screen.getByText('Therapists booked').closest('[data-slot="card"]')?.textContent
    ).toContain('2');
    expect(screen.getByText('1 h 30 min')).toBeTruthy();
    const firstStarts = screen.getByText('First starts').closest('[data-slot="card"]');

    expect(firstStarts?.textContent).toContain('8:30 AM');
    expect(firstStarts?.textContent).toContain('Last ends 5:00 PM');
  });

  it('should list Appointments with no time apart from the grid', () => {
    renderBoard({ appointments: [appointment({ startTime: null, endTime: null })] });

    expect(screen.getByText('Appointments with no time recorded')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Therapist Day View grid' })).toBeNull();
    expect(screen.getByText('No time recorded')).toBeTruthy();
  });
});

// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CustomScheduleSheet } from './custom-schedule-sheet';
import { RegularScheduleSheet } from './regular-schedule-sheet';

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

const today = '2026-12-10';
const rota = { id: 1, name: 'Morning', fromTime: '08:00', toTime: '15:00' };
const schedule = {
  id: 5,
  doctorId: 7,
  cycleWeeks: 1,
  slotFromDate: '2026-12-01',
  // More than the 400 days a preview covers.
  slotToDate: '2028-12-31',
  slotDurationMinutes: 30,
  cycleDays: [{ rotaId: 1, cycleDay: null }],
  rotaDetails: [{ rotaId: 1, rotaName: 'Morning', fromTime: '08:00', toTime: '15:00' }],
};
const context = {
  today,
  rotas: [rota],
  doctors: [{ id: 7, name: 'Dr. Kavya Menon', isActive: true }],
  roster: { schedules: [schedule], customSchedules: [] },
  coverOpening: null,
  canSeeAppointments: true,
  scheduledDoctorIds: [7],
  open: true,
  onClose: vi.fn(),
  onSaved: vi.fn(),
};

let answerAppointments: (response: Response) => void;
let saveErrors: string[];
const fetchMock = vi.fn((input: string, init?: RequestInit) =>
  init?.method
    ? Promise.resolve(
        new Response(JSON.stringify({ message: 'Validation failed', errors: saveErrors }), {
          status: 400,
        })
      )
    : new Promise<Response>((resolve) => {
        answerAppointments = resolve;
      })
);

function renderSheet(sheet: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(createElement(QueryClientProvider, { client }, sheet));
}

const regularSheet = () =>
  createElement(RegularScheduleSheet, { ...context, doctorId: 7 } as never);
const customSheet = () =>
  createElement(CustomScheduleSheet, {
    ...context,
    editing: null,
    canCreateRota: true,
    onRemove: vi.fn(),
    initial: { doctorId: 7, date: today },
  } as never);

const appointments = (data: unknown[]) => new Response(JSON.stringify({ data }));
const button = (name: string) => screen.findByRole<HTMLButtonElement>('button', { name });

beforeEach(() => {
  saveErrors = [];
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe('Regular Schedule sheet', () => {
  it('should hold back saving until the Appointments of the whole period are checked', async () => {
    renderSheet(regularSheet());

    expect((await button('Checking Appointments...')).disabled).toBe(true);
    expect(screen.getByText('Checking booked Appointments...')).toBeTruthy();
    const url = new URL(String(fetchMock.mock.calls[0][0]), 'http://localhost');
    expect(url.searchParams.get('fromDate')).toBe(today);
    expect(url.searchParams.get('toDate')).toBe('2028-12-31');

    answerAppointments(appointments([]));
    expect((await button('Save Regular Schedule')).disabled).toBe(false);
    expect(screen.queryByText('Checking booked Appointments...')).toBeNull();
  });

  it('should allow saving when the Appointments could not be checked, and say so', async () => {
    renderSheet(regularSheet());
    await button('Checking Appointments...');

    answerAppointments(new Response('{}', { status: 500 }));

    expect((await button('Save Regular Schedule')).disabled).toBe(false);
    expect(screen.getByText(/^Booked Appointments could not be checked\./)).toBeTruthy();
  });

  it('should mark the fields the API rejects and list only the other errors', async () => {
    saveErrors = ['Slot from date cannot be in the past.', 'Tenant not found'];
    renderSheet(regularSheet());
    await button('Checking Appointments...');
    answerAppointments(appointments([]));

    await userEvent.click(await button('Save Regular Schedule'));

    await waitFor(() =>
      expect(screen.getByLabelText(/^Apply from/).getAttribute('aria-invalid')).toBe('true')
    );
    expect(screen.getByText('Slot from date cannot be in the past.').tagName).toBe('P');
    expect(screen.getByRole('alert').textContent).toContain('Tenant not found');
    expect(screen.getByRole('alert').textContent).not.toContain('Slot from date');
  });
});

describe('Custom Schedule sheet', () => {
  it('should wait for booked Appointments and mark the fields the API rejects', async () => {
    saveErrors = ['Doctor 7 is Invalid.'];
    renderSheet(customSheet());
    // Nothing to check until the change is complete.
    expect((await button('Save Custom Schedule')).disabled).toBe(false);

    await userEvent.click(screen.getByRole('radio', { name: 'Leave' }));
    expect((await button('Checking Appointments...')).disabled).toBe(true);
    answerAppointments(appointments([]));
    await userEvent.click(await button('Save Custom Schedule'));

    await waitFor(() =>
      expect(screen.getByLabelText(/^Doctor/).getAttribute('aria-invalid')).toBe('true')
    );
    expect(screen.getByText('Doctor 7 is Invalid.')).toBeTruthy();
    expect(screen.queryByText('Save failed')).toBeNull();
  });
});

// @vitest-environment jsdom

import { createElement, type ComponentProps } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AppointmentsPageImpl } from './appointments-page-impl';

const mocks = vi.hoisted(() => ({
  appointment: undefined as unknown,
  currentUser: {} as unknown,
  doctorScope: undefined as unknown,
  dialog: vi.fn(),
  doctors: vi.fn(),
  section: vi.fn(),
  toolbar: vi.fn(),
  appointments: vi.fn(),
}));

vi.mock('@/app/queries/identity-access/useCurrentUser', () => ({
  useCurrentUserQuery: () => ({ data: mocks.currentUser }),
  useDoctorScope: () => ({ data: mocks.doctorScope }),
}));
vi.mock('@/app/queries/appointments/useAppointments', () => ({
  useAppointmentsQuery: (...args: unknown[]) => {
    mocks.appointments(...args);
    return { data: { data: [], meta: { total: 0, totalPages: 0 } } };
  },
}));
vi.mock('@/app/queries/appointments/useAppointment', () => ({
  useAppointmentQuery: (id: number | null) => ({
    data: id === null ? undefined : mocks.appointment,
  }),
}));
vi.mock('@/app/queries/doctors/useDoctors', () => ({
  useDoctorsQuery: (...args: unknown[]) => {
    mocks.doctors(...args);
    return { data: { data: [] } };
  },
}));
vi.mock('@/app/queries/therapists/useTherapists', () => ({
  useTherapistsQuery: () => ({ data: { data: [] } }),
}));
vi.mock('@/app/queries/appointment-masters/statuses/useAppointmentStatuses', () => ({
  useAppointmentStatusesQuery: () => ({ data: { data: [] } }),
}));
vi.mock('@/hooks/use-list-search-analytics', () => ({ useListSearchAnalytics: () => undefined }));
vi.mock('./source-sync-badge', () => ({ SourceSyncBadge: () => 'Sync badge' }));
vi.mock('./appointments-tab-toolbar', () => ({
  AppointmentsTabToolbar: (props: unknown) => {
    mocks.toolbar(props);
    return null;
  },
}));
vi.mock('./appointment-day-section', () => ({
  AppointmentDaySection: (props: unknown) => {
    mocks.section(props);
    return null;
  },
}));
vi.mock('./_sheets/appointment-detail-sheet', () => ({ AppointmentDetailSheet: () => null }));
vi.mock('./_modals/set-treatment-dialog', () => ({
  SetTreatmentDialog: (props: unknown) => {
    mocks.dialog(props);
    return null;
  },
}));

const PERMISSIONS = ['appointment:read', 'treatment:read', 'patient-treatment-plan:assign'];

function user(doctorProfile: { id: number; isActive: boolean } | null, role = 'member') {
  return {
    roles: [],
    membership: { role },
    permissions: PERMISSIONS,
    user: { doctorProfile },
    tenant: { timeZone: 'Asia/Kolkata' },
  };
}

function renderPage(searchParams = '') {
  return render(
    createElement(
      NuqsTestingAdapter,
      { searchParams } as ComponentProps<typeof NuqsTestingAdapter>,
      createElement(AppointmentsPageImpl)
    )
  );
}

/** What the open tab reads in the latest render, where each of the three tabs asks once. */
function openList() {
  const calls = mocks.appointments.mock.calls as [{ doctorId?: number }, { enabled: boolean }][];
  return calls
    .slice(-3)
    .filter(([, { enabled }]) => enabled)
    .map(([params]) => params);
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.appointment = undefined;
  mocks.currentUser = user(null);
  mocks.doctorScope = { isDoctor: false };
});

afterEach(cleanup);

describe('Appointments page for a Doctor', () => {
  beforeEach(() => {
    mocks.currentUser = user({ id: 11, isActive: true });
    mocks.doctorScope = { isDoctor: true, doctorId: 11 };
  });

  it.each(['', '?view=upcoming', '?view=therapist-day'])(
    'should list only their own Appointments, whatever Doctor the link asks for (%j)',
    (search) => {
      renderPage(search ? `${search}&doctor=4` : '?doctor=4');

      expect(openList()).toEqual([expect.objectContaining({ doctorId: 11 })]);
    }
  );

  it('should not offer or load a Doctor filter, nor count their scope as one', () => {
    renderPage('?doctor=4');

    expect(mocks.toolbar).toHaveBeenLastCalledWith(
      expect.objectContaining({ onDoctorChange: undefined })
    );
    expect(mocks.doctors).toHaveBeenLastCalledWith(expect.anything(), { enabled: false });
    expect(mocks.section).toHaveBeenLastCalledWith(
      expect.objectContaining({
        isFiltered: false,
        treatmentEditor: { isAdmin: false, doctorId: 11 },
      })
    );
  });

  it('should explain an account with no linked Doctor and read nothing', () => {
    mocks.currentUser = user(null);
    mocks.doctorScope = { isDoctor: true, doctorId: null };

    renderPage();

    expect(screen.getByText('No Doctor profile is linked to your account')).toBeTruthy();
    expect(openList()).toEqual([]);
  });

  it('should open the Treatment dialog for their own Appointment only', () => {
    const own = { id: 42, doctor: { id: 11 }, appointmentStatus: { category: 'scheduled' } };
    mocks.appointment = own;
    renderPage('?treatment=42');
    expect(mocks.dialog).toHaveBeenLastCalledWith(expect.objectContaining({ appointment: own }));

    cleanup();
    mocks.dialog.mockClear();
    mocks.appointment = { ...own, doctor: { id: 12 } };
    renderPage('?treatment=42');
    expect(mocks.dialog).not.toHaveBeenCalled();
  });
});

describe('Appointments page for a Tenant Admin', () => {
  it('should offer the Treatment of any Appointment', () => {
    const other = { id: 42, doctor: { id: 12 }, appointmentStatus: { category: 'scheduled' } };
    mocks.currentUser = user(null, 'owner');
    mocks.appointment = other;

    renderPage('?treatment=42');

    expect(mocks.dialog).toHaveBeenLastCalledWith(expect.objectContaining({ appointment: other }));
  });

  it('should list every Doctor, with the filter, even when the admin is also a Doctor', () => {
    mocks.currentUser = user({ id: 11, isActive: true }, 'owner');
    mocks.doctorScope = { isDoctor: true, doctorId: 11 };

    renderPage('?doctor=4');

    expect(openList()).toEqual([expect.objectContaining({ doctorId: 4 })]);
    expect(mocks.toolbar).toHaveBeenLastCalledWith(
      expect.objectContaining({ onDoctorChange: expect.any(Function) })
    );
  });
});

describe('Appointments page for other users', () => {
  it('should list every Doctor until one is picked', () => {
    renderPage();
    expect(openList()).toEqual([expect.objectContaining({ doctorId: undefined })]);

    cleanup();
    mocks.appointments.mockClear();
    renderPage('?doctor=4');
    expect(openList()).toEqual([expect.objectContaining({ doctorId: 4 })]);
    expect(mocks.toolbar).toHaveBeenLastCalledWith(
      expect.objectContaining({ onDoctorChange: expect.any(Function) })
    );
  });

  it('should show the last sync status', () => {
    renderPage();

    expect(screen.getByText('Sync badge')).toBeTruthy();
  });

  it('should wait for the Current User before reading a list', () => {
    mocks.doctorScope = undefined;
    renderPage();

    expect(openList()).toEqual([]);
    expect(mocks.section).toHaveBeenLastCalledWith(expect.objectContaining({ isLoading: true }));
  });
});

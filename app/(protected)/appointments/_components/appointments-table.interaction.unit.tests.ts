// @vitest-environment jsdom

import { createElement, type ComponentProps } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { Appointment } from '@/app/api/lib/modules/appointment/schemas/appointment-schema';
import { AppointmentsTable } from './appointments-table';

afterEach(cleanup);

const appointment: Appointment = {
  id: 42,
  tenantId: 'tenant-test',
  cancelledAt: null,
  remarks: null,
  rescheduleReason: null,
  notesForTherapist: null,
  rotaName: null,
  doctorRotaId: null,
  bookingNumber: 'APT-1042',
  bookingPath: 'CONSULTATION',
  slotDate: '2026-10-19',
  startTime: '10:00',
  endTime: '10:30',
  createdOn: new Date('2026-10-19T09:00:00Z'),
  slots: [],
  patient: {
    id: 7,
    firstName: 'Meera',
    lastName: 'Nair',
    mrn: 'MRN-1007',
    phone: '9000000001',
    registrationStatus: 'registered',
  },
  doctor: { id: 11, name: 'Dr Kumar' },
  therapist: null,
  appointmentType: { id: 2, code: 'OPD', name: 'Consultation' },
  appointmentMode: { id: 3, code: 'IN_PERSON', name: 'In person' },
  appointmentReason: null,
  appointmentCancelledReason: null,
  appointmentStatus: { id: 1, code: 'SCH', category: 'scheduled', name: 'Scheduled' },
  treatment: null,
  treatmentSession: null,
};

async function openActions(overrides: Partial<ComponentProps<typeof AppointmentsTable>> = {}) {
  const user = userEvent.setup();

  render(
    createElement(AppointmentsTable, {
      appointments: [appointment],
      total: 1,
      totalPages: 1,
      page: 1,
      pageSize: 5,
      isFetching: false,
      onPageChange: () => {},
      onOpen: () => {},
      onCancel: () => {},
      treatmentEditor: { isAdmin: false, doctorId: null },
      canReschedule: true,
      ...overrides,
    })
  );

  await user.click(screen.getByRole('button', { name: 'Actions for APT-1042' }));
}

describe('Appointment list Create Visit action', () => {
  it('should link to Create Visit with the selected Appointment ID', async () => {
    await openActions();

    expect(screen.getByRole('menuitem', { name: 'Create Visit' }).getAttribute('href')).toBe(
      '/visits/new?appointmentId=42'
    );
  });

  it('should hide only Create Visit when it is not shown', async () => {
    await openActions({ showCreateVisit: false, onEdit: () => {} });

    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      'View Details',
      'Edit Appointment',
      'Reschedule',
      'Cancel Appointment',
      'Open Patient',
    ]);
  });
});

describe('Appointment list permission-gated actions', () => {
  it('should offer Reschedule and Cancel Appointment to a user holding both permissions', async () => {
    await openActions();

    expect(screen.getByRole('menuitem', { name: 'Reschedule' }).getAttribute('href')).toBe(
      '/appointments/42/reschedule'
    );
    expect(screen.getByRole('menuitem', { name: 'Cancel Appointment' })).toBeTruthy();
  });

  it('should hide Reschedule without appointment:reschedule', async () => {
    await openActions({ canReschedule: false });

    expect(screen.queryByRole('menuitem', { name: 'Reschedule' })).toBeNull();
  });

  it('should hide Cancel Appointment without appointment:cancel', async () => {
    await openActions({ onCancel: undefined });

    expect(screen.queryByRole('menuitem', { name: 'Cancel Appointment' })).toBeNull();
  });
});

describe('Appointment list Edit and Delete actions', () => {
  it('should pass on the chosen Appointment', async () => {
    const onEdit = vi.fn();
    const onDelete = vi.fn();
    await openActions({ onEdit, onDelete });

    await userEvent.click(screen.getByRole('menuitem', { name: 'Edit Appointment' }));
    expect(onEdit).toHaveBeenCalledWith(appointment);

    await userEvent.click(screen.getByRole('button', { name: 'Actions for APT-1042' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Delete Appointment' }));
    expect(onDelete).toHaveBeenCalledWith(appointment);
  });

  it('should hide both without the Permissions', async () => {
    await openActions();

    expect(screen.queryByRole('menuitem', { name: /Edit|Delete/ })).toBeNull();
  });

  it('should disable both once the Patient has checked in', async () => {
    const appointmentStatus = { ...appointment.appointmentStatus, category: 'checked_in' as const };
    await openActions({
      onEdit: () => {},
      onDelete: () => {},
      appointments: [{ ...appointment, appointmentStatus }],
    });

    for (const name of ['Edit Appointment', 'Delete Appointment']) {
      expect(screen.getByRole('menuitem', { name }).getAttribute('aria-disabled')).toBe('true');
    }
  });
});

describe('Appointment list columns', () => {
  it('should show the Treatment and no Mode', async () => {
    const treatment = { id: 9, code: 'ABH', name: 'Abhyanga' };
    await openActions({ appointments: [{ ...appointment, treatment }] });

    const headers = screen
      .getAllByRole('columnheader', { hidden: true })
      .map((header) => header.textContent);

    expect(headers).toEqual([
      'Booking',
      'Date / Slot',
      'Patient',
      'Doctor',
      'Therapist',
      'Treatment',
      'Type',
      'Status',
      'Actions',
    ]);
    expect(screen.getByText('Abhyanga')).toBeTruthy();
    expect(screen.queryByText('IN_PERSON')).toBeNull();
  });

  it('should label the New type Consultation', async () => {
    const appointmentType = { id: 2, code: 'NEW', name: 'New Consultation' };
    await openActions({ appointments: [{ ...appointment, rotaName: 'Morning', appointmentType }] });

    expect(screen.getByText('Consultation')).toBeTruthy();
    expect(screen.queryByText('NEW')).toBeNull();
  });
});

describe('Appointment list Treatment action', () => {
  it("should let the Appointment's Doctor add a Treatment", async () => {
    const onSetTreatment = vi.fn();
    await openActions({ onSetTreatment, treatmentEditor: { isAdmin: false, doctorId: 11 } });

    await userEvent.click(screen.getByRole('menuitem', { name: 'Add Treatment' }));

    expect(onSetTreatment).toHaveBeenCalledWith(appointment);
  });

  it('should offer to change the Treatment the receptionist chose', async () => {
    const treatment = { id: 9, code: 'ABH', name: 'Abhyanga' };
    await openActions({
      treatmentEditor: { isAdmin: false, doctorId: 11 },
      onSetTreatment: () => {},
      appointments: [{ ...appointment, treatment }],
    });

    expect(screen.getByRole('menuitem', { name: 'Change Treatment' })).toBeTruthy();
  });

  it('should give a Tenant Admin every action on any Appointment', async () => {
    await openActions({
      onEdit: () => {},
      onDelete: () => {},
      onSetTreatment: () => {},
      treatmentEditor: { isAdmin: true, doctorId: null },
    });

    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      'View Details',
      'Edit Appointment',
      'Add Treatment',
      'Reschedule',
      'Cancel Appointment',
      'Open Patient',
      'Create Visit',
      'Delete Appointment',
    ]);
  });

  it.each([
    [
      'another Doctor',
      { treatmentEditor: { isAdmin: false, doctorId: 12 }, onSetTreatment: () => {} },
    ],
    [
      'a user who is not a Doctor',
      { treatmentEditor: { isAdmin: false, doctorId: null }, onSetTreatment: () => {} },
    ],
    ['a Doctor without the Permissions', { treatmentEditor: { isAdmin: false, doctorId: 11 } }],
  ])('should hide it from %s', async (_who, overrides) => {
    await openActions(overrides);

    expect(screen.queryByRole('menuitem', { name: /Treatment/ })).toBeNull();
  });

  it('should open the details of the Appointment', async () => {
    const onOpen = vi.fn();
    await openActions({ onOpen });

    await userEvent.click(screen.getByRole('menuitem', { name: 'View Details' }));

    expect(onOpen).toHaveBeenCalledWith(appointment);
  });
});

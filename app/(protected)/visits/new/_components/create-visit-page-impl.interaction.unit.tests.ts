// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { captureAnalyticsEvent } from '@/lib/analytics/analytics-client';

import { CreateVisitPageImpl } from './create-visit-page-impl';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock('@/lib/analytics/analytics-client', () => ({ captureAnalyticsEvent: vi.fn() }));
vi.mock('./visit-billing-fields', () => ({ VisitBillingFields: () => null }));

const patient = {
  id: 42,
  mrn: 'MRN-1042',
  firstName: 'Meera',
  lastName: 'Nair',
  gender: 'female',
  dateOfBirth: '1988-11-23',
  phone: '+919845012345',
  identityDocuments: [],
  isActive: true,
  registrationStatus: 'registered',
};
const appointment = {
  id: 7,
  bookingNumber: 'APT-7',
  slotDate: '2026-12-22',
  startTime: '10:30',
  slots: [{ status: 'Booked', slotTime: '10:30' }],
  patient,
  doctor: { id: 2, name: 'Dr. Kavya Menon' },
  appointmentStatus: { id: 1, code: 'SCHEDULED', name: 'Scheduled', category: 'scheduled' },
  bookingPath: 'CONSULTATION',
  treatment: null,
  treatmentSession: null,
  remarks: null,
};
const activeVisit = {
  id: 501,
  visitNumber: 'VST-1001',
  status: 'IN_CONSULTATION',
  visitDate: '22-12-2026',
  patient,
  doctor: { id: 2, name: 'Dr. Kavya Menon' },
};

let activeVisitResponse: () => Response;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status });
}

function respond(input: RequestInfo | URL) {
  const { pathname } = new URL(String(input), 'http://localhost');

  switch (pathname) {
    case '/api/v1/visits/active':
      return activeVisitResponse();
    case '/api/v1/appointments/7':
      return json({ data: appointment });
    case '/api/v1/patients/42':
      return json({ data: patient });
    case '/api/v1/visits/patient-type':
      return json({ data: { patientType: 'NEW', lastCompletedVisit: null } });
    case '/api/v1/me':
      return json({
        data: {
          roles: [],
          user: { doctorProfile: null },
          tenant: { timeZone: 'Asia/Kolkata' },
          permissions: ['visit:create', 'visit:read', 'visit-document:upload'],
        },
      });
    default:
      return json({ data: [], meta: { total: 0, totalPages: 0, pageSize: 100, pageNumber: 1 } });
  }
}

function renderPage() {
  render(
    createElement(
      QueryClientProvider,
      { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) },
      createElement(CreateVisitPageImpl, { initialAppointmentId: 7 })
    )
  );
}

const confirmButton = () => screen.findByRole('button', { name: 'Confirm Patient' });

beforeEach(() => {
  activeVisitResponse = () => json({ data: null });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => respond(input))
  );
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe('Create Visit for a Patient with an Active Visit', () => {
  it('should warn as soon as the Patient is selected and block confirming them', async () => {
    activeVisitResponse = () => json({ data: activeVisit });
    renderPage();

    expect(await screen.findByText('Meera Nair already has an Active Visit')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open VST-1001' }).getAttribute('href')).toBe(
      '/visits/501'
    );
    expect((await confirmButton()).hasAttribute('disabled')).toBe(true);
    expect(captureAnalyticsEvent).toHaveBeenCalledWith('check_in_blocked', {
      block_kind: 'active_visit_exists',
      check_in_mode: 'appointment',
    });
  });

  it('should check again on Confirm Patient when a Visit started in the meantime', async () => {
    renderPage();
    const confirm = await confirmButton();
    await waitFor(() => expect(confirm.hasAttribute('disabled')).toBe(false));

    activeVisitResponse = () => json({ data: activeVisit });
    await userEvent.click(confirm);

    expect(await screen.findByText('Meera Nair already has an Active Visit')).toBeTruthy();
    expect(screen.queryByText('Documents')).toBeNull();
  });

  it('should continue to the Visit and its documents when there is no Active Visit', async () => {
    renderPage();
    const confirm = await confirmButton();
    await waitFor(() => expect(confirm.hasAttribute('disabled')).toBe(false));

    await userEvent.click(confirm);

    expect(await screen.findByText('Documents')).toBeTruthy();
    expect(screen.queryByText(/already has an Active Visit/)).toBeNull();
  });

  it('should not hold staff up when the check itself fails', async () => {
    activeVisitResponse = () => json({ message: 'Internal Server Error' }, 500);
    renderPage();
    const confirm = await confirmButton();
    await waitFor(() => expect(confirm.hasAttribute('disabled')).toBe(false));

    await userEvent.click(confirm);

    expect(await screen.findByText('Documents')).toBeTruthy();
  });
});

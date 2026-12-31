// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CreateVisitPageImpl } from './create-visit-page-impl';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock('@/lib/analytics/analytics-client', () => ({ captureAnalyticsEvent: vi.fn() }));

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
const consultation = (id: number, code: string, unitPrice: number) => ({
  id,
  code,
  unitPrice,
  name: code,
  isActive: true,
  treatments: [],
  effectiveDate: null,
  visitChargeKind: null,
  category: 'CONSULTATION',
  freeFollowUpEligible: false,
});
const permissions = [
  'visit:create',
  'visit:read',
  'invoice:create',
  'invoice:read',
  'invoice:update',
  'invoice:finalize',
  'payment:record',
  'charge-item:read',
];

let patientType: 'NEW' | 'ESTABLISHED';
let posts: { pathname: string; body: Record<string, unknown> }[];

const json = (body: unknown) => new Response(JSON.stringify(body));
const page = (data: unknown[]) => ({
  data,
  meta: { total: data.length, totalPages: 1, pageSize: 100, pageNumber: 1 },
});

function respond(input: RequestInfo | URL, init?: RequestInit) {
  const { pathname } = new URL(String(input), 'http://localhost');

  if (init?.method === 'POST') {
    posts.push({ pathname, body: init.body ? JSON.parse(String(init.body)) : {} });
    return json({
      data: { id: 90, patient, visitNumber: 'VST-90', visitDate: '2026-12-22', payment: { id: 1 } },
    });
  }

  switch (pathname) {
    case '/api/v1/visits/active':
      return json({ data: null });
    case '/api/v1/appointments/7':
      return json({ data: appointment });
    case '/api/v1/patients/42':
      return json({ data: patient });
    case '/api/v1/visits/patient-type':
      return json({ data: { patientType, lastCompletedVisit: null } });
    case '/api/v1/charge-items':
      return json(page([consultation(30, 'CONS_NEW', 500), consultation(31, 'CONS_EST', 350)]));
    case '/api/v1/me':
      return json({
        data: {
          roles: [],
          permissions,
          user: { doctorProfile: null },
          tenant: { timeZone: 'Asia/Kolkata' },
        },
      });
    default:
      return pathname === '/api/v1/visits/types'
        ? json(page([{ id: 1, code: 'OPD', name: 'OPD Consultation', isActive: true }]))
        : json(page([]));
  }
}

const amount = () => screen.getByLabelText(/Visit charge/) as HTMLInputElement;
const payment = () => screen.getByLabelText('Amount received') as HTMLInputElement;

async function openBilling() {
  const user = userEvent.setup();
  render(
    createElement(
      QueryClientProvider,
      { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) },
      createElement(CreateVisitPageImpl, { initialAppointmentId: 7 })
    )
  );
  const confirmPatient = async () => {
    const confirm = await screen.findByRole('button', { name: 'Confirm Patient' });
    await waitFor(() => expect(confirm.hasAttribute('disabled')).toBe(false));
    await user.click(confirm);
    await screen.findByRole('radio', { name: /Invoice and collect now/ });
  };
  await confirmPatient();
  await user.click(screen.getByRole('radio', { name: /Invoice and collect now/ }));
  await waitFor(() => expect(amount().value).toBe('500'));

  return { user, confirmPatient };
}

beforeEach(() => {
  posts = [];
  patientType = 'NEW';
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => respond(input, init))
  );
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe('Billing at Check-in', () => {
  it('should keep the charge and Payment when staff go back and confirm the same Patient', async () => {
    const { user, confirmPatient } = await openBilling();
    await user.clear(amount());
    await user.type(amount(), '300');
    await user.clear(payment());
    await user.type(payment(), '50');

    await user.click(screen.getByRole('button', { name: /Back/ }));
    await confirmPatient();

    expect(amount().value).toBe('300');
    expect(payment().value).toBe('50');
  });

  it('should stop for review when the Patient type changes while the Visit is created', async () => {
    const { user } = await openBilling();
    patientType = 'ESTABLISHED';
    await user.click(screen.getByRole('button', { name: 'Create Visit & Record Payment' }));

    expect(await screen.findByText(/The Patient type has just changed/)).toBeTruthy();
    expect(posts).toEqual([]);
    await waitFor(() => expect(amount().value).toBe('350'));
    expect(payment().value).toBe('350');

    await user.click(screen.getByRole('button', { name: 'Create Visit & Record Payment' }));

    await waitFor(() => expect(posts).toHaveLength(5));
    expect(posts.find(({ pathname }) => pathname.endsWith('/lines'))?.body).toEqual({
      quantity: 1,
      unitPrice: 350,
      chargeItemId: 31,
    });
    expect(posts.at(-1)?.body).toMatchObject({ amount: 350 });
  });
});

// @vitest-environment jsdom

import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement, createRef, Fragment, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { afterEach, describe, expect, it } from 'vitest';

import type { ChargeItem } from '@/app/api/lib/modules/charge-item/schemas/charge-item-schema';
import type { CreateVisitFormValues } from '../_utils/create-visit-form-schema';
import type { VisitPatientType } from '@/app/api/lib/modules/visit/schemas/visit-patient-type';
import { VisitBillingFields, type BillingEntry } from './visit-billing-fields';

const followUpCharge = {
  id: 4,
  name: 'Follow-up Consultation',
  code: 'FUP',
  category: 'CONSULTATION',
  isActive: true,
  unitPrice: 200,
} as ChargeItem;

function Form({
  chargeItems = [followUpCharge],
  hasRecentDoctorVisit = false,
  treatmentChargeItem = null,
  treatmentId = null,
  searchResults = [],
  onSearch = () => {},
  loading = false,
  error = false,
  paused = false,
  entryKey = '1:',
  patientType = 'ESTABLISHED',
}: {
  chargeItems?: ChargeItem[];
  hasRecentDoctorVisit?: boolean;
  treatmentChargeItem?: ChargeItem | null;
  treatmentId?: number | null;
  searchResults?: ChargeItem[];
  onSearch?: (query: string) => void;
  loading?: boolean;
  error?: boolean;
  paused?: boolean;
  entryKey?: string;
  patientType?: VisitPatientType;
}) {
  const [entryRef] = useState(() => createRef<BillingEntry | null>());
  const [pickedItem, setPickedItem] = useState<ChargeItem | null>(null);
  const [steppedBack, setSteppedBack] = useState(false);
  const [visitTypeCode, setVisitTypeCode] = useState<'FUP' | 'OPD' | 'PROC'>('FUP');
  const form = useForm<CreateVisitFormValues>({
    defaultValues: {
      mode: 'walk-in',
      appointmentId: '',
      patientId: '1',
      doctorId: '2',
      visitTypeId: '3',
      admitSourceId: '',
      chiefComplaint: '',
      remarks: '',
      createInvoice: false,
      paymentTiming: 'LATER',
      paymentClassification: 'SELF_PAY',
      insurer: '',
      policyReference: '',
      chargeItemId: '',
      chargeAmount: '',
      amountReceived: '0',
      paymentMethod: 'CASH',
      paymentReference: '',
    },
  });
  const chargeItemId = useWatch({ control: form.control, name: 'chargeItemId' });
  const amountReceived = useWatch({ control: form.control, name: 'amountReceived' });

  return createElement(
    Fragment,
    null,
    steppedBack
      ? null
      : createElement(VisitBillingFields, {
          paused,
          entryKey,
          entryRef,
          pickedItem,
          onPickItem: setPickedItem,
          control: form.control,
          errors: form.formState.errors,
          setValue: form.setValue,
          chargeItems,
          treatmentChargeItem,
          treatmentId,
          chargeItemSearch: { error: false, searching: false, results: searchResults, onSearch },
          canBill: true,
          canCollectPayment: true,
          visitTypeCode,
          patientType,
          visitDate: '2026-10-26',
          hasRecentDoctorVisit,
          loading,
          error,
          onRetry: () => {},
        }),
    createElement('output', { 'data-testid': 'charge-item-id' }, chargeItemId),
    createElement('output', { 'data-testid': 'amount-received' }, amountReceived),
    createElement(
      'button',
      { type: 'button', onClick: () => setSteppedBack((current) => !current) },
      'Step back or forward'
    ),
    createElement(
      'button',
      { type: 'button', onClick: () => setVisitTypeCode('OPD') },
      'Change to OPD'
    ),
    createElement(
      'button',
      { type: 'button', onClick: () => setVisitTypeCode('PROC') },
      'Change to PROC'
    )
  );
}

const chargeItemInput = () => screen.getByLabelText(/^Charge Item/) as HTMLInputElement;

afterEach(cleanup);

describe('Visit Billing', () => {
  it('should collect the suggested charge when collecting now is chosen first', async () => {
    const user = userEvent.setup();
    render(createElement(Form));
    expect(screen.getByRole('radio', { name: /No Invoice/ }).getAttribute('aria-checked')).toBe(
      'true'
    );

    await user.click(screen.getByRole('radio', { name: /Invoice and collect now/ }));
    await waitFor(() => expect(screen.getByTestId('amount-received').textContent).toBe('200'));
    expect((screen.getByLabelText('Amount received') as HTMLInputElement).value).toBe('200');

    await user.click(screen.getByRole('radio', { name: /No Invoice/ }));
    expect(screen.queryByLabelText(/Charge Item/)).toBeNull();
    expect(screen.getByTestId('amount-received').textContent).toBe('0');
  });

  it('prefills the follow-up Charge Item and makes Pay now or later explicit', async () => {
    const user = userEvent.setup();
    render(createElement(Form));
    await user.click(screen.getByRole('radio', { name: /Invoice, pay later/ }));
    await waitFor(() => expect(screen.getByTestId('charge-item-id').textContent).toBe('4'));
    expect(chargeItemInput().value).toBe('FUP · Follow-up Consultation');
    await user.click(chargeItemInput());
    expect(await screen.findAllByRole('option')).toHaveLength(1);
    await user.keyboard('{Escape}');
    expect((screen.getByLabelText(/Visit charge/) as HTMLInputElement).value).toBe('200');

    await user.click(screen.getByRole('radio', { name: /Invoice and collect now/ }));
    expect((screen.getByLabelText('Amount received') as HTMLInputElement).value).toBe('200');
    expect(screen.getByTestId('amount-received').textContent).toBe('200');

    await user.click(screen.getByRole('radio', { name: /Invoice, pay later/ }));
    expect(screen.queryByLabelText('Amount received')).toBeNull();
    expect(screen.getByTestId('amount-received').textContent).toBe('0');

    await user.click(screen.getByRole('button', { name: 'Change to OPD' }));
    await waitFor(() => expect(screen.getByTestId('charge-item-id').textContent).toBe(''));
  });

  it('should require staff to choose a coded consultation level and use its price', async () => {
    const user = userEvent.setup();
    const levels = [
      {
        ...followUpCharge,
        id: 12,
        code: '99212',
        name: 'Established Patient Level Two',
        visitChargeKind: 'ESTABLISHED_CONSULTATION',
        unitPrice: 90,
      },
      {
        ...followUpCharge,
        id: 13,
        code: '99213',
        name: 'Established Patient Level Three',
        visitChargeKind: 'ESTABLISHED_CONSULTATION',
        unitPrice: 120,
      },
    ] as ChargeItem[];
    render(createElement(Form, { chargeItems: levels }));
    await user.click(screen.getByRole('button', { name: 'Change to OPD' }));
    await user.click(screen.getByRole('radio', { name: /Invoice, pay later/ }));
    expect(screen.getByTestId('charge-item-id').textContent).toBe('');
    await user.click(chargeItemInput());
    await user.click(await screen.findByRole('option', { name: /Level Three/ }));
    expect(screen.getByTestId('charge-item-id').textContent).toBe('13');
    expect((screen.getByLabelText(/Visit charge/) as HTMLInputElement).value).toBe('120');
    await user.selectOptions(screen.getByLabelText(/Payment classification/), 'REIMBURSEMENT');
    expect((screen.getByLabelText(/Visit charge/) as HTMLInputElement).value).toBe('120');
  });

  it('suggests zero only for an eligible recent follow-up', async () => {
    const user = userEvent.setup();
    render(
      createElement(Form, {
        chargeItems: [{ ...followUpCharge, freeFollowUpEligible: true }],
        hasRecentDoctorVisit: true,
      })
    );
    await user.click(screen.getByRole('radio', { name: /Invoice, pay later/ }));
    await waitFor(() => expect(screen.getByTestId('charge-item-id').textContent).toBe('4'));
    await user.click(chargeItemInput());
    expect((await screen.findByRole('option')).textContent).toContain('0.00');
    await user.keyboard('{Escape}');
    expect((screen.getByLabelText(/Visit charge/) as HTMLInputElement).value).toBe('0');
    expect(screen.getByText(/Eligible follow-up within 7 days/)).toBeTruthy();
  });

  it('waives an eligible established CPT service when used on a qualifying follow-up Visit', async () => {
    const user = userEvent.setup();
    render(
      createElement(Form, {
        chargeItems: [
          {
            ...followUpCharge,
            id: 13,
            code: '99213',
            name: 'Established Patient Level Three',
            visitChargeKind: 'ESTABLISHED_CONSULTATION',
            freeFollowUpEligible: true,
            unitPrice: 120,
          } as ChargeItem,
        ],
        hasRecentDoctorVisit: true,
      })
    );
    await user.click(screen.getByRole('radio', { name: /Invoice, pay later/ }));
    await user.click(chargeItemInput());
    await user.click(await screen.findByRole('option', { name: /Level Three/ }));
    expect((screen.getByLabelText(/Visit charge/) as HTMLInputElement).value).toBe('0');
  });

  const session = {
    ...followUpCharge,
    id: 20,
    code: 'TREAT_SESSION',
    name: 'Treatment Session',
    category: 'PROCEDURE',
    visitChargeKind: 'TREATMENT_SESSION',
    unitPrice: 250,
  } as ChargeItem;
  const abhyanga = {
    ...followUpCharge,
    id: 21,
    code: 'ABH',
    name: 'Abhyanga + Swedana',
    category: 'PROCEDURE',
    unitPrice: 320,
  } as ChargeItem;

  it('should suggest the price of the booked Treatment over the general session charge', async () => {
    const user = userEvent.setup();
    render(createElement(Form, { chargeItems: [session], treatmentChargeItem: abhyanga }));
    await user.click(screen.getByRole('button', { name: 'Change to PROC' }));
    await user.click(screen.getByRole('radio', { name: /Invoice, pay later/ }));

    await waitFor(() => expect(screen.getByTestId('charge-item-id').textContent).toBe('21'));
    expect((screen.getByLabelText(/Visit charge/) as HTMLInputElement).value).toBe('320');
    expect(screen.getByText(/Priced for the Treatment booked/)).toBeTruthy();
  });

  it('should fall back to the general session charge until the Treatment price is effective', async () => {
    const user = userEvent.setup();
    render(
      createElement(Form, {
        chargeItems: [session],
        treatmentChargeItem: { ...abhyanga, effectiveDate: '2027-01-01' },
      })
    );
    await user.click(screen.getByRole('button', { name: 'Change to PROC' }));
    await user.click(screen.getByRole('radio', { name: /Invoice, pay later/ }));

    await waitFor(() => expect(screen.getByTestId('charge-item-id').textContent).toBe('20'));
  });

  it.each([
    ['is loading', { loading: true }],
    ['could not be loaded', { error: true }],
  ])(
    'should not take amounts that the suggestion would replace while the price %s',
    async (_case, pending) => {
      const user = userEvent.setup();
      const props = { chargeItems: [session], treatmentId: 7 };
      const view = render(createElement(Form, { ...props, ...pending }));
      await user.click(screen.getByRole('button', { name: 'Change to PROC' }));
      await user.click(screen.getByRole('radio', { name: /Invoice and collect now/ }));
      const charge = screen.getByLabelText(/Visit charge/) as HTMLInputElement;
      const payment = screen.getByLabelText('Amount received') as HTMLInputElement;
      expect(charge.disabled).toBe(true);
      expect(payment.disabled).toBe(true);

      view.rerender(createElement(Form, { ...props, treatmentChargeItem: abhyanga }));
      await waitFor(() => expect(charge.value).toBe('320'));
      expect(payment.value).toBe('320');

      await user.clear(payment);
      await user.type(payment, '50');
      await user.clear(charge);
      await user.type(charge, '300');
      expect(charge.value).toBe('300');
      expect(payment.value).toBe('50');
    }
  );

  describe('when the Treatment price is refreshed', () => {
    const steam = { ...abhyanga, id: 22, code: 'STM', name: 'Steam', unitPrice: 90 };
    const amount = () => screen.getByLabelText(/Visit charge/) as HTMLInputElement;

    async function openWithSuggestion() {
      const user = userEvent.setup();
      const props = { chargeItems: [session], treatmentId: 7, searchResults: [followUpCharge] };
      const view = render(createElement(Form, { ...props, treatmentChargeItem: abhyanga }));
      await user.click(screen.getByRole('button', { name: 'Change to PROC' }));
      await user.click(screen.getByRole('radio', { name: /Invoice, pay later/ }));
      await waitFor(() => expect(amount().value).toBe('320'));

      return {
        user,
        refresh: (treatmentId = 7, treatmentChargeItem = steam) =>
          view.rerender(createElement(Form, { ...props, treatmentId, treatmentChargeItem })),
      };
    }

    it('should follow it while the suggestion is untouched', async () => {
      const { refresh } = await openWithSuggestion();
      refresh();

      await waitFor(() => expect(screen.getByTestId('charge-item-id').textContent).toBe('22'));
      expect(amount().value).toBe('90');
    });

    it('should follow a new price on the same Charge Item, with an untouched Payment', async () => {
      const { user, refresh } = await openWithSuggestion();
      await user.click(screen.getByRole('radio', { name: /Invoice and collect now/ }));
      refresh(7, { ...abhyanga, unitPrice: 400 });

      await waitFor(() => expect(amount().value).toBe('400'));
      expect(screen.getByTestId('charge-item-id').textContent).toBe('21');
      expect(screen.getByTestId('amount-received').textContent).toBe('400');
    });

    it('should drop the same Charge Item once it is no longer effective', async () => {
      const { refresh } = await openWithSuggestion();
      refresh(7, { ...abhyanga, effectiveDate: '2027-01-01' });

      await waitFor(() => expect(screen.getByTestId('charge-item-id').textContent).toBe('20'));
      expect(amount().value).toBe('250');
    });

    it('should keep what staff entered when the same Charge Item gets a new price', async () => {
      const { user, refresh } = await openWithSuggestion();
      await user.click(screen.getByRole('radio', { name: /Invoice and collect now/ }));
      const payment = screen.getByLabelText('Amount received');
      await user.clear(payment);
      await user.type(payment, '50');
      refresh(7, { ...abhyanga, unitPrice: 400 });
      await waitFor(() => expect(amount().value).toBe('400'));
      expect(screen.getByTestId('amount-received').textContent).toBe('50');

      await user.clear(amount());
      await user.type(amount(), '300');
      refresh(7, { ...abhyanga, unitPrice: 450 });
      expect(amount().value).toBe('300');
      expect(screen.getByTestId('amount-received').textContent).toBe('50');
    });

    it('should keep an amount or a Charge Item that staff entered', async () => {
      const { user, refresh } = await openWithSuggestion();
      await user.clear(amount());
      await user.type(amount(), '300');
      refresh();

      expect(screen.getByTestId('charge-item-id').textContent).toBe('21');
      expect(chargeItemInput().value).toBe('ABH · Abhyanga + Swedana');
      expect(amount().value).toBe('300');
    });

    it('should keep an amount entered before any Charge Item was suggested', async () => {
      const user = userEvent.setup();
      const props = { chargeItems: [], treatmentId: 7 };
      const view = render(createElement(Form, props));
      await user.click(screen.getByRole('button', { name: 'Change to PROC' }));
      await user.click(screen.getByRole('radio', { name: /Invoice, pay later/ }));
      await user.type(amount(), '300');
      view.rerender(createElement(Form, { ...props, treatmentChargeItem: steam }));

      expect(amount().value).toBe('300');
    });

    it('should keep a Payment that staff entered and still follow the refreshed charge', async () => {
      const { user, refresh } = await openWithSuggestion();
      await user.click(screen.getByRole('radio', { name: /Invoice and collect now/ }));
      const payment = screen.getByLabelText('Amount received') as HTMLInputElement;
      expect(payment.value).toBe('320');
      await user.clear(payment);
      await user.type(payment, '50');
      refresh();

      await waitFor(() => expect(amount().value).toBe('90'));
      expect(screen.getByTestId('amount-received').textContent).toBe('50');
    });

    it('should keep the Payment on the full charge while it is untouched', async () => {
      const { user, refresh } = await openWithSuggestion();
      await user.click(screen.getByRole('radio', { name: /Invoice and collect now/ }));
      await user.clear(screen.getByLabelText('Amount received'));
      // Choosing how to bill again starts the Payment over from the full charge.
      await user.click(screen.getByRole('radio', { name: /Invoice, pay later/ }));
      await user.click(screen.getByRole('radio', { name: /Invoice and collect now/ }));
      refresh();

      await waitFor(() => expect(amount().value).toBe('90'));
      expect(screen.getByTestId('amount-received').textContent).toBe('90');
    });

    it('should suggest again when another Treatment is booked', async () => {
      const { user, refresh } = await openWithSuggestion();
      await user.clear(amount());
      await user.type(amount(), '300');
      refresh(8);

      await waitFor(() => expect(screen.getByTestId('charge-item-id').textContent).toBe('22'));
      expect(amount().value).toBe('90');
    });
  });

  describe('when something else about the Check-in changes', () => {
    const newVisit = {
      ...followUpCharge,
      id: 30,
      code: 'CONS_NEW',
      name: 'New Consultation',
      unitPrice: 500,
    } as ChargeItem;
    const established = { ...newVisit, id: 31, code: 'CONS_EST', name: 'Return', unitPrice: 350 };
    const amount = () => screen.getByLabelText(/Visit charge/) as HTMLInputElement;
    const payment = () => screen.getByLabelText('Amount received') as HTMLInputElement;

    async function openConsultation(props: Parameters<typeof Form>[0] = {}) {
      const user = userEvent.setup();
      const base = { chargeItems: [newVisit, established], ...props };
      const view = render(createElement(Form, base));
      await user.click(screen.getByRole('button', { name: 'Change to OPD' }));
      await user.click(screen.getByRole('radio', { name: /Invoice and collect now/ }));
      await waitFor(() => expect(amount().value).toBe('350'));
      const enter = async (input: HTMLInputElement, value: string) => {
        await user.clear(input);
        await user.type(input, value);
      };

      return {
        user,
        enter,
        change: (next: Parameters<typeof Form>[0]) =>
          view.rerender(createElement(Form, { ...base, ...next })),
        stepBackAndForward: async () => {
          await user.click(screen.getByRole('button', { name: 'Step back or forward' }));
          expect(screen.queryByLabelText(/Visit charge/)).toBeNull();
          await user.click(screen.getByRole('button', { name: 'Step back or forward' }));
        },
      };
    }

    it('should keep the charge and Payment that staff entered after a step back', async () => {
      const { enter, stepBackAndForward } = await openConsultation();
      await enter(amount(), '300');
      await enter(payment(), '50');
      await stepBackAndForward();

      expect(amount().value).toBe('300');
      expect(payment().value).toBe('50');
    });

    it('should keep a searched Charge Item on show after a step back', async () => {
      const { user, stepBackAndForward } = await openConsultation({ searchResults: [abhyanga] });
      await user.clear(chargeItemInput());
      await user.type(chargeItemInput(), 'abh');
      await user.click(await screen.findByRole('option', { name: /Abhyanga/ }));
      await stepBackAndForward();

      expect(chargeItemInput().value).toBe('ABH · Abhyanga + Swedana');
      expect(amount().value).toBe('320');
    });

    it('should start over for another Patient or Appointment', async () => {
      const { enter, change } = await openConsultation();
      await enter(amount(), '300');
      await enter(payment(), '50');
      change({ entryKey: '2:' });

      await waitFor(() => expect(amount().value).toBe('350'));
      expect(payment().value).toBe('350');
    });

    it('should keep what staff entered when the Patient type changes', async () => {
      const { enter, change } = await openConsultation();
      await enter(amount(), '300');
      await enter(payment(), '50');
      change({ patientType: 'NEW' });

      expect(screen.getByTestId('charge-item-id').textContent).toBe('31');
      expect(amount().value).toBe('300');
      expect(payment().value).toBe('50');
    });

    it('should follow the Patient type while untouched, once saving has ended', async () => {
      const { change } = await openConsultation();
      change({ patientType: 'NEW', paused: true });
      expect(amount().value).toBe('350');

      change({ patientType: 'NEW' });
      await waitFor(() => expect(amount().value).toBe('500'));
      expect(payment().value).toBe('500');
    });

    it('should follow a new price on the general charge until staff change it', async () => {
      const { enter, change } = await openConsultation();
      change({ chargeItems: [{ ...established, unitPrice: 375 }] });
      await waitFor(() => expect(amount().value).toBe('375'));
      expect(payment().value).toBe('375');

      await enter(amount(), '300');
      change({ chargeItems: [{ ...established, unitPrice: 390 }] });
      expect(amount().value).toBe('300');
    });

    it('should follow a general charge that becomes free for a follow-up', async () => {
      const user = userEvent.setup();
      const props = { hasRecentDoctorVisit: true };
      const view = render(createElement(Form, props));
      await user.click(screen.getByRole('radio', { name: /Invoice, pay later/ }));
      await waitFor(() => expect(amount().value).toBe('200'));
      const free = { ...followUpCharge, freeFollowUpEligible: true };
      view.rerender(createElement(Form, { ...props, chargeItems: [free] }));

      await waitFor(() => expect(amount().value).toBe('0'));
    });
  });

  it('should search all Charge Items and keep the picked one', async () => {
    const user = userEvent.setup();
    const searches: string[] = [];
    render(
      createElement(Form, {
        searchResults: [abhyanga],
        onSearch: (query: string) => searches.push(query),
      })
    );
    await user.click(screen.getByRole('radio', { name: /Invoice, pay later/ }));
    await waitFor(() => expect(screen.getByTestId('charge-item-id').textContent).toBe('4'));

    await user.clear(chargeItemInput());
    expect(screen.getByTestId('charge-item-id').textContent).toBe('4');
    await user.type(chargeItemInput(), 'abh');
    expect(searches).toContain('abh');
    await user.click(await screen.findByRole('option', { name: /Abhyanga/ }));

    expect(screen.getByTestId('charge-item-id').textContent).toBe('21');
    expect(chargeItemInput().value).toBe('ABH · Abhyanga + Swedana');
    expect((screen.getByLabelText(/Visit charge/) as HTMLInputElement).value).toBe('320');
  });
});

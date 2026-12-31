import type { Control, FieldErrors, UseFormSetValue } from 'react-hook-form';
import { Controller, useWatch } from 'react-hook-form';
import { useEffect, type RefObject } from 'react';
import type { IconType } from 'react-icons';
import { CiClock1, CiMoneyBill, CiNoWaitingSign, CiReceipt } from 'react-icons/ci';
import { PiArrowsCounterClockwiseLight } from 'react-icons/pi';

import type { ChargeItem } from '@/app/api/lib/modules/charge-item/schemas/charge-item-schema';
import type { VisitPatientType } from '@/app/api/lib/modules/visit/schemas/visit-patient-type';
import {
  PAYMENT_METHOD_OPTIONS,
  formatMoney,
} from '@/app/(protected)/billing/_utils/invoice-display';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldLabel,
  FieldTitle,
} from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { SkeletonCrossfade } from '@/components/app/skeleton-crossfade';
import { Skeleton } from '@/components/ui/skeleton';

import { billingChoiceOf, billingChoiceValues, type BillingChoice } from '../_utils/billing-choice';
import type { CreateVisitFormValues } from '../_utils/create-visit-form-schema';
import { SectionHeading } from './section-heading';
import {
  listVisitChargeItems,
  isEffectiveOn,
  isFreeFollowUpCharge,
  suggestedVisitChargeKind,
} from '../_utils/visit-charge-options';
import { VisitChargeItemCombobox, type ChargeItemSearch } from './visit-charge-item-combobox';

const BILLING_CHOICES = [
  {
    value: 'none',
    label: 'No Invoice',
    description: 'Bill later from Billing',
    icon: CiNoWaitingSign,
  },
  {
    value: 'later',
    label: 'Invoice, pay later',
    description: 'Full amount stays due',
    icon: CiClock1,
  },
  {
    value: 'now',
    label: 'Invoice and collect now',
    description: 'Full or partial Payment',
    icon: CiMoneyBill,
  },
] as const satisfies ReadonlyArray<{
  value: BillingChoice;
  label: string;
  description: string;
  icon: IconType;
}>;

/** What the Billing section remembers about one Check-in, so staff entries outlive a step back. */
export type BillingEntry = {
  context: string;
  /** The Charge Item and amount last suggested. */
  suggestion: string | null;
  chargeSetByStaff: boolean;
  paymentSetByStaff: boolean;
};

type Props = {
  /** Identifies the Patient and Appointment being checked in. */
  entryKey: string;
  /** Owned by the page, because this section is removed when staff step back to the Patient. */
  entryRef: RefObject<BillingEntry | null>;
  /** The item staff picked from a search, which is not among the offered ones. */
  pickedItem: ChargeItem | null;
  onPickItem: (item: ChargeItem | null) => void;
  /** Keeps the suggestion as it is while the Visit is being saved. */
  paused: boolean;
  control: Control<CreateVisitFormValues>;
  errors: FieldErrors<CreateVisitFormValues>;
  setValue: UseFormSetValue<CreateVisitFormValues>;
  /** The Charge Items offered without a search. */
  chargeItems: ChargeItem[];
  /** The Charge Item that prices the Appointment's Treatment, when one is linked. */
  treatmentChargeItem: ChargeItem | null;
  /** The Treatment booked in the Appointment. */
  treatmentId: number | null;
  chargeItemSearch: ChargeItemSearch;
  canBill: boolean;
  canCollectPayment: boolean;
  visitTypeCode: string | null;
  patientType: VisitPatientType | null;
  visitDate: string | null;
  hasRecentDoctorVisit: boolean;
  loading: boolean;
  error: boolean;
  onRetry: () => void;
};

export function VisitBillingFields({
  entryKey,
  entryRef,
  pickedItem,
  onPickItem,
  paused,
  control,
  errors,
  setValue,
  chargeItems,
  treatmentChargeItem,
  treatmentId,
  chargeItemSearch,
  canBill,
  canCollectPayment,
  visitTypeCode,
  patientType,
  visitDate,
  hasRecentDoctorVisit,
  loading,
  error,
  onRetry,
}: Props) {
  const createInvoice = useWatch({ control, name: 'createInvoice' });
  const paymentClassification = useWatch({ control, name: 'paymentClassification' });
  const paymentTiming = useWatch({ control, name: 'paymentTiming' });
  const chargeItemId = useWatch({ control, name: 'chargeItemId' });
  const chargeAmount = useWatch({ control, name: 'chargeAmount' });
  const amountReceived = useWatch({ control, name: 'amountReceived' });
  const calculatedBalance =
    Number(chargeAmount || 0) - (paymentTiming === 'NOW' ? Number(amountReceived || 0) : 0);
  // The suggestion made once loading ends would replace an amount entered before it.
  const suggestionPending = loading || error;
  const balance =
    chargeAmount && Number.isFinite(calculatedBalance) ? Math.max(0, calculatedBalance) : null;

  useEffect(() => {
    if (!createInvoice || paused || suggestionPending) return;
    // Choosing another Patient, Appointment, Treatment or Visit Type starts the charge over. Anything
    // else that changes, such as a price or the Patient type, never replaces what staff entered.
    const context = `${entryKey}:${visitTypeCode ?? ''}:${treatmentId ?? ''}`;
    if (entryRef.current?.context !== context) {
      entryRef.current = {
        context,
        suggestion: null,
        chargeSetByStaff: false,
        paymentSetByStaff: false,
      };
    }
    const entry = entryRef.current;
    if (entry.chargeSetByStaff) return;

    const kind = suggestedVisitChargeKind(visitTypeCode, patientType);
    const candidates = kind ? listVisitChargeItems(chargeItems, kind, visitDate) : [];
    // A CPT level must be selected by staff from the documented service; Visit type alone cannot establish it.
    const onlyCandidate =
      candidates.length === 1 && !/^\d{5}$/.test(candidates[0].code) ? candidates[0] : null;
    // The price of the Appointment's own Treatment beats the general Treatment Session charge.
    const match =
      kind === 'TREATMENT_SESSION' &&
      treatmentChargeItem &&
      isEffectiveOn(treatmentChargeItem, visitDate)
        ? treatmentChargeItem
        : onlyCandidate;
    const amount = match
      ? String(
          isFreeFollowUpCharge(match, visitTypeCode, hasRecentDoctorVisit) ? 0 : match.unitPrice
        )
      : '';
    const suggestion = `${match?.id ?? ''}:${amount}`;
    if (entry.suggestion === suggestion) return;
    entry.suggestion = suggestion;

    setValue('chargeItemId', match ? String(match.id) : '', { shouldValidate: true });
    setValue('chargeAmount', amount, { shouldValidate: true });
    // Collecting now defaults to the full suggested charge.
    if (paymentTiming === 'NOW' && !entry.paymentSetByStaff) {
      setValue('amountReceived', amount, { shouldValidate: true });
    }
  }, [
    paused,
    entryKey,
    entryRef,
    chargeItems,
    createInvoice,
    treatmentChargeItem,
    treatmentId,
    patientType,
    paymentTiming,
    setValue,
    visitTypeCode,
    visitDate,
    suggestionPending,
    hasRecentDoctorVisit,
  ]);

  function markSetByStaff(field: 'chargeSetByStaff' | 'paymentSetByStaff', set = true) {
    if (entryRef.current) entryRef.current[field] = set;
  }

  const selectedItem =
    [treatmentChargeItem, pickedItem, ...chargeItems].find(
      (item) => item?.id === Number(chargeItemId)
    ) ?? null;
  const freeFollowUp =
    selectedItem && isFreeFollowUpCharge(selectedItem, visitTypeCode, hasRecentDoctorVisit);

  const priceOf = (item: ChargeItem) =>
    isFreeFollowUpCharge(item, visitTypeCode, hasRecentDoctorVisit) ? 0 : item.unitPrice;

  const choice = billingChoiceOf({ createInvoice, paymentTiming });

  function chooseBilling(next: BillingChoice) {
    const values = billingChoiceValues(next, chargeAmount);
    markSetByStaff('paymentSetByStaff', false);
    setValue('createInvoice', values.createInvoice, { shouldDirty: true });
    setValue('paymentTiming', values.paymentTiming, { shouldDirty: true });
    setValue('amountReceived', values.amountReceived, { shouldValidate: next === 'now' });
  }

  return (
    <Card>
      <CardHeader>
        <SectionHeading
          icon={<CiReceipt className="size-5" />}
          title="Billing"
          description="Optional at Check-in. A partial Payment leaves a Balance Due."
        />
      </CardHeader>
      <CardContent className="space-y-4">
        <RadioGroup
          aria-label="Billing at Check-in"
          value={choice}
          onValueChange={(value) => chooseBilling(value as BillingChoice)}
          className="grid gap-3 md:grid-cols-3"
        >
          {BILLING_CHOICES.map((option) => {
            const unavailable =
              option.value !== 'none' &&
              (!canBill || (option.value === 'now' && !canCollectPayment));
            return (
              <FieldLabel key={option.value} htmlFor={`visit-billing-${option.value}`}>
                <Field orientation="horizontal" data-disabled={unavailable}>
                  <RadioGroupItem
                    id={`visit-billing-${option.value}`}
                    value={option.value}
                    disabled={unavailable}
                  />
                  <FieldContent>
                    <FieldTitle className="flex items-center gap-2">
                      <option.icon className="text-primary size-4" aria-hidden />
                      {option.label}
                    </FieldTitle>
                    <FieldDescription className="text-xs">
                      {option.value === 'now' && canBill && !canCollectPayment
                        ? 'Needs Payment recording permission'
                        : option.description}
                    </FieldDescription>
                  </FieldContent>
                </Field>
              </FieldLabel>
            );
          })}
        </RadioGroup>

        {!canBill ? (
          <Alert>
            <AlertDescription>
              Your current permissions do not allow Invoice creation with this Visit. You can create
              the Visit and continue in Billing.
            </AlertDescription>
          </Alert>
        ) : null}

        {createInvoice && canBill ? (
          <div className="space-y-4 border-t pt-4">
            {error ? (
              <Alert variant="destructive">
                <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
                  Charge Items could not be loaded.
                  <Button type="button" variant="outline" size="sm" onClick={onRetry}>
                    <PiArrowsCounterClockwiseLight className="size-4" /> Retry
                  </Button>
                </AlertDescription>
              </Alert>
            ) : null}
            {!loading && !error && chargeItems.length === 0 && !treatmentChargeItem ? (
              <p className="text-muted-foreground text-sm">
                No Visit services are set up. Search for another Charge Item, or create the Visit
                without an Invoice.
              </p>
            ) : null}
            <p className="text-muted-foreground text-sm">
              Select the documented Visit service, or search all Charge Items by name or code. You
              can adjust this Visit&apos;s charge below.
            </p>
            <Controller
              control={control}
              name="paymentClassification"
              render={({ field }) => (
                <Field>
                  <FieldLabel htmlFor="visit-payment-classification">
                    Payment classification{' '}
                    <span aria-hidden="true" className="text-destructive">
                      *
                    </span>
                  </FieldLabel>
                  <NativeSelect {...field} id="visit-payment-classification" className="w-full">
                    <NativeSelectOption value="SELF_PAY">Cash / Self-pay</NativeSelectOption>
                    <NativeSelectOption value="REIMBURSEMENT">
                      Insurance reimbursement (Patient responsible)
                    </NativeSelectOption>
                  </NativeSelect>
                </Field>
              )}
            />
            {paymentClassification === 'REIMBURSEMENT' ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <Controller
                  control={control}
                  name="insurer"
                  render={({ field }) => (
                    <Field data-invalid={Boolean(errors.insurer)}>
                      <FieldLabel htmlFor="visit-insurer">
                        Insurer for reimbursement documentation
                      </FieldLabel>
                      <Input {...field} id="visit-insurer" placeholder="Insurance payer" />
                      <FieldError>{errors.insurer?.message}</FieldError>
                    </Field>
                  )}
                />
                <Controller
                  control={control}
                  name="policyReference"
                  render={({ field }) => (
                    <Field data-invalid={Boolean(errors.policyReference)}>
                      <FieldLabel htmlFor="visit-policy">Policy / Member Reference</FieldLabel>
                      <Input {...field} id="visit-policy" placeholder="Policy number" />
                      <FieldError>{errors.policyReference?.message}</FieldError>
                    </Field>
                  )}
                />
                <p className="text-muted-foreground text-xs sm:col-span-2">
                  The Invoice records these details for Patient reimbursement. This does not submit
                  an insurance claim or collect Payment unless Pay now is selected.
                </p>
              </div>
            ) : null}
            <div className="grid gap-4 sm:grid-cols-2">
              <SkeletonCrossfade
                isLoading={loading}
                skeleton={
                  <div className="space-y-2" aria-label="Loading Charge Items">
                    <Skeleton className="h-4 w-24" />
                    <Skeleton className="h-10 w-full" />
                  </div>
                }
              >
                <Controller
                  control={control}
                  name="chargeItemId"
                  render={({ field }) => (
                    <Field data-invalid={Boolean(errors.chargeItemId)}>
                      <FieldLabel htmlFor="visit-charge-item">
                        Charge Item{' '}
                        <span aria-hidden="true" className="text-destructive">
                          *
                        </span>
                      </FieldLabel>
                      <VisitChargeItemCombobox
                        id="visit-charge-item"
                        value={selectedItem}
                        priceOf={priceOf}
                        visitDate={visitDate}
                        chargeItems={chargeItems}
                        search={chargeItemSearch}
                        treatmentChargeItem={treatmentChargeItem}
                        disabled={suggestionPending}
                        invalid={Boolean(errors.chargeItemId)}
                        onBlur={field.onBlur}
                        onSelect={(item) => {
                          onPickItem(item);
                          markSetByStaff('chargeSetByStaff');
                          field.onChange(String(item.id));
                          setValue('chargeAmount', String(priceOf(item)), { shouldValidate: true });
                        }}
                      />
                      <FieldError>{errors.chargeItemId?.message}</FieldError>
                      {selectedItem && selectedItem.id === treatmentChargeItem?.id ? (
                        <p className="text-muted-foreground text-xs">
                          Priced for the Treatment booked in this Appointment.
                        </p>
                      ) : null}
                      {freeFollowUp ? (
                        <p className="text-muted-foreground text-xs">
                          Eligible follow-up within 7 days of a completed Doctor Visit: suggested
                          charge is zero. Confirm the policy before saving.
                        </p>
                      ) : null}
                    </Field>
                  )}
                />
              </SkeletonCrossfade>
              <Controller
                control={control}
                name="chargeAmount"
                render={({ field }) => (
                  <Field data-invalid={Boolean(errors.chargeAmount)}>
                    <FieldLabel htmlFor="visit-charge-amount">
                      Visit charge{' '}
                      <span aria-hidden="true" className="text-destructive">
                        *
                      </span>
                    </FieldLabel>
                    <Input
                      {...field}
                      onChange={(event) => {
                        markSetByStaff('chargeSetByStaff');
                        // Keeps the item on show if a refresh replaces the suggested one.
                        onPickItem(selectedItem);
                        field.onChange(event);
                      }}
                      id="visit-charge-amount"
                      disabled={suggestionPending}
                      aria-required
                      type="number"
                      min="0"
                      step="0.01"
                      inputMode="decimal"
                      placeholder="0.00"
                    />
                    <FieldError>{errors.chargeAmount?.message}</FieldError>
                  </Field>
                )}
              />
              {paymentTiming === 'NOW' ? (
                <Controller
                  control={control}
                  name="amountReceived"
                  render={({ field }) => (
                    <Field data-invalid={Boolean(errors.amountReceived)}>
                      <FieldLabel htmlFor="visit-amount-received">Amount received</FieldLabel>
                      <Input
                        {...field}
                        onChange={(event) => {
                          markSetByStaff('paymentSetByStaff');
                          field.onChange(event);
                        }}
                        id="visit-amount-received"
                        disabled={suggestionPending}
                        type="number"
                        min="0"
                        step="0.01"
                        inputMode="decimal"
                        placeholder="0.00"
                      />
                      <FieldError>{errors.amountReceived?.message}</FieldError>
                    </Field>
                  )}
                />
              ) : null}
              {paymentTiming === 'NOW' && Number(amountReceived) > 0 ? (
                <Controller
                  control={control}
                  name="paymentMethod"
                  render={({ field }) => (
                    <Field>
                      <FieldLabel htmlFor="visit-payment-method">
                        Payment method{' '}
                        <span aria-hidden="true" className="text-destructive">
                          *
                        </span>
                      </FieldLabel>
                      <NativeSelect {...field} id="visit-payment-method" className="w-full">
                        {PAYMENT_METHOD_OPTIONS.map((method) => (
                          <NativeSelectOption key={method.value} value={method.value}>
                            {method.label}
                          </NativeSelectOption>
                        ))}
                      </NativeSelect>
                    </Field>
                  )}
                />
              ) : null}
              {paymentTiming === 'NOW' && Number(amountReceived) > 0 ? (
                <Controller
                  control={control}
                  name="paymentReference"
                  render={({ field }) => (
                    <Field
                      data-invalid={Boolean(errors.paymentReference)}
                      className="sm:col-span-2"
                    >
                      <FieldLabel htmlFor="visit-payment-reference">Payment reference</FieldLabel>
                      <Input
                        {...field}
                        id="visit-payment-reference"
                        placeholder="POS, transfer, or receipt reference"
                      />
                      <FieldError>{errors.paymentReference?.message}</FieldError>
                    </Field>
                  )}
                />
              ) : null}
            </div>
            <div className="bg-muted/50 flex flex-wrap justify-between gap-2 rounded-md border p-3 text-sm">
              <span className="text-muted-foreground">Remaining amount</span>
              <span className="font-mono font-semibold tabular-nums">
                {balance === null ? '—' : formatMoney(balance)}
              </span>
            </div>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

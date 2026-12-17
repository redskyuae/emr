'use client';

import { useState } from 'react';
import { useQueryState } from 'nuqs';
import Link from 'next/link';
import {
  CiCircleAlert,
  CiCircleRemove,
  CiFloppyDisk,
  CiLogout,
  CiMemoPad,
  CiReceipt,
  CiUser,
  CiWavePulse1,
} from 'react-icons/ci';
import {
  PiBedLight,
  PiHeartbeatDuotone,
  PiNotePencilDuotone,
  PiArrowsLeftRightLight,
  PiArrowsLeftRightDuotone,
} from 'react-icons/pi';
import { toast } from 'sonner';

import { AllergyBanner } from '@/app/(protected)/patients/[id]/_components/_chart/allergy-banner';
import { getApiErrorMessage } from '@/app/queries/api-error';
import { useAdmission } from '@/app/queries/admissions/useAdmission';
import { useUpdateAdmission } from '@/app/queries/admissions/useUpdateAdmission';
import { useAllergensQuery } from '@/app/queries/clinical-masters/allergens/useAllergens';
import { useClinicalNoteTypesQuery } from '@/app/queries/clinical-masters/note-types/useClinicalNoteTypes';
import { useHasPermission, useTenantTimeZone } from '@/app/queries/identity-access/useCurrentUser';
import { usePatientChartQuery } from '@/app/queries/patients/chart/usePatientChart';
import { RichTextContent } from '@/components/clinical/rich-text-content';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/app/empty-state';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { CancelAdmissionDialog } from '../../_components/_modals/cancel-admission-dialog';
import { DischargeDialog } from '../../_components/_modals/discharge-dialog';
import { TransferBedDialog } from '../../_components/_modals/transfer-bed-dialog';
import {
  admissionStatusPresentation,
  dischargeDispositionLabel,
  toDateInputValue,
  toDisplayDate,
} from '../../_utils/admission-status';
import { AddNoteSheet } from './_sheets/add-note-sheet';
import { RecordVitalsSheet } from './_sheets/record-vitals-sheet';
import { AdmissionStatusTimeline } from './admission-status-timeline';

// Vital Signs and Clinical Notes are read from the Patient Chart, which needs `patient-chart:read`.
function ChartAccessNotice() {
  return (
    <p className="text-muted-foreground text-sm">
      You do not have permission to view the Patient Chart.
    </p>
  );
}

export function AdmissionDetailImpl({ admissionId }: { admissionId: number }) {
  const timeZone = useTenantTimeZone();
  const [captureParam, setCaptureParam] = useQueryState('capture');
  const { data: admission } = useAdmission(admissionId);
  const { data: canReadChart } = useHasPermission('patient-chart:read');
  const chartQuery = usePatientChartQuery(admission.patient.id, { enabled: canReadChart });
  const allergensQuery = useAllergensQuery({ limit: 100 });
  const noteTypesQuery = useClinicalNoteTypesQuery({ limit: 100 });
  const [transferOpen, setTransferOpen] = useState(false);
  const [dischargeOpen, setDischargeOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [admissionReason, setAdmissionReason] = useState(admission.admissionReason ?? '');
  const [remarks, setRemarks] = useState(admission.remarks ?? '');
  const [expectedDischarge, setExpectedDischarge] = useState(
    admission.expectedDischargeDate ? toDateInputValue(admission.expectedDischargeDate) : ''
  );

  const updateMutation = useUpdateAdmission();

  const { data: canUpdate } = useHasPermission('admission:update');
  const { data: canDischarge } = useHasPermission('admission:discharge');
  const { data: canTransfer } = useHasPermission('admission:transfer');
  const { data: canCancel } = useHasPermission('admission:cancel');

  const status = admissionStatusPresentation(admission.status);
  const active = admission.status === 'ADMITTED';

  const allergenName = (id: number) =>
    allergensQuery.data?.data.find((allergen) => allergen.id === id)?.name ?? 'Allergen';
  const noteTypeName = (id: number) =>
    noteTypesQuery.data?.data.find((noteType) => noteType.id === id)?.name ?? 'Note';

  const admissionVitals = (chartQuery.data?.vitalSigns ?? []).filter(
    (vitalSign) => vitalSign.admissionId === admission.id
  );
  const admissionNotes = (chartQuery.data?.clinicalNotes ?? []).filter(
    (note) => note.admissionId === admission.id
  );

  const isDirty =
    admissionReason !== (admission.admissionReason ?? '') ||
    remarks !== (admission.remarks ?? '') ||
    expectedDischarge !==
      (admission.expectedDischargeDate ? toDateInputValue(admission.expectedDischargeDate) : '');

  async function handleSaveDetails() {
    try {
      await updateMutation.mutateAsync({
        id: admission.id,
        request: {
          admissionReason: admissionReason || undefined,
          remarks: remarks || undefined,
          expectedDischargeDate: expectedDischarge ? toDisplayDate(expectedDischarge) : undefined,
        },
      });
      toast.success('Admission updated.');
    } catch (error) {
      toast.error(getApiErrorMessage(error));
    }
  }

  return (
    <>
      <div className="space-y-4">
        {/* The same safety banner the Patient Chart shows — ward staff must see
            allergies without leaving the Admission. */}
        {canReadChart ? (
          <AllergyBanner allergies={chartQuery.data?.allergies ?? []} allergenName={allergenName} />
        ) : (
          // Without this, "no access" would look the same as "no allergies".
          <Alert>
            <CiCircleAlert className="size-4" />
            <AlertTitle>Patient Chart not shown</AlertTitle>
            <AlertDescription>
              You do not have permission to view the Patient Chart, so allergies, Vital Signs and
              Clinical Notes are not shown on this Admission.
            </AlertDescription>
          </Alert>
        )}

        <Card>
          <CardContent className="space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <h2 className="text-xl font-semibold">{admission.admissionNumber}</h2>
                  <Badge variant={status.variant}>{status.label}</Badge>
                </div>
                <p className="text-muted-foreground flex items-center gap-1 text-sm">
                  <PiBedLight className="size-4" />
                  {admission.ward.name} · {admission.bed.bedNumber} · {admission.admissionType.name}{' '}
                  · {admission.doctor.name}
                  {admission.visit ? ` · from ${admission.visit.visitNumber}` : ''}
                </p>
                <Link
                  href={`/patients/${admission.patient.id}`}
                  className="inline-flex items-center gap-1 text-sm font-medium hover:underline"
                >
                  <CiUser className="size-4" />
                  {admission.patient.firstName} {admission.patient.lastName} ·{' '}
                  {admission.patient.mrn}
                </Link>
              </div>

              <div className="flex flex-wrap gap-2">
                {active && canDischarge ? (
                  <Button type="button" onClick={() => setDischargeOpen(true)}>
                    <CiLogout className="size-4" />
                    Discharge
                  </Button>
                ) : null}
                {active && canTransfer ? (
                  <Button type="button" variant="outline" onClick={() => setTransferOpen(true)}>
                    <PiArrowsLeftRightLight className="size-4" />
                    Transfer Bed
                  </Button>
                ) : null}
                {active && canCancel ? (
                  <Button type="button" variant="outline" onClick={() => setCancelOpen(true)}>
                    <CiCircleRemove className="size-4" />
                    Cancel
                  </Button>
                ) : null}
                <Button asChild variant="outline">
                  <Link
                    href={`/billing?invoice=new&patientId=${admission.patient.id}&admissionId=${admission.id}`}
                  >
                    <CiReceipt className="size-4" />
                    Create Invoice
                  </Link>
                </Button>
              </div>
            </div>

            <AdmissionStatusTimeline admission={admission} />

            {admission.status === 'DISCHARGED' && admission.dischargeDisposition ? (
              <div className="space-y-1 text-sm">
                <p>
                  <span className="text-muted-foreground">Disposition:</span>{' '}
                  {dischargeDispositionLabel(admission.dischargeDisposition)}
                </p>
                {admission.dischargeSummary ? (
                  <p className="text-muted-foreground whitespace-pre-wrap">
                    {admission.dischargeSummary}
                  </p>
                ) : null}
              </div>
            ) : null}

            {admission.status === 'CANCELLED' && admission.cancellationReason ? (
              <p className="text-muted-foreground text-sm">
                Cancellation reason: {admission.cancellationReason}
              </p>
            ) : null}
          </CardContent>
        </Card>

        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Admission details</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <Field>
                <FieldLabel htmlFor="admission-reason">Admission reason</FieldLabel>
                <Textarea
                  id="admission-reason"
                  rows={2}
                  disabled={!active || !canUpdate}
                  value={admissionReason}
                  onChange={(event) => setAdmissionReason(event.target.value)}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="admission-remarks">Remarks</FieldLabel>
                <Textarea
                  id="admission-remarks"
                  rows={2}
                  disabled={!active || !canUpdate}
                  value={remarks}
                  onChange={(event) => setRemarks(event.target.value)}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="admission-edd">Expected discharge date</FieldLabel>
                <Input
                  id="admission-edd"
                  type="date"
                  disabled={!active || !canUpdate}
                  value={expectedDischarge}
                  onChange={(event) => setExpectedDischarge(event.target.value)}
                />
              </Field>
              {active && canUpdate ? (
                <div className="flex justify-end">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={!isDirty || updateMutation.isPending}
                    onClick={() => void handleSaveDetails()}
                  >
                    <CiFloppyDisk className="size-4" />
                    {updateMutation.isPending ? 'Saving…' : 'Save details'}
                  </Button>
                </div>
              ) : !active ? (
                <p className="text-muted-foreground text-sm">
                  This Admission is {status.label.toLowerCase()} and can no longer be edited.
                </p>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Bed history</CardTitle>
            </CardHeader>
            <CardContent>
              {admission.transfers.length === 0 ? (
                <EmptyState
                  size="sm"
                  tone="sky"
                  title="No transfers"
                  icon={PiArrowsLeftRightDuotone}
                  description={`The Patient has been in ${admission.bed.bedNumber} since admission.`}
                />
              ) : (
                <ul className="space-y-2 text-sm">
                  {admission.transfers.map((transfer) => (
                    <li key={transfer.id} className="rounded-md border p-2">
                      <p className="font-medium">
                        {transfer.fromBed.bedNumber} → {transfer.toBed.bedNumber}
                      </p>
                      <p className="text-muted-foreground text-xs">
                        {new Date(transfer.transferredAt).toLocaleString(undefined, { timeZone })}
                        {transfer.reason ? ` · ${transfer.reason}` : ''}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader className="flex-row items-center justify-between">
              <CardTitle className="text-base">Vitals this Admission</CardTitle>
              {active ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void setCaptureParam('vitals')}
                >
                  <CiWavePulse1 className="size-4" />
                  Record
                </Button>
              ) : null}
            </CardHeader>
            <CardContent>
              {!canReadChart ? (
                <ChartAccessNotice />
              ) : admissionVitals.length === 0 ? (
                <EmptyState
                  size="sm"
                  tone="blue"
                  title="No vitals recorded"
                  icon={PiHeartbeatDuotone}
                  description="Nothing has been recorded during this Admission."
                />
              ) : (
                <ul className="space-y-2 text-sm">
                  {admissionVitals.map((vitalSign) => (
                    <li key={vitalSign.id} className="rounded-md border p-2">
                      <p className="text-muted-foreground text-xs">
                        {new Date(vitalSign.recordedAt).toLocaleString(undefined, { timeZone })}
                      </p>
                      <p>
                        {[
                          vitalSign.systolic && vitalSign.diastolic
                            ? `BP ${vitalSign.systolic}/${vitalSign.diastolic}`
                            : null,
                          vitalSign.pulseBpm ? `Pulse ${vitalSign.pulseBpm}` : null,
                          vitalSign.temperatureC ? `Temp ${vitalSign.temperatureC}°C` : null,
                          vitalSign.spo2 ? `SpO₂ ${vitalSign.spo2}%` : null,
                          vitalSign.bmi ? `BMI ${vitalSign.bmi}` : null,
                        ]
                          .filter(Boolean)
                          .join(' · ') || 'Recorded'}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row items-center justify-between">
              <CardTitle className="text-base">Notes this Admission</CardTitle>
              {active ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void setCaptureParam('note')}
                >
                  <CiMemoPad className="size-4" />
                  Add note
                </Button>
              ) : null}
            </CardHeader>
            <CardContent>
              {!canReadChart ? (
                <ChartAccessNotice />
              ) : admissionNotes.length === 0 ? (
                <EmptyState
                  size="sm"
                  tone="blue"
                  title="No notes yet"
                  icon={PiNotePencilDuotone}
                  description="Nothing has been authored during this Admission."
                />
              ) : (
                <ul className="space-y-2 text-sm">
                  {admissionNotes.map((note) => (
                    <li key={note.id} className="rounded-md border p-2">
                      <div className="flex items-center justify-between">
                        <p className="font-medium">{noteTypeName(note.noteTypeId)}</p>
                        <Badge variant={note.status === 'signed' ? 'outline' : 'secondary'}>
                          {note.status === 'signed' ? 'Signed' : 'Draft'}
                        </Badge>
                      </div>
                      {note.subjective ? (
                        <RichTextContent
                          value={note.subjective}
                          className="text-muted-foreground line-clamp-2"
                        />
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      <RecordVitalsSheet
        open={captureParam === 'vitals'}
        patientId={admission.patient.id}
        admissionId={admission.id}
        onClose={() => void setCaptureParam(null)}
      />

      <AddNoteSheet
        open={captureParam === 'note'}
        patientId={admission.patient.id}
        admissionId={admission.id}
        onClose={() => void setCaptureParam(null)}
      />

      <TransferBedDialog
        admission={transferOpen && canTransfer ? admission : null}
        onClose={() => setTransferOpen(false)}
      />

      <DischargeDialog
        admission={dischargeOpen && canDischarge ? admission : null}
        onClose={() => setDischargeOpen(false)}
      />

      <CancelAdmissionDialog
        admission={cancelOpen && canCancel ? admission : null}
        onClose={() => setCancelOpen(false)}
      />
    </>
  );
}

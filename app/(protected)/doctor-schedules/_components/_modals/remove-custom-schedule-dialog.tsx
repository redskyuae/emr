'use client';

import { PiTrashLight } from 'react-icons/pi';
import { toast } from 'sonner';

import type { DoctorCustomSchedule } from '@/app/api/lib/modules/doctor-custom-schedule/schemas/doctor-custom-schedule-schema';
import { getApiErrorMessage } from '@/app/queries/api-error';
import { useDeleteDoctorCustomSchedule } from '@/app/queries/doctor-schedules/useDeleteDoctorCustomSchedule';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';

import { formatPeriod } from '../../_utils/roster-view';

type RemoveCustomScheduleDialogProps = {
  today: string;
  customSchedule: DoctorCustomSchedule | null;
  onClose: () => void;
  getDoctorName: (doctorId: number) => string;
};

export function RemoveCustomScheduleDialog({
  today,
  onClose,
  getDoctorName,
  customSchedule,
}: RemoveCustomScheduleDialogProps) {
  const removeMutation = useDeleteDoctorCustomSchedule();

  async function remove(id: number) {
    try {
      await removeMutation.mutateAsync(id);
      toast.success('Custom Schedule removed. The Regular Schedule applies again.');
      onClose();
    } catch (error) {
      toast.error(getApiErrorMessage(error));
    }
  }

  return (
    <AlertDialog
      open={customSchedule !== null}
      onOpenChange={(next) => (!next ? onClose() : undefined)}
    >
      <AlertDialogContent className="shadow-fluent-64">
        {customSchedule ? (
          <>
            <AlertDialogHeader>
              <AlertDialogMedia className="text-destructive">
                <PiTrashLight />
              </AlertDialogMedia>
              <AlertDialogTitle>Remove this Custom Schedule?</AlertDialogTitle>
              <AlertDialogDescription>
                {getDoctorName(customSchedule.doctorId)},{' '}
                {formatPeriod(
                  customSchedule.fromDate < today ? today : customSchedule.fromDate,
                  customSchedule.toDate
                )}{' '}
                goes back to the Regular Schedule.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={removeMutation.isPending}>Keep it</AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                disabled={removeMutation.isPending}
                onClick={(event) => {
                  event.preventDefault();
                  void remove(customSchedule.id);
                }}
              >
                {removeMutation.isPending ? 'Removing...' : 'Remove'}
              </AlertDialogAction>
            </AlertDialogFooter>
          </>
        ) : null}
      </AlertDialogContent>
    </AlertDialog>
  );
}

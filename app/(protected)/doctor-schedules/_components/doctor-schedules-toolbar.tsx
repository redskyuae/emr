import { CiGrid41, CiRead, CiViewList } from 'react-icons/ci';
import { PiPlusLight, PiRepeatLight } from 'react-icons/pi';

import type { Doctor } from '@/app/api/lib/modules/doctor/schemas/doctor-schema';
import { Button } from '@/components/ui/button';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { TabsList, TabsTrigger } from '@/components/ui/tabs';

type DoctorSchedulesToolbarProps = {
  doctors: Doctor[];
  showFilter: boolean;
  canPreview: boolean;
  doctorId: number | null;
  onDoctorChange: (doctorId: number | null) => void;
  /** Absent when the user may not change that kind of schedule. */
  onOpenCustom?: () => void;
  onOpenRegular?: () => void;
};

export function DoctorSchedulesToolbar({
  doctors,
  doctorId,
  canPreview,
  showFilter,
  onOpenCustom,
  onOpenRegular,
  onDoctorChange,
}: DoctorSchedulesToolbarProps) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <TabsList className="w-full sm:w-fit">
        <TabsTrigger value="roster" className="px-3 sm:px-4">
          <CiGrid41 aria-hidden="true" />
          Roster
        </TabsTrigger>
        <TabsTrigger value="month" className="px-3 sm:px-4">
          <CiViewList aria-hidden="true" />
          Month list
        </TabsTrigger>
        {canPreview ? (
          <TabsTrigger value="preview" className="px-3 sm:px-4">
            <CiRead aria-hidden="true" />
            Booking preview
          </TabsTrigger>
        ) : null}
      </TabsList>
      {showFilter ? (
        <NativeSelect
          aria-label="Filter by Doctor"
          className="w-full sm:w-52"
          value={doctorId === null ? '' : String(doctorId)}
          onChange={(event) =>
            onDoctorChange(event.target.value ? Number(event.target.value) : null)
          }
        >
          <NativeSelectOption value="">All Doctors</NativeSelectOption>
          {doctors.map((doctor) => (
            <NativeSelectOption key={doctor.id} value={String(doctor.id)}>
              {doctor.name}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      ) : null}
      {onOpenRegular || onOpenCustom ? (
        <div className="flex w-full gap-2 sm:ml-auto sm:w-auto [&>*]:max-sm:flex-1 [&>*]:max-sm:px-2">
          {onOpenRegular ? (
            <Button variant="outline" size="lg" onClick={onOpenRegular}>
              <PiRepeatLight />
              Regular Schedule
            </Button>
          ) : null}
          {onOpenCustom ? (
            <Button size="lg" onClick={onOpenCustom}>
              <PiPlusLight />
              Custom Schedule
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

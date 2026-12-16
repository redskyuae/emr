'use client';

import { PiCaretLeftLight, PiCaretRightLight, PiDownloadSimpleLight } from 'react-icons/pi';

import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { shiftDisplayDate, toDateInputValue, toDisplayDate } from '../_utils/appointment-date';

const ALL_FILTER = 'all';
const PRESSED_CLASS = 'border-primary/40 bg-accent text-primary';

export function TherapistDayToolbar({
  date,
  todayDate,
  tomorrowDate,
  onDateChange,
  therapistId,
  therapists,
  onTherapistChange,
  onDownload,
  disabled,
}: {
  /** The day on show, `DD-MM-YYYY`. */
  date: string;
  todayDate: string;
  tomorrowDate: string;
  onDateChange: (date: string) => void;
  therapistId: string | null;
  therapists: Array<{ id: number; name: string }>;
  onTherapistChange: (value: string | null) => void;
  /** Opens the download; absent, and so hidden, without `appointment:export`. */
  onDownload?: () => void;
  disabled: boolean;
}) {
  return (
    <Card>
      <CardContent className="flex flex-col gap-3 lg:flex-row lg:flex-wrap lg:items-center">
        <div className="flex items-center gap-2">
          <Button
            type="button"
            size="icon-lg"
            variant="outline"
            className="shrink-0"
            aria-label="Previous day"
            onClick={() => onDateChange(shiftDisplayDate(date, -1))}
          >
            <PiCaretLeftLight className="size-4" />
          </Button>
          <Input
            type="date"
            value={toDateInputValue(date)}
            aria-label="Day to show"
            className="h-10 lg:w-44"
            onChange={(event) => {
              if (event.target.value) onDateChange(toDisplayDate(event.target.value));
            }}
          />
          <Button
            type="button"
            size="icon-lg"
            variant="outline"
            className="shrink-0"
            aria-label="Next day"
            onClick={() => onDateChange(shiftDisplayDate(date, 1))}
          >
            <PiCaretRightLight className="size-4" />
          </Button>
        </div>

        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            className={cn('h-10 flex-1 lg:flex-none', date === todayDate && PRESSED_CLASS)}
            aria-pressed={date === todayDate}
            onClick={() => onDateChange(todayDate)}
          >
            Today
          </Button>
          <Button
            type="button"
            variant="outline"
            className={cn('h-10 flex-1 lg:flex-none', date === tomorrowDate && PRESSED_CLASS)}
            aria-pressed={date === tomorrowDate}
            onClick={() => onDateChange(tomorrowDate)}
          >
            Tomorrow
          </Button>
        </div>

        <Select
          value={therapistId ?? ALL_FILTER}
          disabled={disabled}
          onValueChange={(value) => onTherapistChange(value === ALL_FILTER ? null : value)}
        >
          <SelectTrigger className="w-full lg:ml-auto lg:w-56" aria-label="Filter by Therapist">
            <SelectValue placeholder="All Therapists" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_FILTER}>All Therapists</SelectItem>
            {therapists.map((therapist) => (
              <SelectItem key={therapist.id} value={String(therapist.id)}>
                {therapist.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {onDownload ? (
          <Button
            type="button"
            variant="outline"
            className="h-10"
            disabled={disabled}
            onClick={onDownload}
          >
            <PiDownloadSimpleLight className="size-4" aria-hidden="true" />
            Download
          </Button>
        ) : null}
      </CardContent>
    </Card>
  );
}

export type AppointmentSlotContext = {
  toTime: string;
  fromTime: string;
  durationMinutes: number;
};

function minutesFromTime(value: string) {
  const [hours, minutes] = value.split(':').map(Number);
  return hours * 60 + minutes;
}

function timeFromMinutes(value: number) {
  const hours = Math.floor(value / 60);
  const minutes = value % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

export function generatedSlotTimes(context: AppointmentSlotContext) {
  const start = minutesFromTime(context.fromTime);
  const end = minutesFromTime(context.toTime);
  const slots: string[] = [];

  for (
    let current = start;
    current + context.durationMinutes <= end;
    current += context.durationMinutes
  ) {
    slots.push(timeFromMinutes(current));
  }

  return slots;
}

export function isValidSlotSelection(context: AppointmentSlotContext, selectedSlotTimes: string[]) {
  const available = new Set(generatedSlotTimes(context));

  return selectedSlotTimes.every((slotTime, index) => {
    if (!available.has(slotTime)) {
      return false;
    }

    if (index === 0) {
      return true;
    }

    return (
      minutesFromTime(slotTime) - minutesFromTime(selectedSlotTimes[index - 1]) ===
      context.durationMinutes
    );
  });
}

export function tenantLocalDateTime(now: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
    minute: '2-digit',
    month: '2-digit',
    timeZone,
    year: 'numeric',
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));

  return {
    date: `${values.year}-${values.month}-${values.day}`,
    time: `${values.hour}:${values.minute}`,
  };
}

// Procedure start times are offered in steps of this many minutes (see `getProcedureStartTimes`),
// so the step holding the current time is the Procedure's current time slot.
const PROCEDURE_START_TIME_STEP_MINUTES = 15;

// A slot is in the past only once it has ended: the slot in progress is the current time slot
// and stays bookable, so staff can book an Appointment for the current time.
function isCurrentOrFutureSlot(
  slotDate: string,
  startTime: string,
  durationMinutes: number,
  timeZone: string,
  now: Date
) {
  const local = tenantLocalDateTime(now, timeZone);

  if (slotDate !== local.date) {
    return slotDate > local.date;
  }

  return minutesFromTime(startTime) + durationMinutes > minutesFromTime(local.time);
}

export function isCurrentOrFutureSlotSelection(
  slotDate: string,
  firstSlotTime: string,
  durationMinutes: number,
  timeZone: string,
  now = new Date()
) {
  return isCurrentOrFutureSlot(slotDate, firstSlotTime, durationMinutes, timeZone, now);
}

export function isCurrentOrFutureProcedureTime(
  slotDate: string,
  startTime: string,
  timeZone: string,
  now = new Date()
) {
  return isCurrentOrFutureSlot(
    slotDate,
    startTime,
    PROCEDURE_START_TIME_STEP_MINUTES,
    timeZone,
    now
  );
}

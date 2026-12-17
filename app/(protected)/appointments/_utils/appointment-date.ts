function calendarDateParts(date: Date, timeZone?: string) {
  if (!timeZone) {
    return {
      year: date.getFullYear(),
      month: date.getMonth() + 1,
      day: date.getDate(),
    };
  }

  const parts = new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: '2-digit',
    timeZone,
    year: 'numeric',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));

  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
  };
}

function displayDate({ year, month, day }: ReturnType<typeof calendarDateParts>) {
  const paddedMonth = String(month).padStart(2, '0');
  const paddedDay = String(day).padStart(2, '0');

  return `${paddedDay}-${paddedMonth}-${year}`;
}

/** Minutes since midnight at `now`, in `timeZone` when given (the Tenant's clock). */
export function minutesOfDay(now: Date, timeZone?: string) {
  if (!timeZone) return now.getHours() * 60 + now.getMinutes();

  const parts = new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone,
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));

  return Number(values.hour) * 60 + Number(values.minute);
}

export function todayDisplayDate(now = new Date(), timeZone?: string) {
  return displayDate(calendarDateParts(now, timeZone));
}

/** Midnight (browser-local) of the Tenant's today, for date pickers that refuse earlier days. */
export function tenantTodayStart(timeZone: string, now = new Date()) {
  const { year, month, day } = calendarDateParts(now, timeZone);

  return new Date(year, month - 1, day);
}

export function tomorrowDisplayDate(now = new Date(), timeZone?: string) {
  const { year, month, day } = calendarDateParts(now, timeZone);
  const tomorrow = new Date(Date.UTC(year, month - 1, day + 1));

  return displayDate({
    year: tomorrow.getUTCFullYear(),
    month: tomorrow.getUTCMonth() + 1,
    day: tomorrow.getUTCDate(),
  });
}

export function fromDateParamToDisplayDate(param: string | null) {
  const match = param ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(param) : null;

  if (!match) {
    return undefined;
  }

  const [, year, month, day] = match.map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));

  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return undefined;
  }

  return displayDate({ year, month, day });
}

export function toDateInputValue(displayDate: string) {
  const [day, month, year] = displayDate.split('-');

  if (!day || !month || !year) {
    return '';
  }

  return `${year}-${month}-${day}`;
}

export function toDisplayDate(inputDate: string) {
  const [year, month, day] = inputDate.split('-');

  if (!day || !month || !year) {
    return '';
  }

  return `${day}-${month}-${year}`;
}

function parseDisplayDate(value: string) {
  const match = /^(\d{2})-(\d{2})-(\d{4})$/.exec(value);

  if (!match) {
    return null;
  }

  const [, day, month, year] = match.map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));

  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }

  return date;
}

/** A real calendar date written `DD-MM-YYYY`, the format the Appointment API takes. */
export function isDisplayDate(value: string | null | undefined): value is string {
  return Boolean(value && parseDisplayDate(value));
}

export function shiftDisplayDate(value: string, days: number) {
  const date = parseDisplayDate(value);

  if (!date) {
    return value;
  }

  date.setUTCDate(date.getUTCDate() + days);

  return displayDate({
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
  });
}

/** `Sunday, 13 December 2026`. */
export function formatLongDisplayDate(value: string) {
  const date = parseDisplayDate(value);

  if (!date) {
    return value;
  }

  return new Intl.DateTimeFormat('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

// Dates are plain YYYY-MM-DD strings in Asia/Kolkata. No time zone drift.

export function todayIST(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
}

export function nowTimeIST(): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());
}

export function parse(d: string): Date {
  const [y, m, day] = d.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, day));
}

export function iso(dt: Date): string {
  return dt.toISOString().slice(0, 10);
}

export function addDays(d: string, n: number): string {
  const dt = parse(d);
  dt.setUTCDate(dt.getUTCDate() + n);
  return iso(dt);
}

export function addMonths(d: string, n: number): string {
  const dt = parse(d);
  const day = dt.getUTCDate();
  dt.setUTCDate(1);
  dt.setUTCMonth(dt.getUTCMonth() + n);
  dt.setUTCDate(Math.min(day, daysInMonth(dt.getUTCFullYear(), dt.getUTCMonth())));
  return iso(dt);
}

export function daysInMonth(y: number, m0: number): number {
  return new Date(Date.UTC(y, m0 + 1, 0)).getUTCDate();
}

export function diffDays(a: string, b: string): number {
  return Math.round((parse(b).getTime() - parse(a).getTime()) / 86400000);
}

export const ym = (d: string) => d.slice(0, 7);
export const weekday = (d: string) => parse(d).getUTCDay();

/** Fixed-date public holidays only. Movable feasts are left to the one-month override. */
const HOLIDAYS: Record<string, string[]> = {
  weekends: [],
  india: ['01-26', '08-15', '10-02', '12-25'],
  switzerland: ['01-01', '08-01', '12-25', '12-26'],
};

export function isWorkingDay(d: string, cal: string): boolean {
  const w = weekday(d);
  if (w === 0 || w === 6) return false;
  return !(HOLIDAYS[cal] ?? []).includes(d.slice(5));
}

/** Last working day of the month containing `d`. */
export function lastWorkingDay(d: string, cal: string): string {
  const dt = parse(d);
  let cur = iso(new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 0)));
  while (!isWorkingDay(cur, cal)) cur = addDays(cur, -1);
  return cur;
}

export function monthDay(d: string, day: number): string {
  const dt = parse(d);
  const y = dt.getUTCFullYear();
  const m = dt.getUTCMonth();
  return iso(new Date(Date.UTC(y, m, Math.min(day, daysInMonth(y, m)))));
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const monthName = (m0: number, long = false) => (long ? MONTHS_LONG : MONTHS)[m0];
export const dayName = (d: string, long = false) => (long ? DAYS_LONG : DAYS)[weekday(d)];

export function nice(d: string, today = todayIST()): string {
  const diff = diffDays(today, d);
  if (diff === 0) return 'Today';
  if (diff === -1) return 'Yesterday';
  if (diff === 1) return 'Tomorrow';
  const dt = parse(d);
  const s = `${dt.getUTCDate()} ${MONTHS[dt.getUTCMonth()]}`;
  return dt.getUTCFullYear() === parse(today).getUTCFullYear() ? s : `${s} ${dt.getUTCFullYear()}`;
}

export function longDate(d: string): string {
  const dt = parse(d);
  return `${DAYS_LONG[dt.getUTCDay()]}, ${dt.getUTCDate()} ${MONTHS_LONG[dt.getUTCMonth()]}`;
}

export function monthLabel(ymStr: string, long = true): string {
  const [y, m] = ymStr.split('-').map(Number);
  return `${(long ? MONTHS_LONG : MONTHS)[m - 1]} ${y}`;
}

export const MONTH_LOOKUP: Record<string, number> = Object.fromEntries(
  MONTHS_LONG.flatMap((n, i) => [[n.toLowerCase(), i], [n.slice(0, 3).toLowerCase(), i]]),
);

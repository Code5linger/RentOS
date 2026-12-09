// Dates and periods. Dates are "YYYY-MM-DD" strings in Asia/Dhaka; periods are "YYYY-MM".
import { D, Decimal, roundCharge, type MoneyInput, type Rounding } from "./money";

export type ISODate = string;
export type Period = string;

export const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
] as const;
export const MONTHS_SHORT = MONTHS.map((m) => m.slice(0, 3));

const pad = (n: number) => String(n).padStart(2, "0");

export function isISODate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split("-").map(Number) as [number, number, number];
  return m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(`${y}-${pad(m)}`);
}
export const isPeriod = (s: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(s);

/** Today's date in Asia/Dhaka. RENTOS_TODAY pins it for demos and tests. */
export function todayDhaka(now: Date = new Date()): ISODate {
  const pinned = typeof process !== "undefined" ? process.env.RENTOS_TODAY : undefined;
  if (pinned && isISODate(pinned)) return pinned;
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dhaka",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export const periodOf = (d: ISODate): Period => d.slice(0, 7);
export const firstDay = (p: Period): ISODate => p + "-01";
export const lastDay = (p: Period): ISODate => `${p}-${pad(daysInMonth(p))}`;

export function daysInMonth(p: Period): number {
  const [y, m] = p.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function addMonths(p: Period, n: number): Period {
  const [y, m] = p.split("-").map(Number) as [number, number];
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${pad((t % 12) + 1)}`;
}

const toUTC = (d: ISODate) => {
  const [y, m, dd] = d.split("-").map(Number) as [number, number, number];
  return Date.UTC(y, m - 1, dd);
};
const fromUTC = (ms: number): ISODate => {
  const x = new Date(ms);
  return `${x.getUTCFullYear()}-${pad(x.getUTCMonth() + 1)}-${pad(x.getUTCDate())}`;
};
export const addDays = (d: ISODate, n: number): ISODate => fromUTC(toUTC(d) + n * 86_400_000);
/** Whole days from a to b (b − a). */
export const daysBetween = (a: ISODate, b: ISODate) => Math.round((toUTC(b) - toUTC(a)) / 86_400_000);

/** Periods from a to b inclusive. */
export function periodsBetween(a: Period, b: Period): Period[] {
  const out: Period[] = [];
  for (let p = a; p <= b; p = addMonths(p, 1)) out.push(p);
  return out;
}

/** A due date inside a period; day is clamped to the month's length. */
export const dueDateIn = (p: Period, day: number): ISODate => `${p}-${pad(Math.min(day, daysInMonth(p)))}`;

/** 09 Dec 2026 */
export function formatDate(d: ISODate | null | undefined): string {
  if (!d) return "";
  return `${d.slice(8, 10)} ${MONTHS_SHORT[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;
}
/** 9 Dec */
export const formatDayMonth = (d: ISODate) => `${Number(d.slice(8, 10))} ${MONTHS_SHORT[Number(d.slice(5, 7)) - 1]}`;
/** December 2026 */
export const monthLabel = (p: Period) => `${MONTHS[Number(p.slice(5, 7)) - 1]} ${p.slice(0, 4)}`;
/** Dec */
export const monthShort = (p: Period) => MONTHS_SHORT[Number(p.slice(5, 7)) - 1] ?? "";
/** December */
export const monthName = (p: Period) => MONTHS[Number(p.slice(5, 7)) - 1] ?? "";

export function ordinal(n: number): string {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  const s = teen ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th";
  return n + s;
}

export interface Proration {
  days: number;
  daysInMonth: number;
  full: boolean;
  amount: Decimal;
}

/**
 * Rent for the part of period p that falls between start and end (inclusive), prorated by
 * calendar days and rounded once. A mid-December move-in on the 9th at ৳22,000 gives ৳16,323.
 */
export function prorateRent(
  rent: MoneyInput,
  p: Period,
  start: ISODate,
  end: ISODate | null,
  rounding: Rounding = "NEAREST_1",
): Proration {
  const dim = daysInMonth(p);
  const from = start > firstDay(p) ? start : firstDay(p);
  const to = end && end < lastDay(p) ? end : lastDay(p);
  const days = Math.max(0, daysBetween(from, to) + 1);
  const full = days === dim;
  const amount = full ? D(rent) : roundCharge(D(rent).times(days).div(dim), rounding);
  return { days, daysInMonth: dim, full, amount };
}

/** Does a stay [start, end] overlap period p? */
export const overlapsPeriod = (p: Period, start: ISODate, end: ISODate | null) =>
  start <= lastDay(p) && (!end || end >= firstDay(p));

/** "3 years, 2 months" */
export function durationSince(from: ISODate, to: ISODate): string {
  const days = daysBetween(from, to);
  const y = Math.floor(days / 365.25);
  const m = Math.floor((days % 365.25) / 30.44);
  const pl = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
  return y ? `${pl(y, "year")}, ${pl(m, "month")}` : pl(m, "month");
}

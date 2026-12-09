// Tenancies, rent terms and the idempotent monthly rent run ("ensure month").
import type { Book, ChargeT, TenancyT, TenantT, UnitT } from "./book";
import { D, Decimal, ZERO, sum } from "./money";
import {
  addDays,
  dueDateIn,
  firstDay,
  monthLabel,
  overlapsPeriod,
  periodOf,
  periodsBetween,
  prorateRent,
  type ISODate,
  type Period,
} from "./dates";

/** Rent that applies to a period: the latest term effective on or before it. */
export function rentFor(t: TenancyT, p: Period): Decimal | null {
  const terms = t.rentTerms.filter((r) => r.effectiveFrom <= p).sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
  return terms.length ? terms[terms.length - 1]!.amount : null;
}

/** The rent in force today and any scheduled change after the current period. */
export function rentNow(t: TenancyT, p: Period): { current: Decimal; next: { amount: Decimal; from: Period } | null } {
  const current = rentFor(t, p) ?? ZERO;
  const later = t.rentTerms.filter((r) => r.effectiveFrom > p).sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom))[0];
  return { current, next: later ? { amount: later.amount, from: later.effectiveFrom } : null };
}

export const tenancyActiveOn = (t: TenancyT, d: ISODate) => t.startDate <= d && (!t.endDate || t.endDate >= d);

/** The tenant's most recent tenancy. */
export function latestTenancy(book: Book, tenantId: string): TenancyT | undefined {
  return book.tenancies
    .filter((t) => t.tenantId === tenantId)
    .sort((a, b) => a.startDate.localeCompare(b.startDate))
    .at(-1);
}

/** Active = has a tenancy that hasn't ended before today (includes a scheduled move-out). */
export function isActiveTenant(book: Book, tenantId: string): boolean {
  const t = latestTenancy(book, tenantId);
  return !!t && (!t.endDate || t.endDate >= book.today);
}

export interface TenantView {
  tenant: TenantT;
  tenancy: TenancyT;
  unit: UnitT;
  active: boolean;
}

export function tenantView(book: Book, tenantId: string): TenantView | undefined {
  const tenant = book.tenants.find((x) => x.id === tenantId);
  const tenancy = latestTenancy(book, tenantId);
  const unit = tenancy && book.units.find((u) => u.id === tenancy.unitId);
  if (!tenant || !tenancy || !unit) return undefined;
  return { tenant, tenancy, unit, active: !tenancy.endDate || tenancy.endDate >= book.today };
}

/** Active tenants ordered by flat. */
export function activeTenants(book: Book): TenantView[] {
  return book.tenants
    .map((t) => tenantView(book, t.id))
    .filter((v): v is TenantView => !!v && v.active)
    .sort((a, b) => a.unit.sortOrder - b.unit.sortOrder || a.unit.label.localeCompare(b.unit.label));
}

export function formerTenants(book: Book): TenantView[] {
  return book.tenants
    .map((t) => tenantView(book, t.id))
    .filter((v): v is TenantView => !!v && !v.active)
    .sort((a, b) => a.unit.sortOrder - b.unit.sortOrder || a.unit.label.localeCompare(b.unit.label));
}

/** Tenancies in a flat that overlap a period, earliest first. */
export function occupantsOf(book: Book, unitId: string, p: Period): TenancyT[] {
  return book.tenancies
    .filter((t) => t.unitId === unitId && overlapsPeriod(p, t.startDate, t.endDate))
    .sort((a, b) => a.startDate.localeCompare(b.startDate));
}

/** The tenancy occupying a flat on a date, if any. */
export const occupantOn = (book: Book, unitId: string, d: ISODate) =>
  book.tenancies.find((t) => t.unitId === unitId && tenancyActiveOn(t, d));

/** Flats with nobody living there today (a scheduled future move-out still counts as occupied). */
export function vacantUnits(book: Book): UnitT[] {
  return book.units.filter(
    (u) => !book.tenancies.some((t) => t.unitId === u.id && (!t.endDate || t.endDate >= book.today)),
  );
}

export function depositHeld(t: TenancyT): Decimal {
  return sum(t.deposits, (d) => (d.kind === "HELD" ? d.amount : D(d.amount).neg()));
}

export interface ChargeSpec {
  tenancyId: string;
  kind: ChargeT["kind"];
  period: Period;
  billPeriod: Period;
  amount: Decimal;
  dueOn: ISODate;
  issuedOn: ISODate;
  label: string;
}

/** The rent charge a tenancy should have for a period, or null when none is due. */
export function rentChargeFor(t: TenancyT, p: Period, rentDueDay: number): ChargeSpec | null {
  if (p < t.billingFrom || !overlapsPeriod(p, t.startDate, t.endDate)) return null;
  const rent = rentFor(t, p);
  if (!rent || rent.lte(0)) return null;
  const pr = prorateRent(rent, p, t.startDate, t.endDate);
  if (pr.days <= 0) return null;
  let due = dueDateIn(p, rentDueDay);
  const startsHere = periodOf(t.startDate) === p && t.startDate > firstDay(p);
  if (startsHere && addDays(t.startDate, 7) > due) due = addDays(t.startDate, 7);
  return {
    tenancyId: t.id,
    kind: "RENT",
    period: p,
    billPeriod: p,
    amount: pr.amount,
    dueOn: due,
    issuedOn: startsHere ? t.startDate : firstDay(p),
    label: `Rent · ${monthLabel(p)}${pr.full ? "" : ` (${pr.days} days)`}`,
  };
}

/**
 * Rent charges missing up to and including `upto`. Running it twice yields nothing the second
 * time: the database also enforces unique (tenancy, kind, period).
 */
export function missingRentCharges(book: Book, upto: Period): ChargeSpec[] {
  const have = new Set(book.charges.filter((c) => c.kind === "RENT").map((c) => `${c.tenancyId}|${c.period}`));
  const out: ChargeSpec[] = [];
  for (const t of book.tenancies) {
    const from = t.billingFrom > periodOf(t.startDate) ? t.billingFrom : periodOf(t.startDate);
    const to = t.endDate && periodOf(t.endDate) < upto ? periodOf(t.endDate) : upto;
    if (from > to) continue;
    for (const p of periodsBetween(from, to)) {
      if (have.has(`${t.id}|${p}`)) continue;
      const spec = rentChargeFor(t, p, book.settings.rentDueDay);
      if (spec) out.push(spec);
    }
  }
  return out;
}

/**
 * Ending a tenancy mid-month: the month's rent was charged in full on the 1st and charges are
 * immutable, so the unused days come back as a credit adjustment. Rent charged for later months
 * is credited in full.
 */
export function endOfTenancyCredits(book: Book, t: TenancyT, end: ISODate): ChargeSpec[] {
  const out: ChargeSpec[] = [];
  const now = periodOf(book.today);
  const credited = (p: Period) =>
    sum(
      book.charges.filter((c) => c.tenancyId === t.id && c.kind === "ADJUSTMENT" && c.period === p && c.sourceId === "rent-end"),
      (c) => c.amount,
    );
  for (const c of book.charges.filter((c) => c.tenancyId === t.id && c.kind === "RENT" && c.period >= periodOf(end))) {
    const should = rentChargeFor({ ...t, endDate: end }, c.period, book.settings.rentDueDay)?.amount ?? ZERO;
    const diff = c.amount.minus(should).plus(credited(c.period));
    if (!diff.gt(0)) continue;
    const pr = prorateRent(c.amount, c.period, t.startDate, end);
    out.push({
      tenancyId: t.id,
      kind: "ADJUSTMENT",
      period: c.period,
      billPeriod: c.period > now ? c.period : now,
      amount: diff.neg(),
      dueOn: book.today,
      issuedOn: book.today,
      label: pr.days > 0 ? `Rent credit · ${pr.daysInMonth - pr.days} unused days of ${monthLabel(c.period)}` : `Rent credit · ${monthLabel(c.period)} not lived in`,
    });
  }
  return out;
}

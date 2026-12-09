// Electricity: units per flat, flags, estimates, billing policy and the monthly bill run.
import type { Book, ChargeT, MeterT, PolicyKind, PolicyT, ReadingT, RunT, TenancyT, UnitT, UtilityBillT } from "./book";
import type { Ledger } from "./ledger";
import { Decimal, ZERO, formatRate, formatTaka, isPos, roundCharge, sum, type Rounding } from "./money";
import { addDays, addMonths, firstDay, lastDay, monthLabel, periodOf, type ISODate, type Period } from "./dates";
import { occupantsOf } from "./tenancy";
import { reconcile, type Reconciliation } from "./reconcile";

/** Electricity bills and the corrections made to them (adjustments carry the run id as source). */
export const isElectricityCharge = (book: Book, c: ChargeT) =>
  c.kind === "ELECTRICITY" || (c.kind === "ADJUSTMENT" && !!c.sourceId && book.runs.some((r) => r.id === c.sourceId));

export type Flag = "missing" | "lower" | "high" | "low" | "";

/** Usage under this many kWh is ignored when averaging (meter idle, flat empty). */
const MIN_USAGE_FOR_AVERAGE = 40;

// ---------------------------------------------------------------------------
// Meters and readings
// ---------------------------------------------------------------------------

/** Meters that measured a flat (or the main supply when unitId is null) during a period. */
export function metersFor(book: Book, unitId: string | null, k: Period): MeterT[] {
  return book.meters
    .filter(
      (m) =>
        m.unitId === unitId &&
        (unitId !== null || m.kind === "MAIN") &&
        m.firstPeriod <= k &&
        (!m.retiredOn || periodOf(m.retiredOn) >= k),
    )
    .sort((a, b) => a.firstPeriod.localeCompare(b.firstPeriod) || a.installedOn.localeCompare(b.installedOn));
}

export const readingOf = (book: Book, meterId: string, k: Period): ReadingT | undefined =>
  book.readings.find((r) => r.meterId === meterId && r.period === k);

/** The reading a period starts from: the latest earlier reading, or the meter's opening reading. */
export function previousValue(book: Book, m: MeterT, k: Period): Decimal | null {
  const before = book.readings
    .filter((r) => r.meterId === m.id && r.period < k)
    .sort((a, b) => a.period.localeCompare(b.period))
    .at(-1);
  if (before && before.period >= m.firstPeriod) return before.value;
  return k >= m.firstPeriod ? m.openingReading : null;
}

export interface MeterUsage {
  meter: MeterT;
  prev: Decimal | null;
  cur: Decimal | null;
  reading?: ReadingT;
}

/** Units used by a flat in a period, across a meter replacement if there was one. */
export function usageOf(book: Book, unitId: string | null, k: Period): { parts: MeterUsage[]; units: Decimal | null } {
  const parts = metersFor(book, unitId, k).map((m) => {
    const reading = readingOf(book, m.id, k);
    return { meter: m, prev: previousValue(book, m, k), cur: reading ? reading.value : null, reading };
  });
  if (!parts.length || parts.some((p) => p.cur === null || p.prev === null)) return { parts, units: null };
  return { parts, units: sum(parts, (p) => p.cur!.minus(p.prev!)) };
}

/** Readings are taken on the 1st of the month after the usage month. */
export const readingDateFor = (k: Period): ISODate => firstDay(addMonths(k, 1));

export function averageUsage(book: Book, unitId: string, k: Period): Decimal | null {
  const hist = [3, 2, 1].map((n) => usageOf(book, unitId, addMonths(k, -n)).units);
  if (hist.some((u) => u === null || u.lt(MIN_USAGE_FOR_AVERAGE))) return null;
  return sum(hist, (u) => u!).div(3);
}

export function flagFor(units: Decimal | null, avg: Decimal | null, occupied: boolean): Flag {
  if (units === null) return "missing";
  if (units.isNeg()) return "lower";
  if (occupied && avg && units.gt(avg.times("1.25"))) return "high";
  if (occupied && avg && units.lt(avg.times("0.5"))) return "low";
  return "";
}

/** An estimate from the 3-month average, rounded to a whole unit. */
export const estimateReading = (prev: Decimal, avg: Decimal) => prev.plus(avg.toDecimalPlaces(0, Decimal.ROUND_HALF_UP));

// ---------------------------------------------------------------------------
// Splitting a flat's usage between tenancies
// ---------------------------------------------------------------------------

export interface Segment {
  tenancyId: string | null;
  units: Decimal;
}

/**
 * A tenancy that starts or ends inside the period is split at its move-in or move-out reading.
 * Units before the first move-in or after the last move-out are the owner's (vacant).
 */
export function splitUsage(prev: Decimal, cur: Decimal, k: Period, occupants: TenancyT[]): Segment[] {
  const total = cur.minus(prev);
  const segs: Segment[] = [];
  for (const t of occupants) {
    const startsInside = t.startDate > firstDay(k) && t.openingReading !== null;
    const endsInside = !!t.endDate && t.endDate < lastDay(k) && t.closingReading !== null;
    let from = startsInside ? t.openingReading! : prev;
    let to = endsInside ? t.closingReading! : cur;
    if (from.lt(prev)) from = prev;
    if (to.gt(cur)) to = cur;
    const u = to.minus(from);
    segs.push({ tenancyId: t.id, units: u.isNeg() ? ZERO : u });
  }
  const vacant = total.minus(sum(segs, (s) => s.units));
  if (isPos(vacant) || !occupants.length) segs.push({ tenancyId: null, units: vacant.isNeg() && occupants.length ? ZERO : vacant });
  return segs;
}

// ---------------------------------------------------------------------------
// Billing policy
// ---------------------------------------------------------------------------

export const POLICY_LABEL: Record<PolicyKind, string> = {
  FIXED: "Standing rate",
  ACTUAL: "Actual cost",
  CUSTOM: "This month only",
};

/** A CUSTOM policy for exactly this month wins; otherwise the latest standing policy in force. */
export function policyFor(policies: PolicyT[], k: Period): PolicyT | undefined {
  const byCreated = (a: PolicyT, b: PolicyT) => a.createdAt.localeCompare(b.createdAt);
  const custom = policies.filter((p) => p.kind === "CUSTOM" && p.effectiveFrom === k).sort(byCreated).at(-1);
  if (custom) return custom;
  return policies
    .filter((p) => p.kind !== "CUSTOM" && p.effectiveFrom <= k)
    .sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom) || byCreated(a, b))
    .at(-1);
}

/** The latest standing (non-custom) policy, for Settings. */
export const standingPolicy = (policies: PolicyT[], k: Period) =>
  policies
    .filter((p) => p.kind !== "CUSTOM" && p.effectiveFrom <= k)
    .sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom) || a.createdAt.localeCompare(b.createdAt))
    .at(-1);

/** Rate per unit under a policy. Actual cost = bill ÷ main units, to the paisa. */
export function rateUnder(kind: PolicyKind, rate: Decimal, bill: Decimal | null, mainUnits: Decimal | null): Decimal | null {
  if (kind !== "ACTUAL") return rate;
  if (!bill || !mainUnits || !mainUnits.isPos()) return null;
  return bill.div(mainUnits).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

// ---------------------------------------------------------------------------
// One usage month
// ---------------------------------------------------------------------------

export interface FlatRow {
  unit: UnitT;
  meter: MeterT | undefined;
  parts: MeterUsage[];
  prev: Decimal | null;
  cur: Decimal | null;
  estimated: boolean;
  units: Decimal | null;
  avg: Decimal | null;
  flag: Flag;
  occupants: TenancyT[];
  segments: Segment[];
  /** Projected charge (before generation) or billed total incl. corrections (after). */
  charge: Decimal | null;
  billedCharges: ChargeT[];
}

export interface ElectricityMonth {
  period: Period;
  billPeriod: Period;
  rows: FlatRow[];
  run: RunT | undefined;
  generated: boolean;
  policyKind: PolicyKind | null;
  rate: Decimal | null;
  rounding: Rounding;
  main: { meter: MeterT | undefined; prev: Decimal | null; cur: Decimal | null; units: Decimal | null };
  bill: UtilityBillT | undefined;
  tenantUnits: Decimal;
  vacantUnits: Decimal;
  occupiedCount: number;
  billableCount: number;
  missing: FlatRow[];
  lower: FlatRow[];
  /** Occupied flats that block billing: missing or lower than previous. */
  needs: FlatRow[];
  billed: Decimal;
  collected: Decimal;
  recon: Reconciliation | null;
  canGenerate: boolean;
  whyNot: string;
  dueOn: ISODate;
}

export function electricityMonth(book: Book, k: Period, ledger: Ledger): ElectricityMonth {
  const run = book.runs.find((r) => r.period === k);
  const generated = !!run;
  const bill = book.utilityBills.find((b) => b.period === k);
  const mainU = usageOf(book, null, k);
  const mainPart = mainU.parts.at(-1);
  const main = { meter: mainPart?.meter, prev: mainPart?.prev ?? null, cur: mainPart?.cur ?? null, units: mainU.units };

  const policy = policyFor(book.policies, k);
  const policyKind: PolicyKind | null = run ? run.policyKind : policy?.kind ?? null;
  const rounding: Rounding = run ? run.rounding : policy?.rounding ?? "NEAREST_1";
  const rate = run ? run.rate : policy ? rateUnder(policy.kind, policy.rate, bill?.total ?? null, main.units) : null;

  const rows: FlatRow[] = [...book.units]
    .sort((a, b) => a.sortOrder - b.sortOrder || a.label.localeCompare(b.label))
    .map((unit) => {
      const u = usageOf(book, unit.id, k);
      const last = u.parts.at(-1);
      const occupants = occupantsOf(book, unit.id, k);
      const avg = averageUsage(book, unit.id, k);
      const flag = flagFor(u.units, avg, occupants.length > 0);
      const segments = u.units !== null && !u.units.isNeg() ? splitUsage(ZERO, u.units, k, occupants.map((t) => shiftTenancy(t, u.parts))) : [];
      const billedCharges = book.charges.filter(
        (c) => c.unitId === unit.id && c.period === k && isElectricityCharge(book, c),
      );
      let charge: Decimal | null = null;
      if (generated) charge = occupants.length ? sum(billedCharges, (c) => c.amount) : null;
      else if (occupants.length && rate && u.units !== null && !u.units.isNeg())
        charge = sum(segments.filter((s) => s.tenancyId), (s) => roundCharge(s.units.times(rate), rounding));
      return {
        unit,
        meter: last?.meter,
        parts: u.parts,
        prev: last?.prev ?? null,
        cur: last?.cur ?? null,
        estimated: u.parts.some((p) => p.reading?.kind === "ESTIMATED"),
        units: u.units,
        avg,
        flag,
        occupants,
        segments,
        charge,
        billedCharges,
      };
    });

  const tenantUnits = sum(rows, (r) => sum(r.segments.filter((s) => s.tenancyId), (s) => s.units));
  const vacantUnits = sum(rows, (r) => sum(r.segments.filter((s) => !s.tenancyId && s.units.isPos()), (s) => s.units));
  const missing = rows.filter((r) => r.flag === "missing");
  const lower = rows.filter((r) => r.flag === "lower");
  const needs = rows.filter((r) => r.occupants.length && (r.flag === "missing" || r.flag === "lower"));
  const billable = rows.filter((r) => r.occupants.length && r.units !== null && !r.units.isNeg());
  const billed = sum(rows, (r) => r.charge ?? ZERO);
  const collected = generated ? sum(rows, (r) => sum(r.billedCharges, (c) => (c.amount.isPos() ? ledger.paid(c) : ZERO))) : ZERO;
  const recon =
    bill && main.units && main.units.isPos()
      ? reconcile({ mainUnits: main.units, bill: bill.total, tenantUnits, vacantUnits, billed, bandPct: book.settings.bandPct })
      : null;
  const dueOn = addDays(book.today, book.settings.electricityDueDays);

  let whyNot = "";
  if (generated) whyNot = "Bills for this month already exist.";
  else if (k >= periodOf(book.today)) whyNot = `${monthLabel(k)} is not over yet. Readings are taken on the 1st.`;
  else if (lower.length)
    whyNot = `Fix flat ${lower.map((r) => r.unit.label).join(", ")}: current reading is lower than previous. If the meter was replaced, record the change in Settings.`;
  else if (needs.length) whyNot = `Waiting for ${needs.map((r) => r.unit.label).join(", ")}. Enter the reading or use an estimate.`;
  else if (!main.units || !main.units.isPos()) whyNot = "Enter the main meter reading.";
  else if (!bill) whyNot = "Enter the utility bill total.";
  else if (!rate) whyNot = "Set a billing policy in Settings.";
  const canGenerate = !whyNot;
  if (canGenerate)
    whyNot = `Creates ${billable.length} charges totalling ${formatTaka(billed)} at ${formatRate(rate!)}/kWh, due ${dueOn.slice(8, 10)} ${monthLabel(periodOf(dueOn)).slice(0, 3)}.`;

  // Billed with the next month's rent; a late run lands on the current statement instead.
  const billPeriod = addMonths(k, 1) < periodOf(book.today) ? periodOf(book.today) : addMonths(k, 1);

  return {
    period: k,
    billPeriod,
    rows,
    run,
    generated,
    policyKind,
    rate,
    rounding,
    main,
    bill,
    tenantUnits,
    vacantUnits,
    occupiedCount: rows.filter((r) => r.occupants.length).length,
    billableCount: billable.length,
    missing,
    lower,
    needs,
    billed,
    collected,
    recon,
    canGenerate,
    whyNot,
    dueOn,
  };
}

/**
 * splitUsage works on units from zero; translate a tenancy's move-in/out readings onto that scale
 * using the current meter's previous reading.
 */
function shiftTenancy(t: TenancyT, parts: MeterUsage[]): TenancyT {
  const base = parts.at(-1)?.prev;
  const before = sum(parts.slice(0, -1), (p) => (p.cur && p.prev ? p.cur.minus(p.prev) : ZERO));
  if (!base) return t;
  const shift = (v: Decimal | null) => (v === null ? null : v.minus(base).plus(before));
  return { ...t, openingReading: shift(t.openingReading), closingReading: shift(t.closingReading) };
}

export interface ElectricityChargeSpec {
  tenancyId: string;
  period: Period;
  billPeriod: Period;
  units: Decimal;
  rate: Decimal;
  rounding: Rounding;
  amount: Decimal;
  estimated: boolean;
  dueOn: ISODate;
  issuedOn: ISODate;
  label: string;
}

/** One charge per tenancy for the month, rounded once. Empty when the month cannot be generated. */
export function electricityChargesFor(m: ElectricityMonth, today: ISODate): ElectricityChargeSpec[] {
  if (!m.canGenerate || !m.rate) return [];
  const out: ElectricityChargeSpec[] = [];
  for (const r of m.rows) {
    for (const s of r.segments) {
      if (!s.tenancyId || !s.units.isPos()) continue;
      out.push({
        tenancyId: s.tenancyId,
        period: m.period,
        billPeriod: m.billPeriod,
        units: s.units,
        rate: m.rate,
        rounding: m.rounding,
        amount: roundCharge(s.units.times(m.rate), m.rounding),
        estimated: r.estimated,
        dueOn: m.dueOn,
        issuedOn: today,
        label: `Electricity · ${monthLabel(m.period)} usage`,
      });
    }
  }
  return out;
}

/** The adjustment a corrected reading creates on an already-billed month. */
export function correctionAmount(oldCur: Decimal, newCur: Decimal, rate: Decimal, rounding: Rounding): { units: Decimal; amount: Decimal } {
  const units = newCur.minus(oldCur);
  const raw = units.abs().times(rate);
  const amount = roundCharge(raw, rounding);
  return { units, amount: units.isNeg() ? amount.neg() : amount };
}

/** Usage months worth showing: from the first metered month to the last finished one. */
export function electricityPeriods(book: Book): Period[] {
  const first = book.meters.map((m) => m.firstPeriod).sort()[0];
  const last = addMonths(periodOf(book.today), -1);
  if (!first || first > last) return [];
  const out: Period[] = [];
  for (let p = first; p <= last; p = addMonths(p, 1)) out.push(p);
  return out;
}

/** The month that needs attention: the earliest finished month not yet billed, else the latest. */
export function defaultElectricityPeriod(book: Book): Period {
  const ps = electricityPeriods(book);
  const open = ps.find((p) => !book.runs.some((r) => r.period === p) && p >= (book.runs.map((r) => r.period).sort().at(-1) ?? ""));
  return open ?? ps.at(-1) ?? addMonths(periodOf(book.today), -1);
}


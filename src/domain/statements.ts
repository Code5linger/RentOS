// Statements: per-flat month figures, the bill slip, the monthly statement and the comparison.
import type { Book, ChargeT, ExpenseT, PaymentT } from "./book";
import { METHOD_LABEL } from "./book";
import type { Ledger, FlatStatus } from "./ledger";
import { D, Decimal, ZERO, formatNumber, formatRate, formatTaka, isPos, max, sum } from "./money";
import {
  addDays,
  addMonths,
  daysBetween,
  firstDay,
  formatDate,
  formatDayMonth,
  monthLabel,
  monthName,
  monthShort,
  periodOf,
  type ISODate,
  type Period,
} from "./dates";
import { activeTenants, type TenantView } from "./tenancy";
import { electricityMonth, isElectricityCharge, type ElectricityMonth } from "./electricity";

const inPeriod = (d: ISODate | null | undefined, p: Period) => !!d && d.slice(0, 7) === p;

// ---------------------------------------------------------------------------
// One flat this month
// ---------------------------------------------------------------------------

export interface FlatMonth {
  view: TenantView;
  status: FlatStatus;
  rentCharge: ChargeT | undefined;
  rent: Decimal;
  rentPaid: Decimal;
  electricity: Decimal;
  units: Decimal;
  electricityBilled: boolean;
  /** Charges from earlier statements minus payments before this month. Negative = credit. */
  carriedOver: Decimal;
  paidThisMonth: Decimal;
  balance: Decimal;
  overdue: ChargeT[];
}

export function flatMonth(book: Book, ledger: Ledger, view: TenantView, p: Period): FlatMonth {
  const tid = view.tenant.id;
  const cs = ledger.chargesOf(tid);
  const ps = ledger.paymentsOf(tid).filter((x) => !x.voided);
  const rentCharge = cs.find((c) => c.kind === "RENT" && c.billPeriod === p);
  const others = cs.filter((c) => c.billPeriod === p && c.kind !== "RENT");
  const elec = others.filter((c) => isElectricityCharge(book, c));
  return {
    view,
    status: ledger.status(tid, p, view.active),
    rentCharge,
    rent: rentCharge?.amount ?? ZERO,
    rentPaid: rentCharge ? ledger.paid(rentCharge) : ZERO,
    electricity: sum(others, (c) => c.amount),
    units: sum(elec, (c) => c.units ?? ZERO),
    electricityBilled: elec.length > 0,
    carriedOver: sum(cs.filter((c) => c.billPeriod < p), (c) => c.amount).minus(
      sum(ps.filter((x) => x.receivedOn < firstDay(p)), (x) => x.amount),
    ),
    paidThisMonth: sum(ps.filter((x) => inPeriod(x.receivedOn, p)), (x) => x.amount),
    balance: ledger.balance(tid),
    overdue: ledger.overdue(tid),
  };
}

export const STATUS_ORDER: Record<FlatStatus, number> = { overdue: 0, partial: 1, unpaid: 2, paid: 3, former: 4 };

export function flatMonths(book: Book, ledger: Ledger, p: Period): FlatMonth[] {
  return activeTenants(book).map((v) => flatMonth(book, ledger, v, p));
}

/** "Nov: paid ৳15,408 of ৳21,408, ৳6,000 still open" */
export function monthLine(ledger: Ledger, tenantId: string, M: Period): string {
  const cs = ledger.chargesOf(tenantId).filter((c) => c.billPeriod === M && c.amount.isPos());
  if (!cs.length) return "";
  const tot = sum(cs, (c) => c.amount);
  const op = sum(cs, (c) => ledger.open(c));
  const ids = new Set(cs.map((c) => c.id));
  const ps = ledger
    .paymentsOf(tenantId)
    .filter((p) => !p.voided && p.allocations.some((a) => ids.has(a.chargeId)))
    .sort((a, b) => a.receivedOn.localeCompare(b.receivedOn));
  const m = monthShort(M);
  if (!isPos(op)) {
    const last = ps.at(-1);
    if (!last) return `${m}: settled`;
    const due = cs.map((c) => c.dueOn).sort()[0]!;
    const late = daysBetween(due, last.receivedOn);
    return `${m}: paid in full on ${formatDayMonth(last.receivedOn)}${last.method === "DEPOSIT" ? " from the deposit" : ""}${late > 0 ? ` (${late} day${late === 1 ? "" : "s"} late)` : ""}`;
  }
  return op.lt(tot.minus("0.004"))
    ? `${m}: paid ${formatTaka(tot.minus(op))} of ${formatTaka(tot)}, ${formatTaka(op)} still open`
    : `${m}: nothing paid, ${formatTaka(op)} open`;
}

// ---------------------------------------------------------------------------
// Bill slip
// ---------------------------------------------------------------------------

export interface Slip {
  estimated: boolean;
  lines: string[];
  total: Decimal;
}

/**
 * The message a tenant receives. Before the month's electricity is generated, the projected
 * charge is included and marked as an estimate. 2B (Farhana) in the sample: ৳10,376.
 */
export function billSlip(book: Book, ledger: Ledger, view: TenantView, em: ElectricityMonth): Slip {
  const p = periodOf(book.today);
  const fm = flatMonth(book, ledger, view, p);
  const row = em.rows.find((r) => r.unit.id === view.unit.id);
  const seg = row?.segments.find((s) => s.tenancyId === view.tenancy.id);
  const projected = !em.generated && row?.charge != null && em.rate ? row.charge : ZERO;
  const total = fm.balance.plus(projected);
  const charge = book.charges.find((c) => c.kind === "ELECTRICITY" && c.period === em.period && c.tenancyId === view.tenancy.id);
  const payBy = charge ? charge.dueOn : addDays(book.today, book.settings.electricityDueDays);
  const units = seg?.units ?? row?.units ?? null;
  const elecLine =
    !row || row.units === null || units === null
      ? `Electricity, ${monthLabel(em.period)}: reading not taken yet`
      : `Meter ${formatNumber(row.prev ?? 0)} → ${formatNumber(row.cur ?? 0)} = ${formatNumber(units)} units × ${formatRate(em.rate ?? 0)} = ${formatTaka(row.charge ?? 0)}${row.estimated ? " (estimated reading)" : ""}`;
  return {
    estimated: !em.generated,
    total,
    lines: [
      `Flat ${view.unit.label} · ${view.tenant.name} · ${monthLabel(p)}`,
      elecLine,
      `Rent: ${formatTaka(fm.rent)}`,
      `Carried over from earlier months: ${fm.carriedOver.isNeg() ? formatTaka(fm.carriedOver.neg()) + " credit" : formatTaka(fm.carriedOver)}`,
      `Paid so far in ${monthName(p)}: ${formatTaka(fm.paidThisMonth)}`,
      `Amount due: ${!isPos(total) ? "nothing" + (total.isNeg() && !total.isZero() ? ", " + formatTaka(total.neg()) + " in credit" : "") : formatTaka(total)}`,
      isPos(total) ? `Please pay by ${formatDate(payBy)}. ${book.settings.payToLine}` : "Nothing to pay this month. Thank you.",
    ],
  };
}

// ---------------------------------------------------------------------------
// Monthly statement and comparison
// ---------------------------------------------------------------------------

export interface MonthlyStatement {
  period: Period;
  expectedRent: Decimal;
  collectedRent: Decimal;
  electricityBilled: Decimal;
  electricityCollected: Decimal;
  usagePeriod: Period;
  arrearsCollected: Decimal;
  cashIn: Decimal;
  expenses: ExpenseT[];
  expenseTotal: Decimal;
  utilityBill: Decimal;
  byCategory: { category: string; amount: Decimal }[];
  cashOut: Decimal;
  /** Billed − expenses (accrual). */
  netIncome: Decimal;
  /** Money in − money out. */
  netCash: Decimal;
  collectionRate: Decimal;
}

/** Billed and collected are kept apart; collected always means Σ allocations. */
export function monthlyStatement(book: Book, ledger: Ledger, M: Period): MonthlyStatement {
  const rc = book.charges.filter((c) => c.billPeriod === M && c.kind === "RENT");
  const ec = book.charges.filter((c) => c.billPeriod === M && isElectricityCharge(book, c));
  const paidOf = (c: ChargeT) => (c.amount.isPos() ? ledger.paid(c) : ZERO);
  const pM = ledger.livePayments.filter((p) => inPeriod(p.receivedOn, M));
  const byId = new Map(book.charges.map((c) => [c.id, c]));
  const arrearsCollected = sum(pM, (p) =>
    sum(p.allocations.filter((a) => (byId.get(a.chargeId)?.billPeriod ?? M) < M), (a) => a.amount),
  );
  const ex = book.expenses.filter((e) => inPeriod(e.date, M));
  const cats = new Map<string, Decimal>();
  for (const e of ex) cats.set(e.category, (cats.get(e.category) ?? ZERO).plus(e.amount));
  const byCategory = book.categories
    .map((c) => ({ category: c.name, amount: cats.get(c.name) ?? ZERO }))
    .filter((x) => x.amount.isPos());
  const expectedRent = sum(rc, (c) => c.amount);
  const electricityBilled = sum(ec, (c) => c.amount);
  const collectedRent = sum(rc, paidOf);
  const electricityCollected = sum(ec, paidOf);
  const expenseTotal = sum(ex, (e) => e.amount);
  const cashIn = sum(pM.filter((p) => p.method !== "DEPOSIT"), (p) => p.amount);
  const cashOut = sum(book.expenses.filter((e) => e.status === "PAID" && inPeriod(e.paidOn, M)), (e) => e.amount);
  const billedTotal = expectedRent.plus(electricityBilled);
  return {
    period: M,
    expectedRent,
    collectedRent,
    electricityBilled,
    electricityCollected,
    usagePeriod: addMonths(M, -1),
    arrearsCollected,
    cashIn,
    expenses: ex,
    expenseTotal,
    utilityBill: sum(ex.filter((e) => e.utilityPeriod), (e) => e.amount),
    byCategory,
    cashOut,
    netIncome: billedTotal.minus(expenseTotal),
    netCash: cashIn.minus(cashOut),
    collectionRate: billedTotal.isPos() ? collectedRent.plus(electricityCollected).div(billedTotal) : ZERO,
  };
}

// ---------------------------------------------------------------------------
// Overview: this month at a glance
// ---------------------------------------------------------------------------

export interface Task {
  tone: "bad" | "warn" | "acc" | "";
  title: string;
  meta: string;
  href: string;
}

export interface Overview {
  period: Period;
  flats: FlatMonth[];
  expectedRent: Decimal;
  collectedRent: Decimal;
  rentOutstanding: Decimal;
  rentCarried: Decimal;
  em: ElectricityMonth;
  elecBilledThisMonth: Decimal;
  elecCollectedThisMonth: Decimal;
  elecChargesThisMonth: number;
  elecOpenEarlier: Decimal;
  expenseTotal: Decimal;
  expenseUnpaid: Decimal;
  moneyIn: Decimal;
  paidOut: Decimal;
  advanceHeld: Decimal;
  dueDate: ISODate;
  tasks: Task[];
  vacant: { label: string; rent: Decimal; since: ISODate | null }[];
}

export function overview(book: Book, ledger: Ledger, electricityPeriod: Period): Overview {
  const P = periodOf(book.today);
  const flats = flatMonths(book, ledger, P);
  const em = electricityMonth(book, electricityPeriod, ledger);
  const rentCharges = book.charges.filter((c) => c.kind === "RENT" && c.billPeriod <= P);
  const ec = book.charges.filter((c) => c.billPeriod === P && isElectricityCharge(book, c));
  const exM = book.expenses.filter((e) => inPeriod(e.date, P));
  const pM = ledger.livePayments.filter((p) => inPeriod(p.receivedOn, P));
  const dueDate = `${P}-${String(book.settings.rentDueDay).padStart(2, "0")}`;

  const vacant = book.units
    .filter((u) => !flats.some((f) => f.view.unit.id === u.id))
    .map((u) => {
      const last = book.tenancies
        .filter((t) => t.unitId === u.id && t.endDate)
        .sort((a, b) => a.endDate!.localeCompare(b.endDate!))
        .at(-1);
      return { label: u.label, rent: u.defaultRent, since: last?.endDate ? addDays(last.endDate, 1) : null };
    });

  const tasks: Task[] = [];
  const m = monthLabel(em.period).split(" ")[0];
  if (!em.generated && em.period < P) {
    if (em.needs.length)
      tasks.push({
        tone: "warn",
        title: `Enter ${em.needs.length} missing meter reading${em.needs.length > 1 ? "s" : ""} for ${m}`,
        meta: em.needs.map((r) => `${r.unit.label} ${nameIn(book, r)}`).join(", ") + ". Then generate bills in one step.",
        href: `/electricity?m=${em.period}`,
      });
    else if (!em.bill)
      tasks.push({ tone: "warn", title: `Enter the ${m} utility bill`, meta: "Needed to reconcile and generate bills.", href: `/electricity?m=${em.period}` });
    else
      tasks.push({
        tone: "acc",
        title: `Generate ${m} electricity bills`,
        meta: `${em.billableCount} tenants · ${formatTaka(em.billed)} at ${formatRate(em.rate ?? 0)}/unit`,
        href: `/electricity?m=${em.period}`,
      });
  }
  for (const f of flats) {
    if (!f.overdue.length) continue;
    const oldest = f.overdue[0]!;
    tasks.push({
      tone: "bad",
      title: `${f.view.tenant.name} owes ${formatTaka(sum(f.overdue, (c) => ledger.open(c)))} overdue`,
      meta: f.overdue.map((c) => c.label.replace(" · ", " ")).join(", ") + ` · ${daysBetween(oldest.dueOn, book.today)} days late`,
      href: `/tenants/${f.view.tenant.id}`,
    });
  }
  for (const r of em.rows)
    if (r.flag === "high" && r.occupants.length && r.avg && r.units)
      tasks.push({
        tone: "warn",
        title: `Flat ${r.unit.label} used ${r.units.div(r.avg).minus(1).times(100).toFixed(0)}% more electricity than usual`,
        meta: `${formatNumber(r.units)} kWh against a 3-month average of ${formatNumber(r.avg)} kWh. Check for a fault or a misread meter.`,
        href: `/electricity?m=${em.period}`,
      });
  for (const r of em.rows)
    if (r.estimated && r.occupants.length)
      tasks.push({
        tone: "",
        title: `Flat ${r.unit.label} reading is estimated`,
        meta: "Replace it with an actual reading next month; the difference corrects itself.",
        href: `/electricity?m=${em.period}`,
      });
  const days = daysBetween(book.today, dueDate);
  const unpaidNow = flats.filter((f) => f.rentCharge && isPos(ledger.open(f.rentCharge)));
  if (days >= 0 && unpaidNow.length)
    tasks.push({
      tone: "acc",
      title: `${monthName(P)} rent ${dueText(days, dueDate)}`,
      meta: `${unpaidNow.length} tenant${unpaidNow.length === 1 ? "" : "s"} still owe ${formatTaka(sum(unpaidNow, (f) => ledger.open(f.rentCharge!)))}`,
      href: "/dues",
    });
  for (const e of book.expenses.filter((e) => e.status === "UNPAID" && e.dueOn).sort((a, b) => a.dueOn!.localeCompare(b.dueOn!)))
    tasks.push({
      tone: e.dueOn! < book.today ? "bad" : "",
      title: `${e.description}: ${formatTaka(e.amount)} due ${formatDayMonth(e.dueOn!)}`,
      meta: e.dueOn! < book.today ? "Unpaid expense, past its due date" : "Unpaid expense",
      href: `/expenses?m=${periodOf(e.date)}`,
    });
  for (const v of vacant)
    tasks.push({
      tone: "",
      title: `Flat ${v.label} is vacant${v.since ? " since " + formatDate(v.since) : ""}`,
      meta: `Listed rent ${formatTaka(v.rent)} a month`,
      href: "/tenants?view=building",
    });
  const SEV = { bad: 0, warn: 1, acc: 2, "": 3 } as const;
  tasks.sort((a, b) => SEV[a.tone] - SEV[b.tone]);

  return {
    period: P,
    flats,
    expectedRent: sum(flats, (f) => f.rent),
    collectedRent: sum(flats, (f) => f.rentPaid),
    rentOutstanding: sum(rentCharges, (c) => ledger.open(c)),
    rentCarried: sum(rentCharges.filter((c) => c.billPeriod < P), (c) => ledger.open(c)),
    em,
    elecBilledThisMonth: sum(ec, (c) => c.amount),
    elecCollectedThisMonth: sum(ec, (c) => (c.amount.isPos() ? ledger.paid(c) : ZERO)),
    elecChargesThisMonth: ec.length,
    elecOpenEarlier: sum(
      book.charges.filter((c) => c.kind === "ELECTRICITY" && c.billPeriod < P),
      (c) => ledger.open(c),
    ),
    expenseTotal: sum(exM, (e) => e.amount),
    expenseUnpaid: sum(exM.filter((e) => e.status === "UNPAID"), (e) => e.amount),
    moneyIn: sum(pM, (p) => sum(p.allocations.filter((a) => !a.auto), (a) => a.amount)),
    paidOut: sum(book.expenses.filter((e) => e.status === "PAID" && inPeriod(e.paidOn, P)), (e) => e.amount),
    advanceHeld: sum(flats, (f) => ledger.credit(f.view.tenant.id)),
    dueDate,
    tasks,
    vacant,
  };
}

export function dueText(days: number, due: ISODate): string {
  if (days > 1) return `due in ${days} days, ${formatDayMonth(due)}`;
  if (days === 1) return `due tomorrow, ${formatDayMonth(due)}`;
  if (days === 0) return "due today";
  return `was due ${formatDayMonth(due)}`;
}

function nameIn(book: Book, r: { occupants: { tenantId: string }[] }): string {
  const t = r.occupants.at(-1);
  return t ? book.tenants.find((x) => x.id === t.tenantId)?.name ?? "" : "";
}

// ---------------------------------------------------------------------------
// Payments
// ---------------------------------------------------------------------------

/** "Rent Nov 2026 (৳10,000), Elec. Oct 2026 · from advance" */
export function appliedText(book: Book, p: PaymentT): string {
  const byId = new Map(book.charges.map((c) => [c.id, c]));
  return p.allocations
    .map((a) => {
      const c = byId.get(a.chargeId);
      if (!c) return "";
      const label = c.label.replace("Electricity · ", "Elec. ").replace(" usage", "").replace("Rent · ", "Rent ");
      return `${label}${a.amount.lt(c.amount) ? ` (${formatTaka(a.amount)})` : ""}${a.auto ? " · from advance" : ""}`;
    })
    .filter(Boolean)
    .join(", ");
}

export const methodText = (p: PaymentT) => (p.method === "DEPOSIT" ? "Deposit deduction" : METHOD_LABEL[p.method]);

// ---------------------------------------------------------------------------
// Expenses
// ---------------------------------------------------------------------------

export function expenseSummary(book: Book, M: Period) {
  const ex = book.expenses.filter((e) => inPeriod(e.date, M)).sort((a, b) => b.date.localeCompare(a.date));
  const total = sum(ex, (e) => e.amount);
  const paid = sum(ex.filter((e) => e.status === "PAID"), (e) => e.amount);
  const cats = new Map<string, Decimal>();
  for (const e of ex) cats.set(e.category, (cats.get(e.category) ?? ZERO).plus(e.amount));
  const byCategory = [...cats.entries()].map(([category, amount]) => ({ category, amount })).sort((a, b) => b.amount.cmp(a.amount));
  const electricity = sum(ex.filter((e) => e.utilityPeriod), (e) => e.amount);
  return { expenses: ex, total, paid, unpaid: total.minus(paid), byCategory, electricityShare: total.isPos() ? electricity.div(total) : ZERO };
}


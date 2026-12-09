// Ledger engine: what is paid, open, overdue and held as credit. Computed, never stored.
import type { Book, ChargeT, PaymentT } from "./book";
import { Decimal, ZERO, isPos, max, min, sum } from "./money";
import { addDays, type ISODate, type Period } from "./dates";

const KIND_ORDER: Record<ChargeT["kind"], number> = { OPENING: 0, RENT: 1, ELECTRICITY: 2, ADJUSTMENT: 3, OTHER: 4 };

/** Oldest first: due date, then issue date, then rent before electricity, then creation order. */
export const compareCharges = (a: ChargeT, b: ChargeT) =>
  a.dueOn.localeCompare(b.dueOn) ||
  a.issuedOn.localeCompare(b.issuedOn) ||
  KIND_ORDER[a.kind] - KIND_ORDER[b.kind] ||
  a.createdAt.localeCompare(b.createdAt) ||
  a.id.localeCompare(b.id);

export type FlatStatus = "paid" | "partial" | "unpaid" | "overdue" | "former";
export const STATUS_LABEL: Record<FlatStatus, string> = {
  paid: "Paid",
  partial: "Partly paid",
  unpaid: "Not paid yet",
  overdue: "Overdue",
  former: "Former",
};

export interface Ledger {
  livePayments: PaymentT[];
  /** Σ allocations on a charge from payments that are not voided. */
  paid(c: ChargeT): Decimal;
  /** What is still owed on a charge. Credit notes (negative adjustments) count against it. */
  open(c: ChargeT): Decimal;
  unallocated(p: PaymentT): Decimal;
  chargesOf(tenantId: string): ChargeT[];
  paymentsOf(tenantId: string): PaymentT[];
  openCharges(tenantId: string): ChargeT[];
  isOverdue(c: ChargeT): boolean;
  overdue(tenantId: string): ChargeT[];
  /** Advance held: unallocated payments plus unused credit notes. */
  credit(tenantId: string): Decimal;
  /** Positive = owes, negative = in credit. */
  balance(tenantId: string): Decimal;
  status(tenantId: string, period: Period, active: boolean): FlatStatus;
  charge(id: string): ChargeT | undefined;
}

export function buildLedger(
  charges: ChargeT[],
  payments: PaymentT[],
  today: ISODate,
  graceDays: number,
): Ledger {
  const live = payments.filter((p) => !p.voided);
  const paidMap = new Map<string, Decimal>();
  for (const p of live) for (const a of p.allocations) paidMap.set(a.chargeId, (paidMap.get(a.chargeId) ?? ZERO).plus(a.amount));
  const byId = new Map(charges.map((c) => [c.id, c]));

  const byTenant = new Map<string, ChargeT[]>();
  for (const c of charges) (byTenant.get(c.tenantId) ?? byTenant.set(c.tenantId, []).get(c.tenantId)!).push(c);
  const paysByTenant = new Map<string, PaymentT[]>();
  for (const p of payments) (paysByTenant.get(p.tenantId) ?? paysByTenant.set(p.tenantId, []).get(p.tenantId)!).push(p);

  // Credit notes (negative charges) settle a tenant's oldest open charges, virtually.
  const noteApplied = new Map<string, Decimal>();
  const unusedNotes = new Map<string, Decimal>();
  for (const [tid, cs] of byTenant) {
    let pool = sum(cs.filter((c) => c.amount.isNeg()), (c) => c.amount.neg());
    if (pool.isZero()) continue;
    for (const c of cs.filter((c) => c.amount.isPos()).sort(compareCharges)) {
      const o = c.amount.minus(paidMap.get(c.id) ?? ZERO);
      if (!isPos(o) || !isPos(pool)) continue;
      const a = min(o, pool);
      noteApplied.set(c.id, a);
      pool = pool.minus(a);
    }
    unusedNotes.set(tid, pool);
  }

  const paid = (c: ChargeT) => paidMap.get(c.id) ?? ZERO;
  const open = (c: ChargeT) =>
    c.amount.isNeg() ? ZERO : max(ZERO, c.amount.minus(paid(c)).minus(noteApplied.get(c.id) ?? ZERO));
  const unallocated = (p: PaymentT) => (p.voided ? ZERO : p.amount.minus(sum(p.allocations, (a) => a.amount)));
  const chargesOf = (tid: string) => byTenant.get(tid) ?? [];
  const paymentsOf = (tid: string) => paysByTenant.get(tid) ?? [];
  const openCharges = (tid: string) => chargesOf(tid).filter((c) => isPos(open(c))).sort(compareCharges);
  const isOverdue = (c: ChargeT) => isPos(open(c)) && addDays(c.dueOn, graceDays) < today;
  const overdue = (tid: string) => chargesOf(tid).filter(isOverdue).sort(compareCharges);
  const credit = (tid: string) =>
    sum(paymentsOf(tid), (p) => unallocated(p)).plus(unusedNotes.get(tid) ?? ZERO);
  const balance = (tid: string) => sum(chargesOf(tid), open).minus(credit(tid));

  function status(tid: string, period: Period, active: boolean): FlatStatus {
    if (!active) return "former";
    if (overdue(tid).length) return "overdue";
    const cs = chargesOf(tid).filter((c) => c.billPeriod === period && c.amount.isPos());
    const tot = sum(cs, (c) => c.amount);
    const op = sum(cs, open);
    if (!cs.length || !isPos(op)) return "paid";
    if (op.lt(tot.minus("0.004"))) return "partial";
    return "unpaid";
  }

  return {
    livePayments: live,
    paid,
    open,
    unallocated,
    chargesOf,
    paymentsOf,
    openCharges,
    isOverdue,
    overdue,
    credit,
    balance,
    status,
    charge: (id) => byId.get(id),
  };
}

export const ledgerOf = (book: Book) => buildLedger(book.charges, book.payments, book.today, book.settings.graceDays);

export interface LedgerRow {
  date: ISODate;
  charge?: ChargeT;
  payment?: PaymentT;
  balance: Decimal;
}

/**
 * A tenant's ledger in date order with a running balance. Voided payments are listed but do not
 * move the balance. `from`/`to` limit the rows; earlier rows roll into the opening balance.
 */
export function ledgerRows(
  book: Book,
  tenantId: string,
  from?: ISODate,
  to?: ISODate,
): { rows: LedgerRow[]; opening: Decimal; closing: Decimal } {
  const items: { d: ISODate; k: number; seq: string; c?: ChargeT; p?: PaymentT }[] = [];
  for (const c of book.charges.filter((c) => c.tenantId === tenantId)) items.push({ d: c.issuedOn, k: 0, seq: c.createdAt, c });
  for (const p of book.payments.filter((p) => p.tenantId === tenantId)) items.push({ d: p.receivedOn, k: 1, seq: p.createdAt, p });
  items.sort((a, b) => a.d.localeCompare(b.d) || a.k - b.k || a.seq.localeCompare(b.seq));
  let bal = ZERO;
  let opening = ZERO;
  const rows: LedgerRow[] = [];
  for (const it of items) {
    const delta = it.c ? it.c.amount : it.p!.voided ? ZERO : it.p!.amount.neg();
    if (from && it.d < from) {
      opening = opening.plus(delta);
      bal = bal.plus(delta);
      continue;
    }
    if (to && it.d > to) continue;
    bal = bal.plus(delta);
    rows.push({ date: it.d, charge: it.c, payment: it.p, balance: bal });
  }
  return { rows, opening, closing: bal };
}


// Allocation: how a payment settles charges. Oldest first by default, manual on request,
// anything extra held as advance credit and applied to new charges automatically.
import type { ChargeT, PaymentT } from "./book";
import type { Ledger } from "./ledger";
import { D, Decimal, ZERO, formatTaka, isPos, m2, min, sum, type MoneyInput } from "./money";

export interface AllocationLine {
  chargeId: string;
  amount: Decimal;
}

export interface OpenLine {
  chargeId: string;
  open: Decimal;
}

/** Settle open charges oldest first. `open` must already be in oldest-first order. */
export function allocateOldestFirst(amount: MoneyInput, open: OpenLine[]): { lines: AllocationLine[]; remainder: Decimal } {
  let left = m2(amount);
  const lines: AllocationLine[] = [];
  for (const o of open) {
    if (!isPos(left)) break;
    const a = m2(min(left, o.open));
    if (!isPos(a)) continue;
    lines.push({ chargeId: o.chargeId, amount: a });
    left = left.minus(a);
  }
  return { lines, remainder: left };
}

/** Check a manual split. Returns plain-language problems; an empty list means it is valid. */
export function validateAllocation(amount: MoneyInput, lines: AllocationLine[], open: OpenLine[]): string[] {
  const errs: string[] = [];
  const amt = D(amount);
  if (!isPos(amt)) errs.push("Enter the amount you received.");
  const openMap = new Map(open.map((o) => [o.chargeId, o.open]));
  const seen = new Set<string>();
  for (const l of lines) {
    if (seen.has(l.chargeId)) errs.push("A charge appears twice in the split.");
    seen.add(l.chargeId);
    if (!l.amount.isPos()) errs.push("Each amount in the split must be more than zero.");
    const o = openMap.get(l.chargeId);
    if (o === undefined) errs.push("A charge in the split is not open any more.");
    else if (l.amount.gt(o.plus("0.004"))) errs.push("An amount is larger than what is open on that charge.");
  }
  const total = sum(lines, (l) => l.amount);
  if (total.gt(amt.plus("0.004")))
    errs.push(`Allocated ${formatTaka(total)} but only ${formatTaka(amt)} was received.`);
  return [...new Set(errs)];
}

export interface CreditApplication {
  paymentId: string;
  chargeId: string;
  amount: Decimal;
}

/**
 * Advance credit settles open charges automatically: oldest payment with money left first,
 * applied to the oldest open charge. Pure: returns the allocation rows to insert.
 */
export function creditApplications(ledger: Ledger, tenantId: string): CreditApplication[] {
  const pays = ledger
    .paymentsOf(tenantId)
    .filter((p) => !p.voided && isPos(ledger.unallocated(p)))
    .sort((a, b) => a.receivedOn.localeCompare(b.receivedOn) || a.createdAt.localeCompare(b.createdAt));
  if (!pays.length) return [];
  const openLeft = new Map<string, Decimal>(ledger.openCharges(tenantId).map((c) => [c.id, ledger.open(c)]));
  const order = ledger.openCharges(tenantId);
  const out: CreditApplication[] = [];
  for (const p of pays) {
    let left = ledger.unallocated(p);
    for (const c of order) {
      if (!isPos(left)) break;
      const o = openLeft.get(c.id) ?? ZERO;
      if (!isPos(o)) continue;
      const a = m2(min(left, o));
      out.push({ paymentId: p.id, chargeId: c.id, amount: a });
      openLeft.set(c.id, o.minus(a));
      left = left.minus(a);
    }
  }
  return out;
}

const norm = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();

/** The same transaction reference may never be recorded twice. */
export function duplicateReference(payments: PaymentT[], reference: string | null | undefined): PaymentT | undefined {
  const r = norm(reference);
  if (!r) return undefined;
  return payments.find((p) => norm(p.reference) === r);
}

/** Same tenant, same amount, same day: probably a double entry, so ask once. */
export function sameDaySameAmount(
  payments: PaymentT[],
  tenantId: string,
  amount: MoneyInput,
  date: string,
): PaymentT | undefined {
  const a = D(amount);
  return payments.find((p) => !p.voided && p.tenantId === tenantId && p.receivedOn === date && p.amount.minus(a).abs().lt("0.01"));
}

/** Open lines for a tenant in oldest-first order, as the allocation functions expect. */
export const openLines = (ledger: Ledger, tenantId: string): OpenLine[] =>
  ledger.openCharges(tenantId).map((c: ChargeT) => ({ chargeId: c.id, open: ledger.open(c) }));

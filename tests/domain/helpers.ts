// Test helpers: apply domain outputs to an in-memory Book the way the server would.
import type { Book, ChargeT, PaymentT, ReadingT } from "@/domain/book";
import { D } from "@/domain/money";
import { ledgerOf } from "@/domain/ledger";
import { creditApplications } from "@/domain/allocation";
import { electricityChargesFor, electricityMonth, readingDateFor } from "@/domain/electricity";
import { niralaBhaban, SAMPLE_MISSING_READINGS } from "@/sample/nirala";
import { addMonths } from "@/domain/dates";

let n = 0;
export const stamp = () => `2026-12-09T10:00:00.${String(++n).padStart(3, "0")}Z`;

export function sample(): Book {
  return niralaBhaban();
}

/** Enter the two missing November readings (4B 207 kWh, 5A 288 kWh). */
export function enterMissingNovember(book: Book): void {
  for (const [label, kwh] of Object.entries(SAMPLE_MISSING_READINGS)) {
    const prev = book.readings.find((r) => r.meterId === `meter_${label}` && r.period === "2026-10")!;
    const r: ReadingT = {
      id: `rd_${label}_2026-11`,
      meterId: `meter_${label}`,
      period: "2026-11",
      value: prev.value.plus(kwh),
      readOn: readingDateFor("2026-11"),
      kind: "ACTUAL",
      reason: null,
    };
    book.readings.push(r);
  }
}

/** Apply advance credit for every tenant, as the server does after new charges. */
export function applyCredit(book: Book): void {
  const ledger = ledgerOf(book);
  for (const t of book.tenants)
    for (const a of creditApplications(ledger, t.id)) {
      const p = book.payments.find((x) => x.id === a.paymentId)!;
      p.allocations.push({ chargeId: a.chargeId, amount: a.amount, auto: true, createdAt: stamp() });
    }
}

/** Generate a month's electricity bills into the Book. Returns the charges created. */
export function generate(book: Book, k: string): ChargeT[] {
  const m = electricityMonth(book, k, ledgerOf(book));
  const specs = electricityChargesFor(m, book.today);
  if (!specs.length) return [];
  const runId = `run_${k}`;
  book.runs.push({
    id: runId,
    period: k,
    billPeriod: m.billPeriod,
    policyKind: m.policyKind!,
    rate: m.rate!,
    rounding: m.rounding,
    dueOn: m.dueOn,
    createdAt: stamp(),
  });
  const made: ChargeT[] = specs.map((s, i) => {
    const t = book.tenancies.find((x) => x.id === s.tenancyId)!;
    return {
      id: `gen_${k}_${i}`,
      tenancyId: t.id,
      tenantId: t.tenantId,
      unitId: t.unitId,
      kind: "ELECTRICITY",
      period: s.period,
      billPeriod: s.billPeriod,
      amount: s.amount,
      dueOn: s.dueOn,
      issuedOn: s.issuedOn,
      label: s.label,
      units: s.units,
      rate: s.rate,
      estimated: s.estimated,
      reason: null,
      sourceId: runId,
      createdAt: stamp(),
    };
  });
  book.charges.push(...made);
  applyCredit(book);
  return made;
}

export function pay(book: Book, tenantKey: string, amount: number, lines: { chargeId: string; amount: string }[]): PaymentT {
  const p: PaymentT = {
    id: `pay_t_${++n}`,
    tenantId: `tenant_${tenantKey}`,
    amount: D(amount),
    receivedOn: book.today,
    method: "CASH",
    reference: null,
    note: "",
    voided: false,
    voidReason: null,
    allocations: lines.map((l) => ({ chargeId: l.chargeId, amount: D(l.amount), auto: false, createdAt: stamp() })),
    createdAt: stamp(),
  };
  book.payments.push(p);
  return p;
}

export { addMonths };

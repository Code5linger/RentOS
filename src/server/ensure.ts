import "server-only";
// The idempotent month run: rent charges, recurring expenses, and advance credit applied to new
// charges. Safe to run on every page load and from the daily cron; a second run changes nothing.
import { db, type Tx } from "./db";
import { loadBook } from "./book";
import { dec, iso, money, toDate } from "./convert";
import { missingRentCharges } from "@/domain/tenancy";
import { missingRecurringExpenses } from "@/domain/expenses";
import { creditApplications } from "@/domain/allocation";
import { ledgerOf } from "@/domain/ledger";
import { periodOf, todayDhaka } from "@/domain/dates";
import type { Book } from "@/domain/book";

export interface EnsureResult {
  rentCharges: number;
  expenses: number;
  creditApplied: number;
}

let lastRun = { key: "", at: 0 };

export async function ensureMonth(opts: { force?: boolean } = {}): Promise<EnsureResult> {
  // Page loads call this often; skip repeats within a minute unless forced.
  const book = await loadBook();
  const key = `${book.settings.propertyId}|${book.today}`;
  if (!opts.force && lastRun.key === key && Date.now() - lastRun.at < 60_000) return { rentCharges: 0, expenses: 0, creditApplied: 0 };
  const res = await db.$transaction((tx) => ensureWith(tx, book));
  lastRun = { key, at: Date.now() };
  return res;
}

export async function ensureWith(tx: Tx, book: Book): Promise<EnsureResult> {
  const pid = book.settings.propertyId;
  const rent = missingRentCharges(book, periodOf(book.today));
  const created = rent.length
    ? await tx.charge.createMany({
        data: rent.map((s) => ({
          propertyId: pid,
          tenancyId: s.tenancyId,
          kind: s.kind,
          period: s.period,
          billPeriod: s.billPeriod,
          amount: money(s.amount),
          dueOn: toDate(s.dueOn),
          issuedOn: toDate(s.issuedOn),
          label: s.label,
        })),
        skipDuplicates: true,
      })
    : { count: 0 };

  const rec = missingRecurringExpenses(book);
  const exp = rec.length
    ? await tx.expense.createMany({
        data: rec.map((r) => ({
          propertyId: pid,
          categoryId: r.categoryId,
          description: r.description,
          amount: money(r.amount),
          date: toDate(r.date),
          status: r.paid ? "PAID" : "UNPAID",
          paidOn: r.paid ? toDate(r.date) : null,
          dueOn: r.paid ? null : toDate(r.date),
          recurringId: r.recurringId,
          period: r.period,
        })),
        skipDuplicates: true,
      })
    : { count: 0 };

  const credit = created.count ? await applyCreditTx(tx, pid) : 0;
  if (created.count || exp.count)
    await tx.auditLog.create({
      data: {
        propertyId: pid,
        action: "Month opened",
        entity: "Property",
        entityId: pid,
        summary: `${created.count} rent charge${created.count === 1 ? "" : "s"}, ${exp.count} recurring expense${exp.count === 1 ? "" : "s"}${credit ? `, ${credit} credit applications` : ""}`,
      },
    });
  return { rentCharges: created.count, expenses: exp.count, creditApplied: credit };
}

/** Apply every tenant's advance credit to their open charges. Returns rows created. */
export async function applyCreditTx(tx: Tx, propertyId: string, tenantIds?: string[]): Promise<number> {
  const book = await loadBookTx(tx, propertyId);
  const ledger = ledgerOf(book);
  let n = 0;
  for (const t of book.tenants) {
    if (tenantIds && !tenantIds.includes(t.id)) continue;
    const apps = creditApplications(ledger, t.id);
    if (!apps.length) continue;
    await tx.allocation.createMany({
      data: apps.map((a) => ({ paymentId: a.paymentId, chargeId: a.chargeId, amount: money(a.amount), auto: true })),
    });
    n += apps.length;
  }
  return n;
}

/** The charges and payments part of the Book, read inside a transaction. */
async function loadBookTx(tx: Tx, propertyId: string): Promise<Book> {
  const [charges, payments, settings] = await Promise.all([
    tx.charge.findMany({ where: { propertyId }, include: { tenancy: { select: { tenantId: true, unitId: true } } } }),
    tx.payment.findMany({ where: { propertyId }, include: { allocations: true, reversal: true } }),
    tx.property.findUniqueOrThrow({ where: { id: propertyId } }),
  ]);
  const tenantIds = [...new Set([...charges.map((c) => c.tenancy.tenantId), ...payments.map((p) => p.tenantId)])];
  return {
    today: todayDhaka(),
    settings: {
      propertyId,
      name: settings.name,
      address: settings.address,
      rentDueDay: settings.rentDueDay,
      graceDays: settings.graceDays,
      electricityDueDays: settings.electricityDueDays,
      bandPct: dec(settings.breakEvenBandPct),
      payToLine: settings.payToLine,
      mainMeterLabel: settings.mainMeterLabel,
    },
    units: [],
    meters: [],
    tenants: tenantIds.map((id) => ({ id, name: "", phone: "", nid: null, notes: "", preferredMethod: "CASH" })),
    tenancies: [],
    readings: [],
    utilityBills: [],
    policies: [],
    runs: [],
    charges: charges.map((c) => ({
      id: c.id,
      tenancyId: c.tenancyId,
      tenantId: c.tenancy.tenantId,
      unitId: c.tenancy.unitId,
      kind: c.kind,
      period: c.period,
      billPeriod: c.billPeriod,
      amount: dec(c.amount),
      dueOn: iso(c.dueOn),
      issuedOn: iso(c.issuedOn),
      label: c.label,
      units: null,
      rate: null,
      estimated: c.estimated,
      reason: c.reason,
      sourceId: c.sourceId,
      createdAt: c.createdAt.toISOString(),
    })),
    payments: payments.map((x) => ({
      id: x.id,
      tenantId: x.tenantId,
      amount: dec(x.amount),
      receivedOn: iso(x.receivedOn),
      method: x.method,
      reference: x.reference,
      note: x.note,
      voided: !!x.reversal,
      voidReason: x.reversal?.reason ?? null,
      allocations: x.allocations.map((a) => ({ chargeId: a.chargeId, amount: dec(a.amount), auto: a.auto, createdAt: a.createdAt.toISOString() })),
      createdAt: x.createdAt.toISOString(),
    })),
    expenses: [],
    categories: [],
    recurring: [],
  };
}

import "server-only";
// Loads one property's ledgers into a domain Book. One building has a few thousand rows a year,
// so every screen reads the whole Book and the domain layer computes from it.
import { cache } from "react";
import { db } from "./db";
import { dec, decOrNull, iso, isoOrNull } from "./convert";
import type { AuditT, Book } from "@/domain/book";
import { todayDhaka } from "@/domain/dates";
import type { Rounding } from "@/domain/money";

export async function currentPropertyId(): Promise<string> {
  const p = await db.property.findFirst({ orderBy: { createdAt: "asc" }, select: { id: true } });
  if (!p) throw new Error("No property set up. Run `pnpm db:seed` or create one in Settings.");
  return p.id;
}

export async function loadBook(propertyId?: string): Promise<Book> {
  const pid = propertyId ?? (await currentPropertyId());
  const [p, units, meters, tenants, tenancies, readings, bills, policies, runs, charges, payments, expenses, categories, recurring] =
    await Promise.all([
      db.property.findUniqueOrThrow({ where: { id: pid } }),
      db.unit.findMany({ where: { propertyId: pid } }),
      db.meter.findMany({ where: { propertyId: pid } }),
      db.tenant.findMany({ where: { propertyId: pid } }),
      db.tenancy.findMany({ where: { propertyId: pid }, include: { rentTerms: true, deposits: true } }),
      db.meterReading.findMany({ where: { propertyId: pid, supersededById: null } }),
      db.utilityBill.findMany({ where: { propertyId: pid } }),
      db.billingPolicy.findMany({ where: { propertyId: pid } }),
      db.electricityRun.findMany({ where: { propertyId: pid } }),
      db.charge.findMany({ where: { propertyId: pid }, include: { tenancy: { select: { tenantId: true, unitId: true } } } }),
      db.payment.findMany({ where: { propertyId: pid }, include: { allocations: true, reversal: true } }),
      db.expense.findMany({
        where: { propertyId: pid },
        select: {
          id: true, categoryId: true, description: true, amount: true, date: true, status: true, paidOn: true, dueOn: true,
          recurringId: true, period: true, receiptName: true, category: { select: { name: true } }, utilityBill: { select: { period: true } },
        },
      }),
      db.expenseCategory.findMany({ where: { propertyId: pid }, orderBy: { sortOrder: "asc" } }),
      db.recurringExpense.findMany({ where: { propertyId: pid } }),
    ]);

  return {
    today: todayDhaka(),
    settings: {
      propertyId: p.id,
      name: p.name,
      address: p.address,
      rentDueDay: p.rentDueDay,
      graceDays: p.graceDays,
      electricityDueDays: p.electricityDueDays,
      bandPct: dec(p.breakEvenBandPct),
      payToLine: p.payToLine,
      mainMeterLabel: p.mainMeterLabel,
    },
    units: units.map((u) => ({ id: u.id, label: u.label, floor: u.floor, defaultRent: dec(u.defaultRent), sortOrder: u.sortOrder })),
    meters: meters.map((m) => ({
      id: m.id,
      unitId: m.unitId,
      serial: m.serial,
      kind: m.kind,
      installedOn: iso(m.installedOn),
      openingReading: dec(m.openingReading),
      firstPeriod: m.firstPeriod,
      retiredOn: isoOrNull(m.retiredOn),
    })),
    tenants: tenants.map((t) => ({ id: t.id, name: t.name, phone: t.phone, nid: t.nid, notes: t.notes, preferredMethod: t.preferredMethod })),
    tenancies: tenancies.map((t) => ({
      id: t.id,
      tenantId: t.tenantId,
      unitId: t.unitId,
      startDate: iso(t.startDate),
      endDate: isoOrNull(t.endDate),
      leaseEnd: isoOrNull(t.leaseEnd),
      billingFrom: t.billingFrom,
      openingReading: decOrNull(t.openingReading),
      closingReading: decOrNull(t.closingReading),
      rentTerms: t.rentTerms.map((r) => ({ amount: dec(r.amount), effectiveFrom: r.effectiveFrom })),
      deposits: t.deposits.map((d) => ({ kind: d.kind, amount: dec(d.amount), date: iso(d.date), note: d.note })),
    })),
    readings: readings.map((r) => ({
      id: r.id,
      meterId: r.meterId,
      period: r.period,
      value: dec(r.value),
      readOn: iso(r.readOn),
      kind: r.kind,
      reason: r.reason,
    })),
    utilityBills: bills.map((b) => ({
      id: b.id,
      period: b.period,
      total: dec(b.total),
      energy: decOrNull(b.energy),
      demand: decOrNull(b.demand),
      vat: decOrNull(b.vat),
      other: decOrNull(b.other),
      issuedOn: iso(b.issuedOn),
      dueOn: iso(b.dueOn),
      expenseId: b.expenseId,
    })),
    policies: policies.map((x) => ({
      id: x.id,
      kind: x.kind,
      rate: dec(x.rate),
      rounding: x.rounding as Rounding,
      effectiveFrom: x.effectiveFrom,
      createdAt: x.createdAt.toISOString(),
    })),
    runs: runs.map((r) => ({
      id: r.id,
      period: r.period,
      billPeriod: r.billPeriod,
      policyKind: r.policyKind,
      rate: dec(r.rate),
      rounding: r.rounding as Rounding,
      dueOn: iso(r.dueOn),
      createdAt: r.createdAt.toISOString(),
    })),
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
      units: decOrNull(c.units),
      rate: decOrNull(c.rate),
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
    expenses: expenses.map((e) => ({
      id: e.id,
      categoryId: e.categoryId,
      category: e.category.name,
      description: e.description,
      amount: dec(e.amount),
      date: iso(e.date),
      status: e.status,
      paidOn: isoOrNull(e.paidOn),
      dueOn: isoOrNull(e.dueOn),
      recurringId: e.recurringId,
      period: e.period,
      receiptName: e.receiptName,
      utilityPeriod: e.utilityBill?.period ?? null,
    })),
    categories: categories.map((c) => ({ id: c.id, name: c.name, sortOrder: c.sortOrder, archived: c.archived })),
    recurring: recurring.map((r) => ({
      id: r.id,
      categoryId: r.categoryId,
      description: r.description,
      amount: dec(r.amount),
      dayOfMonth: r.dayOfMonth,
      autoPaid: r.autoPaid,
      startPeriod: r.startPeriod,
      endPeriod: r.endPeriod,
    })),
  };
}

/** One Book per request. */
export const getBook = cache(async () => loadBook());

export async function loadAudit(propertyId: string, take = 30): Promise<AuditT[]> {
  const rows = await db.auditLog.findMany({
    where: { propertyId },
    orderBy: { at: "desc" },
    take,
    include: { actor: { select: { name: true } } },
  });
  return rows.map((r) => ({ at: r.at.toISOString(), action: r.action, summary: r.summary, reason: r.reason, actor: r.actor?.name ?? "System" }));
}

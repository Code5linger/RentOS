// Seeds the prototype's sample building, Nirala Bhaban, and an owner login.
// Run on an empty database: `pnpm db:reset` (which seeds) or `pnpm db:seed`.
import { PrismaClient } from "@prisma/client";
import { niralaBhaban } from "../src/sample/nirala";
import { scryptSync, randomBytes } from "node:crypto";

const db = new PrismaClient();
const d = (s: string) => new Date(s + "T00:00:00.000Z");
const m = (v: { toFixed(n: number): string }) => v.toFixed(2);
const r4 = (v: { toFixed(n: number): string }) => v.toFixed(4);

function hashPassword(pw: string): string {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString("base64")}$${scryptSync(pw, salt, 64).toString("base64")}`;
}

async function main() {
  if (await db.property.count()) {
    console.log("Database already has a property; nothing seeded. Use `pnpm db:reset` to start over.");
    return;
  }
  const b = niralaBhaban();
  const pid = b.settings.propertyId;

  await db.property.create({
    data: {
      id: pid,
      name: b.settings.name,
      address: b.settings.address,
      rentDueDay: b.settings.rentDueDay,
      graceDays: b.settings.graceDays,
      electricityDueDays: b.settings.electricityDueDays,
      breakEvenBandPct: b.settings.bandPct.toFixed(2),
      payToLine: b.settings.payToLine,
      mainMeterLabel: b.settings.mainMeterLabel,
    },
  });
  await db.unit.createMany({
    data: b.units.map((u) => ({ id: u.id, propertyId: pid, label: u.label, floor: u.floor, defaultRent: m(u.defaultRent), sortOrder: u.sortOrder })),
  });
  await db.meter.createMany({
    data: b.meters.map((x) => ({
      id: x.id,
      propertyId: pid,
      unitId: x.unitId,
      serial: x.serial,
      kind: x.kind,
      installedOn: d(x.installedOn),
      openingReading: m(x.openingReading),
      firstPeriod: x.firstPeriod,
      retiredOn: x.retiredOn ? d(x.retiredOn) : null,
    })),
  });
  await db.tenant.createMany({
    data: b.tenants.map((t) => ({ id: t.id, propertyId: pid, name: t.name, phone: t.phone, notes: t.notes, preferredMethod: t.preferredMethod })),
  });
  for (const t of b.tenancies) {
    await db.tenancy.create({
      data: {
        id: t.id,
        propertyId: pid,
        tenantId: t.tenantId,
        unitId: t.unitId,
        startDate: d(t.startDate),
        endDate: t.endDate ? d(t.endDate) : null,
        leaseEnd: t.leaseEnd ? d(t.leaseEnd) : null,
        billingFrom: t.billingFrom,
        openingReading: t.openingReading ? m(t.openingReading) : null,
        closingReading: t.closingReading ? m(t.closingReading) : null,
        rentTerms: { create: t.rentTerms.map((r) => ({ amount: m(r.amount), effectiveFrom: r.effectiveFrom })) },
        deposits: { create: t.deposits.map((x) => ({ kind: x.kind, amount: m(x.amount), date: d(x.date), note: x.note })) },
      },
    });
  }
  await db.meterReading.createMany({
    data: b.readings.map((r) => ({
      id: r.id,
      propertyId: pid,
      meterId: r.meterId,
      period: r.period,
      value: m(r.value),
      readOn: d(r.readOn),
      kind: r.kind,
      reason: r.reason,
    })),
  });
  await db.billingPolicy.createMany({
    data: b.policies.map((x) => ({
      id: x.id,
      propertyId: pid,
      kind: x.kind,
      rate: r4(x.rate),
      rounding: x.rounding,
      effectiveFrom: x.effectiveFrom,
      createdAt: new Date(x.createdAt),
    })),
  });
  await db.electricityRun.createMany({
    data: b.runs.map((x) => ({
      id: x.id,
      propertyId: pid,
      period: x.period,
      billPeriod: x.billPeriod,
      policyKind: x.policyKind,
      rate: r4(x.rate),
      rounding: x.rounding,
      dueOn: d(x.dueOn),
      createdAt: new Date(x.createdAt),
    })),
  });
  await db.expenseCategory.createMany({
    data: b.categories.map((c) => ({ id: c.id, propertyId: pid, name: c.name, sortOrder: c.sortOrder })),
  });
  await db.recurringExpense.createMany({
    data: b.recurring.map((r) => ({
      id: r.id,
      propertyId: pid,
      categoryId: r.categoryId,
      description: r.description,
      amount: m(r.amount),
      dayOfMonth: r.dayOfMonth,
      autoPaid: r.autoPaid,
      startPeriod: r.startPeriod,
    })),
  });
  await db.expense.createMany({
    data: b.expenses.map((e) => ({
      id: e.id,
      propertyId: pid,
      categoryId: e.categoryId,
      description: e.description,
      amount: m(e.amount),
      date: d(e.date),
      status: e.status,
      paidOn: e.paidOn ? d(e.paidOn) : null,
      dueOn: e.dueOn ? d(e.dueOn) : null,
      recurringId: e.recurringId,
      period: e.period,
    })),
  });
  await db.utilityBill.createMany({
    data: b.utilityBills.map((u) => ({
      id: u.id,
      propertyId: pid,
      period: u.period,
      total: m(u.total),
      issuedOn: d(u.issuedOn),
      dueOn: d(u.dueOn),
      expenseId: u.expenseId,
    })),
  });
  await db.charge.createMany({
    data: b.charges.map((c) => ({
      id: c.id,
      propertyId: pid,
      tenancyId: c.tenancyId,
      kind: c.kind,
      period: c.period,
      billPeriod: c.billPeriod,
      amount: m(c.amount),
      dueOn: d(c.dueOn),
      issuedOn: d(c.issuedOn),
      label: c.label,
      units: c.units ? m(c.units) : null,
      rate: c.rate ? r4(c.rate) : null,
      rounding: c.kind === "ELECTRICITY" ? "NEAREST_1" : null,
      estimated: c.estimated,
      reason: c.reason,
      sourceId: c.sourceId,
      createdAt: new Date(c.createdAt),
    })),
  });
  await db.payment.createMany({
    data: b.payments.map((p) => ({
      id: p.id,
      propertyId: pid,
      tenantId: p.tenantId,
      amount: m(p.amount),
      receivedOn: d(p.receivedOn),
      method: p.method,
      reference: p.reference,
      note: p.note,
      idempotencyKey: `seed-${p.id}`,
      createdAt: new Date(p.createdAt),
    })),
  });
  // Row by row so the allocation-sum trigger checks each one.
  for (const p of b.payments)
    for (const a of p.allocations)
      await db.allocation.create({ data: { paymentId: p.id, chargeId: a.chargeId, amount: m(a.amount), auto: a.auto, createdAt: new Date(a.createdAt) } });

  const email = process.env.OWNER_EMAIL ?? "owner@rentos.local";
  const password = process.env.OWNER_PASSWORD ?? "rentos-demo";
  const owner = await db.user.create({ data: { name: "Owner", email, passwordHash: hashPassword(password), role: "OWNER" } });
  await db.auditLog.createMany({
    data: b.audit.map((a) => ({ propertyId: pid, actorId: owner.id, action: a.action, entity: "Property", summary: a.summary, at: new Date(a.at) })),
  });

  console.log(`Seeded ${b.settings.name}: ${b.units.length} flats, ${b.tenants.length} tenants, ${b.charges.length} charges, ${b.payments.length} payments.`);
  console.log(`Owner sign-in: ${email} / ${password}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());

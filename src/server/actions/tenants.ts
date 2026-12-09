"use server";
import { z } from "zod";
import { db, type Tx } from "../db";
import { loadBook } from "../book";
import { money, toDate } from "../convert";
import { applyCreditTx, ensureWith } from "../ensure";
import { UserError, audit, run, zDate, zId, zMoney, zPeriod, zReading } from "../action";
import { RECEIVE_METHODS, type Book } from "@/domain/book";
import { D, formatTaka, isPos, min } from "@/domain/money";
import { addDays, addMonths, formatDate, monthLabel, periodOf } from "@/domain/dates";
import { depositHeld, endOfTenancyCredits, latestTenancy, tenantView, vacantUnits, type ChargeSpec } from "@/domain/tenancy";
import { ledgerOf } from "@/domain/ledger";
import { allocateOldestFirst, openLines } from "@/domain/allocation";

const zPhone = z
  .string()
  .trim()
  .transform((s) => s.replace(/\s/g, ""))
  .pipe(z.string().regex(/^(\+?880)?01\d{3}-?\d{6}$/, "Enter an 11-digit phone number starting with 01."));
const zMethod = z.enum(RECEIVE_METHODS as [string, ...string[]]);

async function writeCharges(tx: Tx, book: Book, specs: ChargeSpec[], sourceId: string | null = null) {
  for (const s of specs)
    await tx.charge.create({
      data: {
        propertyId: book.settings.propertyId,
        tenancyId: s.tenancyId,
        kind: s.kind,
        period: s.period,
        billPeriod: s.billPeriod,
        amount: money(s.amount),
        dueOn: toDate(s.dueOn),
        issuedOn: toDate(s.issuedOn),
        label: s.label,
        sourceId,
      },
    });
}

const AddTenant = z.object({
  name: z.string().trim().min(2, "Add the tenant's name.").max(120),
  phone: zPhone,
  nid: z.string().trim().max(40).optional().default(""),
  unitId: zId,
  rent: zMoney("the rent"),
  deposit: zMoney("the deposit"),
  moveIn: zDate,
  openingReading: z.string().optional().default(""),
  leaseEnd: z.string().optional().default(""),
  method: zMethod,
  notes: z.string().trim().max(1000).optional().default(""),
});

export async function addTenant(input: z.input<typeof AddTenant>) {
  return run(async (user) => {
    const f = AddTenant.parse(input);
    const book = await loadBook();
    const unit = book.units.find((u) => u.id === f.unitId);
    if (!unit) throw new UserError("Pick a flat.");
    const taken = book.tenancies.some((t) => t.unitId === unit.id && (!t.endDate || t.endDate >= f.moveIn));
    if (taken) throw new UserError(`Flat ${unit.label} is occupied on ${formatDate(f.moveIn)}. Record the move-out first.`);
    if (!isPos(D(f.rent))) throw new UserError("Rent must be more than zero.");
    const opening = f.openingReading.trim() ? D(f.openingReading.replace(/[,\s]/g, "")) : null;
    const pid = book.settings.propertyId;

    const tenantId = await db.$transaction(async (tx) => {
      const tenant = await tx.tenant.create({
        data: { propertyId: pid, name: f.name, phone: f.phone, nid: f.nid || null, notes: f.notes, preferredMethod: f.method as "CASH" },
      });
      await tx.tenancy.create({
        data: {
          propertyId: pid,
          tenantId: tenant.id,
          unitId: unit.id,
          startDate: toDate(f.moveIn),
          leaseEnd: f.leaseEnd ? toDate(f.leaseEnd) : null,
          billingFrom: periodOf(f.moveIn),
          openingReading: opening ? money(opening) : null,
          rentTerms: { create: { amount: money(f.rent), effectiveFrom: periodOf(f.moveIn) } },
          deposits: isPos(D(f.deposit)) ? { create: { kind: "HELD", amount: money(f.deposit), date: toDate(f.moveIn), note: "Security deposit" } } : undefined,
        },
      });
      await audit(tx, {
        propertyId: pid,
        actor: user,
        action: "Tenant added",
        entity: "Tenant",
        entityId: tenant.id,
        summary: `${f.name} moved into ${unit.label} on ${formatDate(f.moveIn)}; rent ${formatTaka(f.rent)}, deposit ${formatTaka(f.deposit)} held`,
      });
      return tenant.id;
    });
    // Create the first (prorated) rent charge now.
    await db.$transaction(async (tx) => ensureWith(tx, await loadBook()));
    return { data: { tenantId }, message: `${f.name} added to flat ${unit.label}.` };
  });
}

const EditTenant = z.object({
  tenantId: zId,
  name: z.string().trim().min(2, "Add the tenant's name.").max(120),
  phone: zPhone,
  nid: z.string().trim().max(40).optional().default(""),
  method: zMethod,
  notes: z.string().trim().max(1000).optional().default(""),
  leaseEnd: z.string().optional().default(""),
  newRent: z.string().optional().default(""),
  rentFrom: zPeriod.optional(),
});

export async function editTenant(input: z.input<typeof EditTenant>) {
  return run(async (user) => {
    const f = EditTenant.parse(input);
    const book = await loadBook();
    const view = tenantView(book, f.tenantId);
    if (!view) throw new UserError("That tenant was not found.");
    const pid = book.settings.propertyId;
    const now = periodOf(book.today);
    let rentMsg = "";
    await db.$transaction(async (tx) => {
      const before = { ...view.tenant };
      await tx.tenant.update({
        where: { id: f.tenantId },
        data: { name: f.name, phone: f.phone, nid: f.nid || null, notes: f.notes, preferredMethod: f.method as "CASH" },
      });
      await tx.tenancy.update({ where: { id: view.tenancy.id }, data: { leaseEnd: f.leaseEnd ? toDate(f.leaseEnd) : null } });
      await audit(tx, { propertyId: pid, actor: user, action: "Tenant edited", entity: "Tenant", entityId: f.tenantId, summary: `${f.name}: details updated`, before, after: { name: f.name, phone: f.phone, method: f.method, notes: f.notes } });
      const raw = f.newRent.replace(/[,৳\s]/g, "");
      if (raw) {
        const amount = D(raw);
        if (!isPos(amount)) throw new UserError("Rent must be more than zero.");
        const from = f.rentFrom ?? addMonths(now, 1);
        const billed = book.charges.some((c) => c.tenancyId === view.tenancy.id && c.kind === "RENT" && c.period >= from);
        if (billed) throw new UserError(`${monthLabel(from)} rent is already charged. A rent change applies from the next unbilled month.`);
        const current = view.tenancy.rentTerms.filter((r) => r.effectiveFrom <= from).sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom)).at(-1);
        if (!current || !current.amount.eq(amount)) {
          await tx.rentTerm.upsert({
            where: { tenancyId_effectiveFrom: { tenancyId: view.tenancy.id, effectiveFrom: from } },
            create: { tenancyId: view.tenancy.id, amount: money(amount), effectiveFrom: from },
            update: { amount: money(amount) },
          });
          await audit(tx, { propertyId: pid, actor: user, action: "Rent change scheduled", entity: "Tenancy", entityId: view.tenancy.id, summary: `${f.name}: ${formatTaka(current?.amount ?? 0)} → ${formatTaka(amount)} from ${monthLabel(from)}` });
          rentMsg = ` Rent becomes ${formatTaka(amount)} from ${monthLabel(from)}.`;
        }
      }
    });
    return { message: `Saved.${rentMsg}` };
  });
}

const MoveFlat = z.object({
  tenantId: zId,
  unitId: zId,
  date: zDate,
  rent: zMoney("the new rent"),
  closingReading: zReading,
  openingReading: zReading,
});

/** Moving flats ends one tenancy and starts another, so each flat's history stays exact. */
export async function moveFlat(input: z.input<typeof MoveFlat>) {
  return run(async (user) => {
    const f = MoveFlat.parse(input);
    const book = await loadBook();
    const view = tenantView(book, f.tenantId);
    if (!view || !view.active) throw new UserError("Only a current tenant can move flats.");
    const to = vacantUnits(book).find((u) => u.id === f.unitId);
    if (!to) throw new UserError("Pick a vacant flat.");
    if (f.date <= view.tenancy.startDate) throw new UserError("The move date must be after the tenant moved in.");
    const end = addDays(f.date, -1);
    const pid = book.settings.propertyId;
    const held = depositHeld(view.tenancy);
    const credits = endOfTenancyCredits(book, view.tenancy, end);
    await db.$transaction(async (tx) => {
      await tx.tenancy.update({ where: { id: view.tenancy.id }, data: { endDate: toDate(end), closingReading: money(f.closingReading) } });
      await writeCharges(tx, book, credits, "rent-end");
      const next = await tx.tenancy.create({
        data: {
          propertyId: pid,
          tenantId: f.tenantId,
          unitId: to.id,
          startDate: toDate(f.date),
          leaseEnd: view.tenancy.leaseEnd ? toDate(view.tenancy.leaseEnd) : null,
          billingFrom: periodOf(f.date),
          openingReading: money(f.openingReading),
          rentTerms: { create: { amount: money(f.rent), effectiveFrom: periodOf(f.date) } },
        },
      });
      if (isPos(held)) {
        await tx.depositEntry.create({ data: { tenancyId: view.tenancy.id, kind: "REFUNDED", amount: money(held), date: toDate(f.date), note: `Carried to ${to.label}` } });
        await tx.depositEntry.create({ data: { tenancyId: next.id, kind: "HELD", amount: money(held), date: toDate(f.date), note: `Carried from ${view.unit.label}` } });
      }
      await audit(tx, {
        propertyId: pid,
        actor: user,
        action: "Tenant moved",
        entity: "Tenancy",
        entityId: next.id,
        summary: `${view.tenant.name}: ${view.unit.label} → ${to.label} on ${formatDate(f.date)}; rent ${formatTaka(f.rent)}`,
      });
    });
    await db.$transaction(async (tx) => {
      await ensureWith(tx, await loadBook());
      await applyCreditTx(tx, pid, [f.tenantId]);
    });
    return { message: `${view.tenant.name} now in ${to.label}. ${view.unit.label} is vacant.` };
  });
}

const MoveOut = z.object({ tenantId: zId, date: zDate, closingReading: z.string().optional().default("") });

export async function moveOut(input: z.input<typeof MoveOut>) {
  return run(async (user) => {
    const f = MoveOut.parse(input);
    const book = await loadBook();
    const view = tenantView(book, f.tenantId);
    if (!view || !view.active) throw new UserError("That tenant has already moved out.");
    if (f.date < view.tenancy.startDate) throw new UserError("The last day can't be before the move-in date.");
    const closing = f.closingReading.trim() ? money(f.closingReading.replace(/[,\s]/g, "")) : null;
    const credits = endOfTenancyCredits(book, view.tenancy, f.date);
    const pid = book.settings.propertyId;
    await db.$transaction(async (tx) => {
      await tx.tenancy.update({ where: { id: view.tenancy.id }, data: { endDate: toDate(f.date), closingReading: closing } });
      await writeCharges(tx, book, credits, "rent-end");
      await audit(tx, {
        propertyId: pid,
        actor: user,
        action: "Move-out recorded",
        entity: "Tenancy",
        entityId: view.tenancy.id,
        summary: `${view.tenant.name} leaves ${view.unit.label} on ${formatDate(f.date)}${credits.length ? `; ${formatTaka(credits.reduce((s, c) => s.plus(c.amount.neg()), D(0)))} rent credited` : ""}`,
      });
    });
    return {
      message:
        f.date < book.today
          ? `${view.tenant.name} is now a former tenant. History kept.`
          : `Move-out on ${formatDate(f.date)} recorded for ${view.tenant.name}.`,
    };
  });
}

const Settle = z.object({ tenantId: zId, date: zDate });

/** Deduct what is owed from the deposit and refund the rest. Deposits are never income. */
export async function settleDeposit(input: z.input<typeof Settle>) {
  return run(async (user) => {
    const f = Settle.parse(input);
    const book = await loadBook();
    const t = latestTenancy(book, f.tenantId);
    const tenant = book.tenants.find((x) => x.id === f.tenantId);
    if (!t || !tenant) throw new UserError("That tenant was not found.");
    const held = depositHeld(t);
    if (!isPos(held)) throw new UserError("No deposit is held for this tenant.");
    const ledger = ledgerOf(book);
    const owed = ledger.balance(f.tenantId);
    const deduct = isPos(owed) ? min(owed, held) : D(0);
    const refund = held.minus(deduct);
    await db.$transaction(async (tx) => {
      if (isPos(deduct)) {
        const pay = await tx.payment.create({
          data: {
            propertyId: book.settings.propertyId,
            tenantId: f.tenantId,
            amount: money(deduct),
            receivedOn: toDate(f.date),
            method: "DEPOSIT",
            note: `Deducted from security deposit${isPos(refund) ? `; ${formatTaka(refund)} refunded` : ""}.`,
            idempotencyKey: `deposit-${t.id}-${f.date}`,
            createdBy: user.id,
          },
        });
        for (const l of allocateOldestFirst(deduct, openLines(ledger, f.tenantId)).lines)
          await tx.allocation.create({ data: { paymentId: pay.id, chargeId: l.chargeId, amount: money(l.amount) } });
        await tx.depositEntry.create({ data: { tenancyId: t.id, kind: "DEDUCTED", amount: money(deduct), date: toDate(f.date), note: "Applied to what was owed" } });
      }
      if (isPos(refund))
        await tx.depositEntry.create({ data: { tenancyId: t.id, kind: "REFUNDED", amount: money(refund), date: toDate(f.date), note: "Refunded to tenant" } });
      await audit(tx, {
        propertyId: book.settings.propertyId,
        actor: user,
        action: "Deposit settled",
        entity: "Tenancy",
        entityId: t.id,
        summary: `${tenant.name}: ${formatTaka(deduct)} deducted, ${formatTaka(refund)} refunded`,
      });
    });
    return { message: `Deposit settled: ${formatTaka(deduct)} deducted, ${formatTaka(refund)} to refund.` };
  });
}

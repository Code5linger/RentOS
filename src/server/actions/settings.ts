"use server";
import { z } from "zod";
import { db } from "../db";
import { loadBook } from "../book";
import { money, rate4, toDate } from "../convert";
import { UserError, audit, run, zDate, zMoney, zReading } from "../action";
import { hashPassword, verifyPassword } from "../auth";
import { electricityPeriods, metersFor, standingPolicy, POLICY_LABEL } from "@/domain/electricity";
import { D, ROUNDING_LABEL, formatRate, formatTaka, isPos } from "@/domain/money";
import { addMonths, formatDate, monthLabel, periodOf } from "@/domain/dates";

const Property = z.object({
  name: z.string().trim().min(2, "Add the building's name.").max(120),
  address: z.string().trim().max(300),
  rentDueDay: z.coerce.number().int().min(1, "Due day must be 1–28.").max(28, "Due day must be 1–28."),
  graceDays: z.coerce.number().int().min(0).max(60),
  electricityDueDays: z.coerce.number().int().min(1).max(60),
  bandPct: z.coerce.number().min(0).max(50),
  payToLine: z.string().trim().max(200),
  mainMeterLabel: z.string().trim().max(80),
});

export async function saveProperty(input: z.input<typeof Property>) {
  return run(async (user) => {
    const f = Property.parse(input);
    const book = await loadBook();
    const before = await db.property.findUniqueOrThrow({ where: { id: book.settings.propertyId } });
    await db.$transaction(async (tx) => {
      await tx.property.update({
        where: { id: book.settings.propertyId },
        data: {
          name: f.name,
          address: f.address,
          rentDueDay: f.rentDueDay,
          graceDays: f.graceDays,
          electricityDueDays: f.electricityDueDays,
          breakEvenBandPct: f.bandPct.toFixed(2),
          payToLine: f.payToLine,
          mainMeterLabel: f.mainMeterLabel,
        },
      });
      const changed = (Object.keys(f) as (keyof typeof f)[])
        .filter((k) => String(k === "bandPct" ? Number(before.breakEvenBandPct) : (before as Record<string, unknown>)[k]) !== String(f[k]))
        .join(", ");
      if (changed)
        await audit(tx, { propertyId: book.settings.propertyId, actor: user, action: "Settings changed", entity: "Property", summary: `Changed: ${changed}. Applies from the next unbilled month.` });
    });
    return { message: "Saved. Applies from the next unbilled month." };
  });
}

const Policy = z.object({
  kind: z.enum(["FIXED", "ACTUAL"]),
  rate: zMoney("the rate"),
  rounding: z.enum(["NEAREST_1", "NEAREST_5", "UP_1", "NONE"]),
});

/** A new standing policy applies from the first usage month that is not billed yet. */
export async function saveStandingPolicy(input: z.input<typeof Policy>) {
  return run(async (user) => {
    const f = Policy.parse(input);
    if (!isPos(D(f.rate))) throw new UserError("The rate must be more than zero.");
    const book = await loadBook();
    const from = electricityPeriods(book).find((p) => !book.runs.some((r) => r.period === p) && p > (book.runs.map((r) => r.period).sort().at(-1) ?? "")) ?? addMonths(periodOf(book.today), -1);
    const cur = standingPolicy(book.policies, from);
    if (cur && cur.kind === f.kind && cur.rate.eq(D(f.rate)) && cur.rounding === f.rounding) return { message: "No change." };
    await db.$transaction(async (tx) => {
      await tx.billingPolicy.create({ data: { propertyId: book.settings.propertyId, kind: f.kind, rate: rate4(f.rate), rounding: f.rounding, effectiveFrom: from } });
      await audit(tx, {
        propertyId: book.settings.propertyId,
        actor: user,
        action: "Billing rate changed",
        entity: "BillingPolicy",
        summary: `${cur ? `${POLICY_LABEL[cur.kind]} ${formatRate(cur.rate)}` : "None"} → ${POLICY_LABEL[f.kind]} ${f.kind === "FIXED" ? formatRate(D(f.rate)) : ""} (${ROUNDING_LABEL[f.rounding]}), from ${monthLabel(from)} usage`,
      });
    });
    return { message: `Saved. Applies from ${monthLabel(from)} usage; bills already generated keep their rate.` };
  });
}

const Flat = z.object({
  unitId: z.string().optional().default(""),
  label: z.string().trim().min(1, "Give the flat a label, like 6A.").max(12),
  floor: z.coerce.number().int().min(0).max(200),
  defaultRent: zMoney("the listed rent"),
  meterSerial: z.string().trim().max(40).optional().default(""),
  openingReading: z.string().optional().default(""),
});

/** Add a flat (with its sub-meter) or change a flat's label, floor or listed rent. */
export async function saveFlat(input: z.input<typeof Flat>) {
  return run(async (user) => {
    const f = Flat.parse(input);
    const book = await loadBook();
    const pid = book.settings.propertyId;
    if (book.units.some((u) => u.label.toLowerCase() === f.label.toLowerCase() && u.id !== f.unitId)) throw new UserError(`There is already a flat ${f.label}.`);
    await db.$transaction(async (tx) => {
      if (f.unitId) {
        const u = book.units.find((x) => x.id === f.unitId);
        if (!u) throw new UserError("That flat was not found.");
        await tx.unit.update({ where: { id: u.id }, data: { label: f.label, floor: f.floor, defaultRent: money(f.defaultRent) } });
        await audit(tx, { propertyId: pid, actor: user, action: "Flat changed", entity: "Unit", entityId: u.id, summary: `${u.label}: floor ${f.floor}, listed rent ${formatTaka(u.defaultRent)} → ${formatTaka(f.defaultRent)}` });
      } else {
        const u = await tx.unit.create({ data: { propertyId: pid, label: f.label, floor: f.floor, defaultRent: money(f.defaultRent), sortOrder: book.units.length } });
        if (f.meterSerial) {
          const opening = f.openingReading.replace(/[,\s]/g, "") || "0";
          const first = addMonths(periodOf(book.today), 0);
          await tx.meter.create({
            data: { propertyId: pid, unitId: u.id, serial: f.meterSerial, kind: "SUB", installedOn: toDate(book.today), openingReading: money(opening), firstPeriod: first },
          });
        }
        await audit(tx, { propertyId: pid, actor: user, action: "Flat added", entity: "Unit", entityId: u.id, summary: `${f.label}, floor ${f.floor}, listed at ${formatTaka(f.defaultRent)}` });
      }
    });
    return { message: f.unitId ? "Flat saved." : `Flat ${f.label} added.` };
  });
}

const ReplaceMeter = z.object({
  unitId: z.string(),
  date: zDate,
  finalReading: zReading,
  serial: z.string().trim().min(1, "Enter the new meter's serial number.").max(40),
  openingReading: zReading,
});

/** Meter replacement = final reading on the old meter + a new meter with its opening reading. */
export async function replaceMeter(input: z.input<typeof ReplaceMeter>) {
  return run(async (user) => {
    const f = ReplaceMeter.parse(input);
    const book = await loadBook();
    const unitId = f.unitId || null;
    const k = periodOf(f.date);
    if (book.runs.some((r) => r.period === k)) throw new UserError(`${monthLabel(k)} is already billed. Use a date in an unbilled month.`);
    const old = metersFor(book, unitId, k).at(-1);
    if (!old) throw new UserError("No current meter found.");
    const pid = book.settings.propertyId;
    await db.$transaction(async (tx) => {
      await tx.meter.update({ where: { id: old.id }, data: { retiredOn: toDate(f.date) } });
      const prev = await tx.meterReading.findFirst({ where: { meterId: old.id, period: k, supersededById: null } });
      if (prev) await tx.meterReading.delete({ where: { id: prev.id } });
      await tx.meterReading.create({ data: { propertyId: pid, meterId: old.id, period: k, value: money(f.finalReading), readOn: toDate(f.date), kind: "ACTUAL", reason: "Final reading at meter replacement" } });
      await tx.meter.create({
        data: { propertyId: pid, unitId, serial: f.serial, kind: unitId ? "SUB" : "MAIN", installedOn: toDate(f.date), openingReading: money(f.openingReading), firstPeriod: k },
      });
      const label = unitId ? book.units.find((u) => u.id === unitId)?.label : "Main meter";
      await audit(tx, { propertyId: pid, actor: user, action: "Meter replaced", entity: "Meter", entityId: old.id, summary: `${label}: ${old.serial} → ${f.serial} on ${formatDate(f.date)} (final ${f.finalReading}, new opening ${f.openingReading})` });
    });
    return { message: "Meter replaced. Units this month add up across both meters." };
  });
}

const Category = z.object({ id: z.string().optional().default(""), name: z.string().trim().min(2, "Name the category.").max(60), archived: z.boolean().optional().default(false) });

export async function saveCategory(input: z.input<typeof Category>) {
  return run(async (user) => {
    const f = Category.parse(input);
    const book = await loadBook();
    const pid = book.settings.propertyId;
    if (book.categories.some((c) => c.name.toLowerCase() === f.name.toLowerCase() && c.id !== f.id)) throw new UserError(`There is already a ${f.name} category.`);
    await db.$transaction(async (tx) => {
      if (f.id) {
        const c = book.categories.find((x) => x.id === f.id);
        if (!c) throw new UserError("Category not found.");
        if (c.name === "Electricity" && (f.name !== c.name || f.archived)) throw new UserError("Electricity is used by the utility bill and can't be renamed or hidden.");
        await tx.expenseCategory.update({ where: { id: c.id }, data: { name: f.name, archived: f.archived } });
        await audit(tx, { propertyId: pid, actor: user, action: "Category changed", entity: "ExpenseCategory", entityId: c.id, summary: `${c.name}${c.name !== f.name ? ` → ${f.name}` : ""}${f.archived ? " (hidden)" : ""}` });
      } else {
        await tx.expenseCategory.create({ data: { propertyId: pid, name: f.name, sortOrder: book.categories.length } });
        await audit(tx, { propertyId: pid, actor: user, action: "Category added", entity: "ExpenseCategory", summary: f.name });
      }
    });
    return { message: "Saved." };
  });
}

const Password = z.object({ current: z.string().min(1), next: z.string().min(10, "Use at least 10 characters.") });

export async function changePassword(input: z.input<typeof Password>) {
  return run(async (user) => {
    const f = Password.parse(input);
    const u = await db.user.findUniqueOrThrow({ where: { id: user.id } });
    if (!(await verifyPassword(f.current, u.passwordHash))) throw new UserError("The current password is wrong.");
    await db.user.update({ where: { id: u.id }, data: { passwordHash: await hashPassword(f.next) } });
    await db.session.deleteMany({ where: { userId: u.id } });
    return { message: "Password changed. Sign in again on your other devices." };
  });
}


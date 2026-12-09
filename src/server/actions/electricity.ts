"use server";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { db, type Tx } from "../db";
import { loadBook } from "../book";
import { money, rate4, toDate } from "../convert";
import { applyCreditTx } from "../ensure";
import { UserError, audit, run, zDate, zId, zMoney, zPeriod, zReading } from "../action";
import type { Book, MeterT } from "@/domain/book";
import { ledgerOf } from "@/domain/ledger";
import {
  correctionAmount,
  electricityChargesFor,
  electricityMonth,
  estimateReading,
  metersFor,
  readingDateFor,
  standingPolicy,
  POLICY_LABEL,
} from "@/domain/electricity";
import { D, formatNumber, formatRate, formatSignedTaka, formatTaka, isPos } from "@/domain/money";
import { addDays, formatDate, monthLabel, periodOf } from "@/domain/dates";

const locked = (book: Book, k: string) => book.runs.some((r) => r.period === k);

/** The meter a reading is typed for: the flat's current meter in that period. */
function currentMeter(book: Book, unitId: string | null, k: string): MeterT {
  const m = metersFor(book, unitId, k).at(-1);
  if (!m) throw new UserError("No meter is set up for that flat in this month. Add one in Settings.");
  return m;
}

/** Replace a period's active reading (before billing). The old row is kept as superseded. */
async function putReading(tx: Tx, book: Book, meter: MeterT, k: string, value: string, kind: "ACTUAL" | "ESTIMATED", reason: string | null) {
  const prev = await tx.meterReading.findFirst({ where: { meterId: meter.id, period: k, supersededById: null } });
  const id = randomUUID();
  // Retire the old reading first so the "one active reading per meter and month" index holds.
  if (prev) await tx.meterReading.update({ where: { id: prev.id }, data: { supersededById: id } });
  const r = await tx.meterReading.create({
    data: { id, propertyId: book.settings.propertyId, meterId: meter.id, period: k, value, readOn: toDate(readingDateFor(k)), kind, reason },
  });
  return { reading: r, previous: prev };
}

const SaveReading = z.object({ unitId: zId.nullable(), period: zPeriod, value: z.string() });

/** Save one typed reading. An empty value clears it. */
export async function saveReading(input: z.input<typeof SaveReading>) {
  return run(async (user) => {
    const f = SaveReading.parse(input);
    const book = await loadBook();
    if (locked(book, f.period)) throw new UserError("Bills for this month are generated, so readings are locked. Use Correct instead.");
    if (f.period >= periodOf(book.today)) throw new UserError(`${monthLabel(f.period)} is not over yet.`);
    const meter = currentMeter(book, f.unitId, f.period);
    const label = f.unitId ? book.units.find((u) => u.id === f.unitId)?.label ?? "" : "Main meter";
    const raw = f.value.replace(/[,\s]/g, "");
    await db.$transaction(async (tx) => {
      if (!raw) {
        const prev = await tx.meterReading.findFirst({ where: { meterId: meter.id, period: f.period, supersededById: null } });
        if (prev) {
          await tx.meterReading.delete({ where: { id: prev.id } });
          await audit(tx, { propertyId: book.settings.propertyId, actor: user, action: "Reading cleared", entity: "MeterReading", summary: `${label} ${monthLabel(f.period)} reading cleared (was ${formatNumber(prev.value.toString())})` });
        }
        return;
      }
      const value = zReading.parse(raw);
      const { previous } = await putReading(tx, book, meter, f.period, value, "ACTUAL", null);
      if (!previous || !D(previous.value.toString()).eq(D(value)) || previous.kind !== "ACTUAL")
        await audit(tx, {
          propertyId: book.settings.propertyId,
          actor: user,
          action: "Reading entered",
          entity: "MeterReading",
          summary: `${label} ${monthLabel(f.period)}: ${formatNumber(value)}${previous ? ` (was ${formatNumber(previous.value.toString())})` : ""}`,
        });
    });
    return {};
  });
}

const Estimate = z.object({ unitId: zId, period: zPeriod });

/** A missing reading takes the 3-month average, clearly marked as an estimate. */
export async function applyEstimate(input: z.input<typeof Estimate>) {
  return run(async (user) => {
    const f = Estimate.parse(input);
    const book = await loadBook();
    if (locked(book, f.period)) throw new UserError("This month is already billed.");
    const row = electricityMonth(book, f.period, ledgerOf(book)).rows.find((r) => r.unit.id === f.unitId);
    if (!row || !row.avg || !row.prev) throw new UserError("Not enough history to estimate this flat.");
    const est = estimateReading(row.prev, row.avg);
    const meter = currentMeter(book, f.unitId, f.period);
    await db.$transaction(async (tx) => {
      await putReading(tx, book, meter, f.period, money(est), "ESTIMATED", "Estimated from the 3-month average");
      await audit(tx, { propertyId: book.settings.propertyId, actor: user, action: "Reading estimated", entity: "MeterReading", summary: `${row.unit.label} ${monthLabel(f.period)}: estimated ${formatNumber(row.avg!)} kWh from its 3-month average` });
    });
    return { message: `${row.unit.label}: estimated ${formatNumber(row.avg)} kWh from its 3-month average.` };
  });
}

/** Keep the value but mark it as an actual reading (it was checked). */
export async function markActual(input: z.input<typeof Estimate>) {
  return run(async (user) => {
    const f = Estimate.parse(input);
    const book = await loadBook();
    if (locked(book, f.period)) throw new UserError("This month is already billed.");
    const meter = currentMeter(book, f.unitId, f.period);
    const r = book.readings.find((x) => x.meterId === meter.id && x.period === f.period);
    if (!r) throw new UserError("There is no reading to mark.");
    await db.$transaction(async (tx) => {
      await putReading(tx, book, meter, f.period, money(r.value), "ACTUAL", "Confirmed as actual");
      await audit(tx, { propertyId: book.settings.propertyId, actor: user, action: "Reading confirmed", entity: "MeterReading", summary: `${book.units.find((u) => u.id === f.unitId)?.label} ${monthLabel(f.period)} marked as an actual reading` });
    });
    return {};
  });
}

const Bill = z.object({
  period: zPeriod,
  mainReading: zReading,
  total: zMoney("the bill total"),
  energy: z.string().optional().default(""),
  demand: z.string().optional().default(""),
  vat: z.string().optional().default(""),
  other: z.string().optional().default(""),
  issuedOn: zDate,
  dueOn: zDate,
});

/** Main meter reading + utility bill. The bill becomes an unpaid Electricity expense. */
export async function saveUtilityBill(input: z.input<typeof Bill>) {
  return run(async (user) => {
    const f = Bill.parse(input);
    const book = await loadBook();
    if (!isPos(D(f.total))) throw new UserError("The bill total must be more than zero.");
    const main = currentMeter(book, null, f.period);
    const opt = (s: string) => (s.replace(/[,৳\s]/g, "") ? money(s.replace(/[,৳\s]/g, "")) : null);
    const pid = book.settings.propertyId;
    const cat = await db.expenseCategory.upsert({
      where: { propertyId_name: { propertyId: pid, name: "Electricity" } },
      create: { propertyId: pid, name: "Electricity", sortOrder: 0 },
      update: {},
    });
    await db.$transaction(async (tx) => {
      if (!locked(book, f.period)) {
        const cur = book.readings.find((r) => r.meterId === main.id && r.period === f.period);
        if (!cur || !cur.value.eq(D(f.mainReading))) await putReading(tx, book, main, f.period, f.mainReading, "ACTUAL", null);
      }
      const existing = await tx.utilityBill.findUnique({ where: { propertyId_period: { propertyId: pid, period: f.period } }, include: { expense: true } });
      const description = `Main meter bill, ${monthLabel(f.period)} usage`;
      if (existing?.expense?.status === "PAID" && !D(existing.total.toString()).eq(D(f.total)))
        throw new UserError("This bill is already marked paid on Expenses, so its total can't change here.");
      const expense = existing?.expense
        ? await tx.expense.update({ where: { id: existing.expense.id }, data: { amount: money(f.total), date: toDate(f.issuedOn), dueOn: toDate(f.dueOn) } })
        : await tx.expense.create({
            data: { propertyId: pid, categoryId: cat.id, description, amount: money(f.total), date: toDate(f.issuedOn), status: "UNPAID", dueOn: toDate(f.dueOn) },
          });
      const data = {
        total: money(f.total),
        energy: opt(f.energy),
        demand: opt(f.demand),
        vat: opt(f.vat),
        other: opt(f.other),
        issuedOn: toDate(f.issuedOn),
        dueOn: toDate(f.dueOn),
        expenseId: expense.id,
      };
      if (existing) await tx.utilityBill.update({ where: { id: existing.id }, data });
      else await tx.utilityBill.create({ data: { propertyId: pid, period: f.period, ...data } });
      await audit(tx, {
        propertyId: pid,
        actor: user,
        action: existing ? "Utility bill changed" : "Utility bill entered",
        entity: "UtilityBill",
        summary: `${monthLabel(f.period)} main meter bill ${formatTaka(f.total)}, due ${formatDate(f.dueOn)}${existing ? ` (was ${formatTaka(existing.total.toString())})` : ""}`,
      });
    });
    return { message: `${monthLabel(f.period)} bill saved and added to Expenses as unpaid.` };
  });
}

const MonthPolicy = z.object({
  period: zPeriod,
  kind: z.enum(["FIXED", "ACTUAL", "CUSTOM"]),
  rate: z.string().optional().default(""),
});

/** Pick the billing policy for an unbilled month. Standing choices apply from this month on. */
export async function setMonthPolicy(input: z.input<typeof MonthPolicy>) {
  return run(async (user) => {
    const f = MonthPolicy.parse(input);
    const book = await loadBook();
    if (locked(book, f.period)) throw new UserError("This month is already billed.");
    const pid = book.settings.propertyId;
    const standing = standingPolicy(book.policies, f.period);
    await db.$transaction(async (tx) => {
      // A one-month rate is replaced, never stacked: drop this month's custom rate first.
      await tx.billingPolicy.deleteMany({ where: { propertyId: pid, kind: "CUSTOM", effectiveFrom: f.period } });
      if (f.kind === "CUSTOM") {
        const rate = zMoney("the rate").parse(f.rate);
        if (!isPos(D(rate))) throw new UserError("The rate must be more than zero.");
        await tx.billingPolicy.create({ data: { propertyId: pid, kind: "CUSTOM", rate: rate4(rate), rounding: standing?.rounding ?? "NEAREST_1", effectiveFrom: f.period } });
      } else if (!standing || standing.kind !== f.kind) {
        await tx.billingPolicy.create({
          data: { propertyId: pid, kind: f.kind, rate: rate4(standing?.rate ?? D(12)), rounding: standing?.rounding ?? "NEAREST_1", effectiveFrom: f.period },
        });
      }
      await audit(tx, {
        propertyId: pid,
        actor: user,
        action: "Billing policy changed",
        entity: "BillingPolicy",
        summary: `${monthLabel(f.period)}: ${POLICY_LABEL[f.kind]}${f.kind === "CUSTOM" ? ` at ${formatRate(D(f.rate.replace(/[,৳\s]/g, "") || 0))}` : ""}`,
      });
    });
    return {};
  });
}

const Gen = z.object({ period: zPeriod });

/** One run per month: a charge per tenancy, rate/policy/rounding frozen, credit applied. */
export async function generateBills(input: z.input<typeof Gen>) {
  return run(async (user) => {
    const f = Gen.parse(input);
    const book = await loadBook();
    if (locked(book, f.period)) return { message: "Bills for this month already exist. Nothing was created." };
    const m = electricityMonth(book, f.period, ledgerOf(book));
    if (!m.canGenerate) throw new UserError(m.whyNot);
    const specs = electricityChargesFor(m, book.today);
    const pid = book.settings.propertyId;
    const total = specs.reduce((s, c) => s.plus(c.amount), D(0));
    await db.$transaction(async (tx) => {
      const runRow = await tx.electricityRun.create({
        data: {
          propertyId: pid,
          period: f.period,
          billPeriod: m.billPeriod,
          policyKind: m.policyKind!,
          rate: rate4(m.rate!),
          rounding: m.rounding,
          dueOn: toDate(m.dueOn),
          createdBy: user.id,
        },
      });
      for (const s of specs)
        await tx.charge.create({
          data: {
            propertyId: pid,
            tenancyId: s.tenancyId,
            kind: "ELECTRICITY",
            period: s.period,
            billPeriod: s.billPeriod,
            amount: money(s.amount),
            dueOn: toDate(s.dueOn),
            issuedOn: toDate(s.issuedOn),
            label: s.label,
            units: money(s.units),
            rate: rate4(s.rate),
            rounding: s.rounding,
            estimated: s.estimated,
            sourceId: runRow.id,
          },
        });
      await applyCreditTx(tx, pid);
      await audit(tx, {
        propertyId: pid,
        actor: user,
        action: "Electricity bills generated",
        entity: "ElectricityRun",
        entityId: runRow.id,
        summary: `${monthLabel(f.period)} usage · ${specs.length} tenants · ${formatTaka(total)} at ${formatRate(m.rate!)}/unit (${POLICY_LABEL[m.policyKind!]})`,
      });
    });
    return { message: `${specs.length} electricity bills created, ${formatTaka(total)} in total. Added to ${monthLabel(m.billPeriod)} statements.` };
  });
}

const Correct = z.object({ unitId: zId, period: zPeriod, value: zReading, reason: z.string().trim().min(3, "Give a reason for the correction.").max(300) });

/** After billing: the corrected reading supersedes the old one and the difference becomes an adjustment. */
export async function correctReading(input: z.input<typeof Correct>) {
  return run(async (user) => {
    const f = Correct.parse(input);
    const book = await loadBook();
    const runRow = book.runs.find((r) => r.period === f.period);
    if (!runRow) throw new UserError("This month isn't billed yet; just change the reading.");
    const m = electricityMonth(book, f.period, ledgerOf(book));
    const row = m.rows.find((r) => r.unit.id === f.unitId);
    if (!row || row.cur === null || row.prev === null) throw new UserError("There is no reading to correct.");
    const value = D(f.value);
    if (value.lt(row.prev)) throw new UserError("The corrected reading is lower than the previous one.");
    const occupant = row.occupants.at(-1);
    if (!occupant) throw new UserError("Nobody was billed for this flat in that month.");
    const { units, amount } = correctionAmount(row.cur, value, runRow.rate, runRow.rounding);
    if (units.isZero()) return { message: "Same reading; nothing changed." };
    const meter = currentMeter(book, f.unitId, f.period);
    const tenant = book.tenants.find((t) => t.id === occupant.tenantId)!;
    const pid = book.settings.propertyId;
    const now = periodOf(book.today);
    await db.$transaction(async (tx) => {
      await putReading(tx, book, meter, f.period, money(value), "ACTUAL", f.reason);
      if (!amount.isZero())
        await tx.charge.create({
          data: {
            propertyId: pid,
            tenancyId: occupant.id,
            kind: "ADJUSTMENT",
            period: f.period,
            billPeriod: now,
            amount: money(amount),
            dueOn: toDate(addDays(book.today, book.settings.electricityDueDays)),
            issuedOn: toDate(book.today),
            label: `Electricity correction · ${monthLabel(f.period)} usage`,
            units: money(units),
            rate: rate4(runRow.rate),
            rounding: runRow.rounding,
            reason: `${formatNumber(row.cur!)} → ${formatNumber(value)}: ${f.reason}`,
            sourceId: runRow.id,
          },
        });
      await applyCreditTx(tx, pid, [tenant.id]);
      await audit(tx, {
        propertyId: pid,
        actor: user,
        action: "Reading corrected",
        entity: "MeterReading",
        summary: `${row.unit.label} ${monthLabel(f.period)}: ${formatNumber(row.cur!)} → ${formatNumber(value)}; adjustment ${formatSignedTaka(amount)} for ${tenant.name}`,
        reason: f.reason,
      });
    });
    return { message: `Correction saved: ${formatSignedTaka(amount)} on ${tenant.name}'s next statement.` };
  });
}

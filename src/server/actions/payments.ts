"use server";
import { z } from "zod";
import { db } from "../db";
import { loadBook } from "../book";
import { money, toDate } from "../convert";
import { applyCreditTx } from "../ensure";
import { NeedsConfirm, UserError, audit, run, zDate, zId, zMoney } from "../action";
import { ledgerOf } from "@/domain/ledger";
import {
  allocateOldestFirst,
  duplicateReference,
  openLines,
  sameDaySameAmount,
  validateAllocation,
  type AllocationLine,
} from "@/domain/allocation";
import { D, formatTaka, isNeg, isPos } from "@/domain/money";
import { formatDate } from "@/domain/dates";
import { METHOD_LABEL, RECEIVE_METHODS } from "@/domain/book";
import { tenantView } from "@/domain/tenancy";

const RecordPayment = z.object({
  tenantId: zId,
  amount: zMoney("the amount"),
  receivedOn: zDate,
  method: z.enum(RECEIVE_METHODS as [string, ...string[]]),
  reference: z.string().trim().max(80).optional().default(""),
  note: z.string().trim().max(500).optional().default(""),
  manual: z.array(z.object({ chargeId: zId, amount: zMoney("each amount") })).nullable().optional(),
  idempotencyKey: z.string().min(8).max(100),
  confirmDuplicate: z.boolean().optional().default(false),
});

export async function recordPayment(input: z.input<typeof RecordPayment>) {
  return run(async (user) => {
    const f = RecordPayment.parse(input);
    const book = await loadBook();
    const view = tenantView(book, f.tenantId);
    if (!view) throw new UserError("That tenant was not found.");
    const amount = D(f.amount);
    if (!isPos(amount)) throw new UserError("Enter the amount you received.");
    if (f.receivedOn > book.today) throw new UserError("The date can't be in the future.");

    // Idempotency: a resubmitted form returns the first result and writes nothing.
    const again = await db.payment.findUnique({ where: { idempotencyKey: f.idempotencyKey } });
    if (again) return { message: `${formatTaka(again.amount.toString())} was already recorded.` };

    const dupRef = duplicateReference(book.payments, f.reference);
    if (dupRef) {
      const who = book.tenants.find((t) => t.id === dupRef.tenantId)?.name ?? "another tenant";
      throw new UserError(`Reference ${f.reference} was already recorded on ${formatDate(dupRef.receivedOn)} for ${who}. The same money can't be counted twice.`);
    }
    if (!f.confirmDuplicate && sameDaySameAmount(book.payments, f.tenantId, amount, f.receivedOn))
      throw new NeedsConfirm(`${formatTaka(amount)} from ${view.tenant.name} is already recorded for ${formatDate(f.receivedOn)}. Record it again only if this is a second payment.`);

    const ledger = ledgerOf(book);
    const open = openLines(ledger, f.tenantId);
    let lines: AllocationLine[];
    if (f.manual) {
      lines = f.manual.map((l) => ({ chargeId: l.chargeId, amount: D(l.amount) })).filter((l) => isPos(l.amount));
      const errs = validateAllocation(amount, lines, open);
      if (errs.length) throw new UserError(errs.join(" "));
    } else lines = allocateOldestFirst(amount, open).lines;

    const p = await db.$transaction(async (tx) => {
      const pay = await tx.payment.create({
        data: {
          propertyId: book.settings.propertyId,
          tenantId: f.tenantId,
          amount: money(amount),
          receivedOn: toDate(f.receivedOn),
          method: f.method as "CASH",
          reference: f.reference || null,
          note: f.note,
          idempotencyKey: f.idempotencyKey,
          createdBy: user.id,
        },
      });
      for (const l of lines) await tx.allocation.create({ data: { paymentId: pay.id, chargeId: l.chargeId, amount: money(l.amount) } });
      await audit(tx, {
        propertyId: book.settings.propertyId,
        actor: user,
        action: "Payment recorded",
        entity: "Payment",
        entityId: pay.id,
        summary: `${formatTaka(amount)} from ${view.tenant.name} (${view.unit.label}) by ${METHOD_LABEL[f.method as "CASH"]}${f.reference ? ` · ${f.reference}` : ""}`,
        after: { amount: amount.toFixed(2), lines: lines.map((l) => ({ chargeId: l.chargeId, amount: l.amount.toFixed(2) })) },
      });
      return pay;
    });

    const after = ledgerOf(await loadBook()).balance(f.tenantId);
    return {
      data: { paymentId: p.id },
      message: `${formatTaka(amount)} recorded for ${view.tenant.name}. ${isPos(after) ? formatTaka(after) + " still owed." : isNeg(after) ? formatTaka(after.neg()) + " held as advance." : "All settled."}`,
    };
  });
}

const VoidPayment = z.object({ paymentId: zId, reason: z.string().trim().min(3, "Give a reason for voiding.").max(300) });

/** A mistaken payment is voided by a reversal row with a reason. The original row stays. */
export async function voidPayment(input: z.input<typeof VoidPayment>) {
  return run(async (user) => {
    const f = VoidPayment.parse(input);
    const book = await loadBook();
    const p = book.payments.find((x) => x.id === f.paymentId);
    if (!p) throw new UserError("That payment was not found.");
    if (p.voided) throw new UserError("That payment is already voided.");
    if (p.method === "DEPOSIT") throw new UserError("Deposit deductions are settled with the deposit, not voided here.");
    const t = book.tenants.find((x) => x.id === p.tenantId)!;
    await db.$transaction(async (tx) => {
      await tx.paymentReversal.create({ data: { paymentId: p.id, reason: f.reason, createdBy: user.id } });
      await audit(tx, {
        propertyId: book.settings.propertyId,
        actor: user,
        action: "Payment voided",
        entity: "Payment",
        entityId: p.id,
        summary: `${formatTaka(p.amount)} from ${t.name} on ${formatDate(p.receivedOn)} voided`,
        reason: f.reason,
      });
      // Other advance credit the tenant holds may now settle the charges this payment covered.
      await applyCreditTx(tx, book.settings.propertyId, [p.tenantId]);
    });
    return { message: `Payment voided. ${t.name}'s balance is updated.` };
  });
}

"use server";
import { z } from "zod";
import { db } from "../db";
import { loadBook } from "../book";
import { money, toDate } from "../convert";
import { UserError, audit, run, zDate, zId, zMoney } from "../action";
import { formatTaka, D, isPos } from "@/domain/money";
import { addDays, formatDate, periodOf } from "@/domain/dates";

const MAX_RECEIPT = 5 * 1024 * 1024;

/** Add an expense. FormData so a receipt photo or PDF can come along. */
export async function addExpense(form: FormData) {
  return run(async (user) => {
    const f = z
      .object({
        amount: zMoney("the amount"),
        date: zDate,
        categoryId: zId,
        status: z.enum(["PAID", "UNPAID"]),
        description: z.string().trim().min(2, "Add a description.").max(200),
        recurring: z.string().optional(),
        dueOn: z.string().optional(),
      })
      .parse(Object.fromEntries([...form.entries()].filter(([, v]) => typeof v === "string")));
    if (!isPos(D(f.amount))) throw new UserError("The amount must be more than zero.");
    const book = await loadBook();
    const cat = book.categories.find((c) => c.id === f.categoryId);
    if (!cat) throw new UserError("Pick a category.");
    const file = form.get("receipt");
    let receipt: { name: string; type: string; bytes: Uint8Array<ArrayBuffer> } | null = null;
    if (file instanceof File && file.size > 0) {
      if (file.size > MAX_RECEIPT) throw new UserError("The receipt is larger than 5 MB. Take a smaller photo.");
      if (!/^(image\/|application\/pdf)/.test(file.type)) throw new UserError("A receipt must be a photo or a PDF.");
      receipt = { name: file.name, type: file.type, bytes: new Uint8Array(await file.arrayBuffer()) };
    }
    const pid = book.settings.propertyId;
    const period = periodOf(f.date);
    const day = Number(f.date.slice(8, 10));
    await db.$transaction(async (tx) => {
      const rule =
        f.recurring === "on"
          ? await tx.recurringExpense.create({
              data: {
                propertyId: pid,
                categoryId: cat.id,
                description: f.description,
                amount: money(f.amount),
                dayOfMonth: Math.min(day, 28),
                autoPaid: f.status === "PAID",
                startPeriod: period,
              },
            })
          : null;
      const e = await tx.expense.create({
        data: {
          propertyId: pid,
          categoryId: cat.id,
          description: f.description,
          amount: money(f.amount),
          date: toDate(f.date),
          status: f.status,
          paidOn: f.status === "PAID" ? toDate(f.date) : null,
          dueOn: f.status === "UNPAID" ? toDate(f.dueOn && /^\d{4}-\d{2}-\d{2}$/.test(f.dueOn) ? f.dueOn : addDays(f.date, 14)) : null,
          recurringId: rule?.id ?? null,
          period: rule ? period : null,
          receiptName: receipt?.name ?? null,
          receiptType: receipt?.type ?? null,
          receipt: receipt?.bytes ?? null,
        },
      });
      await audit(tx, {
        propertyId: pid,
        actor: user,
        action: "Expense added",
        entity: "Expense",
        entityId: e.id,
        summary: `${f.description} · ${cat.name} · ${formatTaka(f.amount)}${rule ? " · repeats monthly" : ""}`,
      });
    });
    return { message: `Expense of ${formatTaka(f.amount)} added.` };
  });
}

const MarkPaid = z.object({ expenseId: zId, paidOn: zDate });

export async function markExpensePaid(input: z.input<typeof MarkPaid>) {
  return run(async (user) => {
    const f = MarkPaid.parse(input);
    const book = await loadBook();
    const e = book.expenses.find((x) => x.id === f.expenseId);
    if (!e) throw new UserError("That expense was not found.");
    if (e.status === "PAID") return { message: "Already marked paid." };
    if (f.paidOn > book.today) throw new UserError("The paid date can't be in the future.");
    await db.$transaction(async (tx) => {
      await tx.expense.update({ where: { id: e.id }, data: { status: "PAID", paidOn: toDate(f.paidOn) } });
      await audit(tx, { propertyId: book.settings.propertyId, actor: user, action: "Expense paid", entity: "Expense", entityId: e.id, summary: `${e.description} · ${formatTaka(e.amount)} paid ${formatDate(f.paidOn)}` });
    });
    return { message: `Marked paid: ${e.description}.` };
  });
}

const StopRule = z.object({ recurringId: zId });

/** Stop a recurring expense from next month on. Past months stay. */
export async function stopRecurring(input: z.input<typeof StopRule>) {
  return run(async (user) => {
    const f = StopRule.parse(input);
    const book = await loadBook();
    const r = book.recurring.find((x) => x.id === f.recurringId);
    if (!r) throw new UserError("That recurring expense was not found.");
    const end = periodOf(book.today);
    await db.$transaction(async (tx) => {
      await tx.recurringExpense.update({ where: { id: r.id }, data: { endPeriod: end } });
      await audit(tx, { propertyId: book.settings.propertyId, actor: user, action: "Recurring expense stopped", entity: "RecurringExpense", entityId: r.id, summary: `${r.description} · ${formatTaka(r.amount)} a month, stopped after this month` });
    });
    return { message: `${r.description} will not repeat after this month.` };
  });
}

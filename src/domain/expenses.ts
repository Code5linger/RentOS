// Recurring expenses: created once per month, on their day, by the idempotent month run.
import type { Book, RecurringT } from "./book";
import { dueDateIn, periodOf, periodsBetween, type ISODate, type Period } from "./dates";
import type { Decimal } from "./money";

export interface RecurringSpec {
  recurringId: string;
  categoryId: string;
  description: string;
  amount: Decimal;
  date: ISODate;
  period: Period;
  paid: boolean;
}

/** Recurring expenses whose date has arrived and that do not exist yet. */
export function missingRecurringExpenses(book: Book, rules: RecurringT[] = book.recurring): RecurringSpec[] {
  const have = new Set(book.expenses.filter((e) => e.recurringId).map((e) => `${e.recurringId}|${e.period}`));
  const now = periodOf(book.today);
  const out: RecurringSpec[] = [];
  for (const r of rules) {
    const to = r.endPeriod && r.endPeriod < now ? r.endPeriod : now;
    if (r.startPeriod > to) continue;
    for (const p of periodsBetween(r.startPeriod, to)) {
      const date = dueDateIn(p, r.dayOfMonth);
      if (date > book.today || have.has(`${r.id}|${p}`)) continue;
      out.push({ recurringId: r.id, categoryId: r.categoryId, description: r.description, amount: r.amount, date, period: p, paid: r.autoPaid });
    }
  }
  return out;
}

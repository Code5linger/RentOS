import Link from "next/link";
import { getBook } from "@/server/book";
import { expenseSummary } from "@/domain/statements";
import { formatTaka } from "@/domain/money";
import { addMonths, formatDate, formatDayMonth, isPeriod, monthLabel, monthShort, periodOf } from "@/domain/dates";
import { Head, SegLinks } from "@/components/ui";
import { AddExpenseButton, MarkPaidButton, StopRecurringButton } from "@/components/ExpenseForms";

export const metadata = { title: "Expenses" };

export default async function ExpensesPage({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const sp = await searchParams;
  const book = await getBook();
  const P = periodOf(book.today);
  const m = sp.m && isPeriod(sp.m) ? sp.m : P;
  const s = expenseSummary(book, m);
  const mx = Math.max(1, ...s.byCategory.map((x) => x.amount.toNumber()));
  const chips = Array.from({ length: 6 }, (_, i) => addMonths(P, i - 5));
  const cats = book.categories.filter((c) => !c.archived && c.name !== "Electricity");
  const rules = book.recurring.filter((r) => !r.endPeriod || r.endPeriod >= P);

  return (
    <>
      <Head title="Expenses" sub="What the building costs. The utility bill comes in from Electricity, so it is entered once.">
        <SegLinks current={m} items={chips.map((k) => ({ key: k, href: `/expenses?m=${k}`, label: monthShort(k) }))} />
        <AddExpenseButton categories={cats} today={book.today} />
      </Head>
      <section className="kpis top" style={{ marginBottom: 16 }}>
        <div className="kpi">
          <div className="l">Total, {monthLabel(m)}</div>
          <div className="v">{formatTaka(s.total)}</div>
          <div className="s">{s.expenses.length} entries</div>
        </div>
        <div className="kpi">
          <div className="l">Paid</div>
          <div className="v">{formatTaka(s.paid)}</div>
          <div className="s">cash already out</div>
        </div>
        <div className="kpi">
          <div className="l">Not paid yet</div>
          <div className={`v ${s.unpaid.isPos() ? "warn" : ""}`}>{formatTaka(s.unpaid)}</div>
          <div className="s">{s.expenses.filter((e) => e.status === "UNPAID").length} bills</div>
        </div>
      </section>
      <div className="g2r">
        <section className="card">
          <div className="scroll">
            <table className="stack">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Expense</th>
                  <th>Status</th>
                  <th className="num">Amount</th>
                </tr>
              </thead>
              <tbody>
                {s.expenses.map((e) => (
                  <tr key={e.id}>
                    <td className="tn">{formatDate(e.date)}</td>
                    <td>
                      <div>{e.description}</div>
                      <div className="small muted">
                        {e.category}
                        {e.recurringId ? " · repeats monthly" : ""}
                        {e.utilityPeriod ? (
                          <>
                            {" · "}
                            <Link href={`/electricity?m=${e.utilityPeriod}`}>from Electricity</Link>
                          </>
                        ) : null}
                        {e.receiptName ? (
                          <>
                            {" · "}
                            <a href={`/api/receipts/${e.id}`} target="_blank" rel="noreferrer">
                              receipt
                            </a>
                          </>
                        ) : null}
                      </div>
                    </td>
                    <td>
                      {e.status === "PAID" ? (
                        <span className="pill ok">Paid {e.paidOn ? formatDayMonth(e.paidOn) : ""}</span>
                      ) : (
                        <span className="row">
                          <span className={`pill ${e.dueOn && e.dueOn < book.today ? "bad" : "warn"}`}>Due {e.dueOn ? formatDayMonth(e.dueOn) : "—"}</span>
                          <MarkPaidButton expenseId={e.id} today={book.today} />
                        </span>
                      )}
                    </td>
                    <td className="num b">{formatTaka(e.amount)}</td>
                  </tr>
                ))}
                {!s.expenses.length ? (
                  <tr>
                    <td colSpan={4} className="empty">
                      No expenses recorded for this month.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </section>
        <div className="v">
          <section className="card pad">
            <h3>By category</h3>
            <div className="bars">
              {s.byCategory.map((x) => (
                <div className="br" key={x.category}>
                  <span>{x.category}</span>
                  <span className="tr">
                    <i style={{ width: `${(x.amount.toNumber() / mx) * 100}%`, ["--c" as string]: x.category === "Electricity" ? "var(--acc)" : "var(--ink)" }} />
                  </span>
                  <span className="tn">{formatTaka(x.amount)}</span>
                </div>
              ))}
            </div>
            <p className="hint">Electricity is {s.electricityShare.times(100).toFixed(0)}% of this month&apos;s costs.</p>
          </section>
          <section className="card">
            <div className="ch">
              <h2>Repeats every month</h2>
            </div>
            {rules.length ? (
              rules.map((r) => (
                <div className="task" style={{ cursor: "default" }} key={r.id}>
                  <span className="dot" />
                  <span>
                    <span className="t">{r.description}</span>
                    <br />
                    <span className="m">
                      {formatTaka(r.amount)} on day {r.dayOfMonth} · {book.categories.find((c) => c.id === r.categoryId)?.name}
                      {r.autoPaid ? " · recorded as paid" : ""}
                      {r.endPeriod ? ` · ends after ${monthLabel(r.endPeriod)}` : ""}
                    </span>
                  </span>
                  <span style={{ marginLeft: "auto" }}>{r.endPeriod ? null : <StopRecurringButton recurringId={r.id} />}</span>
                </div>
              ))
            ) : (
              <div className="empty">Tick &ldquo;Repeats every month&rdquo; when adding an expense.</div>
            )}
          </section>
        </div>
      </div>
    </>
  );
}

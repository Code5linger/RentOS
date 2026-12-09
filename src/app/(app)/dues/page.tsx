import Link from "next/link";
import { getBook } from "@/server/book";
import { payTenants } from "@/server/views";
import { ledgerOf } from "@/domain/ledger";
import { flatMonths, monthLine, STATUS_ORDER, appliedText, methodText } from "@/domain/statements";
import { formatTaka, isNeg, isPos, sum, max, ZERO } from "@/domain/money";
import { addMonths, formatDate, formatDayMonth, isPeriod, monthName, monthShort, periodOf } from "@/domain/dates";
import { Head, SegLinks, StatusPill } from "@/components/ui";
import { PayButton } from "@/components/RecordPayment";
import { RowLink } from "@/components/client";

export const metadata = { title: "Rent & dues" };

export default async function DuesPage({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const sp = await searchParams;
  const book = await getBook();
  const ledger = ledgerOf(book);
  const P = periodOf(book.today);
  const m = sp.m === "all" || (sp.m && isPeriod(sp.m)) ? sp.m : P;
  const pay = payTenants(book, ledger);
  const rows = flatMonths(book, ledger, P).sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || a.view.unit.sortOrder - b.view.unit.sortOrder);
  const received = ledger.livePayments.filter((p) => p.receivedOn.startsWith(P) && p.method !== "DEPOSIT");
  const stillDue = sum(rows, (r) => max(ZERO, sum(ledger.chargesOf(r.view.tenant.id), (c) => ledger.open(c))));
  const overdue = sum(rows, (r) => sum(r.overdue, (c) => ledger.open(c)));
  const advance = sum(rows, (r) => ledger.credit(r.view.tenant.id));
  const months = [P, addMonths(P, -1), addMonths(P, -2), addMonths(P, -3)];
  const payments = book.payments
    .filter((p) => m === "all" || p.receivedOn.startsWith(m!))
    .sort((a, b) => b.receivedOn.localeCompare(a.receivedOn) || b.createdAt.localeCompare(a.createdAt));

  return (
    <>
      <Head title="Rent & dues" sub="Who paid, when, how, and what's left. Anything unpaid carries into next month by itself.">
        <PayButton tenants={pay} today={book.today} />
      </Head>
      <div className="kpis top">
        <div className="kpi">
          <div className="l">Received in {monthName(P)}</div>
          <div className="v">{formatTaka(sum(received, (p) => p.amount))}</div>
          <div className="s">
            {received.length} payment{received.length === 1 ? "" : "s"}
          </div>
        </div>
        <div className="kpi">
          <div className="l">Still due</div>
          <div className="v bad">{formatTaka(stillDue)}</div>
          <div className="s">{rows.filter((r) => isPos(r.balance)).length} flats with money left to pay</div>
        </div>
        <div className="kpi">
          <div className="l">Overdue</div>
          <div className={`v ${isPos(overdue) ? "bad" : ""}`}>{formatTaka(overdue)}</div>
          <div className="s">past the due date</div>
        </div>
        <div className="kpi">
          <div className="l">Advance held</div>
          <div className="v">{formatTaka(advance)}</div>
          <div className="s">used for the next charges automatically</div>
        </div>
      </div>

      <div className="fcards">
        {rows.map((x) => {
          const pays = ledger.livePayments.filter((p) => p.tenantId === x.view.tenant.id && p.receivedOn.startsWith(P)).sort((a, b) => a.receivedOn.localeCompare(b.receivedOn));
          const billed = x.rent.plus(x.electricity).plus(max(ZERO, x.carriedOver));
          const earlier = [addMonths(P, -1), addMonths(P, -2)].map((M) => monthLine(ledger, x.view.tenant.id, M)).filter(Boolean);
          return (
            <article className="card fc" key={x.view.tenant.id}>
              <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
                <div>
                  <Link className="fct" href={`/tenants/${x.view.tenant.id}`}>
                    Flat {x.view.unit.label}
                  </Link>
                  <div className="muted">{x.view.tenant.name}</div>
                </div>
                <StatusPill status={x.status} />
              </div>
              <div className="bl">
                <span className="tn">Billed {formatTaka(billed)}</span>
                <b className={`tn ${x.status === "overdue" ? "bad" : ""}`}>
                  {isNeg(x.balance) ? `${formatTaka(x.balance.neg())} ahead` : isPos(x.balance) ? `Left ${formatTaka(x.balance)}` : "Nothing left"}
                </b>
              </div>
              <div className="lab">Payments this month</div>
              {pays.length ? (
                pays.map((p) => (
                  <div className="pr" key={p.id}>
                    <span>
                      {formatDayMonth(p.receivedOn)} · {methodText(p)}
                    </span>
                    <b className="tn">{formatTaka(p.amount)}</b>
                  </div>
                ))
              ) : (
                <div className={isPos(x.balance) ? "bad" : "muted"}>Nothing received yet</div>
              )}
              {earlier.length ? (
                <>
                  <div className="lab">Earlier months</div>
                  {earlier.map((l) => (
                    <div className="small" style={{ color: "var(--mid)" }} key={l}>
                      {l}
                    </div>
                  ))}
                </>
              ) : null}
              {isPos(x.balance) ? (
                <div style={{ marginTop: "auto" }}>
                  <PayButton tenants={pay} today={book.today} tenantId={x.view.tenant.id} label={`Record payment of ${formatTaka(x.balance)}`} className="btn out full" />
                </div>
              ) : null}
            </article>
          );
        })}
      </div>

      <section className="card" style={{ marginTop: 16 }}>
        <div className="ch">
          <h2>Every payment received</h2>
          <SegLinks
            current={m!}
            items={[...months.map((k) => ({ key: k, href: `/dues?m=${k}`, label: monthShort(k) })), { key: "all", href: "/dues?m=all", label: "All" }]}
          />
        </div>
        <div className="scroll">
          <table className="stack">
            <thead>
              <tr>
                <th>Date</th>
                <th>Tenant</th>
                <th>Method</th>
                <th>Applied to</th>
                <th className="num">Amount</th>
              </tr>
            </thead>
            <tbody>
              {payments.map((p) => {
                const t = book.tenants.find((x) => x.id === p.tenantId)!;
                const flat = book.units.find((u) => u.id === book.tenancies.find((x) => x.tenantId === t.id)?.unitId)?.label ?? "";
                const u = ledger.unallocated(p);
                return (
                  <RowLink key={p.id} href={`/tenants/${t.id}`} className={`link ${p.voided ? "void" : ""}`}>
                    <td className="tn">{formatDate(p.receivedOn)}</td>
                    <td>
                      {t.name} <span className="muted small">{flat}</span>
                    </td>
                    <td>
                      {methodText(p)}
                      <div className="small muted tn">{p.reference}</div>
                    </td>
                    <td className="small">
                      {p.voided ? <span className="keep bad">Voided: {p.voidReason}</span> : appliedText(book, p)}
                      {isPos(u) ? <div className="ok">{formatTaka(u)} held as advance</div> : null}
                    </td>
                    <td className="num b">{formatTaka(p.amount)}</td>
                  </RowLink>
                );
              })}
              {!payments.length ? (
                <tr>
                  <td colSpan={5} className="empty">
                    No payments in this month yet.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

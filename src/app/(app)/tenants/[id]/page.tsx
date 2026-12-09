import { notFound } from "next/navigation";
import { getBook } from "@/server/book";
import { lastReading, payTenants, vacantFlats } from "@/server/views";
import { ledgerOf, ledgerRows, type Ledger, type LedgerRow } from "@/domain/ledger";
import { depositHeld, rentNow, tenantView } from "@/domain/tenancy";
import { usageOf, electricityPeriods } from "@/domain/electricity";
import { formatNumber, formatRate, formatTaka, isNeg, isPos, sum } from "@/domain/money";
import { addMonths, daysBetween, durationSince, formatDate, formatDayMonth, monthLabel, monthShort, ordinal, periodOf, overlapsPeriod } from "@/domain/dates";
import { METHOD_LABEL, type Book } from "@/domain/book";
import { appliedText } from "@/domain/statements";
import { Head, StatusPill } from "@/components/ui";
import { PayButton } from "@/components/RecordPayment";
import { TenantActions } from "@/components/TenantForms";
import { VoidPaymentButton } from "@/components/VoidPayment";

export default async function TenantPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const book = await getBook();
  const v = tenantView(book, id);
  if (!v) notFound();
  const ledger = ledgerOf(book);
  const P = periodOf(book.today);
  const s = ledger.status(id, P, v.active);
  const b = ledger.balance(id);
  const od = ledger.overdue(id);
  const L = ledgerRows(book, id);
  const rent = rentNow(v.tenancy, P);
  const held = depositHeld(v.tenancy);
  const allDeposits = book.tenancies.filter((t) => t.tenantId === id).flatMap((t) => t.deposits);
  const stays = book.tenancies.filter((t) => t.tenantId === id).sort((a, b) => a.startDate.localeCompare(b.startDate));
  const firstStart = stays[0]!.startDate;
  const periods = electricityPeriods(book).slice(-6);
  const usage = periods.map((k) => ({ k, u: usageOf(book, v.unit.id, k).units, mine: overlapsPeriod(k, v.tenancy.startDate, v.tenancy.endDate) }));
  const mx = Math.max(1, ...usage.map((x) => x.u?.toNumber() ?? 0));
  const meter = book.meters.filter((m) => m.unitId === v.unit.id && !m.retiredOn).at(-1);
  const nextFrom = rent.next?.from ?? nextUnbilled(book, v.tenancy.id, P);
  const editable = {
    id,
    name: v.tenant.name,
    phone: v.tenant.phone,
    nid: v.tenant.nid ?? "",
    method: v.tenant.preferredMethod,
    notes: v.tenant.notes,
    leaseEnd: v.tenancy.leaseEnd ?? "",
    rent: rent.current.toFixed(2),
    nextRent: rent.next?.amount.toFixed(2) ?? "",
    nextFrom,
    flat: v.unit.label,
    balance: b.toFixed(2),
    deposit: held.toFixed(2),
  };

  return (
    <>
      <Head
        back={{ href: "/tenants", label: "Tenants" }}
        title={v.tenant.name}
        sub={
          <>
            Flat {v.unit.label} · floor {v.unit.floor} · <StatusPill status={s} />
          </>
        }
      >
        <TenantActions t={editable} flats={vacantFlats(book)} today={book.today} closingDefault={lastReading(book, v.unit.id)} active={v.active} canSettle={!v.active && isPos(held)} />
        {v.active ? <PayButton tenants={payTenants(book, ledger)} today={book.today} tenantId={id} /> : null}
      </Head>

      <section className="kpis top" style={{ marginBottom: 16 }}>
        <div className="kpi">
          <div className="l">Balance</div>
          <div className={`v ${od.length ? "bad" : isNeg(b) ? "ok" : ""}`}>{isNeg(b) ? `${formatTaka(b.neg())} credit` : formatTaka(b)}</div>
          <div className="s">{od.length ? `${formatTaka(sum(od, (c) => ledger.open(c)))} overdue` : isPos(b) ? "nothing overdue" : isNeg(b) ? "paid ahead" : "all settled"}</div>
        </div>
        <div className="kpi">
          <div className="l">Monthly rent</div>
          <div className="v">{formatTaka(rent.current)}</div>
          <div className="s">{rent.next ? `${formatTaka(rent.next.amount)} from ${monthLabel(rent.next.from)}` : `due on the ${ordinal(book.settings.rentDueDay)}`}</div>
        </div>
        <div className="kpi">
          <div className="l">Security deposit</div>
          <div className="v">{formatTaka(held)}</div>
          <div className="s">{v.active ? "held, not income" : isPos(held) ? "still held · settle it" : "settled at move-out"}</div>
        </div>
        <div className="kpi">
          <div className="l">{v.active ? "Tenant since" : "Stayed"}</div>
          <div className="v">{formatDate(firstStart)}</div>
          <div className="s">{v.tenancy.endDate ? `to ${formatDate(v.tenancy.endDate)}` : durationSince(firstStart, book.today)}</div>
        </div>
      </section>

      <div className="g2r">
        <section className="card">
          <div className="ch">
            <h2>Ledger</h2>
            <p>Newest first · running balance</p>
          </div>
          <div className="scroll">
            <table className="stack">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Entry</th>
                  <th className="num">Charge</th>
                  <th className="num">Paid</th>
                  <th className="num">Balance</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {L.rows
                  .slice()
                  .reverse()
                  .map((r, i) => (
                    <Row key={i} r={r} book={book} ledger={ledger} />
                  ))}
                {!L.rows.length ? (
                  <tr>
                    <td colSpan={6} className="empty">
                      Nothing charged yet.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </section>
        <div className="v">
          <section className="card pad">
            <h3>Details</h3>
            <dl className="kv l">
              <dt>Phone</dt>
              <dd className="tn">
                <a href={`tel:${v.tenant.phone.replace(/-/g, "")}`}>{v.tenant.phone}</a>
              </dd>
              <dt>Flat</dt>
              <dd>
                {v.unit.label}, floor {v.unit.floor}
              </dd>
              {meter ? (
                <>
                  <dt>Meter</dt>
                  <dd className="tn">{meter.serial}</dd>
                </>
              ) : null}
              <dt>Moved in</dt>
              <dd>{formatDate(firstStart)}</dd>
              {v.tenancy.leaseEnd ? (
                <>
                  <dt>Lease ends</dt>
                  <dd>{formatDate(v.tenancy.leaseEnd)}</dd>
                </>
              ) : null}
              {v.tenancy.endDate ? (
                <>
                  <dt>{v.active ? "Moving out" : "Moved out"}</dt>
                  <dd>{formatDate(v.tenancy.endDate)}</dd>
                </>
              ) : null}
              <dt>Pays by</dt>
              <dd>{METHOD_LABEL[v.tenant.preferredMethod]}</dd>
              {v.tenant.nid ? (
                <>
                  <dt>NID</dt>
                  <dd className="tn">{v.tenant.nid}</dd>
                </>
              ) : null}
            </dl>
            {v.tenant.notes ? <p className="small muted" style={{ margin: "14px 0 0" }}>{v.tenant.notes}</p> : null}
            {stays.length > 1 ? (
              <p className="small muted" style={{ margin: "10px 0 0" }}>
                Flats:{" "}
                {stays
                  .map((t) => `${book.units.find((u) => u.id === t.unitId)?.label} from ${formatDate(t.startDate)}`)
                  .join(", ")}
              </p>
            ) : null}
          </section>
          <section className="card pad">
            <h3>Electricity, flat {v.unit.label}</h3>
            <div className="ubars">
              {usage.map((x, i) => (
                <div key={x.k} className={i === usage.length - 1 ? "last" : ""} title={`${monthLabel(x.k)}: ${x.u === null ? "no reading" : formatNumber(x.u) + " kWh"}`}>
                  <span className="tn">{x.u === null ? "—" : formatNumber(x.u)}</span>
                  <i style={{ height: x.u ? Math.max(3, (x.u.toNumber() / mx) * 56) : 2, opacity: x.mine ? 1 : 0.35 }} />
                  <span>{monthShort(x.k)}</span>
                </div>
              ))}
            </div>
            <p className="hint">kWh per month. Faded bars are months outside this tenancy.</p>
          </section>
          <section className="card pad">
            <h3>Deposit</h3>
            <dl className="kv">
              {allDeposits.map((d, i) => (
                <div key={i} style={{ display: "contents" }}>
                  <dt>
                    {formatDate(d.date)} · {d.kind === "HELD" ? "Held" : d.kind === "DEDUCTED" ? "Deducted" : "Refunded"}
                    {d.note ? <span className="faint small"> · {d.note}</span> : null}
                  </dt>
                  <dd>{d.kind === "HELD" ? formatTaka(d.amount) : formatTaka(d.amount.neg())}</dd>
                </div>
              ))}
            </dl>
          </section>
        </div>
      </div>
    </>
  );
}

function nextUnbilled(book: Book, tenancyId: string, P: string) {
  const last = book.charges
    .filter((c) => c.tenancyId === tenancyId && c.kind === "RENT")
    .map((c) => c.period)
    .sort()
    .at(-1);
  return last && last >= P ? addMonths(last, 1) : addMonths(P, 1);
}

function Row({ r, book, ledger }: { r: LedgerRow; book: Book; ledger: Ledger }) {
  if (r.charge) {
    const c = r.charge;
    const o = ledger.open(c);
    const isCredit = c.amount.isNeg();
    let st;
    if (isCredit) st = <span className="pill ok">Credit</span>;
    else if (!isPos(o)) st = <span className="pill ok">Paid</span>;
    else if (ledger.isOverdue(c))
      st = (
        <span className="pill bad">
          Overdue {daysBetween(c.dueOn, book.today)}d · {formatTaka(o)} left
        </span>
      );
    else if (isPos(ledger.paid(c)))
      st = (
        <span className="pill warn">
          {formatTaka(o)} left · due {formatDayMonth(c.dueOn)}
        </span>
      );
    else st = <span className="pill">Due {formatDayMonth(c.dueOn)}</span>;
    const det =
      c.kind === "ELECTRICITY" && c.units && c.rate
        ? `${formatNumber(c.units)} kWh × ${formatRate(c.rate)}${c.estimated ? " · estimated reading" : ""}`
        : c.reason ?? "";
    return (
      <tr>
        <td className="tn">{formatDate(r.date)}</td>
        <td>
          <div>{c.label}</div>
          {det ? <div className="small muted">{det}</div> : null}
        </td>
        <td className="num">{formatTaka(c.amount)}</td>
        <td className="num"></td>
        <td className="num">{formatTaka(r.balance)}</td>
        <td>{st}</td>
      </tr>
    );
  }
  const p = r.payment!;
  const applied = appliedText(book, p);
  const u = ledger.unallocated(p);
  return (
    <tr className={p.voided ? "void" : ""}>
      <td className="tn">{formatDate(r.date)}</td>
      <td>
        <div>
          Payment · {p.method === "DEPOSIT" ? "from security deposit" : METHOD_LABEL[p.method]}
          {p.reference ? <span className="muted small"> {p.reference}</span> : null}
        </div>
        <div className="small muted">
          {p.voided ? (
            <span className="keep bad">Voided: {p.voidReason}</span>
          ) : (
            <>
              {applied ? `Applied to ${applied}` : ""}
              {isPos(u) ? `${applied ? " · " : ""}${formatTaka(u)} held as advance` : ""}
              {p.note ? ` · ${p.note}` : ""}
            </>
          )}
        </div>
      </td>
      <td className="num"></td>
      <td className="num ok">{formatTaka(p.amount)}</td>
      <td className="num">{formatTaka(r.balance)}</td>
      <td>
        {!p.voided && p.method !== "DEPOSIT" ? (
          <VoidPaymentButton paymentId={p.id} summary={`${formatTaka(p.amount)} on ${formatDate(p.receivedOn)}`} />
        ) : null}
      </td>
    </tr>
  );
}


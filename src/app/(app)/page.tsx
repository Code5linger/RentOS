import Link from "next/link";
import { getBook } from "@/server/book";
import { payTenants } from "@/server/views";
import { ledgerOf, STATUS_LABEL, type FlatStatus } from "@/domain/ledger";
import { overview, dueText } from "@/domain/statements";
import { defaultElectricityPeriod } from "@/domain/electricity";
import { D, formatBalance, formatNumber, formatRate, formatTaka, isNeg, isPos, sum } from "@/domain/money";
import { daysBetween, monthLabel, monthName, monthShort } from "@/domain/dates";
import { Head, STATUS_COLOR, StatusPill, Faint } from "@/components/ui";
import { Icon } from "@/components/icons";
import { PayButton } from "@/components/RecordPayment";
import { RowLink } from "@/components/client";
import { ElectricityCard } from "@/components/ElectricityCard";

export const metadata = { title: "Overview" };

export default async function OverviewPage() {
  const book = await getBook();
  const ledger = ledgerOf(book);
  const o = overview(book, ledger, defaultElectricityPeriod(book));
  const pay = payTenants(book, ledger);
  const em = o.em;
  const M = monthName(o.period);
  const dd = daysBetween(book.today, o.dueDate);
  const pct = o.expectedRent.isPos() ? o.collectedRent.div(o.expectedRent).times(100).toFixed(0) : "0";
  const lose = em.recon ? em.recon.rateEffect.isNeg() : false;
  const occupiedThen = em.rows.filter((r) => r.occupants.length).length;
  const net = o.moneyIn.minus(o.paidOut);
  const cnt = (s: FlatStatus) => o.flats.filter((f) => f.status === s).length;
  const fill = (s: FlatStatus) =>
    s === "paid"
      ? "color-mix(in srgb,var(--ok) 26%,var(--panel))"
      : s === "partial"
        ? "color-mix(in srgb,var(--warn) 24%,var(--panel))"
        : "color-mix(in srgb,var(--bad) 20%,var(--panel))";
  const GROUPS: [FlatStatus, string][] = [
    ["overdue", "Overdue"],
    ["partial", "Partly paid"],
    ["unpaid", "Not paid yet"],
    ["paid", "Paid"],
  ];

  return (
    <>
      <Head
        title="This month at a glance"
        sub={`${book.settings.name} · ${o.flats.length} of ${book.units.length} flats occupied · ${M} rent ${dueText(dd, o.dueDate)}`}
      >
        <Link className="btn" href={`/electricity?m=${em.period}`}>
          <Icon name="electricity" />
          Enter readings
        </Link>
        <PayButton tenants={pay} today={book.today} />
      </Head>

      <div className="kpis top">
        <div className="kpi">
          <div className="l">Rent collected</div>
          <div className="v">{formatTaka(o.collectedRent)}</div>
          <div className="s">
            of {formatTaka(o.expectedRent)} expected for {M} · {pct}%
          </div>
        </div>
        <div className="kpi">
          <div className="l">Rent still due</div>
          <div className="v bad">{formatTaka(o.rentOutstanding)}</div>
          <div className="s">{isPos(o.rentCarried) ? `incl. ${formatTaka(o.rentCarried)} carried over from earlier months` : "nothing carried over"}</div>
        </div>
        <div className="kpi">
          <div className="l">Electricity: you charge vs it costs you</div>
          <div className="v">
            {em.rate ? formatRate(em.rate) : "—"} <span className="vs">vs {em.recon ? formatRate(em.recon.costPerUnit) : "—"}/unit</span>
          </div>
          {em.recon ? (
            <div className={`s b ${lose ? "bad" : "ok"}`}>
              {lose ? `Losing ${formatTaka(em.recon.rateEffect.neg())} on tenant units` : `Covering cost, ${formatTaka(em.recon.rateEffect)} extra on tenant units`}
            </div>
          ) : null}
          <div className="s">
            {o.elecChargesThisMonth
              ? `Billed ${formatTaka(o.elecBilledThisMonth)} · collected ${formatTaka(o.elecCollectedThisMonth)}`
              : `${monthName(em.period)} not billed yet · ${em.billableCount} of ${occupiedThen} readings in`}
            {isPos(o.elecOpenEarlier) ? ` · ${formatTaka(o.elecOpenEarlier)} open from earlier` : ""}
          </div>
        </div>
        <div className="kpi">
          <div className="l">Expenses, {M}</div>
          <div className="v">{formatTaka(o.expenseTotal)}</div>
          <div className="s">{formatTaka(o.expenseUnpaid)} not paid yet</div>
        </div>
        <div className="kpi">
          <div className="l">Net so far</div>
          <div className={`v ${isNeg(net) ? "bad" : ""}`}>{formatTaka(net)}</div>
          <div className="s">
            {formatTaka(o.moneyIn)} in − {formatTaka(o.paidOut)} paid out
            {isPos(o.advanceHeld) ? ` · ${formatTaka(o.advanceHeld)} advance held aside` : ""}
          </div>
        </div>
      </div>

      <section className="card" style={{ marginTop: 16 }}>
        <div className="ch">
          <h2>Every flat, {M}</h2>
          <p>Balance = rent + electricity + carried over − paid</p>
        </div>
        <div className="pad" style={{ paddingBottom: 8 }}>
          <div className="roll" role="list" aria-label="Rent roll by flat">
            {o.flats.map((f) => {
              const rent = f.rent.isPos() ? f.rent : D(1);
              const p = f.rentPaid.div(rent).times(100).toFixed(0);
              return (
                <Link
                  role="listitem"
                  key={f.view.tenant.id}
                  href={`/tenants/${f.view.tenant.id}`}
                  className="seg"
                  style={{ ["--w" as string]: rent.toNumber(), ["--p" as string]: `${p}%`, ["--c" as string]: fill(f.status), ["--s" as string]: STATUS_COLOR[f.status] }}
                  title={`${f.view.unit.label} · ${f.view.tenant.name} · ${STATUS_LABEL[f.status]} · rent paid ${formatTaka(f.rentPaid)} of ${formatTaka(f.rent)}`}
                >
                  <i />
                  <b>{f.view.unit.label}</b>
                  <small>{f.rentPaid.gte(f.rent) ? "Paid" : formatTaka(f.rent.minus(f.rentPaid))}</small>
                </Link>
              );
            })}
            {o.vacant.map((v) => (
              <Link
                role="listitem"
                key={v.label}
                href="/tenants?view=building"
                className="seg vac"
                style={{ ["--w" as string]: v.rent.toNumber(), ["--p" as string]: "0%", ["--c" as string]: "transparent", ["--s" as string]: "var(--line)" }}
                title={`${v.label} is vacant`}
              >
                <i />
                <b className="faint">{v.label}</b>
                <small>Vacant</small>
              </Link>
            ))}
          </div>
          <div className="legend">
            <span style={{ ["--c" as string]: "var(--ok)" }}>
              <i />
              Paid · {cnt("paid")}
            </span>
            <span style={{ ["--c" as string]: "var(--warn)" }}>
              <i />
              Partly paid · {cnt("partial")}
            </span>
            <span style={{ ["--c" as string]: "var(--faint)" }}>
              <i />
              Not paid yet · {cnt("unpaid")}
            </span>
            <span style={{ ["--c" as string]: "var(--bad)" }}>
              <i />
              Has overdue balance · {cnt("overdue")}
            </span>
          </div>
        </div>
        <div className="scroll">
          <table className="stack">
            <thead>
              <tr>
                <th>Flat</th>
                <th className="num">Rent</th>
                <th className="num">Electricity</th>
                <th className="num">Carried over</th>
                <th className="num">Paid in {monthShort(o.period)}</th>
                <th className="num">Balance</th>
                <th>Status</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {GROUPS.map(([s, l]) => {
                const xs = o.flats.filter((f) => f.status === s);
                if (!xs.length) return null;
                const left = sum(xs, (f) => (isPos(f.balance) ? f.balance : D(0)));
                return [
                  <tr className="sec" key={s}>
                    <td colSpan={8}>
                      {l} · {xs.length}
                      {s === "paid" ? "" : ` · ${formatTaka(left)} left`}
                    </td>
                  </tr>,
                  ...xs.map((f) => (
                    <RowLink key={f.view.tenant.id} href={`/tenants/${f.view.tenant.id}`}>
                      <td>
                        <div className="b">{f.view.unit.label}</div>
                        <div className="small muted">{f.view.tenant.name}</div>
                      </td>
                      <td className="num">{formatTaka(f.rent)}</td>
                      <td className="num">
                        {f.electricityBilled ? (
                          <>
                            {formatTaka(f.electricity)}
                            <div className="small muted">{formatNumber(f.units)} units</div>
                          </>
                        ) : (
                          <Faint>Not billed yet</Faint>
                        )}
                      </td>
                      <td className="num">{f.carriedOver.isZero() ? <Faint /> : isNeg(f.carriedOver) ? `${formatTaka(f.carriedOver.neg())} credit` : formatTaka(f.carriedOver)}</td>
                      <td className="num">{f.paidThisMonth.isPos() ? formatTaka(f.paidThisMonth) : <Faint />}</td>
                      <td className={`num b ${s === "overdue" ? "bad" : isNeg(f.balance) ? "ok" : ""}`}>{formatBalance(f.balance)}</td>
                      <td>
                        <StatusPill status={s} />
                      </td>
                      <td className="num">
                        {isPos(f.balance) ? <PayButton tenants={pay} today={book.today} tenantId={f.view.tenant.id} label="Record" className="btn sm out" /> : null}
                      </td>
                    </RowLink>
                  )),
                ];
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card" style={{ marginTop: 16 }}>
        <div className="ch">
          <h2>Needs your attention</h2>
          <p>{o.tasks.length} items</p>
        </div>
        {o.tasks.length ? (
          o.tasks.map((t, i) => (
            <Link className="task" href={t.href} key={i}>
              <span className={`dot ${t.tone}`} />
              <span>
                <span className="t">{t.title}</span>
                <br />
                <span className="m">{t.meta}</span>
              </span>
              <Icon name="chev" />
            </Link>
          ))
        ) : (
          <div className="empty">All clear. Nothing needs you this month.</div>
        )}
      </section>

      <ElectricityCard em={em} linked />
      <p className="hint">Electricity figures are for {monthLabel(em.period)} usage, billed with {monthLabel(em.billPeriod)} rent.</p>
    </>
  );
}

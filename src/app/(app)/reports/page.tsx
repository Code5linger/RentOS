import Link from "next/link";
import { getBook } from "@/server/book";
import { ledgerOf } from "@/domain/ledger";
import { REPORT_TABS, buildReport, defaultParams, type ReportParams } from "@/domain/reports";
import { addMonths, monthLabel, monthShort, periodOf, periodsBetween } from "@/domain/dates";
import { latestTenancy } from "@/domain/tenancy";
import { Head, SegLinks } from "@/components/ui";
import { CopyButton } from "@/components/client";
import { ReportPicker } from "@/components/ReportPicker";

export const metadata = { title: "Reports" };

const qs = (p: ReportParams, extra: Partial<ReportParams> = {}) =>
  new URLSearchParams(Object.entries({ ...p, ...extra }).filter(([, v]) => v) as [string, string][]).toString();

export default async function ReportsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const book = await getBook();
  const ledger = ledgerOf(book);
  const p = defaultParams(book, sp);
  const r = buildReport(book, ledger, p);
  const P = periodOf(book.today);
  const first = [...book.charges.map((c) => c.billPeriod)].sort()[0] ?? P;
  const allMonths = periodsBetween(first < addMonths(P, -23) ? addMonths(P, -23) : first, P);
  const toneColor = { warn: "var(--warn)", ok: "var(--ok)", faint: "var(--faint)" } as const;

  return (
    <>
      <Head title="Reports" sub="Read-only views of the same ledgers. Export any of them.">
        <CopyButton text={r.csv} label="Copy CSV" done="CSV copied. Paste it into Excel or Google Sheets." />
        <a className="btn" href={`/api/reports/csv?${qs(p)}`}>
          Download CSV
        </a>
        <a className="btn" href={`/api/reports/pdf?${qs(p)}`}>
          Download PDF
        </a>
      </Head>
      <nav className="tabs noprint" aria-label="Reports">
        {REPORT_TABS.map(([k, l]) => (
          <Link key={k} href={`/reports?${qs(p, { tab: k })}`} aria-current={k === p.tab ? "page" : undefined}>
            {l}
          </Link>
        ))}
      </nav>

      {p.tab === "statement" ? (
        <div className="row noprint" style={{ justifyContent: "space-between", marginBottom: 12 }}>
          <SegLinks current={p.m} items={allMonths.slice(-6).map((k) => ({ key: k, href: `/reports?${qs(p, { m: k })}`, label: monthShort(k) }))} />
        </div>
      ) : null}
      {p.tab === "tenant" || p.tab === "compare" ? (
        <ReportPicker
          tab={p.tab}
          params={{ tab: p.tab, m: p.m, t: p.t ?? "", from: p.from, to: p.to }}
          tenants={book.tenants
            .map((t) => {
              const ten = latestTenancy(book, t.id);
              const flat = book.units.find((u) => u.id === ten?.unitId)?.label ?? "";
              const former = !!ten?.endDate && ten.endDate < book.today;
              return { id: t.id, label: `${flat} · ${t.name}${former ? " (former)" : ""}`, flat };
            })
            .sort((a, b) => a.flat.localeCompare(b.flat))}
          months={allMonths.map((k) => ({ k, label: monthLabel(k) }))}
        />
      ) : null}

      <section className="card">
        <div className="ch">
          <div>
            <h2>{r.title}</h2>
            <p>{r.subtitle}</p>
          </div>
        </div>
        {r.bars?.length ? (
          <div className="pad">
            <div className="bars">
              {r.bars.map((b) => (
                <div className="br" key={b.label}>
                  <span>{b.label}</span>
                  <span className="tr">
                    <i style={{ width: `${b.value * 100}%`, ["--c" as string]: b.tone ? toneColor[b.tone] : "var(--ink)" }} />
                    {r.barMark ? <span className="mk" style={{ left: `${r.barMark * 100}%` }} /> : null}
                  </span>
                  <span className="tn">{b.display}</span>
                </div>
              ))}
            </div>
          </div>
        ) : null}
        <div className="scroll">
          <table className={p.tab === "tenant" ? "stack" : ""}>
            {p.tab === "statement" ? null : (
              <thead>
                <tr>
                  {r.columns.map((c) => (
                    <th key={c.label} className={c.num ? "num" : ""}>
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
            )}
            <tbody>
              {r.rows.map((row, i) =>
                row.kind === "sec" && p.tab === "statement" ? (
                  <tr className="sec" key={i}>
                    <td colSpan={2}>{row.cells[0]}</td>
                  </tr>
                ) : (
                  <tr key={i} className={row.kind ?? ""}>
                    {row.cells.map((c, j) => (
                      <td key={j} className={r.columns[j]?.num ? "num" : ""}>
                        {c}
                      </td>
                    ))}
                  </tr>
                ),
              )}
              {!r.rows.length ? (
                <tr>
                  <td colSpan={r.columns.length} className="empty">
                    Nothing to show yet.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
        {r.note ? (
          <p className="hint" style={{ padding: "0 18px 14px" }}>
            {r.note}
          </p>
        ) : null}
      </section>
    </>
  );
}

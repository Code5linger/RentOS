import { getBook } from "@/server/book";
import { serializeBook } from "@/domain/serialize";
import { ledgerOf } from "@/domain/ledger";
import { defaultElectricityPeriod, electricityMonth, electricityPeriods } from "@/domain/electricity";
import { formatNumber, formatPct, formatRate, formatSignedTaka, formatTaka } from "@/domain/money";
import { addMonths, isPeriod, monthLabel, monthShort, periodOf } from "@/domain/dates";
import { Head, SegLinks } from "@/components/ui";
import { RowLink } from "@/components/client";
import { ElectricityWorkbench } from "@/components/ElectricityWorkbench";

export const metadata = { title: "Electricity" };

export default async function ElectricityPage({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const sp = await searchParams;
  const book = await getBook();
  const ledger = ledgerOf(book);
  const periods = electricityPeriods(book);
  const def = defaultElectricityPeriod(book);
  const k = sp.m && isPeriod(sp.m) && periods.includes(sp.m) ? sp.m : def;
  const generated = book.runs.some((r) => r.period === k);
  const history = periods.map((p) => ({ p, x: electricityMonth(book, p, ledger) })).reverse();
  const chips = periods.slice(-8);

  return (
    <>
      <Head
        title="Electricity bill calculator"
        sub={`${generated ? "" : "Type this month's sub-meter readings. Last month's are filled in, and everything updates as you type. "}${monthLabel(k)} usage, billed with ${monthLabel(addMonths(k, 1))} rent.`}
      >
        <SegLinks
          current={k}
          items={chips.map((p) => ({ key: p, href: `/electricity?m=${p}`, label: `${monthShort(p)}${book.runs.some((r) => r.period === p) ? "" : " ·"}` }))}
        />
      </Head>
      {periods.length ? (
        <ElectricityWorkbench key={k} bookJSON={serializeBook(book)} period={k} slipPeriod={def} />
      ) : (
        <div className="card empty">Add flats and meters in Settings to start recording readings.</div>
      )}

      <section className="card" style={{ marginTop: 16 }}>
        <div className="ch">
          <h2>Month by month</h2>
          <p>Click a month to open it</p>
        </div>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Usage month</th>
                <th className="num">Main kWh</th>
                <th className="num">Unallocated</th>
                <th className="num">Utility bill</th>
                <th className="num">Cost/kWh</th>
                <th className="num">Rate</th>
                <th className="num">Billed</th>
                <th className="num">Collected</th>
                <th className="num">Recovery</th>
                <th className="num">Net</th>
              </tr>
            </thead>
            <tbody>
              {history.map(({ p, x }) => (
                <RowLink key={p} href={`/electricity?m=${p}`}>
                  <td>
                    {monthLabel(p)} {x.generated ? null : <span className="pill warn">Open</span>}
                  </td>
                  <td className="num">{x.main.units ? formatNumber(x.main.units) : "—"}</td>
                  <td className="num">
                    {x.recon ? (
                      <>
                        {formatNumber(x.recon.unallocated)} <span className="faint">({formatPct(x.recon.unallocated.div(x.recon.mainUnits))})</span>
                      </>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="num">{x.bill ? formatTaka(x.bill.total) : "—"}</td>
                  <td className="num">{x.recon ? formatRate(x.recon.costPerUnit) : "—"}</td>
                  <td className="num">{x.rate ? formatRate(x.rate) : "—"}</td>
                  <td className="num">{x.generated ? formatTaka(x.billed) : <span className="faint">{formatTaka(x.billed)}*</span>}</td>
                  <td className="num">{x.generated ? formatTaka(x.collected) : "—"}</td>
                  <td className={`num ${x.recon?.verdict === "less" ? "warn" : ""}`}>{x.recon ? formatPct(x.recon.recovery) : "—"}</td>
                  <td className={`num ${x.recon?.net.isNeg() ? "bad" : "ok"}`}>{x.recon ? formatSignedTaka(x.recon.net) : "—"}</td>
                </RowLink>
              ))}
            </tbody>
          </table>
        </div>
        <p className="hint" style={{ padding: "0 18px 14px" }}>
          * projected, not billed yet. Earlier bills keep the rate they were made with.
        </p>
      </section>
      {k >= periodOf(book.today) ? <p className="hint">This month is still running.</p> : null}
    </>
  );
}

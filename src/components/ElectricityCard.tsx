// Main-meter reconciliation card. Pure presentation: works in server and client trees.
import Link from "next/link";
import type { ElectricityMonth } from "@/domain/electricity";
import { VERDICT_TEXT } from "@/domain/reconcile";
import { D, formatNumber, formatPct, formatRate, formatSignedTaka, formatTaka } from "@/domain/money";
import { formatDate, monthLabel } from "@/domain/dates";

export function ElectricityCard({ em, linked }: { em: ElectricityMonth; linked?: boolean }) {
  const r = em.recon;
  const head = (
    <div className="ch">
      <h2>Electricity · {monthLabel(em.period)} usage</h2>
      <p>{em.generated ? `Billed ${formatDate(em.run!.createdAt.slice(0, 10))}` : "Not billed yet · figures update as readings come in"}</p>
      {linked ? (
        <Link className="btn sm" href={`/electricity?m=${em.period}`}>
          Open electricity
        </Link>
      ) : null}
    </div>
  );
  if (!r)
    return (
      <section className="card" style={{ marginTop: 16 }}>
        {head}
        <div className="empty">Enter the main meter reading and the utility bill to see what tenants cover of the bill.</div>
      </section>
    );
  const tot = r.mainUnits.isPos() ? r.mainUnits : D(1);
  const w = (v: typeof tot) => `${Math.max(0, v.div(tot).times(100).toNumber())}%`;
  const inc = em.missing.length > 0 && !em.generated;
  const rate = em.rate ?? D(0);
  return (
    <section className="card" style={{ marginTop: 16 }}>
      {head}
      <div className="pad">
        <div className="row small muted" style={{ justifyContent: "space-between" }}>
          <span>
            Main meter <b className="tn" style={{ color: "var(--ink)" }}>{formatNumber(r.mainUnits)} kWh</b>
          </span>
          <span>
            Utility bill <b className="tn" style={{ color: "var(--ink)" }}>{formatTaka(r.bill)}</b> · actual cost{" "}
            <b className="tn" style={{ color: "var(--ink)" }}>{formatRate(r.costPerUnit)}</b>/kWh
          </span>
        </div>
        <div className="rbar" aria-label="Main meter units split">
          <div style={{ width: w(r.tenantUnits), background: "var(--acc)" }} title={`Tenants ${formatNumber(r.tenantUnits)} kWh`} />
          <div style={{ width: w(r.vacantUnits), background: "var(--faint)" }} title={`Vacant flats ${formatNumber(r.vacantUnits)} kWh`} />
          <div className="hatch" style={{ width: w(r.unallocated.isNeg() ? D(0) : r.unallocated) }} title={`Unallocated ${formatNumber(r.unallocated)} kWh`} />
        </div>
        <div className="legend" style={{ marginTop: 0 }}>
          <span style={{ ["--c" as string]: "var(--acc)" }}>
            <i />
            Tenant meters {formatNumber(r.tenantUnits)} kWh
          </span>
          <span style={{ ["--c" as string]: "var(--faint)" }}>
            <i />
            Vacant flats {formatNumber(r.vacantUnits)} kWh
          </span>
          <span style={{ ["--c" as string]: "var(--warn)" }}>
            <i />
            Unallocated {formatNumber(r.unallocated)} kWh ({formatPct(r.unallocated.div(tot))}){inc ? ` · includes ${em.missing.length} missing readings` : ""}
          </span>
        </div>
        {r.unallocated.isNeg() ? (
          <div className="note bad">
            Sub-meters add up to more than the main meter ({formatNumber(r.unallocated.neg())} kWh over). A reading is probably wrong; check the flagged rows.
          </div>
        ) : null}
      </div>
      <div className="kpis">
        <div className="kpi">
          <div className="l">Tenant rate</div>
          <div className="v">{formatRate(rate)}</div>
          <div className="s">
            {rate.gte(r.costPerUnit) ? `${formatRate(rate.minus(r.costPerUnit))} above` : `${formatRate(r.costPerUnit.minus(rate))} below`} actual cost
          </div>
        </div>
        <div className="kpi">
          <div className="l">{em.generated ? "Billed to tenants" : "Would bill tenants"}</div>
          <div className="v">{formatTaka(r.billed)}</div>
          <div className="s">{em.generated ? `${formatTaka(em.collected)} collected` : `from ${em.billableCount} readings`}</div>
        </div>
        <div className="kpi">
          <div className="l">Recovery</div>
          <div className={`v ${r.verdict === "less" ? "warn" : r.verdict === "more" ? "ok" : ""}`}>{formatPct(r.recovery)}</div>
          <div className="s">of the utility bill</div>
        </div>
        <div className="kpi">
          <div className="l">Net electricity position</div>
          <div className={`v ${r.net.isNeg() ? "bad" : "ok"}`}>{formatSignedTaka(r.net)}</div>
          <div className="s">billed − utility bill</div>
        </div>
      </div>
      <div className="pad" style={{ paddingTop: 0 }}>
        <div className="verdict">
          <b>{em.generated ? VERDICT_TEXT[r.verdict] : "Projected: " + VERDICT_TEXT[r.verdict].toLowerCase()}.</b>
          Common areas and vacant flats cost you {formatTaka(r.commonCost)} ({formatNumber(r.unallocated.plus(r.vacantUnits))} kWh at {formatRate(r.costPerUnit)}). The rate itself{" "}
          {r.rateEffect.isNeg() ? "loses" : "earns"} {formatTaka(r.rateEffect.abs())} against actual cost.
          {inc ? " Missing readings are counted as unallocated until they are entered." : ""}
        </div>
      </div>
    </section>
  );
}

/** Real cost, rate charged and break-even, with a plain-language verdict. */
export function BreakEven({ em }: { em: ElectricityMonth }) {
  const r = em.recon;
  if (!r || !em.rate) return null;
  const lose = r.rateEffect.isNeg();
  return (
    <>
      <dl className="kv">
        <dt>Real cost per unit</dt>
        <dd>{formatRate(r.costPerUnit)}</dd>
        <dt>You charge tenants</dt>
        <dd>{formatRate(em.rate)}</dd>
        <dt>Break-even rate</dt>
        <dd>{formatRate(r.breakEven)}</dd>
      </dl>
      <div className={`note ${lose ? "bad" : "ok"}`} style={{ fontWeight: 600 }}>
        {lose
          ? `Losing ${formatTaka(r.rateEffect.neg())} on tenant electricity. ${formatRate(r.breakEven)} a unit would cover it.`
          : `Covering your cost, ${formatTaka(r.rateEffect)} extra on tenant units.`}{" "}
        Stairs, pump and empty flats cost you {formatTaka(r.commonCost)} on top.
      </div>
    </>
  );
}

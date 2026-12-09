"use client";
import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Modal, useAction, useToast } from "./client";
import { BreakEven, ElectricityCard } from "./ElectricityCard";
import { reviveBook, type BookJSON } from "@/domain/serialize";
import type { Book, ReadingT } from "@/domain/book";
import { ledgerOf } from "@/domain/ledger";
import { correctionAmount, electricityMonth, metersFor, readingDateFor, POLICY_LABEL, type FlatRow } from "@/domain/electricity";
import { D, ROUNDING_LABEL, formatNumber, formatRate, formatSignedTaka, formatTaka, parseMoney, sum } from "@/domain/money";
import { formatDate, monthLabel, periodOf } from "@/domain/dates";
import { billSlip } from "@/domain/statements";
import { tenantView } from "@/domain/tenancy";
import {
  correctReading,
  generateBills,
  markActual,
  saveReading,
  saveUtilityBill,
  setMonthPolicy,
  applyEstimate,
} from "@/server/actions/electricity";

type Overrides = Record<string, string>; // unitId (or "main") → typed value
const omit = (o: Overrides, k: string) => Object.fromEntries(Object.entries(o).filter(([key]) => key !== k));

/** Book with the typed-but-unsaved readings and bill applied, so figures update as you type. */
function withOverrides(book: Book, k: string, o: Overrides, billTotal: string | null): Book {
  const readings: ReadingT[] = [...book.readings];
  for (const [key, raw] of Object.entries(o)) {
    const meter = metersFor(book, key === "main" ? null : key, k).at(-1);
    if (!meter) continue;
    const i = readings.findIndex((r) => r.meterId === meter.id && r.period === k);
    const v = parseMoney(raw);
    if (raw.trim() === "" || !v) {
      if (i >= 0) readings.splice(i, 1);
      continue;
    }
    const r: ReadingT = { id: `typed-${key}`, meterId: meter.id, period: k, value: v, readOn: readingDateFor(k), kind: "ACTUAL", reason: null };
    if (i >= 0) readings[i] = { ...readings[i]!, value: v, kind: readings[i]!.value.eq(v) ? readings[i]!.kind : "ACTUAL" };
    else readings.push(r);
  }
  let utilityBills = book.utilityBills;
  const t = billTotal === null ? null : parseMoney(billTotal);
  if (t && t.isPos()) {
    const ex = book.utilityBills.find((b) => b.period === k);
    utilityBills = ex
      ? book.utilityBills.map((b) => (b.period === k ? { ...b, total: t } : b))
      : [...book.utilityBills, { id: "typed", period: k, total: t, energy: null, demand: null, vat: null, other: null, issuedOn: book.today, dueOn: book.today, expenseId: null }];
  }
  return { ...book, readings, utilityBills };
}

export interface HistoryRow {
  period: string;
  generated: boolean;
  mainUnits: string | null;
  unallocated: string | null;
  bill: string | null;
  cost: string | null;
  rate: string | null;
  billed: string;
  collected: string;
  recovery: string | null;
  net: string | null;
}

export function ElectricityWorkbench({ bookJSON, period, slipPeriod }: { bookJSON: BookJSON; period: string; slipPeriod: string }) {
  const book = useMemo(() => reviveBook(bookJSON), [bookJSON]);
  const [o, setO] = useState<Overrides>({});
  const savedBill = book.utilityBills.find((b) => b.period === period);
  const [bill, setBill] = useState({
    total: savedBill ? savedBill.total.toFixed(0) : "",
    energy: savedBill?.energy?.toFixed(0) ?? "",
    demand: savedBill?.demand?.toFixed(0) ?? "",
    vat: savedBill?.vat?.toFixed(0) ?? "",
    other: savedBill?.other?.toFixed(0) ?? "",
    issuedOn: savedBill?.issuedOn ?? book.today,
    dueOn: savedBill?.dueOn ?? book.today,
  });
  const live = useMemo(() => withOverrides(book, period, o, bill.total), [book, period, o, bill.total]);
  const ledger = useMemo(() => ledgerOf(live), [live]);
  const em = useMemo(() => electricityMonth(live, period, ledger), [live, period, ledger]);
  const edit = !em.generated && period < periodOf(book.today);
  const base = useMemo(() => electricityMonth(book, period, ledgerOf(book)), [book, period]);
  const savedFor = (key: string) =>
    (key === "main" ? base.main.cur : base.rows.find((r) => r.unit.id === key)?.cur)?.toFixed(0) ?? "";
  const dirty = Object.entries(o).some(([key, v]) => v.trim() !== savedFor(key));
  const { call, pending, error } = useAction();
  const toast = useToast();
  const inputs = useRef<(HTMLInputElement | null)[]>([]);
  const [fix, setFix] = useState<FlatRow | null>(null);
  const policy = em.policyKind ?? "FIXED";
  const custom = book.policies.find((p) => p.kind === "CUSTOM" && p.effectiveFrom === period);
  const [customRate, setCustomRate] = useState(custom ? custom.rate.toFixed(2) : em.rate?.toFixed(2) ?? "");

  const typed = (key: string, saved: string) => (key in o ? o[key]! : saved);
  const save = (unitId: string | null, key: string, saved: string) => {
    const v = o[key];
    if (v === undefined || v.trim() === saved) return;
    void call(() => saveReading({ unitId, period, value: v }));
  };

  const mainSaved = savedFor("main");
  const mainTyped = typed("main", mainSaved);
  const billChanged =
    !savedBill ||
    !savedBill.total.eq(parseMoney(bill.total) ?? D(0)) ||
    mainTyped !== mainSaved ||
    bill.issuedOn !== savedBill.issuedOn ||
    bill.dueOn !== savedBill.dueOn ||
    (savedBill.energy?.toFixed(0) ?? "") !== bill.energy ||
    (savedBill.demand?.toFixed(0) ?? "") !== bill.demand ||
    (savedBill.vat?.toFixed(0) ?? "") !== bill.vat ||
    (savedBill.other?.toFixed(0) ?? "") !== bill.other;

  const steps: [string, boolean][] = [
    ["Readings", em.needs.length === 0],
    ["Main meter and bill", !!em.recon && !billChanged],
    ["Generate bills", em.generated],
  ];
  let nowSet = false;

  return (
    <>
      {edit ? (
        <div className="steps">
          {steps.map(([l, d], i) => {
            let c = d ? "done" : "";
            if (!d && !nowSet) {
              c = "now";
              nowSet = true;
            }
            return (
              <span className={c} key={l}>
                <i>{d ? "✓" : i + 1}</i>
                {l}
              </span>
            );
          })}
        </div>
      ) : null}
      <div className="g2r">
        <section className="card">
          <div className="ch">
            <h2>Sub-meter readings</h2>
            <p>{edit ? "Press Enter to move to the next flat" : em.generated ? `Read on ${formatDate(readingDateFor(period))} · locked after billing` : "This month is not over yet"}</p>
          </div>
          <div className="scroll">
            <table className="stack">
              <thead>
                <tr>
                  <th>Flat</th>
                  <th>Tenant</th>
                  <th className="num">Previous</th>
                  <th className="num">Current</th>
                  <th className="num">kWh</th>
                  <th className="num">Charge</th>
                  <th>Check</th>
                </tr>
              </thead>
              <tbody>
                {em.rows.map((x, i) => {
                  const names = x.occupants.map((t) => book.tenants.find((n) => n.id === t.tenantId)?.name).filter(Boolean).join(" → ");
                  const saved = savedFor(x.unit.id);
                  const openAmt = sum(x.billedCharges.filter((c) => c.amount.isPos()), (c) => ledger.open(c));
                  return (
                    <tr key={x.unit.id}>
                      <td className="b">{x.unit.label}</td>
                      <td>
                        {names || <span className="faint">Vacant</span>}
                        <div className="small faint tn">{x.meter?.serial}</div>
                      </td>
                      <td className="num">{x.prev === null ? "—" : formatNumber(x.prev)}</td>
                      <td className="num">
                        {edit && x.meter ? (
                          <input
                            ref={(el) => {
                              inputs.current[i] = el;
                            }}
                            className={`rd ${x.flag === "lower" ? "bad" : x.flag === "missing" && x.occupants.length ? "warn" : ""}`}
                            inputMode="numeric"
                            value={typed(x.unit.id, saved)}
                            placeholder={x.prev?.toFixed(0) ?? ""}
                            aria-label={`Current reading ${x.unit.label}`}
                            onChange={(e) => setO({ ...o, [x.unit.id]: e.target.value })}
                            onBlur={() => save(x.unit.id, x.unit.id, saved)}
                            onKeyDown={(e) => {
                              if (e.key !== "Enter") return;
                              e.preventDefault();
                              const nxt = inputs.current.slice(i + 1).find(Boolean) ?? document.getElementById("mainCur");
                              (nxt as HTMLElement | null)?.focus();
                            }}
                          />
                        ) : x.cur === null ? (
                          "—"
                        ) : (
                          formatNumber(x.cur)
                        )}
                      </td>
                      <td className="num">{x.units === null ? <span className="faint">—</span> : <span className={x.units.isNeg() ? "bad" : ""}>{formatNumber(x.units)}</span>}</td>
                      <td className="num">
                        {x.charge === null ? <span className="faint">—</span> : formatTaka(x.charge)}
                        {em.generated && x.billedCharges.length ? (
                          <div className={`small ${openAmt.isPos() ? "warn" : "ok"}`}>{openAmt.isPos() ? `${formatTaka(openAmt)} open` : "Collected"}</div>
                        ) : null}
                      </td>
                      <td>
                        <Check
                          x={x}
                          edit={edit}
                          onEstimate={() => call(() => applyEstimate({ unitId: x.unit.id, period }), () => setO((cur) => omit(cur, x.unit.id)))}
                          onActual={() => call(() => markActual({ unitId: x.unit.id, period }))}
                          onFix={() => setFix(x)}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tbody>
                <tr className="tot">
                  <td>All</td>
                  <td className="muted small">{em.billableCount} billable</td>
                  <td></td>
                  <td></td>
                  <td className="num">{formatNumber(em.tenantUnits.plus(em.vacantUnits))}</td>
                  <td className="num">{formatTaka(em.billed)}</td>
                  <td></td>
                </tr>
              </tbody>
            </table>
          </div>
          {error ? (
            <div className="pad" style={{ paddingTop: 0 }}>
              <div className="note bad">{error}</div>
            </div>
          ) : null}
        </section>

        <div className="v">
          <section className="card">
            <div className="ch">
              <h2>Main meter and bill</h2>
            </div>
            <form
              className="pad v"
              onSubmit={(e) => {
                e.preventDefault();
                void call(() => saveUtilityBill({ period, mainReading: mainTyped, ...bill }), () => setO((cur) => omit(cur, "main")));
              }}
            >
              <div className="fg">
                <label className="f">
                  <span>Previous reading</span>
                  <input value={em.main.prev === null ? "" : formatNumber(em.main.prev)} disabled />
                </label>
                <label className="f">
                  <span>Current reading</span>
                  <input id="mainCur" inputMode="numeric" value={mainTyped} disabled={em.generated} onChange={(e) => setO({ ...o, main: e.target.value })} />
                </label>
              </div>
              <label className="f">
                <span>Utility bill total, incl. VAT and demand charge (৳)</span>
                <input inputMode="decimal" value={bill.total} onChange={(e) => setBill({ ...bill, total: e.target.value })} />
              </label>
              <details>
                <summary className="small muted" style={{ cursor: "pointer" }}>
                  Breakdown and dates
                </summary>
                <div className="fg" style={{ marginTop: 10 }}>
                  {(["energy", "demand", "vat", "other"] as const).map((k) => (
                    <label className="f" key={k}>
                      <span>{k === "vat" ? "VAT" : k === "demand" ? "Demand charge" : k[0]!.toUpperCase() + k.slice(1)} (৳)</span>
                      <input inputMode="decimal" value={bill[k]} onChange={(e) => setBill({ ...bill, [k]: e.target.value })} />
                    </label>
                  ))}
                  <label className="f">
                    <span>Bill date</span>
                    <input type="date" value={bill.issuedOn} onChange={(e) => setBill({ ...bill, issuedOn: e.target.value })} />
                  </label>
                  <label className="f">
                    <span>Due date</span>
                    <input type="date" value={bill.dueOn} onChange={(e) => setBill({ ...bill, dueOn: e.target.value })} />
                  </label>
                </div>
              </details>
              {billChanged ? (
                <button className="btn out full" disabled={pending}>
                  {savedBill ? "Save bill changes" : "Save bill"}
                </button>
              ) : (
                <p className="hint" style={{ marginTop: 0 }}>
                  Saved. It is on Expenses as {savedBill ? `due ${formatDate(savedBill.dueOn)}` : "unpaid"}.
                </p>
              )}
              <BreakEven em={em} />
            </form>
            <div className="pad v" style={{ paddingTop: 0 }}>
              {edit ? (
                <>
                  <label className="f">
                    <span>Tenant billing policy</span>
                    <select
                      value={custom ? "CUSTOM" : policy}
                      onChange={(e) => {
                        const kind = e.target.value as "FIXED" | "ACTUAL" | "CUSTOM";
                        void call(() => setMonthPolicy({ period, kind, rate: customRate }));
                      }}
                    >
                      <option value="FIXED">{POLICY_LABEL.FIXED} · {formatRate(book.policies.filter((p) => p.kind !== "CUSTOM").sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom) || a.createdAt.localeCompare(b.createdAt)).at(-1)?.rate ?? 0)}/kWh</option>
                      <option value="ACTUAL">{POLICY_LABEL.ACTUAL}{em.recon ? ` · ${formatRate(em.recon.costPerUnit)}/kWh this month` : ""}</option>
                      <option value="CUSTOM">{POLICY_LABEL.CUSTOM}{custom ? ` · ${formatRate(custom.rate)}/kWh` : ""}</option>
                    </select>
                  </label>
                  {custom ? (
                    <label className="f">
                      <span>Rate for {monthLabel(period)} only (৳/kWh)</span>
                      <input
                        inputMode="decimal"
                        value={customRate}
                        onChange={(e) => setCustomRate(e.target.value)}
                        onBlur={() => !custom.rate.eq(parseMoney(customRate) ?? D(0)) && call(() => setMonthPolicy({ period, kind: "CUSTOM", rate: customRate }))}
                      />
                    </label>
                  ) : null}
                  <p className="hint" style={{ marginTop: 0 }}>
                    Rounding: {ROUNDING_LABEL[em.rounding].toLowerCase()} per bill. Change defaults in <Link href="/settings">Settings</Link>.
                  </p>
                  <button
                    type="button"
                    className="btn pri full"
                    disabled={!em.canGenerate || pending || dirty || billChanged}
                    onClick={() => call(() => generateBills({ period }))}
                  >
                    Generate {monthLabel(period)} bills
                  </button>
                  <p className="hint">
                    {dirty || billChanged ? "Save the readings and bill first (leave the field or press Save)." : em.whyNot}
                  </p>
                </>
              ) : em.generated ? (
                <>
                  <p className="hint" style={{ marginTop: 0 }}>
                    Billed at {formatRate(em.rate!)}/kWh ({POLICY_LABEL[em.policyKind!].toLowerCase()}, {ROUNDING_LABEL[em.rounding].toLowerCase()}). The rate, policy and
                    rounding are stored with each bill.
                  </p>
                  <div className="note ok" style={{ marginTop: 0 }}>
                    Bills generated. Readings are locked; use Correct on a row to fix one, with a reason. The original stays in history.
                  </div>
                </>
              ) : (
                <p className="hint">Readings for {monthLabel(period)} are taken on {formatDate(readingDateFor(period))}.</p>
              )}
            </div>
          </section>
        </div>
      </div>

      <ElectricityCard em={em} />
      {period === slipPeriod ? <SlipPreview book={live} em={em} onCopied={() => toast("Message copied. Paste it into WhatsApp or SMS.")} /> : null}
      {fix ? <CorrectModal row={fix} period={period} rate={em.rate!} rounding={em.rounding} onClose={() => setFix(null)} /> : null}
    </>
  );
}

function Check({ x, edit, onEstimate, onActual, onFix }: { x: FlatRow; edit: boolean; onEstimate: () => void; onActual: () => void; onFix: () => void }) {
  const occ = x.occupants.length > 0;
  if (!occ && x.flag !== "lower") return <span className="faint small">Vacant · owner&apos;s cost</span>;
  if (x.flag === "missing")
    return edit && x.avg ? (
      <button type="button" className="btn sm" onClick={onEstimate}>
        Use estimate
      </button>
    ) : edit ? (
      <span className="pill warn">Missing</span>
    ) : null;
  if (x.flag === "lower") return <span className="pill bad">Lower than previous</span>;
  const pct = x.avg && x.units ? x.units.div(x.avg).minus(1).times(100) : null;
  return (
    <span className="row" style={{ gap: 6 }}>
      {x.estimated ? (
        edit ? (
          <button type="button" className="pill warn" onClick={onActual} title="Mark as an actual reading">
            Estimated ×
          </button>
        ) : (
          <span className="pill warn">Estimated</span>
        )
      ) : null}
      {pct ? (
        x.flag === "high" || x.flag === "low" ? (
          <span className="pill warn">
            {pct.isPos() ? "+" : "−"}
            {pct.abs().toFixed(0)}% vs avg
          </span>
        ) : (
          <span className="faint small tn">
            {pct.isNeg() ? "−" : "+"}
            {pct.abs().toFixed(0)}% vs avg
          </span>
        )
      ) : null}
      {!edit && x.billedCharges.length ? (
        <button type="button" className="btn sm ghost" onClick={onFix}>
          Correct
        </button>
      ) : null}
    </span>
  );
}

function SlipPreview({ book, em, onCopied }: { book: Book; em: ReturnType<typeof electricityMonth>; onCopied: () => void }) {
  const flats = em.rows.filter((r) => r.occupants.some((t) => !t.endDate || t.endDate >= book.today));
  const [unit, setUnit] = useState(flats.find((f) => f.unit.label === "2B")?.unit.id ?? flats[0]?.unit.id ?? "");
  const ledger = useMemo(() => ledgerOf(book), [book]);
  const row = flats.find((f) => f.unit.id === unit);
  const tenancy = row?.occupants.at(-1);
  const view = tenancy ? tenantView(book, tenancy.tenantId) : undefined;
  if (!view) return null;
  const slip = billSlip(book, ledger, view, em);
  const L = slip.lines;
  return (
    <section className="card pad slipw">
      <div className="slipl">
        <h2>Bill slip a tenant receives</h2>
        <p className="muted">
          Pick a flat to preview the message to send by SMS or WhatsApp.{slip.estimated ? " Electricity is an estimate until the bills are generated." : ""}
        </p>
        <div className="row">
          {flats.map((r) => (
            <button type="button" className="chip" key={r.unit.id} aria-pressed={r.unit.id === unit} onClick={() => setUnit(r.unit.id)}>
              {r.unit.label}
            </button>
          ))}
        </div>
        <div className="row">
          <button type="button" className="btn" onClick={() => navigator.clipboard.writeText(L.join("\n")).then(onCopied, () => alert(L.join("\n")))}>
            Copy message
          </button>
          <a className="btn" href={`https://wa.me/88${view.tenant.phone.replace(/\D/g, "")}?text=${encodeURIComponent(L.join("\n"))}`} target="_blank" rel="noreferrer">
            Open WhatsApp
          </a>
        </div>
      </div>
      <div className="slip">
        <div className="t1">{L[0]}</div>
        {L.slice(1, 5).map((l) => (
          <div key={l}>{l}</div>
        ))}
        <div className="due">{L[5]}</div>
        <div className="small muted">{L[6]}</div>
      </div>
    </section>
  );
}

function CorrectModal({ row, period, rate, rounding, onClose }: { row: FlatRow; period: string; rate: ReturnType<typeof D>; rounding: Parameters<typeof correctionAmount>[3]; onClose: () => void }) {
  const [value, setValue] = useState("");
  const [reason, setReason] = useState("");
  const { call, pending, error } = useAction();
  const v = parseMoney(value);
  const prev = row.prev!;
  const cur = row.cur!;
  const preview = v ? (v.lt(prev) ? null : correctionAmount(cur, v, rate, rounding)) : undefined;
  return (
    <Modal
      open
      onOpenChange={(x) => !x && onClose()}
      title={`Correct ${row.unit.label} reading · ${monthLabel(period)}`}
      onSubmit={() => call(() => correctReading({ unitId: row.unit.id, period, value, reason }), onClose)}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn pri" disabled={pending || !preview || reason.trim().length < 3}>
            Save correction
          </button>
        </>
      }
    >
      <p className="small muted" style={{ marginTop: 0 }}>
        Billed {formatNumber(cur.minus(prev))} kWh at {formatRate(rate)}. The original bill stays; the difference becomes an adjustment on the next statement.
      </p>
      <div className="fg">
        <label className="f">
          <span>Recorded reading</span>
          <input value={formatNumber(cur)} disabled />
        </label>
        <label className="f">
          <span>Correct reading</span>
          <input inputMode="numeric" value={value} onChange={(e) => setValue(e.target.value)} autoFocus />
        </label>
        <label className="f w2">
          <span>Reason</span>
          <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Digits misread, photo checked" />
        </label>
      </div>
      {preview === null ? <div className="note bad">Lower than the previous reading.</div> : null}
      {preview ? (
        <div className="note plain">
          {preview.units.isNeg() ? "−" : "+"}
          {formatNumber(preview.units.abs())} kWh → adjustment of <b>{formatSignedTaka(preview.amount)}</b>
        </div>
      ) : null}
      {error ? <div className="note bad">{error}</div> : null}
    </Modal>
  );
}

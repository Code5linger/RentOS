// Reports as plain tables: the Reports page, Copy CSV and the PDF all render the same rows.
import type { Book } from "./book";
import { METHOD_LABEL } from "./book";
import type { Ledger } from "./ledger";
import { ledgerRows } from "./ledger";
import { electricityMonth, electricityPeriods } from "./electricity";
import { monthlyStatement } from "./statements";
import { formatNumber, formatPct, formatRate, formatSignedTaka, formatTaka, type Decimal } from "./money";
import { addMonths, firstDay, formatDate, lastDay, monthLabel, periodOf, periodsBetween, type Period } from "./dates";
import { latestTenancy } from "./tenancy";
import { toCsv } from "./csv";

export type ReportTab = "statement" | "electricity" | "tenant" | "compare";
export const REPORT_TABS: [ReportTab, string][] = [
  ["statement", "Monthly statement"],
  ["electricity", "Electricity"],
  ["tenant", "Tenant statement"],
  ["compare", "Comparison"],
];

export interface ReportRow {
  cells: string[];
  kind?: "sec" | "tot";
}

export interface Report {
  tab: ReportTab;
  title: string;
  subtitle: string;
  columns: { label: string; num?: boolean }[];
  rows: ReportRow[];
  note?: string;
  /** Bars for a trend, where a chart helps. */
  bars?: { label: string; value: number; display: string; tone?: "warn" | "ok" | "faint" }[];
  barMark?: number;
  csv: string;
  filename: string;
}

export interface ReportParams {
  tab: ReportTab;
  m: Period;
  t?: string;
  from: Period;
  to: Period;
}

export function defaultParams(book: Book, sp: Record<string, string | undefined>): ReportParams {
  const P = periodOf(book.today);
  const isP = (s?: string) => !!s && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
  const tab = (REPORT_TABS.find(([k]) => k === sp.tab)?.[0] ?? "statement") as ReportTab;
  const from = isP(sp.from) ? sp.from! : addMonths(P, -5);
  const to = isP(sp.to) ? sp.to! : P;
  return {
    tab,
    m: isP(sp.m) ? sp.m! : addMonths(P, -1),
    t: sp.t && book.tenants.some((x) => x.id === sp.t) ? sp.t : book.tenants[0]?.id,
    from: from <= to ? from : to,
    to,
  };
}

function finish(r: Omit<Report, "csv">): Report {
  const plain = r.rows.filter((x) => x.kind !== "sec");
  return { ...r, csv: toCsv(r.columns.map((c) => c.label), plain.map((x) => x.cells)) };
}

export function buildReport(book: Book, ledger: Ledger, p: ReportParams): Report {
  const name = book.settings.name;
  const P = periodOf(book.today);

  if (p.tab === "statement") {
    const s = monthlyStatement(book, ledger, p.m);
    const rows: ReportRow[] = [
      { cells: ["Rent", ""], kind: "sec" },
      { cells: ["Rent expected", formatTaka(s.expectedRent)] },
      { cells: ["Rent collected", formatTaka(s.collectedRent)] },
      { cells: ["Rent outstanding", formatTaka(s.expectedRent.minus(s.collectedRent))] },
      { cells: ["Electricity", ""], kind: "sec" },
      { cells: [`Billed to tenants (${monthLabel(s.usagePeriod)} usage)`, s.electricityBilled.isPos() ? formatTaka(s.electricityBilled) : "Not billed yet"] },
      { cells: ["Collected", formatTaka(s.electricityCollected)] },
      { cells: ["Utility bill", formatTaka(s.utilityBill)] },
      { cells: ["Other", ""], kind: "sec" },
      { cells: ["Arrears collected from earlier months", formatTaka(s.arrearsCollected)] },
      { cells: ["Expenses", ""], kind: "sec" },
      ...s.byCategory.map((c) => ({ cells: [c.category, formatTaka(c.amount)] })),
      { cells: ["Total expenses", formatTaka(s.expenseTotal)], kind: "tot" },
      { cells: ["Result", ""], kind: "sec" },
      { cells: ["Net income (billed − expenses)", formatTaka(s.netIncome)], kind: "tot" },
      { cells: ["Cash received", formatTaka(s.cashIn)] },
      { cells: ["Cash paid out", formatTaka(s.cashOut)] },
      { cells: ["Net cash flow", formatTaka(s.netCash)], kind: "tot" },
      { cells: ["Collection rate", formatPct(s.collectionRate)] },
    ];
    return finish({
      tab: p.tab,
      title: `${name} · ${monthLabel(p.m)}`,
      subtitle: p.m === P ? "Month in progress" : "Closed month",
      columns: [{ label: "Line" }, { label: "Amount", num: true }],
      rows,
      note: "Billed and collected are kept apart. Net income counts what was billed; net cash flow counts money that moved. Deposits are never income.",
      filename: `statement-${p.m}`,
    });
  }

  if (p.tab === "electricity") {
    const xs = electricityPeriods(book).map((k) => electricityMonth(book, k, ledger));
    const rows = xs.map((x) => ({
      cells: [
        monthLabel(x.period) + (x.generated ? "" : " (projected)"),
        x.main.units ? formatNumber(x.main.units) : "—",
        formatNumber(x.tenantUnits.plus(x.vacantUnits)),
        x.recon ? formatNumber(x.recon.unallocated) : "—",
        x.bill ? formatTaka(x.bill.total) : "—",
        x.recon ? formatRate(x.recon.costPerUnit) : "—",
        x.rate ? formatRate(x.rate) : "—",
        formatTaka(x.billed),
        x.generated ? formatTaka(x.collected) : "—",
        x.recon ? formatPct(x.recon.recovery) : "—",
        x.recon ? formatSignedTaka(x.recon.net) : "—",
      ],
    }));
    return finish({
      tab: p.tab,
      title: "Electricity analysis",
      subtitle: "Recovery = billed ÷ utility bill",
      columns: ["Usage month", "Main kWh", "Sub-meter kWh", "Unallocated", "Utility bill", "Cost/kWh", "Tenant rate", "Billed", "Collected", "Recovery", "Net position"].map(
        (label, i) => ({ label, num: i > 0 }),
      ),
      rows,
      bars: xs
        .filter((x) => x.recon)
        .map((x) => ({
          label: monthLabel(x.period).replace(/^(\w{3})\w* /, "$1 "),
          value: Math.min(1.2, x.recon!.recovery.toNumber()) / 1.2,
          display: formatPct(x.recon!.recovery),
          tone: x.recon!.verdict === "less" ? ("warn" as const) : ("ok" as const),
        })),
      barMark: 1 / 1.2,
      note: "The line marks 100%. The gap below it is common-area use (water pump, stair lights), vacant flats, and any difference between the rate and the real cost per unit.",
      filename: "electricity-analysis",
    });
  }

  if (p.tab === "tenant") {
    const tenant = book.tenants.find((x) => x.id === p.t);
    if (!tenant) return finish({ tab: p.tab, title: "Tenant statement", subtitle: "No tenants yet", columns: [{ label: "Entry" }], rows: [], filename: "tenant-statement" });
    const ten = latestTenancy(book, tenant.id);
    const flat = book.units.find((u) => u.id === ten?.unitId)?.label ?? "";
    const L = ledgerRows(book, tenant.id, firstDay(p.from), lastDay(p.to));
    const rows: ReportRow[] = [
      { cells: ["", "Opening balance", "", "", formatTaka(L.opening)], kind: "sec" },
      ...L.rows.map((r) => ({
        cells: [
          formatDate(r.date),
          r.charge
            ? r.charge.label
            : `Payment · ${r.payment!.method === "DEPOSIT" ? "from deposit" : METHOD_LABEL[r.payment!.method]}${r.payment!.reference ? " " + r.payment!.reference : ""}${r.payment!.voided ? " (voided)" : ""}`,
          r.charge ? formatTaka(r.charge.amount) : "",
          r.payment ? formatTaka(r.payment.amount) : "",
          formatTaka(r.balance),
        ],
      })),
      { cells: ["", "Closing balance", "", "", formatTaka(L.closing)], kind: "tot" },
    ];
    return finish({
      tab: p.tab,
      title: `Statement · ${tenant.name}, flat ${flat}`,
      subtitle: `${monthLabel(p.from)} to ${monthLabel(p.to)} · ${name}`,
      columns: [{ label: "Date" }, { label: "Entry" }, { label: "Charge", num: true }, { label: "Paid", num: true }, { label: "Balance", num: true }],
      rows,
      note: L.closing.isPos()
        ? `Amount due: ${formatTaka(L.closing)}. ${book.settings.payToLine}`
        : L.closing.isNeg()
          ? `${formatTaka(L.closing.neg())} paid in advance. Thank you.`
          : "Nothing owed. Thank you.",
      filename: `statement-${flat}-${tenant.name.replace(/\s+/g, "-").toLowerCase()}-${p.to}`,
    });
  }

  // Comparison: the last six months side by side.
  const months = periodsBetween(p.from, p.to);
  const ss = months.map((M) => monthlyStatement(book, ledger, M));
  const mx = Math.max(1, ...ss.map((s) => Math.abs(s.netIncome.toNumber())));
  const ratio = (a: Decimal, b: Decimal) => (b.isPos() ? formatPct(a.div(b)) : "—");
  return finish({
    tab: "compare",
    title: `${monthLabel(p.from)} to ${monthLabel(p.to)}`,
    subtitle: p.to === P ? `${monthLabel(P)} is in progress` : "Closed months",
    columns: ["Month", "Rent expected", "Rent collected", "Collection rate", "Utility bill", "Electricity billed", "Recovery", "Other expenses", "Net income", "Net cash flow"].map(
      (label, i) => ({ label, num: i > 0 }),
    ),
    rows: ss.map((s) => ({
      cells: [
        monthLabel(s.period),
        formatTaka(s.expectedRent),
        formatTaka(s.collectedRent),
        formatPct(s.collectionRate),
        formatTaka(s.utilityBill),
        s.electricityBilled.isPos() ? formatTaka(s.electricityBilled) : "—",
        s.electricityBilled.isPos() ? ratio(s.electricityBilled, s.utilityBill) : "—",
        formatTaka(s.expenseTotal.minus(s.utilityBill)),
        formatTaka(s.netIncome),
        formatTaka(s.netCash),
      ],
    })),
    bars: ss.map((s) => ({
      label: monthLabel(s.period).slice(0, 3),
      value: Math.max(0, s.netIncome.toNumber()) / mx,
      display: formatTaka(s.netIncome),
      tone: s.period === P ? ("faint" as const) : undefined,
    })),
    note: "Net income per month: rent and electricity billed, minus everything the building cost.",
    filename: `comparison-${p.from}-${p.to}`,
  });
}

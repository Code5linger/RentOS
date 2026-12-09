import { describe, expect, it } from "vitest";
import { ledgerOf } from "@/domain/ledger";
import {
  correctionAmount,
  defaultElectricityPeriod,
  electricityMonth,
  estimateReading,
  flagFor,
  policyFor,
  splitUsage,
  usageOf,
} from "@/domain/electricity";
import { reconcile } from "@/domain/reconcile";
import { D, formatPct, formatTaka } from "@/domain/money";
import { billSlip, monthlyStatement } from "@/domain/statements";
import { tenantView } from "@/domain/tenancy";
import type { TenancyT } from "@/domain/book";
import { enterMissingNovember, generate, sample } from "./helpers";

describe("readings", () => {
  it("opens on November, which needs 4B and 5A", () => {
    const book = sample();
    expect(defaultElectricityPeriod(book)).toBe("2026-11");
    const m = electricityMonth(book, "2026-11", ledgerOf(book));
    expect(m.needs.map((r) => r.unit.label)).toEqual(["4B", "5A"]);
    expect(m.canGenerate).toBe(false);
    expect(m.whyNot).toBe("Waiting for 4B, 5A. Enter the reading or use an estimate.");
    expect(m.rows.find((r) => r.unit.label === "3B")!.estimated).toBe(true);
  });

  it("rejects a reading lower than the previous one", () => {
    expect(flagFor(D(-5), null, true)).toBe("lower");
    const book = sample();
    const r = book.readings.find((x) => x.meterId === "meter_1A" && x.period === "2026-11")!;
    r.value = r.value.minus(500);
    enterMissingNovember(book);
    const m = electricityMonth(book, "2026-11", ledgerOf(book));
    expect(m.lower.map((x) => x.unit.label)).toEqual(["1A"]);
    expect(m.canGenerate).toBe(false);
    expect(m.whyNot).toMatch(/^Fix flat 1A/);
  });

  it("flags unusual use against the 3-month average", () => {
    const book = sample();
    const m = electricityMonth(book, "2026-11", ledgerOf(book));
    const a4 = m.rows.find((r) => r.unit.label === "4A")!;
    expect(a4.flag).toBe("high"); // 310 against (262+240+226)/3 = 242.7
    expect(flagFor(D(100), D(242), true)).toBe("low");
    expect(flagFor(D(100), D(242), false)).toBe("");
  });

  it("estimates from the 3-month average and replaces it with the actual later", () => {
    const book = sample();
    const m = electricityMonth(book, "2026-11", ledgerOf(book));
    const b4 = m.rows.find((r) => r.unit.label === "4B")!;
    expect(b4.avg!.toFixed(2)).toBe("240.00");
    expect(estimateReading(b4.prev!, b4.avg!).minus(b4.prev!).toString()).toBe("240");
  });

  it("adds up usage across a meter replacement", () => {
    const book = sample();
    // 2A's meter is replaced in November: old meter's final reading, new meter from 0.
    const old = book.meters.find((x) => x.id === "meter_2A")!;
    old.retiredOn = "2026-11-20";
    const oldFinal = book.readings.find((r) => r.meterId === "meter_2A" && r.period === "2026-11")!;
    oldFinal.value = D(oldFinal.value.minus(231).plus(150));
    book.meters.push({ ...old, id: "meter_2A_new", serial: "SM-NEW", openingReading: D(0), firstPeriod: "2026-11", installedOn: "2026-11-20", retiredOn: null });
    book.readings.push({ id: "new", meterId: "meter_2A_new", period: "2026-11", value: D(81), readOn: "2026-12-01", kind: "ACTUAL", reason: null });
    expect(usageOf(book, "unit_2A", "2026-11").units!.toString()).toBe("231");
  });
});

describe("billing policy", () => {
  it("uses ৳11.50 to August usage and ৳12.00 from September", () => {
    const book = sample();
    expect(policyFor(book.policies, "2026-08")!.rate.toString()).toBe("11.5");
    expect(policyFor(book.policies, "2026-09")!.rate.toString()).toBe("12");
    const aug = electricityMonth(book, "2026-08", ledgerOf(book));
    expect(aug.rate!.toString()).toBe("11.5");
    const ch = book.charges.find((c) => c.id === "ch_elec_t1_2026-08")!;
    expect(ch.amount.toString()).toBe("2714"); // 236 × 11.50
  });

  it("a custom rate applies to its own month only", () => {
    const book = sample();
    book.policies.push({ id: "c", kind: "CUSTOM", rate: D("12.5"), rounding: "NEAREST_1", effectiveFrom: "2026-11", createdAt: "2026-12-09T00:00:00Z" });
    expect(policyFor(book.policies, "2026-11")!.rate.toString()).toBe("12.5");
    expect(policyFor(book.policies, "2026-12")!.rate.toString()).toBe("12");
  });

  it("actual cost = bill ÷ main units, to the paisa", () => {
    const book = sample();
    book.policies.push({ id: "a", kind: "ACTUAL", rate: D("12"), rounding: "NEAREST_1", effectiveFrom: "2026-11", createdAt: "2026-12-09T00:00:00Z" });
    enterMissingNovember(book);
    const m = electricityMonth(book, "2026-11", ledgerOf(book));
    expect(m.rate!.toString()).toBe("12.24");
  });

  it("splits a flat's usage at the move-in reading", () => {
    const t = (id: string, start: string, end: string | null, open: number | null, close: number | null): TenancyT => ({
      id, tenantId: id, unitId: "u", startDate: start, endDate: end, leaseEnd: null, billingFrom: "2026-01",
      openingReading: open === null ? null : D(open), closingReading: close === null ? null : D(close), rentTerms: [], deposits: [],
    });
    const segs = splitUsage(D(1000), D(1300), "2026-11", [t("old", "2020-01-01", "2026-11-12", null, 1100), t("new", "2026-11-16", null, 1120, null)]);
    expect(segs.map((s) => [s.tenancyId, s.units.toString()])).toEqual([["old", "100"], ["new", "180"], [null, "20"]]);
  });

  it("corrections become an adjustment for the difference", () => {
    const c = correctionAmount(D(1200), D(1150), D(12), "NEAREST_1");
    expect(c.units.toString()).toBe("-50");
    expect(c.amount.toString()).toBe("-600");
  });
});

describe("November run and reconciliation (golden figures)", () => {
  it("bills ৳23,772 and reconciles to 82.1% recovery, net −৳5,168, break-even ৳12.25", () => {
    const book = sample();
    enterMissingNovember(book);
    const m = electricityMonth(book, "2026-11", ledgerOf(book));
    expect(m.canGenerate).toBe(true);
    expect(m.billableCount).toBe(9);
    expect(formatTaka(m.billed)).toBe("৳23,772");
    expect(m.main.units!.toString()).toBe("2365");
    const r = m.recon!;
    expect(r.costPerUnit.toFixed(2)).toBe("12.24");
    expect(formatPct(r.recovery)).toBe("82.1%");
    expect(formatTaka(r.net)).toBe("−৳5,168");
    expect(r.breakEven.toFixed(2)).toBe("12.25");
    expect(r.unallocated.toString()).toBe("375");
    expect(r.vacantUnits.toString()).toBe("9");
    expect(r.verdict).toBe("less");
    // Identity: net = rateEffect − commonCost
    expect(r.rateEffect.minus(r.commonCost).toFixed(6)).toBe(r.net.toFixed(6));
  });

  it("generates once; a rerun creates nothing; Imran's bill is paid from credit", () => {
    const book = sample();
    enterMissingNovember(book);
    const made = generate(book, "2026-11");
    expect(made).toHaveLength(9);
    expect(formatTaka(made.reduce((s, c) => s.plus(c.amount), D(0)))).toBe("৳23,772");
    expect(generate(book, "2026-11")).toHaveLength(0);
    const L = ledgerOf(book);
    const imran = made.find((c) => c.tenantId === "tenant_t9")!;
    expect(imran.amount.toString()).toBe("3456");
    expect(L.open(imran).toString()).toBe("0");
    expect(L.credit("tenant_t9").toString()).toBe("18544");
    const m = electricityMonth(book, "2026-11", L);
    expect(m.generated).toBe(true);
    expect(m.collected.toString()).toBe("3456");
  });

  it("matches a hand calculation for all six months", () => {
    const book = sample();
    enterMissingNovember(book);
    const L = ledgerOf(book);
    const hand = [
      // usage, main kWh, bill, billed (sum of tenant kWh × rate)
      ["2026-06", 3231, 39838, (250 + 192 + 298 + 260 + 338 + 205 + 276 + 272 + 380 + 320) * 11.5],
      ["2026-07", 3147, 38740, (241 + 188 + 290 + 255 + 330 + 201 + 270 + 268 + 372 + 312) * 11.5],
      ["2026-08", 3128, 38631, (236 + 190 + 301 + 249 + 342 + 196 + 262 + 259 + 365 + 298) * 11.5],
      ["2026-09", 2905, 35673, (220 + 175 + 276 + 232 + 310 + 188 + 240 + 240 + 338 + 286) * 12],
      ["2026-10", 2422, 29645, (198 + 160 + 248 + 214 + 284 + 170 + 226 + 221 + 310) * 12],
      ["2026-11", 2365, 28940, (182 + 146 + 231 + 198 + 265 + 154 + 310 + 207 + 288) * 12],
    ] as const;
    for (const [k, main, bill, billed] of hand) {
      const m = electricityMonth(book, k, L);
      expect(m.main.units!.toNumber(), k).toBe(main);
      expect(m.bill!.total.toNumber(), k).toBe(bill);
      // Each charge is rounded once, so allow up to ৳0.50 per flat against the unrounded hand sum.
      expect(Math.abs(m.billed.toNumber() - billed), k).toBeLessThanOrEqual(5);
      expect(m.recon!.recovery.toFixed(6), k).toBe(m.billed.div(bill).toFixed(6));
      expect(m.recon!.net.toNumber(), k).toBe(m.billed.toNumber() - bill);
    }
  });
});

describe("statements", () => {
  it("the 2B slip comes to ৳10,376", () => {
    const book = sample();
    const L = ledgerOf(book);
    const m = electricityMonth(book, "2026-11", L);
    const slip = billSlip(book, L, tenantView(book, "tenant_t4")!, m);
    expect(formatTaka(slip.total)).toBe("৳10,376");
    expect(slip.lines[1]).toBe("Meter 21,086 → 21,284 = 198 units × ৳12.00 = ৳2,376");
    expect(slip.lines[5]).toBe("Amount due: ৳10,376");
  });

  it("monthly statement keeps billed and collected apart", () => {
    const book = sample();
    const L = ledgerOf(book);
    const s = monthlyStatement(book, L, "2026-11");
    expect(s.expectedRent.toString()).toBe("164500");
    expect(s.collectedRent.toString()).toBe("158500");
    expect(s.utilityBill.toString()).toBe("29645");
    expect(s.netIncome.toString()).toBe(s.expectedRent.plus(s.electricityBilled).minus(s.expenseTotal).toString());
    expect(s.netCash.toString()).toBe(s.cashIn.minus(s.cashOut).toString());
  });

  it("reconciliation identity holds for any inputs", () => {
    const r = reconcile({ mainUnits: 1000, bill: 12000, tenantUnits: 700, vacantUnits: 50, billed: 9000, bandPct: 5 });
    expect(r.rateEffect.minus(r.commonCost).toString()).toBe(r.net.toString());
    expect(r.unallocated.toString()).toBe("250");
  });
});

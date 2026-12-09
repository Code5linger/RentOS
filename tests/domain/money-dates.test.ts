import { describe, expect, it } from "vitest";
import { D, formatNumber, formatPct, formatSignedTaka, formatTaka, parseMoney, roundCharge, sum } from "@/domain/money";
import { addDays, addMonths, daysInMonth, formatDate, ordinal, prorateRent, todayDhaka } from "@/domain/dates";

describe("money", () => {
  it("rounds charges by mode", () => {
    expect(roundCharge("2375.5", "NEAREST_1").toString()).toBe("2376");
    expect(roundCharge("2374.49", "NEAREST_1").toString()).toBe("2374");
    expect(roundCharge("2372.4", "NEAREST_5").toString()).toBe("2370");
    expect(roundCharge("2372.5", "NEAREST_5").toString()).toBe("2375");
    expect(roundCharge("2370.01", "UP_1").toString()).toBe("2371");
    expect(roundCharge("2370.005", "NONE").toString()).toBe("2370.01");
  });

  it("formats Taka with lakh grouping", () => {
    expect(formatTaka(164500)).toBe("৳1,64,500");
    expect(formatTaka(12345678)).toBe("৳1,23,45,678");
    expect(formatTaka(999)).toBe("৳999");
    expect(formatTaka(-5168)).toBe("−৳5,168");
    expect(formatTaka(0)).toBe("৳0");
    expect(formatTaka("1234.5", { paisa: true })).toBe("৳1,234.50");
    expect(formatSignedTaka(120)).toBe("+৳120");
    expect(formatSignedTaka(-5168)).toBe("−৳5,168");
    expect(formatNumber(2365)).toBe("2,365");
    expect(formatPct(D(23772).div(28940))).toBe("82.1%");
  });

  it("has no float drift", () => {
    expect(D("0.1").plus("0.2").toString()).toBe("0.3");
    expect(sum(Array(10).fill("0.1"), (x) => x).toString()).toBe("1");
    expect(D(198).times(12).toString()).toBe("2376");
  });

  it("parses typed amounts", () => {
    expect(parseMoney("1,64,500")?.toString()).toBe("164500");
    expect(parseMoney("৳ 500")?.toString()).toBe("500");
    expect(parseMoney("12.5")?.toString()).toBe("12.5");
    expect(parseMoney("abc")).toBeNull();
    expect(parseMoney("")).toBeNull();
  });
});

describe("dates and proration", () => {
  it("prorates a mid-December move-in by calendar days: ৳16,323", () => {
    const p = prorateRent(22000, "2026-12", "2026-12-09", null);
    expect(p.days).toBe(23);
    expect(p.daysInMonth).toBe(31);
    expect(p.amount.toString()).toBe("16323");
  });

  it("prorates a move-out", () => {
    const p = prorateRent(18000, "2026-11", "2020-01-01", "2026-11-10");
    expect(p.days).toBe(10);
    expect(p.amount.toString()).toBe("6000");
  });

  it("handles 28, 30 and 31-day months", () => {
    expect(daysInMonth("2027-02")).toBe(28);
    expect(daysInMonth("2028-02")).toBe(29);
    expect(prorateRent(28000, "2027-02", "2027-02-15", null).amount.toString()).toBe("14000");
    expect(prorateRent(30000, "2026-11", "2026-11-16", null).amount.toString()).toBe("15000");
    expect(prorateRent(31000, "2026-12", "2026-12-01", null).full).toBe(true);
  });

  it("does period and date arithmetic", () => {
    expect(addMonths("2026-12", 1)).toBe("2027-01");
    expect(addMonths("2026-01", -1)).toBe("2025-12");
    expect(addDays("2026-12-28", 7)).toBe("2027-01-04");
    expect(formatDate("2026-12-09")).toBe("09 Dec 2026");
    expect(ordinal(10)).toBe("10th");
    expect(ordinal(1)).toBe("1st");
    expect(ordinal(22)).toBe("22nd");
    expect(ordinal(13)).toBe("13th");
  });

  it("uses the Asia/Dhaka calendar day", () => {
    const prev = process.env.RENTOS_TODAY;
    delete process.env.RENTOS_TODAY;
    // 19:30 UTC on 8 Dec is 01:30 on 9 Dec in Dhaka (UTC+6).
    expect(todayDhaka(new Date("2026-12-08T19:30:00Z"))).toBe("2026-12-09");
    if (prev) process.env.RENTOS_TODAY = prev;
  });
});

import { describe, expect, it } from "vitest";
import { ledgerOf } from "@/domain/ledger";
import {
  allocateOldestFirst,
  creditApplications,
  duplicateReference,
  openLines,
  sameDaySameAmount,
  validateAllocation,
} from "@/domain/allocation";
import { D } from "@/domain/money";
import { missingRentCharges, rentChargeFor } from "@/domain/tenancy";
import { applyCredit, pay, sample } from "./helpers";
import type { ChargeT } from "@/domain/book";

const T = (k: string) => `tenant_${k}`;

describe("sample balances match the prototype", () => {
  const book = sample();
  const L = ledgerOf(book);

  it("Mahmudul (3A) has ৳6,000 of November rent open and is overdue", () => {
    const nov = L.chargesOf(T("t5")).find((c) => c.kind === "RENT" && c.period === "2026-11")!;
    expect(L.open(nov).toString()).toBe("6000");
    expect(L.status(T("t5"), "2026-12", true)).toBe("overdue");
    // Dec rent 18,000 + Nov rent 6,000
    expect(L.balance(T("t5")).toString()).toBe("24000");
  });

  it("Farhana (2B) has partly paid December with ৳10,000", () => {
    expect(L.status(T("t4"), "2026-12", true)).toBe("partial");
    expect(L.balance(T("t4")).toString()).toBe("8000");
  });

  it("Imran (5A) holds ৳22,000 of advance credit", () => {
    expect(L.credit(T("t9")).toString()).toBe("22000");
    expect(L.balance(T("t9")).toString()).toBe("-22000");
    expect(L.status(T("t9"), "2026-12", true)).toBe("paid");
  });

  it("Shirin (3B) owes her September electricity, overdue since 10 Oct", () => {
    const od = L.overdue(T("t6"));
    expect(od.map((c) => c.label)).toEqual(["Electricity · September 2026 usage"]);
    expect(L.open(od[0]!).toString()).toBe("2256");
  });

  it("Kamal (former) is settled from the deposit", () => {
    expect(L.balance(T("t10")).toString()).toBe("0");
  });

  it("not-paid-yet tenants are unpaid, not overdue, before the 10th", () => {
    expect(L.status(T("t2"), "2026-12", true)).toBe("unpaid");
  });
});

describe("allocation", () => {
  const open = [
    { chargeId: "a", open: D(6000) },
    { chargeId: "b", open: D(18000) },
    { chargeId: "c", open: D(2376) },
  ];

  it("settles oldest first", () => {
    const r = allocateOldestFirst(10000, open);
    expect(r.lines.map((l) => [l.chargeId, l.amount.toString()])).toEqual([["a", "6000"], ["b", "4000"]]);
    expect(r.remainder.toString()).toBe("0");
  });

  it("handles an exact payment", () => {
    const r = allocateOldestFirst(26376, open);
    expect(r.lines).toHaveLength(3);
    expect(r.remainder.toString()).toBe("0");
  });

  it("holds an overpayment as credit", () => {
    const r = allocateOldestFirst(30000, open);
    expect(r.remainder.toString()).toBe("3624");
  });

  it("validates a manual split", () => {
    expect(validateAllocation(5000, [{ chargeId: "b", amount: D(5000) }], open)).toEqual([]);
    expect(validateAllocation(5000, [{ chargeId: "a", amount: D(7000) }], open)).toContain(
      "An amount is larger than what is open on that charge.",
    );
    expect(validateAllocation(5000, [{ chargeId: "a", amount: D(3000) }, { chargeId: "b", amount: D(3000) }], open)[0]).toMatch(
      /Allocated ৳6,000 but only ৳5,000/,
    );
  });

  it("applies credit to a new charge automatically", () => {
    const book = sample();
    const t = book.tenancies.find((x) => x.tenantId === T("t9"))!;
    const jan: ChargeT = {
      id: "jan",
      tenancyId: t.id,
      tenantId: t.tenantId,
      unitId: t.unitId,
      kind: "RENT",
      period: "2027-01",
      billPeriod: "2027-01",
      amount: D(22000),
      dueOn: "2027-01-10",
      issuedOn: "2027-01-01",
      label: "Rent · January 2027",
      units: null,
      rate: null,
      estimated: false,
      reason: null,
      sourceId: null,
      createdAt: "2027-01-01T00:00:00.000Z",
    };
    book.charges.push(jan);
    const apps = creditApplications(ledgerOf(book), T("t9"));
    expect(apps).toHaveLength(1);
    expect(apps[0]!.amount.toString()).toBe("22000");
    applyCredit(book);
    const L = ledgerOf(book);
    expect(L.open(jan).toString()).toBe("0");
    expect(L.credit(T("t9")).toString()).toBe("0");
  });

  it("a partial payment leaves the rest open", () => {
    const book = sample();
    const L0 = ledgerOf(book);
    const lines = allocateOldestFirst(3000, openLines(L0, T("t5"))).lines;
    pay(book, "t5", 3000, lines.map((l) => ({ chargeId: l.chargeId, amount: l.amount.toString() })));
    const L = ledgerOf(book);
    const nov = L.chargesOf(T("t5")).find((c) => c.kind === "RENT" && c.period === "2026-11")!;
    expect(L.open(nov).toString()).toBe("3000");
    expect(L.balance(T("t5")).toString()).toBe("21000");
  });

  it("a voided payment no longer counts", () => {
    const book = sample();
    const p = book.payments.find((x) => x.tenantId === T("t4") && x.receivedOn === "2026-12-05")!;
    p.voided = true;
    expect(ledgerOf(book).balance(T("t4")).toString()).toBe("18000");
  });

  it("a credit-note adjustment reduces what is open", () => {
    const book = sample();
    const t = book.tenancies.find((x) => x.tenantId === T("t5"))!;
    book.charges.push({
      ...book.charges.find((c) => c.tenantId === T("t5"))!,
      id: "credit",
      kind: "ADJUSTMENT",
      amount: D(-1000),
      tenancyId: t.id,
      label: "Goodwill credit",
      createdAt: "2026-12-09T00:00:00.000Z",
    });
    expect(ledgerOf(book).balance(T("t5")).toString()).toBe("23000");
  });
});

describe("duplicates", () => {
  it("rejects a reference already recorded", () => {
    const book = sample();
    const p = book.payments.find((x) => x.reference)!;
    expect(duplicateReference(book.payments, p.reference!.toLowerCase())?.id).toBe(p.id);
    expect(duplicateReference(book.payments, "TrxID NEVERSEEN")).toBeUndefined();
    expect(duplicateReference(book.payments, "")).toBeUndefined();
  });

  it("warns on same tenant, same amount, same day", () => {
    const book = sample();
    expect(sameDaySameAmount(book.payments, T("t4"), 10000, "2026-12-05")).toBeDefined();
    expect(sameDaySameAmount(book.payments, T("t4"), 10000, "2026-12-06")).toBeUndefined();
  });

  it("ensureMonth twice creates nothing the second time", () => {
    const book = sample();
    expect(missingRentCharges(book, "2026-12")).toEqual([]);
    const jan = missingRentCharges(book, "2027-01");
    expect(jan).toHaveLength(9);
    for (const s of jan) {
      const t = book.tenancies.find((x) => x.id === s.tenancyId)!;
      book.charges.push({ ...s, id: `${s.tenancyId}-jan`, tenantId: t.tenantId, unitId: t.unitId, units: null, rate: null, estimated: false, reason: null, sourceId: null, createdAt: "2027-01-01T00:00:00.000Z" });
    }
    expect(missingRentCharges(book, "2027-01")).toEqual([]);
  });

  it("uses the rent term in force for the month", () => {
    const book = sample();
    const t = book.tenancies.find((x) => x.tenantId === T("t1"))!;
    t.rentTerms.push({ amount: D(17000), effectiveFrom: "2027-01" });
    expect(rentChargeFor(t, "2026-12", 10)!.amount.toString()).toBe("16000");
    expect(rentChargeFor(t, "2027-01", 10)!.amount.toString()).toBe("17000");
  });

  it("charges a prorated first month with a due date a week after move-in", () => {
    const book = sample();
    book.tenancies.push({
      id: "new",
      tenantId: "tenant_new",
      unitId: "unit_5B",
      startDate: "2026-12-09",
      endDate: null,
      leaseEnd: null,
      billingFrom: "2026-12",
      openingReading: null,
      closingReading: null,
      rentTerms: [{ amount: D(22000), effectiveFrom: "2026-12" }],
      deposits: [],
    });
    const [s] = missingRentCharges(book, "2026-12");
    expect(s!.amount.toString()).toBe("16323");
    expect(s!.dueOn).toBe("2026-12-16");
    expect(s!.label).toBe("Rent · December 2026 (23 days)");
  });
});

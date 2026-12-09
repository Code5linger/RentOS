// Nirala Bhaban: the prototype's sample building as a Book. Used by prisma/seed.ts to fill the
// database and by the domain tests as the golden fixture. Deterministic: same ids, same figures.
import type {
  AllocationT,
  Book,
  CategoryT,
  ChargeT,
  ExpenseT,
  MeterT,
  PaymentMethod,
  PaymentT,
  PolicyT,
  ReadingT,
  RecurringT,
  RunT,
  TenancyT,
  TenantT,
  UnitT,
  UtilityBillT,
} from "@/domain/book";
import { D, roundCharge } from "@/domain/money";
import { addMonths, lastDay, monthLabel, firstDay, type Period } from "@/domain/dates";
import { rentChargeFor } from "@/domain/tenancy";

export const SAMPLE_TODAY = "2026-12-09";

export interface SampleAudit {
  at: string;
  action: string;
  summary: string;
}

export interface Sample extends Book {
  audit: SampleAudit[];
}

const FLATS: [string, number, string, number][] = [
  ["1A", 1, "SM-30411", 16000], ["1B", 1, "SM-30412", 15000],
  ["2A", 2, "SM-30421", 18000], ["2B", 2, "SM-30422", 18000],
  ["3A", 3, "SM-30431", 18000], ["3B", 3, "SM-30432", 17500],
  ["4A", 4, "SM-30441", 20000], ["4B", 4, "SM-51877", 20000],
  ["5A", 5, "SM-30451", 22000], ["5B", 5, "SM-30452", 22000],
];

type TT = [string, string, string, string, number, number, string, number, PaymentMethod, string];
const TENANTS: TT[] = [
  ["t1", "Rafiqul Islam", "01711-482093", "1A", 16000, 32000, "2021-02-01", 3, "CASH", "Retired schoolteacher. Pays in person on the first weekend."],
  ["t2", "Nasrin Akter", "01819-337514", "1B", 15000, 30000, "2023-07-01", 7, "BKASH", ""],
  ["t3", "Tanvir Ahmed", "01552-906418", "2A", 18000, 36000, "2022-01-01", 1, "BANK", "Standing order from his bank on the 1st."],
  ["t4", "Farhana Chowdhury", "01913-245780", "2B", 18000, 36000, "2024-04-01", 5, "BKASH", "Sometimes pays in two parts around salary day."],
  ["t5", "Mahmudul Hasan", "01674-118352", "3A", 18000, 36000, "2020-11-01", 9, "CASH", "Runs a pharmacy on Ring Road. Promised the November balance by 15 Dec."],
  ["t6", "Shirin Sultana", "01730-562947", "3B", 17500, 35000, "2025-01-01", 8, "NAGAD", "Often away in Chattogram; the caretaker reads her meter."],
  ["t7", "Abdul Karim", "01611-794205", "4A", 20000, 40000, "2019-06-01", 2, "BKASH", "Longest tenant. Prefers calls after 7 pm."],
  ["t8", "Sumaiya Rahman", "01797-650381", "4B", 20000, 40000, "2025-08-15", 4, "BANK", "Lease runs to 14 Aug 2027."],
  ["t9", "Imran Hossain", "01922-308746", "5A", 22000, 44000, "2023-10-01", 1, "BANK", "Pays two months at a time."],
  ["t10", "Kamal Uddin", "01815-273609", "5B", 22000, 44000, "2022-03-01", 6, "CASH", "Moved to Uttara. Deposit settled 02 Oct 2026."],
];

/** Usage months with readings, and kWh per flat per month. */
const EM: Period[] = ["2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11"];
const CONS: Record<string, number[]> = {
  "1A": [250, 241, 236, 220, 198, 182], "1B": [192, 188, 190, 175, 160, 146],
  "2A": [298, 290, 301, 276, 248, 231], "2B": [260, 255, 249, 232, 214, 198],
  "3A": [338, 330, 342, 310, 284, 265], "3B": [205, 201, 196, 188, 170, 154],
  "4A": [276, 270, 262, 240, 226, 310], "4B": [272, 268, 259, 240, 221, 207],
  "5A": [380, 372, 365, 338, 310, 288], "5B": [320, 312, 298, 286, 11, 9],
};
const START: Record<string, number> = {
  "1A": 18240, "1B": 14905, "2A": 21310, "2B": 19876, "3A": 26402,
  "3B": 12118, "4A": 23559, "4B": 4870, "5A": 15233, "5B": 27694,
};
const MAIN = {
  units: [3231, 3147, 3128, 2905, 2422, 2365],
  bill: [39838, 38740, 38631, 35673, 29645, 28940],
  start: 148620,
};
/** The open month: November usage is not billed yet. 4B and 5A readings are missing; 3B is estimated. */
const OPEN_MONTH = "2026-11";
export const SAMPLE_MISSING_READINGS: Record<string, number> = { "4B": 207, "5A": 288 };

const BILL_MONTHS: Period[] = ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"];
const WATER = [4880, 4920, 4710, 4560, 4490, 4650];
export const CATEGORIES = ["Electricity", "Water", "Gas", "Maintenance", "Repairs", "Cleaning", "Security", "Building management", "Internet", "Taxes and fees", "Other"];

const ts = (date: string, seq: number) => `${date}T06:00:${String(seq % 60).padStart(2, "0")}.${String(seq).padStart(3, "0").slice(-3)}Z`;

export function niralaBhaban(): Sample {
  let seq = 0;
  const next = () => ++seq;

  // Deterministic transaction references, as in the prototype.
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const refGen = (m: PaymentMethod) => {
    const A = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let s = "";
    for (let i = 0; i < 10; i++) s += A[Math.floor(rnd() * A.length)];
    return m === "BKASH" ? "TrxID " + s : m === "NAGAD" ? "TxnID " + s.slice(0, 8) : m === "BANK" ? "BEFTN " + s.slice(2, 10) : null;
  };

  const units: UnitT[] = FLATS.map(([label, floor, , rent], i) => ({
    id: `unit_${label}`,
    label,
    floor,
    defaultRent: D(rent),
    sortOrder: i,
  }));
  const meters: MeterT[] = [
    ...FLATS.map(([label, , serial]) => ({
      id: `meter_${label}`,
      unitId: `unit_${label}`,
      serial,
      kind: "SUB" as const,
      installedOn: "2026-06-01",
      openingReading: D(START[label]!),
      firstPeriod: "2026-06",
      retiredOn: null,
    })),
    {
      id: "meter_main",
      unitId: null,
      serial: "DPDC 2210-4471",
      kind: "MAIN",
      installedOn: "2026-06-01",
      openingReading: D(MAIN.start),
      firstPeriod: "2026-06",
      retiredOn: null,
    },
  ];

  const readings: ReadingT[] = [];
  {
    const cur: Record<string, number> = { ...START };
    let main = MAIN.start;
    EM.forEach((k, i) => {
      const readOn = firstDay(addMonths(k, 1));
      for (const [label] of FLATS) {
        cur[label] = cur[label]! + CONS[label]![i]!;
        if (k === OPEN_MONTH && label in SAMPLE_MISSING_READINGS) continue;
        readings.push({
          id: `rd_${label}_${k}`,
          meterId: `meter_${label}`,
          period: k,
          value: D(cur[label]!),
          readOn,
          kind: k === OPEN_MONTH && label === "3B" ? "ESTIMATED" : "ACTUAL",
          reason: k === OPEN_MONTH && label === "3B" ? "Estimated from the 3-month average" : null,
        });
      }
      main += MAIN.units[i]!;
      readings.push({ id: `rd_main_${k}`, meterId: "meter_main", period: k, value: D(main), readOn, kind: "ACTUAL", reason: null });
    });
  }

  const tenants: TenantT[] = TENANTS.map(([id, name, phone, , , , , , method, notes]) => ({
    id: `tenant_${id}`,
    name,
    phone,
    nid: null,
    notes,
    preferredMethod: method,
  }));
  const tenancies: TenancyT[] = TENANTS.map(([id, , , flat, rent, deposit, moveIn]) => ({
    id: `tenancy_${id}`,
    tenantId: `tenant_${id}`,
    unitId: `unit_${flat}`,
    startDate: moveIn,
    endDate: id === "t10" ? "2026-09-30" : null,
    leaseEnd: id === "t8" ? "2027-08-14" : null,
    billingFrom: "2026-07",
    openingReading: null,
    closingReading: id === "t10" ? D(START["5B"]! + 320 + 312 + 298 + 286) : null,
    rentTerms: [{ amount: D(rent), effectiveFrom: moveIn.slice(0, 7) }],
    deposits:
      id === "t10"
        ? [
            { kind: "HELD", amount: D(deposit), date: moveIn, note: "Security deposit" },
            { kind: "DEDUCTED", amount: D(3432), date: "2026-10-02", note: "September electricity" },
            { kind: "REFUNDED", amount: D(40568), date: "2026-10-02", note: "Refunded in cash" },
          ]
        : [{ kind: "HELD", amount: D(deposit), date: moveIn, note: "Security deposit" }],
  }));

  const policies: PolicyT[] = [
    { id: "policy_1150", kind: "FIXED", rate: D("11.5"), rounding: "NEAREST_1", effectiveFrom: "2026-06", createdAt: "2026-06-01T04:00:00.000Z" },
    { id: "policy_1200", kind: "FIXED", rate: D("12"), rounding: "NEAREST_1", effectiveFrom: "2026-09", createdAt: "2026-09-03T15:10:00.000Z" },
  ];
  const runs: RunT[] = EM.filter((k) => k !== OPEN_MONTH).map((k) => ({
    id: `run_${k}`,
    period: k,
    billPeriod: addMonths(k, 1),
    policyKind: "FIXED",
    rate: D(k >= "2026-09" ? "12" : "11.5"),
    rounding: "NEAREST_1",
    dueOn: addMonths(k, 1) + "-10",
    createdAt: ts(addMonths(k, 1) + "-05", next()),
  }));

  const charges: ChargeT[] = [];
  const occupantIn = (unitId: string, k: Period) =>
    tenancies.find((t) => t.unitId === unitId && t.startDate <= lastDay(k) && (!t.endDate || t.endDate >= firstDay(k)));
  for (const B of BILL_MONTHS) {
    for (const t of tenancies) {
      const spec = rentChargeFor(t, B, 10);
      if (!spec) continue;
      charges.push({
        id: `ch_rent_${t.tenantId.slice(7)}_${B}`,
        tenancyId: t.id,
        tenantId: t.tenantId,
        unitId: t.unitId,
        kind: "RENT",
        period: B,
        billPeriod: B,
        amount: spec.amount,
        dueOn: spec.dueOn,
        issuedOn: spec.issuedOn,
        label: spec.label,
        units: null,
        rate: null,
        estimated: false,
        reason: null,
        sourceId: null,
        createdAt: ts(B + "-01", next()),
      });
    }
    const U = addMonths(B, -1);
    const run = runs.find((r) => r.period === U);
    if (!run) continue;
    for (const u of units) {
      const t = occupantIn(u.id, U);
      if (!t) continue;
      const kwh = D(CONS[u.label]![EM.indexOf(U)]!);
      charges.push({
        id: `ch_elec_${t.tenantId.slice(7)}_${U}`,
        tenancyId: t.id,
        tenantId: t.tenantId,
        unitId: u.id,
        kind: "ELECTRICITY",
        period: U,
        billPeriod: B,
        amount: roundCharge(kwh.times(run.rate), "NEAREST_1"),
        dueOn: B + "-10",
        issuedOn: B + "-05",
        label: `Electricity · ${monthLabel(U)} usage`,
        units: kwh,
        rate: run.rate,
        estimated: false,
        reason: null,
        sourceId: run.id,
        createdAt: ts(B + "-05", next()),
      });
    }
  }

  const payments: PaymentT[] = [];
  let pid = 0;
  const addPayment = (
    tid: string,
    date: string,
    method: PaymentMethod,
    note: string,
    alloc: { chargeId: string; amount: number }[],
    amount?: number,
  ) => {
    const allocations: AllocationT[] = alloc.map((a) => ({ chargeId: a.chargeId, amount: D(a.amount), auto: false, createdAt: ts(date, seq + 1) }));
    payments.push({
      id: `pay_${++pid}`,
      tenantId: `tenant_${tid}`,
      amount: D(amount ?? alloc.reduce((s, a) => s + a.amount, 0)),
      receivedOn: date,
      method,
      reference: method === "DEPOSIT" ? null : refGen(method),
      note,
      voided: false,
      voidReason: null,
      allocations,
      createdAt: ts(date, next()),
    });
  };
  for (const B of BILL_MONTHS.slice(0, 5)) {
    for (const [tid, , , , , , , day, method] of TENANTS) {
      let cs = charges.filter((c) => c.tenantId === `tenant_${tid}` && c.billPeriod === B);
      if (!cs.length) continue;
      if (tid === "t10" && B === "2026-10") {
        addPayment(tid, "2026-10-02", "DEPOSIT", "Deducted from security deposit; ৳40,568 refunded in cash.", cs.map((c) => ({ chargeId: c.id, amount: c.amount.toNumber() })));
        continue;
      }
      if (tid === "t6" && B === "2026-10") cs = cs.filter((c) => c.kind === "RENT");
      let alloc = cs.map((c) => ({ chargeId: c.id, amount: c.amount.toNumber() }));
      if (tid === "t5" && B === "2026-11")
        alloc = alloc.map((a) => (a.chargeId.startsWith("ch_rent") ? { ...a, amount: a.amount - 6000 } : a));
      addPayment(tid, `${B}-${String(day).padStart(2, "0")}`, method, tid === "t5" && B === "2026-11" ? "Paid ৳15,408; said the rest will follow." : "", alloc);
    }
  }
  const decRent = (tid: string) => charges.find((c) => c.tenantId === `tenant_${tid}` && c.kind === "RENT" && c.billPeriod === "2026-12")!;
  const DEC: [string, string, number, string][] = [
    ["t3", "2026-12-01", 18000, ""],
    ["t9", "2026-12-01", 44000, "Includes January 2027 rent in advance."],
    ["t7", "2026-12-02", 20000, ""],
    ["t1", "2026-12-03", 16000, ""],
    ["t4", "2026-12-05", 10000, "Rest after salary, she said by 15 Dec."],
  ];
  for (const [tid, date, amount, note] of DEC) {
    const c = decRent(tid);
    const method = TENANTS.find((t) => t[0] === tid)![8];
    addPayment(tid, date, method, note, [{ chargeId: c.id, amount: Math.min(amount, c.amount.toNumber()) }], amount);
  }

  const categories: CategoryT[] = CATEGORIES.map((name, i) => ({ id: `cat_${i}`, name, sortOrder: i, archived: false }));
  const cat = (name: string) => categories.find((c) => c.name === name)!;
  const recurring: RecurringT[] = [
    { id: "rec_guard", categoryId: cat("Security").id, description: "Guard salary, Md. Jalal", amount: D(12000), dayOfMonth: 1, autoPaid: true, startPeriod: "2026-07", endPeriod: null },
    { id: "rec_clean", categoryId: cat("Cleaning").id, description: "Stairs and roof cleaning", amount: D(4000), dayOfMonth: 1, autoPaid: true, startPeriod: "2026-07", endPeriod: null },
    { id: "rec_net", categoryId: cat("Internet").id, description: "CCTV and gate internet", amount: D(1050), dayOfMonth: 7, autoPaid: true, startPeriod: "2026-07", endPeriod: null },
  ];
  const expenses: ExpenseT[] = [];
  const utilityBills: UtilityBillT[] = [];
  let eid = 0;
  const addExpense = (e: Omit<ExpenseT, "id" | "categoryId" | "receiptName"> & { category: string }) => {
    const x: ExpenseT = { id: `exp_${++eid}`, categoryId: cat(e.category).id, receiptName: null, ...e };
    expenses.push(x);
    return x;
  };
  BILL_MONTHS.forEach((B, i) => {
    for (const r of recurring) {
      const date = `${B}-${String(r.dayOfMonth).padStart(2, "0")}`;
      addExpense({ category: categories.find((c) => c.id === r.categoryId)!.name, description: r.description, amount: r.amount, date, status: "PAID", paidOn: date, dueOn: null, recurringId: r.id, period: B, utilityPeriod: null });
    }
    const U = addMonths(B, -1);
    const k = EM.indexOf(U);
    const dec = B === "2026-12";
    const e = addExpense({
      category: "Electricity",
      description: `Main meter bill, ${monthLabel(U)} usage`,
      amount: D(MAIN.bill[k]!),
      date: `${B}-06`,
      status: dec ? "UNPAID" : "PAID",
      paidOn: dec ? null : `${B}-20`,
      dueOn: `${B}-22`,
      recurringId: null,
      period: null,
      utilityPeriod: U,
    });
    utilityBills.push({ id: `ub_${U}`, period: U, total: D(MAIN.bill[k]!), energy: null, demand: null, vat: null, other: null, issuedOn: `${B}-06`, dueOn: `${B}-22`, expenseId: e.id });
    addExpense({
      category: "Water",
      description: `WASA water bill, ${monthLabel(U)}`,
      amount: D(WATER[i]!),
      date: dec ? "2026-12-05" : `${B}-12`,
      status: dec ? "UNPAID" : "PAID",
      paidOn: dec ? null : `${B}-12`,
      dueOn: dec ? "2026-12-20" : null,
      recurringId: null,
      period: null,
      utilityPeriod: null,
    });
  });
  const ONE_OFF: [string, string, string, number][] = [
    ["2026-07-18", "Maintenance", "Water pump motor rewinding", 6500],
    ["2026-08-22", "Repairs", "Roof waterproofing, north side", 18000],
    ["2026-10-14", "Taxes and fees", "Holding tax, Q2 2026–27 (DNCC)", 9600],
    ["2026-11-11", "Repairs", "Water pump starter replaced", 3500],
    ["2026-12-04", "Maintenance", "Stair light bulbs, 6 LED", 850],
  ];
  for (const [date, category, description, amount] of ONE_OFF)
    addExpense({ category, description, amount: D(amount), date, status: "PAID", paidOn: date, dueOn: null, recurringId: null, period: null, utilityPeriod: null });

  const audit: SampleAudit[] = [
    { at: "2026-09-03T15:10:00.000Z", action: "Billing rate changed", summary: "Standing rate ৳11.50 → ৳12.00, from September 2026 usage" },
    { at: "2026-10-02T12:25:00.000Z", action: "Move-out recorded", summary: "Kamal Uddin left 5B on 30 Sep 2026; ৳3,432 deducted from deposit" },
    { at: "2026-11-05T14:03:00.000Z", action: "Electricity bills generated", summary: "October 2026 usage · 9 tenants at ৳12.00/unit" },
    { at: "2026-12-02T03:12:00.000Z", action: "Readings entered", summary: "8 of 10 November readings; 3B marked estimated" },
    { at: "2026-12-06T13:40:00.000Z", action: "Utility bill entered", summary: "November 2026 main meter bill ৳28,940, due 22 Dec" },
  ];

  return {
    today: SAMPLE_TODAY,
    settings: {
      propertyId: "prop_nirala",
      name: "Nirala Bhaban",
      address: "House 14, Road 7, Block C, Mohammadpur, Dhaka 1207",
      rentDueDay: 10,
      graceDays: 0,
      electricityDueDays: 7,
      bandPct: D(5),
      payToLine: "Pay by bKash, Nagad or cash to the owner.",
      mainMeterLabel: "DPDC 2210-4471",
    },
    units,
    meters,
    tenants,
    tenancies,
    readings,
    utilityBills,
    policies,
    runs,
    charges,
    payments,
    expenses,
    categories,
    recurring,
    audit,
  };
}

export const sampleTenancyOf = (book: Book, tenantKey: string) => book.tenancies.find((t) => t.tenantId === `tenant_${tenantKey}`)!;

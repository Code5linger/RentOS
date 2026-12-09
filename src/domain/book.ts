// The Book: an in-memory snapshot of one property's ledgers, built by src/server/book.ts.
// Every domain function reads from it; nothing here does I/O.
import type { Decimal, Rounding } from "./money";
import type { ISODate, Period } from "./dates";

export type PaymentMethod = "CASH" | "BKASH" | "NAGAD" | "BANK" | "DEPOSIT";
export const RECEIVE_METHODS: Exclude<PaymentMethod, "DEPOSIT">[] = ["CASH", "BKASH", "NAGAD", "BANK"];
export const METHOD_LABEL: Record<PaymentMethod, string> = {
  CASH: "Cash",
  BKASH: "bKash",
  NAGAD: "Nagad",
  BANK: "Bank transfer",
  DEPOSIT: "Deposit",
};

export type ChargeKind = "RENT" | "ELECTRICITY" | "OTHER" | "ADJUSTMENT" | "OPENING";
export type PolicyKind = "FIXED" | "ACTUAL" | "CUSTOM";
export type ReadingKind = "ACTUAL" | "ESTIMATED";
export type DepositKind = "HELD" | "DEDUCTED" | "REFUNDED";

export interface Settings {
  propertyId: string;
  name: string;
  address: string;
  rentDueDay: number;
  graceDays: number;
  electricityDueDays: number;
  bandPct: Decimal;
  payToLine: string;
  mainMeterLabel: string;
}

export interface UnitT {
  id: string;
  label: string;
  floor: number;
  defaultRent: Decimal;
  sortOrder: number;
}

export interface MeterT {
  id: string;
  unitId: string | null;
  serial: string;
  kind: "MAIN" | "SUB";
  installedOn: ISODate;
  openingReading: Decimal;
  firstPeriod: Period;
  retiredOn: ISODate | null;
}

export interface TenantT {
  id: string;
  name: string;
  phone: string;
  nid: string | null;
  notes: string;
  preferredMethod: PaymentMethod;
}

export interface RentTermT {
  amount: Decimal;
  effectiveFrom: Period;
}

export interface DepositEntryT {
  kind: DepositKind;
  amount: Decimal;
  date: ISODate;
  note: string;
}

export interface TenancyT {
  id: string;
  tenantId: string;
  unitId: string;
  startDate: ISODate;
  endDate: ISODate | null;
  leaseEnd: ISODate | null;
  billingFrom: Period;
  openingReading: Decimal | null;
  closingReading: Decimal | null;
  rentTerms: RentTermT[];
  deposits: DepositEntryT[];
}

export interface ReadingT {
  id: string;
  meterId: string;
  period: Period;
  value: Decimal;
  readOn: ISODate;
  kind: ReadingKind;
  reason: string | null;
}

export interface UtilityBillT {
  id: string;
  period: Period;
  total: Decimal;
  energy: Decimal | null;
  demand: Decimal | null;
  vat: Decimal | null;
  other: Decimal | null;
  issuedOn: ISODate;
  dueOn: ISODate;
  expenseId: string | null;
}

export interface PolicyT {
  id: string;
  kind: PolicyKind;
  rate: Decimal;
  rounding: Rounding;
  effectiveFrom: Period;
  createdAt: string;
}

export interface RunT {
  id: string;
  period: Period;
  billPeriod: Period;
  policyKind: PolicyKind;
  rate: Decimal;
  rounding: Rounding;
  dueOn: ISODate;
  createdAt: string;
}

export interface ChargeT {
  id: string;
  tenancyId: string;
  tenantId: string;
  unitId: string;
  kind: ChargeKind;
  period: Period;
  billPeriod: Period;
  amount: Decimal;
  dueOn: ISODate;
  issuedOn: ISODate;
  label: string;
  units: Decimal | null;
  rate: Decimal | null;
  estimated: boolean;
  reason: string | null;
  sourceId: string | null;
  createdAt: string;
}

export interface AllocationT {
  chargeId: string;
  amount: Decimal;
  auto: boolean;
  createdAt: string;
}

export interface PaymentT {
  id: string;
  tenantId: string;
  amount: Decimal;
  receivedOn: ISODate;
  method: PaymentMethod;
  reference: string | null;
  note: string;
  voided: boolean;
  voidReason: string | null;
  allocations: AllocationT[];
  createdAt: string;
}

export interface CategoryT {
  id: string;
  name: string;
  sortOrder: number;
  archived: boolean;
}

export interface RecurringT {
  id: string;
  categoryId: string;
  description: string;
  amount: Decimal;
  dayOfMonth: number;
  autoPaid: boolean;
  startPeriod: Period;
  endPeriod: Period | null;
}

export interface ExpenseT {
  id: string;
  categoryId: string;
  category: string;
  description: string;
  amount: Decimal;
  date: ISODate;
  status: "PAID" | "UNPAID";
  paidOn: ISODate | null;
  dueOn: ISODate | null;
  recurringId: string | null;
  period: Period | null;
  receiptName: string | null;
  /** Usage month when this expense is a utility bill. */
  utilityPeriod: Period | null;
}

export interface AuditT {
  at: string;
  action: string;
  summary: string;
  reason: string | null;
  actor: string;
}

export interface Book {
  today: ISODate;
  settings: Settings;
  units: UnitT[];
  meters: MeterT[];
  tenants: TenantT[];
  tenancies: TenancyT[];
  readings: ReadingT[];
  utilityBills: UtilityBillT[];
  policies: PolicyT[];
  runs: RunT[];
  charges: ChargeT[];
  payments: PaymentT[];
  expenses: ExpenseT[];
  categories: CategoryT[];
  recurring: RecurringT[];
}

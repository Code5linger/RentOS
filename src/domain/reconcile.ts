// Main-meter reconciliation: what the building's utility bill cost against what tenants were billed.
// Identity: net = billed − bill = rateEffect − commonCost.
import { D, Decimal, type MoneyInput } from "./money";

export type Verdict = "less" | "about" | "more";
export const VERDICT_TEXT: Record<Verdict, string> = {
  less: "Recovering less than the actual cost",
  about: "Recovering about the actual cost",
  more: "Recovering more than the actual cost",
};

export interface ReconcileInput {
  mainUnits: MoneyInput;
  bill: MoneyInput;
  tenantUnits: MoneyInput;
  vacantUnits: MoneyInput;
  billed: MoneyInput;
  /** "About break-even" band, in percent either side of 100%. */
  bandPct: MoneyInput;
}

export interface Reconciliation {
  mainUnits: Decimal;
  bill: Decimal;
  tenantUnits: Decimal;
  vacantUnits: Decimal;
  /** Common areas (pump, stair lights, guard room) and anything not metered. Negative = sub-meters exceed main. */
  unallocated: Decimal;
  /** Real cost of one unit: bill ÷ main-meter units. */
  costPerUnit: Decimal;
  billed: Decimal;
  /** billed ÷ bill */
  recovery: Decimal;
  /** billed − bill */
  net: Decimal;
  /** (unallocated + vacant) × cost: what common areas and empty flats cost the owner. */
  commonCost: Decimal;
  /** billed − tenantUnits × cost: what the rate itself earns or loses against cost. */
  rateEffect: Decimal;
  /** Lowest rate, in ৳0.25 steps, that covers the real cost per unit. */
  breakEven: Decimal;
  verdict: Verdict;
}

export const breakEvenRate = (cost: MoneyInput) => D(cost).times(4).ceil().div(4);

export function reconcile(i: ReconcileInput): Reconciliation {
  const mainUnits = D(i.mainUnits);
  const bill = D(i.bill);
  const tenantUnits = D(i.tenantUnits);
  const vacantUnits = D(i.vacantUnits);
  const billed = D(i.billed);
  const costPerUnit = mainUnits.isPos() ? bill.div(mainUnits) : D(0);
  const unallocated = mainUnits.minus(tenantUnits).minus(vacantUnits);
  const recovery = bill.isPos() ? billed.div(bill) : D(0);
  const net = billed.minus(bill);
  const commonCost = unallocated.plus(vacantUnits).times(costPerUnit);
  const rateEffect = billed.minus(tenantUnits.times(costPerUnit));
  const band = D(i.bandPct).div(100);
  const verdict: Verdict = recovery.lt(D(1).minus(band)) ? "less" : recovery.gt(D(1).plus(band)) ? "more" : "about";
  return {
    mainUnits,
    bill,
    tenantUnits,
    vacantUnits,
    unallocated,
    costPerUnit,
    billed,
    recovery,
    net,
    commonCost,
    rateEffect,
    breakEven: breakEvenRate(costPerUnit),
    verdict,
  };
}

// Money: decimal arithmetic, rounding modes and Taka formatting. Pure, no I/O.
import DecimalBase from "decimal.js";

export const Decimal = DecimalBase.clone({ precision: 34, rounding: DecimalBase.ROUND_HALF_UP });
export type Decimal = InstanceType<typeof Decimal>;
export type MoneyInput = Decimal | string | number | { toString(): string };

export const ZERO = new Decimal(0);
const EPS = new Decimal("0.004");

/** Build a Decimal from anything that prints as a number (Prisma Decimal, string, number). */
export function D(v: MoneyInput | null | undefined): Decimal {
  if (v === null || v === undefined) return ZERO;
  if (v instanceof Decimal) return v;
  return new Decimal(typeof v === "number" ? v : v.toString());
}

export const sum = <T>(xs: readonly T[], f: (x: T) => MoneyInput): Decimal =>
  xs.reduce<Decimal>((s, x) => s.plus(D(f(x))), ZERO);

export const max = (a: Decimal, b: Decimal) => (a.gt(b) ? a : b);
export const min = (a: Decimal, b: Decimal) => (a.lt(b) ? a : b);
export const isPos = (a: Decimal) => a.gt(EPS);
export const isNeg = (a: Decimal) => a.lt(EPS.neg());
export const isZero = (a: Decimal) => !isPos(a) && !isNeg(a);
/** Money to 2 decimal places, half up. */
export const m2 = (a: MoneyInput) => D(a).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

export type Rounding = "NEAREST_1" | "NEAREST_5" | "UP_1" | "NONE";
export const ROUNDINGS: Rounding[] = ["NEAREST_1", "NEAREST_5", "UP_1", "NONE"];
export const ROUNDING_LABEL: Record<Rounding, string> = {
  NEAREST_1: "Nearest ৳1",
  NEAREST_5: "Nearest ৳5",
  UP_1: "Up to the next ৳1",
  NONE: "No rounding (paisa)",
};

/** Round a computed charge once, when it is created. */
export function roundCharge(v: MoneyInput, mode: Rounding): Decimal {
  const x = D(v);
  switch (mode) {
    case "NEAREST_1":
      return x.toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
    case "NEAREST_5":
      return x.div(5).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).times(5);
    case "UP_1":
      return x.toDecimalPlaces(0, Decimal.ROUND_CEIL);
    case "NONE":
      return x.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  }
}

/** Indian/Bangladeshi digit grouping: 1,64,500. */
export function groupLakh(intDigits: string): string {
  if (intDigits.length <= 3) return intDigits;
  const last3 = intDigits.slice(-3);
  let rest = intDigits.slice(0, -3);
  const parts: string[] = [];
  while (rest.length > 2) {
    parts.unshift(rest.slice(-2));
    rest = rest.slice(0, -2);
  }
  if (rest) parts.unshift(rest);
  return parts.join(",") + "," + last3;
}

/** A whole number with lakh grouping, e.g. 2,365. */
export function formatNumber(v: MoneyInput, dp = 0): string {
  const x = D(v).toDecimalPlaces(dp, Decimal.ROUND_HALF_UP);
  const neg = x.isNeg() && !x.isZero();
  const [i, f] = x.abs().toFixed(dp).split(".");
  return (neg ? "−" : "") + groupLakh(i ?? "0") + (f ? "." + f : "");
}

/** ৳1,64,500 — whole taka, minus sign for negatives. Paisa shown only when asked. */
export function formatTaka(v: MoneyInput, opts: { paisa?: boolean } = {}): string {
  const x = D(v);
  const dp = opts.paisa && !x.isInteger() ? 2 : 0;
  const r = x.toDecimalPlaces(dp, Decimal.ROUND_HALF_UP);
  const neg = r.isNeg() && !r.isZero();
  const [i, f] = r.abs().toFixed(dp).split(".");
  return (neg ? "−" : "") + "৳" + groupLakh(i ?? "0") + (f ? "." + f : "");
}

/** +৳120 / −৳5,168 */
export function formatSignedTaka(v: MoneyInput): string {
  const r = D(v).toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
  return (r.gt(0) ? "+" : "") + formatTaka(r);
}

/** ৳12.00 */
export const formatRate = (v: MoneyInput) => "৳" + D(v).toFixed(2);

/** 0.8214 → 82.1% */
export const formatPct = (ratio: MoneyInput) => D(ratio).times(100).toFixed(1) + "%";

/** Parse what a person typed: "1,64,500", "৳ 500", "12.5". Returns null when it isn't a number. */
export function parseMoney(s: string | null | undefined): Decimal | null {
  const t = String(s ?? "").replace(/[,৳\s]/g, "");
  if (!/^-?\d+(\.\d+)?$/.test(t)) return null;
  return new Decimal(t);
}

/** "8,000 credit" style balance wording used across screens. */
export function formatBalance(bal: MoneyInput): string {
  const b = D(bal);
  if (isZero(b)) return "Settled";
  return isNeg(b) ? formatTaka(b.neg()) + " credit" : formatTaka(b);
}

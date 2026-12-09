// Prisma ↔ domain conversions. Dates are stored as DATE and read back as UTC midnight.
import { D, type Decimal } from "@/domain/money";

export const iso = (d: Date) => d.toISOString().slice(0, 10);
export const isoOrNull = (d: Date | null | undefined) => (d ? iso(d) : null);
export const toDate = (s: string) => new Date(s + "T00:00:00.000Z");
export const dec = (v: { toString(): string }) => D(v.toString());
export const decOrNull = (v: { toString(): string } | null | undefined): Decimal | null => (v == null ? null : D(v.toString()));
/** Decimal → string for Prisma writes. */
export const money = (v: Decimal | number | string) => D(v).toFixed(2);
export const rate4 = (v: Decimal | number | string) => D(v).toFixed(4);

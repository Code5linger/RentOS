import "server-only";
// Shapes domain data into plain props for client components.
import type { Book } from "@/domain/book";
import type { Ledger } from "@/domain/ledger";
import { activeTenants } from "@/domain/tenancy";
import { daysBetween } from "@/domain/dates";
import type { PayTenant } from "@/components/RecordPayment";

export function payTenants(book: Book, ledger: Ledger): PayTenant[] {
  return activeTenants(book).map((v) => ({
    id: v.tenant.id,
    flat: v.unit.label,
    name: v.tenant.name,
    balance: ledger.balance(v.tenant.id).toFixed(2),
    method: v.tenant.preferredMethod,
    open: ledger.openCharges(v.tenant.id).map((c) => ({
      chargeId: c.id,
      label: c.label,
      dueOn: c.dueOn,
      open: ledger.open(c).toFixed(2),
      overdueDays: ledger.isOverdue(c) ? daysBetween(c.dueOn, book.today) : null,
    })),
  }));
}

import { vacantUnits } from "@/domain/tenancy";
import type { VacantFlat } from "@/components/TenantForms";

/** Vacant flats with listed rent and the latest meter reading (to pre-fill an opening reading). */
export function vacantFlats(book: Book): VacantFlat[] {
  return vacantUnits(book).map((u) => ({ id: u.id, label: u.label, floor: u.floor, rent: u.defaultRent.toFixed(2), lastReading: lastReading(book, u.id) }));
}

export function lastReading(book: Book, unitId: string): string {
  const meter = book.meters.filter((m) => m.unitId === unitId && !m.retiredOn).sort((a, b) => a.firstPeriod.localeCompare(b.firstPeriod)).at(-1);
  if (!meter) return "";
  const r = book.readings.filter((x) => x.meterId === meter.id).sort((a, b) => a.period.localeCompare(b.period)).at(-1);
  return (r ? r.value : meter.openingReading).toFixed(0);
}

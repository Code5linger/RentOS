"use client";
/** Filters #tbody rows by the data-q search string on their first cell. */
export function TenantSearch() {
  return (
    <input
      placeholder="Search name, phone or flat"
      aria-label="Search tenants"
      style={{ maxWidth: 300, minHeight: 36, fontSize: 15 }}
      onChange={(e) => {
        const q = e.target.value.trim().toLowerCase();
        document.querySelectorAll<HTMLTableCellElement>("#tbody td[data-q]").forEach((c) => {
          const r = c.closest("tr");
          if (r) r.hidden = !!q && !(c.dataset.q ?? "").includes(q);
        });
      }}
    />
  );
}

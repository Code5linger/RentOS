"use client";
import { useRouter } from "next/navigation";

export function ReportPicker({
  tab,
  params,
  tenants,
  months,
}: {
  tab: "tenant" | "compare";
  params: Record<string, string>;
  tenants: { id: string; label: string }[];
  months: { k: string; label: string }[];
}) {
  const router = useRouter();
  const go = (k: string, v: string) => router.push(`/reports?${new URLSearchParams({ ...params, [k]: v }).toString()}`, { scroll: false });
  return (
    <div className="row noprint" style={{ marginBottom: 12 }}>
      {tab === "tenant" ? (
        <select style={{ width: "auto" }} value={params.t} onChange={(e) => go("t", e.target.value)} aria-label="Tenant">
          {tenants.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </select>
      ) : null}
      <select style={{ width: "auto" }} value={params.from} onChange={(e) => go("from", e.target.value)} aria-label="From">
        {months.map((m) => (
          <option key={m.k} value={m.k}>
            From {m.label}
          </option>
        ))}
      </select>
      <select style={{ width: "auto" }} value={params.to} onChange={(e) => go("to", e.target.value)} aria-label="To">
        {months.map((m) => (
          <option key={m.k} value={m.k}>
            To {m.label}
          </option>
        ))}
      </select>
    </div>
  );
}

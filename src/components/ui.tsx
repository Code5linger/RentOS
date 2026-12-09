// Server-safe presentational pieces shared by every screen.
import Link from "next/link";
import type { ReactNode } from "react";
import { STATUS_LABEL, type FlatStatus } from "@/domain/ledger";

export const STATUS_COLOR: Record<FlatStatus, string> = {
  paid: "var(--ok)",
  partial: "var(--warn)",
  overdue: "var(--bad)",
  unpaid: "var(--faint)",
  former: "var(--line)",
};

export function StatusPill({ status }: { status: FlatStatus }) {
  return <span className={`pill ${status}`}>{STATUS_LABEL[status]}</span>;
}

export function Kpi({ label, value, sub, tone, subTone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: string; subTone?: string }) {
  return (
    <div className="kpi">
      <div className="l">{label}</div>
      <div className={`v ${tone ?? ""}`}>{value}</div>
      {sub ? <div className={`s ${subTone ?? ""}`}>{sub}</div> : null}
    </div>
  );
}

export function Head({ title, sub, children, back }: { title: ReactNode; sub?: ReactNode; children?: ReactNode; back?: { href: string; label: string } }) {
  return (
    <div className="head">
      <div>
        {back ? (
          <Link href={back.href} className="small" style={{ textDecoration: "none" }}>
            ← {back.label}
          </Link>
        ) : null}
        <h1 style={back ? { marginTop: 6 } : undefined}>{title}</h1>
        {sub ? <p className="sub">{sub}</p> : null}
      </div>
      {children ? <div className="row noprint">{children}</div> : null}
    </div>
  );
}

/** A segmented control of links (server-rendered filters). */
export function SegLinks({ items, current }: { items: { href: string; label: ReactNode; key: string }[]; current: string }) {
  return (
    <div className="segc noprint">
      {items.map((i) => (
        <Link key={i.key} href={i.href} aria-current={i.key === current ? "page" : undefined} scroll={false}>
          {i.label}
        </Link>
      ))}
    </div>
  );
}

export const Faint = ({ children = "—" }: { children?: ReactNode }) => <span className="faint">{children}</span>;

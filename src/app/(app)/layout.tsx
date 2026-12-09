import Link from "next/link";
import { Nav, StackLabels, ToastProvider } from "@/components/client";
import { Icon, Logo } from "@/components/icons";
import { requireUser } from "@/server/auth";
import { getBook } from "@/server/book";
import { ensureMonth } from "@/server/ensure";
import { ledgerOf } from "@/domain/ledger";
import { activeTenants } from "@/domain/tenancy";
import { defaultElectricityPeriod, electricityMonth } from "@/domain/electricity";
import { daysInMonth, formatDate, monthLabel, periodOf } from "@/domain/dates";
import { logout } from "@/server/actions/auth";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  await requireUser();
  // Idempotent: creates this month's rent charges and recurring expenses if they are missing.
  await ensureMonth();
  const book = await getBook();
  const ledger = ledgerOf(book);
  const overdue = activeTenants(book).filter((v) => ledger.overdue(v.tenant.id).length).length;
  const em = electricityMonth(book, defaultElectricityPeriod(book), ledger);
  const elecPending = em.generated || em.period >= periodOf(book.today) ? 0 : em.needs.length || 1;
  const dayOfMonth = Number(book.today.slice(8, 10));
  const label = monthLabel(periodOf(book.today));
  const totalDays = daysInMonth(periodOf(book.today));
  return (
    <ToastProvider>
      <header className="top">
        <div className="topin">
          <Link className="brand" href="/">
            <Logo />
            <b>RentOS</b>
          </Link>
          <Nav
            items={[
              { href: "/", label: "Overview" },
              { href: "/tenants", label: "Tenants", badge: overdue },
              { href: "/electricity", label: "Electricity", badge: elecPending, warn: true },
              { href: "/dues", label: "Rent & dues" },
              { href: "/expenses", label: "Expenses" },
              { href: "/reports", label: "Reports" },
              { href: "/settings", label: "Settings" },
            ]}
          />
          <div className="topright">
            <span
              className="month"
              style={{ "--p": `${(dayOfMonth / totalDays) * 100}%` } as React.CSSProperties}
              role="progressbar"
              aria-label="Days elapsed this month"
              aria-valuemin={0}
              aria-valuemax={totalDays}
              aria-valuenow={dayOfMonth}
              title={`Day ${dayOfMonth} of ${totalDays}`}
            >
              <span className="fill" />
              <span className="t sizer"><Icon name="cal" />{label}</span>
              <span className="t base"><Icon name="cal" />{label}</span>
              <span className="t inv" aria-hidden="true"><Icon name="cal" />{label}</span>
            </span>
            <form action={logout}>
              <button className="btn ghost sm" title="Sign out" aria-label="Sign out">
                <Icon name="logout" />
              </button>
            </form>
          </div>
        </div>
      </header>
      <main>{children}</main>
      <p className="foot">
        {book.settings.name} · today is {formatDate(book.today)} (Asia/Dhaka)
      </p>
      <StackLabels />
    </ToastProvider>
  );
}

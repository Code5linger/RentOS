import Link from "next/link";
import { getBook } from "@/server/book";
import { payTenants, vacantFlats } from "@/server/views";
import { ledgerOf } from "@/domain/ledger";
import { activeTenants, formerTenants, type TenantView } from "@/domain/tenancy";
import { formatTaka, isNeg, isPos } from "@/domain/money";
import { formatDate, periodOf } from "@/domain/dates";
import { rentFor } from "@/domain/tenancy";
import { Head, SegLinks, STATUS_COLOR, StatusPill, Faint } from "@/components/ui";
import { Icon } from "@/components/icons";
import { PayButton } from "@/components/RecordPayment";
import { AddTenantButton } from "@/components/TenantForms";
import { RowLink } from "@/components/client";
import { TenantSearch } from "@/components/TenantSearch";
import { STATUS_LABEL } from "@/domain/ledger";

export const metadata = { title: "Tenants" };

export default async function TenantsPage({ searchParams }: { searchParams: Promise<{ view?: string; show?: string }> }) {
  const sp = await searchParams;
  const view = sp.view === "building" ? "building" : "list";
  const show = sp.show === "former" ? "former" : "active";
  const book = await getBook();
  const ledger = ledgerOf(book);
  const P = periodOf(book.today);
  const active = activeTenants(book);
  const former = formerTenants(book);
  const vacant = vacantFlats(book);
  const pay = payTenants(book, ledger);
  const rows: TenantView[] = show === "active" ? active : former;
  const q = (extra: Record<string, string>) => "/tenants?" + new URLSearchParams({ view, show, ...extra }).toString();

  return (
    <>
      <Head title="Tenants" sub={`${active.length} active · ${vacant.length} vacant · ${former.length} former, history kept`}>
        <SegLinks
          current={view}
          items={[
            { key: "list", label: "List", href: q({ view: "list" }) },
            { key: "building", label: "Building", href: q({ view: "building" }) },
          ]}
        />
        <AddTenantButton
          flats={vacant}
          today={book.today}
          dueDay={book.settings.rentDueDay}
          label={
            <>
              <Icon name="plus" />
              Add tenant
            </>
          }
        />
      </Head>

      {view === "list" ? (
        <section className="card">
          <div className="ch">
            <TenantSearch />
            <SegLinks
              current={show}
              items={[
                { key: "active", label: `Active · ${active.length}`, href: q({ show: "active" }) },
                { key: "former", label: `Former · ${former.length}`, href: q({ show: "former" }) },
              ]}
            />
          </div>
          <div className="scroll">
            <table className="stack">
              <thead>
                <tr>
                  <th>Flat</th>
                  <th>Tenant</th>
                  <th className="num">Rent</th>
                  <th>This month</th>
                  <th className="num">Balance</th>
                  <th></th>
                </tr>
              </thead>
              <tbody id="tbody">
                {rows.map((v) => {
                  const s = ledger.status(v.tenant.id, P, v.active);
                  const b = ledger.balance(v.tenant.id);
                  return (
                    <RowLink key={v.tenant.id} href={`/tenants/${v.tenant.id}`}>
                      <td className="b" data-q={`${v.tenant.name} ${v.tenant.phone} ${v.unit.label}`.toLowerCase()}>
                        {v.unit.label}
                      </td>
                      <td>
                        <div>{v.tenant.name}</div>
                        <div className="small muted tn">
                          {v.tenant.phone}
                          {v.tenancy.endDate ? ` · ${v.active ? "leaves" : "left"} ${formatDate(v.tenancy.endDate)}` : ""}
                        </div>
                      </td>
                      <td className="num">{formatTaka(rentFor(v.tenancy, P) ?? rentFor(v.tenancy, v.tenancy.endDate?.slice(0, 7) ?? P) ?? 0)}</td>
                      <td>
                        <StatusPill status={s} />
                      </td>
                      <td className={`num ${isPos(b) && s === "overdue" ? "bad" : isNeg(b) ? "ok" : ""}`}>
                        {isNeg(b) ? `${formatTaka(b.neg())} credit` : isPos(b) ? formatTaka(b) : <Faint />}
                      </td>
                      <td className="num">{v.active ? <PayButton tenants={pay} today={book.today} tenantId={v.tenant.id} className="btn sm out" /> : null}</td>
                    </RowLink>
                  );
                })}
                {!rows.length ? (
                  <tr>
                    <td colSpan={6} className="empty">
                      No tenants here.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </section>
      ) : (
        <section className="card pad">
          <div className="bld">
            {[...new Set(book.units.map((u) => u.floor))]
              .sort((a, b) => b - a)
              .map((fl) => {
                const us = book.units.filter((u) => u.floor === fl).sort((a, b) => a.sortOrder - b.sortOrder);
                return (
                  <div className="fl-row" key={fl} style={{ ["--cols" as string]: Math.max(2, us.length) }}>
                    <span>{fl === 0 ? "Ground" : `Floor ${fl}`}</span>
                    {us.map((u) => {
                      const v = active.find((x) => x.unit.id === u.id);
                      if (!v)
                        return (
                          <AddTenantButton
                            key={u.id}
                            flats={vacant}
                            unitId={u.id}
                            today={book.today}
                            dueDay={book.settings.rentDueDay}
                            className="flat"
                            label={
                              <>
                                <b>
                                  {u.label} <span className="faint" style={{ fontWeight: 500 }}>Vacant</span>
                                </b>
                                <span className="small">Listed at {formatTaka(u.defaultRent)} · Add tenant</span>
                              </>
                            }
                          />
                        );
                      const s = ledger.status(v.tenant.id, P, true);
                      const b = ledger.balance(v.tenant.id);
                      return (
                        <Link key={u.id} className="flat" href={`/tenants/${v.tenant.id}`} style={{ ["--s" as string]: STATUS_COLOR[s] }}>
                          <b>
                            {u.label} · {v.tenant.name}
                          </b>
                          <span className="small">
                            {STATUS_LABEL[s]}
                            {isPos(b) ? ` · owes ${formatTaka(b)}` : isNeg(b) ? ` · ${formatTaka(b.neg())} credit` : ""}
                          </span>
                        </Link>
                      );
                    })}
                  </div>
                );
              })}
            <div className="fl-row">
              <span>Ground</span>
              <div className="flat" style={{ gridColumn: "span 2", cursor: "default", ["--s" as string]: "var(--line)" }}>
                <b className="faint">Parking, guard room, water pump</b>
                <span className="small">Common area · consumption shows as unallocated on Electricity</span>
              </div>
            </div>
          </div>
        </section>
      )}
    </>
  );
}

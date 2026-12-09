import { getBook, loadAudit } from "@/server/book";
import { currentUser } from "@/server/auth";
import { electricityPeriods, metersFor, standingPolicy } from "@/domain/electricity";
import { addMonths, formatDate, monthLabel, periodOf } from "@/domain/dates";
import { formatTaka } from "@/domain/money";
import { Head } from "@/components/ui";
import { CategoryList, FlatButton, PasswordForm, PolicyForm, PropertyForm, ReplaceMeterButton } from "@/components/SettingsForms";

export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  const book = await getBook();
  const user = await currentUser();
  const audit = await loadAudit(book.settings.propertyId, 40);
  const P = periodOf(book.today);
  const lastRun = book.runs.map((r) => r.period).sort().at(-1) ?? "";
  const from = electricityPeriods(book).find((p) => p > lastRun) ?? addMonths(P, -1);
  const pol = standingPolicy(book.policies, from);
  const s = book.settings;
  const prop = {
    name: s.name,
    address: s.address,
    rentDueDay: s.rentDueDay,
    graceDays: s.graceDays,
    electricityDueDays: s.electricityDueDays,
    bandPct: s.bandPct.toNumber(),
    payToLine: s.payToLine,
    mainMeterLabel: s.mainMeterLabel,
  };
  const units = [...book.units].sort((a, b) => a.sortOrder - b.sortOrder);
  const main = metersFor(book, null, P).at(-1);

  return (
    <>
      <Head title="Settings" sub="Defaults that drive the calculations. Changes apply forward; history keeps the values it was made with." />
      <div className="g2">
        <div className="v">
          <section className="card">
            <div className="ch">
              <h2>Electricity billing</h2>
            </div>
            <PolicyForm kind={pol?.kind === "ACTUAL" ? "ACTUAL" : "FIXED"} rate={pol ? pol.rate.toFixed(2) : "12.00"} rounding={pol?.rounding ?? "NEAREST_1"} from={`${monthLabel(from)} usage`} />
          </section>
          <section className="card">
            <div className="ch">
              <h2>Rent and bills</h2>
            </div>
            <PropertyForm p={prop} part="rent" />
          </section>
          <section className="card">
            <div className="ch">
              <h2>Expense categories</h2>
              <p>Hidden ones stay on old expenses</p>
            </div>
            <CategoryList categories={book.categories} />
          </section>
          <section className="card">
            <div className="ch">
              <h2>Account</h2>
              <p>{user?.email}</p>
            </div>
            <PasswordForm />
          </section>
        </div>
        <div className="v">
          <section className="card">
            <div className="ch">
              <h2>Property and flats</h2>
              <p>
                {units.length} flats · {new Set(units.map((u) => u.floor)).size} floors
              </p>
            </div>
            <PropertyForm p={prop} part="property" />
            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    <th>Flat</th>
                    <th>Floor</th>
                    <th>Sub-meter</th>
                    <th className="num">Listed rent</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {units.map((u) => {
                    const m = metersFor(book, u.id, P).at(-1);
                    return (
                      <tr key={u.id}>
                        <td className="b">{u.label}</td>
                        <td>{u.floor}</td>
                        <td className="tn">{m?.serial ?? <span className="faint">None</span>}</td>
                        <td className="num">{formatTaka(u.defaultRent)}</td>
                        <td className="num">
                          <FlatButton flat={{ id: u.id, label: u.label, floor: u.floor, rent: u.defaultRent.toFixed(2), meter: m?.serial ?? "" }} label="Edit" />
                          {m ? <ReplaceMeterButton unitId={u.id} label={u.label} serial={m.serial} today={book.today} /> : null}
                        </td>
                      </tr>
                    );
                  })}
                  <tr>
                    <td>Main</td>
                    <td>Ground</td>
                    <td className="tn">{main?.serial ?? s.mainMeterLabel}</td>
                    <td></td>
                    <td className="num">{main ? <ReplaceMeterButton unitId="" label="main meter" serial={main.serial} today={book.today} /> : null}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div className="pad">
              <FlatButton label="+ Add flat" className="btn" />
            </div>
          </section>
          <section className="card">
            <div className="ch">
              <h2>Change history</h2>
              <p>Every financial change, newest first</p>
            </div>
            {audit.map((a, i) => (
              <div className="task" style={{ cursor: "default" }} key={i}>
                <span className="dot" />
                <span>
                  <span className="t">{a.action}</span>
                  <br />
                  <span className="m">
                    {a.summary}
                    {a.reason ? ` · reason: ${a.reason}` : ""} · {formatDate(a.at.slice(0, 10))}{" "}
                    {new Date(a.at).toLocaleTimeString("en-GB", { timeZone: "Asia/Dhaka", hour: "2-digit", minute: "2-digit" })} · {a.actor}
                  </span>
                </span>
              </div>
            ))}
            {!audit.length ? <div className="empty">No changes recorded yet.</div> : null}
          </section>
        </div>
      </div>
    </>
  );
}

"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Modal, useAction } from "./client";
import { addTenant, editTenant, moveFlat, moveOut, settleDeposit } from "@/server/actions/tenants";
import { D, formatTaka, isPos, parseMoney } from "@/domain/money";
import { addDays, dueDateIn, formatDate, monthLabel, periodOf, prorateRent } from "@/domain/dates";
import { METHOD_LABEL, RECEIVE_METHODS, type PaymentMethod } from "@/domain/book";

export interface VacantFlat {
  id: string;
  label: string;
  floor: number;
  rent: string;
  lastReading: string;
}

function Foot({ onClose, label, pending, disabled }: { onClose: () => void; label: string; pending: boolean; disabled?: boolean }) {
  return (
    <>
      <button type="button" className="btn" onClick={onClose}>
        Cancel
      </button>
      <button className="btn pri" disabled={pending || disabled}>
        {pending ? "Saving…" : label}
      </button>
    </>
  );
}

export function AddTenantModal({ flats, unitId, today, dueDay, onClose }: { flats: VacantFlat[]; unitId?: string; today: string; dueDay: number; onClose: () => void }) {
  const router = useRouter();
  const first = flats.find((f) => f.id === unitId) ?? flats[0]!;
  const [f, setF] = useState({
    name: "",
    phone: "",
    nid: "",
    unitId: first.id,
    rent: D(first.rent).toFixed(0),
    deposit: D(first.rent).times(2).toFixed(0),
    moveIn: today,
    openingReading: first.lastReading,
    leaseEnd: "",
    method: "BKASH" as PaymentMethod,
    notes: "",
  });
  const { call, pending, error } = useAction();
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const rent = parseMoney(f.rent);
  let preview = "";
  if (rent && isPos(rent) && f.moveIn) {
    const p = periodOf(f.moveIn);
    const pr = prorateRent(rent, p, f.moveIn, null);
    const due0 = dueDateIn(p, dueDay);
    const due = !pr.full && addDays(f.moveIn, 7) > due0 ? addDays(f.moveIn, 7) : due0;
    preview = pr.full
      ? `Full ${monthLabel(p)} rent of ${formatTaka(rent)}, due ${formatDate(due)}.`
      : `First month is prorated: ${pr.days} of ${pr.daysInMonth} days × ${formatTaka(rent)} = ${formatTaka(pr.amount)}, due ${formatDate(due)}.`;
    if (p > periodOf(today)) preview = `Rent starts in ${monthLabel(p)}: ${preview}`;
  }
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title="Add tenant"
      onSubmit={() => call(() => addTenant(f), (r) => { onClose(); const id = (r.data as { tenantId?: string } | undefined)?.tenantId; if (id) router.push(`/tenants/${id}`); })}
      footer={<Foot onClose={onClose} label="Add tenant" pending={pending} />}
    >
      <div className="fg">
        <label className="f w2">
          <span>Full name</span>
          <input value={f.name} onChange={set("name")} autoComplete="off" autoFocus />
        </label>
        <label className="f">
          <span>Phone</span>
          <input value={f.phone} onChange={set("phone")} inputMode="tel" placeholder="01XXX-XXXXXX" />
        </label>
        <label className="f">
          <span>Flat</span>
          <select
            value={f.unitId}
            onChange={(e) => {
              const x = flats.find((v) => v.id === e.target.value)!;
              setF({ ...f, unitId: x.id, rent: D(x.rent).toFixed(0), deposit: D(x.rent).times(2).toFixed(0), openingReading: x.lastReading });
            }}
          >
            {flats.map((x) => (
              <option key={x.id} value={x.id}>
                {x.label} · floor {x.floor}
              </option>
            ))}
          </select>
        </label>
        <label className="f">
          <span>Monthly rent (৳)</span>
          <input value={f.rent} onChange={set("rent")} inputMode="numeric" />
        </label>
        <label className="f">
          <span>Security deposit (৳)</span>
          <input value={f.deposit} onChange={set("deposit")} inputMode="numeric" />
        </label>
        <label className="f">
          <span>Move-in date</span>
          <input type="date" value={f.moveIn} onChange={set("moveIn")} />
        </label>
        <label className="f">
          <span>Opening meter reading</span>
          <input value={f.openingReading} onChange={set("openingReading")} inputMode="numeric" />
        </label>
        <label className="f">
          <span>
            Lease end <span className="faint">(optional)</span>
          </span>
          <input type="date" value={f.leaseEnd} onChange={set("leaseEnd")} />
        </label>
        <label className="f">
          <span>Usually pays by</span>
          <select value={f.method} onChange={set("method")}>
            {RECEIVE_METHODS.map((m) => (
              <option key={m} value={m}>
                {METHOD_LABEL[m]}
              </option>
            ))}
          </select>
        </label>
        <label className="f w2">
          <span>
            National ID <span className="faint">(optional)</span>
          </span>
          <input value={f.nid} onChange={set("nid")} autoComplete="off" />
        </label>
        <label className="f w2">
          <span>Notes</span>
          <textarea value={f.notes} onChange={set("notes")} />
        </label>
      </div>
      {preview ? (
        <div className="note plain">
          {preview} The deposit is recorded as money held, not income. Electricity is billed from the opening reading, so earlier use stays the owner&apos;s cost.
        </div>
      ) : null}
      {error ? <div className="note bad">{error}</div> : null}
    </Modal>
  );
}

export interface EditableTenant {
  id: string;
  name: string;
  phone: string;
  nid: string;
  method: PaymentMethod;
  notes: string;
  leaseEnd: string;
  rent: string;
  nextRent: string;
  nextFrom: string;
  flat: string;
  balance: string;
  deposit: string;
}

export function EditTenantModal({ t, onClose }: { t: EditableTenant; onClose: () => void }) {
  const [f, setF] = useState({ name: t.name, phone: t.phone, nid: t.nid, method: t.method, notes: t.notes, leaseEnd: t.leaseEnd, newRent: D(t.nextRent || t.rent).toFixed(0) });
  const { call, pending, error } = useAction();
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const changed = !D(f.newRent || 0).eq(D(t.nextRent || t.rent));
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Edit ${t.name}`}
      onSubmit={() => call(() => editTenant({ tenantId: t.id, ...f, newRent: changed ? f.newRent : "", rentFrom: t.nextFrom }), onClose)}
      footer={<Foot onClose={onClose} label="Save changes" pending={pending} />}
    >
      <div className="fg">
        <label className="f w2">
          <span>Name</span>
          <input value={f.name} onChange={set("name")} />
        </label>
        <label className="f">
          <span>Phone</span>
          <input value={f.phone} onChange={set("phone")} inputMode="tel" />
        </label>
        <label className="f">
          <span>Usually pays by</span>
          <select value={f.method} onChange={set("method")}>
            {RECEIVE_METHODS.map((m) => (
              <option key={m} value={m}>
                {METHOD_LABEL[m]}
              </option>
            ))}
          </select>
        </label>
        <label className="f">
          <span>Lease end</span>
          <input type="date" value={f.leaseEnd} onChange={set("leaseEnd")} />
        </label>
        <label className="f">
          <span>National ID</span>
          <input value={f.nid} onChange={set("nid")} />
        </label>
        <label className="f w2">
          <span>Monthly rent from {monthLabel(t.nextFrom)} (৳)</span>
          <input value={f.newRent} onChange={set("newRent")} inputMode="numeric" />
        </label>
        <label className="f w2">
          <span>Notes</span>
          <textarea value={f.notes} onChange={set("notes")} />
        </label>
      </div>
      <div className="note plain">
        A rent change takes effect from the next unbilled month, {monthLabel(t.nextFrom)}. Earlier months stay at {formatTaka(t.rent)}.
      </div>
      {error ? <div className="note bad">{error}</div> : null}
    </Modal>
  );
}

export function MoveFlatModal({ t, flats, today, closingDefault, onClose }: { t: EditableTenant; flats: VacantFlat[]; today: string; closingDefault: string; onClose: () => void }) {
  const [f, setF] = useState({ unitId: flats[0]?.id ?? "", date: today, rent: D(flats[0]?.rent ?? 0).toFixed(0), closingReading: closingDefault, openingReading: flats[0]?.lastReading ?? "" });
  const { call, pending, error } = useAction();
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Move ${t.name} to another flat`}
      onSubmit={() => call(() => moveFlat({ tenantId: t.id, ...f }), onClose)}
      footer={<Foot onClose={onClose} label="Move tenant" pending={pending} disabled={!flats.length} />}
    >
      {flats.length ? (
        <div className="fg">
          <label className="f">
            <span>New flat</span>
            <select
              value={f.unitId}
              onChange={(e) => {
                const x = flats.find((v) => v.id === e.target.value)!;
                setF({ ...f, unitId: x.id, rent: D(x.rent).toFixed(0), openingReading: x.lastReading });
              }}
            >
              {flats.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.label} · listed {formatTaka(x.rent)}
                </option>
              ))}
            </select>
          </label>
          <label className="f">
            <span>Move date</span>
            <input type="date" value={f.date} onChange={set("date")} />
          </label>
          <label className="f">
            <span>Rent in the new flat (৳)</span>
            <input value={f.rent} onChange={set("rent")} inputMode="numeric" />
          </label>
          <span />
          <label className="f">
            <span>Closing reading, {t.flat}</span>
            <input value={f.closingReading} onChange={set("closingReading")} inputMode="numeric" placeholder="Reading on move date" />
          </label>
          <label className="f">
            <span>Opening reading, new flat</span>
            <input value={f.openingReading} onChange={set("openingReading")} inputMode="numeric" placeholder="Reading on move date" />
          </label>
        </div>
      ) : (
        <div className="note warn">No flat is vacant. Record a move-out first.</div>
      )}
      <div className="note plain">
        Ends the tenancy in {t.flat} and starts a new one, so each flat&apos;s rent and electricity history stays exact. Unused rent days in {t.flat} come back as a credit. The
        balance moves with the tenant; the deposit carries over.
      </div>
      {error ? <div className="note bad">{error}</div> : null}
    </Modal>
  );
}

export function MoveOutModal({ t, today, onClose }: { t: EditableTenant; today: string; onClose: () => void }) {
  const [f, setF] = useState({ date: today, closingReading: "" });
  const { call, pending, error } = useAction();
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Record move-out · ${t.name}`}
      onSubmit={() => call(() => moveOut({ tenantId: t.id, ...f }), onClose)}
      footer={<Foot onClose={onClose} label="Record move-out" pending={pending} />}
    >
      <div className="fg">
        <label className="f">
          <span>Last day in the flat</span>
          <input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
        </label>
        <label className="f">
          <span>Final meter reading</span>
          <input value={f.closingReading} onChange={(e) => setF({ ...f, closingReading: e.target.value })} inputMode="numeric" placeholder="Reading on that day" />
        </label>
      </div>
      <div className="note plain" style={{ marginTop: 14 }}>
        Balance today {formatTaka(t.balance)}. Deposit held {formatTaka(t.deposit)}. Unused rent days are credited. The final electricity bill comes with the next bill run;
        then settle the deposit from this tenant&apos;s page. {t.name}&apos;s full ledger stays on record as a former tenant.
      </div>
      {error ? <div className="note bad">{error}</div> : null}
    </Modal>
  );
}

export function SettleDepositModal({ t, today, onClose }: { t: EditableTenant; today: string; onClose: () => void }) {
  const [date, setDate] = useState(today);
  const { call, pending, error } = useAction();
  const bal = D(t.balance);
  const held = D(t.deposit);
  const deduct = isPos(bal) ? (bal.lt(held) ? bal : held) : D(0);
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Settle deposit · ${t.name}`}
      onSubmit={() => call(() => settleDeposit({ tenantId: t.id, date }), onClose)}
      footer={<Foot onClose={onClose} label="Settle deposit" pending={pending} />}
    >
      <label className="f">
        <span>Date</span>
        <input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} />
      </label>
      <dl className="kv" style={{ marginTop: 14 }}>
        <dt>Deposit held</dt>
        <dd>{formatTaka(held)}</dd>
        <dt>Deducted for what is owed</dt>
        <dd>{formatTaka(deduct)}</dd>
        <dt>To refund</dt>
        <dd className="b">{formatTaka(held.minus(deduct))}</dd>
      </dl>
      {isPos(bal.minus(held)) ? <div className="note warn">The deposit doesn&apos;t cover everything: {formatTaka(bal.minus(held))} will still be owed.</div> : null}
      {error ? <div className="note bad">{error}</div> : null}
    </Modal>
  );
}

/** Buttons for the tenant page header, each opening its modal. */
export function TenantActions({ t, flats, today, closingDefault, active, canSettle }: { t: EditableTenant; flats: VacantFlat[]; today: string; closingDefault: string; active: boolean; canSettle: boolean }) {
  const [open, setOpen] = useState<"" | "edit" | "move" | "out" | "settle">("");
  const close = () => setOpen("");
  return (
    <>
      <button type="button" className="btn" onClick={() => setOpen("edit")}>
        Edit
      </button>
      {active ? (
        <>
          <button type="button" className="btn" onClick={() => setOpen("move")}>
            Move flat
          </button>
          <button type="button" className="btn" onClick={() => setOpen("out")}>
            Move out
          </button>
        </>
      ) : null}
      {canSettle ? (
        <button type="button" className="btn out" onClick={() => setOpen("settle")}>
          Settle deposit
        </button>
      ) : null}
      {open === "edit" ? <EditTenantModal t={t} onClose={close} /> : null}
      {open === "move" ? <MoveFlatModal t={t} flats={flats} today={today} closingDefault={closingDefault} onClose={close} /> : null}
      {open === "out" ? <MoveOutModal t={t} today={today} onClose={close} /> : null}
      {open === "settle" ? <SettleDepositModal t={t} today={today} onClose={close} /> : null}
    </>
  );
}

export function AddTenantButton({ flats, unitId, today, dueDay, label, className = "btn pri" }: { flats: VacantFlat[]; unitId?: string; today: string; dueDay: number; label: React.ReactNode; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)} disabled={!flats.length} title={flats.length ? undefined : "Every flat is occupied. Record a move-out first."}>
        {label}
      </button>
      {open ? <AddTenantModal flats={flats} unitId={unitId} today={today} dueDay={dueDay} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

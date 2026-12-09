"use client";
import { useState } from "react";
import { Modal, useAction } from "./client";
import { changePassword, replaceMeter, saveCategory, saveFlat, saveProperty, saveStandingPolicy } from "@/server/actions/settings";
import { ROUNDING_LABEL, ROUNDINGS, type Rounding } from "@/domain/money";

export interface PropertyProps {
  name: string;
  address: string;
  rentDueDay: number;
  graceDays: number;
  electricityDueDays: number;
  bandPct: number;
  payToLine: string;
  mainMeterLabel: string;
}

export function PolicyForm({ kind, rate, rounding, from }: { kind: "FIXED" | "ACTUAL"; rate: string; rounding: Rounding; from: string }) {
  const [f, setF] = useState({ kind, rate, rounding });
  const { call, pending, error } = useAction();
  const changed = f.kind !== kind || f.rate !== rate || f.rounding !== rounding;
  return (
    <form
      className="pad v"
      onSubmit={(e) => {
        e.preventDefault();
        void call(() => saveStandingPolicy(f));
      }}
    >
      {(
        [
          ["FIXED", "Standing rate", "One rate per kWh for every tenant, every month, until you change it."],
          ["ACTUAL", "Actual cost", "Each month: utility bill ÷ main meter kWh. Tenants pay exactly what a unit costs you; common areas stay with you."],
        ] as const
      ).map(([k, l, d]) => (
        <label className="ck" style={{ alignItems: "flex-start" }} key={k}>
          <input type="radio" name="pol" checked={f.kind === k} onChange={() => setF({ ...f, kind: k })} style={{ marginTop: 3 }} />
          <span>
            <b>{l}</b>
            <br />
            <span className="small muted">{d}</span>
          </span>
        </label>
      ))}
      <p className="small muted" style={{ margin: 0 }}>
        A one-month rate is set on the Electricity page for the month being billed.
      </p>
      <div className="fg">
        <label className="f">
          <span>Standing rate (৳ per kWh)</span>
          <input inputMode="decimal" value={f.rate} onChange={(e) => setF({ ...f, rate: e.target.value })} />
        </label>
        <label className="f">
          <span>Rounding per bill</span>
          <select value={f.rounding} onChange={(e) => setF({ ...f, rounding: e.target.value as Rounding })}>
            {ROUNDINGS.map((r) => (
              <option key={r} value={r}>
                {ROUNDING_LABEL[r]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="hint" style={{ margin: 0 }}>
        A change applies from the next usage month that has not been billed ({from}). Bills already generated keep their rate.
      </p>
      {error ? <div className="note bad">{error}</div> : null}
      {changed ? (
        <button className="btn pri" disabled={pending}>
          Save billing policy
        </button>
      ) : null}
    </form>
  );
}

export function PropertyForm({ p, part }: { p: PropertyProps; part: "rent" | "property" }) {
  const [f, setF] = useState(p);
  const { call, pending, error } = useAction();
  const set = (k: keyof PropertyProps) => (e: { target: { value: string } }) =>
    setF({ ...f, [k]: typeof p[k] === "number" ? (e.target.value === "" ? ("" as never) : Number(e.target.value)) : e.target.value });
  const changed = JSON.stringify(f) !== JSON.stringify(p);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void call(() => saveProperty(f));
      }}
    >
      {part === "rent" ? (
        <div className="pad fg">
          <label className="f">
            <span>Rent due on day</span>
            <input inputMode="numeric" value={f.rentDueDay} onChange={set("rentDueDay")} />
          </label>
          <label className="f">
            <span>Grace days before overdue</span>
            <input inputMode="numeric" value={f.graceDays} onChange={set("graceDays")} />
          </label>
          <label className="f">
            <span>Electricity due, days after billing</span>
            <input inputMode="numeric" value={f.electricityDueDays} onChange={set("electricityDueDays")} />
          </label>
          <label className="f">
            <span>&ldquo;About break-even&rdquo; band (±%)</span>
            <input inputMode="decimal" value={f.bandPct} onChange={set("bandPct")} />
          </label>
          <label className="f w2">
            <span>Payment line printed on bill slips</span>
            <input value={f.payToLine} onChange={set("payToLine")} />
          </label>
          <label className="f w2">
            <span>Payment methods</span>
            <input value="Cash, bKash, Nagad, Bank transfer" disabled />
          </label>
        </div>
      ) : (
        <div className="pad fg">
          <label className="f w2">
            <span>Name</span>
            <input value={f.name} onChange={set("name")} />
          </label>
          <label className="f w2">
            <span>Address</span>
            <input value={f.address} onChange={set("address")} />
          </label>
          <label className="f w2">
            <span>Main meter (utility account)</span>
            <input value={f.mainMeterLabel} onChange={set("mainMeterLabel")} />
          </label>
        </div>
      )}
      {error || changed ? (
        <div className="pad" style={{ paddingTop: 0 }}>
          {error ? <div className="note bad" style={{ marginTop: 0, marginBottom: 10 }}>{error}</div> : null}
          {changed ? (
            <button className="btn pri" disabled={pending}>
              Save
            </button>
          ) : null}
        </div>
      ) : null}
    </form>
  );
}

export interface FlatProps {
  id: string;
  label: string;
  floor: number;
  rent: string;
  meter: string;
}

export function FlatButton({ flat, label, className = "btn sm ghost" }: { flat?: FlatProps; label: string; className?: string }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ label: flat?.label ?? "", floor: String(flat?.floor ?? ""), defaultRent: flat ? Number(flat.rent).toFixed(0) : "", meterSerial: "", openingReading: "" });
  const { call, pending, error } = useAction();
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        {label}
      </button>
      {open ? (
        <Modal
          open
          onOpenChange={setOpen}
          title={flat ? `Flat ${flat.label}` : "Add flat"}
          onSubmit={() => call(() => saveFlat({ unitId: flat?.id ?? "", ...f }), () => setOpen(false))}
          footer={
            <>
              <button type="button" className="btn" onClick={() => setOpen(false)}>
                Cancel
              </button>
              <button className="btn pri" disabled={pending}>
                Save
              </button>
            </>
          }
        >
          <div className="fg">
            <label className="f">
              <span>Label</span>
              <input value={f.label} onChange={set("label")} placeholder="6A" />
            </label>
            <label className="f">
              <span>Floor</span>
              <input value={f.floor} onChange={set("floor")} inputMode="numeric" />
            </label>
            <label className="f w2">
              <span>Listed rent (৳)</span>
              <input value={f.defaultRent} onChange={set("defaultRent")} inputMode="numeric" />
            </label>
            {flat ? null : (
              <>
                <label className="f">
                  <span>Sub-meter serial</span>
                  <input value={f.meterSerial} onChange={set("meterSerial")} />
                </label>
                <label className="f">
                  <span>Meter reading today</span>
                  <input value={f.openingReading} onChange={set("openingReading")} inputMode="numeric" />
                </label>
              </>
            )}
          </div>
          <p className="hint">The listed rent pre-fills new tenancies; tenants already in the flat keep their own rent.</p>
          {error ? <div className="note bad">{error}</div> : null}
        </Modal>
      ) : null}
    </>
  );
}

export function ReplaceMeterButton({ unitId, label, serial, today }: { unitId: string; label: string; serial: string; today: string }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ date: today, finalReading: "", serial: "", openingReading: "0" });
  const { call, pending, error } = useAction();
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <>
      <button type="button" className="btn sm ghost" onClick={() => setOpen(true)}>
        Replace meter
      </button>
      {open ? (
        <Modal
          open
          onOpenChange={setOpen}
          title={`Replace meter · ${label}`}
          onSubmit={() => call(() => replaceMeter({ unitId, ...f }), () => setOpen(false))}
          footer={
            <>
              <button type="button" className="btn" onClick={() => setOpen(false)}>
                Cancel
              </button>
              <button className="btn pri" disabled={pending}>
                Replace meter
              </button>
            </>
          }
        >
          <div className="fg">
            <label className="f">
              <span>Date replaced</span>
              <input type="date" value={f.date} onChange={set("date")} />
            </label>
            <label className="f">
              <span>Final reading, {serial}</span>
              <input value={f.finalReading} onChange={set("finalReading")} inputMode="numeric" />
            </label>
            <label className="f">
              <span>New meter serial</span>
              <input value={f.serial} onChange={set("serial")} />
            </label>
            <label className="f">
              <span>New meter&apos;s opening reading</span>
              <input value={f.openingReading} onChange={set("openingReading")} inputMode="numeric" />
            </label>
          </div>
          <p className="hint">That month&apos;s units add up across both meters, so a lower number on the new meter is not flagged.</p>
          {error ? <div className="note bad">{error}</div> : null}
        </Modal>
      ) : null}
    </>
  );
}

export function CategoryList({ categories }: { categories: { id: string; name: string; archived: boolean }[] }) {
  const [name, setName] = useState("");
  const { call, pending, error } = useAction();
  return (
    <div className="pad">
      <div className="row" style={{ gap: 6 }}>
        {categories.map((c) => (
          <span key={c.id} className={`pill ${c.archived ? "" : "ok"}`}>
            {c.name}
            {c.name !== "Electricity" ? (
              <button
                type="button"
                className="btn ghost sm"
                style={{ minHeight: 20, padding: "0 4px" }}
                title={c.archived ? "Show again" : "Hide from new expenses"}
                onClick={() => call(() => saveCategory({ id: c.id, name: c.name, archived: !c.archived }))}
              >
                {c.archived ? "Show" : "Hide"}
              </button>
            ) : null}
          </span>
        ))}
      </div>
      <form
        className="row"
        style={{ marginTop: 12 }}
        onSubmit={(e) => {
          e.preventDefault();
          void call(() => saveCategory({ name }), () => setName(""));
        }}
      >
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="New category" style={{ maxWidth: 240 }} />
        <button className="btn" disabled={pending || name.trim().length < 2}>
          Add
        </button>
      </form>
      {error ? <div className="note bad">{error}</div> : null}
    </div>
  );
}

export function PasswordForm() {
  const [f, setF] = useState({ current: "", next: "" });
  const { call, pending, error } = useAction();
  return (
    <form
      className="pad fg"
      onSubmit={(e) => {
        e.preventDefault();
        void call(() => changePassword(f), () => setF({ current: "", next: "" }));
      }}
    >
      <label className="f">
        <span>Current password</span>
        <input type="password" autoComplete="current-password" value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} />
      </label>
      <label className="f">
        <span>New password</span>
        <input type="password" autoComplete="new-password" value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} />
      </label>
      {error ? <div className="note bad w2">{error}</div> : null}
      <div className="w2">
        <button className="btn" disabled={pending || !f.current || f.next.length < 10}>
          Change password
        </button>
      </div>
    </form>
  );
}


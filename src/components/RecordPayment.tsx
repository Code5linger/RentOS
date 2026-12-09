"use client";
import { useMemo, useState } from "react";
import { Modal, newKey, useAction } from "./client";
import { recordPayment } from "@/server/actions/payments";
import { allocateOldestFirst, validateAllocation, type AllocationLine } from "@/domain/allocation";
import { D, formatTaka, isNeg, isPos, parseMoney, sum } from "@/domain/money";
import { formatDate } from "@/domain/dates";
import { METHOD_LABEL, RECEIVE_METHODS, type PaymentMethod } from "@/domain/book";

export interface PayTenant {
  id: string;
  flat: string;
  name: string;
  balance: string;
  method: PaymentMethod;
  open: { chargeId: string; label: string; dueOn: string; open: string; overdueDays: number | null }[];
}

export function PayButton({
  tenants,
  today,
  tenantId,
  label = "Record payment",
  className = "btn pri",
}: {
  tenants: PayTenant[];
  today: string;
  tenantId?: string;
  label?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  if (!tenants.length) return null;
  return (
    <>
      <button
        type="button"
        className={className}
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
        }}
      >
        {label}
      </button>
      {open ? (
        <span onClick={(e) => e.stopPropagation()}>
          <PaymentModal tenants={tenants} today={today} tenantId={tenantId} onClose={() => setOpen(false)} />
        </span>
      ) : null}
    </>
  );
}

function PaymentModal({ tenants, today, tenantId, onClose }: { tenants: PayTenant[]; today: string; tenantId?: string; onClose: () => void }) {
  const sorted = useMemo(
    () => [...tenants].sort((a, b) => Number(isPos(D(b.balance))) - Number(isPos(D(a.balance))) || a.flat.localeCompare(b.flat)),
    [tenants],
  );
  const first = sorted.find((t) => t.id === tenantId) ?? sorted[0]!;
  const [tid, setTid] = useState(first.id);
  const t = sorted.find((x) => x.id === tid)!;
  const startBal = (x: PayTenant) => (isPos(D(x.balance)) ? D(x.balance).toFixed(0) : "");
  const [amount, setAmount] = useState(startBal(first));
  const [date, setDate] = useState(today);
  const [method, setMethod] = useState<PaymentMethod>(first.method === "DEPOSIT" ? "CASH" : first.method);
  const [ref, setRef] = useState("");
  const [note, setNote] = useState("");
  const [manual, setManual] = useState<Record<string, string> | null>(null);
  const [key] = useState(newKey);
  const { call, pending, error, setError, confirm, setConfirm } = useAction();

  const amt = parseMoney(amount);
  const openLines = t.open.map((o) => ({ chargeId: o.chargeId, open: D(o.open) }));
  const lines: AllocationLine[] = manual
    ? Object.entries(manual)
        .map(([chargeId, v]) => ({ chargeId, amount: parseMoney(v) ?? D(0) }))
        .filter((l) => isPos(l.amount))
    : amt
      ? allocateOldestFirst(amt, openLines).lines
      : [];
  const errs = amt && isPos(amt) ? validateAllocation(amt, lines, openLines) : [];
  if (date > today) errs.push("The date can't be in the future.");
  const allocated = sum(lines, (l) => l.amount);
  const rest = amt ? amt.minus(allocated) : D(0);
  const after = amt ? D(t.balance).minus(amt) : D(t.balance);
  const ok = !!amt && isPos(amt) && !errs.length;

  const reset = (x: PayTenant) => {
    setTid(x.id);
    setAmount(startBal(x));
    setMethod(x.method === "DEPOSIT" ? "CASH" : x.method);
    setManual(null);
    setConfirm("");
    setError("");
  };
  const submit = () => {
    if (!ok || pending) return;
    void call(
      () =>
        recordPayment({
          tenantId: tid,
          amount: amt!.toString(),
          receivedOn: date,
          method,
          reference: ref,
          note,
          manual: manual ? lines.map((l) => ({ chargeId: l.chargeId, amount: l.amount.toString() })) : null,
          idempotencyKey: key,
          confirmDuplicate: !!confirm,
        }),
      onClose,
    );
  };

  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title="Record payment"
      onSubmit={submit}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn pri" disabled={!ok || pending}>
            {pending ? "Saving…" : confirm ? "Record anyway" : ok ? `Record ${formatTaka(amt!)}` : "Record payment"}
          </button>
        </>
      }
    >
      <div className="fg">
        <label className="f w2">
          <span>Tenant</span>
          <select value={tid} onChange={(e) => reset(sorted.find((x) => x.id === e.target.value)!)}>
            {sorted.map((x) => {
              const b = D(x.balance);
              return (
                <option key={x.id} value={x.id}>
                  {x.flat} · {x.name}
                  {isPos(b) ? ` · owes ${formatTaka(b)}` : isNeg(b) ? ` · ${formatTaka(b.neg())} credit` : ""}
                </option>
              );
            })}
          </select>
        </label>
        <label className="f">
          <span>Amount received (৳)</span>
          <input inputMode="decimal" autoComplete="off" value={amount} autoFocus onChange={(e) => { setAmount(e.target.value); setConfirm(""); }} />
        </label>
        <label className="f">
          <span>Date received</span>
          <input type="date" value={date} max={today} onChange={(e) => { setDate(e.target.value); setConfirm(""); }} />
        </label>
        <div className="w2">
          <span className="small muted" style={{ display: "block", marginBottom: 5, fontWeight: 500 }}>
            Method
          </span>
          <div className="segc">
            {RECEIVE_METHODS.map((m) => (
              <button type="button" key={m} aria-pressed={m === method} onClick={() => setMethod(m)}>
                {METHOD_LABEL[m]}
              </button>
            ))}
          </div>
        </div>
        <label className="f w2">
          <span>
            Reference <span className="faint">(TrxID, bank ref; optional for cash)</span>
          </span>
          <input autoComplete="off" value={ref} onChange={(e) => setRef(e.target.value)} />
        </label>
      </div>
      <div style={{ marginTop: 16 }}>
        <div className="row" style={{ justifyContent: "space-between" }}>
          <span className="small muted" style={{ fontWeight: 500 }}>
            Applied to
          </span>
          {t.open.length ? (
            <button
              type="button"
              className="btn ghost sm"
              onClick={() =>
                setManual(manual ? null : Object.fromEntries(t.open.map((o) => [o.chargeId, lines.find((l) => l.chargeId === o.chargeId)?.amount.toString() ?? ""])))
              }
            >
              {manual ? "Allocate automatically" : "Choose manually"}
            </button>
          ) : null}
        </div>
        <div className="alloc">
          {t.open.length ? (
            t.open.map((o) => {
              const a = lines.find((l) => l.chargeId === o.chargeId)?.amount ?? D(0);
              const op = D(o.open);
              return (
                <div className="ar" key={o.chargeId}>
                  <span>
                    <span>{o.label}</span>
                    <br />
                    <span className={`small ${o.overdueDays ? "bad" : "muted"}`}>
                      {o.overdueDays ? `${o.overdueDays} days overdue` : `due ${formatDate(o.dueOn)}`} · {formatTaka(op)} open
                    </span>
                  </span>
                  {manual ? (
                    <input
                      inputMode="decimal"
                      aria-label={`Amount for ${o.label}`}
                      value={manual[o.chargeId] ?? ""}
                      onChange={(e) => setManual({ ...manual, [o.chargeId]: e.target.value })}
                    />
                  ) : (
                    <span className={`num ${a.gte(op) ? "ok" : isPos(a) ? "warn" : "faint"}`}>{isPos(a) ? formatTaka(a) : "—"}</span>
                  )}
                </div>
              );
            })
          ) : (
            <div className="empty" style={{ padding: 14 }}>
              Nothing open. The whole amount will be held as advance.
            </div>
          )}
        </div>
        {!amt || !isPos(amt) ? (
          <div className="note plain">Enter the amount you received.</div>
        ) : errs.length ? (
          errs.map((e) => (
            <div className="note bad" key={e}>
              {e}
            </div>
          ))
        ) : (
          <div className={`note ${isPos(after) ? "plain" : "ok"}`}>
            {isPos(rest) ? `${formatTaka(rest)} will be held as advance and used for the next charges. ` : ""}
            {isPos(after) ? `${formatTaka(after)} will still be owed after this.` : isNeg(after) ? `Tenant will be ${formatTaka(after.neg())} ahead.` : "This settles everything owed."}
          </div>
        )}
        {confirm ? <div className="note warn">{confirm}</div> : null}
        {error ? <div className="note bad">{error}</div> : null}
      </div>
      <label className="f" style={{ marginTop: 14 }}>
        <span>Note</span>
        <input autoComplete="off" value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
    </Modal>
  );
}

"use client";
import { useState } from "react";
import { Modal, useAction } from "./client";
import { voidPayment } from "@/server/actions/payments";

export function VoidPaymentButton({ paymentId, summary }: { paymentId: string; summary: string }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const { call, pending, error } = useAction();
  return (
    <>
      <button type="button" className="btn ghost sm" onClick={() => setOpen(true)}>
        Void
      </button>
      {open ? (
        <Modal
          open
          onOpenChange={setOpen}
          title="Void payment"
          onSubmit={() => call(() => voidPayment({ paymentId, reason }), () => setOpen(false))}
          footer={
            <>
              <button type="button" className="btn" onClick={() => setOpen(false)}>
                Cancel
              </button>
              <button className="btn danger" disabled={pending || reason.trim().length < 3}>
                {pending ? "Voiding…" : "Void payment"}
              </button>
            </>
          }
        >
          <p className="small muted" style={{ marginTop: 0 }}>
            {summary}. The payment stays in the ledger, crossed out, and stops counting towards any charge.
          </p>
          <label className="f">
            <span>Reason</span>
            <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Entered twice by mistake" autoFocus />
          </label>
          {error ? <div className="note bad">{error}</div> : null}
        </Modal>
      ) : null}
    </>
  );
}

"use client";
import { useState } from "react";
import { Modal, useAction } from "./client";
import { addExpense, markExpensePaid, stopRecurring } from "@/server/actions/expenses";
import { addDays } from "@/domain/dates";

export function AddExpenseButton({ categories, today }: { categories: { id: string; name: string }[]; today: string }) {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState("PAID");
  const [date, setDate] = useState(today);
  const { call, pending, error } = useAction();
  return (
    <>
      <button type="button" className="btn pri" onClick={() => setOpen(true)}>
        + Add expense
      </button>
      {open ? (
        <Modal
          open
          onOpenChange={setOpen}
          title="Add expense"
          onSubmit={() => {
            const el = document.getElementById("expense-fields") as HTMLDivElement;
            const fd = new FormData();
            el.querySelectorAll<HTMLInputElement | HTMLSelectElement>("[name]").forEach((i) => {
              if (i instanceof HTMLInputElement && i.type === "file") {
                if (i.files?.[0]) fd.append(i.name, i.files[0]);
              } else if (i instanceof HTMLInputElement && i.type === "checkbox") {
                if (i.checked) fd.append(i.name, "on");
              } else fd.append(i.name, i.value);
            });
            void call(() => addExpense(fd), () => setOpen(false));
          }}
          footer={
            <>
              <button type="button" className="btn" onClick={() => setOpen(false)}>
                Cancel
              </button>
              <button className="btn pri" disabled={pending}>
                {pending ? "Saving…" : "Add expense"}
              </button>
            </>
          }
        >
          <div className="fg" id="expense-fields">
            <label className="f">
              <span>Amount (৳)</span>
              <input name="amount" inputMode="decimal" autoFocus />
            </label>
            <label className="f">
              <span>Date</span>
              <input name="date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </label>
            <label className="f">
              <span>Category</span>
              <select name="categoryId">
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="f">
              <span>Status</span>
              <select name="status" value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="PAID">Paid</option>
                <option value="UNPAID">Not paid yet</option>
              </select>
            </label>
            {status === "UNPAID" ? (
              <label className="f w2">
                <span>Due date</span>
                <input name="dueOn" type="date" defaultValue={addDays(date, 14)} />
              </label>
            ) : null}
            <label className="f w2">
              <span>Description</span>
              <input name="description" placeholder="e.g. Gate lock replaced" />
            </label>
            <label className="f w2">
              <span>
                Receipt <span className="faint">(optional photo or PDF, up to 5 MB)</span>
              </span>
              <input name="receipt" type="file" accept="image/*,.pdf" />
            </label>
            <label className="ck w2">
              <input type="checkbox" name="recurring" />
              Repeats every month
            </label>
          </div>
          <p className="hint">The electricity utility bill is added from the Electricity page, so it is not offered here.</p>
          {error ? <div className="note bad">{error}</div> : null}
        </Modal>
      ) : null}
    </>
  );
}

export function MarkPaidButton({ expenseId, today }: { expenseId: string; today: string }) {
  const { call, pending } = useAction();
  return (
    <button type="button" className="btn sm" disabled={pending} onClick={() => call(() => markExpensePaid({ expenseId, paidOn: today }))}>
      Mark paid
    </button>
  );
}

export function StopRecurringButton({ recurringId }: { recurringId: string }) {
  const { call, pending } = useAction();
  return (
    <button type="button" className="btn ghost sm" disabled={pending} onClick={() => call(() => stopRecurring({ recurringId }))}>
      Stop
    </button>
  );
}

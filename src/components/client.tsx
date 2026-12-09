"use client";
// Client infrastructure: toast, modal, nav, mobile table labels, and a hook for server actions.
import * as Dialog from "@radix-ui/react-dialog";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import type { ActionResult } from "@/server/action";

// ---------------------------------------------------------------- toast
const ToastCtx = createContext<(m: string) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [msg, setMsg] = useState("");
  const [on, setOn] = useState(false);
  const t = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const show = useCallback((m: string) => {
    setMsg(m);
    setOn(true);
    clearTimeout(t.current);
    t.current = setTimeout(() => setOn(false), 3600);
  }, []);
  return (
    <ToastCtx.Provider value={show}>
      {children}
      <div className={`toast ${on ? "on" : ""}`} role="status" aria-live="polite">
        {msg}
      </div>
    </ToastCtx.Provider>
  );
}

// ---------------------------------------------------------------- server actions
/**
 * Call a server action, show its message, and keep the error for the form. A `confirm` answer
 * (e.g. same-day same-amount payment) is surfaced so the form can ask once and resend.
 */
export function useAction() {
  const toast = useToast();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState("");
  const call = useCallback(
    <T,>(fn: () => Promise<ActionResult<T>>, onOk?: (r: { message?: string; data?: T }) => void) =>
      new Promise<boolean>((resolve) =>
        start(async () => {
          setError("");
          try {
            const r = await fn();
            if (r.ok) {
              setConfirm("");
              if (r.message) toast(r.message);
              onOk?.(r);
              router.refresh();
              resolve(true);
            } else {
              if (r.confirm) setConfirm(r.confirm);
              else setError(r.error);
              resolve(false);
            }
          } catch {
            setError("Couldn't reach the server. Check the connection and try again.");
            resolve(false);
          }
        }),
      ),
    [toast, router],
  );
  return { call, pending, error, setError, confirm, setConfirm };
}

// ---------------------------------------------------------------- modal
export function Modal({
  open,
  onOpenChange,
  title,
  children,
  footer,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  title: ReactNode;
  children: ReactNode;
  footer: ReactNode;
  onSubmit?: () => void;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="modal">
          <Dialog.Content className="sheet" aria-describedby={undefined}>
            <form
              noValidate
              onSubmit={(e) => {
                e.preventDefault();
                onSubmit?.();
              }}
            >
              <div className="ch">
                <Dialog.Title asChild>
                  <h2>{title}</h2>
                </Dialog.Title>
                <Dialog.Close className="btn ghost sm" type="button">
                  Close
                </Dialog.Close>
              </div>
              <div className="pad">{children}</div>
              <div className="mf">{footer}</div>
            </form>
          </Dialog.Content>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** A button that opens a modal rendered by `render`. */
export function ModalButton({
  label,
  className = "btn",
  render,
  stop,
}: {
  label: ReactNode;
  className?: string;
  render: (close: () => void) => ReactNode;
  /** Stop the click reaching a clickable table row underneath. */
  stop?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className={className}
        onClick={(e) => {
          if (stop) e.stopPropagation();
          setOpen(true);
        }}
      >
        {label}
      </button>
      {open ? <span onClick={(e) => e.stopPropagation()}>{render(() => setOpen(false))}</span> : null}
    </>
  );
}

// ---------------------------------------------------------------- nav
export interface NavItem {
  href: string;
  label: string;
  badge?: number;
  warn?: boolean;
}

export function Nav({ items }: { items: NavItem[] }) {
  const path = usePathname();
  return (
    <nav className="tabsnav" aria-label="Sections">
      {items.map((i) => {
        const cur = i.href === "/" ? path === "/" : path.startsWith(i.href);
        return (
          <Link key={i.href} href={i.href} aria-current={cur ? "page" : undefined}>
            {i.label}
            {i.badge ? <span className={`n ${i.warn ? "w" : ""}`}>{i.badge}</span> : null}
          </Link>
        );
      })}
    </nav>
  );
}

/** A table row that navigates on click (buttons inside it stop propagation). */
export function RowLink({ href, children, className = "link" }: { href: string; children: ReactNode; className?: string }) {
  const router = useRouter();
  return (
    <tr className={className} onClick={() => router.push(href)}>
      {children}
    </tr>
  );
}

/** On phones, `.stack` tables turn into label rows; copy each column header into its cells. */
export function StackLabels() {
  const path = usePathname();
  useEffect(() => {
    const label = () => {
      for (const c of document.querySelectorAll<HTMLTableCellElement>(".stack td:not([data-l])")) {
        let i = 0;
        let p: Element | null = c;
        while ((p = p.previousElementSibling)) i += (p as HTMLTableCellElement).colSpan;
        const head = c.closest("table")?.tHead?.rows[0]?.cells;
        let acc = 0;
        let text = "";
        for (const h of head ?? []) {
          if (acc === i) {
            text = h.textContent ?? "";
            break;
          }
          acc += h.colSpan;
        }
        c.dataset.l = text;
      }
    };
    label();
    const mo = new MutationObserver(label);
    mo.observe(document.body, { childList: true, subtree: true });
    return () => mo.disconnect();
  }, [path]);
  return null;
}

export function CopyButton({ text, label, done }: { text: string; label: string; done: string }) {
  const toast = useToast();
  return (
    <button
      type="button"
      className="btn"
      onClick={() =>
        navigator.clipboard.writeText(text).then(
          () => toast(done),
          () => toast("The browser blocked copying. Select the text and copy it instead."),
        )
      }
    >
      {label}
    </button>
  );
}

/** A fresh key per form, so a double-submitted payment is saved once. */
export const newKey = () => (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`).toString();

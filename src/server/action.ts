import "server-only";
// Server-action plumbing: validate → domain → write + audit, with friendly errors.
import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { AuthError, requireActor, type SessionUser } from "./auth";
import type { Tx } from "./db";

export type ActionResult<T = unknown> =
  | { ok: true; message?: string; data?: T }
  | { ok: false; error: string; /** Ask the person once, then resend with confirm: true. */ confirm?: string };

export class UserError extends Error {}
export class NeedsConfirm extends Error {}

export async function run<T>(fn: (user: SessionUser) => Promise<{ message?: string; data?: T }>): Promise<ActionResult<T>> {
  try {
    const user = await requireActor();
    const r = await fn(user);
    revalidatePath("/", "layout");
    return { ok: true, ...r };
  } catch (e) {
    if (e instanceof NeedsConfirm) return { ok: false, error: "", confirm: e.message };
    if (e instanceof UserError || e instanceof AuthError) return { ok: false, error: e.message };
    if (e instanceof z.ZodError) return { ok: false, error: e.issues.map((i) => i.message).join(" ") };
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")
      return { ok: false, error: "That was already recorded. Nothing was saved twice." };
    const msg = e instanceof Error ? e.message : String(e);
    if (/Allocations exceed/.test(msg)) return { ok: false, error: "Those amounts are more than what is open. Reload and try again." };
    console.error(e);
    return { ok: false, error: "Something went wrong and nothing was saved. Try again." };
  }
}

export async function audit(
  tx: Tx,
  a: {
    propertyId: string;
    actor: SessionUser | null;
    action: string;
    entity: string;
    entityId?: string;
    summary: string;
    before?: unknown;
    after?: unknown;
    reason?: string | null;
  },
) {
  await tx.auditLog.create({
    data: {
      propertyId: a.propertyId,
      actorId: a.actor?.id ?? null,
      action: a.action,
      entity: a.entity,
      entityId: a.entityId,
      summary: a.summary,
      before: a.before === undefined ? undefined : (JSON.parse(JSON.stringify(a.before)) as Prisma.InputJsonValue),
      after: a.after === undefined ? undefined : (JSON.parse(JSON.stringify(a.after)) as Prisma.InputJsonValue),
      reason: a.reason ?? null,
    },
  });
}

// Common zod pieces with plain-language messages.
export const zDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date.");
export const zPeriod = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Pick a month.");
export const zMoney = (what: string) =>
  z
    .string()
    .transform((s) => s.replace(/[,৳\s]/g, ""))
    .pipe(z.string().regex(/^\d+(\.\d{1,2})?$/, `Enter ${what} as a number.`));
export const zReading = z
  .string()
  .transform((s) => s.replace(/[,\s]/g, ""))
  .pipe(z.string().regex(/^\d+(\.\d{1,2})?$/, "Enter the reading as a number."));
export const zId = z.string().min(1);

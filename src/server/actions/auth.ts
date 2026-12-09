"use server";
import { redirect } from "next/navigation";
import { db } from "../db";
import { createSession, destroySession, verifyPassword } from "../auth";

export interface LoginState {
  error?: string;
}

// Simple in-memory brake on password guessing (per server instance).
const attempts = new Map<string, { n: number; until: number }>();

export async function login(_: LoginState, form: FormData): Promise<LoginState> {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const password = String(form.get("password") ?? "");
  const a = attempts.get(email);
  if (a && a.until > Date.now()) return { error: "Too many tries. Wait a minute and try again." };
  const user = email ? await db.user.findUnique({ where: { email } }) : null;
  if (!user || !(await verifyPassword(password, user.passwordHash))) {
    const n = (a?.n ?? 0) + 1;
    attempts.set(email, { n, until: n >= 5 ? Date.now() + 60_000 : 0 });
    return { error: "That email and password don't match." };
  }
  attempts.delete(email);
  await createSession(user.id);
  redirect("/");
}

export async function logout(): Promise<void> {
  await destroySession();
  redirect("/login");
}

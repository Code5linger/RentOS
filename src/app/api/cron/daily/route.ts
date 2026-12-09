import { NextResponse } from "next/server";
import { ensureMonth } from "@/server/ensure";

// Daily safety net for the month run (it also runs on page load). Vercel Cron sends
// "Authorization: Bearer $CRON_SECRET".
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return new NextResponse("Unauthorized", { status: 401 });
  const r = await ensureMonth({ force: true });
  return NextResponse.json({ ok: true, ...r });
}

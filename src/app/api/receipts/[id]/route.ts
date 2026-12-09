import { NextResponse } from "next/server";
import { currentUser } from "@/server/auth";
import { db } from "@/server/db";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await currentUser())) return new NextResponse("Sign in first.", { status: 401 });
  const { id } = await params;
  const e = await db.expense.findUnique({ where: { id }, select: { receipt: true, receiptName: true, receiptType: true } });
  if (!e?.receipt) return new NextResponse("No receipt.", { status: 404 });
  return new NextResponse(new Uint8Array(e.receipt), {
    headers: {
      "Content-Type": e.receiptType ?? "application/octet-stream",
      "Content-Disposition": `inline; filename="${(e.receiptName ?? "receipt").replace(/"/g, "")}"`,
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

import { NextResponse, type NextRequest } from "next/server";
import { currentUser } from "@/server/auth";
import { loadBook } from "@/server/book";
import { ledgerOf } from "@/domain/ledger";
import { buildReport, defaultParams } from "@/domain/reports";

export async function GET(req: NextRequest) {
  if (!(await currentUser())) return new NextResponse("Sign in first.", { status: 401 });
  const book = await loadBook();
  const r = buildReport(book, ledgerOf(book), defaultParams(book, Object.fromEntries(req.nextUrl.searchParams)));
  // BOM so Excel opens UTF-8 names correctly.
  return new NextResponse("﻿" + r.csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${r.filename}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}

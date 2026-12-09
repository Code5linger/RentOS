import { NextResponse, type NextRequest } from "next/server";
import { currentUser } from "@/server/auth";
import { loadBook } from "@/server/book";
import { reportPdf } from "@/server/pdf";
import { ledgerOf } from "@/domain/ledger";
import { buildReport, defaultParams } from "@/domain/reports";

export async function GET(req: NextRequest) {
  if (!(await currentUser())) return new NextResponse("Sign in first.", { status: 401 });
  const book = await loadBook();
  const r = buildReport(book, ledgerOf(book), defaultParams(book, Object.fromEntries(req.nextUrl.searchParams)));
  const pdf = await reportPdf(r, { property: book.settings.name, address: book.settings.address, today: book.today });
  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${r.filename}.pdf"`,
      "Cache-Control": "no-store",
    },
  });
}

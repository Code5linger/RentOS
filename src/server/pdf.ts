import "server-only";
// Report → PDF with pdfkit. Text is Inter; the ৳ sign comes from Noto Sans Bengali, drawn as its own run.
import path from "node:path";
import PDFDocument from "pdfkit";
import type { Report } from "@/domain/reports";
import { formatDate } from "@/domain/dates";

const F = (p: string) => path.join(process.cwd(), "node_modules", "@fontsource", p);
const FONTS = {
  body: F("inter/files/inter-latin-400-normal.woff"),
  bold: F("inter/files/inter-latin-600-normal.woff"),
  head: F("space-grotesk/files/space-grotesk-latin-600-normal.woff"),
  taka: F("noto-sans-bengali/files/noto-sans-bengali-bengali-500-normal.woff"),
};
const INK = "#14171C";
const MUTE = "#5A6170";
const LINE = "#E2E5EA";
const SUNK = "#F4F5F7";

// Characters outside the embedded subsets.
const clean = (s: string) => s.replace(/→/g, "to").replace(/[^\u0000-ɏ -⁯−৳]/g, "");

type Doc = InstanceType<typeof PDFDocument>;

function runs(s: string): { t: string; taka: boolean }[] {
  return clean(s)
    .split(/(৳)/)
    .filter(Boolean)
    .map((t) => ({ t, taka: t === "৳" }));
}

function width(doc: Doc, s: string, font: string, size: number) {
  return runs(s).reduce((w, r) => w + doc.font(r.taka ? "taka" : font).fontSize(size).widthOfString(r.t), 0);
}

/** Draw text that may contain ৳, left or right aligned within [x, x+w], truncated to fit. */
function text(doc: Doc, s: string, x: number, y: number, w: number, o: { font?: string; size?: number; color?: string; align?: "left" | "right" } = {}) {
  const font = o.font ?? "body";
  const size = o.size ?? 9;
  let str = clean(s);
  while (str.length > 1 && width(doc, str, font, size) > w) str = str.slice(0, -2) + "…";
  const total = width(doc, str, font, size);
  let cx = o.align === "right" ? x + w - total : x;
  doc.fillColor(o.color ?? INK);
  for (const r of runs(str)) {
    const f = r.taka ? "taka" : font;
    doc.font(f).fontSize(size).text(r.t, cx, r.taka ? y + size * 0.06 : y, { lineBreak: false });
    cx += doc.widthOfString(r.t);
  }
}

export function reportPdf(r: Report, meta: { property: string; address: string; today: string }): Promise<Buffer> {
  const wide = r.columns.length > 5;
  const doc = new PDFDocument({ size: "A4", layout: wide ? "landscape" : "portrait", margin: 40, info: { Title: r.title, Creator: "RentOS" } });
  doc.registerFont("body", FONTS.body);
  doc.registerFont("bold", FONTS.bold);
  doc.registerFont("head", FONTS.head);
  doc.registerFont("taka", FONTS.taka);
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((res) => doc.on("end", () => res(Buffer.concat(chunks))));

  const L = doc.page.margins.left;
  const W = doc.page.width - L - doc.page.margins.right;
  const bottom = doc.page.height - doc.page.margins.bottom - 20;

  // Column widths: the first text column takes what the numbers leave.
  const numW = wide ? 66 : r.tab === "tenant" ? 78 : 92;
  const textCols = r.columns.map((c, i) => !c.num || i === 0);
  const fixed = r.columns.reduce((s, c, i) => s + (textCols[i] ? (i === 0 && r.tab === "tenant" ? 70 : 0) : numW), 0);
  const flexCount = r.columns.filter((_, i) => textCols[i] && !(i === 0 && r.tab === "tenant")).length || 1;
  const flexW = (W - fixed) / flexCount;
  const widths = r.columns.map((c, i) => (textCols[i] ? (i === 0 && r.tab === "tenant" ? 70 : flexW) : numW));
  const xs = widths.reduce<number[]>((a, w, i) => [...a, i ? a[i - 1]! + widths[i - 1]! : L], []);

  let y = 40;
  const header = (first: boolean) => {
    if (first) {
      text(doc, meta.property, L, y, W, { font: "head", size: 16 });
      y += 20;
      if (meta.address) {
        text(doc, meta.address, L, y, W, { size: 9, color: MUTE });
        y += 14;
      }
      y += 8;
      text(doc, r.title, L, y, W, { font: "bold", size: 12 });
      y += 16;
      text(doc, `${r.subtitle} · prepared ${formatDate(meta.today)}`, L, y, W, { size: 9, color: MUTE });
      y += 20;
    }
    if (r.tab !== "statement") {
      doc.rect(L, y - 4, W, 18).fill(SUNK);
      r.columns.forEach((c, i) => text(doc, c.label, xs[i]! + 4, y, widths[i]! - 8, { size: wide ? 7.5 : 8.5, color: MUTE, align: c.num ? "right" : "left" }));
      y += 18;
    }
  };
  header(true);

  for (const row of r.rows) {
    if (y > bottom) {
      doc.addPage();
      y = 40;
      header(false);
    }
    if (row.kind === "sec" && r.tab === "statement") {
      y += 4;
      doc.rect(L, y - 4, W, 18).fill(SUNK);
      text(doc, row.cells[0] ?? "", L + 4, y, W - 8, { font: "bold", size: 9, color: MUTE });
      y += 18;
      continue;
    }
    const font = row.kind ? "bold" : "body";
    row.cells.forEach((c, i) => text(doc, c, xs[i]! + 4, y, widths[i]! - 8, { font, size: wide ? 8 : 9, align: r.columns[i]?.num ? "right" : "left" }));
    y += 15;
    doc
      .moveTo(L, y - 3)
      .lineTo(L + W, y - 3)
      .lineWidth(row.kind === "tot" ? 0.8 : 0.4)
      .strokeColor(LINE)
      .stroke();
  }
  if (r.note) {
    y += 10;
    if (y > bottom) {
      doc.addPage();
      y = 40;
    }
    // Wrap by words, drawing each line with the ৳-aware helper.
    const words = clean(r.note).split(" ");
    let line = "";
    for (const w of words) {
      const next = line ? `${line} ${w}` : w;
      if (width(doc, next, "body", 9) > W && line) {
        text(doc, line, L, y, W, { size: 9, color: MUTE });
        y += 13;
        line = w;
      } else line = next;
    }
    if (line) text(doc, line, L, y, W, { size: 9, color: MUTE });
  }
  doc.end();
  return done;
}

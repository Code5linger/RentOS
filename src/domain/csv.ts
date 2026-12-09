// CSV export. Money cells lose the ৳ and the lakh commas (−৳1,64,500 → -164500) so
// spreadsheets read them as numbers.
const NUMERIC = /^[−+-]?৳?[\d,]+(\.\d+)?%?$/;

export function toCsv(header: string[], rows: string[][]): string {
  const cell = (v: string) => {
    let s = String(v);
    if (NUMERIC.test(s.trim())) s = s.trim().replace(/[৳,+]/g, "").replace(/−/g, "-");
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [header, ...rows].map((r) => r.map(cell).join(",")).join("\n");
}

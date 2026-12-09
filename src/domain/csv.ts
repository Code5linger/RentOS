// CSV export: plain numbers (no ৳, ASCII minus) so spreadsheets read them as numbers.
export function toCsv(header: string[], rows: (string | number)[][]): string {
  const cell = (v: string | number) => {
    const s = String(v).replace(/৳/g, "").replace(/−/g, "-");
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [header, ...rows].map((r) => r.map(cell).join(",")).join("\n");
}

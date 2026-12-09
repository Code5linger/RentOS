// Book ↔ JSON for client components. Decimals travel as strings and are revived by key, so
// the browser can run the same domain functions (live readings, allocation preview) as the server.
import type { Book } from "./book";
import { D } from "./money";

const DECIMAL_KEYS = new Set([
  "amount", "value", "rate", "defaultRent", "openingReading", "closingReading", "total",
  "energy", "demand", "vat", "other", "bandPct",
]);

export type BookJSON = string & { __book: true };

export const serializeBook = (book: Book) => JSON.stringify(book) as BookJSON;

export function reviveBook(json: BookJSON | string): Book {
  return JSON.parse(json, (key, v) => {
    if (typeof v !== "string") return v;
    if (DECIMAL_KEYS.has(key)) return D(v);
    // Charge.units is a number of kWh; the top-level `units` key is the flats array (not a string).
    if (key === "units") return D(v);
    return v;
  }) as Book;
}

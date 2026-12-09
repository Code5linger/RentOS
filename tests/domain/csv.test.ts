import { expect, it } from "vitest";
import { toCsv } from "@/domain/csv";

it("writes money as plain numbers and quotes text with commas", () => {
  expect(toCsv(["Line", "Amount"], [["Rent, expected", "৳1,64,500"], ["Net", "−৳5,168"], ["Recovery", "82.1%"]])).toBe(
    'Line,Amount\n"Rent, expected",164500\nNet,-5168\nRecovery,82.1%',
  );
});

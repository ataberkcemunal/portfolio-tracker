import { expect, it } from "vitest";
import { replay, type Book } from "../lib/engine";
import { amend, canonical, fixOf } from "../lib/journal";
import { data } from "./example.mjs";

const book = canonical(JSON.parse(data) as Book),
  was = fixOf(book.trades[0]);

it("recomputes net and marks edited deductions as manual", () => {
  const [t] = amend(book, { ...was, gross: "11", fee: "0.5", tax: "0.25" }).trades;
  expect([t[12], t[13], t[14], t[15], t[16]]).toEqual(["11", "0.5", "0.25", "Manuel", "11.75"]);
  const [open] = amend(book, { ...was, tax: "" }).trades;
  expect([open[14], open[15], open[16]]).toEqual([null, "Eksik", null]);
});
it("leaves every other value and the opening balances untouched", () => {
  const next = amend(book, { ...was, date: "2019-12-31", time: "14:21" });
  expect(next.trades[0].filter((x, i) => x !== book.trades[0][i])).toEqual(["2019-12-31", "14:21"]);
  expect({ ...next, trades: [] }).toEqual({ ...book, trades: [] });
  expect(replay(next).net?.eq(replay(book).net!)).toBe(true);
});
it("rejects corrections that break the book", () => {
  for (const [change, message] of [
    [{}, /Değişiklik yok/],
    [{ qty: "2" }, /Kurum ve işlem adedi uyuşmuyor/],
    [{ qty: "0" }, /sıfır olamaz/],
    [{ date: "2020-01-02" }, /Tarih/],
    [{ date: "2019-02-31" }, /Tarih/],
    [{ time: "25:00" }, /Saat/],
    [{ fee: "-1" }, /ondalık/],
    [{ seq: "9" }, /bulunamadı/],
    [{ note: 5 }, /biçimi/],
  ] as const)
    expect(() => amend(book, { ...was, ...(change as object) })).toThrow(message);
});

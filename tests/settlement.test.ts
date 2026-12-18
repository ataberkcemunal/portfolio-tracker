import { it } from "vitest";
import assert from "node:assert/strict";
import { accrue, buyingPower, replay, type Book, type Entry } from "../lib/engine";
import { propose } from "../lib/propose";

const date = "2026-12-10";
const base: Book = {
  version: 1, source: "test", trades: [], marks: [],
  cash: [["Aracı A TL", "Aracı A", "TRY", "200", "0", "1"], ["Bank", "Bank", "TRY", "0", "0", "1"]],
  debt: [], history: [[date, "200", "0", null, "0", "200", "200"]],
  cards: [], issues: [], diff: [], events: [], flows: [],
};
const trade = (id: string, kind: "Alış" | "Satış", amount: string, symbol = "ABC", fee = "0"): Entry =>
  ({ id, kind, date, account: "Aracı A TL", target: "", note: "", amount, symbol, qty: "1", fee, tax: "0" });
const event = (kind: Entry["kind"], amount: string, target = ""): Entry =>
  ({ id: kind, kind, date, account: "Aracı A TL", target, note: "", amount });
const first = trade("first", "Alış", "200");
const sold = trade("sold", "Satış", "240", "ABC", "2");
const bought = trade("bought", "Alış", "210", "DEF", "3");
const run = (...events: Entry[]) => replay({ ...base, events });
const balance = (s: ReturnType<typeof replay>) => [s.accounts[0].free.toFixed(), s.accounts[0].pending.toFixed(), buyingPower(s.accounts[0]).toFixed()];

it("uses net sale proceeds for a new Aracı A TRY buy, including fees", () => {
  assert.deepEqual(balance(run(first, sold)), ["0", "238", "238"]);
  const s = run(first, sold, bought);
  assert.deepEqual(balance(s), ["0", "25", "25"]);
  assert.equal(s.marks[0].qty.toFixed(), "1");
  assert.equal(s.positions.find(p => p.symbol === "DEF")?.cost?.toFixed(), "213");
  assert.equal(s.purchasePending.get(bought.id)?.toFixed(), "213");
  assert.equal(s.cash.toFixed(), "25");
  assert.equal(accrue({ ...base, events: [first, sold, bought] }, s, new Date(date + "T20:00:00+03:00"))[0].base.toFixed(), "0");
});
it("settles only the unused remainder and cannot credit it twice", () => {
  assert.deepEqual(balance(run(first, sold, bought, event("Takas", "25"))), ["25", "0", "25"]);
  assert.throws(() => run(first, sold, bought, event("Takas", "26")));
});
it("rejects purchases exceeding buying power and outgoing transfers using pending cash", () => {
  assert.throws(() => run(first, sold, trade("over", "Alış", "239", "DEF")));
  assert.throws(() => run(first, sold, event("Transfer", "1", "Bank")));
  assert.throws(() => run(first, sold, event("Harcama", "1", "Market")));
});
it("uses free cash first to preserve historic valid balances", () => {
  const s = run(first, sold, event("Maaş", "50"), bought);
  assert.deepEqual(balance(s), ["0", "75", "75"]);
  assert.equal(s.purchasePending.get(bought.id)?.toFixed(), "163");
  assert.deepEqual(balance(run(first, sold, event("Maaş", "50"), trade("small", "Alış", "25", "DEF"))), ["25", "238", "263"]);
});
it("does not allow pending cash in unconfirmed accounts", () => {
  const other = { ...base, cash: [["Aracı A TL", "Other", "TRY", "0", "200", "1"], base.cash[1]] };
  assert.throws(() => replay({ ...other, events: [first] }));
});
it("assistant proposal shows separate balances without writing the ledger", () => {
  const book = { ...base, events: [first, sold] };
  const { id, ...fields } = bought;
  const p = propose(book, { entries: [fields] }, [], () => id);
  assert.deepEqual(p.summary.hesaplar[0], {
    hesap: "Aracı A TL", once: "0", sonra: "0", takasta_once: "238", takasta_sonra: "25",
    alim_gucu_once: "238", alim_gucu_sonra: "25",
  });
  assert.equal(book.events.length, 2);
});

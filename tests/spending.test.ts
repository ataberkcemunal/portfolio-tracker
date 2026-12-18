import { expect, it } from "vitest";
import { cardName, expenseOrder, expenseSummary, expenseTotal, bills, spending, type Book, type Entry, type Row, type Statement } from "../lib/engine";
import { pack, unpack } from "../lib/journal";

const card = (month: string, category: string, amount: string, scope = "Net"): Row => ["Örnek", month, category, amount, "Kart", null, null, scope, null];
const entry = (id: string, date: string, kind: Entry["kind"], amount: string, target = "", account = "TL"): Entry => ({ id, date, kind, account, target, amount, note: id });
const accounts = [{ name: "TL", ccy: "TRY" }, { name: "USD", ccy: "USD" }];

it("monthly spending leaves out loans, card payments and empty months", () => {
  const r = spending(
    {
      accounts,
      entries: [
        entry("1", "2026-03-05", "Harcama", "50", "Market"),
        entry("2", "2026-03-06", "Harcama", "30"),
        entry("3", "2026-03-07", "Kart ödemesi", "999", "KartA"),
        entry("4", "2026-03-08", "Maaş", "5000"),
        entry("5", "2026-04-01", "Kart harcaması", "7", "KartA"),
      ],
    },
    [card("2026-01", "Market", "100"), card("2026-01", "İndirim", "-20"), card("2026-01", "Nakit avans", "500", "Finansman anaparası")],
    undefined,
    "2026-04-02", undefined, "transaction",
  );
  expect(r.months.map((m) => [m.month, m.total?.toString()])).toEqual([["2026-01", "80"], ["2026-02", "0"], ["2026-03", "80"], ["2026-04", "7"]]);
  expect(r.months[2].categories.map((c) => [c.name, c.total!.toString()])).toEqual([["Market", "50"], ["Diğer", "30"]]);
  expect(r.months[3].items[0]).toMatchObject({ from: "KartA", category: "Diğer" });
  // Kaydı olmayan şubat ve bitmeyen nisan ortalamaya girmez.
  expect(r.average!.toString()).toBe("80");
});
it("foreign spending uses the rate of its day and stays empty without one", () => {
  const s = { accounts, entries: [entry("1", "2026-12-01", "Harcama", "10", "Ulaşım", "USD")] },
    fx = [{ symbol: "USD", provider: "TCMB", price: "40", currency: "TRY", quality: "Resmî günlük" as const, date: "2026-12-01" }];
  expect(spending(s, [], { prices: [], fx }, "2026-12-02").months[0].total!.toString()).toBe("400");
  expect(spending(s, [], undefined, "2026-12-02").months[0].total).toBeNull();
  // Yıl sonunda ay atlanmaz.
  expect(spending(s, [], undefined, "2027-02-02").months.map((m) => m.month)).toEqual(["2026-12", "2027-01", "2027-02"]);
});
it("statement lines replace the summary of their month and payments close the bill", () => {
  const line = (month: string, amount: string, more = {}) => ({ date: month + "-20", month, name: "Örnek", category: "Market", amount, installment: null, financing: false, ...more }),
    old: Statement = { id: "a", card: "KartA", closes: "2026-02-05", due: "2026-02-15", debt: "90", replaces: "2026-01", lines: [line("2026-01", "90"), line("2026-01", "-5"), line("2026-01", "500", { financing: true })] },
    next: Statement = { ...old, id: "b", closes: "2026-03-05", due: "2026-03-15", debt: "40", replaces: null, lines: [line("2026-02", "40")] };
  const r = spending({ accounts, entries: [] }, [card("2026-01", "Market", "100")], undefined, "2026-03-10", { statements: [old, next], edits: [], seen: 0 }, "transaction");
  expect(r.months.map((m) => [m.total!.toString(), m.loans.toString()])).toEqual([["85", "500"], ["40", "0"], ["0", "0"]]);
  // Önceki ekstrenin ödemesi yeni ekstreyi kapatmaz.
  const paid = [entry("1", "2026-02-10", "Kart ödemesi", "90", "KartA"), entry("2", "2026-03-08", "Kart ödemesi", "15", "KartA")];
  expect(bills([old, next], paid).map((b) => [b.closes, b.left.toString()])).toEqual([["2026-03-05", "25"]]);
});
it("edits change the name, category, amount or exclude, and keep the original", () => {
  const cards = [card("2026-01", "Market", "100"), card("2026-01", "Market", "40")],
    edit = (target: string, amount: string, excluded = false) => ({ target, name: "Yeni ad", category: "Ulaşım", amount, excluded });
  const r = spending({ accounts, entries: [] }, cards, undefined, "2026-01-31", { statements: [], edits: [edit("card:1", "90"), edit("card:2", "40", true)], seen: 2 }),
    month = r.months[0];
  expect(month.total!.toString()).toBe("90");
  expect(month.categories.map((c) => [c.name, c.total!.toString()])).toEqual([["Ulaşım", "90"]]);
  // Sayılmayan harcama listede kalır, ilk değerler saklanır.
  expect(month.items).toHaveLength(2);
  expect(month.items.find((x) => x.key === "card:1")!.original).toMatchObject({ category: "Market" });
});
it("the backup carries statements and edits, old backups still open", () => {
  const book = { version: 1, source: "test", trades: [], marks: [], cash: [], debt: [], flows: [], cards: [], history: [], issues: [], diff: [], events: [] } as Book,
    line = { date: "2026-01-20", month: "2026-01", name: "Örnek", category: "Market", amount: "-5.50", installment: null, financing: false },
    data = {
      statements: [{ id: "a", card: "KartA", closes: "2026-02-05", due: "2026-02-15", debt: "90", replaces: null, lines: [line] }],
      edits: [{ target: "line:a:1", name: "Yeni", category: "Ulaşım", amount: "4", excluded: false }],
      seen: 1,
    };
  expect(unpack(JSON.stringify(pack(book, data)))).toEqual({ book, spending: data });
  // Defterin biçimi değişmez, ekstresi olmayan yedek eskisiyle aynıdır.
  expect(pack(book, null)).toBe(book);
  expect(unpack(JSON.stringify(book))).toEqual({ book, spending: { statements: [], edits: [], seen: 0 } });
  expect(() => unpack(JSON.stringify({ ...book, spending: { ...data, edits: [{ ...data.edits[0], amount: "x" }] } }))).toThrow();
});
it("uses due month across years, keeps instalments in closing month in transaction view and isolates estimates", () => {
  const statement: Statement = { id: "s", card: "KartA", closes: "2026-12-27", due: "2027-01-06", debt: "150",
    replaces: "2026-12", lines: [
      { name: "A", amount: "100", category: "Market", installment: null, date: "2026-11-29", month: "2026-11", financing: false },
      { name: "B", amount: "50", category: "Market", installment: "2/3", date: "2026-11-02", month: "2026-12", financing: false },
    ] };
  const s = { accounts, entries: [entry("1", "2026-12-28", "Kart harcaması", "9", "KartA"),
      entry("2", "2026-12-01", "Harcama", "7"), entry("3", "2026-12-04", "Kart ödemesi", "40", "KartA")] },
    data = { statements: [statement], edits: [], seen: 0 },
    cards = [card("2026-12", "Market", "150")],
    r = spending(s, cards, undefined, "2026-12-29", data);
  expect(r.months.map((m) => [m.month, m.total?.toString()])).toEqual([["2026-12", "7"], ["2027-01", "150"]]);
  expect(r.pendingTotal?.toString()).toEqual("9");
  expect(spending(s, cards, undefined, "2026-12-29", data, "transaction").months.map((m) => m.total?.toString())).toEqual(["100", "66"]);
  expect(spending(s, cards, undefined, "2027-01-05", data).months.map((m) => m.throughDay?.toString())).toEqual(["7", "0"]);
});

it("sorts by visible net group totals, discounts and unknown values included", () => {
  const rows = spending({ accounts, entries: [
    entry("a", "2025-10-01", "Kart harcaması", "60", "KartB"),
    entry("b", "2025-11-01", "Kart harcaması", "70", "KartB"),
    entry("c", "2025-10-10", "Kart harcaması", "100", "KartA"),
  ] }, [], undefined, "2025-11-15", null, "transaction").items
    .map((x) => ({ ...x, category: x.from === "KartB" ? "Market" : "Diğer" }));
  const sorted = (key: "category" | "from" | "amount", sign = -1) =>
    [...rows].sort(expenseOrder(rows, key, sign)).map((x) => x.entry!.id);
  expect(sorted("amount")).toEqual(["c", "b", "a"]);
  expect(sorted("category")).toEqual(["b", "a", "c"]);
  expect(sorted("from", 1)).toEqual(["c", "b", "a"]);
  expect(expenseSummary(rows).total?.toString()).toBe("230");
  rows[0].excluded = true;
  expect(sorted("from")[0]).toBe("c");
  expect(expenseTotal(rows)?.toString()).toBe("160");
  rows[1].amount = null;
  expect(expenseTotal(rows)).toBeNull();
  expect(sorted("amount", 1).at(-1)).toBe("c");
  expect(["KartB", "KartA", "Nakit"].map(cardName)).toEqual(["Kart B", "Kart A", "Nakit"]);
});

it("preserves known legacy dates and picks the newest statement regardless of import order", () => {
  const row = card("2025-10", "Market", "10");
  row[4] = "KartB";
  row[5] = "2025-09-23";
  const s = { accounts, entries: [] };
  expect(spending(s, [row], undefined, "2025-10-30").items[0]).toMatchObject({ date: row[5], month: "2025-10", from: "KartB" });
  expect(spending(s, [row], undefined, "2025-10-30", null, "transaction").items[0].month).toBe("2025-09");
  const latest = { id: "new", card: "KartB", closes: "2025-12-01", due: "2025-12-11", debt: "10", replaces: null, lines: [] };
  expect(bills([latest, { ...latest, id: "old", closes: "2025-11-01" }], [])[0].id).toBe("new");
});

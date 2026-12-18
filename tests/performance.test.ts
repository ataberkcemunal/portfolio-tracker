import { expect, it } from "vitest";
import { lastMove, monthly, performance, period, type Price, type Row } from "../lib/engine";

// Bütün değerler uydurmadır. 2020-03-02 pazartesidir.
let n = 0;
const trade = (date: string, symbol: string, side: string, qty: string, price: string, more: { ccy?: string; tax?: string | null; market?: string } = {}): Row => {
  const net = String(Number(qty) * Number(price));
  return [String(++n), date, null, null, "A", more.market ?? "TEFAS", symbol, side, more.ccy ?? "TRY", qty, price, net, net, "0", more.tax === undefined ? "0" : more.tax, "Manuel", net, more.ccy ? null : "1", null, null, qty, null];
};
const quote = (symbol: string, date: string, price: string, currency = "TRY"): Price => ({ symbol, date, price, currency, provider: "Örnek", quality: "Kapanış" });
const fund = [
  trade("2020-03-02", "FFF", "Alış", "10", "10"),
  trade("2020-03-04", "FFF", "Alış", "10", "12"),
  trade("2020-03-05", "FFF", "Satış", "10", "13"),
];
const prices = ["10", "11", "12", "13", "12"].map((p, i) => quote("FFF", "2020-03-0" + (i + 2), p));
const list = (xs: ({ toString(): string } | null)[]) => xs.map((x) => x && x.toString());

it("follows value and result day by day through buys and sells", () => {
  const { days, tracks: [t] } = performance({ trades: fund }, [], { prices, fx: [] }, [], "2020-03-06");
  expect(days).toEqual(["2020-03-02", "2020-03-03", "2020-03-04", "2020-03-05", "2020-03-06"]);
  expect(list(t.points.map((p) => p.value))).toEqual(["100", "110", "240", "130", "120"]);
  expect(list(t.points.map((p) => p.gain))).toEqual(["0", "10", "20", "40", "30"]);
  expect([t.open, t.real, t.cost, t.daily].map(String)).toEqual(["10", "20", "110", "-10"]);
  expect(t.dailyPercent!.toFixed(2)).toBe("-7.69");
  // 30 / ortalama(100, 100, 230, 240, 130)
  expect(period([t], 0, 4).percent!.toString()).toBe("18.75");
  expect(period([t], 2, 3).gain!.toString()).toBe("30");
});
it("same money traded twice in a day is counted once as capital", () => {
  const trades = [
    trade("2020-03-02", "FFF", "Alış", "10", "10"),
    trade("2020-03-02", "FFF", "Satış", "10", "11"),
    trade("2020-03-02", "GGG", "Alış", "11", "10"),
    trade("2020-03-02", "GGG", "Satış", "11", "11"),
  ];
  const { tracks } = performance({ trades }, [], { prices: [], fx: [] }, [], "2020-03-02");
  const r = lastMove(tracks);
  expect(r.gain!.toString()).toBe("21");
  expect(r.percent!.toFixed(4)).toBe("19.0909");
});
it("weekend keeps Friday's move and closed positions leave the daily result", () => {
  const { tracks: [t] } = performance({ trades: fund }, [], { prices, fx: [] }, [], "2020-03-08");
  expect([t.moved, t.daily!.toString()]).toEqual(["2020-03-06", "-10"]);
  const sold = [...fund, trade("2020-03-06", "FFF", "Satış", "10", "12")];
  const later = performance({ trades: sold }, [], { prices, fx: [] }, [], "2020-03-08").tracks[0];
  expect([later.daily, later.value!.toString(), later.points.at(-1)!.gain!.toString()]).toEqual([null, "0", "30"]);
});
it("a move older than five days is not shown as the last session", () => {
  const at = (today: string) => performance({ trades: fund }, [], { prices, fx: [] }, [], today).tracks[0];
  expect(at("2020-03-11").daily!.toString()).toBe("-10");
  expect([at("2020-03-12").moved, at("2020-03-12").daily]).toEqual([null, null]);
});
it("today a trade price beats yesterday's market price, earlier days keep the market price", () => {
  const trades = [trade("2020-03-02", "FFF", "Alış", "10", "10"), trade("2020-03-05", "FFF", "Alış", "10", "13")],
    archive = { prices: prices.slice(0, 3), fx: [] };
  const now = performance({ trades }, [], archive, [], "2020-03-05").tracks[0];
  // Eski 10 adet 12'den 13'e çıktı, yeni 10 adet işlem fiyatında durur.
  expect([now.value!.toString(), period([now], 3, 3).gain!.toString()]).toEqual(["260", "10"]);
  const next = performance({ trades }, [], archive, [], "2020-03-06").tracks[0];
  expect(list(next.points.slice(3).map((p) => p.value))).toEqual(["240", "240"]);
});
it("foreign trades use official rates and missing rates are never guessed", () => {
  const trades = [trade("2020-03-02", "UUU", "Alış", "1", "10", { ccy: "USD", market: "Nasdaq" })],
    fx = [quote("USD", "2020-03-02", "6"), quote("USD", "2020-03-03", "7")],
    archive = { prices: [quote("UUU", "2020-03-03", "12", "USD")], fx };
  const [t] = performance({ trades }, [], archive, [], "2020-03-03").tracks;
  expect([t.cost, t.value, t.open].map(String)).toEqual(["60", "84", "24"]);
  expect(t.openPercent!.toString()).toBe("40");
  const [none] = performance({ trades }, [], { ...archive, fx: [] }, [], "2020-03-03").tracks;
  expect([none.excluded, none.value, none.open, none.daily]).toEqual(["Kur eksik", null, null, null]);
  expect(period([none], 0, 1).gain).toBeNull();
});
it("days without a market price are marked, not hidden", () => {
  const { tracks: [t] } = performance({ trades: fund.slice(0, 1) }, [], { prices: [quote("FFF", "2020-03-04", "11")], fx: [] }, [], "2020-03-12");
  expect(t.points.map((p) => p.guess)).toEqual([true, true, false, false, false, false, false, false, true, true, true]);
});
it("a weekend order keeps using Friday's market price", () => {
  const trades = [...fund.slice(0, 1), trade("2020-03-07", "FFF", "Alış", "10", "11.9")];
  const { tracks: [t] } = performance({ trades }, [], { prices, fx: [] }, [], "2020-03-08");
  expect(t.points.slice(-2).map((p) => [p.value!.toString(), p.guess])).toEqual([["240", false], ["240", false]]);
});
it("unknown sale tax is kept out of totals and named", () => {
  const trades = [...fund, trade("2020-03-02", "ZZZ", "Alış", "1", "10"), trade("2020-03-03", "ZZZ", "Satış", "1", "15", { tax: null })];
  const { tracks } = performance({ trades }, [], { prices, fx: [] }, [], "2020-03-06");
  expect(tracks.find((t) => t.symbol === "ZZZ")!.excluded).toBe("Stopaj eksik");
  expect(period(tracks, 0, 4).gain!.toString()).toBe("30");
});
it("months add up to the whole result", () => {
  const trades = [trade("2020-02-28", "FFF", "Alış", "10", "9"), ...fund.slice(1)];
  const p = performance({ trades }, [], { prices: [quote("FFF", "2020-02-28", "9"), ...prices], fx: [] }, [], "2020-03-06");
  const rows = monthly(p);
  expect(rows.map((r) => r.month)).toEqual(["2020-02", "2020-03"]);
  expect(rows[0].gain!.plus(rows[1].gain!).toString()).toBe(period(p.tracks, 0, p.days.length - 1).gain!.toString());
});

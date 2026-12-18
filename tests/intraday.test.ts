import { expect, it, vi } from "vitest";
import { Decimal } from "decimal.js";
import { tradeQuote, blend, filled, intraday, joinBars, performance, usSession, type Archive, type Bars, type Row } from "../lib/engine";

// Bütün değerler uydurmadır. 2026-11-28 cumartesi, 2026-11-30 pazartesidir.
const trade = (id: string, date: string, time: string, side: string, qty: string, price: string): Row => {
  const net = String(Number(qty) * Number(price));
  return [id, date, time, null, "M", "Nasdaq", "UUU", side, "USD", qty, price, net, net, "0", "0", "Manuel", net, "40", null, null, qty, null];
};
const sec = (t: string) => Date.parse(t + "+03:00") / 1000;
it("locks the last completed raw quote in Istanbul time and falls back to TCMB", () => {
  const date = "2026-11-30", row = trade("1", date, "18:07", "Alış", "1", "5").with(17, null),
    archive: Archive = { prices: [], fx: [{ symbol: "USD", currency: "TRY", date, provider: "TCMB", quality: "Resmî günlük", price: "40" }],
      rates: [{ symbol: "USD", currency: "TRY", provider: "Piyasa", rows: [[sec(date + "T18:00"), "41"], [sec(date + "T18:15"), "42"]] }] };
  expect(tradeQuote(row, archive)).toEqual({ tradeFx: "41", fxSource: "Piyasa " + date + " 18:00:00" });
  expect(tradeQuote(row.with(2, "18:15"), archive).tradeFx).toBe("42");
  expect(tradeQuote(row.with(2, "18:31"), archive).tradeFx).toBe("40");
  expect(tradeQuote(row.with(2, null), archive).tradeFx).toBe("40");
  expect(() => tradeQuote(row, { fx: [], prices: [] })).toThrow(/bulunamadı/);
});
it("US session follows New York time in winter and summer", () => {
  const at = (t: string) => usSession(Date.parse(t + "+03:00"));
  expect(at("2026-11-28T03:59")).toBe("Kapanış sonrası");
  expect(at("2026-11-28T04:00")).toBeNull();
  expect(at("2026-11-30T03:59")).toBeNull();
  expect(at("2026-11-30T04:00")).toBe("Gece piyasası");
  expect(at("2026-11-30T12:00")).toBe("Açılış öncesi");
  expect(at("2026-11-30T17:30")).toBe("Normal seans");
  expect(at("2026-12-01T00:00")).toBe("Kapanış sonrası");
  expect(at("2026-07-13T03:00")).toBe("Gece piyasası");
  expect(at("2026-07-11T03:00")).toBeNull();
});
it("an order given while the market is closed fills at the next opening", () => {
  const order = trade("1", "2026-11-28", "17:52", "Alış", "10", "100");
  expect(filled(order).slice(0, 3)).toEqual(["1", "2026-11-30", "04:00"]);
  expect(order[1]).toBe("2026-11-28");
  const night = trade("2", "2026-12-12", "03:31:55", "Satış", "10", "100");
  expect(filled(night)).toBe(night);
  const coin = trade("3", "2026-11-28", "17:52", "Alış", "1", "100").map((v, i) => (i === 5 ? "Kripto" : v));
  expect(filled(coin)).toBe(coin);
  // Saati bilinmeyen işlem olduğu gibi kalır.
  expect(filled(order.with(2, null))[1]).toBe("2026-11-28");
});
const bars: Bars[] = [
  {
    symbol: "UUU", provider: "Alpaca", currency: "USD",
    rows: [
      [sec("2026-11-30T04:15"), "100"], [sec("2026-11-30T12:00"), "110"], [sec("2026-12-01T00:00"), "120"],
      [sec("2026-12-01T02:00"), "130"], [sec("2026-12-01T18:00"), "90"],
    ],
  },
];
const archive: Archive = {
  prices: [{ symbol: "UUU", provider: "Nasdaq", price: "119", currency: "USD", quality: "Kapanış", date: "2026-11-30" }],
  fx: ["2026-11-30", "2026-12-01"].map((date) => ({ symbol: "USD", provider: "TCMB", price: "40", currency: "TRY", quality: "Resmî günlük" as const, date })),
  bars,
};
it("a day closes with its last 15 minute price and newer live prices win", () => {
  const { archive: a, live } = blend(archive, []);
  expect(a.prices.map((p) => [p.date, p.price])).toEqual([["2026-11-30", "120"], ["2026-12-01", "90"]]);
  expect(live).toMatchObject([{ price: "90", quality: "Gecikmeli" }]);
  const now = { ...archive.prices[0], price: "95", quality: "Canlı" as const, date: "2026-12-01", time: "2026-12-01T15:30:00.000Z" };
  expect(blend(archive, [now]).live).toEqual([now]);
  expect(blend(archive, [{ ...now, time: "2026-12-01T14:00:00.000Z" }]).live[0].price).toBe("90");
});
it("new slots are appended without repeating old ones", () => {
  const extra = { ...bars[0], rows: [bars[0].rows.at(-1)!, [sec("2026-12-01T18:15"), "91"]] as [number, string][] };
  expect(joinBars(bars, [extra])[0].rows).toHaveLength(6);
  expect(joinBars(undefined, bars)).toEqual(bars);
  // Geçmiş, son dilimden sonra gelse de yerine girer.
  expect(joinBars([{ ...bars[0], rows: bars[0].rows.slice(-1) }], bars)).toEqual(bars);
});
it("the rounding left by a closed position has no value", () => {
  const trades = [trade("1", "2026-11-28", "17:52", "Alış", "10.000009", "100"), trade("2", "2026-11-30", "19:00", "Satış", "10", "95")].map(filled);
  trades[1][21] = "close";
  const mixed = blend(archive, []),
    perf = performance({ trades }, [], mixed.archive, mixed.live, "2026-12-01"),
    points = intraday(perf, mixed.archive, 0, Date.parse("2026-12-01T20:00+03:00"), 900000).filter((p) => p.date === "2026-12-01");
  expect(perf.tracks[0].qty.toNumber()).toBe(0);
  expect(points.length).toBeGreaterThan(0);
  expect(points.every((p) => p.deltas[0]!.isZero())).toBe(true);
});
it("the curve moves with the price while the share is held", () => {
  const trades = [trade("1", "2026-11-28", "17:52", "Alış", "10", "100"), trade("2", "2026-12-01", "19:00", "Satış", "10", "95")].map(filled);
  const mixed = blend(archive, []),
    perf = performance({ trades }, [], mixed.archive, mixed.live, "2026-12-01"),
    now = Date.parse("2026-12-01T20:00+03:00"),
    points = intraday(perf, mixed.archive, 0, now, 900000);
  const gain = (date: string, time: string) => {
    const p = points.find((x) => x.date === date && x.time === time)!;
    return perf.tracks[0].points[p.day].gain!.plus(p.deltas[0]!).toNumber();
  };
  expect(perf.days[0]).toBe("2026-11-30");
  expect(gain("2026-11-30", "03:45")).toBe(0);
  expect(gain("2026-11-30", "04:15")).toBe(0);
  expect(gain("2026-11-30", "12:00")).toBe(4000);
  // Gece piyasası ve seans sonrası fiyatları da kâr/zararı oynatır.
  expect(gain("2026-12-01", "02:00")).toBe(12000);
  expect(gain("2026-12-01", "18:30")).toBe(-4000);
  // Satıştan sonra fiyat artık etkilemez.
  expect(gain("2026-12-01", "19:15")).toBe(-2000);
  // Saati bilinmeyen satış günü gün sonu değerinde kalır.
  const vague = performance({ trades: [trades[0], trades[1].with(2, null)] }, [], mixed.archive, mixed.live, "2026-12-01"),
    day = intraday(vague, mixed.archive, 1, now, 900000);
  expect(day.every((p) => p.deltas[0]!.isZero())).toBe(true);
  expect(points.at(-1)).toMatchObject({ date: "2026-12-01", time: "19:45" });
});

it("live valuation uses raw market rates while earlier charts keep their official level", () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-02T12:05+03:00"));
  const official = (date: string, price: string) => ({ symbol: "USD", provider: "TCMB", price, currency: "TRY", quality: "Resmî günlük" as const, date });
  // Piyasa kuru resmî kurun her gün %1 üstündedir.
  const stored: Archive = {
    prices: [],
    fx: [official("2026-11-30", "40"), official("2026-12-01", "41")],
    rates: [
      {
        symbol: "USD", provider: "Piyasa", currency: "TRY",
        rows: [
          [sec("2026-11-30T15:30"), "40.4"], [sec("2026-12-01T15:30"), "41.41"], [sec("2026-12-02T10:00"), "41.6120"], [sec("2026-12-02T12:00"), "42.42"],
        ],
      },
    ],
  };
  const { archive: a } = blend(stored, []);
  expect(a.fx.at(-1)).toMatchObject({ date: "2026-12-02", price: "42.42", quality: "Canlı" });
  expect(a.fx.slice(0, 2)).toEqual(stored.fx);
  const zero = new Decimal(0),
    flow = { day: 0, order: 0, amount: new Decimal(4100), qty: new Decimal(100), time: null },
    held = { symbol: "USD", group: "Döviz", lent: [zero, zero], flows: [flow], points: [] },
    dollars = intraday({ days: ["2026-12-01", "2026-12-02"], tracks: [held] } as unknown as Parameters<typeof intraday>[0], a, 1, Date.now(), 900000);
  expect(dollars.find((m) => m.time === "10:00")!.deltas[0]!.toNumber()).toBe(-80.8);
  expect(dollars.find((m) => m.time === "12:00")!.deltas[0]!.toNumber()).toBe(0);
  // Resmî kuru olmayan ara gün kendi son dilimiyle kapanır.
  const weekend = blend({ ...stored, fx: [stored.fx[0]], rates: [{ ...stored.rates![0], rows: [...stored.rates![0].rows.slice(0, 2), [sec("2026-12-01T23:45"), "41.0060"], ...stored.rates![0].rows.slice(2)] }] }, []).archive;
  expect(weekend.fx.map((p) => [p.date, p.price])).toEqual([["2026-11-30", "40"], ["2026-12-01", "40.6000"], ["2026-12-02", "42.42"]]);
  // Anlık kur satışın sonucunu değiştirmez, elde tutulan hissenin değerini değiştirir.
  const buy = trade("1", "2026-11-30", "18:00", "Alış", "10", "10").with(17, null),
    sell = trade("2", "2026-12-02", "11:00", "Satış", "10", "11").with(17, null),
    day = { ...stored, prices: [{ symbol: "UUU", provider: "K", price: "11", currency: "USD", quality: "Kapanış" as const, date: "2026-12-02" }] },
    result = (trades: Row[]) => performance({ trades }, [], blend(day, []).archive, [], "2026-12-02").tracks[0].points.at(-1)!.gain!.toNumber();
  expect(result([buy, sell])).toBe(110 * 41 - 100 * 40);
  expect(result([buy])).toBe(666.2);
  // Karşılaştırma günü olmasa da bugünkü ham kur korunur.
  const newer = { ...stored, fx: [...stored.fx, official("2026-12-02", "43")] };
  expect(blend(newer, []).archive.fx.at(-1)!.price).toBe("42.42");
  expect(blend({ ...stored, fx: [official("2026-11-27", "39")] }, []).archive.fx.map((p) => p.price)).toEqual(["39", "42.42"]);
  vi.useRealTimers();
});

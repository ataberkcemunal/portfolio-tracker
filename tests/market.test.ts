import { deflateRawSync } from "node:zlib";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { replay, valuation, type Archive, type Book, type Entry, type Price, type Row } from "../lib/engine";
import { forex, refresh as load, tick, tracked, unzip, type Keys, liveRows } from "../lib/market";
import { needsQuote } from "../lib/opening";
import { POST } from "../app/api/prices/route";

// Bütün değerler uydurmadır. 2020-03-06 cumadır.
const trade = (id: string, date: string, market: string, symbol: string, ccy: string, price: string, side = "Alış"): Row => [
  id, date, null, null, "A", market, symbol, side, ccy, "10", price, price + "0", String(Number(price) * 10), "0", "0", "Manuel",
  String(Number(price) * 10), ccy === "TRY" ? "1" : null, null, null, "10", null,
];
const mark = (symbol: string, value: string): Row => [symbol, "A", "TRY", "10", "10", null, null, value, value, null, null, null, null, "2020-03-06"];
const book: Book = {
  version: 1, source: "test",
  trades: [
    trade("1", "2020-03-04", "TEFAS", "FFF", "TRY", "2"),
    trade("2", "2020-03-04", "BIST", "GGGGG", "TRY", "100"),
    trade("3", "2020-03-04", "Kripto", "KKK", "TRY", "50"),
    trade("4", "2020-03-04", "Nasdaq", "UUU", "USD", "7"),
    trade("5", "2020-03-04", "Nasdaq", "UUU", "USD", "7", "Satış"),
  ],
  marks: [mark("FFF", "20"), mark("GGGGG", "1000"), mark("KKK", "500")],
  cash: [["A TL", "A", "TRY", "100", "0", "1"], ["A USD", "A", "USD", "10", "0", "5"]],
  debt: [["x", "x", "TRY", "50", "0", "50"]],
  flows: [], cards: [], issues: [], diff: [], events: [],
  history: [["2020-03-06", "1670", "50", null, "0", "1620", "1620"]],
};
const empty: Archive = { prices: [], fx: [] };
function zip(text: string) {
  const data = deflateRawSync(Buffer.from(text)), name = Buffer.from("x.csv");
  const local = Buffer.alloc(30), entry = Buffer.alloc(46), end = Buffer.alloc(22);
  local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(name.length, 26);
  entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(8, 10); entry.writeUInt32LE(data.length, 20); entry.writeUInt16LE(name.length, 28);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 10); end.writeUInt32LE(30 + name.length + data.length, 16);
  return Buffer.concat([local, name, data, entry, name, end]);
}
const bulletin = (date: string, close: string) =>
  zip(`TARIH;ISLEM  KODU;EN DUSUK FIYAT;EN YUKSEK FIYAT;KAPANIS FIYATI\nEN;EN;EN;EN;EN\n${date};GGGGG.F;90;110;${close}\n${date};YENI.E;9;11;10\n${date};GGGGG.V;1;1;1`);
const rates = (date: string, usd = "6") =>
  `<Tarih_Date Tarih="${date.split("-").reverse().join(".")}">` +
  [["USD", usd], ["EUR", "8"], ["GBP", "9"]].map(([c, v]) => `<Currency Kod="${c}" CurrencyCode="${c}"><Unit>1</Unit><ForexBuying>${v}</ForexBuying></Currency>`).join("");
const refresh = (b: Book, a: Archive, o = {}) => load(b, a, { keys, ...o });
let served: Record<string, (match: RegExpMatchArray) => Response>;
const calls: string[] = [];
let keys: Keys = {};
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2020-03-07T12:00:00Z"));
  calls.length = 0;
  keys = {};
  served = {
    "fonfiyat.*funds/FFF/": () => new Response("tarih;fiyat;buyukluk;yatirimci\n2020-03-06;2,200001;1;1\n2020-03-04;2,0;1;1\n2020-03-05;2,1;1;1\n"),
    "thb(\\d{4})(\\d\\d)(\\d\\d)1.zip": (m) => new Response(new Uint8Array(bulletin(`${m[1]}-${m[2]}-${m[3]}`, "105"))),
    "kurlar/\\d+/(\\d\\d)(\\d\\d)(\\d{4}).xml": (m) => new Response(rates(`${m[3]}-${m[2]}-${m[1]}`)),
    "ohlcs": () => Response.json([4, 5, 6, 7].map((d) => ({ pair: "KKKTRY", time: Date.UTC(2020, 2, d) / 1000, close: 50 + d }))),
    "ticker": () => Response.json({ data: [{ pair: "KKKTRY", last: 60, timestamp: Date.now() - 1000 }] }),
    "finnhub": () => Response.json({ c: 8, pc: 7.5, t: Date.UTC(2020, 2, 6, 18) / 1000 }),
  };
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    calls.push(url);
    for (const [pattern, answer] of Object.entries(served)) {
      const m = url.match(pattern);
      if (m) return answer(m);
    }
    return new Response("", { status: 404 });
  }));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("collects every missing day with its source and date", async () => {
  const { add, live, problems } = await refresh(book, empty);
  const of = (s: string) => add.prices.filter((p) => p.symbol === s).map((p) => [p.date, p.price, p.quality]);
  expect(of("FFF")).toEqual([["2020-03-04", "2.0", "NAV"], ["2020-03-05", "2.1", "NAV"], ["2020-03-06", "2.200001", "NAV"]]);
  expect(of("GGGGG").map((x) => x[0])).toEqual(["2020-03-04", "2020-03-05", "2020-03-06"]);
  // Kapanmamış kripto günü arşive girmez, canlı fiyat ayrı döner.
  expect(of("KKK").map((x) => x[0])).toEqual(["2020-03-04", "2020-03-05", "2020-03-06"]);
  expect(live.map((p) => [p.symbol, p.quality])).toEqual([["KKK", "Canlı"]]);
  expect(add.fx.filter((p) => p.symbol === "USD").at(-1)).toMatchObject({ date: "2020-03-06", price: "6" });
  expect(problems).toEqual(["ABD hisseleri için Finnhub anahtarı tanımlı değil."]);
});
it("asks only for days after the archive and never at weekends", async () => {
  const first = await refresh(book, empty);
  calls.length = 0;
  const second = await refresh(book, first.add);
  expect(second.add).toEqual(empty);
  expect(calls.filter((u) => /thb|kurlar/.test(u))).toEqual([]);
});
it("a failing source keeps the rest and leaves no gap", async () => {
  served["thb(\\d{4})(\\d\\d)(\\d\\d)1.zip"] = (m) =>
    m[3] === "05" ? new Response("", { status: 500 }) : new Response(new Uint8Array(bulletin(`${m[1]}-${m[2]}-${m[3]}`, "105")));
  const { add, problems } = await refresh(book, empty);
  expect(add.prices.filter((p) => p.symbol === "GGGGG").map((p) => p.date)).toEqual(["2020-03-04"]);
  expect(add.prices.filter((p) => p.symbol === "FFF")).toHaveLength(3);
  expect(problems.join()).toMatch(/bülteni alınamadı/);
});
it("holiday is skipped without an error", async () => {
  served["thb(\\d{4})(\\d\\d)(\\d\\d)1.zip"] = (m) =>
    m[3] === "05" ? new Response("", { status: 404 }) : new Response(new Uint8Array(bulletin(`${m[1]}-${m[2]}-${m[3]}`, "105")));
  const { add, problems } = await refresh(book, empty);
  expect(add.prices.filter((p) => p.symbol === "GGGGG").map((p) => p.date)).toEqual(["2020-03-04", "2020-03-06"]);
  expect(problems.join()).not.toMatch(/bülteni/);
});
it("implausible, zero, malformed or misdated values are not used", async () => {
  served["fonfiyat.*funds/FFF/"] = () => new Response("tarih;fiyat;x\n2020-03-04;2,0;1\n2020-03-05;20,0;1\n2020-03-06;2,1;1");
  served["thb"] = () => new Response("<html>bakım</html>");
  delete served["thb(\\d{4})(\\d\\d)(\\d\\d)1.zip"];
  served["kurlar/\\d+/(\\d\\d)(\\d\\d)(\\d{4}).xml"] = () => new Response(rates("2019-01-01"));
  served["ticker"] = () => Response.json({ data: [{ pair: "KKKTRY", last: 0, timestamp: Date.now() }] });
  const { add, live, problems } = await refresh(book, empty);
  expect(add.prices.filter((p) => p.symbol === "FFF").map((p) => p.date)).toEqual(["2020-03-04"]);
  expect(add.prices.some((p) => p.symbol === "GGGGG")).toBe(false);
  expect(add.fx).toEqual([]);
  expect(live).toEqual([]);
  expect(problems.join()).toMatch(/FFF fiyatında olağan dışı/);
  expect(problems.join()).toMatch(/TCMB kurları alınamadı/);
});
it("BIST gets today's delayed price during the session, the bulletin stays the close", async () => {
  // Cuma 12.00, Türkiye saati. Her adım bir dakikalık saklamayı aşar.
  let at = Date.parse("2020-03-06T09:00:00Z");
  const yahoo = (price: number, time: number) => () =>
    Response.json({ chart: { result: [{ meta: { symbol: "GGGGG.IS", currency: "TRY", regularMarketPrice: price, regularMarketTime: time / 1000, chartPreviousClose: 105 } }] } });
  vi.setSystemTime(at);
  served["GGGGG\\.IS"] = yahoo(106.5, at - 900000);
  const { live } = await refresh(book, empty, { quick: true });
  expect(live.find((p) => p.symbol === "GGGGG")).toMatchObject({ price: "106.5", quality: "Gecikmeli", date: "2020-03-06", provider: "Yahoo Finance" });
  expect((await tick(tracked(book, empty), {})).find((p) => p.symbol === "GGGGG")?.price).toBe("106.5");
  // Dünün fiyatı ve tek günde %25'i aşan değişim alınmaz.
  vi.setSystemTime((at += 61000));
  served["GGGGG\\.IS"] = yahoo(106.5, at - 86400000);
  expect((await tick(tracked(book, empty), {})).some((p) => p.symbol === "GGGGG")).toBe(false);
  vi.setSystemTime((at += 61000));
  served["GGGGG\\.IS"] = yahoo(140, at - 60000);
  expect((await tick(tracked(book, empty), {})).some((p) => p.symbol === "GGGGG")).toBe(false);
});
it("US quotes need a key, and close is archived only after the session", async () => {
  keys = { finnhub: "synthetic" };
  expect((await refresh(book, empty)).live.find((p) => p.symbol === "UUU")).toMatchObject({ currency: "USD", quality: "Canlı", price: "8" });
  served["finnhub"] = () => Response.json({ c: 8, t: Date.UTC(2020, 2, 6, 21) / 1000 });
  const closed = await refresh(book, empty);
  expect(closed.add.prices.find((p) => p.symbol === "UUU")).toMatchObject({ quality: "Kapanış", date: "2020-03-06" });
  expect(calls.join()).not.toContain("synthetic");
  // Seans içi yanıt önceki iş gününün kapanışını da arşive verir, tatilde aynı fiyat yinelenmez.
  served["finnhub"] = () => Response.json({ c: 8, pc: 7.5, t: Date.UTC(2020, 2, 6, 18) / 1000 });
  const eve = (await refresh(book, empty)).add.prices.filter((p) => p.symbol === "UUU");
  expect(eve.map((p) => [p.date, p.price, p.quality])).toEqual([["2020-03-05", "7.5", "Kapanış"]]);
  expect((await refresh(book, { prices: [{ ...eve[0], date: "2020-03-04" }], fx: [] })).add.prices.some((p) => p.symbol === "UUU")).toBe(false);
});
it("quick round asks only sources that move during the day", async () => {
  keys = { finnhub: "synthetic" };
  const { live, problems } = await refresh(book, empty, { quick: true });
  expect(live.map((p) => p.symbol).sort()).toEqual(["KKK", "UUU"]);
  expect(calls.filter((u) => /fonfiyat|thb|kurlar/.test(u))).toEqual([]);
  expect(problems).toEqual([]);
});
it("shared ticker gets a price only for the expected issuer", async () => {
  keys = { finnhub: "synthetic" };
  const other = { ...book, trades: book.trades.map((t) => t.map((v) => (v === "UUU" ? "QZZ" : v))) };
  const run = (profile: object) => {
    calls.length = 0;
    const { finnhub, ...rest } = served;
    served = { ...rest, "stock/profile2": () => Response.json(profile), finnhub };
    return refresh(other, empty);
  };
  const right = { ticker: "QZZ", name: "Synthetic PBC", exchange: "NASDAQ NMS - GLOBAL MARKET" };
  expect((await run(right)).live.find((p) => p.symbol === "QZZ")).toMatchObject({ price: "8" });
  for (const wrong of [{}, { ...right, name: "Antler Mining" }, { ...right, ticker: "QZZX" }, { ...right, exchange: "OTC MARKETS" }]) {
    const { live, add, problems } = await run(wrong);
    expect([...live, ...add.prices].some((p) => p.symbol === "QZZ")).toBe(false);
    expect(problems.join()).toMatch(/QZZ kaynakta beklenen şirketle eşleşmedi/);
    expect(calls.join()).not.toContain("/quote");
  }
});
it("new symbol is recognised only when the traded price matches the source", async () => {
  const buy = (symbol: string, amount: string): Entry => ({
    id: symbol, date: "2020-03-06", kind: "Alış", account: "A TL", target: "", note: "", symbol, amount, qty: "2", fee: "0", tax: "0",
  });
  served["funds/NEW/"] = () => new Response("tarih;fiyat;x\n2020-03-05;3,0;1\n2020-03-06;3,1;1");
  const run = (e: Entry) => refresh({ ...book, events: [e] }, empty);
  expect((await run(buy("NEW", "6.2"))).add.prices.find((p) => p.symbol === "NEW")).toMatchObject({ provider: "fonfiyat.com.tr / TEFAS" });
  const wrong = await run(buy("NEW", "6.6"));
  expect(wrong.add.prices.some((p) => p.symbol === "NEW")).toBe(false);
  expect(wrong.problems.join()).toMatch(/NEW için doğrulanmış/);
  expect((await run(buy("YENI", "20"))).add.prices.find((p) => p.symbol === "YENI")).toMatchObject({ provider: "Borsa İstanbul bülteni", price: "10" });
});
it("valuation uses current prices without changing the ledger", async () => {
  const s = replay(book), { add, live } = await refresh(book, empty);
  const v = valuation(s, add, live);
  // 10×2.200001 + 10×105 + 10×60 + 100 TL + 10 USD×6
  expect(v.gross?.toString()).toBe("1832.00001");
  expect(v.personal?.toString()).toBe("1782.00001");
  expect(v.complete).toBe(true);
  expect(s.gross?.toString()).toBe("1670");
  const none = valuation(s, empty, []);
  expect(none.gross?.toString()).toBe(s.gross?.toString());
  expect(none.complete).toBe(false);
});
it("archive provider keeps a symbol bound to its market", () => {
  const row = { symbol: "FFF", provider: "fonfiyat.com.tr / TEFAS", price: "2", currency: "TRY", quality: "NAV" as const, date: "2020-03-04" };
  const other = { ...book, trades: book.trades.map((t) => t.map((v, i) => (i === 5 ? null : v))) };
  expect(tracked(other, { prices: [row], fx: [] }).find((a) => a.symbol === "FFF")?.market).toBe("TEFAS");
  expect(tracked(other, empty).find((a) => a.symbol === "FFF")?.market).toBeNull();
});
it("closed positions and old foreign trades get their history once", async () => {
  // 2020-02-24 pazartesi. FFF 2020-03-05 tarihinde kapanır, UUU için kur 2020-02-24 gününe uzanır.
  const other: Book = {
    ...book,
    trades: [...book.trades.slice(0, 3), trade("4", "2020-02-24", "Nasdaq", "UUU", "USD", "7"), trade("5", "2020-03-04", "Nasdaq", "UUU", "USD", "7", "Satış"), trade("6", "2020-03-05", "TEFAS", "FFF", "TRY", "2.1", "Satış")],
    marks: book.marks.slice(1),
    history: [["2020-03-06", "1650", "50", null, "0", "1600", "1600"]],
  };
  const first = await refresh(other, empty);
  expect(first.add.prices.filter((p) => p.symbol === "FFF").map((p) => p.date)).toEqual(["2020-03-04", "2020-03-05", "2020-03-06"]);
  const merge = (a: Archive, b: Archive): Archive => ({
    prices: [...a.prices, ...b.prices].sort((x, y) => x.date.localeCompare(y.date)),
    fx: [...a.fx, ...b.fx].sort((x, y) => x.date.localeCompare(y.date)),
  });
  expect(first.add.fx[0].date).toBe("2020-02-28");
  const second = await refresh(other, first.add);
  expect([...new Set(second.add.fx.map((p) => p.date))]).toEqual(["2020-02-27", "2020-02-26", "2020-02-25", "2020-02-24"]);
  calls.length = 0;
  const third = await refresh(other, merge(first.add, second.add));
  expect(third.add).toEqual(empty);
  // Fon satılsa da izlenir. Geçmiş, defterin ilk işleminden önce başlar.
  expect(calls.filter((u) => /fonfiyat|kurlar/.test(u))).toEqual(["https://fonfiyat.com.tr/v1/funds/FFF/history.csv?from=2020-02-14"]);
});
it("broken archive is refused", () => {
  expect(() => unzip(Buffer.from("PK"))).toThrow();
  expect(unzip(zip("merhaba"))).toBe("merhaba");
});
it("price endpoint refuses foreign origins and anonymous callers", async () => {
  const url = "https://example.test/api/prices";
  const call = (origin: string) => POST(new Request(url, { method: "POST", headers: { origin, "content-type": "application/json" }, body: "{}" }));
  vi.stubEnv("APP_ORIGIN", "https://example.test");
  expect((await call("https://evil.test")).status).toBe(403);
  expect((await call("https://example.test")).status).toBe(401);
  expect(calls).toEqual([]);
});
// Gerçek kaynaklar: LIVE=private/portfolio.json pnpm vitest run tests/market.test.ts
it.skipIf(!process.env.LIVE)("LIVE sources answer for the real book", async () => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  const real: Book = JSON.parse(readFileSync(process.env.LIVE!, "utf8"));
  const first = await refresh(real, empty), second = await refresh(real, first.add);
  const count = (xs: { symbol: string }[]) => Object.entries(Object.groupBy(xs, (x) => x.symbol)).map(([k, v]) => k + ":" + v!.length).join(" ");
  const v = valuation(replay(real), first.add, first.live);
  process.stderr.write(`CANLI arşiv ${count(first.add.prices)} | kur ${count(first.add.fx)} | anlık ${count(first.live)} | ikinci tur ${second.add.prices.length + second.add.fx.length} | tam ${v.complete}\n` + first.problems.map((p) => "CANLI sorun " + p + "\n").join("") +
    first.add.prices.filter((p, i, a) => a.findLastIndex((x) => x.symbol === p.symbol) === i).map((p) => `CANLI son ${p.symbol} ${p.date} ${p.price} ${p.provider}\n`).join(""));
}, 90000);

it("collects 15 minute prices of all sessions and the overnight market once", async () => {
  keys = { alpaca: { id: "synthetic-id", secret: "synthetic-secret" } };
  const bar = (t: string, c: number) => ({ t, c });
  served = {
    "stocks/bars.*feed=boats": () => Response.json({ bars: { UUU: [bar("2020-03-04T02:00:00Z", 6.9)] } }),
    "stocks/bars.*feed=sip": () =>
      Response.json({ bars: { UUU: [bar("2020-03-04T15:00:00Z", 7), bar("2020-03-04T15:15:00Z", 70), bar("2020-03-04T15:30:00Z", 7.1), bar("2020-03-04T20:45:00Z", 7.2), bar("2020-03-04T21:30:00Z", 9)] } }),
    "klines": () => Response.json({ s: "ok", t: [Date.UTC(2020, 2, 4, 10) / 1000], c: [51] }),
    ...served,
  };
  const first = await refresh(book, empty, { bars: true, quick: true }),
    us = first.add.bars!.find((b) => b.symbol === "UUU")!;
  // Tek dilimlik hatalı baskı atılır. Satılan hissenin son günü Türkiye saatiyle gece yarısı biter.
  expect(us.rows.map((r) => r[1])).toEqual(["6.9", "7", "7.1", "7.2"]);
  expect(us.rows.at(-1)![0]).toBe(Date.UTC(2020, 2, 4, 21) / 1000);
  expect(first.add.bars!.find((b) => b.symbol === "KKK")!.rows).toEqual([[Date.UTC(2020, 2, 4, 10, 15) / 1000, "51"]]);
  expect(calls.join()).not.toContain("synthetic");
  calls.length = 0;
  await refresh(book, { ...first.add }, { bars: true, quick: true });
  expect(calls.filter((u) => /alpaca/.test(u))).toEqual([]);
  served["klines"] = () => Response.json({ s: null, t: [], c: [] });
  expect((await refresh(book, first.add, { bars: true, quick: true })).problems).toEqual([]);
  // Aynı kodlu başka şirket: ilk fiyat işlem fiyatıyla tutmaz.
  served["stocks/bars.*feed=boats"] = () => Response.json({ bars: {} });
  served["stocks/bars.*feed=sip"] = () => Response.json({ bars: { UUU: [bar("2020-03-04T15:00:00Z", 30)] } });
  const wrong = await refresh(book, empty, { bars: true, quick: true });
  expect(wrong.add.bars ?? []).toEqual([]);
  expect(wrong.problems.join()).toMatch(/UUU gün içi fiyatları alınamadı/);
});
it("live tick follows the session and takes the newest trade", async () => {
  const open = { symbol: "UUU", since: "2020-03-04", until: null, price: "7", currency: "USD", market: "ABD" as const };
  keys = { finnhub: "synthetic", alpaca: { id: "a", secret: "b" } };
  served = {
    "quotes/latest": () => Response.json({ quotes: { UUU: { ap: 8.2, bp: 8, t: "2020-03-06T02:00:00Z" } } }),
    "trades/latest.*iex": () => Response.json({ trades: { UUU: { p: 8.3, t: "2020-03-06T12:00:00Z" } } }),
    "trades/latest.*delayed_sip": () => Response.json({ trades: { UUU: { p: 8.4, t: "2020-03-06T12:30:00Z" } } }),
    ...served,
    "finnhub": () => Response.json({ c: 7.9, t: Date.UTC(2020, 2, 5, 21) / 1000 }),
  };
  vi.setSystemTime(new Date("2020-03-06T02:00:10Z"));
  expect(await tick([open], keys)).toMatchObject([{ price: "8.1", quality: "Canlı", date: "2020-03-06" }]);
  vi.setSystemTime(new Date("2020-03-06T12:45:00Z"));
  expect(await tick([open], keys)).toMatchObject([{ price: "8.4", quality: "Gecikmeli" }]);
  // Hafta sonu kaynak sorulmaz.
  vi.setSystemTime(new Date("2020-03-07T12:00:00Z"));
  calls.length = 0;
  expect(await tick([open, { ...open, symbol: "ZZZ", until: "2020-03-05" }], keys)).toEqual([]);
  expect(calls).toEqual([]);
});

it("live exchange rates come with their history and reject another pair", async () => {
  const start = Date.UTC(2020, 2, 6, 12) / 1000,
    chart = (symbol: string) => ({
      chart: {
        result: [
          {
            meta: { symbol, currency: "TRY", regularMarketTime: start + 2000, regularMarketPrice: 6.2 },
            timestamp: [start - 21 * 86400, start - 21 * 86400 + 900, start, start + 900],
            indicators: { quote: [{ close: [5.8, 5.9, null, 6.1] }] },
          },
        ],
      },
    });
  served = { "chart/(...TRY=X)": (m) => Response.json(chart(m[1])) };
  const past = await forex(true);
  // Boş dilim atlanır, geçmiş işlemler için tüm kapanmış dilimler kalır.
  expect(past.map((b) => b.symbol)).toEqual(["USD", "EUR", "GBP"]);
  expect(past[0].rows).toEqual([[start - 21 * 86400 + 900, "5.8000"], [start - 21 * 86400 + 1800, "5.9000"], [start + 1800, "6.1000"], [start + 2000, "6.2000"]]);
  served = { "chart/": () => Response.json(chart("USDKRW=X")) };
  await expect(forex(false)).rejects.toThrow();
  // Başarısız yanıt yarım dakika sonra yeniden denenir.
  vi.setSystemTime(Date.now() + 31000);
  served = { "chart/(...TRY=X)": (m) => Response.json(chart(m[1])) };
  expect((await forex(false))[0].rows).toEqual([[start + 2000, "6.2000"]]);
  // Kısa süre içinde kaynak yeniden sorulmaz.
  calls.length = 0;
  await forex(false);
  expect(calls).toEqual([]);
});

it("the dollar follows USDT while the currency market is closed", async () => {
  // 2020-03-06 cuma. Piyasa New York 17.00'de, yani 22.00 UTC'de kapanır.
  const friday = Date.UTC(2020, 2, 6, 12, 15) / 1000,
    close = Date.UTC(2020, 2, 6, 22) / 1000,
    sunday = Date.UTC(2020, 2, 8, 18, 15) / 1000;
  vi.setSystemTime(new Date("2020-03-08T19:00:00Z"));
  let usdt = 6.21;
  served = {
    // Kaynağın pazar akşamı verdiği birkaç işlemlik fiyat kullanılmaz.
    "chart/(...TRY=X)": (m) => Response.json({ chart: { result: [{
      meta: { symbol: m[1], currency: "TRY", regularMarketTime: sunday, regularMarketPrice: 6.1 },
      timestamp: [friday, close - 900, close], indicators: { quote: [{ close: [6.19, 6.2, 6.15] }] },
    }] } }),
    "klines.*USDTTRY": () => Response.json({ s: "ok", t: [friday, close, sunday - 900], c: [6.3, 6.2, 6.205] }),
    "ticker.*USDTTRY": () => Response.json({ data: [{ pair: "USDTTRY", last: usdt, timestamp: Date.now() - 1000 }] }),
  };
  const [usd, eur] = await forex(true),
    now = Date.now() / 1000 - 1;
  expect(usd).toMatchObject({ symbol: "USD", provider: "BtcTurk USDT/TL" });
  expect(usd.rows).toEqual([[friday + 900, "6.1900"], [close, "6.2000"], [close + 900, "6.2000"], [sunday, "6.2050"], [now, "6.2100"]]);
  expect(eur.rows).toEqual([[friday + 900, "6.1900"], [close, "6.2000"]]);
  expect((await forex(false)).map((b) => b.rows)).toEqual([[[now, "6.2100"]], [], []]);
  // Sabitini yitiren USDT dolar yerine geçmez.
  vi.setSystemTime(Date.now() + 301000);
  usdt = 5;
  expect((await forex(true))[0]).toMatchObject({ rows: [[friday + 900, "6.1900"], [close, "6.2000"]] });
  // Piyasa açılınca USDT sorulmaz.
  vi.setSystemTime(new Date("2020-03-08T22:30:00Z"));
  calls.length = 0;
  await forex(false);
  expect(calls.some((u) => /btcturk/.test(u))).toBe(false);
});

it("keeps only the newest timed live price and rate per symbol for storage", () => {
  const p = (symbol: string, price: string, time?: string, quality = "Canlı") =>
    ({ symbol, provider: "Kaynak", price, currency: "TRY", quality, date: "2020-01-02", time }) as Price;
  const rows = liveRows(
    [p("AAA", "1", "2020-01-02T07:00:00.000Z"), p("AAA", "2", "2020-01-02T08:00:00.000Z"), p("BBB", "3"), p("CCC", "4", "2020-01-02T08:00:00.000Z", "NAV"), p("D D", "5", "2020-01-02T08:00:00.000Z")],
    [{ symbol: "USD", provider: "Kur", currency: "TRY", rows: [[1577944800, "6.1"], [1577948400, "6.2"]] }, { symbol: "EUR", provider: "Kur", currency: "TRY", rows: [] }],
  );
  expect(rows).toEqual([
    { kind: "price", symbol: "AAA", provider: "Kaynak", price: "2", currency: "TRY", quality: "Canlı", at: "2020-01-02T08:00:00.000Z" },
    { kind: "rate", symbol: "USD", provider: "Kur", price: "6.2", currency: "TRY", quality: "Canlı", at: "2020-01-02T07:00:00.000Z" },
  ]);
});

it("waits only for missing or stale quotes in active markets", () => {
  const state = replay(book),
    bist = { ...state, accounts: [], marks: state.marks.slice(0, 2) },
    friday = Date.parse("2020-03-06T11:00:00Z"),
    saturday = Date.parse("2020-03-07T11:00:00Z"),
    quote = (symbol: string, at: number): Price => ({
      symbol, time: new Date(at).toISOString(), quality: "Canlı", provider: "Test",
      date: "2020-03-06", price: "100", currency: "TRY",
    });
  expect(needsQuote(bist, null, saturday)).toBe(false);
  expect(needsQuote(bist, null, friday)).toBe(true);
  expect(needsQuote(bist, { live: [quote("GGGGG", friday - 30000)], rates: [] }, friday)).toBe(false);
  expect(needsQuote(bist, { live: [quote("GGGGG", friday - 30001)], rates: [] }, friday)).toBe(true);
  const live = [quote("KKK", saturday)];
  expect(needsQuote(state, { live, rates: [] }, saturday)).toBe(true);
  const rates = [{ symbol: "USD", provider: "Test", currency: "TRY", rows: [[saturday / 1000, "5"] as [number, string]] }];
  expect(needsQuote(state, { live, rates }, saturday)).toBe(false);
  expect(needsQuote(state, { live: [], rates }, saturday)).toBe(true);
});

it("the scheduled job reuses the ticker response for the opening cache", async () => {
  let handler!: (req: Request) => Promise<Response>;
  vi.stubGlobal("Deno", { serve: (fn: typeof handler) => { handler = fn; } });
  vi.stubEnv("SUPABASE_URL", "https://example.invalid");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test");
  served.job_read = () => Response.json({ book, archive: empty });
  served.job_save = () => Response.json(1);
  await import("../supabase/functions/prices/index");
  const response = await handler(new Request("https://example.invalid", {
    method: "POST", headers: { "x-job": "ab".repeat(32) }, body: "{}",
  }));
  expect(await response.json()).toMatchObject({ saved: 1, cached: 1 });
  const writes = vi.mocked(fetch).mock.calls.filter(([url]) => String(url).endsWith("/job_save"));
  expect(writes).toHaveLength(2);
  expect(JSON.parse(String(writes[1][1]?.body)).payload.live).toMatchObject([{ symbol: "KKK", price: "60" }]);
  expect(calls.filter((url) => url.includes("/ticker?"))).toHaveLength(1);
});

import { afterAll, beforeAll, expect, it, vi } from "vitest";
import D from "decimal.js";
import { dayDetails, mapWeights, returnCalendar, parked, spending, period, withCash, withInterest, accrue, effects, kinds, performance, replay, wealth, type Archive, type Book, type Entry, type Price, type Row } from "../lib/engine";

// Bütün değerler uydurmadır. Açılış 2026-12-14 pazartesi.
const opened = "2026-12-14";
beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-20T12:00:00Z"));
});
afterAll(() => {
  vi.useRealTimers();
});
const trade = (seq: string, date: string, symbol: string, side: string, qty: string, price: string, ccy = "TRY"): Row => {
  const net = String(Number(qty) * Number(price));
  return [seq, date, null, null, "Aracı A", ccy === "TRY" ? "BIST" : "Nasdaq", symbol, side, ccy, qty, price, net, net, "0", "0", "Manuel", net, ccy === "TRY" ? "1" : null, null, null, qty, null];
};
const price = (symbol: string, date: string, value: string, currency = "TRY"): Price => ({ symbol, date, price: value, currency, provider: "Örnek", quality: "Kapanış" });
const make = (trades: Row[], marks: [string, string, string][], cash: [string, string], debt: string, flows: Row[] = []): Book => {
  const gross = marks.reduce((a, m) => a + Number(m[2]), 0) + Number(cash[0]) + Number(cash[1]) * 5;
  return {
    version: 1, source: "test", trades,
    marks: marks.map(([s, q, v]) => [s, "Aracı A", "TRY", q, q, null, null, v, v, null, null, null, null, opened]),
    cash: [["M TL", "Aracı A", "TRY", cash[0], "0", "1"], ["M USD", "Aracı A", "USD", "0", cash[1], "5"], ["B TL", "Banka", "TRY", "0", "0", "1"]],
    debt: Number(debt) ? [["x", "x", "TRY", debt, "0", debt]] : [],
    flows, cards: [], issues: [], diff: [], events: [],
    history: [[opened, String(gross), debt, null, "0", String(gross - Number(debt)), String(gross - Number(debt))]],
  };
};
let n = 0;
const entry = (kind: Entry["kind"], date: string, amount: string, more: Partial<Entry> = {}): Entry => ({ id: String(++n), date, kind, account: "M TL", target: "", amount, note: "", ...more });
const run = (book: Book, events: Entry[], archive: Archive, today: string) => {
  const b = { ...book, events }, s = replay(b), perf = performance(s, [], archive, [], today);
  return { s, perf, days: wealth(b, s, perf, archive) };
};
const texts = (xs: ({ toString(): string } | null)[]) => xs.map((x) => x && x.toString());

// 900 emanet, 100 kendi parasıyla 10 adet alınır.
const trust = make([trade("1", "2026-12-10", "GGG", "Alış", "10", "100")], [["GGG", "10", "1000"]], ["50", "0"], "900");
const link = entry("Emanet", "2026-12-10", "900", { symbol: "GGG" });
const path = (values: string[]): Archive => ({ prices: values.map((v, i) => price("GGG", "2026-12-" + (10 + i), v)), fx: [] });

it("sizes only owned positions and counts each day's investment gain once", () => {
  const { perf } = run(trust, [link], path(["100", "120", "95", "80", "100"]), opened),
    t = perf.tracks[0], closed = { ...t, qty: new D(0) },
    other = { ...t, key: "other", value: new D(300), lent: [new D(0)] },
    weights = mapWeights([closed, t, other, { ...t, value: null }, { ...other, group: "Nema" }]);
  expect(texts(weights.map((w) => w.value))).toEqual(["300", "100"]);
  expect(texts(weights.map((w) => w.weight))).toEqual(["75", "25"]);
  const cal = returnCalendar(perf);
  expect(texts(cal.days.map((d) => d.gain))).toEqual(["0", "200", "-250", "-50", "100"]);
  expect([cal.up, cal.down]).toEqual([2, 2]);
  expect(dayDetails(perf, 2).loser?.t.symbol).toBe("GGG");
  expect(dayDetails(perf, 2).winner).toBeUndefined();
  expect(dayDetails(perf, 1).winner?.gain?.toString()).toBe("200");
  expect(returnCalendar({ ...perf, tracks: [] }).best).toBeUndefined();
  expect(returnCalendar({ ...perf, tracks: [], days: Array(100).fill(opened) }).days[0].index).toBe(10);
});

it("lender takes the loss, owner keeps the whole gain", () => {
  const { perf: { tracks: [t] }, days } = run(trust, [link], path(["100", "120", "95", "80", "100"]), opened);
  expect(texts(t.lent)).toEqual(["900", "900", "900", "800", "900"]);
  // Kâr/zarar kullanıcıya düşen bölümdür, emanet sahibine düşen 100 ayrıca tutulur.
  expect(texts(t.points.map((p) => p.gain))).toEqual(["0", "200", "-50", "-100", "0"]);
  expect(texts(t.covers!)).toEqual(["0", "0", "0", "100", "0"]);
  expect(texts(days.map((d) => d.value))).toEqual(["150", "350", "100", "50", "150"]);
  expect(days.at(-1)!.owed.toString()).toBe("0");
});
it("sale keeps the loss with the lender and repayment settles it", () => {
  const sell = entry("Satış", "2026-12-15", "800", { symbol: "GGG", qty: "10", fee: "0", tax: "0" }),
    take = entry("Takas", "2026-12-16", "800"), pay = entry("Borç iadesi", "2026-12-16", "800");
  const { perf: { tracks: [t] }, days } = run(trust, [link, sell, take, pay], path(["100", "100", "100", "100", "100"]), "2026-12-17");
  expect(texts(t.lent).slice(-3)).toEqual(["800", "0", "0"]);
  expect(texts(days.map((d) => d.value)).slice(-3)).toEqual(["50", "50", "50"]);
  expect([t.real.toString(), t.covers!.at(-1)!.toString()]).toEqual(["-100", "100"]);
});
it("after repayment the asset's later loss belongs to the owner", () => {
  const { days } = run(make([trade("1", "2026-12-10", "GGG", "Alış", "10", "100")], [["GGG", "10", "1000"]], ["950", "0"], "900"),
    [link, entry("Borç iadesi", opened, "900")],
    { prices: [price("GGG", "2026-12-10", "100"), price("GGG", "2026-12-15", "70")], fx: [] }, "2026-12-15");
  expect(texts(days.map((d) => d.value)).slice(-2)).toEqual(["1050", "750"]);
});
it("trust can move to another asset", () => {
  const book = make([trade("1", "2026-12-10", "GGG", "Alış", "10", "100"), trade("2", "2026-12-12", "GGG", "Satış", "10", "110"), trade("3", "2026-12-12", "HHH", "Alış", "10", "110")], [["HHH", "10", "1100"]], ["50", "0"], "900");
  const { days } = run(book, [link, entry("Emanet", "2026-12-12", "900", { symbol: "HHH" })], { prices: [price("GGG", "2026-12-10", "100"), price("HHH", "2026-12-12", "110"), price("HHH", opened, "60")], fx: [] }, opened);
  expect(texts(days.map((d) => d.lent))).toEqual(["900", "900", "900", "900", "600"]);
  expect(texts(days.map((d) => d.value))).toEqual(["150", "150", "250", "250", "50"]);
});
it("trust needs a traded symbol and cannot exceed the debt", () => {
  expect(() => replay({ ...trust, events: [entry("Emanet", opened, "900", { symbol: "YOK" })] })).toThrow(/işlem yok/);
  expect(() => replay({ ...trust, events: [entry("Emanet", opened, "901", { symbol: "GGG" })] })).toThrow(/borcunu/);
});
it("wealth before the opening is rebuilt from trades, income and the day's rate", () => {
  const book = make([trade("1", "2026-12-11", "UUU", "Alış", "10", "10", "USD"), trade("2", opened, "UUU", "Satış", "10", "12", "USD")], [], ["100", "120"], "0", [["2026-12-12", null, "Maaş", "Gerçekleşti", "B", "TRY", "40"], ["2026-12-20", null, "Maaş", "Planlandı", "B", "TRY", "40"]]);
  const archive: Archive = { prices: [price("UUU", "2026-12-11", "10", "USD"), price("UUU", "2026-12-13", "11", "USD")], fx: ["4", "4", "5", "5"].map((v, i) => price("USD", "2026-12-" + (11 + i), v)) };
  const { days } = run(book, [], archive, opened);
  // Alıştan önce döviz yoktur. 100 USD o günün 4 TL kuruyla TL'den karşılanır.
  expect(texts(days.map((d) => d.value))).toEqual(["460", "500", "650", "700"]);
  expect(run(book, [], { ...archive, fx: [] }, opened).days[0].value).toBeNull();
});
it("effects match the balances replay produces", () => {
  const book = make([trade("1", "2026-12-10", "GGG", "Alış", "10", "100")], [["GGG", "10", "1000"]], ["500", "20"], "300");
  const g = { symbol: "GGG", fee: "1", tax: "2" };
  const events = [entry("Maaş", opened, "40"), entry("Harcama", opened, "5"), entry("Masraf İadesi", opened, "6"), entry("Nema", opened, "7"), entry("Nema", "2026-12-01", "9"), entry("Transfer", opened, "8", { target: "B TL" }), entry("Borç iadesi", opened, "9"), entry("Emanet", opened, "300", { symbol: "GGG" }), entry("Takas", opened, "20", { account: "M USD" }), entry("Kart açılış borcu", opened, "50", { target: "K" }), entry("Kart harcaması", opened, "11", { target: "K" }), entry("Kart ödemesi", opened, "12", { target: "K" }), entry("Alış", opened, "100", { ...g, qty: "1" }), entry("Satış", opened, "90", { ...g, qty: "1" }), entry("Fiyat", opened, "99", { symbol: "GGG" }), entry("Kur", opened, "6", { account: "M USD" })];
  events.push(entry("Döviz Alım/Satım", opened, "10", { target: "M USD", received: "2", rate: "5", fee: "1" }));
  events.push(entry("Kuruş farkı", opened, "0.01", { target: "Artış", note: "Örnek belge" }));
  expect(new Set(events.map((e) => e.kind)).size).toBe(kinds.length - 1);
  const s = replay({ ...book, events }), all = events.filter((e) => e.date >= opened).flatMap(effects);
  for (const a of s.accounts) {
    const row = book.cash.find((r) => r[0] === a.name)!, of = all.filter((x) => x.account === a.name);
    expect(of.reduce((x, y) => x.plus(y.free), a.free.minus(row[3]!).neg()).toString()).toBe("0");
    expect(of.reduce((x, y) => x.plus(y.pending), a.pending.minus(row[4]!).neg()).toString()).toBe("0");
  }
});

it("uses actual FX consideration and source fees once, even on a same-day round trip", () => {
  const date = "2026-12-15", archive = { ...path(["100"]), fx: [price("USD", opened, "6")] },
    buy = entry("Döviz Alım/Satım", date, "25", { target: "M USD", received: "5", rate: "5", fee: "1" }),
    sell = entry("Döviz Alım/Satım", date, "4", { account: "M USD", target: "M TL", received: "24", rate: "6", fee: "1" });
  for (const events of [[buy], [buy, sell]]) {
    const { s, days, perf } = run(trust, events, archive, date),
      usd = withCash(perf, days, s, archive).tracks.find((t) => t.symbol === "USD")!,
      closed = events.length === 2;
    expect(texts([usd.cost, usd.fees, usd.real, usd.points.at(-1)!.gain, days.at(-1)!.drift])).toEqual(
      closed ? ["0", "7", "-2", "-2", "-2"] : ["26", "1", "0", "4", "4"]);
    expect(texts([s.salary, s.spent])).toEqual(["0", "0"]);
  }
});

it("prices both legs of a cross currency exchange at one common TRY basis", () => {
  const date = "2026-12-15", book = { ...trust, cash: [...trust.cash, ["M EUR", "Aracı A", "EUR", "0", "0", "11"]] },
    archive = { ...path(["100"]), fx: [price("USD", opened, "5"), price("EUR", opened, "11")] },
    events = [entry("Döviz Alım/Satım", date, "25", { target: "M USD", received: "5", rate: "5", fee: "0" }),
      entry("Döviz Alım/Satım", date, "4", { account: "M USD", target: "M EUR", received: "2", rate: "2", fee: "1" })],
    { s, days, perf } = run(book, events, archive, date),
    tracks = withCash(perf, days, s, archive).tracks.filter((t) => t.group === "Döviz");
  expect(texts(tracks.map((t) => t.cost))).toEqual(["0", "25"]);
  expect(texts(tracks.map((t) => t.fees))).toEqual(["0", "5"]);
  expect(texts(tracks.map((t) => t.points.at(-1)!.gain))).toEqual(["0", "-3"]);
  expect(days.at(-1)!.drift?.toString()).toBe("-3");
});

const at = (text: string) => new Date(text + "+03:00");
const yieldOf = (events: Entry[], now: string, cash: [string, string] = ["20000", "1000"]) => {
  const b = { ...make([], [], cash, "0"), events };
  return accrue(b, replay(b), at(now));
};
it("interest accrues nightly on counted balances and compounds", () => {
  // 20000 × 0,31 / 365 × 0,825 = 14,01
  const [tl, usd, ...rest] = yieldOf([], "2026-12-16T10:00:00");
  expect(rest).toEqual([]);
  expect(tl.credits.map((c) => [c.date, c.amount.toString()])).toEqual([["2026-12-15", "14.01"], ["2026-12-16", "14.02"]]);
  expect(yieldOf([], "2026-12-16T00:10:00")[0].credits).toHaveLength(1);
  // Takastaki dolar nemalanmaz, serbest kalınca stopajsız işler.
  expect([usd.base.toString(), usd.credits.length]).toEqual(["0", 0]);
  const free = yieldOf([entry("Takas", opened, "1000", { account: "M USD" })], "2026-12-15T10:00:00")[1];
  expect(free.credits.map((c) => c.amount.toString())).toEqual(["0.09"]);
});
it("lower limit, late money and a recorded payout are respected", () => {
  expect(yieldOf([], "2026-12-16T10:00:00", ["14999.99", "0"])[0].credits).toEqual([]);
  expect(yieldOf([], "2026-12-15T10:00:00", ["15000", "0"])[0].credits).toHaveLength(1);
  const first = (e: Entry) => yieldOf([e], "2026-12-15T10:00:00")[0].credits[0]?.amount.toString();
  expect(first(entry("Maaş", opened, "20000", { note: "17:29 maaş" }))).toBe("28.03");
  expect(first(entry("Maaş", opened, "20000", { note: "17:30 maaş" }))).toBe("14.01");
  expect(first(entry("Harcama", opened, "10000", { note: "22:00 çekim" }))).toBeUndefined();
  const paid = yieldOf([entry("Nema", "2026-12-16", "28.03")], "2026-12-17T10:00:00")[0];
  expect(paid.credits.map((c) => c.date)).toEqual(["2026-12-17"]);
});

it("cash held in foreign currency shows its own rate gain", () => {
  const book = make([], [], ["100", "10"], "0"),
    fx = [["2026-12-14", "5"], ["2026-12-15", "6"], ["2026-12-16", "5.5"]].map(([d, v]) => price("USD", d, v)),
    sale = entry("Transfer", "2026-12-15", "1", { target: "B TL" });
  // Performans ilk işlemle başlar, bu yüzden açılış gününde küçük bir alış bulunur.
  const base = { ...book, ...make([trade("1", opened, "GGG", "Alış", "1", "1")], [["GGG", "1", "1"]], ["100", "10"], "0") };
  const { days } = run(base, [sale], { prices: [], fx }, "2026-12-17");
  expect(texts(days.map((d) => d.drift))).toEqual(["0", "10", "-5", "0"]);
});

it("currency received today is worth the live rate, the sale keeps the official one", () => {
  const base = make([trade("1", "2026-12-10", "UUU", "Alış", "10", "10", "USD"), trade("2", opened, "UUU", "Satış", "10", "12", "USD")], [], ["100", "120"], "0"),
    fx = [price("USD", "2026-12-10", "5"), price("USD", "2026-12-11", "5")],
    live = { ...price("USD", opened, "6"), quality: "Canlı" as const, time: opened + "T10:00:00.000Z" };
  const { perf, days } = run(base, [], { prices: [price("UUU", "2026-12-10", "10", "USD")], fx: [...fx, live], official: fx }, opened);
  expect(perf.tracks[0].points.at(-1)!.gain!.toString()).toBe("100");
  expect(days.at(-1)!.drift!.toString()).toBe("120");
  expect(days.at(-1)!.value!.toString()).toBe("820");
  // Döviz kendi maliyeti ve kârıyla varlıkların yanına eklenir, değişim toplam sonuca girer.
  const all = withCash(perf, days, replay(base), { prices: [], fx: [...fx, live], official: fx }),
    usd = all.tracks.at(-1)!,
    last = period(all.tracks, 0, all.days.length - 1);
  expect([usd.symbol, usd.qty, usd.cost, usd.value, usd.open, usd.real, usd.daily].join()).toBe("USD,120,600,720,120,0,120");
  expect(last.gain!.toString()).toBe("220");
  // Satıştan gelen para hisseyle birlikte iki kez sermaye sayılmaz: dört gün 500, son gün 600 TL.
  expect(last.percent!.toFixed(2)).toBe("42.31");
});

it("moves the difference between stock and cash gains without changing total wealth", () => {
  const buy = trade("1", "2026-12-10", "UUU", "Alış", "10", "10", "USD").with(17, "5"),
    sell = trade("2", opened, "UUU", "Satış", "10", "12", "USD").with(17, "5.5"),
    base = make([buy, sell], [], ["100", "120"], "0"),
    archive = { prices: [price("UUU", "2026-12-10", "10", "USD")], fx: [price("USD", "2026-12-10", "5"), price("USD", opened, "6")],
      official: [price("USD", "2026-12-10", "5")] },
    { s, perf, days } = run(base, [], archive, opened),
    all = withCash(perf, days, s, archive);
  expect(texts([days.at(-1)!.value, days.at(-1)!.drift, all.tracks[0].real, all.tracks[1].cost, all.tracks[1].open,
    period(all.tracks, 0, all.days.length - 1).gain])).toEqual(["820", "60", "160", "660", "60", "220"]);
});

it("buying with held currency does not count the same money twice", () => {
  const trades = [trade("1", "2026-12-10", "UUU", "Alış", "10", "10", "USD"), trade("2", "2026-12-11", "UUU", "Satış", "10", "12", "USD"), trade("3", opened, "UUU", "Alış", "10", "12", "USD")],
    base = make(trades, [["UUU", "10", "600"]], ["100", "0"], "0"),
    archive: Archive = { prices: [price("UUU", "2026-12-10", "10", "USD"), price("UUU", opened, "12", "USD")], fx: [price("USD", "2026-12-10", "5")] },
    { s, perf, days } = run(base, [], archive, opened),
    all = withCash(perf, days, s, archive),
    usd = all.tracks.at(-1)!;
  expect([usd.symbol, usd.qty, usd.cost, usd.open, usd.real].join()).toBe("USD,0,0,,0");
  expect(period(all.tracks, 2, 2).gain!.toString()).toBe("0");
  // Üç gün boyunca bağlı para 500, 600 ve 600 TL.
  expect(period(all.tracks, 0, 2).percent!.toFixed(2)).toBe("17.65");
});

it("the same money parked in a fund earns that fund's return after tax", () => {
  // 1.000 TL ile 10 adet alınır, yarısı satılır. Fon 1,00 → 1,10 → 1,20 olur.
  const trades = [trade("1", "2026-12-10", "BBB", "Alış", "10", "100"), trade("2", "2026-12-11", "BBB", "Satış", "5", "300")],
    base = make(trades, [["BBB", "5", "500"]], ["0", "0"], "0"),
    fund = [price("FON", "2026-12-09", "1"), price("FON", "2026-12-11", "1.1"), price("FON", "2026-12-12", "1.2")],
    { perf } = run(base, [], { prices: [price("BBB", "2026-12-10", "100"), ...fund], fx: [] }, opened),
    gains = parked(perf, { prices: fund, fx: [] }, "FON").get(perf.tracks[0].key)!;
  // 11.12: 100 TL brüt kâr. 12.12: satılan yarıdan 50, kalan yarıdan 100 TL brüt. Hepsinden %17,5 stopaj düşer.
  expect(texts(gains)).toEqual(["0", "82.5", "123.75", "123.75", "123.75"]);
  // İşlem gününde fonun fiyatı yoksa sonuç uydurulmaz.
  expect(parked(perf, { prices: fund.slice(1), fx: [] }, "FON").get(perf.tracks[0].key)!.every((x) => x === null)).toBe(true);
});
it("interest counts as profit so result and wealth move together", () => {
  const base = make([trade("1", "2026-12-10", "GGG", "Alış", "10", "100")], [["GGG", "10", "1000"]], ["500", "20"], "0"),
    archive: Archive = { prices: [price("GGG", "2026-12-10", "100"), price("GGG", "2026-12-16", "97")], fx: [price("USD", "2026-12-10", "5"), price("USD", "2026-12-15", "6")] },
    events = [entry("Nema", "2026-12-15", "12.50"), entry("Nema", "2026-12-16", "2", { account: "M USD" })],
    { s, perf, days } = run(base, events, archive, "2026-12-16"),
    credit = { account: "M TL", ccy: "TRY", date: "2026-12-16", amount: new D("0.75") },
    book = { ...base, events },
    worth = wealth(book, s, perf, archive, [credit]),
    all = withInterest(withCash(perf, worth, s, archive), book, s, archive, [credit]),
    n = all.days.length - 1,
    from = all.days.indexOf(opened);
  expect(all.tracks.filter((t) => t.group === "Nema").map((t) => [t.symbol, t.real.toString()])).toEqual([["Nema", "13.25"], ["Nema USD", "12"]]);
  // Maaş ve harcama yokken dönem sonucu servetteki değişime eşittir.
  expect(period(all.tracks, from + 1, n).gain!.toString()).toBe(worth[n].value!.minus(worth[from].value!).toString());
  expect(days).toHaveLength(all.days.length);
  // Boştaki para iki durumda da nema kazanırdı.
  const fund = { ...archive, prices: [price("FON", "2026-12-10", "1")] };
  expect(parked(all, fund, "FON").get("Nema / TRY")!.at(-1)!.toString()).toBe("13.25");
});
it("spending before the opening changes no balance, wealth or interest, only spending", () => {
  const book = make([trade("1", "2026-12-10", "GGG", "Alış", "10", "100")], [["GGG", "10", "1000"]], ["20000", "0"], "0"),
    archive: Archive = { prices: [price("GGG", "2026-12-10", "100"), price("GGG", opened, "100")], fx: [] },
    early = entry("Harcama", "2026-12-10", "4500", { target: "Diğer" }),
    plain = run(book, [], archive, "2026-12-16"),
    spent = run(book, [early], archive, "2026-12-16");
  expect(spent.s.accounts.map((a) => a.free.toString())).toEqual(plain.s.accounts.map((a) => a.free.toString()));
  expect(texts(spent.days.map((d) => d.value))).toEqual(texts(plain.days.map((d) => d.value)));
  expect(spent.s.net?.toString()).toBe(plain.s.net?.toString());
  const nightly = (events: Entry[]) => accrue({ ...book, events }, replay({ ...book, events }), at("2026-12-16T10:00:00"))[0].credits.map((c) => c.amount.toString());
  expect(nightly([early])).toEqual(nightly([]));
  const month = (s: typeof spent.s) => spending(s, [], undefined, "2026-12-16").months.find((m) => m.month === "2026-12")!.total!.toString();
  expect(month(spent.s)).toBe("4500");
  // Açılış günü ve sonrasındaki harcama bakiyeden düşer.
  const later = run(book, [entry("Harcama", opened, "4500", { target: "Diğer" })], archive, "2026-12-16");
  expect(later.s.accounts[0].free.minus(plain.s.accounts[0].free).toString()).toBe("-4500");
});

it("counts physical cash in both spending views without changing any valuation", () => {
  const today = "2026-12-18", archive = path(["100", "110", "120", "125", "130"]),
    salary = entry("Maaş", "2026-12-16", "8"),
    plain = run(trust, [link, salary], archive, today);
  for (const date of ["2026-11-29", opened, "2026-12-15", today]) {
    const cash = entry("Harcama", date, "935.12", { account: "Nakit", target: "Market" }),
      events = [link, salary, cash], next = run(trust, events, archive, today);
    expect(effects(cash)).toEqual([]);
    for (const k of ["accounts", "series", "positions", "marks", "debt"] as const)
      expect(next.s[k]).toEqual(plain.s[k]);
    expect(next.days).toEqual(plain.days);
    expect(next.perf).toEqual(plain.perf);
    expect(accrue({ ...trust, events }, next.s, at(today + "T10:00:00"))).toEqual(accrue(trust, plain.s, at(today + "T10:00:00")));
    for (const basis of ["payment", "transaction"] as const) {
      const month = spending(next.s, [], archive, today, null, basis).months.find((m) => m.month === date.slice(0, 7))!;
      expect(month.total?.toString()).toBe("935.12");
      expect(month.categories[0].name).toBe("Market");
      expect(month.categories[0].share?.toString()).toBe("100");
      expect(month.items[0].from).toBe("Nakit");
    }
    expect(() => replay({ ...trust, events: [...events, entry("Maaş", "2026-12-17", "9")] })).not.toThrow();
  }
});

it("reconciles only free cash without introducing income, spending or FX gain", () => {
  const date = "2026-12-15", archive = { ...path(["100"]), fx: [price("USD", opened, "6")] },
    change = entry("Kuruş farkı", date, "0.01", { account: "M USD", target: "Artış", note: "Örnek dekont" }),
    { s, days, perf } = run(trust, [change], archive, date),
    usd = withCash(perf, days, s, archive).tracks.find((t) => t.symbol === "USD")!;
  expect(texts([s.accounts[1].free, s.accounts[1].pending, s.salary, s.spent, days.at(-1)!.drift, usd.points.at(-1)!.gain]))
    .toEqual(["0.01", "0", "0", "0", "0", "0"]);
  expect(() => replay({ ...trust, events: [{ ...change, target: "Azalış" }] })).toThrow();
});

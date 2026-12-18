import { Buffer } from "node:buffer";
import { inflateRawSync } from "node:zlib";
import { num, replay, requireOk, usSession, type Archive, type Bars, type Book, type Price } from "./engine";
type Market = "TEFAS" | "BIST" | "Kripto" | "ABD";
export const providers = {
  TEFAS: "fonfiyat.com.tr / TEFAS",
  BIST: "Borsa İstanbul bülteni",
  Kripto: "BtcTurk",
  ABD: "Finnhub",
  Kur: "TCMB döviz alış",
} as const;
const BARS = "Alpaca";
const SLOT = 900;
export type Keys = { finnhub?: string; alpaca?: { id: string; secret: string } };
export const keysOf = (env: Record<string, string | undefined>): Keys => ({
  finnhub: env.FINNHUB_KEY || undefined,
  alpaca:
    env.ALPACA_KEY && env.ALPACA_SECRET ? { id: env.ALPACA_KEY, secret: env.ALPACA_SECRET } : undefined,
});
// Aynı kodu birden çok şirketin kullandığı semboller. Kaynaktaki şirket adı ve borsa
// beklenenle tutmadan fiyat alınmaz. QZZ sentetik örnektir.
const issuers: Record<string, RegExp> = { QZZ: /^synthetic\b/i };
const DAYS_PER_REFRESH = 12;
const FX_BACKFILL = 30;
const zone = (tz: string, t: number) =>
  new Date(t).toLocaleDateString("sv-SE", { timeZone: tz });
const shift = (date: string, days: number) =>
  new Date(Date.parse(date) + days * 86400000).toISOString().slice(0, 10);

// 404 kayıt olmadığını gösterir ve null döner. Diğer bütün hatalar fırlatılır.
async function get(url: string, init: RequestInit = {}, retry = true) {
  try {
    const r = await fetch(url, {
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(6000),
      ...init,
    });
    if (r.status === 404) return null;
    if (!r.ok) throw Error("HTTP " + r.status);
    return Buffer.from(await r.arrayBuffer());
  } catch (e) {
    if (!retry) throw e;
    await new Promise((done) => setTimeout(done, 300));
    return get(url, init, false);
  }
}
export function unzip(zip: Buffer) {
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  requireOk(end >= 0 && zip.readUInt16LE(end + 10) === 1, "Arşiv biçimi");
  const entry = zip.readUInt32LE(end + 16);
  requireOk(
    zip.readUInt32LE(entry) === 0x02014b50 && zip.readUInt16LE(entry + 10) === 8,
    "Arşiv biçimi",
  );
  const size = zip.readUInt32LE(entry + 20),
    local = zip.readUInt32LE(entry + 42),
    start =
      local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
  return inflateRawSync(zip.subarray(start, start + size), {
    maxOutputLength: 30_000_000,
  }).toString("utf8");
}
export async function navs(symbol: string, from: string): Promise<Price[]> {
  // Kaynak saatte birden sık sorgulanmamasını istiyor.
  const body = await get(
    `https://fonfiyat.com.tr/v1/funds/${symbol}/history.csv?from=${from}`,
    { cache: undefined, next: { revalidate: 3600 } } as RequestInit,
  );
  if (!body) return [];
  const [head, ...lines] = body.toString("utf8").trim().split(/\r?\n/);
  requireOk(head.replace(/^﻿/, "").startsWith("tarih;fiyat;"), "Fon dosyası biçimi");
  return lines
    .map((line) => {
      const [date, price] = line.split(";");
      return {
        symbol,
        provider: providers.TEFAS,
        price: price.replace(",", "."),
        currency: "TRY",
        quality: "NAV" as const,
        date,
      };
    })
    .sort((a, b) => a.date.localeCompare(b.date));
}
export async function bulletin(date: string) {
  const [y, m] = date.split("-"),
    zip = await get(
      `https://www.borsaistanbul.com/data/thb/${y}/${m}/thb${date.replaceAll("-", "")}1.zip`,
    );
  if (!zip) return null;
  const [head, , ...lines] = unzip(zip).split(/\r?\n/);
  const names = head.replace(/^﻿/, "").split(";").map((x) => x.trim().replace(/\s+/g, " "));
  const at = (name: string) => {
    const i = names.indexOf(name);
    requireOk(i >= 0, "Bülten biçimi");
    return i;
  };
  const [day, code, close, low, high] = [
    "TARIH",
    "ISLEM KODU",
    "KAPANIS FIYATI",
    "EN DUSUK FIYAT",
    "EN YUKSEK FIYAT",
  ].map(at);
  const rows = new Map<string, { close: string; low: string; high: string }>();
  for (const line of lines) {
    const r = line.split(";"),
      // .E pay, .F borsa yatırım fonudur. Varant ve diğer sıralar alınmaz.
      symbol = r[code]?.match(/^([A-Z0-9]+)\.[EF]$/)?.[1];
    if (!symbol) continue;
    requireOk(r[day] === date, "Bülten tarihi");
    rows.set(symbol, { close: r[close], low: r[low], high: r[high] });
  }
  requireOk(rows.size, "Bülten boş");
  return rows;
}
export async function officialRates(date: string): Promise<Price[] | null> {
  const [y, m, d] = date.split("-"),
    body = await get(`https://www.tcmb.gov.tr/kurlar/${y}${m}/${d}${m}${y}.xml`);
  if (!body) return null;
  const xml = body.toString("utf8");
  requireOk(xml.includes(`Tarih="${d}.${m}.${y}"`), "Kur tarihi");
  return ["USD", "EUR", "GBP"].map((symbol) => {
    const part = xml.match(
      new RegExp(`<Currency[^>]*CurrencyCode="${symbol}"[^>]*>([\\s\\S]*?)</Currency>`),
    )?.[1];
    const price = part?.match(/<ForexBuying>([\d.]+)</)?.[1];
    requireOk(price && part?.includes("<Unit>1</Unit>"), "Kur biçimi");
    return {
      symbol,
      provider: providers.Kur,
      price,
      currency: "TRY",
      quality: "Resmî günlük",
      date,
    };
  });
}
const cryptoTicker = (symbol: string) =>
  get(`https://api.btcturk.com/api/v2/ticker?pairSymbol=${symbol}TRY`);
function tickerPrice(symbol: string, body: Buffer): Price {
  const t = JSON.parse(body.toString()).data[0];
  requireOk(t.pair === symbol + "TRY" && t.timestamp <= Date.now() + 60000, "Kripto yanıtı");
  return {
    symbol,
    provider: providers.Kripto,
    currency: "TRY",
    price: String(t.last),
    quality: "Canlı",
    date: zone("Europe/Istanbul", t.timestamp),
    time: new Date(t.timestamp).toISOString(),
  };
}
const cryptoLive = async (symbol: string) => {
  const body = await cryptoTicker(symbol);
  return body && tickerPrice(symbol, body);
};
async function crypto(symbol: string, from: string) {
  const now = Date.now(),
    pair = symbol + "TRY",
    base = { symbol, provider: providers.Kripto, currency: "TRY" };
  const [bars, ticker] = await Promise.all([
    get(
      `https://graph-api.btcturk.com/v1/ohlcs?pair=${pair}&from=${Date.parse(from) / 1000}&to=${Math.floor(now / 1000)}`,
    ),
    cryptoTicker(symbol),
  ]);
  requireOk(bars && ticker, "Kripto çifti bulunamadı");
  const history = (JSON.parse(bars.toString()) as { pair: string; time: number; close: number }[])
    // Günlük mum UTC ile kapanır. Kapanmamış gün arşive girmez.
    .filter((b) => b.pair === pair && (b.time + 86400) * 1000 <= now)
    .map((b): Price => ({
      ...base,
      price: String(b.close),
      quality: "Kapanış",
      date: new Date(b.time * 1000).toISOString().slice(0, 10),
    }));
  return { history, live: tickerPrice(symbol, ticker) };
}
async function alpaca(path: string, query: Record<string, string>, keys: NonNullable<Keys["alpaca"]>) {
  const body = await get(`https://data.alpaca.markets/v2/stocks/${path}?${new URLSearchParams(query)}`, {
    headers: { "APCA-API-KEY-ID": keys.id, "APCA-API-SECRET-KEY": keys.secret },
  });
  return JSON.parse(String(body));
}
// Normal ve uzatılmış seanslar sip, gece piyasası boats kaynağındadır. Ücretsiz planda ikisi de
// 15 dakika gecikir, daha yenisi istenirse kaynak bütün isteği reddeder.
export async function usBars(symbol: string, from: number, keys: NonNullable<Keys["alpaca"]>) {
  const to = Date.now() - 16 * 60000,
    rows = new Map<number, string>();
  if (from * 1000 >= to) return [];
  for (const feed of ["boats", "sip"]) {
    let page = "";
    do {
      const r = await alpaca(
        "bars",
        {
          symbols: symbol,
          timeframe: "15Min",
          start: new Date(from * 1000).toISOString(),
          end: new Date(to).toISOString(),
          feed,
          adjustment: "raw",
          limit: "10000",
          ...(page ? { page_token: page } : {}),
        },
        keys,
      );
      for (const b of (r.bars?.[symbol] ?? []) as { t: string; c: number }[]) {
        const end = Date.parse(b.t) / 1000 + SLOT;
        if (b.c > 0 && end * 1000 <= to) rows.set(end, String(b.c));
      }
      page = r.next_page_token ?? "";
    } while (page);
  }
  return [...rows].sort((a, b) => a[0] - b[0]);
}
async function cryptoBars(symbol: string, from: number) {
  const now = Math.floor(Date.now() / 1000),
    rows: [number, string][] = [];
  for (let at = from; at < now; at += 10 * 86400) {
    const body = await get(
      `https://graph-api.btcturk.com/v1/klines/history?symbol=${symbol}TRY&resolution=15&from=${at}&to=${Math.min(now, at + 10 * 86400)}`,
    );
    const r = JSON.parse(String(body));
    // Yeni dilim yoksa durum boş, liste de boş gelir.
    requireOk(Array.isArray(r.t) && (r.s === "ok" || !r.t.length), "Kripto yanıtı");
    for (const [i, t] of (r.t as number[]).entries())
      if (t + SLOT <= now && t + SLOT > (rows.at(-1)?.[0] ?? from)) rows.push([t + SLOT, String(r.c[i])]);
  }
  return rows;
}
// Tek bir dilimde iki komşusundan da %25'ten fazla ayrılan fiyat hatalı baskıdır.
export const clean = (rows: [number, string][]) =>
  rows.filter(
    ([, p], i) =>
      !rows[i - 1] || !rows[i + 1] || near(p, rows[i - 1][1], "0.25") || near(p, rows[i + 1][1], "0.25"),
  );
// Seans dışında da güncel fiyat: gecede anlık alış ve satışın ortası, diğer saatlerde en yeni işlem.
export async function usLive(symbols: string[], keys: NonNullable<Keys["alpaca"]>) {
  const out = new Map<string, Price>(),
    session = usSession(Date.now());
  if (!session || !symbols.length) return out;
  const put = (symbol: string, price: number, time: string, quality: Price["quality"]) => {
    const t = Date.parse(time);
    if (!(price > 0) || !(t <= Date.now() + 60000) || Date.parse(out.get(symbol)?.time ?? "1970-01-01") >= t) return;
    out.set(symbol, {
      symbol,
      provider: BARS,
      price: num(String(price)).toDecimalPlaces(4).toFixed(),
      currency: "USD",
      quality,
      date: zone("Europe/Istanbul", t),
      time: new Date(t).toISOString(),
    });
  };
  const list = symbols.join(",");
  if (session === "Gece piyasası") {
    const { quotes } = await alpaca("quotes/latest", { symbols: list, feed: "overnight" }, keys);
    for (const [symbol, q] of Object.entries<{ ap: number; bp: number; t: string }>(quotes ?? {}))
      if (q.ap > 0 && q.bp > 0) put(symbol, (q.ap + q.bp) / 2, q.t, "Canlı");
    return out;
  }
  const [now, delayed] = await Promise.all(
    ["iex", "delayed_sip"].map((feed) => alpaca("trades/latest", { symbols: list, feed }, keys)),
  );
  for (const [symbol, q] of Object.entries<{ p: number; t: string }>(now.trades ?? {})) put(symbol, q.p, q.t, "Canlı");
  for (const [symbol, q] of Object.entries<{ p: number; t: string }>(delayed.trades ?? {}))
    put(symbol, q.p, q.t, "Gecikmeli");
  return out;
}
const RATES = "Yahoo Finance",
  USDT = "BtcTurk USDT/TL";
const pairs = ["USD", "EUR", "GBP"];
// Döviz piyasası New York saatiyle cuma 17.00'de kapanır, pazar 17.00'de açılır.
const newYork = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "2-digit", hourCycle: "h23" });
function shut(sec: number) {
  // Tam kapanışta biten dilim açık saatlere aittir.
  const [day, hour] = newYork.format(sec * 1000 - 1000).split(", ");
  return day === "Sat" || (day === "Fri" && Number(hour) >= 17) || (day === "Sun" && Number(hour) < 17);
}
// Piyasa kapalıyken dolar, 7/24 işlem gören USDT/TL fiyatıyla izlenir. Yanıt gelmezse cuma kapanışı kalır.
async function weekend(past: boolean): Promise<[number, string][]> {
  const now = Math.floor(Date.now() / 1000),
    rows = past ? (await cryptoBars("USDT", now - 8 * 86400)).filter(([t]) => shut(t)) : [];
  if (shut(now)) {
    const live = await cryptoLive("USDT"),
      at = live ? Math.floor(Date.parse(live.time!) / 1000) : 0;
    if (live && shut(at) && at > (rows.at(-1)?.[0] ?? 0)) rows.push([at, live.price]);
  }
  return rows.map(([t, p]) => [t, num(p).toFixed(4)]);
}
const asked = new Map<string, { until: number; work: Promise<Bars[]> }>();
// Anlık kur ve past istenirse son bir ayın 15 dakikalık geçmişi. Resmî API değildir, yanıt vermezse TCMB kuru
// kullanılır. Kaynak sık sorulmasın diye yanıt kısa süre saklanır.
export async function forex(past: boolean, only?: string): Promise<Bars[]> {
  const key = (past ? "past" : "now") + (only ?? ""),
    old = asked.get(key);
  if (old && Date.now() < old.until) return old.work;
  const work = Promise.all(
    pairs.filter((p) => !only || p === only).map(async (symbol): Promise<Bars> => {
      const body = await get(
          `https://query1.finance.yahoo.com/v8/finance/chart/${symbol}TRY=X?interval=${past ? "15m&range=1mo" : "1d&range=1d"}`,
        ),
        r = JSON.parse(String(body)).chart.result[0],
        rows: [number, string][] = [],
        now = Math.floor(Date.now() / 1000),
        put = (t: number, p: number | null) => {
          // Hafta sonunun birkaç işlemlik fiyatı yanıltıcıdır, alınmaz.
          if (p && p > 0 && !shut(t) && t <= now + 60 && t > (rows.at(-1)?.[0] ?? 0)) rows.push([t, num(p.toFixed(6)).toFixed(4)]);
        };
      requireOk(r.meta.symbol === symbol + "TRY=X" && r.meta.currency === "TRY", "Kur yanıtı");
      if (past)
        for (const [i, t] of ((r.timestamp ?? []) as number[]).entries())
          if (t + SLOT <= now)
            put(t + SLOT, r.indicators.quote[0].close[i]);
      put(r.meta.regularMarketTime, r.meta.regularMarketPrice);
      requireOk(clean(rows).length === rows.length, "Kur yanıtı");
      const extra = symbol === "USD" ? await weekend(past).catch(() => []) : [],
        last = rows.at(-1);
      // Dolara sabitlenen para sabitini yitirirse dolar yerine geçmez.
      if (extra.every(([, p]) => !last || near(p, last[1], "0.03"))) rows.push(...extra);
      return { symbol, provider: shut(now) && extra.length ? USDT : RATES, currency: "TRY", rows: rows.sort((a, b) => a[0] - b[0]) };
    }),
  );
  const entry = { until: Date.now() + (past ? 300000 : 10000), work };
  asked.set(key, entry);
  // Yanıt vermeyen kaynak yarım dakika sonra yeniden denenir.
  work.catch(() => (entry.until = Date.now() + 30000));
  return work;
}
const seen = new Map<string, { from: number; until: number; work: Promise<Price | null> }>();
// BIST payının seans içi fiyatı. Resmî kaynak değildir, gecikmelidir. Yalnız bugünün işlemi alınır,
// resmî kapanış akşam bültenden gelir. Kaynak sık sorulmasın diye yanıt bir dakika saklanır.
export function bistLive(symbol: string): Promise<Price | null> {
  const old = seen.get(symbol);
  if (old && Date.now() >= old.from && Date.now() < old.until) return old.work;
  const work = (async () => {
    const body = await get(`https://query1.finance.yahoo.com/v8/finance/chart/${symbol}.IS?interval=1d&range=1d`);
    if (!body) return null;
    const m = JSON.parse(String(body)).chart.result[0].meta,
      t = m.regularMarketTime * 1000,
      p = m.regularMarketPrice;
    requireOk(m.symbol === symbol + ".IS" && m.currency === "TRY", "BIST yanıtı");
    if (!(p > 0) || !(t <= Date.now() + 60000) || zone("Europe/Istanbul", t) !== zone("Europe/Istanbul", Date.now()))
      return null;
    // Tek günde %25'i aşan değişim hatalı baskıdır.
    if (m.chartPreviousClose > 0 && !near(String(p), String(m.chartPreviousClose), "0.25")) return null;
    return {
      symbol,
      provider: RATES,
      price: num(String(p)).toDecimalPlaces(4).toFixed(),
      currency: "TRY",
      quality: "Gecikmeli" as const,
      date: zone("Europe/Istanbul", t),
      time: new Date(t).toISOString(),
    };
  })();
  const entry = { from: Date.now(), until: Date.now() + 60000, work };
  seen.set(symbol, entry);
  work.catch(() => (entry.until = Date.now() + 30000));
  return work;
}
// Anlık turda şirket adı yeniden sorulmaz, son denetimi geçen sembol yeterlidir.
const known = new Set<string>();
// Beklenen ihraççı tanımlı değilse denetim gerekmez.
async function sameIssuer(symbol: string, ask: (path: string) => Promise<any>, trusted: boolean) {
  const expected = issuers[symbol];
  if (!expected) return true;
  if (trusted && known.has(symbol)) return true;
  const profile = await ask("stock/profile2");
  const same =
    profile?.ticker === symbol &&
    expected.test(profile.name ?? "") &&
    /^nasdaq/i.test(profile.exchange ?? "");
  if (same) known.add(symbol);
  else known.delete(symbol);
  return same;
}
// Kaynaktaki şirket beklenen şirket değilse null döner.
export async function usQuote(symbol: string, key: string, trusted = false) {
  const ask = async (path: string) =>
    JSON.parse(
      String(
        await get(
          `https://finnhub.io/api/v1/${path}?symbol=${encodeURIComponent(symbol)}`,
          { headers: { "X-Finnhub-Token": key } },
        ),
      ),
    );
  if (!(await sameIssuer(symbol, ask, trusted))) return null;
  const q = await ask("quote");
  requireOk(q.c > 0 && q.t > 0 && q.t * 1000 <= Date.now() + 60000, "Fiyat yok");
  const at = new Date(q.t * 1000),
    hour = Number(
      at.toLocaleTimeString("en-GB", { timeZone: "America/New_York", hour: "2-digit" }).slice(0, 2),
    );
  const date = zone("America/New_York", q.t * 1000),
    base = { symbol, provider: providers.ABD, currency: "USD" };
  let eve = shift(date, -1);
  while ([0, 6].includes(new Date(eve).getUTCDay())) eve = shift(eve, -1);
  const now: Price = {
    ...base,
    price: String(q.c),
    quality: hour >= 16 ? "Kapanış" : "Canlı",
    date,
    time: at.toISOString(),
  };
  // Seans içinde açılan sitede bir önceki günün kapanışı da bu yanıttan tamamlanır.
  const before: Price | null =
    q.pc > 0 ? { ...base, price: String(q.pc), quality: "Kapanış", date: eve } : null;
  return { now, before };
}
const near = (a: string, b: string, limit: string) =>
  num(a).div(num(b)).minus(1).abs().lte(limit);

// İzlenecek varlıklar: açık pozisyonlar, daha önce işlem görmüş ABD hisseleri ve geçmişi
// henüz tamamlanmamış kapalı pozisyonlar. Kapalı varlığın fiyatı son işlem gününe kadar alınır.
// Fonlar satılsa da izlenir, çünkü yatırımlar bir fonda kalmış parayla karşılaştırılır.
export function tracked(book: Book, archive: Archive) {
  const s = replay(book),
    open = new Set(s.marks.map((m) => m.symbol)),
    seen = new Map<string, { symbol: string; since: string; until: string | null; price: string; currency: string; market: Market | null }>();
  for (const t of s.trades) {
    const symbol = t[6]!,
      old = seen.get(symbol);
    const source = archive.prices.find((p) => p.symbol === symbol)?.provider,
      known = (["TEFAS", "BIST", "Kripto", "ABD"] as const).find(
        (m) => providers[m] === source || t[5] === m,
      );
    const market =
      old?.market ?? known ?? (t[8] === "USD" && t[5] !== "Kripto" ? "ABD" : null);
    if (old) {
      old.market = market;
      if (old.until && t[1]! > old.until) old.until = t[1]!;
    }
    else if (t[10])
      seen.set(symbol, { symbol, since: t[1]!, until: open.has(symbol) ? null : t[1]!, price: t[10], currency: t[8]!, market });
  }
  return [...seen.values()].filter(
    (a) =>
      !a.until ||
      a.market === "ABD" ||
      a.market === "TEFAS" ||
      (a.market && !archive.prices.some((p) => p.symbol === a.symbol && p.date >= a.until!)),
  );
}
type Asset = ReturnType<typeof tracked>[number];
// Yeni sembol, işlem fiyatı kaynağın aynı günkü fiyatıyla tutuyorsa tanınır.
async function identify(a: Asset): Promise<Market | null> {
  if (a.currency !== "TRY") return null;
  const funds = await navs(a.symbol, shift(a.since, -10));
  const next = funds.findIndex((p) => p.date > a.since),
    around = next < 0 ? funds.slice(-1) : funds.slice(Math.max(0, next - 1), next + 1);
  if (around.some((p) => near(p.price, a.price, "0.00001"))) return "TEFAS";
  const row = (await bulletin(a.since))?.get(a.symbol);
  return row && num(a.price).gte(num(row.low)) && num(a.price).lte(num(row.high))
    ? "BIST"
    : null;
}
// Eksik iş günlerini sırayla alır. Hata görürse durur ki arada boşluk kalmasın.
async function walk<T>(from: string, load: (date: string) => Promise<T | null>, keep: (date: string, value: T) => void) {
  const today = zone("Europe/Istanbul", Date.now());
  let left = DAYS_PER_REFRESH;
  for (let d = from; d <= today && left > 0; d = shift(d, 1)) {
    if ([0, 6].includes(new Date(d).getUTCDay())) continue;
    left--;
    const value = await load(d);
    if (value) keep(d, value);
  }
}
// Açık pozisyonların anlık fiyatı. Arşive yazmaz, birkaç saniyede bir çağrılabilir.
export async function tick(assets: Asset[], keys: Keys) {
  const open = assets.filter((a) => !a.until),
    us = usSession(Date.now()) ? open.filter((a) => a.market === "ABD").map((a) => a.symbol) : [],
    live = new Map<string, Price>();
  const newer = (p: Price | null | undefined) => {
    const old = p && live.get(p.symbol);
    if (p && (!old || (p.time ?? "") > (old.time ?? ""))) live.set(p.symbol, p);
  };
  await Promise.allSettled([
    ...open.filter((a) => a.market === "Kripto").map(async (a) => newer(await cryptoLive(a.symbol))),
    ...open.filter((a) => a.market === "BIST").map(async (a) => newer(await bistLive(a.symbol))),
    ...(keys.alpaca ? [usLive(us, keys.alpaca).then((m) => m.forEach(newer))] : []),
    // Finnhub normal seansta bütün borsaların anlık fiyatıdır, seans dışında eski kalır.
    ...(keys.finnhub ? us.map(async (symbol) => newer((await usQuote(symbol, keys.finnhub!, true))?.now)) : []),
  ]);
  return [...live.values()];
}
// quick yalnız gün içinde değişen kaynakları sorar: kripto, ABD ve BIST seans içi. Günde bir yayımlananlar beklemez.
// bars 15 dakikalık geçmişi de tamamlar, yalnız zamanlanmış görev ister.
export async function refresh(
  book: Book,
  archive: Archive,
  { quick = false, bars = false, keys = {} as Keys } = {},
) {
  const add: Archive = { prices: [], fx: [] },
    live: Price[] = [],
    problems: string[] = [];
  const last = (rows: Price[], symbol: string) =>
    rows.reduce<Price | undefined>(
      (best, p) => (p.symbol === symbol && (!best || p.date > best.date) ? p : best),
      undefined,
    );
  const attempt = async (name: string, work: () => Promise<void>) => {
    try {
      await work();
    } catch {
      problems.push(name + " alınamadı. Son kayıtlı fiyat kullanılıyor.");
    }
  };
  // Tek günde %25'i aşan değişim kendiliğinden kabul edilmez.
  const accept = (rows: Price[], previous: string | undefined, into: Price[]) => {
    for (const p of rows) {
      requireOk(num(p.price).gt(0) && /^\d{4}-\d\d-\d\d$/.test(p.date), "Fiyat biçimi");
      if (previous && !near(p.price, previous, "0.25")) {
        problems.push(
          p.symbol + " fiyatında olağan dışı değişim var. Doğrulanmadan kullanılmadı.",
        );
        return;
      }
      into.push(p);
      previous = p.price;
    }
  };
  const assets = tracked(book, archive),
    began = book.trades.reduce((d, t) => (t[1]! < d ? t[1]! : d), "9999-12-31");
  for (const a of assets)
    if (!a.market && !quick)
      await attempt(a.symbol + " kaynağı", async () => {
        a.market = await identify(a);
        if (!a.market) problems.push(a.symbol + " için doğrulanmış fiyat kaynağı yok.");
      });
  const of = (m: Market) => assets.filter((a) => a.market === m);
  const missing = (a: Asset, rows: Price[]) => {
    const known = last(archive.prices, a.symbol);
    const end = a.until ? rows.find((p) => p.date >= a.until!)?.date : undefined;
    return {
      rows: rows.filter(
        (p) => p.date > (known?.date ?? shift(a.since, -1)) && (!end || p.date <= end),
      ),
      previous: known?.price ?? a.price,
    };
  };
  const key = keys.finnhub,
    us = of("ABD");
  const collect = (a: Asset, provider: string, currency: string, load: (from: number) => Promise<[number, string][]>) =>
    attempt(a.symbol + " gün içi fiyatları", async () => {
      const last = archive.bars?.find((b) => b.symbol === a.symbol)?.rows.at(-1)?.[0],
        first = Date.parse(a.since + "T00:00:00+03:00") / 1000,
        end = a.until ? Date.parse(a.until + "T00:00:00+03:00") / 1000 + 86400 : Infinity;
      if (last && last >= end - SLOT) return;
      const rows = clean((await load(last ?? first)).filter(([t]) => t > (last ?? first) && t <= end));
      // Aynı kodlu başka bir şirketin fiyatı ilk işlem fiyatıyla tutmaz.
      if (!last && rows.length && a.currency === currency) {
        const around = archive.prices.filter((p) => p.symbol === a.symbol && p.currency === currency);
        requireOk(near(rows[0][1], around.length ? around[0].price : a.price, "0.25"), "Fiyat uyuşmuyor");
      }
      if (rows.length) (add.bars ??= []).push({ symbol: a.symbol, provider, currency, rows });
    });
  await Promise.all([
    ...(bars ? of("Kripto").map((a) => collect(a, providers.Kripto, "TRY", (from) => cryptoBars(a.symbol, from))) : []),
    ...(bars && keys.alpaca ? us.map((a) => collect(a, BARS, "USD", (from) => usBars(a.symbol, from, keys.alpaca!))) : []),
    ...(quick ? [] : of("TEFAS")).map((a) =>
      attempt(a.symbol, async () => {
        // Geçmiş defterin ilk işleminden önce başlar ki fon her işlem günüyle karşılaştırılabilsin.
        const known = new Set(archive.prices.filter((p) => p.symbol === a.symbol).map((p) => p.date)),
          whole = [...known].some((d) => d <= began),
          newest = last(archive.prices, a.symbol),
          rows = await navs(a.symbol, whole ? newest!.date : shift(began, -10)),
          first = rows.find((p) => p.date >= a.since),
          all: Price[] = [];
        // Aynı kodlu başka bir fonun fiyatı ilk işlem fiyatıyla tutmaz.
        if (!known.size && first) {
          accept([first], a.price, all);
          if (!all.pop()) return;
        }
        accept(rows, whole ? newest!.price : undefined, all);
        add.prices.push(...all.filter((p) => !known.has(p.date)));
      }),
    ),
    ...of("Kripto").map((a) =>
      attempt(a.symbol, async () => {
        const known = last(archive.prices, a.symbol),
          r = await crypto(a.symbol, known?.date ?? a.since),
          // İlk kripto işlemi dolar olabilir, o durumda karşılaştırma yapılmaz.
          { rows, previous } = missing(a, r.history);
        accept(rows, known || a.currency === "TRY" ? previous : undefined, add.prices);
        accept([r.live], r.history.at(-1)?.price ?? known?.price, live);
      }),
    ),
    ...of("BIST")
      .filter((a) => !a.until)
      .map((a) =>
        attempt(a.symbol + " seans içi fiyatı", async () => {
          const p = await bistLive(a.symbol);
          if (p) accept([p], last(archive.prices, a.symbol)?.price ?? a.price, live);
        }),
      ),
    ...(!quick && of("BIST").length
      ? [
          attempt("Borsa İstanbul bülteni", async () => {
            const stocks = of("BIST").map((a) => {
              const known = last(archive.prices, a.symbol);
              return { symbol: a.symbol, until: a.until, from: known ? shift(known.date, 1) : a.since, previous: known?.price ?? a.price };
            });
            await walk(stocks.map((x) => x.from).sort()[0], bulletin, (date, rows) => {
              for (const x of stocks) {
                const row = rows.get(x.symbol);
                if (!row || date < x.from || !num(row.close).gt(0)) continue;
                const before = add.prices.length;
                accept(
                  [{ symbol: x.symbol, provider: providers.BIST, price: row.close, currency: "TRY", quality: "Kapanış", date }],
                  x.previous,
                  add.prices,
                );
                if (add.prices.length > before) x.previous = row.close;
                if (add.prices.length === before || (x.until && date >= x.until)) x.from = "9999";
              }
            });
          }),
        ]
      : []),
    attempt("TCMB kurları", async () => {
      if (quick) return;
      const opened = shift(book.history.at(-1)![0]!, -7),
        known = last(archive.fx, "USD"),
        previous = new Map(["USD", "EUR", "GBP"].map((c) => [c, last(archive.fx, c)?.price]));
      await walk(known ? shift(known.date, 1) : opened, officialRates, (_, rows) => {
        for (const p of rows) {
          const before = add.fx.length;
          accept([p], previous.get(p.symbol), add.fx);
          if (add.fx.length > before) previous.set(p.symbol, p.price);
        }
      });
    }),
    // Dövizli eski işlemlerin TL karşılığı için kur arşivi ilk dövizli işleme kadar geriye tamamlanır.
    attempt("Geçmiş TCMB kurları", async () => {
      if (quick) return;
      const first = archive.fx.find((p) => p.symbol === "USD")?.date,
        wanted = replay(book).trades.reduce<string | null>(
          (d, t) => (t[8] !== "TRY" && (!d || t[1]! < d) ? t[1]! : d),
          null,
        );
      if (!first || !wanted || first <= wanted) return;
      const next = new Map(
        ["USD", "EUR", "GBP"].map((c) => [c, archive.fx.find((p) => p.symbol === c)?.price]),
      );
      const stop = shift(wanted, -7);
      let left = FX_BACKFILL;
      for (let d = shift(first, -1); d >= stop && left > 0; d = shift(d, -1)) {
        if ([0, 6].includes(new Date(d).getUTCDay())) continue;
        left--;
        for (const p of (await officialRates(d)) ?? []) {
          const before = add.fx.length;
          accept([p], next.get(p.symbol), add.fx);
          if (add.fx.length === before) return;
          next.set(p.symbol, p.price);
        }
        // İlk dövizli işlemden önceki ilk resmî gün yeterlidir.
        if (d <= wanted && add.fx.some((p) => p.date === d)) return;
      }
    }),
    ...(key
      ? us.map((a) =>
          attempt(a.symbol, async () => {
            const quote = await usQuote(a.symbol, key);
            if (!quote) {
              problems.push(a.symbol + " kaynakta beklenen şirketle eşleşmedi, fiyat bağlanmadı.");
              return;
            }
            const { now: q, before } = quote;
            let known = last(archive.prices, a.symbol);
            // Uzun süre izlenmeyen hissede eski işlem fiyatı karşılaştırmaya uygun değildir.
            const previous = (p: Price) =>
              known && p.date <= shift(known.date, 7) ? known.price : undefined;
            // Tatil sonrası önceki kapanış zaten arşivdedir, aynı fiyat ikinci kez yazılmaz.
            if (
              before &&
              before.date >= a.since &&
              before.date > (known?.date ?? "") &&
              !(known && num(known.price).eq(num(before.price)))
            ) {
              const count = add.prices.length;
              accept([before], previous(before), add.prices);
              if (add.prices.length > count) known = before;
            }
            const fresh = q.quality === "Kapanış" && q.date > (known?.date ?? "");
            accept([q], previous(q), fresh ? add.prices : live);
          }),
        )
      : []),
  ]);
  if (us.length && !key && !keys.alpaca) problems.push("ABD hisseleri için Finnhub anahtarı tanımlı değil.");
  return { add, live, problems };
}
// Son anlık fiyat ve kurun veritabanı satırları. Saatsiz ya da sembolü uymayan kayıt yazılmaz.
export type LiveRow = {
  kind: "price" | "rate";
  symbol: string;
  provider: string;
  price: string;
  currency: string;
  quality: Price["quality"];
  at: string;
};
export function liveRows(live: Price[], rates: Bars[] = []): LiveRow[] {
  const out = new Map<string, LiveRow>(),
    put = (row: LiveRow) => {
      const key = row.kind + ":" + row.symbol,
        old = out.get(key);
      if (/^[A-Za-z0-9._-]{1,24}$/.test(row.symbol) && Number(row.price) > 0 && (!old || old.at < row.at)) out.set(key, row);
    };
  for (const p of live)
    if (p.time && ["Canlı", "Gecikmeli", "Kapanış"].includes(p.quality))
      put({ kind: "price", symbol: p.symbol, provider: p.provider, price: p.price, currency: p.currency, quality: p.quality, at: new Date(p.time).toISOString() });
  for (const r of rates) {
    const last = r.rows.at(-1);
    if (last)
      put({ kind: "rate", symbol: r.symbol, provider: r.provider, price: last[1], currency: r.currency, quality: "Canlı", at: new Date(last[0] * 1000).toISOString() });
  }
  return [...out.values()];
}

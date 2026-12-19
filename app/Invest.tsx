"use client";
import { useState, type ReactNode } from "react";
import { Decimal as D } from "decimal.js";
import {
  attribution,
  chartLira,
  change,
  classes,
  intraday,
  latest,
  monthly,
  mapWeights,
  dayDetails,
  returnCalendar,
  period,
  sum,
  type accrue,
  type Archive,
  type Book,
  type Entry,
  type ExpenseEdit,
  type SpendingData,
  type Method,
  type Performance,
  type Price,
  type Row,
  type Track,
  type replay,
  type wealth,
} from "../lib/engine";
import { csv } from "../lib/journal";
import {
  amount,
  age,
  Chart,
  colorOf,
  Columns,
  day,
  Delta,
  Dot,
  elapsed,
  fmt,
  Lira,
  lira,
  clock,
  moment,
  monthName,
  percent,
  quality,
  rangeName,
  ranges,
  rangeStart,
  reaches,
  save,
  Segments,
  signed,
  Split,
  Stat,
  tone,
  unit,
  type Range,
  type Sample,
} from "./ui";

export type Market = { archive: Archive; live: Price[]; problems: string[] };
export type View = {
  currency: "auto" | "TRY" | "USD";
  prefer: (c: View["currency"]) => void;
  book: Book;
  s: ReturnType<typeof replay>;
  perf: Performance;
  market: Market | null;
  worth: ReturnType<typeof wealth>;
  nema: ReturnType<typeof accrue>;
  cash: D | null;
  balances: (D | null)[];
  usd: D | null;
  // Aynı para bu fonda kalsaydı varlık başına gün gün kâr.
  fund: { symbol: string; options: string[]; gains: Map<string, (D | null)[]>; pick: (symbol: string) => void } | null;
  method: Method;
  choose: (m: Method) => void;
  show: (t: Track) => void;
  nav: (slug: string) => void;
  add: (seed?: Partial<Entry>) => void;
  spending: SpendingData | null;
  // Toplu kayıtları ve ekstre satırlarını düzenler. Çevrimdışı dosyada yoktur.
  saveExpense?: (edits: ExpenseEdit[]) => Promise<void>;
  openEntry: (e: Entry) => void;
  openTrade: (t: Row) => void;
};
const counted = (xs: Track[]) => xs.filter((t) => !t.excluded);
const isOpen = (t: Track) => t.qty.gt(0);
const total = (xs: (D | null)[]) => (xs.some((x) => !x) ? null : sum(xs.map((x) => x!)));
const guessed = (tracks: Track[], i: number) =>
  tracks.some((t) => t.points[i].guess && !t.points[i].value?.isZero());
// Kâr/zarar aralığın başına göre çizilir.
function samples(perf: Performance, all: Track[], start: number): Sample[] {
  const tracks = counted(all),
    from = Math.max(0, start - 1),
    at = (i: number) => total(tracks.map((t) => t.points[i].gain));
  const base = start > 0 ? at(start - 1) : new D(0);
  return perf.days.slice(from).map((date, k) => {
    const v = at(from + k);
    return { date, value: v && base && v.minus(base), guess: guessed(tracks, from + k) };
  });
}
// Aynı para fonda kalsaydı, aralığın başından verilen güne kadarki kâr. Aralıklar samples ile aynıdır.
function rival(v: View, all: Track[], start: number) {
  const tracks = counted(all),
    at = (i: number) => (v.fund && i >= 0 ? total(tracks.map((t) => v.fund!.gains.get(t.key)![i])) : new D(0)),
    base = at(start - 1);
  return (i: number) => {
    const x = v.fund && at(i);
    return x && base ? x.minus(base) : null;
  };
}
const beside = (v: View): [string, string] | undefined =>
  v.fund ? ["Senin sonucun", `PPF’de kalsaydı (${v.fund.symbol})`] : undefined;
// Kısa aralıklarda 15 dakikalık adımlar. Aralıkta elde tutulan bir hissenin veya kriptonun gün içi fiyatı
// eksikse değeri gece yarısı sıçrar, bu yüzden günlük grafik kalır.
const steps: Partial<Record<Range, number>> = { "1G": 900000, "1H": 900000 };
// Bütün aralıklar ilk günlerinin gece yarısından, yani önceki günün kapanışından başlar. 1G bugün,
// 1H son 7 gündür. Böylece günün sonucu haftanın, haftanınki ayın içinde kalır.
const edge = (days: string[], range: Range) => Date.parse(days[rangeStart(days, range)] + "T00:00:00+03:00");
// Gün içi adımlar bir önceki günden başlar, aralığın başındaki nokta o günün son dilimidir.
const earlier = (start: number) => Math.max(0, start - 1);
// Aralığın başındaki son nokta ve sonrası. Gece yarısı biten dilim biten güne yazılır.
function recent(points: Sample[], days: string[], range: Range) {
  const from = edge(days, range),
    first = points.findLastIndex(
      (p) => Date.parse(`${p.date}T${p.time}:00+03:00`) + (p.time === "00:00" ? 86400000 : 0) <= from,
    );
  return { points: points.slice(Math.max(0, first)), base: first < 0 ? null : points[first] };
}
// Aynı ekranda her varlık aynı gün içi adımları ister. Son hesap, veri ve dilim değişene kadar saklanır.
let kept: { perf: View["perf"]; archive: unknown; done: Map<string, ReturnType<typeof intraday>> } | null = null;
function stepsOf(v: View, start: number, step: number) {
  const archive = v.market!.archive,
    key = [start, step, Math.ceil(Date.now() / step)].join();
  if (kept?.perf !== v.perf || kept.archive !== archive) kept = { perf: v.perf, archive, done: new Map() };
  if (!kept.done.has(key)) kept.done.set(key, intraday(v.perf, archive, start, Date.now(), step));
  return kept.done.get(key)!;
}
function moments(v: View, tracks: Track[], range: Range, start: number) {
  const step = steps[range],
    from = Date.parse(v.perf.days[start] + "T00:00:00+03:00") / 1000,
    active = tracks.filter(
      (t) => t.flows.some((f) => f.day >= start) || t.points.slice(start).some((p) => !p.value?.isZero()),
    ),
    moving = active.filter((t) => t.group === "Yabancı Borsa" || t.group === "Kripto");
  return step &&
    (moving.length || (active.some((t) => t.group === "Döviz") && v.market?.archive.rates?.length)) &&
    moving.every((t) => v.market?.archive.bars?.some((b) => b.symbol === t.symbol && b.rows.at(-1)![0] > from))
    ? stepsOf(v, start, step)
    : null;
}
// Son nokta her zaman ekrandaki güncel tutardır.
const now = (points: Sample[], v: View, value: D | null, other?: D | null): Sample[] => [
  ...points,
  {
    date: v.perf.days.at(-1)!,
    time: new Date().toLocaleTimeString("tr-TR", { timeZone: "Europe/Istanbul", hour: "2-digit", minute: "2-digit" }),
    value,
    other,
  },
];
function within(v: View, all: Track[], range: Range, start: number): Sample[] {
  const found = moments(v, all, range, earlier(start)),
    first = found ? earlier(start) : start,
    other = rival(v, all, first),
    from = Math.max(0, first - 1),
    daily = samples(v.perf, all, first).map((p, k) => ({ ...p, other: other(from + k) }));
  if (!found) return daily;
  const tracks = counted(all),
    index = tracks.map((t) => v.perf.tracks.indexOf(t)),
    ends = new Map(daily.map((p) => [p.date, p]));
  const { points, base } = recent(now(
    found.map((m) => {
      const end = ends.get(m.date)!,
        move = total(index.map((i) => m.deltas[i])),
        // Fonun fiyatı günde bir değişir, gün içinde basamak yapmasın diye kazancı güne yayılır.
        [was, is] = [m.day ? other(m.day - 1) : new D(0), other(m.day)],
        [h, min] = m.time.split(":").map(Number);
      return {
        date: m.date,
        time: m.time,
        value: end.value && move && end.value.plus(move),
        guess: end.guess,
        other: was && is && was.plus(is.minus(was).times((h * 60 + min || 1440) / 1440)),
      };
    }),
    v,
    daily.at(-1)!.value,
    daily.at(-1)!.other,
  ), v.perf.days, range);
  const less = (x?: D | null, y?: D | null) => (x && y ? x.minus(y) : null);
  return base
    ? points.map((p) => ({ ...p, value: less(p.value, base.value), other: less(p.other, base.other) }))
    : points;
}
// Aralığın kârı, PPF'nin aynı aralıktaki kârı ve ikisinin yüzdesi için ortak oran.
function outcome(v: View, tracks: Track[], range: Range, start: number) {
  const n = v.perf.days.length - 1,
    last = steps[range] ? within(v, tracks, range, start).at(-1)! : null;
  if (!last?.time) {
    const { gain, percent, rate } = period(tracks, start, n);
    return { gain, percent, rate, other: rival(v, tracks, start)(n), name: rangeName[range] };
  }
  const { rate } = period(tracks, earlier(start), n);
  return {
    gain: last.value,
    percent: rate(last.value),
    rate,
    other: last.other ?? null,
    name: rangeName[range],
  };
}
function worthWithin(v: View, range: Range, start: number): Sample[] {
  const found = moments(v, v.perf.tracks, range, earlier(start)),
    guess = (i: number) => guessed(v.perf.tracks, i);
  if (!found) return v.worth.slice(start).map((w, k) => ({ date: w.date, value: w.value, guess: guess(start + k) }));
  return recent(now(
    found.map((m) => {
      const end = v.worth[m.day].value,
        move = total(m.deltas);
      return { date: m.date, time: m.time, value: end && move && end.plus(move), guess: guess(m.day) };
    }),
    v,
    v.worth.at(-1)!.value,
  ), v.perf.days, range).points;
}
function Notes({ tracks, points, detail = false }: { tracks: Track[]; points?: Sample[]; detail?: boolean }) {
  const out = tracks.filter((t) => t.excluded),
    lent = tracks.filter((t) => covered(t)?.gt(0));
  return (
    <>
      {detail && lent.map((t) => (
        <p className="note" key={"emanet " + t.key}>
          {t.symbol} için toplam zarar {fmt(whole(t)?.abs())}. Bunun {fmt(covered(t)!)} kısmını emanet sahibi karşılıyor.
          Kâr/zararına yansıyan tutar {signed(isOpen(t) ? t.open : t.real)}.
        </p>
      ))}
      {points?.some((p) => p.guess && p.value) && (
        <p className="note">
          Bazı günlerin piyasa kapanışı arşivde yok. O günlerde son bilinen fiyat kullanıldı.
        </p>
      )}
      {out.map((t) => (
        <p className="note" key={t.key}>
          {t.symbol} toplam kâr/zarara katılmadı:{" "}
          {t.excluded === "Stopaj eksik"
            ? `satış stopajı bilinmiyor. Stopaj öncesi sonuç ${signed(t.real)}.`
            : "işlem gününün resmî kuru henüz arşivde yok."}
        </p>
      ))}
    </>
  );
}
function Badge({ t }: { t: { symbol: string; group: Track["group"] } }) {
  return (
    <span className="badge" style={{ color: colorOf(t.group) }} aria-hidden="true">
      {t.symbol.slice(0, 3)}
    </span>
  );
}
// Emanet bölümü düşülmüş değer.
const own = (t: Track) => {
  const lent = t.lent.at(-1);
  return t.value && lent ? t.value.minus(lent) : null;
};
// Emanet sahibinin o gün karşıladığı zarar. Kâr/zarar kullanıcıya düşen bölümdür, toplam zarar bunu da içerir.
const covered = (t: Track, i = (t.covers?.length ?? 0) - 1) => t.covers?.[i] ?? null;
const whole = (t: Track) => {
  const mine = isOpen(t) ? t.open : t.real,
    c = covered(t);
  return mine && c ? mine.minus(c) : mine;
};
// Günün fiyat hareketinin emanete giden bölümü. Gün verilmezse bugündür.
const lenderOn = (t: Track, i = (t.covers?.length ?? 0) - 1) => {
  const [was, is] = [covered(t, i - 1), covered(t, i)];
  return was && is && !was.eq(is) ? was.minus(is) : null;
};
// Varlığın bugünkü sonucu: dünkü kapanıştan bu yana sana düşen değişim, genel bakıştaki 1G ile aynı hesap.
// Bugün fiyatı gelmeyen varlıkta son seansın değişimi yalnız bilgi içindir, toplama girmez.
function pair(v: View, tl: ReactNode, usd: ReactNode, value = false) {
  if (usd == null) return tl;
  if (tl == null) return usd;
  const tlFirst = v.currency === "TRY" || (v.currency === "auto" && value);
  return <>{tlFirst ? tl : usd}<small className="secondary">{tlFirst ? usd : tl}</small></>;
}
const pricePair = (v: View, t: Track, tl: D | null, usd: D | null | undefined, value = false) =>
  pair(v, fmt(tl, "TRY", !value && tl?.lt(100) ? 4 : 2),
    t.usd && usd ? fmt(usd, "USD", value ? 2 : Math.max(2, Math.min(6, usd.decimalPlaces()))) : null, value);
function gainPair(v: View, tl: D | null, usd?: D | null, pct?: D | null, usdPct?: D | null) {
  const line = (x: D | null, c: string, r?: D | null) =>
    <span className={tone(x)}>{signed(x, c)}{r != null && " · " + percent(r)}</span>;
  return usd == null ? <Delta value={tl} /> : pair(v, line(tl, "TRY", pct), line(usd, "USD", usdPct));
}
function todayOf(v: View, t: Track) {
  const n = v.perf.days.length - 1;
  return {
    ...result(v, t, "1G"),
    usd: t.usd && !t.usd.excluded ? period([t.usd], n, n) : null,
    fund: t.group === "TEFAS Fon",
    fresh: t.price?.date === v.perf.days[n] || t.flows.some((f) => f.day === n),
    lender: lenderOn(t),
    last: t.daily ? { day: t.moved!, change: t.daily, usd: t.usd?.daily, lender: lenderOn(t, t.movedDay) } : null,
  };
}
const lastSession = (v: View, x: ReturnType<typeof todayOf>) => {
  if (!x.last) return "Seans yok";
  const values = [signed(x.last.change)];
  if (x.last.usd) values.push(signed(x.last.usd, "USD"));
  if (v.currency !== "TRY") values.reverse();
  return weekday(x.last.day) + " " + values.join(" · ");
};
const noMove = (x: ReturnType<typeof todayOf>) => !x.fresh && x.gain?.isZero() && (!x.usd?.gain || x.usd.gain.isZero());
function Today({ v, x }: { v: View; x: ReturnType<typeof todayOf> }) {
  return (
    <>
      {noMove(x) ? "—" : gainPair(v, x.gain, x.usd?.gain, x.percent, x.usd?.percent)}
      {x.fresh ? (
        !x.usd && <small className={tone(x.gain)}>{percent(x.percent)}</small>
      ) : (
        <small title="Son fiyat gününün değişimi bugünkü toplama girmez.">
          {x.last && (x.fund ? "Son getiri · " : "Son seans · ")}{lastSession(v, x)}
        </small>
      )}
    </>
  );
}
const held = (t: Track, today: string) =>
  Math.round((Date.parse(today) - Date.parse(t.since)) / 86400000);
const weekday = (d: string) =>
  new Date(d + "T12:00:00+03:00").toLocaleDateString("tr-TR", { weekday: "long", timeZone: "Europe/Istanbul" });

const sorts = {
  value: "Değere göre",
  daily: "Bugünkü değişime göre",
  open: "Kâr/zarara göre",
  name: "Ada göre",
} as const;
export function Positions({ v }: { v: View }) {
  const [tab, pick] = useState<"open" | "closed">("open"),
    [sort, order] = useState<keyof typeof sorts>("value");
  // Nema bir pozisyon değildir, yalnız sonuçlarda görünür.
  const all = v.perf.tracks.filter((t) => t.group !== "Nema"),
    today = v.perf.days.at(-1)!,
    open = all.filter(isOpen),
    closed = all.filter((t) => !isOpen(t)).sort((a, b) => b.real.cmp(a.real));
  // Bugün sütunu genel bakıştaki 1G ile aynı hesaptır: dünkü kapanıştan bu yana.
  const daily = new Map(open.map((t) => [t, todayOf(v, t)])),
    key = (t: Track) => (sort === "daily" ? daily.get(t)!.gain : t[sort as "value" | "open"]) ?? new D(-1e15);
  const sorted = [...open].sort((a, b) =>
    sort === "name" ? a.symbol.localeCompare(b.symbol, "tr") : key(b).cmp(key(a)),
  );
  const prices = v.market && latest(v.market.archive.prices, v.market.live);
  const each = (x: D | null, t: Track) => (x ? x.div(t.qty) : null),
    nativeCost = (t: Track) => t.usd && each(t.usd.cost, t);
  return (
    <section className="flush" id="pozisyonlar">
      <div className="bar">
        <div>
          <h3>Pozisyonlar</h3>
          <small>Ayrıntı için satıra tıkla.</small>
        </div>
        <div className="tools">
          {tab === "open" && (
            <select aria-label="Sıralama" value={sort} onChange={(e) => order(e.target.value as keyof typeof sorts)}>
              {Object.entries(sorts).map(([k, n]) => (
                <option key={k} value={k}>
                  {n}
                </option>
              ))}
            </select>
          )}
          <Segments
            label="Pozisyon durumu"
            value={tab}
            onChange={pick}
            options={[
              ["open", `Açık (${open.length})`],
              ["closed", `Kapalı (${closed.length})`],
            ]}
          />
        </div>
      </div>
      {tab === "open" ? (
        <table className="positions">
          <thead>
            <tr>
              <th>Varlık</th>
              <th className="wide">Ort. maliyet</th>
              <th className="wide">Güncel fiyat</th>
              <th>Değer</th>
              <th>Bugün</th>
              <th>Kâr / zarar</th>
            </tr>
          </thead>
          {classes
            .map((c) => [c, sorted.filter((t) => t.group === c)] as const)
            .filter(([, xs]) => xs.length)
            .map(([c, xs]) => (
              <tbody key={c}>
                <tr className="group">
                  <th scope="rowgroup">
                    <Dot of={c} />
                    {c}
                  </th>
                  <td className="wide" />
                  <td className="wide" />
                  <td>{fmt(total(xs.map((t) => t.value)))}</td>
                  <td>
                    {xs.every((t) => noMove(daily.get(t)!)) ? "—" : <Delta value={total(xs.map((t) => daily.get(t)!.gain))} />}
                  </td>
                  <td>
                    <Delta value={total(xs.map((t) => t.open))} />
                  </td>
                </tr>
                {xs.map((t) => {
                  const cost = t.excluded === "Kur eksik" ? null : each(t.cost, t),
                    now = each(t.value, t);
                  return (
                    <tr key={t.key} className="pick" onClick={() => v.show(t)}>
                      <td>
                        <div className="asset">
                          <Badge t={t} />
                          <div>
                            <button className="link">{t.symbol}</button>
                            <small>
                              {t.group === "Döviz" ? fmt(t.qty, t.symbol) : amount(t.qty) + " adet"}
                              <span className="wide-inline"> · {held(t, today)} gündür</span>
                            </small>
                            <small className="wide">{t.account}</small>
                          </div>
                        </div>
                      </td>
                      <td className="wide">{pricePair(v, t, cost, nativeCost(t))}</td>
                      <td className="wide">
                        {pricePair(v, t, now, t.usd && each(t.usd.value, t))}
                        <small className={t.price && age(t.price) ? "loss" : ""}>
                          {t.price
                            ? (t.price.currency === "TRY" || t.usd ? "" : unit(t.price) + " · ") +
                              moment(t.price) +
                              (t.group === "BIST" || t.group === "TEFAS Fon" ? " · " + (t.price.rank === 0 ? "İşlem" : t.price.rank === 1 ? "Kayıt" : t.price.quality === "NAV" ? "Son Fiyat" : quality(t.price)) : "") +
                              (age(t.price) ? " · Eski" : "")
                            : "Fiyat yok"}
                        </small>
                      </td>
                      <td>
                        {pricePair(v, t, t.value, t.usd?.value, true)}
                        {t.lent.at(-1)?.gt(0) && <small className="own">Senin payın {fmt(own(t))}</small>}
                      </td>
                      <td>
                        <Today v={v} x={daily.get(t)!} />
                      </td>
                      <td>
                        {gainPair(v, t.open, t.usd?.open, t.openPercent, t.usd?.openPercent)}
                        {!t.usd && <small className={tone(t.open)}>{percent(t.openPercent)}</small>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            ))}
        </table>
      ) : (
        <table className="positions">
          <thead>
            <tr>
              <th>Varlık</th>
              <th className="wide">İşlem</th>
              <th className="wide">Sattığından beri</th>
              <th className="wide">Kesintiler</th>
              <th>Gerçekleşen kâr / zarar</th>
            </tr>
          </thead>
          <tbody>
            {closed.map((t) => {
              const p = prices?.get(t.symbol),
                sale = v.s.trades
                  .filter((x) => x[6] === t.symbol && x[4] === t.account && x[7] === "Satış")
                  .sort((x, y) => x[1]!.localeCompare(y[1]!) || Number(x[0]) - Number(y[0]))
                  .at(-1),
                since = p && !age(p) && sale?.[10] && sale[8] === p.currency ? change(p.price, sale[10]) : null;
              return (
                <tr key={t.key} className="pick" onClick={() => v.show(t)}>
                  <td>
                    <div className="asset">
                      <Badge t={t} />
                      <div>
                        <button className="link">{t.symbol}</button>
                        <small>
                          {t.account} · {t.group}
                        </small>
                      </div>
                    </div>
                  </td>
                  <td className="wide">{t.flows.length || "—"}</td>
                  <td className="wide">
                    {percent(since)}
                    {since && <small>Şimdi {pair(v, lira(p!.price, p!.currency), unit(p!))}</small>}
                  </td>
                  <td className="wide">{t.excluded ? "—" : pair(v, fmt(t.fees.plus(t.tax ?? 0)), t.usd && fmt(t.usd.fees.plus(t.usd.tax ?? 0), "USD"))}</td>
                  <td>
                    {gainPair(v, t.excluded === "Kur eksik" ? null : t.real, t.usd?.real)}
                    <small>
                      {t.excluded === "Stopaj eksik"
                        ? "Stopaj öncesi"
                        : (t.excluded ?? (t.estimate ? "Tahmini kesinti içerir" : ""))}
                    </small>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {!(tab === "open" ? open : closed).length && (
        <p className="empty">
          {tab === "open" ? "Açık pozisyonun yok." : "Kapanmış pozisyonun yok."}
        </p>
      )}
    </section>
  );
}

// Satışın kendi sonucu, seçili maliyet yöntemiyle ve işlemin para biriminde.
const results = (v: View) =>
  new Map(v.s.positions.flatMap((p) => p.series.map((x) => [x.id, x.gain] as const)));
export function Orders({ v, only, limit }: { v: View; only?: Track; limit?: number }) {
  const [side, pick] = useState<"Tümü" | "Alış" | "Satış">("Tümü"),
    [group, choose] = useState<string>("Tümü"),
    [query, search] = useState("");
  const gains = results(v),
    groups = new Map(v.perf.tracks.map((t) => [t.symbol, t.group])),
    own = [...v.s.trades]
      .filter((t) => !only || (t[6] === only.symbol && t[4] === only.account))
      .sort((a, b) => b[1]!.localeCompare(a[1]!) || Number(b[0]) - Number(a[0]));
  const needle = query.toLocaleLowerCase("tr"),
    rows = own
      .filter(
        (t) =>
          (side === "Tümü" || t[7] === side) &&
          (group === "Tümü" || groups.get(t[6]!) === group) &&
          [t[6], t[4], day(t[1]), t[18]].join(" ").toLocaleLowerCase("tr").includes(needle),
      )
      .slice(0, limit);
  const price = (t: Row) =>
    fmt(t[10], t[8]!, Math.max(2, Math.min(6, new D(t[10] ?? 0).decimalPlaces())));
  const present = classes.filter((c) => own.some((t) => groups.get(t[6]!) === c));
  return (
    <section className="flush">
      <div className="bar">
        <div>
          <h3>{limit ? "Son işlemler" : "Emir listesi"}</h3>
          <small>{own.length} kayıt</small>
        </div>
        <div className="tools">
          {limit ? (
            <button onClick={() => v.nav("islemler")}>Tüm işlemler →</button>
          ) : (
            <>
              <Segments label="İşlem yönü" value={side} onChange={pick} options={[["Tümü", "Tümü"], ["Alış", "Alışlar"], ["Satış", "Satışlar"]]} />
              <input
                placeholder="Sembol, kurum veya not…"
                aria-label="İşlemlerde ara"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
              <button
                onClick={() =>
                  save(
                    "islemler.csv",
                    csv([
                      ["Tarih", "Sembol", "Kurum", "İşlem", "Adet", "Birim fiyat", "Komisyon", "Stopaj", "Net tutar", "Para birimi"],
                      ...rows.map((t) => [t[1], t[6], t[4], t[7], t[9], t[10], t[13], t[14], t[16], t[8]].map((x) => x ?? "")),
                    ]),
                  )
                }
              >
                CSV ↓
              </button>
            </>
          )}
        </div>
      </div>
      {!limit && !only && present.length > 1 && (
        <div className="chips" role="group" aria-label="Varlık sınıfı">
          {["Tümü", ...present].map((c) => (
            <button key={c} aria-pressed={group === c} onClick={() => choose(c)}>
              {c !== "Tümü" && <Dot of={c as Track["group"]} />}
              {c}
              <em>{c === "Tümü" ? own.length : own.filter((t) => groups.get(t[6]!) === c).length}</em>
            </button>
          ))}
        </div>
      )}
      <table className="orders">
        <thead>
          <tr>
            <th>Varlık</th>
            <th>İşlem</th>
            <th className="wide">Adet</th>
            <th className="wide">Birim fiyat</th>
            <th className="wide">Kesinti</th>
            <th>Net tutar</th>
            <th>Sonuç</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((t) => {
            const entry = t[19] ? v.s.entries.find((e) => e.id === t[19]) : undefined,
              gain = t[7] === "Satış" ? (gains.get(t[0]!) ?? null) : undefined,
              rate = v.perf.rates.get(t[0]!) ?? null,
              track = v.perf.tracks.find((x) => x.symbol === t[6] && x.account === t[4])!,
              money = (x: D.Value | null, text = fmt(x, t[8]!)) =>
                t[8] === "TRY" ? text : pair(v, lira(x, t[8]!, rate), text);
            return (
              <tr
                key={t[0]}
                className="pick"
                title={entry ? "Düzelt veya iptal et" : "Ayrıntı ve düzeltme"}
                onClick={() => (entry ? v.openEntry(entry) : v.openTrade(t))}
              >
                <td>
                  <div className="asset">
                    <Badge t={track} />
                    <div>
                      <button className="link">{t[6]}</button>
                      <small>
                        {day(t[1])}
                        <span className="wide-inline">
                          {t[2] ? " " + t[2].slice(0, 5) : ""} · {t[4]}
                          {entry?.tradeFx && ` · ${entry.fxSource} · ${amount(entry.tradeFx)} TL`}
                        </span>
                      </small>
                    </div>
                  </div>
                </td>
                <td>
                  <span className={"side " + (t[7] === "Alış" ? "buy" : "sell")}>{t[7]}</span>
                </td>
                <td className="wide">{amount(t[9]!)}</td>
                <td className="wide">
                  {money(t[10], price(t))}
                </td>
                <td className="wide">
                  {t[14] == null ? "Stopaj bilinmiyor" : money(new D(t[13] ?? 0).plus(t[14]))}
                </td>
                <td>
                  {money(t[16] ?? t[12])}
                </td>
                <td className={tone(gain)}>
                  {gain !== undefined && (t[8] === "TRY" ? signed(gain) :
                    gainPair(v, v.perf.gains.get(t[0]!) ?? null, gain))}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {!rows.length && <p className="empty">Bu süzgeçle işlem bulunamadı.</p>}
    </section>
  );
}

// range varsa sonuç, grafiğin o aralığıyla aynı hesaptır.
function PeriodCard({ v, name, from, to, range }: { v: View; name: string; from: number; to: number; range?: Range }) {
  const all = v.perf.tracks,
    of = (tracks: Track[]) => (range && tracks.length ? outcome(v, tracks, range, from) : period(tracks, from, to)),
    r = of(all);
  return (
    <section className="period">
      <div>
        <small>{name}</small>
        <b className={tone(r.gain)}>{percent(r.percent)}</b>
        <Delta value={r.gain} />
      </div>
      <dl>
        {classes
          .map((c) => [c, of(all.filter((t) => t.group === c))] as const)
          .filter(([, x]) => x.percent)
          .map(([c, x]) => (
            <div key={c}>
              <dt>{c}</dt>
              <dd className={tone(x.gain)}>{percent(x.percent)}</dd>
            </div>
          ))}
      </dl>
    </section>
  );
}
const views = [["worth", "Toplam servet"], ["gain", "Kâr / zarar"]] as const;
type Mode = (typeof views)[number][0];
// Servetin aralık başından bu yana değişimi maaş ve harcamaları da içerir.
// Aralıkta PPF'nin kazancı, yüzdesi ve aradaki fark.
function Against({ v, result, children }: { v: View; result: ReturnType<typeof outcome>; children?: ReactNode }) {
  const { gain, rate, other } = result;
  if (!v.fund || !gain || !other) return null;
  const lead = gain.minus(other);
  return (
    <p className="caption">
      PPF’de kalsaydı ({v.fund.symbol}) <Delta value={other} rate={rate(other)} /> · PPF’ye göre <Delta value={lead} />{" "}
      {lead.isNegative() ? "geridesin" : "öndesin"}
      {children}
    </p>
  );
}
function useCurve(v: View, first: Range) {
  const [range, setRange] = useState<Range>(first),
    [mode, setMode] = useState<Mode>("worth");
  const { days, tracks } = v.perf,
    n = days.length - 1,
    start = rangeStart(days, range),
    result = outcome(v, tracks, range, start),
    worth = worthWithin(v, range, start),
    from = worth[0].value,
    to = v.worth[n].value,
    change = from && to && to.minus(from),
    points = mode === "gain" ? within(v, tracks, range, start) : worth;
  return { range, mode, start, n, since: worth[0], result, change, from, to, points, controls: (
    <div className="tools spread">
      <Segments label="Grafik" value={mode} onChange={setMode} options={views} />
      <Segments label="Aralık" value={range} onChange={setRange} options={ranges.filter((r) => reaches(days, r))} />
    </div>
  ), chart: (
    <Chart
      tall
      points={points}
      label={mode === "gain" ? "Kâr zarar grafiği" : "Toplam servet grafiği"}
      signedValues={mode === "gain"}
      neutral={mode === "worth"}
      names={mode === "gain" ? beside(v) : undefined}
    />
  ) };
}
// Uzun kenarı ağırlık toplamları birbirine en yakın iki bölüme ayır.
function tiles(weights: number[]) {
  const boxes: { left: string; top: string; width: string; height: string }[] = [];
  function place(first: number, end: number, x: number, y: number, w: number, h: number) {
    if (first + 1 === end) {
      boxes.push({ left: x + "%", top: y + "%", width: w + "%", height: h + "%" });
      return;
    }
    const total = weights.slice(first, end).reduce((a, b) => a + b, 0);
    let cut = first + 1, part = weights[first];
    while (cut < end - 1 && 2 * part + weights[cut] < total) part += weights[cut++];
    const share = part / total;
    if (w * 1.5 >= h) {
      place(first, cut, x, y, w * share, h);
      place(cut, end, x + w * share, y, w * (1 - share), h);
    } else {
      place(first, cut, x, y, w, h * share);
      place(cut, end, x, y + h * share, w, h * (1 - share));
    }
  }
  if (weights.length) place(0, weights.length, 0, 0, 100, 100);
  return boxes;
}
const intensity = (values: (D | null)[]) => {
  const max = Math.max(0, ...values.map((x) => x?.abs().toNumber() ?? 0));
  return (x: D | null) => {
    if (!x) return "missing";
    const sign = tone(x);
    return sign ? sign + Math.ceil(4 * Math.sqrt(x.abs().toNumber() / max)) : "flat";
  };
};
function HeatKey() {
  return (
    <div className="heat-key">
      Zarar {["loss4", "loss3", "loss2", "loss1", "flat", "gain1", "gain2", "gain3", "gain4"].map((c) =>
        <i key={c} data-heat={c} />)} Kâr
    </div>
  );
}
const groups = ["Tümü", "Hisse", "Fon", "Kripto", "Döviz", "Diğer"] as const;
const groupOf = (t: Track) =>
  t.group === "BIST" || t.group === "Yabancı Borsa" ? "Hisse" : t.group === "TEFAS Fon" ? "Fon" : t.group;
function PortfolioMap({ v }: { v: View }) {
  const [range, setRange] = useState<Range>("1G"),
    [group, setGroup] = useState<(typeof groups)[number]>("Tümü"),
    [mode, setMode] = useState<"Getiri (%)" | "Katkı (₺)">("Getiri (%)"),
    [focus, pick] = useState(""),
    positions = mapWeights(v.perf.tracks),
    rows = positions.filter(({ t }) => group === "Tümü" || groupOf(t) === group).map((p) => {
      const { gain, percent: rate } = result(v, p.t, range);
      return { ...p, gain, rate, metric: mode === "Getiri (%)" ? rate : gain };
    }),
    boxes = tiles(rows.map((r) => r.weight.toNumber())),
    color = intensity(rows.map((r) => r.metric)),
    active = rows.find((r) => r.t.key === focus) ?? rows[0];
  return (
    <div className="lead">
      <section className="heat-map">
        <div className="row">
          <h3>Portföy ısı haritası</h3>
          <select aria-label="Varlık grubu" value={group} onChange={(e) => setGroup(e.target.value as typeof group)}>
            {groups.map((g) => <option key={g}>{g}</option>)}
          </select>
        </div>
        <div className="row heat-controls">
          <Segments<Range> label="Harita dönemi" options={["1G", "1H", "1A", "3A", ["YB", "YBB"], "Tümü"]} value={range} onChange={setRange} />
          <Segments label="Harita rengi" options={["Getiri (%)", "Katkı (₺)"] as const} value={mode} onChange={setMode} />
        </div>
        {active ? (
          <>
            <div className="heat-board">
              {rows.map(({ t, metric, gain, rate }, i) => (
                <button key={t.key} style={boxes[i]} data-heat={color(metric)}
                  aria-label={`${t.symbol} · ${t.account} · ${percent(rate)} · ${signed(gain)} · Detay`}
                  onMouseEnter={() => pick(t.key)} onFocus={() => pick(t.key)} onClick={() => v.show(t)}>
                  <span><b>{t.symbol}</b>
                    <span>{mode === "Getiri (%)" ? percent(rate) : signed(gain)}</span>
                    <span>{mode === "Getiri (%)" ? signed(gain) : percent(rate)}</span>
                  </span>
                </button>
              ))}
            </div>
            <div className="row heat-caption"><small>Alan · Pozisyon büyüklüğü</small><HeatKey /></div>
            {rows.some((r) => r.metric == null) && <p className="note">Taralı kutularda sonuç hesaplanamadı.</p>}
            <p className="note">Kutular, açık yatırımlarındaki payına göre boyutlanır. TL nakit ve emanet anapara hariçtir.</p>
          </>
        ) : <p className="empty">Bu grupta değeri bilinen açık pozisyon yok.</p>}
      </section>
      <div className="heat-side">
        {active && (
          <section>
            <div className="row">
              <select aria-label="Haritadaki pozisyon" value={active.t.key} onChange={(e) => pick(e.target.value)}>
                {rows.map(({ t }) => <option key={t.key} value={t.key}>{t.symbol} · {t.account}</option>)}
              </select>
              <button className="link" onClick={() => v.show(active.t)}>Detay →</button>
            </div>
            <dl className="heat-info" aria-live="polite">
              <div><dt>Güncel payın</dt><dd>{fmt(active.value)}</dd></div>
              <div><dt>Ağırlık</dt><dd>{percent(active.weight).replace("+", "")}</dd></div>
              <div><dt>Ort. maliyet</dt><dd>{fmt(active.t.excluded ? null : active.t.cost.div(active.t.qty))}</dd></div>
              <div><dt>{rangeName[range]}</dt><dd className={tone(active.gain)}>{signed(active.gain)} · {percent(active.rate)}</dd></div>
              <div><dt>Toplam getiri</dt><dd>{percent(result(v, active.t, "Tümü").percent)}</dd></div>
              <div><dt>Son fiyat</dt><dd>{day(active.t.price?.date ?? null)}</dd></div>
            </dl>
          </section>
        )}
        <section>
          <div className="row">
            <h3>Servetin dağılımı</h3>
            <button onClick={() => v.nav("analiz")}>Analiz →</button>
          </div>
          <Split parts={shares(v)} />
        </section>
      </div>
    </div>
  );
}

export function Overview({ v }: { v: View }) {
  const curve = useCurve(v, "Tümü");
  const { days, tracks } = v.perf,
    n = days.length - 1,
    now = v.worth[n],
    // Üstteki sonuçlar, grafiğin 1G, 1H ve 1A aralıklarıyla aynı hesaptır.
    moves = ([["Günlük", "1G"], ["Haftalık", "1H"], ["Aylık", "1A"]] as const).map(([name, range]) => ({
      ...outcome(v, tracks, range, rangeStart(days, range)),
      name,
    })),
    allTime = curve.range === "Tümü",
    month = days[n].slice(0, 7),
    monthStart = days.findIndex((d) => d.startsWith(month)),
    before = days[monthStart - 1]?.slice(0, 7);
  const parts = attribution(tracks, n, v.usd),
    rates = latest(v.market?.archive.fx ?? []);
  // Bugün fiyatı gelen varlığın dünkü piyasa fiyatı yoksa bugünkü sonuç son işlem fiyatına göredir.
  const unclear = counted(tracks).some((t) => isOpen(t) && t.points[n - 1]?.guess && !t.points[n].guess);
  return (
    <>
      <section className="hero">
        <div className="headline">
          <div className="sum">
            <small>Toplam servet</small>
            <strong>{fmt(now.value)}</strong>
            <small>
              {now.value && v.usd ? "≈ " + fmt(now.value.div(v.usd), "USD", 0) : "Dolar karşılığı için kur yok"}
            </small>
          </div>
          <div className="results">
            {moves.map((m, i) => (
              <div key={m.name}>
                <small>
                  {m.name} kâr / zarar{!i && unclear ? " (yaklaşık)" : ""}
                </small>
                <Delta value={m.gain} rate={m.percent} />
              </div>
            ))}
            <div>
              <small>{allTime ? "Toplam" : "Dönem"} kâr / zarar</small>
              <Delta value={curve.result.gain} rate={curve.result.percent} />
              {allTime ? (
                v.s.trades.length > 0 && <small>{elapsed(days[0], days[n])}</small>
              ) : (
                <small>{curve.result.name}</small>
              )}
            </div>
          </div>
        </div>
        {curve.controls}
        <p className="caption">
          {curve.result.name} ·{" "}
          {curve.mode === "gain" ? (
            <Delta value={curve.result.gain} rate={curve.result.percent} />
          ) : (
            <>
              <Delta value={curve.change} /> · maaş ve harcamalar dahil
            </>
          )}
        </p>
        {curve.mode === "gain" && (
          <Against v={v} result={curve.result}>
            {" · "}
            <button className="link" onClick={() => v.nav("analiz")}>
              Karşılaştır
            </button>
          </Against>
        )}
        {curve.chart}
      </section>
      <Positions v={v} />
      <PortfolioMap v={v} />
      <section className="today">
        <h3>Günlük getiri dağılımı</h3>
        <ul>
          {parts.map(({ name, gain }) => (
            <li key={name}>
              <Dot of={name === "Kur etkisi" ? "Döviz" : name as Track["group"]} />
              {name}
              <Delta value={gain} />
            </li>
          ))}
          <li><b>Toplam</b><Delta value={moves[0].gain} /></li>
        </ul>
        <small>00.00’dan beri · Kur etkisi nakit dövizi ve yabancı hisselerdeki kur farkını içerir.</small>
      </section>
      <div className="periods">
        <PeriodCard v={v} name="Son 7 gün" from={rangeStart(days, "1H")} to={n} range="1H" />
        <PeriodCard v={v} name="Bu ay" from={monthStart} to={n} />
        {before && (
          <PeriodCard v={v} name="Geçen ay" from={days.findIndex((d) => d.startsWith(before))} to={monthStart - 1} />
        )}
        <PeriodCard v={v} name="Tüm zamanlar" from={0} to={n} />
      </div>
      <Orders v={v} limit={6} />
      <div>
        <Notes tracks={tracks} points={curve.points} />
        <div className="fx-strip">
          {["USD", "EUR"].map((symbol) => {
            const p = rates.get(symbol);
            return <details key={symbol}>
              <summary>{symbol}/TRY <b>{p ? fmt(p.price, "TRY", 4) : "—"}</b>
                {p && <small>{quality(p)} · {p.time ? clock(p.time, true) : day(p.date)}</small>}
              </summary>
              <p className="note">{p ? p.provider + " · " + moment(p) : "Kur bulunamadı."} Bugünkü değerlemede piyasa kuru, geçmiş grafiklerde TCMB düzeyine uyarlanmış kur kullanılır. Hafta sonu USD için USDT/TL kullanılabilir.</p>
            </details>;
          })}
          <details>
            <summary>ⓘ Hesaplama yöntemi</summary>
            <p className="note">Gün İstanbul saatiyle 00.00’da başlar. Günlük USD getirisi güncel kurla çevrilir. TL sonucunun kalan kısmı kur etkisidir.</p>
            {now.lent?.gt(0) && (
              <p className="note">
                Emanet anapara servetine eklenmez. Yatırımın kârı sana aittir. Değer emanet anaparanın altına düşerse aradaki farkı emanet sahibi karşılar.
              </p>
            )}
            <p className="note">
              Getiri yüzdesi, dönem kârının veya zararının yatırımda tuttuğun ortalama tutara oranıdır.
              Nema ve elindeki dövizin kur farkı getiriye dahildir. Maaş, transfer ve borç hareketleri getiriyi etkilemez.
            </p>
            <p className="note">
              Döviz alıp sattığında gerçekleşen kur kullanılır. Dövizle hisse veya kripto alıp sattığında işlem anındaki
              piyasa kuru, yoksa önceki 15 dakika içindeki son kur esas alınır. Saat veya piyasa verisi eksikse
              işlem gününe kadar yayımlanan son TCMB alış kuru kullanılır. Güncel değerler son bilinen fiyat ve kurlarla hesaplanır.
            </p>
          </details>
        </div>
      </div>
    </>
  );
}
// Dağılımda emanet bölüm sayılmaz. Döviz kendi sınıfındadır, nakitte yalnız kalanı durur.
const shares = (v: View) => [
  ...classes.map((c) => ({
    name: c as string,
    color: colorOf(c),
    value: total(v.perf.tracks.filter((t) => t.group === c).map(own)),
  })),
  {
    name: "TL nakit",
    color: colorOf("Nakit"),
    value: total([v.cash, ...v.perf.tracks.filter((t) => t.group === "Döviz").map((t) => t.value && t.value.neg())]),
  },
];

function ReturnGrid({ v }: { v: View }) {
  const [selected, pick] = useState(""),
    { days, up, down, best, worst } = returnCalendar(v.perf),
    current = days.find((d) => d.date === selected) ?? days.at(-1)!,
    { winner, loser, fx, interest } = dayDetails(v.perf, current.index),
    offset = (new Date(days[0].date).getUTCDay() + 6) % 7,
    weeks = Math.ceil((offset + days.length) / 7),
    color = intensity(days.map((d) => d.percent)),
    detail = (row: typeof winner) => row ? (
      <button className="link" onClick={() => v.show(row.t)}>{row.t.symbol} · {signed(row.gain)}</button>
    ) : "—",
    extreme = (d: typeof best) => d ? (
      <button className="link" onClick={() => pick(d.date)}>{day(d.date).slice(0, 5)} · {percent(d.percent)}</button>
    ) : "—";
  return (
    <section className="return-grid">
      <div className="row">
        <h3>Getiri takvimi</h3>
        <small>{day(days[0].date)} – {day(days.at(-1)!.date)}</small>
      </div>
      <div className="heat-days" style={{ gridTemplateColumns: `28px repeat(${weeks}, minmax(0, 1fr))` }}>
        {["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"].map((name, i) =>
          <small key={name} style={{ gridColumn: 1, gridRow: i + 2 }}>{name}</small>)}
        {days.map((d, i) => {
          const col = 2 + Math.floor((offset + i) / 7);
          return (i === 0 || d.date.endsWith("-01")) && col <= weeks &&
            (i > 0 || Number(d.date.slice(-2)) <= 21) ? (
              <small key={d.date} style={{ gridColumn: col + " / span 2", gridRow: 1 }}>{monthName(d.date.slice(0, 7)).slice(0, 3)}</small>
            ) : null;
        })}
        {days.map((d, i) => (
          <button key={d.date} data-heat={color(d.percent)} aria-pressed={current === d}
            aria-label={`${day(d.date)} · ${signed(d.gain)} · ${percent(d.percent)}`}
            style={{ gridColumn: 2 + Math.floor((offset + i) / 7), gridRow: 2 + (offset + i) % 7 }}
            onMouseEnter={() => pick(d.date)} onFocus={() => pick(d.date)} onClick={() => pick(d.date)}>
            {Number(d.date.slice(-2))}
          </button>
        ))}
      </div>
      <div className="row heat-caption"><small>Gri · Değişim yok &nbsp; Taralı · Oran yok</small><HeatKey /></div>
      <div className="heat-day" aria-live="polite">
        <div className="row">
          <b>{day(current.date)}{guessed(v.perf.tracks, current.index) && " · Yaklaşık"}</b>
          <b className={tone(current.gain)}>{signed(current.gain)} · {percent(current.percent)}</b>
        </div>
        <dl className="heat-info">
          <div><dt>En çok kazandıran</dt><dd>{detail(winner)}</dd></div>
          <div><dt>En çok kaybettiren</dt><dd>{detail(loser)}</dd></div>
          <div><dt>Nakit döviz etkisi</dt><dd>{signed(fx)}</dd></div>
          <div><dt>Nema</dt><dd>{fmt(interest)}</dd></div>
        </dl>
      </div>
      <dl className="heat-info">
        <div><dt>Kârlı gün</dt><dd>{up}</dd></div>
        <div><dt>Zararlı gün</dt><dd>{down}</dd></div>
        <div><dt>En iyi gün</dt><dd>{extreme(best)}</dd></div>
        <div><dt>En kötü gün</dt><dd>{extreme(worst)}</dd></div>
      </dl>
    </section>
  );
}

export function Growth({ v }: { v: View }) {
  const curve = useCurve(v, "Tümü");
  const { days, tracks } = v.perf,
    { n, start } = curve,
    rows = monthly(v.perf),
    opened = v.book.history.at(-1)![0]!;
  return (
    <>
      {curve.controls}
      <div className="stats">
        <Stat name="Dönem sonu servet" sub={day(days[n])}>
          {fmt(curve.to)}
        </Stat>
        <Stat name="Dönem başı servet" sub={day(curve.since.date) + (curve.since.time ? " " + curve.since.time : "")}>
          {fmt(curve.from)}
        </Stat>
        <Stat name="Servet değişimi" sub="Maaş ve harcamalar dahil">
          <Delta value={curve.change} />
        </Stat>
        <Stat name="Yatırım kârı / zararı" sub={percent(curve.result.percent) + " getiri"}>
          <Delta value={curve.result.gain} />
        </Stat>
      </div>
      <section>
        <h3>{curve.mode === "gain" ? "Birikimli kâr / zarar" : "Toplam servet"} · {curve.result.name}</h3>
        {curve.mode === "gain" && <Against v={v} result={curve.result} />}
        {curve.chart}
        {curve.mode === "worth" && days[start] < opened && (
          <p className="note">
            {day(opened)} öncesinin nakdi, kayıtlı alım satım, maaş ve nemalardan geriye doğru hesaplandı. Kaydı olmayan
            harcama ve para girişleri o günlerde görünmez.
          </p>
        )}
        <Notes tracks={tracks} points={curve.points} />
      </section>
      <ReturnGrid v={v} />
      <Results v={v} />
      <section>
        <h3>Aylık yatırım sonucu</h3>
        <Columns rows={rows.slice(-12).map((m) => ({ name: monthName(m.month), value: m.gain, rate: m.percent }))} />
      </section>
      <section className="flush">
        <table>
          <thead>
            <tr>
              <th>Ay</th>
              <th>Ay sonu servet</th>
              <th>Kâr / zarar</th>
              <th>Getiri</th>
            </tr>
          </thead>
          <tbody>
            {[...rows].reverse().map((m) => (
              <tr key={m.month}>
                <td>{monthName(m.month)}</td>
                <td>{fmt(v.worth.findLast((w) => w.date.startsWith(m.month))?.value)}</td>
                <td>
                  <Delta value={m.gain} />
                </td>
                <td className={tone(m.percent)}>{percent(m.percent)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}

// Tek varlığın aralıktaki sonucu. Satılıp yeniden alınan varlıkta önceki alımların sonucu da sayılır.
const result = (v: View, t: Track, range: Range) =>
  t.excluded
    ? { gain: null, percent: null }
    : outcome(v, [t], range, rangeStart(v.perf.days, range));
const terms = [["Günlük", "1G"], ["Haftalık", "1H"], ["Aylık", "1A"], ["Yıllık", "1Y"], ["Toplam", "Tümü"]] as const;
// Her varlığın dönem sonuçları yan yana. Toplam satırı Genel bakıştaki sayılarla aynı hesaptır.
function Results({ v }: { v: View }) {
  const { days, tracks } = v.perf,
    shown = terms.filter(([, range]) => reaches(days, range)),
    all = shown.map(([, range]) => outcome(v, tracks, range, rangeStart(days, range))),
    rows = tracks
      .map((t) => ({ t, cells: shown.map(([, range]) => result(v, t, range)) }))
      .sort((a, b) => (b.cells.at(-1)!.gain ?? new D(-1e15)).cmp(a.cells.at(-1)!.gain ?? -1e15));
  return (
    <section className="flush" id="varliklar">
      <div className="bar">
        <div>
          <h3>Varlık bazında kâr / zarar</h3>
          <small>Ayrıntı için varlığın adına tıkla.</small>
        </div>
      </div>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>Varlık</th>
              {shown.map(([name]) => (
                <th key={name}>{name}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr className="group">
              <th scope="row">Toplam</th>
              {all.map((x, i) => (
                <td key={i}>
                  <Delta value={x.gain} />
                  <small>{percent(x.percent)}</small>
                </td>
              ))}
            </tr>
            {rows.map(({ t, cells }) => (
              <tr key={t.key}>
                <td>
                  <Dot of={t.group} />{" "}
                  <button className="link" onClick={() => v.show(t)}>
                    {t.symbol}
                  </button>
                  {!isOpen(t) && t.group !== "Nema" && <small>satıldı</small>}
                </td>
                {cells.map((x, i) => (
                  <td key={i} className={tone(x.gain)}>
                    {t.usd ? periodPair(v, t, shown[i][1], x) : <>{signed(x.gain)}<small>{percent(x.percent)}</small></>}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="note pad">
        Günlük bugün, haftalık son 7 gün, aylık son 30 gün, yıllık son 1 yıldır. Hepsi ilk günden önceki
        günün kapanışından başlar. Geçmişin
        yetmediği dönem gösterilmez. Yüzde, o dönemde varlıkta duran
        ortalama paraya göredir. Nemanın yatırılan parası olmadığı için yüzdesi yoktur.
      </p>
    </section>
  );
}
// Varlık sayfasındaki aralık düğmeleri. Her biri kendi tutarını ve oranını yazar, grafiği de seçer.
function periodPair(v: View, t: Track, r: Range, x: ReturnType<typeof result>) {
  const u = period([t.usd!], rangeStart(v.perf.days, r), v.perf.days.length - 1);
  return gainPair(v, x.gain, u.gain, x.percent, u.percent);
}
function Terms({ v, t, range, pick }: { v: View; t: Track; range: Range; pick: (r: Range) => void }) {
  return (
    <div className="terms" role="group" aria-label="Aralık">
      {ranges.filter((r) => reaches(v.perf.days, r)).map((r) => {
        const x = result(v, t, r);
        return (
          <button key={r} aria-pressed={r === range} title={rangeName[r]} onClick={() => pick(r)}>
            <small>{r}</small>
            {t.usd ? periodPair(v, t, r, x) : <>
              <b className={tone(x.gain)}>{signed(x.gain)}</b>
              <span className={tone(x.percent)}>{percent(x.percent)}</span>
            </>}
          </button>
        );
      })}
    </div>
  );
}
// Nakitte duran döviz ve nema. Alım satım satırları yoktur, sonuç hesap hareketlerinden gelir.
export function CashAsset({ v, t }: { v: View; t: Track }) {
  const [mode, setMode] = useState<"gain" | "price">("gain"),
    [range, setRange] = useState<Range>("Tümü");
  const { days } = v.perf,
    n = days.length - 1,
    // Para bitip yeniden gelmiş olabilir, grafik ilk hareketten başlar.
    start = Math.max(Math.min(days.indexOf(t.since), ...t.flows.map((f) => f.day)), rangeStart(days, range)),
    interest = t.group === "Nema",
    rates = (v.market?.archive.fx ?? []).filter((p) => p.symbol === t.symbol && p.date >= days[start]),
    points =
      mode === "gain" ? within(v, [t], range, start) : rates.map((p): Sample => ({ date: p.date, value: new D(p.price) }));
  return (
    <>
      <div className="row">
        <div className="asset big">
          <Badge t={t} />
          <div>
            <h2>{t.symbol}</h2>
            <small>{interest ? "Boşta duran paranın kazancı" : `${t.group} · ${t.account}`}</small>
          </div>
        </div>
        <div className="tools">
          <button onClick={() => v.nav(interest ? "gelirler" : "hesaplar")}>{interest ? "Nema kayıtları →" : "Hesaplar →"}</button>
        </div>
      </div>
      <div className="stats">
        {isOpen(t) && (
          <>
            <Stat name="Güncel değer" sub={fmt(t.qty, t.symbol)}>
              {fmt(t.value)}
            </Stat>
            <Stat name="Ortalama maliyet" sub={t.price ? "Güncel kur " + fmt(new D(t.price.price), "TRY", 4) : "Kur yok"}>
              {t.excluded ? "—" : fmt(t.cost.div(t.qty), "TRY", 4)}
            </Stat>
            <Stat name="Açık kâr / zarar" sub={percent(t.openPercent)}>
              <Delta value={t.open} />
            </Stat>
          </>
        )}
        <Stat name={interest ? "Toplam nema" : "Toplam kâr / zarar"} sub={interest ? "Kesintiler sonrası" : "Kur farkından"}>
          <Delta value={t.excluded ? null : t.points[n].gain} />
        </Stat>
      </div>
      <section>
        {!interest && (
          <div className="row">
            <Segments label="Grafik" value={mode} onChange={setMode} options={[["gain", "Kâr / zarar"], ["price", "Kur"]]} />
          </div>
        )}
        <Terms v={v} t={t} range={range} pick={setRange} />
        {mode === "gain" && t.excluded ? (
          <Notes tracks={[t]} />
        ) : (
          <>
            {mode === "gain" && !interest && <Against v={v} result={outcome(v, [t], range, start)} />}
            <Chart
              tall
              points={points}
              label={t.symbol + (mode === "gain" ? " kâr zararı" : " kuru")}
              signedValues={mode === "gain"}
              names={mode === "gain" && !interest ? beside(v) : undefined}
            />
          </>
        )}
      </section>
    </>
  );
}
// Her varlığa bağlanan para aynı günlerde seçilen fonda dursaydı ne kazanırdı?
function Rivals({ v }: { v: View }) {
  const { fund } = v;
  if (!fund) return null;
  const rows = counted(v.perf.tracks)
      .map((t) => {
        const mine = t.points.at(-1)!.gain,
          other = fund.gains.get(t.key)!.at(-1)!;
        return { t, mine, other, lead: mine && other && mine.minus(other), rate: period([t], 0, v.perf.days.length - 1).rate };
      })
      .sort((a, b) => (b.lead ?? new D(0)).cmp(a.lead ?? 0)),
    all = [rows.map((r) => r.mine), rows.map((r) => r.other), rows.map((r) => r.lead)].map(total),
    { rate } = period(v.perf.tracks, 0, v.perf.days.length - 1);
  return (
    <section className="flush" id="olcut">
      <div className="bar">
        <div>
          <h3>Yatırım mı, PPF mi?</h3>
          <small>Aynı para aynı günlerde {fund.symbol} fonunda kalsaydı.</small>
        </div>
        <label className="inline">
          Fon
          <select value={fund.symbol} onChange={(e) => fund.pick(e.target.value)}>
            {fund.options.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
      </div>
      <table>
        <thead>
          <tr>
            <th>Varlık</th>
            <th>Senin sonucun</th>
            <th>PPF’de kalsaydı</th>
            <th>Fark</th>
          </tr>
        </thead>
        <tbody>
          <tr className="group">
            <th scope="row">Toplam</th>
            {all.map((x, i) => (
              <td key={i}>
                <Delta value={x} />
                {i < 2 && <small>{percent(rate(x))}</small>}
              </td>
            ))}
          </tr>
          {rows.map(({ t, mine, other, lead, rate }) => (
            <tr key={t.key}>
              <td>
                <Dot of={t.group} /> {t.symbol}
              </td>
              <td>
                {signed(mine)}
                <small>{percent(rate(mine))}</small>
                {t.usd && <small>{signed(t.usd.points.at(-1)?.gain, "USD")}</small>}
              </td>
              <td>
                {signed(other)}
                <small>{percent(rate(other))}</small>
              </td>
              <td>
                <Delta value={lead} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="note pad">
        Her alışında aynı tutar fona konmuş, her satışında aynı oranda çekilmiş sayılır. Fonun kazancından %17,5 stopaj
        düşülür. Hâlâ elinde olan fonlarda iki taraf da stopaj öncesidir. Emanet para da iki tarafa aynı şekilde dahildir.
        İki yüzde de yatırımda duran ortalama paraya göredir.
      </p>
    </section>
  );
}
const cuts = ["Sınıf", "Kurum", "Para birimi"] as const;
export function Analysis({ v }: { v: View }) {
  const [cut, setCut] = useState<(typeof cuts)[number]>("Sınıf");
  const { tracks } = v.perf,
    inside = counted(tracks)
      .map((t) => ({ t, all: t.points.at(-1)!.gain }))
      .sort((a, b) => (b.all ?? new D(0)).cmp(a.all ?? 0)),
    open = total(counted(tracks).filter(isOpen).map((t) => t.open)),
    real = sum(counted(tracks).map((t) => t.real)),
    top = Math.max(1, ...inside.map((x) => x.all?.abs().toNumber() ?? 0)),
    months = monthly(v.perf).slice(-12).map((m) => m.month),
    byTrack = new Map(counted(tracks).map((t) => [t.key, monthly(v.perf, [t])])),
    nativeMonths = new Map(tracks.flatMap((t) => t.usd ? [[t.key, monthly(v.perf, [t.usd]).slice(-12)] as const] : [])),
    heat = Math.max(1, ...[...byTrack.values()].flat().map((m) => m.percent?.abs().toNumber() ?? 0));
  const parts = () => {
    if (cut === "Sınıf") return shares(v);
    const sums = new Map<string, D>();
    const put = (k: string, x: D | null) => x && sums.set(k, (sums.get(k) ?? new D(0)).plus(x));
    // Döviz aşağıdaki hesap bakiyelerindedir.
    tracks.filter((t) => t.group !== "Döviz" && t.group !== "Nema").forEach((t) => put(cut === "Kurum" ? t.account : (t.price?.currency ?? "TRY"), own(t)));
    v.s.accounts.forEach((a, i) => put(cut === "Kurum" ? a.bank : a.ccy, v.balances[i]));
    return [...sums]
      .sort(([a], [b]) => a.localeCompare(b, "tr"))
      .map(([name, value], i) => ({ name, value, color: i < 4 ? `var(--c${i})` : "var(--cash)" }));
  };
  return (
    <>
      <div className="stats">
        <Stat name="Gerçekleşen kâr / zarar" sub="Satışlar ve nema, kesintiler sonrası">
          <Delta value={real} />
        </Stat>
        <Stat name="Açık pozisyon kâr / zararı" sub="Olası stopaj öncesi">
          <Delta value={open} />
        </Stat>
        <Stat name="Ödenen komisyon ve stopaj" sub="Sonuçlara dahil">
          {fmt(sum(counted(tracks).map((t) => t.fees.plus(t.tax ?? 0))))}
        </Stat>
      </div>
      <section>
        <div className="row">
          <h3>Varlık bazında toplam kâr / zarar</h3>
          <label className="inline">
            Maliyet yöntemi
            <select value={v.method} onChange={(e) => v.choose(e.target.value as Method)}>
              {["Ortalama", "FIFO", "Lot"].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
        </div>
        <ul className="ranking">
          {inside.map(({ t, all }) => (
            <li key={t.key}>
              <button className="link" onClick={() => v.show(t)}>
                {t.symbol}
              </button>
              <div className="beam" aria-hidden="true">
                <span
                  className={all?.isNegative() ? "down" : "up"}
                  style={{
                    width: (50 * (all?.abs().toNumber() ?? 0)) / top + "%",
                    [all?.isNegative() ? "right" : "left"]: "50%",
                  }}
                />
              </div>
              <div>
                {gainPair(v, all, t.usd?.points.at(-1)?.gain)}
                {t.usd && <small>Gerçekleşen {signed(t.usd.real, "USD")}{isOpen(t) && " · Açık " + signed(t.usd.open, "USD")}</small>}
                <small>
                  Gerçekleşen {signed(t.real)}
                  {isOpen(t) && " · Açık " + signed(t.open)}
                </small>
              </div>
            </li>
          ))}
        </ul>
        <Notes tracks={tracks} />
      </section>
      <Rivals v={v} />
      <section className="flush">
        <div className="bar">
          <h3>Aylık getiri haritası</h3>
        </div>
        <div className="scroll">
          <table className="heat">
            <thead>
              <tr>
                <th>Varlık</th>
                {months.map((m) => (
                  <th key={m}>{monthName(m)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {inside.map(({ t }) => (
                <tr key={t.key}>
                  <td>
                    <Dot of={t.group} /> {t.symbol}
                  </td>
                  {byTrack
                    .get(t.key)!
                    .slice(-12)
                    .map((m, i) => (
                      <td
                        key={m.month}
                        title={[signed(m.gain), t.usd && signed(nativeMonths.get(t.key)![i].gain, "USD")].filter(Boolean).join(" · ")}
                        style={
                          m.percent
                            ? {
                                background: `color-mix(in srgb, var(--${m.percent.isNegative() ? "loss" : "gain"}) ${Math.round(6 + (34 * m.percent.abs().toNumber()) / heat)}%, transparent)`,
                              }
                            : undefined
                        }
                      >
                        {t.usd ? pair(v, "TL " + percent(m.percent), "USD " + percent(nativeMonths.get(t.key)![i].percent)) : percent(m.percent)}
                      </td>
                    ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section>
        <div className="row">
          <h3>Dağılım</h3>
          <Segments label="Dağılım ölçütü" value={cut} onChange={setCut} options={cuts} />
        </div>
        <Split parts={parts()} />
      </section>
      <section className="flush">
        <div className="bar">
          <h3>Komisyon ve stopaj</h3>
        </div>
        <table>
          <thead>
            <tr>
              <th>Varlık</th>
              <th>Komisyon</th>
              <th>Stopaj</th>
            </tr>
          </thead>
          <tbody>
            {tracks
              .filter((t) => t.excluded !== "Kur eksik" && t.group !== "Döviz")
              .map((t) => (
                <tr key={t.key}>
                  <td>{t.symbol}</td>
                  <td>{pair(v, fmt(t.fees), t.usd && fmt(t.usd.fees, "USD"))}</td>
                  <td>{t.tax ? pair(v, fmt(t.tax), t.usd && fmt(t.usd.tax, "USD")) : "Bilinmiyor"}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </section>
    </>
  );
}

export function Asset({ v, t }: { v: View; t: Track }) {
  const [mode, setMode] = useState<"gain" | "price">("gain"),
    [range, setRange] = useState<Range>("Tümü");
  const { days } = v.perf,
    n = days.length - 1,
    first = days.indexOf(v.s.trades.filter((x) => x[6] === t.symbol && x[4] === t.account).map((x) => x[1]!).sort()[0]),
    start = Math.max(first, rangeStart(days, range)),
    native = v.s.positions.find((p) => p.symbol === t.symbol && p.account === t.account)!,
    mark = v.s.marks.find((m) => m.symbol === t.symbol && m.bank === t.account),
    history = v.market?.archive.prices.filter((p) => p.symbol === t.symbol) ?? [],
    all = t.excluded ? null : t.points[n].gain,
    x = todayOf(v, t),
    // Fiyat grafiği, varlığın elde olmadığı saatleri de gösterir.
    priced = (): Sample[] => {
      const bars = v.market?.archive.bars?.find((b) => b.symbol === t.symbol)?.rows ?? [],
        from = steps[range] ? edge(days, range) / 1000 : 0,
        rows = bars.filter(([sec]) => sec > from);
      if (!steps[range] || !rows.length) {
        const daily = history.filter((p) => p.date >= days[start]).map((p) => ({ date: p.date, value: new D(p.price) }));
        return t.price?.time && t.price.date >= days[start]
          ? [...daily.filter((p) => p.date < t.price!.date), { date: t.price.date, time: clock(t.price.time), value: new D(t.price.price) }]
          : daily;
      }
      const list = rows.map(([sec, p]): Sample => {
          const at = new Date(sec * 1000 - 1000 + 10800000).toISOString();
          return { date: at.slice(0, 10), time: new Date(sec * 1000 + 10800000).toISOString().slice(11, 16), value: new D(p) };
        }),
        live = t.price?.quality === "Canlı" || t.price?.quality === "Gecikmeli" ? t.price : null;
      return live?.time && Date.parse(live.time) > rows.at(-1)![0] * 1000
        ? [...list, { date: live.date, time: clock(live.time), value: new D(live.price) }] : list;
    },
    account = v.s.accounts.find((a) => a.bank === t.account && a.ccy === native.currency),
    points = mode === "gain" ? within(v, [t], range, start) : priced(),
    nativePoints = t.usd && mode === "gain" ? within({
      ...v, perf: { ...v.perf, tracks: [t.usd] }, fund: null,
    }, [t.usd], range, start) : null,
    primaryUSD = t.usd && v.currency !== "TRY",
    graph = !t.usd ? points : points.map((p, i) => {
      const gain = mode === "gain",
        usd = gain ? nativePoints?.[i]?.value ?? null : p.value,
        tl = gain ? p.value : v.market && chartLira(v.market.archive, p.date, p.time, p.value),
        format = gain ? signed : fmt;
      return { ...p, value: primaryUSD ? usd : tl,
        secondary: primaryUSD ? format(tl) : format(usd, "USD") };
    });
  const average = isOpen(t) && t.excluded !== "Kur eksik" ? t.cost.div(t.qty) : null,
    each = isOpen(t) && t.value ? t.value.div(t.qty) : null;
  const facts: [string, ReactNode, (string | null)?][] = [
    ["Adet", amount(t.qty)],
    ["Ortalama maliyet", pricePair(v, t, average, t.usd && isOpen(t) ? t.usd.cost.div(t.qty) : null)],
    ["Güncel fiyat", pricePair(v, t, each, t.usd?.value && isOpen(t) ? t.usd.value.div(t.qty) : null)],
    ["Kalan maliyet", pair(v, t.excluded === "Kur eksik" ? "—" : fmt(t.cost), t.usd && fmt(t.usd.cost, "USD"))],
    ["Fiyat kaynağı", t.price ? `${t.price.provider} · ${quality(t.price)} · ${moment(t.price)}` : "—"],
    ["Komisyon", pair(v, t.excluded === "Kur eksik" ? "—" : fmt(t.fees), t.usd && fmt(t.usd.fees, "USD"))],
    ["Stopaj", t.tax ? pair(v, fmt(t.tax), t.usd && fmt(t.usd.tax, "USD")) : "Bilinmiyor"],
    ...(!t.usd && (native.currency !== "TRY" || native.unknown)
      ? ([["Gerçekleşen · " + native.currency, native.unknown ? "Karışık para birimi" : signed(native.real, native.currency)]] as [string, string][])
      : []),
    ...(mark?.cost && native.cost && native.currency === "TRY" && !mark.cost.eq(native.cost)
      ? ([["Kurumun maliyetinden fark", signed(mark.cost.minus(native.cost))]] as [string, string][])
      : []),
    ...(native.rounding.gt(0) ? ([["Teyitli kapanış farkı", amount(native.rounding)]] as [string, string][]) : []),
  ];
  return (
    <>
      <div className="row">
        <div className="asset big">
          <Badge t={t} />
          <div>
            <h2>{t.symbol}</h2>
            <small>
              {t.group} · {t.account} ·{" "}
              {isOpen(t) ? `${held(t, days[n])} gündür açık` : "Kapalı pozisyon"}
            </small>
          </div>
        </div>
        <div className="tools">
          <button onClick={() => v.add({ kind: "Alış", symbol: t.symbol, account: account?.name })}>Alış ekle</button>
          {isOpen(t) && (
            <button onClick={() => v.add({ kind: "Satış", symbol: t.symbol, account: account?.name })}>Satış ekle</button>
          )}
        </div>
      </div>
      <div className="stats">
        {isOpen(t) && (
          <>
            <Stat name="Güncel değer" sub={amount(t.qty) + " adet"}>
              {pricePair(v, t, t.value, t.usd?.value, true)}
            </Stat>
            <Stat
              name="Bugün"
              sub={
                (x.fresh ? x.usd ? "" : percent(x.percent) : x.last ? (x.fund ? "Son getiri " : "Son seans ") + lastSession(v, x) : "Bugün fiyat yok") +
                (!x.fresh && x.last?.lender ? " · Emanete " + signed(x.last.lender) : "") +
                (x.lender ? " · Emanete " + signed(x.lender) : "")
              }
            >
              {noMove(x) ? "—" : gainPair(v, x.gain, x.usd?.gain, x.percent, x.usd?.percent)}
            </Stat>
            <Stat name="Açık kâr / zarar" sub={t.usd ? null : percent(t.openPercent)}>
              {gainPair(v, t.open, t.usd?.open, t.openPercent, t.usd?.openPercent)}
            </Stat>
            {t.lent[n]?.gt(0) && (
              <Stat name="Emanet bölümü" sub={"Senin payın " + fmt(own(t))}>
                {fmt(t.lent[n])}
              </Stat>
            )}
            {covered(t)?.gt(0) && (
              <Stat name="Emanete düşen zarar" sub={"Toplam zarar " + signed(whole(t))}>
                <Delta value={covered(t)!.neg()} />
              </Stat>
            )}
          </>
        )}
        <Stat
          name="Gerçekleşen kâr / zarar"
          sub={t.excluded === "Stopaj eksik" ? "Stopaj öncesi" : t.estimate ? "Tahmini kesinti içerir" : "Kesintiler sonrası"}
        >
          {gainPair(v, t.excluded === "Kur eksik" ? null : t.real, t.usd?.real)}
        </Stat>
        {isOpen(t) && (
          <Stat name="Toplam kâr / zarar" sub="Gerçekleşen ve açık">
            {gainPair(v, all, t.usd?.points[n].gain)}
          </Stat>
        )}
      </div>
      {t.usd && all && t.priceEffect && <section>
        <h3>Toplam getiri ayrımı</h3>
        <div className="row"><span>Hisse getirisi · {signed(t.usd.points[n].gain, "USD")}</span><Delta value={t.priceEffect} /></div>
        <div className="row"><span>Kur etkisi</span><Delta value={all.minus(t.priceEffect)} /></div>
        <div className="row"><b>Toplam</b><Delta value={all} /></div>
        <small>Satılan paylarda satış kuru, kalan paylarda güncel kur kullanılır.</small>
      </section>}
      {(t.lent[n]?.gt(0) || covered(t)?.gt(0)) && <section>
        <h3>Emanet</h3>
        <p className="note">Emanet anaparası servetine katılmaz. Anaparayı aşan kâr sana, altına düşen zarar emanet sahibine aittir.</p>
        <Notes tracks={[t]} detail />
      </section>}
      <section>
        <div className="row">
          <Segments
            label="Grafik"
            value={mode}
            onChange={setMode}
            options={[["gain", "Kâr / zarar"], ["price", "Fiyat"]]}
          />
        </div>
        <Terms v={v} t={t} range={range} pick={setRange} />
        {mode === "gain" && t.excluded ? (
          <Notes tracks={[t]} />
        ) : (
          <>
            {mode === "gain" && <Against v={v} result={outcome(v, [t], range, start)} />}
            <Chart
              tall
              points={graph}
              currency={t.usd ? primaryUSD ? "USD" : "TRY" : mode === "price" ? (history[0]?.currency ?? "TRY") : "TRY"}
              label={t.symbol + (mode === "gain" ? " kâr zararı" : " fiyatı")}
              signedValues={mode === "gain"}
              names={mode === "gain" && !primaryUSD ? beside(v) : undefined}
            />
            <Notes tracks={[]} points={points} />
          </>
        )}
      </section>
      <section>
        <div className="row">
          <h3>Ayrıntılar</h3>
          <label className="inline">
            Maliyet yöntemi
            <select value={v.method} onChange={(e) => v.choose(e.target.value as Method)}>
              {["Ortalama", "FIFO", "Lot"].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
        </div>
        <dl className="facts">
          {facts.map(([k, x, tl]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>
                {x}
                <Lira of={tl ?? null} past />
              </dd>
            </div>
          ))}
        </dl>
      </section>
      <Orders v={v} only={t} key={t.key} />
    </>
  );
}

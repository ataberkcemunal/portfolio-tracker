"use client";
import { useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { Decimal as D } from "decimal.js";
import { classes, type AssetClass, type Price } from "../lib/engine";
import { csv } from "../lib/journal";

// Gizle açıkken bütün tutar ve adetler aynı işaretle yazılır. Desk her çizimde günceller.
let hidden = false;
export const conceal = (on: boolean) => {
  hidden = on;
};
const DOTS = "•••••";
export function fmt(x: D.Value | null | undefined, c = "TRY", digits = 2) {
  if (x == null) return "—";
  const unit = c ? " " + (c === "TRY" ? "₺" : c) : "";
  if (hidden) return DOTS + unit;
  const n = new D(x),
    [a, b] = n.abs().toFixed(digits).split(".");
  return (
    (n.isNegative() && !new D(n.toFixed(digits)).isZero() ? "−" : "") +
    a.replace(/\B(?=(\d{3})+(?!\d))/g, ".") +
    (b ? "," + b : "") +
    unit
  );
}
export const signed = (x: D.Value | null | undefined, c = "TRY", digits = 2) =>
  (x != null && new D(new D(x).toFixed(digits)).gt(0) ? "+" : "") + fmt(x, c, digits);
// Döviz tutarlarının altına yazılan TL karşılığının kurları. Desk her çizimde günceller.
let rates = new Map<string, D.Value>();
export const rateWith = (next: Map<string, D.Value>) => {
  rates = next;
};
// TL karşılığı. Kur verilmezse güncel kur, geçmiş işlemde o günün kuru kullanılır. TL tutarda ve kur yokken boştur.
type Rate = D.Value | null;
export const lira = (x: D.Value | null | undefined, c: string, then?: Rate) => {
  const rate = c === "TRY" ? null : then === undefined ? rates.get(c) : then;
  return x == null || rate == null ? null : fmt(new D(x).times(rate));
};
export const Lira = ({ of, past }: { of: string | null; past?: boolean }) =>
  of && (
    <small className="lira" title={past ? "İşlem günündeki kurla TL karşılığı" : "Güncel kurla TL karşılığı"}>
      {of}
    </small>
  );
export const Money = ({ x, c, rate }: { x: D.Value | null | undefined; c: string; rate?: Rate }) => (
  <>
    {fmt(x, c)}
    <Lira of={lira(x, c, rate)} past={rate !== undefined} />
  </>
);
// Tabloda altına TL karşılığı yazılan tutar. Arama, sıralama ve CSV yalnız asıl tutarı kullanır.
type Cell = string | { text: string; time: string } | { text: string; sub: string | null; past: boolean } | { text: string; tint: string };
export const cell = (x: D.Value | null | undefined, c: string, rate?: Rate): Cell => ({
  text: fmt(x, c),
  sub: lira(x, c, rate),
  past: rate !== undefined,
});
export const percent = (x: D | null) =>
  x == null
    ? "—"
    : (new D(x.toFixed(2)).isZero() ? "" : x.isNegative() ? "−" : "+") +
      x.abs().toFixed(2).replace(".", ",") +
      "%";
export const amount = (x: D.Value) => {
  if (hidden) return DOTS;
  const [a, b] = new D(x).toFixed().split(".");
  return a.replace(/\B(?=(\d{3})+(?!\d))/g, ".") + (b ? "," + b : "");
};
export const day = (d: string | null) => d?.split("-").reverse().join(".") ?? "—";
export const months = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];
export const monthName = (m: string) => months[Number(m.slice(5, 7)) - 1] + " " + m.slice(2, 4);
export const save = (name: string, s: string) => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([s]));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
};
export const age = (p: Price) =>
  p.quality === "Canlı"
    ? Date.now() - Date.parse(p.time!) > 900000
    : Date.now() - Date.parse(p.date) > 5 * 86400000;
// Arşivde NAV olarak saklanır, ekranda anlaşılır adıyla gösterilir.
export const quality = (p: Price) => (p.quality === "NAV" ? "Fon fiyatı" : p.quality);
export const unit = (p: Price) =>
  fmt(p.price, p.currency, Math.max(2, Math.min(6, new D(p.price).decimalPlaces())));
export const clock = (time: string, seconds = false) =>
  new Date(time).toLocaleTimeString("tr-TR", {
    timeZone: "Europe/Istanbul",
    hour: "2-digit",
    minute: "2-digit",
    second: seconds ? "2-digit" : undefined,
  });
export const moment = (p: Price) =>
  day(p.date) + (p.time && (p.quality === "Canlı" || p.quality === "Gecikmeli") ? " " + clock(p.time) : "");

export const tone = (x: D | null | undefined, digits = 2) => {
  if (!x) return "";
  const r = new D(x.toFixed(digits));
  return r.isZero() ? "" : r.isNegative() ? "loss" : "gain";
};
const arrow = (x: D | null) => ({ gain: "▲", loss: "▼", "": "" })[tone(x)];
// Yön yalnız renkle anlatılmaz, işaret ve ok da yazılır.
export function Delta({ value, rate }: { value?: D | null; rate?: D | null }) {
  const lead = value ?? rate ?? null;
  return (
    <span className={"delta " + tone(lead)}>
      {arrow(lead) && <span className="arrow">{arrow(lead)} </span>}
      {value !== undefined && signed(value)}
      {value !== undefined && rate !== undefined && " "}
      {rate !== undefined && (value !== undefined ? <i>({percent(rate)})</i> : percent(rate))}
    </span>
  );
}
const colors: Record<string, string> = Object.fromEntries([
  ...classes.map((c, i) => [c, `var(--c${i})`]),
  ["Nakit", "var(--cash)"],
]);
export const colorOf = (name: AssetClass | "Nakit") => colors[name];
export const Dot = ({ of }: { of: AssetClass | "Nakit" }) => (
  <i className="dot" style={{ background: colorOf(of) }} />
);
export function Segments<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: readonly (T | readonly [T, ReactNode])[];
  value: T;
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div className="segments" role="group" aria-label={label}>
      {options.map((o) => {
        const [id, text] = typeof o === "string" ? [o, o] : o;
        return (
          <button key={id} aria-pressed={id === value} onClick={() => onChange(id)}>
            {text}
          </button>
        );
      })}
    </div>
  );
}
export function Stat({
  name,
  children,
  sub,
}: {
  name: string;
  children: ReactNode;
  sub?: ReactNode;
}) {
  return (
    <section className="stat">
      <small>{name}</small>
      <b>{children}</b>
      {sub && <span>{sub}</span>}
    </section>
  );
}
export const ranges = ["1G", "1H", "1A", "3A", "YB", "1Y", "Tümü"] as const;
export type Range = (typeof ranges)[number];
export const rangeName: Record<Range, string> = {
  "1G": "Bugün",
  "1H": "Son 7 gün",
  "1A": "Son 30 gün",
  "3A": "Son 90 gün",
  YB: "Yılbaşından beri",
  "1Y": "Son 1 yıl",
  Tümü: "Tüm zamanlar",
};
// İstanbul takvim günlerini saat diliminden bağımsız karşılaştır. Ay sonunu kısa aya sınırla.
export function elapsed(from: string, to: string) {
  if (from === to) return "Bugün";
  const start = new Date(from), end = new Date(to);
  const year = end.getUTCFullYear(), month = end.getUTCMonth();
  let months = (year - start.getUTCFullYear()) * 12 + month - start.getUTCMonth();
  const anniversary = (m: number) =>
    Date.UTC(year, m, Math.min(start.getUTCDate(), new Date(Date.UTC(year, m + 1, 0)).getUTCDate()));
  let anchor = anniversary(month);
  if (anchor > end.getTime()) {
    months--;
    anchor = anniversary(month - 1);
  }
  const years = Math.floor(months / 12), days = (end.getTime() - anchor) / 86400000;
  const parts = [years && `${years} yıl`, months % 12 && `${months % 12} ay`, days && `${days} gün`];
  return parts.filter(Boolean).join(" ") + (days ? "de" : "da");
}

export function rangeStart(days: string[], r: Range) {
  const n = days.length;
  if (r === "YB")
    return Math.max(0, days.findIndex((d) => d.slice(0, 4) === days[n - 1].slice(0, 4)));
  return Math.max(0, n - { "1G": 1, "1H": 7, "1A": 30, "3A": 90, "1Y": 365, Tümü: n }[r]);
}
// Portföyün ilk gününe dayanan aralık Tümü ile aynıdır, geçmiş uzayana kadar gösterilmez.
export const reaches = (days: string[], r: Range) => r === "Tümü" || rangeStart(days, r) > 0;

// other, aynı eksende çizilen karşılaştırma değeridir.
export type Sample = { date: string; time?: string; value: D | null; guess?: boolean; other?: D | null; secondary?: string };
const short = (x: number) => {
  if (hidden) return "•••";
  const a = Math.abs(x),
    [n, s] = a >= 1e6 ? [x / 1e6, " Mn"] : a >= 1e4 ? [x / 1e3, " B"] : [x, ""];
  return (
    n.toLocaleString("tr-TR", { maximumFractionDigits: a >= 1e6 ? 2 : a >= 1e4 ? 1 : a >= 10 ? 0 : 4 }).replace("-", "−") + s
  );
};
function ticks(min: number, max: number, least = 0) {
  const raw = Math.max((max - min) / 3, least) || Math.abs(max) / 10 || 1,
    unit = 10 ** Math.floor(Math.log10(raw)),
    step = [1, 2, 2.5, 5, 10].map((m) => m * unit).find((x) => x >= raw)!;
  const from = Math.floor(min / step),
    to = Math.max(from + 1, Math.ceil(max / step));
  return Array.from({ length: to - from + 1 }, (_, i) => (from + i) * step);
}
// Zaman grafiği. Verisi olmayan gün boş kalır. Son işlem fiyatıyla değerlenen gün ipucunda belirtilir.
export function Chart({
  points,
  currency = "TRY",
  label,
  signedValues = false,
  tall = false,
  neutral = false,
  names,
}: {
  points: Sample[];
  currency?: string;
  label: string;
  signedValues?: boolean;
  tall?: boolean;
  // Servet kazanç değildir, artışı ve azalışı tek renkle çizilir.
  neutral?: boolean;
  // Karşılaştırma varsa iki çizginin adı.
  names?: [string, string];
}) {
  const [at, focus] = useState<number | null>(null);
  const known = points.flatMap((p) => (p.value ? [p.value.toNumber()] : []));
  if (!known.length) return <p className="empty">Bu aralıkta yeterli değerleme yok.</p>;
  const others = names ? points.flatMap((p) => (p.other ? [p.other.toNumber()] : [])) : [];
  const scale = ticks(
      Math.min(...known, ...others, signedValues ? 0 : Infinity),
      Math.max(...known, ...others, signedValues ? 0 : -Infinity),
      // Servetteki birkaç kuruşluk oynama büyük bir düşüş gibi çizilmez.
      neutral ? Math.abs(Math.max(...known)) / 200 : 0,
    ),
    low = scale[0],
    high = scale.at(-1)!,
    x = (i: number) => (points.length === 1 ? 50 : (100 * i) / (points.length - 1)),
    y = (v: number) => 100 - (100 * (v - low)) / (high - low);
  const runs: { from: number; to: number }[] = [];
  points.forEach((p, i) => {
    if (!i || !p.value || !points[i - 1].value) return;
    const last = runs.at(-1);
    if (last?.to === i - 1) last.to = i;
    else runs.push({ from: i - 1, to: i });
  });
  const path = (from: number, to: number) =>
    points
      .slice(from, to + 1)
      .map((p, k) => (k ? "L" : "M") + x(from + k) + " " + y(p.value!.toNumber()))
      .join("");
  const floor = y(signedValues ? Math.max(low, Math.min(high, 0)) : low),
    first = known[0],
    final = known.at(-1)!,
    mood = neutral ? "flat" : (signedValues ? final : final - first) < 0 ? "down" : "up";
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    if (box.width)
      focus(
        Math.max(0, Math.min(points.length - 1, Math.round(((e.clientX - box.left) / box.width) * (points.length - 1)))),
      );
  };
  const key = (e: KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!step) return;
    e.preventDefault();
    focus(Math.max(0, Math.min(points.length - 1, (at ?? points.length - 1) + step)));
  };
  const on = at != null && at < points.length ? points[at] : null,
    marks = points.length === 1 ? [0] : points.length < 4 ? [0, points.length - 1] : [0, 1, 2, 3].map((k) => Math.round((k * (points.length - 1)) / 3));
  return (
    <div className={"chart " + mood + (tall ? " tall" : "")}>
      <div
        className="plot"
        tabIndex={0}
        role="img"
        aria-label={`${label}. ${day(points[0].date)} ile ${day(points.at(-1)!.date)} arası, son değer ${signedValues ? signed(final, currency) : fmt(final, currency)}`}
        onPointerMove={move}
        onPointerDown={move}
        onPointerLeave={() => focus(null)}
        onBlur={() => focus(null)}
        onKeyDown={key}
      >
        {scale.map((v) => (
          <span key={v} className={"grid-line" + (v === 0 && signedValues ? " zero" : "")} style={{ top: y(v) + "%" }}>
            <small>{short(v)}</small>
          </span>
        ))}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {runs.map((r) => (
            <path key={"a" + r.from} className="area" d={path(r.from, r.to) + `L${x(r.to)} ${floor}L${x(r.from)} ${floor}Z`} />
          ))}
          {runs.map((r) => (
            <path key={r.from} className="line" d={path(r.from, r.to)} />
          ))}
          {others.length > 1 && (
            <path
              className="line other"
              d={points
                .map((p, i) => (p.other ? (i && points[i - 1].other ? "L" : "M") + x(i) + " " + y(p.other.toNumber()) : ""))
                .join("")}
            />
          )}
        </svg>
        {points.length === 1 && points[0].value && (
          <span className="spot" style={{ left: "50%", top: y(final) + "%" }} />
        )}
        {on && (
          <>
            <span className="cross" style={{ left: x(at!) + "%" }} />
            {on.value && <span className="spot" style={{ left: x(at!) + "%", top: y(on.value.toNumber()) + "%" }} />}
            <span className={"tip" + (x(at!) > 55 ? " left" : "")} style={{ left: x(at!) + "%" }}>
              <b>{on.value ? (signedValues ? signed : fmt)(on.value, currency) : "Veri yok"}</b>
              {on.secondary && <small>{on.secondary}</small>}
              {names && on.other && (
                <small>
                  {names[1]}: {signed(on.other, currency)}
                </small>
              )}
              <small>
                {day(on.date) + (on.time ? " " + on.time : "")}
                {on.guess && on.value ? " · son işlem fiyatıyla" : ""}
              </small>
            </span>
          </>
        )}
      </div>
      <div className="axis" aria-hidden="true">
        {marks.map((i) => (
          <small key={i}>{Date.parse(points.at(-1)!.date) - Date.parse(points[0].date) <= 86400000 && points[i].time
            ? points[i].time
            : !points[i].time && points.length > 400
              ? monthName(points[i].date)
              : day(points[i].date).slice(0, 5)}</small>
        ))}
      </div>
      {names && others.length > 1 && (
        <div className="legend">
          <small>
            <i /> {names[0]}
          </small>
          <small>
            <i className="other" /> {names[1]}
          </small>
        </div>
      )}
    </div>
  );
}
// Sıfırın iki yanına açılan sütunlar. Değer ve yüzde altta yazılıdır.
export function Columns({ rows }: { rows: { name: string; value: D | null; rate: D | null }[] }) {
  const top = Math.max(0, ...rows.map((r) => r.value?.toNumber() ?? 0)),
    bottom = Math.min(0, ...rows.map((r) => r.value?.toNumber() ?? 0)),
    size = top - bottom || 1;
  return (
    <div className="columns">
      {rows.map((r) => {
        const v = r.value?.toNumber() ?? 0;
        return (
          <div key={r.name} title={r.name + " · " + signed(r.value) + " · " + percent(r.rate)}>
            <div className="track">
              <span
                className={v < 0 ? "down" : "up"}
                style={{
                  top: (100 * (top - Math.max(v, 0))) / size + "%",
                  height: (100 * Math.abs(v)) / size + "%",
                }}
              />
              <i style={{ top: (100 * top) / size + "%" }} />
            </div>
            <small>{r.name}</small>
            <b className={tone(r.value)}>{signed(r.value, "TRY", 0)}</b>
            <small>{percent(r.rate)}</small>
          </div>
        );
      })}
    </div>
  );
}
export function Split({ parts }: { parts: { name: string; color: string; value: D | null }[] }) {
  const shown = parts.filter((p) => p.value?.gt(0)).sort((a, b) => b.value!.cmp(a.value!)),
    all = shown.reduce((a, p) => a.plus(p.value!), new D(0));
  return (
    <>
      <div className="split" aria-hidden="true">
        {shown.map((p) => (
          <span key={p.name} style={{ flexGrow: p.value!.div(all).toNumber(), background: p.color }} />
        ))}
      </div>
      <ul className="shares">
        {shown.map((p) => (
          <li key={p.name}>
            <i className="dot" style={{ background: p.color }} />
            <div>
              <small>{p.name}</small>
              <b>{fmt(p.value, "TRY", 0)}</b>
            </div>
            <em>{p.value!.div(all).times(100).toFixed(1).replace(".", ",")}%</em>
          </li>
        ))}
      </ul>
    </>
  );
}
const under = (c: Cell) => typeof c !== "string" && ("time" in c ? <small>{c.time}</small> : "sub" in c && <Lira of={c.sub} past={c.past} />);
// Renkli etiket. Anlamı yazıdadır, renk yalnız göze yardım eder.
const tinted = (c: Cell) =>
  typeof c !== "string" && "tint" in c ? (
    <span className="chip" style={{ "--tint": c.tint } as CSSProperties}>
      {c.text}
    </span>
  ) : null;
export function Table({
  head,
  rows,
  pick,
  filters,
  visible,
  initialSort = 0,
  descending = [],
}: {
  filters?: ReactNode;
  visible?: (indices: number[], column: number, direction: number) => {
    summary: ReactNode;
    compare?: (a: number, b: number) => number;
  };
  initialSort?: number;
  descending?: number[];
  head: string;
  rows: Cell[][];
  pick?: (i: number) => void;
}) {
  const [query, search] = useState(""),
    [selected, order] = useState(0),
    sort = selected || initialSort;
  const data = rows
    .map((r, i) => ({ r: r.map((c) => (typeof c === "string" ? c : c.text)), i }))
    .filter(({ r }) =>
      r.join(" ").toLocaleLowerCase("tr").includes(query.toLocaleLowerCase("tr")),
    );
  const view = visible?.(data.map((x) => x.i), Math.abs(sort) - 1, Math.sign(sort));
  if (sort)
    data.sort((a, b) => {
      if (view?.compare) return view.compare(a.i, b.i);
      const j = Math.abs(sort) - 1,
        x = a.r[j],
        y = b.r[j],
        n = (v: string) =>
          Number(v.replaceAll(".", "").replace(",", ".").replace("−", "-").split(" ")[0]);
      return (
        Math.sign(sort) *
        (Number.isFinite(n(x)) && Number.isFinite(n(y)) && !/^\d\d\.\d\d\./.test(x)
          ? n(x) - n(y)
          : /^\d\d\.\d\d\./.test(x)
            ? x.split(".").reverse().join("").localeCompare(y.split(".").reverse().join(""))
            : x.localeCompare(y, "tr", { numeric: true }))
      );
    });
  return (
    <section className="flush">
      <div className="bar">
        <input
          placeholder="Tabloda ara…"
          aria-label="Tabloda ara"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        <small aria-live="polite">{data.length} kayıt{view?.summary}</small>
        <button
          onClick={() => save("kayitlar.csv", csv([head.split("|"), ...data.map((x) => x.r)]))}
        >
          CSV ↓
        </button>
      </div>
      {filters}
      <div className="scroll">
        <table>
          <thead>
            <tr>
              {head.split("|").map((c, i) => (
                <th key={c} aria-sort={Math.abs(sort) === i + 1 ? (sort > 0 ? "ascending" : "descending") : undefined}>
                  <button onClick={() => order(Math.abs(selected) === i + 1 ? -selected : (descending.includes(i) ? -1 : 1) * (i + 1))}>
                    {c} {Math.abs(sort) === i + 1 ? (sort > 0 ? "↑" : "↓") : ""}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.map(({ r, i }) => (
              <tr key={i} className={pick ? "pick" : ""} onClick={() => pick?.(i)}>
                {r.map((c, j) => (
                  <td key={j} className={c.startsWith("−") ? "loss" : c.startsWith("+") ? "gain" : ""}>
                    {tinted(rows[i][j]) ?? c}
                    {under(rows[i][j])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!data.length && <p className="empty">Kayıt bulunamadı.</p>}
    </section>
  );
}

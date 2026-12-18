"use client";
import { doubts } from "../lib/propose";
import { needsQuote, OPENING_LIMIT, POLL } from "../lib/opening";
import Welcome, { Brand } from "./Welcome";
import { useEffect, useState, useRef, useMemo, useSyncExternalStore, type FormEvent } from "react";
import { Decimal as D } from "decimal.js";
import {
  buyingPower,
  replay,
  lockTrade,
  kinds,
  spendingKinds,
  cashSource,
  cardName,
  type ExpenseEdit,
  type SpendingData,
  requireOk,
  valuation,
  latest,
  accrue,
  performance,
  recordedPrices,
  sum,
  backdated,
  undated,
  wealth,
  withCash,
  withInterest,
  parked,
  blend,
  filled,
  joinBars,
  type Bars,
  type Price,
  type Archive,
  type Entry,
  type Book,
  type Method,
  type Row,
  period,
} from "../lib/engine";
import { amend, append, fixOf, pack, parseCsv, unpack, type Fix } from "../lib/journal";
import { amount, clock, conceal, day, fmt, Lira, lira, rateWith, save, Segments } from "./ui";
import { Analysis, Asset, CashAsset, Growth, Orders, Overview, type Market, type View } from "./Invest";
import { Accounts, Checks, Debts, Income, Records, Settings } from "./Money";
import { Spending } from "./Spend";
export type { Market };
// Adres yalnızca bölüm adını taşır. Çevrimdışı dosyada da çalışması için # kullanılır.
const pages = {
  "genel-bakis": "Genel bakış",
  islemler: "İşlemler",
  gelisim: "Gelişim",
  analiz: "Analiz",
  varlik: "Varlık",
  hesaplar: "Hesaplar",
  gelirler: "Gelirler",
  harcamalar: "Harcamalar",
  borclar: "Borçlar",
  mutabakat: "Mutabakat",
  ayarlar: "Ayarlar",
} as const;
type Page = keyof typeof pages;
const fixRows = (t: Row, rate: string | null = null): [string, string, (string | null)?][] => {
  const money = (name: string, x: string | null | undefined, none = "—"): [string, string, string | null] => [
    name,
    x == null ? none : fmt(x, t[8]!),
    lira(x, t[8]!, rate),
  ];
  return [
    ["Tarih", day(t[1]) + (t[2] ? " " + t[2] : "")],
    ["Adet", t[9]!.replace(".", ",")],
    ["Birim fiyat", (t[10] ?? "Bilinmiyor").replace(".", ",") + (t[10] && t[8] !== "TRY" ? " " + t[8] : ""), lira(t[10], t[8]!, rate)],
    money("Brüt tutar", t[12]),
    money("Komisyon", t[13]),
    money("Stopaj", t[14], "Bilinmiyor"),
    money("Net tutar", t[16], "Bilinmiyor"),
    ["Açıklama", t[18] ?? "Yok"],
  ];
};
// Önceki sürümün adresleri yer imlerinde çalışmaya devam eder.
const moved: Record<string, Page> = {
  varliklarim: "genel-bakis",
  "islem-defteri": "islemler",
  performans: "analiz",
  servet: "gelisim",
  "servet-gecmisi": "gelisim",
  "kredi-kartlari": "harcamalar",
};
const fromHash = (): Page => {
  const slug = typeof window === "undefined" ? "" : window.location.hash.slice(1);
  return slug in pages ? (slug as Page) : (moved[slug] ?? "genel-bakis");
};
const tabs: [Page, string, string][] = [
  ["genel-bakis", "Genel bakış", "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z"],
  ["islemler", "İşlemler", "M4 7h16l-4-4 M20 17H4l4 4"],
  ["gelisim", "Performans", "M3 18l6-7 4 3 8-10m-6 0h6v6"],
  ["harcamalar", "Harcamalar", "M6 3h12v18l-3-2-3 2-3-2-3 2z M9 8h6 M9 12h6"],
  ["hesaplar", "Nakit", "M3 6h18v14H3z M3 6l14-4v4 M21 11h-6v4h6"],
];
// Aynı başlık altındaki bölümler. İlki ana gezinmedeki adrestir.
const groups: Page[][] = [
  ["gelisim", "analiz"],
  ["hesaplar", "gelirler", "borclar"],
];
// app/layout.tsx aynı adı ilk çizimden önce okur.
const remember = "portfoyum-gorunum";
const wasDark = () => {
  try {
    return localStorage.getItem(remember) === "dark";
  } catch {
    return false;
  }
};
// Yatırımların karşılaştırıldığı fon.
const fundKey = "portfoyum-olcut";
const chosenFund = () => {
  try {
    return localStorage.getItem(fundKey) ?? "";
  } catch {
    return "";
  }
};
const still = () => () => {};
// Oturum denetlenirken boş ekran yerine uygulamanın çerçevesi görünür. Giriş formu yalnız oturum yoksa açılır.
export function Opening() {
  // Adresteki bölüm sunucuda bilinmez, sayfa açılınca yazılır.
  const page = useSyncExternalStore(still, fromHash, () => null),
    section = groups.find((g) => page && g.includes(page))?.[0] ?? page;
  return (
    <div className="app">
      <header className="top" inert>
        <div className="inner">
          <a className="brand">
            <Brand />
          </a>
          <nav>
            {tabs.map(([slug, name, icon]) => (
              <a key={slug} className={section === slug ? "active" : ""}>
                <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true">
                  <path d={icon} />
                </svg>
                {name}
              </a>
            ))}
          </nav>
        </div>
      </header>
      <main role="status" aria-label="Portföyün açılıyor">
        <div className="title">
          <h1>{page ? pages[page] : "\u00a0"}</h1>
        </div>
        <article aria-hidden="true">
          <section className="hero" style={{ minHeight: 602 }}>
            <i className="bone" style={{ width: 90, height: 14 }} />
            <i className="bone" style={{ width: 240, maxWidth: "70%", height: 44, marginTop: 10 }} />
          </section>
          <section style={{ minHeight: 320 }}>
            <i className="bone" style={{ width: 120, height: 18 }} />
            {[0, 1, 2, 3].map((i) => (
              <i key={i} className="bone" style={{ height: 14, marginTop: 34 }} />
            ))}
          </section>
        </article>
      </main>
    </div>
  );
}
// Fiyatlar ekran açıkken kendiliğinden yenilenir. Günde bir yayımlanan kaynaklar seyrek sorulur.
const QUICK = 300_000,
  FULL = 600_000;
type Turn = "tick" | "quick" | "full";
const stamp = /^((?:[01]\d|2[0-3]):[0-5]\d) ?/;
type Handle = {
  getFile(): Promise<File>;
  createWritable(): Promise<{
    abort(): Promise<void>;
    write(s: string): Promise<void>;
    close(): Promise<void>;
  }>;
};
type Props = {
  initial?: Book;
  // Son kayıtlı fiyatlar. Yenileri gelene kadar tarihleriyle gösterilir.
  prices?: Archive | null;
  // Bugün son görülen anlık fiyat ve kurlar. İlk görüntü dünkü kapanış yerine bunlarla açılır.
  recent?: { live: Price[]; rates: Bars[] } | null;
  // null, ekstrelerin ve düzenlemelerin okunamadığını gösterir.
  spending?: SpendingData | null;
  onExpense?: (edits: ExpenseEdit[], seen: number) => Promise<SpendingData>;
  onSave?: (b: Book, fix?: Fix) => Promise<void>;
  logout?: (all?: boolean) => void;
  // tick arşivi getirmez. since, eldeki son 15 dakikalık fiyatın saniyesidir.
  onPrices?: (turn: Turn, since?: number, past?: boolean) => Promise<Omit<Market, "archive"> & { archive?: Archive; rates?: Bars[] }>;
};
export default function Desk({
  initial,
  prices,
  recent,
  spending = { statements: [], edits: [], seen: 0 },
  onExpense,
  onSave,
  logout,
  onPrices,
}: Props) {
  const [market, price] = useState<Market | null>(
      prices || recent
        ? { archive: { ...(prices ?? { prices: [], fx: [] }), rates: recent?.rates ?? [] }, live: recent?.live ?? [], problems: [] }
        : null,
    ),
    [fetching, fetchState] = useState(false),
    [priceError, warnPrice] = useState("");
  const [book, set] = useState(initial),
    [page, go] = useState<Page>(fromHash),
    [dark, theme] = useState(wasDark),
    [currency, setCurrency] = useState<View["currency"]>(() => {
      try {
        const c = localStorage.getItem("portfoyum-para");
        if (c === "TRY" || c === "USD") return c;
      } catch {}
      return "auto";
    }),
    [error, warn] = useState(""),
    [method, choose] = useState<Method>("Ortalama"),
    [expenses, keep] = useState(spending),
    [yardstick, measure] = useState(chosenFund),
    [asset, select] = useState(""),
    [list, turn] = useState<"orders" | "records">("orders"),
    [seed, plant] = useState<Partial<Entry>>({}),
    [kind, type] = useState<Entry["kind"]>("Alış"),
    [queue, preview] = useState<Entry[]>([]),
    [chosen, inspectEntry] = useState<Entry | null>(null),
    [trade, inspectTrade] = useState<Row | null>(null),
    [fix, propose] = useState<Fix | null>(null),
    [checked, check] = useState(false),
    [editing, edit] = useState(false),
    [busy, lock] = useState(false),
    [mask, hide] = useState(false),
    [menu, expand] = useState(false);
  const menuBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const outside = (e: Event) => {
      if (!menuBox.current?.contains(e.target as Node)) expand(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        expand(false);
        menuBox.current?.querySelector("button")?.focus();
      }
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [menu]);
  function toggleTheme() {
    theme(!dark);
    try { localStorage.setItem(remember, dark ? "light" : "dark"); } catch {}
  }
  const handle = useRef<Handle | null>(null),
    dialog = useRef<HTMLDialogElement>(null),
    file = useRef<HTMLInputElement>(null);
  const state = useMemo(
    () => (book ? replay(book, method) : null),
    [book, method],
  );
  useEffect(() => {
    const follow = () => go(fromHash());
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
  }, [dark]);
  const [opening, waitForQuotes] = useState(() => !!(onPrices && state && needsQuote(state, recent, Date.now())));
  useEffect(() => {
    if (!opening) return;
    const timer = setTimeout(() => waitForQuotes(false), OPENING_LIMIT);
    return () => clearTimeout(timer);
  }, [opening]);
  const asking = useRef(false),
    complete = useRef(0),
    stored = useRef(0),
    [updated, mark] = useState("");
  async function loadPrices(manual = false) {
    if (!onPrices || asking.current) return;
    const since = (at: number) => Date.now() - at,
      // Açılış hızlı turla başlar, günde bir yayımlanan kaynaklar sonraki turda sorulur.
      turn: Turn =
        manual || (stored.current && since(complete.current) >= FULL)
          ? "full"
          : since(stored.current) >= QUICK
            ? "quick"
            : "tick";
    // Açılıştaki hızlı turun uyarıları da gösterilir, silinecek eski uyarı yoktur.
    const first = !stored.current;
    asking.current = true;
    fetchState(true);
    try {
      const last = Math.max(0, ...(market?.archive.bars ?? []).map((b) => b.rows.at(-1)?.[0] ?? 0)),
        // Kur geçmişi ilk yanıtta gelmediyse yeniden istenir.
        early = market?.archive.rates?.[0]?.rows[0]?.[0] ?? Infinity,
        next = await onPrices(turn, last || undefined, early * 1000 > Date.now() - 5 * 86400000 || undefined);
      price((old) => {
        const rates = joinBars(old?.archive.rates, next.rates);
        return old
          ? {
              archive: next.archive
                ? { ...next.archive, bars: joinBars(old.archive.bars, next.archive.bars), rates }
                : { ...old.archive, rates },
              // Hızlı turda yanıt vermeyen kaynağın son fiyatı ve tam turun uyarıları korunur.
              live: [
                ...old.live.filter((p) => !next.live.some((x) => x.symbol === p.symbol && (x.time ?? "") >= (p.time ?? ""))),
                ...next.live.filter((p) => !old.live.some((x) => x.symbol === p.symbol && (x.time ?? "") > (p.time ?? ""))),
              ],
              problems: turn === "full" || first ? next.problems : old.problems,
            }
          : { live: next.live, problems: next.problems, archive: { ...(next.archive ?? { prices: [], fx: [] }), rates } };
      });
      if (turn === "full") complete.current = Date.now();
      if (turn !== "tick") stored.current = Date.now();
      warnPrice("");
      mark(new Date().toISOString());
    } catch {
      warnPrice("Güncel fiyatlar alınamadı. Son kayıtlı fiyatlar gösteriliyor, yeniden denenecek.");
    } finally {
      waitForQuotes(false);
      asking.current = false;
      fetchState(false);
    }
  }
  const ready = !!book,
    poll = useRef(loadPrices);
  poll.current = loadPrices;
  useEffect(() => {
    if (!ready || !onPrices) return;
    const tick = () => {
      if (document.visibilityState === "visible") poll.current();
    };
    tick();
    const timer = setInterval(tick, POLL);
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("online", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
      window.removeEventListener("online", tick);
    };
  }, [ready]);
  async function run(fn: () => Promise<void>) {
    warn("");
    lock(true);
    try {
      await fn();
    } catch (e) {
      warn(e instanceof Error ? e.message : "İşlem yapılamadı");
    } finally {
      lock(false);
    }
  }
  const [candidate, inspect] = useState<Book | null>(null),
    [left, leave] = useState(false);
  const [drag, hover] = useState(false);
  async function openFile(f: File, h: Handle | null) {
    requireOk(
      f.size == null || f.size < 3000000,
      "Dosya 3 MB sınırını aşıyor.",
    );
    let b: Book, extra: SpendingData;
    try {
      ({ book: b, spending: extra } = unpack(await f.text()));
      replay(b);
    } catch {
      throw Error("Dosya okunamadı. Doğrulanmış Portföyüm JSON yedeğini seç.");
    }
    if (onSave) {
      inspect(b);
      leave(extra.statements.length + extra.edits.length > 0);
      return;
    }
    handle.current = h;
    keep(extra);
    set(b);
  }
  const draft = candidate ? replay(candidate) : null;
  if (opening) return <Opening />;
  if (!book || !state)
    return (
      <Welcome mode={onSave ? "import" : "local"}>
        <div className="eyebrow">
          {onSave
            ? candidate
              ? "02 / 02　·　ÖNİZLEME"
              : "01 / 02　·　İLK AKTARIM"
            : "YEREL DEFTER"}
        </div>
        <h1>{candidate ? "Kayıtlarını kontrol et" : "Portföyünü aç"}</h1>
        {candidate && draft && onSave ? (
          <>
            <p>Bu kayıtlar onayından sonra özel hesabına kaydedilecek.</p>
            <dl className="review">
              {[
                ["Yatırım işlemi", draft.trades.length],
                ["Kart kalemi", candidate.cards.length],
                ["Brüt varlık", fmt(draft.gross)],
                ["Bilinen borç", fmt(draft.owed)],
                ["Kısmi servet", fmt(draft.net)],
              ].map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
            <p>
              Kart borçları ve bazı kesintiler teyide açık. Kaynaklar arasında{" "}
              {candidate.diff.length} fark var.
            </p>
            {left && <p>Dosyadaki ekstreler ve harcama düzenlemeleri bu aktarımla yüklenmez. Dosyayı sakla.</p>}
            <button
              className="primary"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await onSave(candidate);
                  set(candidate);
                  inspect(null);
                })
              }
            >
              {busy ? "Aktarılıyor…" : "Onayla ve aktar →"}
            </button>
            <button
              className="quiet"
              disabled={busy}
              onClick={() => {
                inspect(null);
                warn("");
              }}
            >
              Başka dosya seç
            </button>
          </>
        ) : (
          <>
            <p>
              {onSave
                ? "İlk aktarım için portfolio.json dosyanı seç. Kaydetmeden önce tutarları kontrol edebilirsin."
                : "private klasöründeki portfolio.json dosyanı seç. Verilerin bu cihazda kalır."}
            </p>
            <div
              className={"drop" + (drag ? " over" : "")}
              onDragOver={(e) => {
                e.preventDefault();
                hover(true);
              }}
              onDragLeave={() => hover(false)}
              onDrop={(e) => {
                e.preventDefault();
                hover(false);
                const f = e.dataTransfer.files[0];
                if (f && !busy) run(() => openFile(f, null));
              }}
            >
              <svg
                width="40"
                height="40"
                viewBox="0 0 40 40"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M5 24v7q0 3 3 3h24q3 0 3-3v-7M20 26V6m-9 9 9-9 9 9" />
              </svg>
              <b>JSON dosyanı buraya sürükle</b>
              <small>veya</small>
              <button
                className="primary"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    if (!onSave && "showOpenFilePicker" in window) {
                      const [h] = await (
                        window as unknown as {
                          showOpenFilePicker(): Promise<Handle[]>;
                        }
                      ).showOpenFilePicker();
                      await openFile(await h.getFile(), h);
                    } else file.current?.click();
                  })
                }
              >
                Dosya seç
              </button>
              <input
                hidden
                type="file"
                accept=".json"
                ref={file}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) run(() => openFile(f, null));
                }}
              />
            </div>
            {logout && (
              <button className="quiet" onClick={() => logout()}>
                Oturumu kapat
              </button>
            )}
          </>
        )}
        {error && (
          <p className="loss" role="alert">
            {error}
          </p>
        )}
      </Welcome>
    );
  const s = state,
    history = book.history.at(-1)!,
    date = s.series.at(-1)!.date,
    today = new Date().toLocaleDateString("sv-SE", {
      timeZone: "Europe/Istanbul",
    });
  conceal(mask);
  const blended = blend(market?.archive ?? { prices: [], fx: [] }, market?.live ?? []),
    { archive, live } = blended,
    spot = latest(archive.fx),
    perf = performance(s, recordedPrices(book, s.entries), archive, live, today, method),
    now = valuation(s, archive, live),
    nema = accrue(book, s, new Date()),
    credits = nema.flatMap((x) => x.credits),
    // Hesaplanan nema, hesabın TL karşılığına kendi kuruyla eklenir.
    balances = now.balances.map((x, i) => {
      const a = s.accounts[i],
        extra = sum(credits.filter((c) => c.account === a.name).map((c) => c.amount)),
        fx = a.ccy === "TRY" ? new D(1) : (spot.get(a.ccy)?.price ?? a.fx);
      return extra.isZero() ? x : x && fx ? x.plus(extra.times(fx).toDecimalPlaces(2)) : null;
    }),
    worth = wealth(book, s, perf, archive, credits),
    whole = withInterest(withCash(perf, worth, s, archive), book, s, archive, credits),
    dollar = spot.get("USD")?.price ?? s.accounts.find((a) => a.ccy === "USD")?.fx;
  rateWith(new Map(s.accounts.flatMap((a) => {
    const fx = spot.get(a.ccy)?.price ?? a.fx;
    return a.ccy !== "TRY" && fx ? [[a.ccy, fx]] : [];
  })));
  const nav = (slug: string) => {
    go(slug as Page);
    window.location.hash = slug;
    expand(false);
    window.scrollTo(0, 0);
  };
  const showTrade = (t: Row) => {
    select(perf.tracks.find((x) => x.symbol === t[6] && x.account === t[4])!.key);
    dialog.current?.close();
    nav("varlik");
  };
  // Yalnız ilk işlem gününden beri fiyatı bilinen fonlar ölçüt olabilir. İlk alınan fon varsayılandır.
  const funds = [
      ...new Set(
        whole.tracks
          .filter((t) => t.group === "TEFAS Fon" && t.flows.length)
          .sort((a, b) => a.flows[0].day - b.flows[0].day)
          .map((t) => t.symbol),
      ),
    ].filter((x) => archive.prices.some((p) => p.symbol === x && p.date <= perf.days[0])),
    symbol = funds.includes(yardstick) ? yardstick : funds[0];
  const view: View = {
    currency,
    prefer: (value) => {
      setCurrency(value);
      try { localStorage.setItem("portfoyum-para", value); } catch {}
    },
    spending: expenses,
    saveExpense: onExpense && expenses && !mask ? async (edits) => keep(await onExpense(edits, expenses.seen)) : undefined,
    fund: symbol
      ? {
          symbol,
          options: funds,
          gains: parked(whole, archive, symbol),
          pick: (next) => {
            measure(next);
            try {
              localStorage.setItem(fundKey, next);
            } catch {}
          },
        }
      : null,
    book,
    s,
    perf: whole,
    market: market && { ...market, ...blended },
    worth,
    nema,
    cash: balances.some((x) => !x) ? null : sum(balances.map((x) => x!)),
    balances,
    usd: dollar ? new D(dollar) : null,
    method,
    choose,
    nav,
    openEntry: (e) => !mask && openEntry(e),
    openTrade: (t) => {
      if (mask) return showTrade(t);
      openEntry(null);
      // Düzeltme, defterdeki emir saati üzerinden yapılır.
      inspectTrade(book.trades.find((x) => x[0] === t[0]) ?? t);
    },
    show: (t) => {
      select(t.key);
      nav("varlik");
    },
    add: (start) => !mask && openEntry(null, start),
  };
  const shown =
    whole.tracks.find((t) => t.key === asset) ?? perf.tracks.find((t) => t.qty.gt(0)) ?? perf.tracks[0];
  const symbols = [...new Set(perf.tracks.map((t) => t.symbol))];
  const group = groups.find((g) => g.includes(page)),
    section = group?.[0] ?? page;
  const link = (slug: Page, name: string, icon?: string) => (
    <a
      key={slug}
      href={"#" + slug}
      className={(icon ? section : page) === slug ? "active" : ""}
      aria-current={page === slug ? "page" : undefined}
      onClick={(e) => {
        // Yeni sekmede açma tarayıcıya bırakılır.
        if (!(e.metaKey || e.ctrlKey || e.shiftKey)) nav(slug);
      }}
    >
      {icon && (
        <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true">
          <path d={icon} />
        </svg>
      )}
      {name}
    </a>
  );
  const result = (x: ReturnType<typeof performance>) => period(x.tracks, 0, x.days.length - 1).gain;
  // Düzeltmenin toplam sonuca etkisi onaydan önce gösterilir.
  const amended = fix && checked && amend(book, fix),
    fixed = amended && replay(amended, method),
    altered = fixed ? performance(fixed, recordedPrices(amended as Book, fixed.entries), archive, live, today, method) : null,
    effect =
      altered && fixed
        ? withInterest(withCash(altered, wealth(amended as Book, fixed, altered, archive, credits), fixed, archive), amended as Book, fixed, archive, credits)
        : null;
  const extended = queue.length ? append(book, queue) : null,
    previewBook = extended && replay(extended, method);
  const previewWorth =
    extended &&
    previewBook &&
    wealth(
      extended,
      previewBook,
      performance(previewBook, recordedPrices(extended, previewBook.entries), archive, live, today, method),
      archive,
      accrue(extended, previewBook, new Date()).flatMap((x) => x.credits),
    ).at(-1)!.value;
  function stage(q: Entry[]) {
    try {
      q = q.map((e) => lockTrade(book!, e, market?.archive ?? { prices: [], fx: [] }));
      replay(append(book!, q), method);
    } catch (e) {
      if (q[0]?.corrects && e instanceof Error)
        throw Error("Bu değişiklik defteri geçersiz kılıyor: " + e.message);
      throw e;
    }
    preview(q);
    dialog.current?.showModal();
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fields = Object.fromEntries(new FormData(e.currentTarget));
    delete fields.price;
    const time = String(fields.time ?? "");
    delete fields.time;
    if (time) fields.note = (time + " " + fields.note).trim();
    if (typeof fields.symbol === "string")
      fields.symbol = fields.symbol.trim().toLocaleUpperCase("en");
    for (const key of ["amount", "received", "rate", "fee", "tax", "qty"])
      if (typeof fields[key] === "string")
        fields[key] = fields[key].trim().replace(",", ".");
    run(async () =>
      stage([
        {
          ...fields,
          id: crypto.randomUUID(),
          kind,
          ...(chosen ? { corrects: chosen.id } : {}),
        } as Entry,
      ]),
    );
  }
  function submitFix(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fields = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>,
      read = (k: string) => fields[k].trim().replace(",", ".");
    run(async () => {
      const next: Fix = {
        seq: trade![0]!,
        date: fields.date,
        time: fields.time.trim(),
        qty: read("qty"),
        price: read("price"),
        gross: read("amount"),
        fee: read("fee"),
        tax: read("tax"),
        note: fields.note.trim(),
      };
      amend(book!, next);
      propose(next);
      check(true);
    });
  }
  // Adet ve birim fiyat yazılınca brüt tutar hesaplanır, aracı kurumun tutarı elle düzeltilebilir.
  function multiply(e: FormEvent<HTMLFormElement>) {
    const name = (e.target as HTMLInputElement).name;
    if (name !== "qty" && name !== "price") return;
    const field = (n: string) => e.currentTarget.elements.namedItem(n) as HTMLInputElement | null,
      read = (n: string) => field(n)?.value.trim().replace(",", ".") ?? "";
    if ([read("qty"), read("price")].every((x) => /^\d+(\.\d+)?$/.test(x)))
      field("amount")!.value = new D(read("qty")).times(read("price")).toDecimalPlaces(2).toFixed();
  }
  function openEntry(entry: Entry | null, start: Partial<Entry> = {}) {
    preview([]);
    warn("");
    edit(false);
    inspectTrade(null);
    propose(null);
    check(false);
    inspectEntry(entry);
    plant(start);
    if (!entry) type(start.kind ?? "Alış");
    dialog.current?.showModal();
  }
  function cancelEntry(e: Entry) {
    run(async () =>
      stage([
        {
          id: crypto.randomUUID(),
          date: today,
          kind: "İptal",
          account: e.account,
          target: "",
          amount: e.amount,
          note: "",
          corrects: e.id,
        },
      ]),
    );
  }
  const describe = (e: Entry) =>
    [
      day(e.date),
      e.kind,
      e.account + (e.target ? " → " + (e.kind.startsWith("Kart") ? cardName(e.target) : e.target) : ""),
      e.symbol,
      e.qty && e.qty.replace(".", ",") + " adet",
      amount(e.amount),
      e.tradeFx && `TL kuru ${amount(e.tradeFx)} · ${e.fxSource}`,
      e.received && `alınan ${amount(e.received)} · kur ${amount(e.rate!)} · komisyon ${amount(e.fee!)}`,
      e.note,
    ]
      .filter(Boolean)
      .join(" · ");
  async function commit() {
    const next = fix ? amend(book!, fix) : append(book!, queue);
    if (onSave) await onSave(next, fix ?? undefined);
    else if (handle.current) {
      const h = handle.current,
        w = await h.createWritable();
      if (
        JSON.stringify(JSON.parse(await (await h.getFile()).text())) !==
        JSON.stringify(pack(book!, expenses))
      ) {
        await w.abort();
        throw Error("Dosya değişti. Yeniden açın.");
      }
      await w.write(JSON.stringify(pack(next, expenses)));
      await w.close();
    } else save("portfolio.json", JSON.stringify(pack(next, expenses)));
    set(next);
    turn(fix || queue.every((e) => e.kind === "Alış" || e.kind === "Satış") && !queue[0]?.corrects ? "orders" : "records");
    preview([]);
    inspectEntry(null);
    inspectTrade(null);
    propose(null);
    edit(false);
    dialog.current?.close();
    nav("islemler");
  }
  const trading = kind === "Alış" || kind === "Satış";
  return (
    <div className="app">
      <header className="top">
        <div className="inner">
          <a className="brand" href="#genel-bakis" onClick={() => nav("genel-bakis")}>
            <Brand />
          </a>
          <nav aria-label="Bölümler">{tabs.map(([slug, name, icon]) => link(slug, name, icon))}</nav>
          <div className="tools">
            <button className="icon" aria-pressed={mask} onClick={() => hide(!mask)} aria-label={mask ? "Tutarları göster" : "Tutarları gizle"} title={mask ? "Tutarları göster" : "Tutarları gizle"}>
              <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true">
                <path d={"M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6" + (mask ? " M4 4l16 16" : "")} />
              </svg>
            </button>
            <div className="menu" ref={menuBox}>
              <button
                className="icon"
                aria-label="Menü"
                aria-expanded={menu}
                onClick={() => expand(!menu)}
              >
                <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M4 6h16M4 12h16M4 18h16" />
                </svg>
              </button>
              {menu && (
                <div className="sheet">
                  {link("mutabakat", "Mutabakat", "M3 12l6 6L21 6")}
                  {link("ayarlar", "Ayarlar", "M3 7h6m4 0h8M3 17h11m4 0h3M9 4h4v6H9zM14 14h4v6h-4z")}
                  <hr />
                  <button role="switch" aria-checked={dark} onClick={toggleTheme}>
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 15A9 9 0 0 1 9 4a9 9 0 1 0 11 11Z" /></svg>
                    Koyu tema <i className="switch" />
                  </button>
                  <hr />
                  <button onClick={() => (logout ? logout() : location.reload())}>
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3" /></svg>
                    Kilitle
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>
      <main>
        <div className="title">
          <h1>{pages[page]}</h1>
          {onPrices && (
            <button
              className={"live" + (priceError ? " off" : "")}
              onClick={() => loadPrices(true)}
              aria-label="Fiyatları yenile"
              aria-busy={fetching}
              title="Ekran açıkken 30 saniyede bir kontrol edilir. Saat son başarılı sorguyu gösterir. Bütün kaynakları hemen yenilemek için tıkla."
            >
              <i className="pulse" />
              {fetching ? "Güncelleniyor…" : priceError ? "Son kayıt" : updated ? "Kontrol · " + clock(updated, true) : "Güncelleniyor…"}
            </button>
          )}
          <button disabled={mask} className="primary" onClick={() => openEntry(null, page === "harcamalar" ? { kind: "Harcama", account: s.accounts.find((a) => a.ccy === "TRY")?.name } : {})}>
            ＋ {page === "harcamalar" ? "Harcama ekle" : "İşlem ekle"}
          </button>
        </div>
        {group && <div className="sub">{group.map((slug) => link(slug, pages[slug]))}</div>}
        <article key={page}>
          {error && !dialog.current?.open && <p className="loss">{error}</p>}
          {priceError && (
            <p className="loss" role="alert">
              {priceError}
            </p>
          )}
          {page === "genel-bakis" && <Overview v={view} />}
          {page === "islemler" && (
            <>
              <Segments
                label="Kayıt türü"
                value={list}
                onChange={turn}
                options={[
                  ["orders", "Alım satım"],
                  ["records", `Eklenen hareketler (${book.events.length})`],
                ]}
              />
              {list === "orders" ? <Orders v={view} /> : <Records v={view} pick={view.openEntry} />}
            </>
          )}
          {page === "gelisim" && <Growth v={view} />}
          {page === "analiz" && <Analysis v={view} />}
          {page === "varlik" &&
            shown &&
            (shown.group === "Döviz" || shown.group === "Nema" ? (
              <CashAsset v={view} t={shown} key={shown.key} />
            ) : (
              <Asset v={view} t={shown} key={shown.key} />
            ))}
          {page === "hesaplar" && <Accounts v={view} />}
          {page === "gelirler" && <Income v={view} />}
          {page === "harcamalar" && <Spending v={view} />}
          {page === "borclar" && <Debts v={view} />}
          {page === "mutabakat" && (
            <Checks v={view} masked={mask} load={(f) => run(async () => stage(await parseCsv(await f.text())))} />
          )}
          {page === "ayarlar" && <Settings dark={dark} toggleTheme={toggleTheme} v={view} online={!!onSave} logout={logout} />}
        </article>
        <dialog
          ref={dialog}
          onClose={() => {
            preview([]);
            inspectEntry(null);
            inspectTrade(null);
            propose(null);
            edit(false);
            warn("");
          }}
        >
          <div className="row">
            <h3>
              {queue.length || amended
                ? "Kaydı doğrula"
                : trade
                  ? editing
                    ? "İşlemi düzelt"
                    : "İşlem ayrıntısı"
                : !chosen
                  ? "İşlem ekle"
                  : editing
                    ? "Hareketi düzelt"
                    : "Hareket ayrıntısı"}
            </h3>
            <button onClick={() => dialog.current?.close()}>Kapat</button>
          </div>
          {trade && fix && amended ? (
            <>
              <p>
                {trade[6]} · {trade[7]} · {trade[4]}
              </p>
              <dl className="changes">
                {fixRows(amended.trades.find((t) => t[0] === fix.seq)!, effect!.rates.get(fix.seq)).map(([name, after, tl], i) => {
                  const before = fixRows(trade)[i][1];
                  return (
                    before !== after && (
                      <div key={name}>
                        <dt>{name}</dt>
                        <dd>
                          <s>{before}</s> → <b>{after}</b>
                          <Lira of={tl ?? null} past />
                        </dd>
                      </div>
                    )
                  );
                })}
                <div>
                  <dt>Toplam kâr / zarar</dt>
                  <dd>
                    {fmt(result(whole))} → <b>{fmt(result(effect!))}</b>
                  </dd>
                </div>
              </dl>
              <p>
                {onSave ? "Eski kayıt silinmez, denetim izinde kalır." : "Eski değerler yeni dosyada yer almaz, önceki dosyanı sakla."} Hesap
                bakiyelerin değişmez.
              </p>
              <button disabled={busy} className="primary" onClick={() => run(commit)}>
                {onSave || handle.current ? "Onayla ve kaydet" : "Onayla ve güncel dosyayı indir"}
              </button>{" "}
              <button disabled={busy} onClick={() => check(false)}>
                Geri dön
              </button>
            </>
          ) : trade && !editing ? (
            <>
              <p>
                {trade[6]} · {trade[7]} · {trade[4]}
              </p>
              <dl className="changes">
                {fixRows(trade, perf.rates.get(trade[0]!)).map(([name, value, tl]) => (
                  <div key={name}>
                    <dt>{name}</dt>
                    <dd>
                      {currency === "TRY" && tl ? <>{tl}<small className="lira">{value}</small></> :
                        <>{value}<Lira of={tl ?? null} past /></>}
                    </dd>
                  </div>
                ))}
                {filled(trade) !== trade && (
                  <div>
                    <dt>Gerçekleşme</dt>
                    <dd>{day(filled(trade)[1]) + " " + filled(trade)[2]} · piyasa açılışı</dd>
                  </div>
                )}
              </dl>
              <button className="primary" onClick={() => edit(true)}>
                Düzelt
              </button>{" "}
              <button onClick={() => showTrade(trade)}>Varlığı aç</button>
            </>
          ) : trade ? (
            <form onSubmit={submitFix} onInput={multiply}>
              <div className="two">
                <label>
                  Tarih
                  <input name="date" type="date" defaultValue={(fix ?? fixOf(trade)).date} max={history[0]!} required />
                </label>
                <label>
                  Saat
                  <input name="time" defaultValue={(fix ?? fixOf(trade)).time} placeholder="14:21" />
                </label>
              </div>
              <div className="two">
                <label>
                  Adet
                  <input required name="qty" inputMode="decimal" defaultValue={(fix ?? fixOf(trade)).qty} />
                </label>
                <label>
                  Birim fiyat
                  <input required name="price" inputMode="decimal" defaultValue={(fix ?? fixOf(trade)).price} />
                </label>
              </div>
              <label>
                Brüt tutar ({trade[8]})
                <input required name="amount" inputMode="decimal" defaultValue={(fix ?? fixOf(trade)).gross} />
              </label>
              <div className="two">
                <label>
                  Komisyon
                  <input required name="fee" inputMode="decimal" defaultValue={(fix ?? fixOf(trade)).fee} />
                </label>
                <label>
                  Stopaj
                  <input name="tax" inputMode="decimal" defaultValue={(fix ?? fixOf(trade)).tax} placeholder="Boşsa bilinmiyor" />
                </label>
              </div>
              <label>
                Açıklama
                <input name="note" maxLength={500} defaultValue={(fix ?? fixOf(trade)).note} />
              </label>
              <button className="primary" disabled={busy}>
                Önizle →
              </button>
            </form>
          ) : previewBook ? (
            <>
              <p>
                {queue.length} hareket · Yeni toplam servet {fmt(previewWorth)} · Şu an {fmt(worth.at(-1)!.value)}
              </p>
              {previewBook.accounts.map((a, i) => {
                const old = s.accounts[i];
                return a.free.eq(old.free) && a.pending.eq(old.pending) ? null : (
                  <section key={a.name}>
                    <b>{a.name}</b>
                    <p>Çekilebilir: {fmt(old.free, a.ccy)} → {fmt(a.free, a.ccy)}</p>
                    <p>Alım gücü: {fmt(buyingPower(old), a.ccy)} → {fmt(buyingPower(a), a.ccy)}</p>
                    <p>Takasta: {fmt(old.pending, a.ccy)} → {fmt(a.pending, a.ccy)}</p>
                  </section>
                );
              })}
              {doubts(book, queue, []).map((message, i) => <p key={i} role="alert">{message}</p>)}
              {chosen && <p>Eski kayıt: {describe(chosen)}</p>}
              {queue.map((e) => (
                <p key={e.id}>
                  {e.kind === "İptal"
                    ? "Bu kayıt iptal edilecek. Defterde iptal edildi olarak görünmeye devam eder."
                    : (chosen ? "Yeni kayıt: " : "") + describe(e)}
                </p>
              ))}
              <button
                disabled={busy}
                className="primary"
                onClick={() => run(commit)}
              >
                {onSave || handle.current
                  ? "Onayla ve kaydet"
                  : "Onayla ve güncel dosyayı indir"}
              </button>
            </>
          ) : chosen && !editing ? (
            <>
              <p>{describe(chosen)}</p>
              <p>Durum: {s.status.get(chosen.id)}</p>
              {["Geçerli", "İptal edildi"].includes(
                s.status.get(chosen.id)!,
              ) && (
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() => {
                    warn("");
                    type(chosen.kind);
                    edit(true);
                  }}
                >
                  {s.status.get(chosen.id) === "Geçerli"
                    ? "Düzelt"
                    : "Düzeltip geri getir"}
                </button>
              )}{" "}
              {s.status.get(chosen.id) === "Geçerli" && (
                <button disabled={busy} onClick={() => cancelEntry(chosen)}>
                  İptal et
                </button>
              )}
            </>
          ) : (
            <form onSubmit={submit} onInput={multiply} key={chosen?.id ?? "yeni" + (seed.symbol ?? "") + (seed.kind ?? "") + (seed.target ?? "") + (seed.amount ?? "")}>
              <label>
                Tür
                <select
                  value={kind}
                  onChange={(e) => type(e.target.value as Entry["kind"])}
                >
                  {kinds.filter((k) => k !== "İptal").map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
              </label>
              <label>
                Tarih
                <input
                  name="date"
                  type="date"
                  defaultValue={chosen?.date ?? today}
                  min={backdated(kind) ? undefined : chosen ? history[0]! : date}
                  max={today}
                  required
                />
              </label>
              <label>
                {kind === "Harcama" ? "Ödeme kaynağı" : "Hesap"}
                <select name="account" defaultValue={chosen?.account ?? seed.account}>
                  {s.accounts.map((a) => (
                    <option key={a.name}>{a.name}</option>
                  ))}
                  {kind === "Harcama" && <option>{cashSource}</option>}
                </select>
                {kind === "Harcama" && <small>Nakit yalnızca harcamalara eklenir. Bakiyeler ve servet değişmez.</small>}
              </label>
              {(kind === "Transfer" || kind === "Döviz Alım/Satım" || kind.startsWith("Kart")) && (
                <label>
                  Hedef
                  <select
                    key={kind}
                    name="target"
                    defaultValue={chosen?.target ?? seed.target}
                  >
                    {(kind === "Transfer" || kind === "Döviz Alım/Satım"
                      ? s.accounts.map((a) => a.name)
                      : [
                          ...new Set([
                            "KartA",
                            "KartB",
                            ...(chosen?.kind.startsWith("Kart")
                              ? [chosen.target]
                              : []),
                          ]),
                        ]
                    ).map((n) => (
                      <option key={n} value={n}>{kind.startsWith("Kart") ? cardName(n) : n}</option>
                    ))}
                  </select>
                </label>
              )}
              {kind === "Kuruş farkı" && (
                <label>
                  Mutabakat yönü
                  <select name="target" required defaultValue={chosen?.kind === kind ? chosen.target : ""}>
                    <option value="">Yön seçin</option>
                    <option>Artış</option>
                    <option>Azalış</option>
                  </select>
                  <small>Hesap başına günde bir kez. Yalnızca serbest bakiye değişir. Açıklamaya gerekçeyi yazın.</small>
                </label>
              )}
              {kind === "Harcama" && (
                <label>
                  Kategori
                  <select name="target" defaultValue={(chosen?.kind === "Harcama" && chosen.target) || "Diğer"}>
                    {[...new Set([...spendingKinds, ...(chosen?.kind === "Harcama" && chosen.target ? [chosen.target] : [])])].map((n) => (
                      <option key={n}>{n}</option>
                    ))}
                  </select>
                </label>
              )}
              {kind === "Nema" && (
                <p className="note">
                  {day(history[0])} öncesindeki nema bakiyende zaten var. Yalnız gelir listesine eklenir.
                </p>
              )}
              {kind === "Emanet" && (
                <p className="note">
                  Borç paranın hangi varlıkta durduğunu gösterir. Alım tarihini yaz. Bakiyen değişmez, anaparayı aşan kâr
                  senin, zarar emanet sahibinin olur.
                </p>
              )}
              {(trading || kind === "Fiyat" || kind === "Emanet") && (
                <label>
                  Sembol
                  <input
                    required
                    name="symbol"
                    placeholder="Büyük harfle"
                    list="semboller"
                    autoCapitalize="characters"
                    defaultValue={chosen?.symbol ?? seed.symbol}
                  />
                  <datalist id="semboller">
                    {symbols.map((x) => (
                      <option key={x} value={x} />
                    ))}
                  </datalist>
                </label>
              )}
              {trading && (
                <div className="two">
                  <label>
                    Adet
                    <input required name="qty" inputMode="decimal" defaultValue={chosen?.qty} />
                  </label>
                  <label>
                    Birim fiyat
                    <input name="price" inputMode="decimal" placeholder="Tutarı hesaplar" />
                  </label>
                </div>
              )}
              <label>
                {trading
                  ? "Brüt tutar"
                  : kind === "Fiyat"
                    ? "Birim fiyat (TL)"
                    : kind === "Kur"
                      ? "1 döviz birimi (TL)"
                      : kind === "Döviz Alım/Satım" ? "Satılan tutar" : "Tutar"}
                <input
                  required
                  name="amount"
                  key={kind === "Kuruş farkı" ? "fixed" : "editable"}
                  readOnly={kind === "Kuruş farkı"}
                  defaultValue={kind === "Kuruş farkı" ? "0.01" : chosen?.amount ?? seed.amount}
                  placeholder="0.00"
                  inputMode="decimal"
                />
              </label>
              {kind === "Döviz Alım/Satım" && (
                <>
                  <label>Alınan tutar<input required inputMode="decimal" name="received" defaultValue={chosen?.received} /></label>
                  <label>İşlem kuru<input required inputMode="decimal" name="rate" defaultValue={chosen?.rate} /></label>
                  <label>Komisyon (kaynak para birimi)<input required inputMode="decimal" name="fee" defaultValue={chosen?.fee} placeholder="Yoksa 0" /></label>
                  <p className="note">Kuru 1 dövizin TL karşılığı olarak gir. Çapraz kurda 1 hedef birimin kaynak para karşılığını yaz. Satılan tutara komisyonu ekleme.</p>
                </>
              )}
              {trading && (
                <>
                  <label>
                    Komisyon
                    <input required name="fee" defaultValue={chosen?.fee} />
                  </label>
                  {kind === "Satış" && (method === "Lot" || chosen?.lot) && (
                    <label>
                      Alış sıra numarası
                      <input
                        name="lot"
                        required={method === "Lot"}
                        defaultValue={chosen?.lot}
                      />
                    </label>
                  )}
                </>
              )}
              {(trading || kind === "Fiyat") && (
                <label>
                  {trading
                    ? "Gerçekleşen stopaj"
                    : "Toplam olası stopaj (isteğe bağlı)"}
                  <input
                    required={trading}
                    name="tax"
                    defaultValue={chosen?.tax}
                  />
                </label>
              )}
              {!undated(kind) && !["Fiyat", "Kur"].includes(kind) && (
                <label>
                  Saat (isteğe bağlı, Aracı A neması için)
                  <input name="time" type="time" defaultValue={chosen?.note.match(stamp)?.[1]} />
                </label>
              )}
              <label>
                Açıklama
                <input
                  name="note"
                  required={kind === "Kuruş farkı"}
                  minLength={kind === "Kuruş farkı" ? 8 : undefined}
                  maxLength={140}
                  defaultValue={undated(kind) ? chosen?.note : chosen?.note.replace(stamp, "")}
                />
              </label>
              <button className="primary" disabled={busy}>
                Önizle →
              </button>
            </form>
          )}
          {error && <p className="loss">{error}</p>}
        </dialog>
      </main>
    </div>
  );
}

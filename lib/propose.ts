// Asistanların sohbetten gönderdiği kaydı denetler. Yazma yapmaz: kaydedilecek satırları ve etkisini döndürür.
import { buyingPower, cashSource, lockTrade, tradeQuote, type Archive, type Bars, num, performance, replay, requireOk, resolve, spendingKinds, type Book, type Entry, type Price, type Row } from "./engine";
import { amend, append, canonical, fixOf } from "./journal";

type Fields = Record<string, string>;
export type Proposal = { entries: Entry[]; fix: (Record<string, string | null> & { seq: string }) | null; summary: Summary };
export type Summary = {
  kayitlar: string[];
  hesaplar: { hesap: string; once: string; sonra: string; takasta_once: string; takasta_sonra: string; alim_gucu_once: string; alim_gucu_sonra: string }[];
  adetler: { sembol: string; kurum: string; once: string; sonra: string }[];
  uyarilar: string[];
};
const trading = ["Alış", "Satış"];
// Kredi kartı harcaması ekstreyle gelir, fiyat ve kur kaynaklardan alınır. Bunlar bu yoldan girilmez.
const allowed: Record<string, string[]> = {
  Maaş: [], "Masraf İadesi": [], Nema: [], "Borç iadesi": [], Takas: [],
  "Kuruş farkı": ["target", "note"],
  "Döviz Alım/Satım": ["target", "received", "rate", "fee"],
  Harcama: ["target"], Transfer: ["target"], "Kart ödemesi": ["target"], Emanet: ["symbol"],
  Alış: ["symbol", "qty", "fee", "tax"], Satış: ["symbol", "qty", "fee", "tax"],
};
const cards = ["KartA", "KartB"];
const common = ["kind", "date", "account", "amount", "note", "time", "corrects"];

function fields(x: unknown): Fields {
  requireOk(x && typeof x === "object" && !Array.isArray(x), "Kayıt biçimi geçersiz");
  for (const [k, v] of Object.entries(x as object))
    requireOk(typeof v === "string", `${k} tırnak içinde metin olarak yazılmalı`);
  return x as Fields;
}
function entry(x: unknown, id: string, book: Book): Entry {
  // Boş bırakılan alan yazılmamış sayılır.
  const f: Fields = Object.fromEntries(Object.entries(fields(x)).filter(([, v]) => v.trim()));
  if (f.kind === "İptal") {
    const extra = Object.keys(f).find((k) => !["kind", "corrects", "date", "note"].includes(k));
    requireOk(!extra, "İptalde kullanılmayan alan: " + extra);
    const old = book.events.find((e) => e.id === f.corrects);
    requireOk(old, "İptal edilecek hareket bulunamadı");
    requireOk(f.date, "date eksik");
    return { id, date: f.date, kind: "İptal", account: old.account, target: "", amount: old.amount, note: f.note ?? "", corrects: old.id };
  }
  const own = Object.hasOwn(allowed, f.kind ?? "") ? allowed[f.kind] : null;
  requireOk(
    own,
    f.kind === "Kart harcaması" ? "Kredi kartı harcaması ekstreyle eklenir, ayrıca girilmez" : "Bu tür bu yoldan eklenemez: " + f.kind,
  );
  const extra = Object.keys(f).find((k) => ![...common, ...own].includes(k));
  requireOk(!extra, `${f.kind} kaydında kullanılmayan alan: ${extra}`);
  for (const k of ["date", "account", "amount", ...own]) requireOk(f[k]?.trim(), k + " eksik, kullanıcıya sor");
  if (f.kind === "Harcama") requireOk(spendingKinds.includes(f.target), "Kategori geçersiz. Seçenekler: " + spendingKinds.join(", "));
  if (f.kind === "Kart ödemesi") requireOk(cards.includes(f.target), "Kart KartA veya KartB olmalı");
  requireOk(!f.time || /^([01]\d|2[0-3]):[0-5]\d$/.test(f.time), "Saat 14:21 biçiminde olmalı");
  requireOk(
    (f.kind === "Harcama" && f.account === cashSource) || book.cash.some((r) => r[0] === f.account),
    "Hesap bulunamadı. Hesaplar: " + book.cash.map((r) => r[0]).join(", "),
  );
  const { time, ...rest } = f;
  return { ...rest, id, target: f.target ?? "", note: [time, f.note?.trim()].filter(Boolean).join(" ") } as Entry;
}
const describe = (e: Entry, ccy: string) =>
  [e.date, (e.corrects && e.kind !== "İptal" ? "Düzeltme: " : "") + e.kind, e.symbol && (e.qty ? e.qty + " " : "") + e.symbol, `${e.amount} ${ccy}`,
    e.tradeFx && "TL kuru " + e.tradeFx + " · " + e.fxSource,
    e.received && "alınan " + e.received + " (" + e.target + ")", e.rate && "kur " + e.rate,
    e.fee && "komisyon " + e.fee, e.tax && "stopaj " + e.tax, e.account + (e.target ? " → " + e.target : ""), e.note].filter(Boolean).join(" · ");

function compare(was: Book, is: Book): Pick<Summary, "hesaplar" | "adetler"> {
  const [a, b] = [replay(was), replay(is)];
  // Site açılışta getiriyi performance() ile hesaplar. Bu adımda hata veren kayıt deftere girmez.
  const last = [...b.trades.map((t) => t[1]!), ...is.events.map((e) => e.date)].sort().at(-1);
  if (last && b.trades.length) performance({ trades: b.trades, entries: is.events }, [], { prices: [], fx: [] }, [], last);
  const
    qty = (s: typeof a, symbol: string, bank: string) => s.marks.find((m) => m.symbol === symbol && m.bank === bank)?.qty.toFixed() ?? "0",
    keys = [...new Set([...a.marks, ...b.marks].map((m) => JSON.stringify([m.symbol, m.bank])))].map((k) => JSON.parse(k) as [string, string]);
  return {
    hesaplar: b.accounts
      .map((x, i) => ({
        hesap: x.name, once: a.accounts[i].free.toFixed(), sonra: x.free.toFixed(),
        takasta_once: a.accounts[i].pending.toFixed(), takasta_sonra: x.pending.toFixed(),
        alim_gucu_once: buyingPower(a.accounts[i]).toFixed(), alim_gucu_sonra: buyingPower(x).toFixed(),
      }))
      .filter((x) => x.once !== x.sonra || x.takasta_once !== x.takasta_sonra),
    adetler: keys
      .map(([sembol, kurum]) => ({ sembol, kurum, once: qty(a, sembol, kurum), sonra: qty(b, sembol, kurum) }))
      .filter((x) => x.once !== x.sonra),
  };
}
// Geçerli ama yanlış yazılmış olabilecek kayıtlar. Engellemez, kullanıcıya gösterilir.
export function doubts(book: Book, list: Entry[], prices: Price[]): string[] {
  const out: string[] = [],
    { active } = resolve(book.events, book.history.at(-1)![0]!),
    replaced = new Set(list.map((e) => e.corrects)),
    known = new Set(book.trades.map((t) => t[6]).concat(book.events.map((e) => e.symbol ?? null)));
  const seen = active.map((x) => x.entry).filter((e) => !replaced.has(e.id));
  for (const e of list) {
    if (e.kind === "İptal") continue;
    const bank = book.cash.find((r) => r[0] === e.account)?.[1],
      same = (x: Entry) =>
        x.date === e.date && x.kind === e.kind && x.account === e.account && (x.symbol ?? "") === (e.symbol ?? "") && num(x.amount).eq(num(e.amount));
    if (seen.some(same) || book.trades.some((t) => t[1] === e.date && t[7] === e.kind && t[6] === e.symbol && t[4] === bank && num(t[9]).eq(num(e.qty ?? "0"))))
      out.push(`Aynı gün aynı tutarda kayıt zaten var, iki kez girilmiş olabilir: ${e.kind} ${e.symbol ?? ""} ${e.amount}`);
    seen.push(e);
    if (!trading.includes(e.kind)) continue;
    const ccy = book.cash.find((r) => r[0] === e.account)![2],
      unit = num(e.amount).div(num(e.qty)),
      last = prices.filter((p) => p.symbol === e.symbol && p.currency === ccy && p.date <= e.date).at(-1);
    if (!known.has(e.symbol!)) out.push(`${e.symbol} ilk kez ekleniyor, sembolü kontrol et`);
    if (last && unit.div(num(last.price)).minus(1).abs().gt("0.25"))
      out.push(`${e.symbol} birim fiyatı ${unit.toDecimalPlaces(4).toFixed()} ${ccy}, son bilinen fiyat ${num(last.price).toDecimalPlaces(4).toFixed()} ${ccy} (${last.date}). Tutarı ve adedi kontrol et`);
  }
  return out;
}
// Kapının veri sağlayıcısı yanıt vermediğinde yönetici yalnız kapanmış ham dilimleri iletebilir.
// İşlem eşleştirmesi yine aynı motor tarafından yapılır.
export function suppliedRates(input: unknown): Bars[] {
  if (input === undefined) return [];
  requireOk(Array.isArray(input) && input.length <= 5, "Kur dizisi geçersiz");
  const seen = new Set<string>();
  return input.map((b) => {
    requireOk(b && typeof b.symbol === "string" && /^[A-Z]{3,5}$/.test(b.symbol) && !seen.has(b.symbol) &&
      Array.isArray(b.rows) && b.rows.length > 0 && b.rows.length <= 3200, "Kur serisi geçersiz");
    seen.add(b.symbol);
    let last = 0;
    for (const row of b.rows) {
      requireOk(Array.isArray(row) && row.length === 2 && Number.isSafeInteger(row[0]) && row[0] > last &&
        row[0] % 900 === 0 && row[0] * 1000 <= Date.now() && num(row[1]).gt(0), "Kur dilimi geçersiz");
      last = row[0];
    }
    return { symbol: b.symbol, provider: "Harici", currency: "TRY", rows: b.rows };
  });
}
// request: { entries: [...] } yeni hareket, düzeltme ve iptal; { fix: { seq, ... } } açılıştaki işlemin düzeltilmesi.
export function propose(book: Book, request: unknown, prices: Price[], id: () => string, archive: Archive = { prices: [], fx: [] }): Proposal {
  requireOk(request && typeof request === "object", "İstek biçimi geçersiz");
  const { quotes, ...body } = request as { quotes?: unknown };
  const supplied = suppliedRates(quotes);
  if (supplied.length) {
    archive = { ...archive, rates: [...supplied, ...(archive.rates ?? [])] };
    request = body;
  }
  if (Object.keys(body).length === 1 && (request as { lockRates?: boolean }).lockRates === true) {
    const locks: { seq?: string; event?: string; tradeFx: string; fxSource: string }[] = [],
      kayitlar: string[] = [],
      active = new Set(resolve(book.events, book.history.at(-1)![0]!).active.map((x) => x.entry.id));
    const trades = book.trades.map((t) => {
      if (t[8] === "TRY" || t[17]) return t;
      const quote = tradeQuote(t, archive);
      locks.push({ seq: t[0]!, ...quote });
      kayitlar.push(`#${t[0]} · ${t[1]} ${t[2] ?? ""} · ${t[6]} · ${t[8]} · ${quote.tradeFx} · ${quote.fxSource}`);
      return t.with(17, quote.tradeFx);
    });
    const events = book.events.map((e) => {
      if (e.tradeFx || !active.has(e.id)) return e;
      const next = lockTrade(book, e, archive);
      if (next.tradeFx) {
        locks.push({ event: e.id, tradeFx: next.tradeFx, fxSource: next.fxSource! });
        kayitlar.push(describe(next, book.cash.find((r) => r[0] === e.account)![2]!));
      }
      return next;
    });
    requireOk(locks.length, "Sabitlenecek işlem kuru yok");
    return { entries: [], fix: { seq: "rates", locks: JSON.stringify(locks) },
      summary: { kayitlar, ...compare(book, { ...book, trades, events }), uyarilar: [] } };
  }
  const { entries, fix, ...other } = body as { entries?: unknown; fix?: unknown };
  requireOk(!Object.keys(other).length && !entries !== !fix, "İstekte yalnız entries veya yalnız fix olmalı");
  if (fix) {
    const f = fields(fix),
      old = book.trades.find((t) => t[0] === f.seq);
    requireOk(old, "İşlem bulunamadı");
    const was = fixOf(old),
      extra = Object.keys(f).find((k) => !(k in was));
    requireOk(!extra, "Düzeltmede kullanılmayan alan: " + extra);
    const next = amend(book, { ...was, ...f }),
      t = next.trades.find((x) => x[0] === f.seq)!,
      line = (r: Row) => `${r[1]} · ${r[7]} · ${r[9]} ${r[6]} · brüt ${r[12]} ${r[8]} · komisyon ${r[13]} · stopaj ${r[14] ?? "bilinmiyor"}`;
    return {
      entries: [],
      fix: { seq: f.seq, date: t[1], time: t[2], qty: t[9], price: t[10], gross: t[12], fee: t[13], tax: t[14], net: t[16], status: t[15], note: t[18] },
      summary: { kayitlar: ["Eski: " + line(old), "Yeni: " + line(t)], ...compare(book, next), uyarilar: [] },
    };
  }
  requireOk(Array.isArray(entries) && entries.length > 0 && entries.length <= 50, "Bir seferde 1 ile 50 arasında kayıt gönderilebilir");
  const list = entries.map((x) => lockTrade(book, entry(x, id(), book), archive)),
    next = canonical(append(book, list)),
    added = next.events.slice(book.events.length);
  return {
    entries: added,
    fix: null,
    summary: {
      kayitlar: added.map((e) => describe(e, e.account === cashSource ? "TRY" : book.cash.find((r) => r[0] === e.account)![2]!)),
      ...compare(book, next),
      uyarilar: doubts(book, added, prices),
    },
  };
}

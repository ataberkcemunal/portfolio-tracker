import D from "decimal.js";
import { num, replay, requireOk, type Book, type Entry, type ExpenseEdit, type Row, type SpendingData, type Statement } from "./engine";
const widths = {
  trades: 22,
  marks: 16,
  cash: 10,
  debt: 10,
  flows: 16,
  cards: 9,
  history: 12,
  issues: 3,
  diff: 5,
} as const;
// Veritabanı boş alanı tek biçimde tutar. Değerler değişmez, yalnız gösterim eşitlenir.
// Yedek, defterin yanında ekstreleri ve harcama düzenlemelerini de taşır. Eski yedeklerde bu bölüm yoktur.
export const pack = (book: Book, spending?: SpendingData | null): Book & { spending?: SpendingData } =>
  spending && (spending.statements.length || spending.edits.length) ? { ...book, spending } : book;
export function unpack(text: string): { book: Book; spending: SpendingData } {
  const { spending = { statements: [], edits: [], seen: 0 }, ...book } = JSON.parse(text) as Book & { spending?: SpendingData };
  for (const x of [
    ...spending.statements.flatMap((s: Statement) => [s.debt, ...s.lines.map((l) => l.amount)]),
    ...spending.edits.map((e: ExpenseEdit) => e.amount),
  ])
    requireOk(typeof x === "string" && new D(x).isFinite(), "Ekstre tutarı okunamadı");
  return { book, spending };
}
export function canonical(b: Book): Book {
  const next = { ...b, events: b.events.map(canonicalEntry) };
  for (const key of Object.keys(widths) as (keyof typeof widths)[]) {
    next[key] = b[key].map((row) => {
      requireOk(row.length <= widths[key], "Beklenmeyen sütun: " + key);
      return Array.from({ length: widths[key] }, (_, i) => {
        const v: unknown = row[i];
        return v === undefined || v === "" ? null : typeof v === "number" ? String(v) : v;
      }) as Row;
    });
  }
  return next;
}
function canonicalEntry(e: Entry): Entry {
  const next = { ...e, target: e.target ?? "", note: e.note ?? "" };
  for (const key of ["received", "rate", "symbol", "qty", "fee", "tax", "lot", "corrects"] as const)
    if (!next[key]) delete next[key];
  for (const key of ["amount", "received", "rate", "qty", "fee", "tax", "lot"] as const)
    if (next[key]) next[key] = next[key].replace(/^0+(?=\d)/, "");
  return next;
}
export function append(b: Book, events: Entry[]) {
  const next = { ...b, events: b.events.concat(events) };
  replay(next);
  return next;
}
// Baştan aktarılan bir işlemin ekrandan düzeltilen alanları. Boş stopaj bilinmiyor demektir.
export type Fix = {
  seq: string;
  date: string;
  time: string;
  qty: string;
  price: string;
  gross: string;
  fee: string;
  tax: string;
  note: string;
};
export const fixOf = (t: Row): Fix => ({
  seq: t[0]!,
  date: t[1]!,
  time: t[2] ?? "",
  qty: t[9]!,
  price: t[10] ?? "",
  gross: t[12]!,
  fee: t[13]!,
  tax: t[14] ?? "",
  note: t[18] ?? "",
});
export function amend(b: Book, f: Fix): Book {
  const at = b.trades.findIndex((t) => t[0] === f.seq);
  requireOk(at >= 0, "İşlem bulunamadı");
  const old = b.trades[at],
    was = fixOf(old);
  requireOk(
    Object.keys(was).every((k) => typeof f[k as keyof Fix] === "string"),
    "Düzeltme biçimi geçersiz",
  );
  requireOk(
    /^\d{4}-\d{2}-\d{2}$/.test(f.date) &&
      new Date(f.date + "T00:00:00Z").toJSON()?.startsWith(f.date) &&
      f.date <= b.history.at(-1)![0]!,
    "Tarih geçersiz veya açılış gününden sonra",
  );
  requireOk(
    /^(([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?)?$/.test(f.time),
    "Saat 14:21 biçiminde olmalı",
  );
  requireOk(f.note.length <= 500, "Açıklama 500 karakteri aşıyor");
  // Değeri aynı kalan alan, kaynaktaki yazımıyla korunur.
  const pick = (k: "qty" | "price" | "gross" | "fee" | "tax") =>
    was[k] && num(was[k]).eq(num(f[k])) ? was[k] : num(f[k]).toFixed();
  const qty = pick("qty"),
    price = f.price || was.price ? pick("price") : null,
    gross = pick("gross"),
    fee = pick("fee"),
    tax = f.tax ? pick("tax") : null;
  requireOk(num(qty).gt(0) && num(gross).gt(0), "Adet ve tutar sıfır olamaz");
  const same = gross === was.gross && fee === was.fee && tax === old[14],
    cost = num(fee).plus(tax ?? "0"),
    net = num(gross)[old[7] === "Alış" ? "plus" : "minus"](cost);
  requireOk(!net.isNegative(), "Kesintiler tutarı aşıyor");
  const row = [...old] as Row;
  row[1] = f.date;
  row[2] = f.time || null;
  row[9] = qty;
  row[10] = price;
  row[12] = gross;
  row[13] = fee;
  row[14] = tax;
  row[15] = same ? old[15] : tax === null ? "Eksik" : "Manuel";
  row[16] = same ? old[16] : tax === null ? null : net.toFixed();
  row[18] = f.note.trim() || null;
  requireOk(
    row.some((x, i) => x !== (old[i] ?? null)),
    "Değişiklik yok",
  );
  const next = { ...b, trades: b.trades.with(at, row) };
  try {
    replay(next);
  } catch (e) {
    throw Error(
      "Bu düzeltme defterle uyuşmuyor: " +
        (e instanceof Error ? e.message : "bilinmeyen hata"),
    );
  }
  return next;
}
export function validateChange(previous: Book, next: Book) {
  const { events, ...base } = canonical(next);
  const { events: old, ...root } = canonical(previous);
  const stable = (obj: object) =>
    JSON.stringify(
      obj,
      Object.keys(obj)
        .sort()
        .concat([
          "account",
          "amount",
          "received",
          "rate",
          "tradeFx",
          "fxSource",
          "corrects",
          "date",
          "fee",
          "id",
          "kind",
          "lot",
          "note",
          "qty",
          "symbol",
          "target",
          "tax",
        ]),
    );
  requireOk(
    stable(base) === stable(root) &&
      events.length > old.length &&
      stable({ events: events.slice(0, old.length) }) ===
        stable({ events: old }),
    "Geçmiş değiştirilemez",
  );
  replay(next);
}
export async function parseCsv(data: string) {
  const lines = data
    .replace(/^\uFEFF/, "")
    .trim()
    .split(/\r?\n/);
  const header = "date;kind;account;target;amount;note;symbol;qty;fee;tax";
  requireOk(
    lines.shift() === header && lines.length > 0 && lines.length <= 500,
    "CSV başlığı veya satır sayısı geçersiz",
  );
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(lines.join("\n")),
  );
  const hash = Array.from(new Uint8Array(bytes), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
  return lines.map((line, i) => {
    const parts = line.split(";");
    requireOk(parts.length === 10, "Sütun sayısı hatalı");
    const [date, kind, account, target, amount, note, symbol, qty, fee, tax] =
      parts;
    return {
      date,
      kind,
      account,
      target,
      amount,
      note,
      symbol,
      qty,
      fee,
      tax,
      id: hash + "-" + i,
    } as Entry;
  });
}
export function csv(rows: string[][]) {
  return (
    "\uFEFF" +
    rows
      .map((row) =>
        row
          .map(
            (v) =>
              '"' +
              (/^[=+@\t\r-]/.test(v) && !/^-[0-9.,]+$/.test(v) ? "'" : "") +
              v.replaceAll('"', '""') +
              '"',
          )
          .join(";"),
      )
      .join("\r\n")
  );
}

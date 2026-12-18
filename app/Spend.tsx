"use client";
import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { bills, cardName, expenseOrder, expenseSummary, expenseTotal, spending, spendingKinds, type Expense } from "../lib/engine";
import type { View } from "./Invest";
import { day, fmt, percent, Segments, signed, Table } from "./ui";

// Renk kategoriye bağlıdır, sıralama değişince değişmez. Ad her zaman yanında yazar.
const colors: Record<string, string> = {
  Market: "#2f9a58",
  "Yemek / Restoran": "#e0533f",
  "Kahve / Kafe": "#c07a2c",
  "Sigara / Tütün": "#8b7565",
  Ulaşım: "#2f86dc",
  Alışveriş: "#7a5ce6",
  "Dijital hizmetler": "#12a0ad",
  Fatura: "#d0a215",
  "Eczane / Sağlık": "#6f9c24",
  "Kişisel bakım": "#d95a98",
  Eğlence: "#ad52cf",
  "Kart aidatı": "#7c8896",
  İndirim: "#3fae8f",
};
const paint = (name: string) => ({ "--tint": colors[name] ?? "#9aa4b2" }) as CSSProperties;
const order = (name: string) => {
  const i = spendingKinds.indexOf(name);
  return i < 0 ? spendingKinds.length : i;
};

const monthName = (m: string) => new Date(m + "-01T12:00:00Z").toLocaleDateString("tr-TR", {
  month: "long", year: "numeric", timeZone: "Europe/Istanbul",
});
const clockPrefix = /^((?:[01]\d|2[0-3]):[0-5]\d)(?:\s+|$)/;

export function Spending({ v }: { v: View }) {
  const [basis, setBasis] = useState<"payment" | "transaction">("payment"),
    [bill, showBill] = useState<string | null>(null),
    [multi, setMulti] = useState(false),
    today = v.perf.days.at(-1)!,
    { months, average, pending, pendingTotal } = spending(v.s, v.book.cards, v.market?.archive, today, v.spending, basis),
    due = bills(v.spending?.statements ?? [], v.s.entries),
    last = months.findLast((m) => m.month <= today.slice(0, 7) && m.items.length)?.month ?? months.at(-1)!.month,
    [chosen, choose] = useState<string[] | "all" | null>(null),
    [categories, filter] = useState<string[]>([]),
    [edited, edit] = useState<Expense | null>(null);
  const selected = chosen === "all" ? months : months.filter((m) => (chosen ?? [last]).includes(m.month)),
    active = selected.length ? selected : months.filter((m) => m.month === last),
    month = active.at(-1)!.month,
    single = active.length === 1,
    title = chosen === "all" ? "Tüm aylar" : single ? monthName(month) : active.length + " ay",
    now = expenseSummary(active.flatMap((m) => m.items)),
    before = single ? months[months.indexOf(active[0]) - 1] : undefined,
    partial = single && month === today.slice(0, 7),
    comparison = partial ? before?.throughDay : before?.total,
    current = partial ? active[0].throughDay : now.total,
    statement = due.find((x) => x.id === bill),
    matches = (x: Expense) => !categories.length || categories.includes(x.category),
    list = now.items.filter(matches);
  const toggle = (xs: string[], value: string) => xs.includes(value) ? xs.filter((x) => x !== value) : [...xs, value];
  function selectMonth(value: string, multiple = multi) {
    const next = multiple ? toggle(active.map((m) => m.month), value) : [value];
    choose(next.length ? next : null);
    if (!multiple) filter([]);
  }
  const value = (m: (typeof months)[number]) => expenseTotal(m.items.filter(matches)),
    // İndirim ve iade çubuğu büyütmez, toplamdan düşer.
    parts = (m: (typeof months)[number]) =>
      m.categories
        .filter((c) => c.total?.gt(0) && (!categories.length || categories.includes(c.name)))
        .sort((a, b) => order(a.name) - order(b.name)),
    height = (m: (typeof months)[number]) => parts(m).reduce((x, c) => x + c.total!.toNumber(), 0),
    shown = months,
    top = Math.max(1, ...shown.map(height)),
    widest = Math.max(1, ...now.categories.map((c) => c.total?.toNumber() ?? 0));
  const bars = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const strip = bars.current, selected = strip?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!strip || !selected) return;
    const rect = selected.getBoundingClientRect(), area = strip.getBoundingClientRect();
    if (rect.right > area.right) strip.scrollLeft += rect.right - area.right;
    else if (rect.left < area.left) strip.scrollLeft -= area.left - rect.left;
  }, [month, basis]);
  return (
    <>
      <section className="hero" id="harcama">
        <Segments label="Harcama dönemi" value={basis}
          options={[["payment", "Ödeme ayı"], ["transaction", "İşlem ayı"]]}
          onChange={(next) => { setBasis(next); choose(null); filter([]); setMulti(false); }} />
        <div className="headline">
          <div className="sum">
            <small>
              {title} {basis === "payment" ? "ödeme yükün" : "harcaman"}{partial ? " · ay bitmedi" : ""}
            </small>
            <strong>{now.items.length ? fmt(now.total) : "Kayıt yok"}</strong>
            <small>
              {before?.items.length && current && comparison
                ? (partial ? "Ayın ilk " + Number(today.slice(8)) + " günü · " : "") +
                  monthName(before.month) + " ayına göre " + signed(current.minus(comparison))
                : single ? "Karşılaştırılabilir dönem yok" : "Seçili dönem toplamı"}
              {average && ` · Aylık ortalaman ${fmt(average)}`}
            </small>
          </div>
        </div>
        <small className="slice-info" aria-live="polite">{basis === "payment"
          ? "Kartlar son ödeme tarihine, nakit harcamalar işlem tarihine göre."
          : "Kart ve nakit işlemleri alışveriş tarihine, taksitler kesim ayına göre."}</small>
        <div className="tools period-tools">
          <button aria-pressed={multi} onClick={() => setMulti(!multi)}>Çoklu seçim</button>
          <button aria-pressed={chosen === "all"} onClick={() => {
            choose(chosen === "all" ? null : "all"); filter([]); setMulti(false);
          }}>Tüm aylar</button>
        </div>
        <div ref={bars} className="columns months" role="group" aria-label="Aylara göre harcama">
          {shown.map((m) => (
            <button key={m.month} aria-pressed={active.includes(m)} onClick={() => selectMonth(m.month)}>
              <b>{m.items.length ? fmt(value(m), "TRY", 0) : "—"}</b>
              <span className="pillar">
                <span style={{ height: (100 * height(m)) / top + "%" }}>
                  {parts(m).map((c) => (
                    <i key={c.name} style={{ ...paint(c.name), flexGrow: c.total!.toNumber() }} />
                  ))}
                </span>
              </span>
              <small>{monthName(m.month)}</small>
            </button>
          ))}
        </div>
        <p className="note">
          {categories.length > 0 && `Grafik seçili kategorileri gösteriyor. `}
          Kart ödemesi ikinci kez sayılmaz.
          {now.items.some((x) => !x.date) && " Tarihsiz toplu kayıtlar kendi ayında gösterilir."}
          {active.filter((m) => !m.loans.isZero()).map((m) => ` ${monthName(m.month)} nakit avans anaparası (${fmt(m.loans)}) da sayılmadı.`)}
        </p>
        {!v.spending && <p className="loss">Kart ekstreleri ve düzenlemelerin okunamadı. Harcamalar eksik olabilir.</p>}
      </section>
      {pending.length > 0 && <section>
        <h3>Ekstreyle eşleştirilmemiş kart harcamaları · {fmt(pendingTotal)}</h3>
        <p className="note">Tahmini tutar. Vade doğrulanana kadar ödeme toplamına eklenmez.</p>
        {pending.map((x) => <div className="row" key={x.entry!.id}>
          <button className="link" onClick={() => v.openEntry(x.entry!)}>{day(x.date)} · {cardName(x.from)} · {x.name.replace(clockPrefix, "")}</button>
          <b>{fmt(x.amount)}</b>
        </div>)}
      </section>}
      {due.length > 0 && (
        <section id="ekstreler">
          <h3>Son ekstreler</h3>
          <ul className="bills">
            {due.map((x) => (
              <li key={cardName(x.card)}>
                <button className="bill-open" aria-expanded={bill === x.id}
                  onClick={() => showBill(bill === x.id ? null : x.id)}>
                  <span><b>{cardName(x.card)}</b><small>{day(x.closes)} kesimli · {x.lines.length} işlem</small></span>
                  <span><b>{x.left.isZero() ? "Ödendi" : fmt(x.left)}</b>
                    <small>{x.left.isZero() ? fmt(x.debt) : "Son ödeme " + day(x.due)}</small></span>
                  <span aria-hidden="true">{bill === x.id ? "⌃" : "⌄"}</span>
                </button>
                {!x.left.isZero() && (
                  <button
                    onClick={() =>
                      v.add({
                        kind: "Kart ödemesi",
                        target: x.card,
                        amount: x.left.toFixed(2),
                        account: v.s.accounts.find((a) => a.ccy === "TRY")?.name,
                      })
                    }
                  >
                    Ödedim
                  </button>
                )}
              </li>
            ))}
          </ul>
          {statement && <div className="statement">
            <h3>{cardName(statement.card)} · Orijinal ekstre · {fmt(statement.debt)}</h3>
            <Table key={statement.id} head="İşlem|Tarih|Kategori|Tutar" rows={statement.lines.map((l) => [
              l.name + (l.installment ? " · taksit " + l.installment : ""), day(l.date),
              l.financing ? "Finansman anaparası" : l.category, fmt(l.amount),
            ])} />
          </div>}
          <p className="note">Ekstre borcu servetinden düşülmez. “Ödedim” deyip kaydettiğinde para seçtiğin hesaptan düşer.</p>
        </section>
      )}
      <section>
        <div className="row">
          <h3>Kategoriler · {title}</h3>
          {categories.length > 0 && <button onClick={() => filter([])}>Tümünü göster</button>}
        </div>
        {now.categories.length ? (
          <ul className="cats">
            {now.categories.map((c) => (
              <li key={c.name} style={paint(c.name)}>
                <button aria-pressed={categories.includes(c.name)} onClick={() => filter(toggle(categories, c.name))}>
                  <span>
                    <i className="dot" />
                    {c.name}
                  </span>
                  <span className="meter" aria-hidden="true">
                    <span style={{ width: (100 * Math.max(0, c.total?.toNumber() ?? 0)) / widest + "%" }} />
                  </span>
                  <b>{fmt(c.total)}</b>
                  <small>{c.share ? percent(c.share).replace("+", "") : ""}</small>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="empty">Bu ayda kayıtlı harcama yok.</p>
        )}
      </section>
      <Table
        head="Harcama|İşlem tarihi|Kategori|Nereden|Tutar"
        initialSort={-5}
        descending={[2, 3, 4]}
        visible={(indices, column, direction) => {
          const rows = indices.map((i) => list[i]),
            key = column === 2 ? "category" : column === 3 ? "from" : column === 4 ? "amount" : null,
            compare = key && expenseOrder(rows, key, direction);
          return {
            summary: <> · Toplam <b>{fmt(expenseTotal(rows))}</b></>,
            compare: compare ? (a, b) => compare(list[a], list[b]) : undefined,
          };
        }}
        filters={<div className="chips expense-filters" aria-label="Etkin filtreler">
          {chosen === "all" ? <button onClick={() => choose(null)}>Tüm aylar ×</button> :
            active.map((m) => <button key={m.month} disabled={single && month === last}
              onClick={() => selectMonth(m.month, true)}>{monthName(m.month)}{(!single || month !== last) && " ×"}</button>)}
          {categories.map((name) => <button key={name} onClick={() => filter(toggle(categories, name))}>
            <i className="dot" style={paint(name)} />{name} ×
          </button>)}
          {(categories.length > 0 || chosen) && <button onClick={() => {
            filter([]); choose(null); setMulti(false);
          }}>Filtreleri temizle</button>}
        </div>}
        rows={list.map((x) => {
          const time = x.entry && x.name.match(clockPrefix)?.[1];
          return [
            ((time ? x.name.replace(clockPrefix, "") : x.name) || x.category) + (x.installment ? ` · taksit ${x.installment}` : "") + (x.excluded ? " · sayılmıyor" : ""),
            !x.date ? monthName(x.month) : time ? { text: day(x.date), time } :
              x.basisDate && x.basisDate !== x.date
                ? { text: day(x.date), time: (basis === "payment" ? "Vade " : "Kesim ") + day(x.basisDate) }
                : day(x.date),
            { text: x.category, tint: colors[x.category] ?? "#9aa4b2" },
            cardName(x.from),
            fmt(x.amount),
          ];
        })}
        pick={(i) => (list[i].entry ? v.openEntry(list[i].entry!) : v.saveExpense && edit(list[i]))}
      />
      <p className="note">Düzenlemek için harcamanın üstüne tıkla. Sayılmayan satırlar toplama girmez.</p>
      {edited && (
        <Editor
          item={edited}
          alike={months.flatMap((m) => m.items).filter((x) => x.key && x.key !== edited.key && x.name === edited.name)}
          save={v.saveExpense!}
          close={() => edit(null)}
        />
      )}
    </>
  );
}
function Editor({ item, alike, save, close }: { item: Expense; alike: Expense[]; save: NonNullable<View["saveExpense"]>; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null),
    [busy, wait] = useState(false),
    [error, warn] = useState(""),
    first = item.original;
  useEffect(() => dialog.current?.showModal(), []);
  const row = (x: Expense, more = {}) => ({
    target: x.key!,
    name: x.name,
    category: x.category,
    amount: x.amount!.toFixed(2),
    excluded: !!x.excluded,
    ...more,
  });
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget),
      category = String(f.get("category")),
      // Türkçe yazım: 1.234,50. Noktalı ondalık da kabul edilir.
      raw = String(f.get("amount")).trim().replace("−", "-"),
      amount = raw.includes(",") ? raw.replaceAll(".", "").replace(",", ".") : raw;
    if (!/^-?\d{1,12}(\.\d{1,2})?$/.test(amount) || !Number(amount)) return warn("Tutarı 1.234,50 biçiminde yaz.");
    wait(true);
    warn("");
    try {
      await save([
        row(item, { name: String(f.get("name")).trim(), category, amount, excluded: f.get("excluded") === "on" }),
        ...(f.get("all") === "on" && category !== item.category ? alike.filter((x) => x.category !== category).map((x) => row(x, { category })) : []),
      ]);
      close();
    } catch {
      warn("Kaydedilemedi. Sayfayı yenileyip yeniden dene.");
      wait(false);
    }
  }
  return (
    <dialog ref={dialog} onClose={close} aria-label="Harcamayı düzenle" id="duzenle">
      <div className="row">
        <h3>Harcamayı düzenle</h3>
        <button type="button" onClick={() => dialog.current?.close()}>
          Kapat
        </button>
      </div>
      <form onSubmit={submit}>
        <label>
          Ad
          <input name="name" required maxLength={120} defaultValue={item.name} />
        </label>
        <label>
          Kategori
          <select name="category" defaultValue={item.category}>
            {[...new Set([...spendingKinds, item.category])].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <label>
          Tutar (TL)
          <input name="amount" required inputMode="decimal" defaultValue={item.amount!.toFixed(2).replace(".", ",")} />
        </label>
        {alike.length > 0 && (
          <label className="check">
            <input type="checkbox" name="all" />
            Aynı addaki {alike.length} harcamanın kategorisini de değiştir
          </label>
        )}
        <label className="check">
          <input type="checkbox" name="excluded" defaultChecked={item.excluded} />
          Harcama olarak sayma
        </label>
        {first && (
          <p className="note">
            İlk kayıt: {first.name} · {first.category} · {fmt(first.amount)}
          </p>
        )}
        {error && (
          <p className="loss" role="alert">
            {error}
          </p>
        )}
        <button className="primary" disabled={busy}>
          {busy ? "Kaydediliyor…" : "Kaydet"}
        </button>
      </form>
    </dialog>
  );
}

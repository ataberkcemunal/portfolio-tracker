import { Decimal as D } from "decimal.js";
D.set({ precision: 48 });
export type Row = (string | null)[];
export const kinds = [
  "Maaş",
  "Harcama",
  "Masraf İadesi",
  "Nema",
  "Transfer",
  "Döviz Alım/Satım",
  "Borç iadesi",
  "Emanet",
  "Takas",
  "Kuruş farkı",
  "Kart harcaması",
  "Kart ödemesi",
  "Kart açılış borcu",
  "Alış",
  "Satış",
  "Fiyat",
  "Kur",
  "İptal",
] as const;
export type Entry = {
  id: string;
  date: string;
  kind: (typeof kinds)[number];
  account: string;
  target: string;
  amount: string;
  note: string;
  symbol?: string;
  qty?: string;
  fee?: string;
  tradeFx?: string;
  fxSource?: string;
  received?: string;
  rate?: string;
  tax?: string;
  lot?: string;
  // İptal edilen veya düzeltilen hareketin kimliği. Eski kayıt defterde kalır.
  corrects?: string;
};
export type Status = "Geçerli" | "Düzeltildi" | "İptal edildi" | "İptal kaydı";
export type Book = {
  version: number;
  source: string;
  trades: Row[];
  marks: Row[];
  cash: Row[];
  debt: Row[];
  flows: Row[];
  cards: Row[];
  history: Row[];
  issues: Row[];
  diff: Row[];
  events: Entry[];
};
export type Method = "Ortalama" | "FIFO" | "Lot";
export const sum = (xs: D.Value[]) =>
  xs.reduce<D>((a, b) => a.plus(b), new D(0));
export function requireOk(ok: unknown, message: string): asserts ok {
  if (!ok) throw Error(message);
}
export function num(x: unknown) {
  requireOk(
    typeof x === "string" && /^\d{1,16}(\.\d{1,18})?$/.test(x),
    "Pozitif ondalık değer gerekli",
  );
  return new D(x);
}
export function ledger(
  rows: Row[],
  method: Method = "Ortalama",
  historical = false,
) {
  const positions = new Map<string, ReturnType<typeof init>>();
  function init(t: Row) {
    return {
      symbol: t[6]!,
      account: t[4]!,
      currency: historical ? "TRY" : t[8]!,
      qty: new D(0),
      cost: new D(0),
      real: new D(0),
      fees: new D(0),
      tax: new D(0),
      unknown: false,
      estimate: false,
      missingTax: false,
      rounding: new D(0),
      lots: [] as { id: string; q: D; c: D }[],
      series: [] as {
        date: string;
        id: string;
        gain: D | null;
        total: D | null;
        qty: D;
        // Ekrandaki günlük değerleme için kalan maliyet ve vergi ayrımı yapılmamış sonuç.
        cost: D;
        real: D;
      }[],
    };
  }
  for (const t of [...rows].sort(
    (a, b) => a[1]!.localeCompare(b[1]!) || Number(a[0]) - Number(b[0]),
  )) {
    const key = JSON.stringify([t[4], t[6]]);
    const p = positions.get(key) ?? init(t);
    positions.set(key, p);
    if (
      (historical && t[8] !== "TRY" && !t[17]) ||
      (!historical && p.currency !== t[8])
    )
      p.unknown = true;
    const fx = historical && t[8] !== "TRY" && t[17] ? num(t[17]) : new D(1);
    const q = num(t[9]),
      buy = t[7] === "Alış";
    requireOk(
      q.gt(0) && (buy || t[7] === "Satış"),
      "İşlem türü veya adet hatalı",
    );
    if (t[14] == null) p.missingTax = true;
    if (t[15] === "Hesaplandı" && (num(t[13]).gt(0) || num(t[14] ?? "0").gt(0)))
      p.estimate = true;
    const amount = num(t[16] ?? t[12]).times(fx);
    p.fees = p.fees.plus(num(t[13]).times(fx));
    if (t[14] != null) p.tax = p.tax.plus(num(t[14]).times(fx));
    let gain: D | null = null;
    if (buy) {
      p.qty = p.qty.plus(q);
      p.cost = p.cost.plus(amount);
      p.lots.push({ id: t[0]!, q, c: amount });
    } else {
      requireOk(q.lte(p.qty), "Negatif pozisyon • " + p.symbol + " #" + t[0]);
      let sold = q;
      if (t[21] === "close") {
        requireOk(p.qty.minus(q).lt("0.00001"), "Kapanış farkı yüksek");
        p.rounding = p.qty.minus(q);
        sold = p.qty;
      }
      let allocated = new D(0);
      if (method === "Ortalama")
        allocated = sold.eq(p.qty) ? p.cost : p.cost.times(sold).div(p.qty);
      else {
        let rest = sold;
        const lots = [...p.lots];
        if (method === "Lot" && t[22]) {
          const selected = lots.find((l) => l.id === t[22]);
          requireOk(selected && selected.q.gte(sold), "Lot yetersiz");
          lots.unshift(selected);
        }
        for (const lot of lots) {
          if (!rest.gt(0)) break;
          if (lot.q.isZero()) continue;
          const n = D.min(rest, lot.q),
            c = n.eq(lot.q) ? lot.c : lot.c.times(n).div(lot.q);
          lot.q = lot.q.minus(n);
          lot.c = lot.c.minus(c);
          rest = rest.minus(n);
          allocated = allocated.plus(c);
        }
      }
      p.qty = p.qty.minus(sold);
      p.cost = p.qty.isZero() ? new D(0) : p.cost.minus(allocated);
      gain = amount.minus(allocated);
      p.real = p.real.plus(gain);
    }
    p.series.push({
      id: t[0]!,
      date: t[1]!,
      qty: p.qty,
      cost: p.cost,
      real: p.real,
      total: p.unknown || p.missingTax ? null : p.real,
      gain: p.unknown || t[14] == null ? null : gain,
    });
  }
  return [...positions.values()].map((p) => ({
    ...p,
    cost: p.unknown ? null : p.cost,
    real: p.unknown || p.missingTax ? null : p.real,
    beforeUnknownTax: p.unknown ? null : p.real,
    fees: p.unknown ? null : p.fees,
    tax: p.unknown || p.missingTax ? null : p.tax,
  }));
}
// Açılış gününden önceki nema bakiyede zaten vardır, yalnız gelir olarak sayılır.
// Emanet kaydı da bakiyeyi değiştirmez, borç paranın hangi varlıkta durduğunu gösterir.
export const undated = (kind: string) => kind === "Nema" || kind === "Emanet";
// Açılış gününden önceki harcama da açılış bakiyesinden zaten düşülmüştür, yalnız harcama istatistiğine girer.
// Bu türler açılıştan önceki tarihle girilebilir ve tarih sırası kuralının dışındadır.
export const backdated = (kind: string) => undated(kind) || kind === "Harcama";
const past = (e: Entry, opened: string) => backdated(e.kind) && e.date < opened;
// Nakit yalnız harcama istatistiğine girer. Hareket sırasını ve değerleme gününü ilerletmez.
export const cashSource = "Nakit";
export const cashExpense = (e: Entry) => e.kind === "Harcama" && e.account === cashSource;
const unordered = (e: Entry, opened: string) => cashExpense(e) || past(e, opened);
// İptal ve düzeltmeleri uygular. Kayıt sırası korunur, hiçbir hareket silinmez.
export function resolve(events: Entry[], opened: string) {
  type Slot = { entry: Entry; order: number; cancelled: boolean };
  const slots: Slot[] = [],
    latest = new Map<string, Slot>(),
    status = new Map<string, Status>(),
    today = new Date().toLocaleDateString("sv-SE", {
      timeZone: "Europe/Istanbul",
    });
  const lastDate = () =>
    slots.reduce(
      (d, s) => (!s.cancelled && !cashExpense(s.entry) && s.entry.date > d ? s.entry.date : d),
      opened,
    );
  let last = opened;
  for (const e of events) {
    requireOk(
      kinds.includes(e.kind) && e.id && !status.has(e.id),
      "Mükerrer veya geçersiz hareket",
    );
    requireOk(
      /^\d{4}-\d\d-\d\d$/.test(e.date) &&
        new Date(e.date).toISOString().slice(0, 10) === e.date &&
        (unordered(e, opened) || e.date >= (e.corrects ? opened : last)) &&
        e.date <= today,
      "Tarih son değerlemeden önce veya gelecekte",
    );
    requireOk(e.kind === "Döviz Alım/Satım" || !(e.received || e.rate), "Döviz alanları geçersiz");
    if (e.tradeFx != null || e.fxSource != null)
      requireOk((e.kind === "Alış" || e.kind === "Satış") && num(e.tradeFx).gt(0) &&
        typeof e.fxSource === "string" && /^(Piyasa|TCMB) \d{4}-\d\d-\d\d( \d\d:\d\d:\d\d)?$/.test(e.fxSource), "İşlem kuru geçersiz");
    status.set(e.id, "Geçerli");
    if (!e.corrects) {
      requireOk(e.kind !== "İptal", "İptal edilecek hareket belirtilmedi");
      const slot = { entry: e, order: slots.length, cancelled: false };
      slots.push(slot);
      latest.set(e.id, slot);
      if (!unordered(e, opened)) last = e.date;
      continue;
    }
    const slot = latest.get(e.corrects);
    requireOk(slot, "Düzeltilecek güncel hareket bulunamadı");
    const old = slot.entry;
    if (e.kind === "İptal") {
      requireOk(!slot.cancelled, "Hareket zaten iptal edildi");
      requireOk(
        e.account === old.account &&
          num(e.amount).eq(num(old.amount)) &&
          !(e.target || e.symbol || e.qty || e.fee || e.tax || e.lot),
        "İptal kaydı özgün hareketle eşleşmiyor",
      );
      slot.cancelled = true;
      status.set(old.id, "İptal edildi");
      status.set(e.id, "İptal kaydı");
    } else {
      // İptal edilmiş hareket de düzeltme kaydıyla geri getirilebilir.
      latest.delete(old.id);
      latest.set(e.id, slot);
      slot.entry = e;
      slot.cancelled = false;
      status.set(old.id, "Düzeltildi");
    }
    last = lastDate();
  }
  const active = slots
    .filter((s) => !s.cancelled)
    .sort((a, b) => a.entry.date.localeCompare(b.entry.date) || a.order - b.order);
  return { active, status };
}
// Yalnız teyit edilen Aracı A TL hesabında takastaki satış bedeli yeni alıma kullanılabilir.
export function buyingPower(a: { bank: string; ccy: string; free: D; pending: D }) {
  return a.bank === "Aracı A" && a.ccy === "TRY" ? a.free.plus(a.pending) : a.free;
}
export function replay(b: Book, method: Method = "Ortalama") {
  requireOk(
    b.version === 1 &&
      b.history.length &&
      b.cash.length &&
      b.events.length <= 10000,
    "Dosya biçimi geçersiz",
  );
  const base = b.history.at(-1)!,
    trades = [...b.trades];
  requireOk(!b.cash.some((r) => r[0] === cashSource), "Nakit hesap adı olarak kullanılamaz");
  const accounts = b.cash.map((r) => ({
    name: r[0]!,
    bank: r[1]!,
    ccy: r[2]!,
    free: num(r[3]),
    pending: num(r[4]),
    fx: r[5] ? num(r[5]) : null,
  }));
  const principal = sum(b.debt.map((r) => num(r[5])));
  let debt = principal,
    salary = sum(
      b.flows
        .filter(
          (r) => r[2] === "Maaş" && r[3] === "Gerçekleşti" && r[5] === "TRY",
        )
        .map((r) => num(r[6])),
    ),
    spent = new D(0);
  const interest = new Map<string, D>();
  const cards = new Map<string, D>(),
    opening = new Set<string>();
  const marks = b.marks.map((r) => ({
    symbol: r[0]!,
    bank: r[1]!,
    qty: num(r[4]),
    value: num(r[8]) as D | null,
    provision: r[9] ? num(r[9]) : null,
    price: r[6] ? num(r[6]) : null,
    date: r[13]!,
    cost: num(r[7]) as D | null,
  }));
  const series: { date: string; value: D | null }[] = [];
  function totals(date: string) {
    const cash = sum(
      accounts.map((a) =>
        a.free
          .plus(a.pending)
          .times(a.fx ?? 0)
          .toDecimalPlaces(2),
      ),
    );
    const gross =
      marks.some((m) => !m.value) ||
      accounts.some((a) => !a.fx && a.free.plus(a.pending).gt(0))
        ? null
        : cash.plus(sum(marks.map((m) => m.value!)));
    const owed = debt.plus(sum([...cards.values()])),
      tax = sum(marks.flatMap((m) => (m.provision ? [m.provision] : [])));
    const personal = gross?.minus(owed) ?? null,
      net = personal?.minus(tax) ?? null;
    series.push({ date, value: net });
    return { cash, gross, owed, tax, personal, net };
  }
  let result = totals(base[0]!);
  requireOk(
    result.gross?.eq(base[1]!) &&
      result.net?.eq(base[6]!) &&
      result.owed.eq(base[2]!),
    "Açılış mutabakatı başarısız",
  );
  const original = ledger(trades, method);
  for (const pos of original)
    requireOk(
      pos.qty.eq(
        marks.find((m) => m.symbol === pos.symbol && m.bank === pos.account)
          ?.qty ?? 0,
      ),
      "Kurum ve işlem adedi uyuşmuyor",
    );
  const { active, status } = resolve(b.events, base[0]!);
  const reconciled = new Set<string>(), purchasePending = new Map<string, D>();
  for (const { entry: e, order } of active) {
    const a = accounts.find((x) => x.name === e.account),
      v = num(e.amount),
      k = e.kind;
    requireOk(v.gt(0), "Hesap veya tutar hatalı");
    requireOk(
      typeof e.note === "string" &&
        e.note.length <= 180 &&
        typeof e.id === "string" &&
        e.id.length <= 120,
      "Hareket alanı hatalı",
    );
    if (cashExpense(e)) {
      requireOk(spendingKinds.includes(e.target) && !(e.symbol || e.qty || e.fee || e.tax || e.lot), "Nakit harcama alanları geçersiz");
      spent = spent.plus(v);
      continue;
    }
    requireOk(a, "Hesap veya tutar hatalı");
    if (!["Alış", "Satış", "Takas", "Kuruş farkı", "Transfer", "Döviz Alım/Satım", "Kur", "Nema"].includes(k))
      requireOk(a.ccy === "TRY", "TL hesabı seçin");
    switch (k) {
      case "Maaş":
        salary = salary.plus(v);
        a.free = a.free.plus(v);
        break;
      case "Nema":
        interest.set(a.ccy, v.plus(interest.get(a.ccy) ?? 0));
        if (!past(e, base[0]!)) a.free = a.free.plus(v);
        break;
      case "Masraf İadesi":
        a.free = a.free.plus(v);
        break;
      case "Harcama":
        spent = spent.plus(v);
        if (!past(e, base[0]!)) a.free = a.free.minus(v);
        break;
      case "Döviz Alım/Satım": {
        const to = accounts.find((x) => x.name === e.target);
        requireOk(to && to.ccy !== a.ccy, "Farklı para birimlerinde iki hesap seçin");
        const received = num(e.received), rate = num(e.rate), fee = num(e.fee);
        requireOk(received.gt(0) && rate.gt(0) && !(e.tax || e.qty || e.symbol || e.lot), "Döviz alanları geçersiz");
        // TL çiftlerinde bir dövizin TL fiyatı, çaprazda bir hedef birimin kaynak fiyatı.
        const [units, gross] = to.ccy === "TRY" ? [v, received] : [received, v];
        requireOk(units.times(rate).toDecimalPlaces(Math.max(2, gross.dp())).eq(gross), "Kur ve tutarlar uyuşmuyor");
        a.free = a.free.minus(v).minus(fee);
        to.free = to.free.plus(received);
        break;
      }
      case "Transfer": {
        const to = accounts.find((x) => x.name === e.target);
        requireOk(
          to && to !== a && to.ccy === a.ccy,
          "Farklı hesap ve aynı para birimi gerekli",
        );
        a.free = a.free.minus(v);
        to.free = to.free.plus(v);
        break;
      }
      case "Kuruş farkı": {
        const key = e.date + ":" + a.name;
        requireOk(!reconciled.has(key), "Bu hesapta aynı gün için kuruş farkı zaten var");
        reconciled.add(key);
        a.free = a.free.plus(reconciliation(e));
        break;
      }
      case "Takas":
        a.pending = a.pending.minus(v);
        a.free = a.free.plus(v);
        break;
      case "Emanet":
        requireOk(
          trades.some((t) => t[6] === e.symbol && t[4] === a.bank),
          "Bu hesapta o sembolle işlem yok",
        );
        requireOk(v.lte(principal), "Tutar açılış borcunu aşıyor");
        break;
      case "Borç iadesi":
        debt = debt.minus(v);
        a.free = a.free.minus(v);
        break;
      case "Kart açılış borcu":
      case "Kart harcaması":
      case "Kart ödemesi": {
        requireOk(e.target, "Kart seçin");
        if (k === "Kart açılış borcu") {
          requireOk(!opening.has(e.target), "Açılış zaten girildi");
          opening.add(e.target);
        }
        const payment = k === "Kart ödemesi",
          balance = (cards.get(e.target) ?? new D(0)).plus(
            payment ? v.neg() : v,
          );
        // Ekstre borcu servetten düşülmez, ödeme yalnız nakdi azaltır. Deftere borç yazılmışsa önce o kapanır.
        cards.set(e.target, D.max(0, balance));
        if (payment) a.free = a.free.minus(v);
        if (k === "Kart harcaması") spent = spent.plus(v);
        break;
      }
      case "Kur":
        requireOk(a.ccy !== "TRY", "Döviz hesabı seçin");
        accounts.filter((x) => x.ccy === a.ccy).forEach((x) => (x.fx = v));
        break;
      default: {
        requireOk(
          e.symbol &&
            /^[A-Z0-9.-]{1,16}$/.test(e.symbol) &&
            !["TP2", "TLY"].includes(e.symbol),
          "Sembol geçersiz veya arşivde",
        );
        let m = marks.find((x) => x.symbol === e.symbol && x.bank === a.bank);
        if (k === "Fiyat") {
          requireOk(m && m.qty.gt(0), "Açık pozisyon bulunamadı");
          m.price = v;
          m.date = e.date;
          m.value = m.qty.times(v);
          m.provision = e.tax ? num(e.tax) : null;
          break;
        }
        requireOk(!e.tradeFx || a.ccy !== "TRY", "TL işleminde kur girilmez");
        const buy = k === "Alış",
          q = num(e.qty),
          fee = num(e.fee),
          tax = num(e.tax),
          net = buy ? v.plus(fee).plus(tax) : v.minus(fee).minus(tax);
        requireOk(q.gt(0) && net.gte(0), "İşlem tutarı hatalı");
        trades.push([
          // Sıra kayda bağlıdır, iptal sonrası lot seçimleri kaymaz.
          String(b.trades.length + order + 1),
          e.date,
          null,
          null,
          a.bank,
          /kripto/i.test(e.account) ? "Kripto" : null,
          e.symbol,
          k,
          a.ccy,
          e.qty!,
          // Birim fiyat yalnız gösterim ve fiyat geçmişi içindir, maliyet tutardan gelir.
          // Bölüm sonsuz ondalık verebilir, num() sınırı olan 18 basamağa yuvarlanır.
          v.div(q).toDecimalPlaces(18).toFixed(),
          e.amount,
          e.amount,
          e.fee!,
          e.tax!,
          "Manuel",
          net.toFixed(),
          a.ccy === "TRY" ? "1" : e.tradeFx ?? null,
          e.note,
          e.id,
          e.qty!,
          null,
          e.lot ?? null,
        ]);
        if (buy) {
          requireOk(buyingPower(a).gte(net), "Bakiye veya borç yetersiz");
          // Eski işlemlerin serbest bakiye kullanımını koru; yalnız açığı takastan karşıla.
          const pendingUsed = D.max(0, net.minus(a.free));
          a.free = a.free.minus(net.minus(pendingUsed));
          a.pending = a.pending.minus(pendingUsed);
          purchasePending.set(e.id, pendingUsed);
        } else a.pending = a.pending.plus(net);
        if (e.lot) ledger(trades, "Lot");
        const pos = ledger(trades, method).find(
          (x) => x.account === a.bank && x.symbol === e.symbol,
        )!;
        if (!m) {
          m = {
            symbol: e.symbol,
            bank: a.bank,
            qty: q,
            value: null,
            provision: null,
            price: null,
            date: e.date,
            cost: null,
          };
          marks.push(m);
        }
        m.qty = pos.qty;
        m.cost = pos.currency === "TRY" ? pos.cost : null;
        m.provision = null;
        m.value = m.qty.isZero() ? new D(0) : (m.price?.times(m.qty) ?? null);
      }
    }
    requireOk(
      !a.free.isNegative() && !a.pending.isNegative() && !debt.isNegative(),
      "Bakiye veya borç yetersiz",
    );
    result = totals(e.date < base[0]! ? base[0]! : e.date);
  }
  return {
    ...result,
    accounts,
    marks: marks.filter((m) => m.qty.gt(0)),
    debt,
    principal,
    cards,
    salary,
    interest,
    spent,
    series,
    entries: active.map((s) => s.entry),
    purchasePending,
    status,
    trades: trades.map(filled),
    positions: ledger(trades.map(filled), method),
  };
}

// ABD hisseleri Aracı A'ta New York saatiyle pazar 20.00'den cuma 20.00'ye kadar kesintisiz işlem görür.
export function usSession(at: number) {
  const [date, time] = new Date(at).toLocaleString("sv-SE", { timeZone: "America/New_York" }).split(" "),
    day = new Date(date).getUTCDay();
  if (day === 6 || (day === 5 && time >= "20") || (day === 0 && time < "20")) return null;
  if (time >= "20" || time < "04") return "Gece piyasası";
  return time < "09:30" ? "Açılış öncesi" : time < "16" ? "Normal seans" : "Kapanış sonrası";
}
// Türkiye saati yıl boyunca UTC+3'tür.
const local = (at: number) => new Date(at + 10800000).toISOString(),
  clockOf = (t: Row) => t[2]?.slice(0, 8) ?? (t[19] ? /^\d\d:\d\d\b/.exec(t[18] ?? "")?.[0] : undefined) ?? null,
  epoch = (date: string, time: string) => Date.parse(`${date}T${time.length === 5 ? time + ":00" : time}+03:00`);
// Piyasa kapalıyken verilen emir ilk açılışta gerçekleşir. Defterdeki emir saati değişmez,
// hesaplar gerçekleşme anını kullanır. Resmî tatiller bilinmez, o günün emri kendi saatinde kalır.
export function filled(t: Row): Row {
  const time = clockOf(t);
  if (!time || t[8] !== "USD" || /kripto/i.test(`${t[4]} ${t[5]}`)) return t;
  let at = epoch(t[1]!, time);
  if (usSession(at)) return t;
  for (at = Math.ceil(at / 3600000) * 3600000; !usSession(at); ) at += 3600000;
  const open = local(at);
  return t.map((v, i) => (i === 1 ? open.slice(0, 10) : i === 2 ? open.slice(11, 16) : v));
}

// Only use recorded amounts. The initial asset and cash snapshot is already funded.
export function incomePlan(b: Book, months = 12) {
  const plan = b.flows.find((t) => t[2] === "Maaş" && t[3] === "Planlandı");
  if (!plan) return [];
  const { active } = resolve(b.events, b.history.at(-1)![0]!);
  const first = new Date(plan[0] + "T12:00:00Z");
  return Array.from({ length: months }, (_, i) => {
    const d = new Date(first);
    d.setUTCMonth(first.getUTCMonth() + i);
    const date = d.toISOString().slice(0, 10);
    return {
      date,
      amount: plan[6],
      bank: plan[4],
      matched: active.some(
        ({ entry: e }) =>
          e.kind === "Maaş" && e.date === date && num(e.amount).eq(plan[6]!),
      ),
    };
  });
}
export function realizedByCurrency(rows: Row[], method: Method) {
  const ps = ledger(rows, method);
  return Array.from(new Set(ps.map((p) => p.currency))).map((currency) => {
    const valid = ps.filter((p) => p.currency === currency && p.real !== null);
    const series = new Map<string, D>();
    for (const p of valid)
      for (const point of p.series) {
        if (point.gain !== null)
          series.set(
            point.date,
            (series.get(point.date) ?? new D(0)).plus(point.gain),
          );
      }
    let running = new D(0);
    const points = [...series]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, value]) => ({
        date,
        value: (running = running.plus(value)),
      }));
    return {
      currency,
      points,
      total: points.length ? running : null,
      symbols: valid.map((p) => p.symbol),
      estimated: valid.some((p) => p.estimate),
      excluded: ps
        .filter((p) => p.currency === currency && !p.real)
        .map((p) => p.symbol),
    };
  });
}

// Her fiyat kaynağı, tarihi ve niteliğiyle taşınır. Defter kaydı değiştirilmez.
export type Price = {
  symbol: string;
  provider: string;
  price: string;
  currency: string;
  quality: "Canlı" | "Gecikmeli" | "Kapanış" | "NAV" | "Resmî günlük";
  date: string;
  time?: string;
};
// 15 dakikalık fiyatlar: [dilimin bittiği saniye, fiyat], eskiden yeniye.
export type Bars = { symbol: string; provider: string; currency: string; rows: [number, string][] };
// rates anlık döviz kurudur, veritabanına yazılmaz. Anlık kur fx içine girdiğinde resmî kurlar official olarak kalır.
export type Archive = { prices: Price[]; fx: Price[]; bars?: Bars[]; rates?: Bars[]; official?: Price[] };
// Yanıttaki dilimleri eldeki arşive ekler. Geç gelen geçmiş de yerine girer, eldeki dilim değişmez.
export function joinBars(old: Bars[] = [], next: Bars[] = []): Bars[] {
  const out = new Map(old.map((b) => [b.symbol, b]));
  for (const b of next) {
    const rows = out.get(b.symbol)?.rows ?? [],
      last = rows.at(-1)?.[0] ?? 0;
    out.set(b.symbol, {
      ...b,
      rows:
        !b.rows.length || b.rows[0][0] > last
          ? [...rows, ...b.rows]
          : [...new Map([...b.rows, ...rows])].sort((x, y) => x[0] - y[0]),
    });
  }
  return [...out.values()];
}
// Gece yarısı biten dilim biten güne aittir.
const barDay = (sec: number) => local(sec * 1000 - 1000).slice(0, 10);
// Geçmiş grafiklerde TCMB ile karşılaştırılabilir düzey korunur. Bugünün değerlemesi ham piyasa kurudur.
function leveled(archive: Archive): Archive {
  const today = local(Date.now()).slice(0, 10);
  const rates = (archive.rates ?? []).flatMap((b) => {
    const at = new Map(b.rows),
      official = archive.fx.filter((p) => p.symbol === b.symbol),
      ratios = official
        .flatMap((p) => {
          const market = at.get(epoch(p.date, "15:30") / 1000);
          return market ? [num(p.price).div(market)] : [];
        })
        .sort((x, y) => x.cmp(y)),
      level = ratios[Math.floor(ratios.length / 2)];
    const rows: Bars["rows"] = [];
    for (const [t, p] of b.rows) {
      if (barDay(t) === today && t * 1000 <= Date.now()) rows.push([t, p]);
      else if (level && barDay(t) < today) rows.push([t, level.times(p).toFixed(4)]);
    }
    return rows.length ? [{ ...b, rows }] : [];
  });
  if (!rates.length) return { ...archive, rates };
  const fx = new Map(archive.fx.map((p) => [p.symbol + p.date, p]));
  for (const b of rates) {
    // Resmî kuru olmayan gün, örneğin hafta sonu, kendi son dilimiyle kapanır. Böylece değer gece yarısı sıçramaz.
    const first = archive.fx.find((p) => p.symbol === b.symbol)?.date ?? today;
    for (const [date, [, price]] of new Map(b.rows.map((r) => [barDay(r[0]), r])))
      if (date > first && !fx.has(b.symbol + date))
        fx.set(b.symbol + date, { symbol: b.symbol, provider: b.provider, currency: b.currency, price, quality: "Kapanış", date });
    const [t, price] = b.rows.at(-1)!,
      date = barDay(t),
      known = archive.fx.reduce((d, p) => (p.symbol === b.symbol && p.date > d ? p.date : d), "");
    // O günün resmî kuru daha yeniyse ve sonraki günün kuru çıktıysa resmî kur kalır.
    if (date < known || (date !== today && date === known && t * 1000 <= epoch(date, "15:30"))) continue;
    fx.set(b.symbol + date, {
      symbol: b.symbol,
      provider: b.provider,
      currency: b.currency,
      price,
      quality: Date.now() - t * 1000 < 900000 ? "Canlı" : "Gecikmeli",
      date,
      time: new Date(t * 1000).toISOString(),
    });
  }
  return { ...archive, rates, official: archive.fx, fx: [...fx.values()].sort((a, b) => a.date.localeCompare(b.date)) };
}
// Gün içindeki kur. Anlık kur yoksa günün kuru kullanılır.
function fxWithin(archive: Archive, ccy: string, date: string, at: number) {
  const row = archive.rates?.find((b) => b.symbol === ccy)?.rows.findLast(([t]) => t * 1000 <= at);
  return row && at - row[0] * 1000 < 4 * 86400000 ? num(row[1]) : fxOn(archive.fx, ccy, date);
}
// Günün son dilimi o günün fiyatıdır, böylece grafik her gece Aracı A'taki fiyatla kapanır.
// Anlık fiyat son dilimden eskiyse yerini dilim alır.
export function blend(stored: Archive, live: Price[]) {
  const archive = leveled(stored);
  const ends = new Map<string, Price>(),
    newest = new Map<string, Price>();
  for (const b of archive.bars ?? [])
    for (const [sec, price] of b.rows) {
      const date = barDay(sec),
        row: Price = { symbol: b.symbol, provider: b.provider, currency: b.currency, price, quality: "Kapanış", date };
      ends.set(b.symbol + date, row);
      newest.set(b.symbol, { ...row, quality: "Gecikmeli", time: new Date(sec * 1000).toISOString() });
    }
  if (!ends.size) return { archive, live };
  const fresh = live.filter((p) => {
    const bar = newest.get(p.symbol);
    return !bar || p.date > bar.date || (p.date === bar.date && (p.time ?? "") >= bar.time!);
  });
  return {
    archive: {
      ...archive,
      prices: [...archive.prices.filter((p) => !ends.has(p.symbol + p.date)), ...ends.values()].sort((a, b) =>
        a.date.localeCompare(b.date),
      ),
    },
    live: [...fresh, ...[...newest.values()].filter((b) => !fresh.some((p) => p.symbol === b.symbol))],
  };
}
// Bir varlığın en güncel fiyatı: anlık varsa o, yoksa arşivdeki son kayıt.
export function latest(rows: Price[], live: Price[] = []) {
  const best = new Map<string, Price>();
  for (const p of [...rows, ...live]) {
    const old = best.get(p.symbol);
    if (!old || p.date > old.date || (p.date === old.date && p.time)) best.set(p.symbol, p);
  }
  return best;
}
export const change = (now: string, before: string) =>
  new D(now).div(before).minus(1).times(100);
// Defterdeki adet ve bakiyeleri güncel fiyatla değerler. Kayıtlı tutarlar değişmez.
// Güncel fiyatı olmayan varlıkta kayıtlı değer kullanılır ve recorded olarak işaretlenir.
export function valuation(s: ReturnType<typeof replay>, archive: Archive, live: Price[]) {
  const prices = latest(archive.prices, live),
    rates = latest(archive.fx);
  const rate = (ccy: string, recorded: D | null = null) =>
    ccy === "TRY" ? new D(1) : rates.has(ccy) ? num(rates.get(ccy)!.price) : recorded;
  const items = s.marks.map((m) => {
    const price = prices.get(m.symbol) ?? null,
      fx = price && rate(price.currency, s.accounts.find((a) => a.ccy === price.currency)?.fx),
      value = price && fx ? m.qty.times(num(price.price)).times(fx) : null;
    return {
      symbol: m.symbol,
      bank: m.bank,
      qty: m.qty,
      price: value ? price : null,
      value: value ?? m.value,
      recorded: !value,
      difference: value && m.value ? value.minus(m.value) : null,
    };
  });
  const cash = s.accounts.map((a) => {
    const balance = a.free.plus(a.pending),
      fx = rate(a.ccy, a.fx);
    return balance.isZero() ? new D(0) : fx ? balance.times(fx).toDecimalPlaces(2) : null;
  });
  const gross =
    items.some((x) => !x.value) || cash.some((x) => !x)
      ? null
      : sum(items.map((x) => x.value!)).plus(sum(cash.map((x) => x!)));
  return {
    items,
    gross,
    // Hesapların sırasıyla güncel TL karşılıkları ve toplamı.
    balances: cash,
    cash: cash.some((x) => !x) ? null : sum(cash.map((x) => x!)),
    // Yeni fiyatın potansiyel stopajı bilinmediği için yalnız borçlar düşülür.
    personal: gross?.minus(s.owed) ?? null,
    complete: items.every((x) => !x.recorded),
  };
}

// Varlık sınıfları sabit sıradadır, ekrandaki renkleri de bu sıraya bağlıdır.
export const classes = ["TEFAS Fon", "BIST", "Yabancı Borsa", "Kripto", "Diğer", "Döviz", "Nema"] as const;
export type AssetClass = (typeof classes)[number];
export function classOf(symbol: string, trades: Row[], prices: Price[]): AssetClass {
  const own = trades.filter((t) => t[6] === symbol),
    market = own.find((t) => t[5])?.[5] ?? "",
    source = prices.find((p) => p.symbol === symbol)?.provider ?? "";
  if (market === "TEFAS" || /TEFAS/.test(source)) return "TEFAS Fon";
  if (market === "BIST" || /Borsa İstanbul/.test(source)) return "BIST";
  if (market === "Kripto" || /BtcTurk/.test(source)) return "Kripto";
  if (market || source || own.some((t) => t[8] === "USD")) return "Yabancı Borsa";
  return "Diğer";
}
const nextDay = (d: string, n = 1) =>
  new Date(Date.parse(d) + n * 86400000).toISOString().slice(0, 10);
// Tatiller nedeniyle kur en çok bu kadar gün geriden taşınır.
const FX_DAYS = 10;
function fxOn(fx: Price[], ccy: string, date: string) {
  if (ccy === "TRY") return new D(1);
  const row = fx.reduce<Price | null>(
    (best, p) => (p.symbol === ccy && p.date <= date && (!best || p.date > best.date) ? p : best),
    null,
  );
  return row && row.date >= nextDay(date, -FX_DAYS) ? num(row.price) : null;
}
// Sabit kuru olmayan eski kayıtlarda resmî kur yedektir.
export const fxDeal = (archive: Archive, ccy: string, date: string) => fxOn(archive.official ?? archive.fx, ccy, date);
// Ham piyasa verisi kullanılır. Henüz kapanmamış veya bir dilimden eski fiyatı kullanma.
export function tradeQuote(row: Row, archive: Archive) {
  const t = filled(row), time = clockOf(t), ccy = t[8]!, date = t[1]!,
    at = time ? epoch(date, time) / 1000 : null,
    tick = at == null ? null : archive.rates?.find((b) => b.symbol === ccy && b.currency === "TRY")
      ?.rows.findLast(([sec]) => sec <= at && at - sec <= 900);
  if (tick && num(tick[1]).gt(0))
    return { tradeFx: tick[1], fxSource: "Piyasa " + local(tick[0] * 1000).slice(0, 19).replace("T", " ") };
  const latest = (archive.official ?? archive.fx).filter((p) => p.symbol === ccy && p.currency === "TRY" &&
    p.date <= date && p.date >= nextDay(date, -FX_DAYS) && p.quality === "Resmî günlük")
    .sort((a, b) => a.date.localeCompare(b.date)).at(-1);
  requireOk(latest && num(latest.price).gt(0), ccy + " için piyasa veya TCMB kuru bulunamadı");
  return { tradeFx: latest.price, fxSource: "TCMB " + latest.date };
}

export function lockTrade(book: Book, entry: Entry, archive: Archive): Entry {
  if (entry.kind !== "Alış" && entry.kind !== "Satış") return entry;
  const account = book.cash.find((r) => r[0] === entry.account);
  if (!account || account[2] === "TRY") return entry;
  const time = (e: Entry) => /^\d\d:\d\d\b/.exec(e.note)?.[0] ?? null,
    old = book.events.find((e) => e.id === entry.corrects);
  if (old?.tradeFx && old.account === entry.account && old.date === entry.date && time(old) === time(entry))
    return { ...entry, tradeFx: old.tradeFx, fxSource: old.fxSource };
  const row = [null, entry.date, time(entry), null, account[1], entry.account, entry.symbol!, entry.kind, account[2]];
  return { ...entry, ...tradeQuote(row, archive) };
}
const STALE_DAYS = 5;
type Quote = Price & { rank: number };
export type Point = { value: D | null; gain: D | null; guess: boolean };
export type Track = {
  // Ayrı defterden üretilir. Geçmiş kâr bugünkü kura bölünmez.
  usd?: Track;
  nativeUSD?: boolean;
  priceEffect?: D | null;
  key: string;
  symbol: string;
  account: string;
  group: AssetClass;
  since: string;
  qty: D;
  cost: D;
  real: D;
  fees: D;
  tax: D | null;
  // Sonuç toplamlara girmiyorsa nedeni, giriyorsa null.
  excluded: "Kur eksik" | "Stopaj eksik" | null;
  estimate: boolean;
  price: Quote | null;
  value: D | null;
  open: D | null;
  openPercent: D | null;
  // Varlığın son fiyat veya işlem günündeki değişimi. Fiyat 5 günden eskiyse yazılmaz.
  moved: string | null;
  movedDay: number;
  daily: D | null;
  dailyPercent: D | null;
  // Önceki günün piyasa fiyatı yoksa günlük değişim son işlem fiyatına göredir.
  dailyGuess: boolean;
  points: Point[];
  // Değerin emanet olan bölümü. Anaparanın altına inen zarar emanetten düşer, kârın tamamı kullanıcınındır.
  lent: (D | null)[];
  // Her gün emanet sahibinin karşıladığı zarar. Kâr/zarara ve servete girmez, ayrıca gösterilir.
  covers?: (D | null)[];
  flows: { day: number; order: number; amount: D; qty: D; time: string | null }[];
};
// Adet ve maliyetleri gün gün fiyatlarla birleştirir. Dövizli işlemler öncelikle sabitlenen kurla
// TL'ye çevrilir. Arşivde fiyatı olmayan günde son işlem fiyatı kullanılır ve guess ile işaretlenir.
export function performance(
  s: { trades: Row[]; entries?: Entry[]; accounts?: { name: string; bank: string }[] },
  recorded: Price[],
  archive: Archive,
  live: Price[],
  today: string,
  method: Method = "Ortalama",
) {
  const start = s.trades.reduce((d, t) => (t[1]! < d ? t[1]! : d), today),
    days: string[] = [];
  for (let d = start; d <= today; d = nextDay(d)) days.push(d);
  const at = new Map(days.map((d, i) => [d, i]));
  const fxAt = (ccy: string, date: string) => fxOn(archive.fx, ccy, date);
  const rates = new Map<string, (D | null)[]>();
  const rate = (ccy: string, i: number) => {
    if (!rates.has(ccy)) rates.set(ccy, days.map((d) => fxAt(ccy, d)));
    return rates.get(ccy)![i];
  };
  const trades = s.trades
    .map((t) => {
      const fx = t[8] === "TRY" ? null : (t[17] ?? fxDeal(archive, t[8]!, t[1]!)?.toFixed() ?? null);
      return t.map((v, i) => (i === 17 && t[8] !== "TRY" ? fx : v));
    })
    .sort((a, b) => a[1]!.localeCompare(b[1]!) || Number(a[0]) - Number(b[0]));
  const entries = s.entries ?? [],
    links = entries
      .filter((e) => e.kind === "Emanet")
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((e) => ({
        symbol: e.symbol,
        account: s.accounts?.find((a) => a.name === e.account)?.bank,
        day: at.get(e.date) ?? 0,
        amount: num(e.amount),
      })),
    repaid = entries
      .filter((e) => e.kind === "Borç iadesi")
      .map((e) => ({ day: at.get(e.date) ?? 0, amount: num(e.amount) }));
  // Emanet paranın gün gün kalan tutarı ve emanet sahibine düşen zarar.
  function entrust(symbol: string, account: string, points: Point[], flows: Track["flows"]) {
    let cut: D | null = new D(0),
      settled = false,
      link: (typeof links)[number] | undefined;
    return points.map((point, i) => {
      const next = links.findLast((l) => l.day <= i);
      if (next !== link) settled = false;
      link = next;
      if (!link || link.symbol !== symbol || link.account !== account)
        return { lent: new D(0), cut };
      const { day: from, amount } = link,
        paid = sum(repaid.filter((r) => r.day >= from && r.day <= i).map((r) => r.amount));
      if (!settled) {
        // Satıştan gelen para yeniden alımda kullanılana kadar emanetin parçasıdır.
        const cash = flows
          .filter((f) => f.day >= from && f.day <= i)
          .sort((a, b) => a.day - b.day || a.order - b.order)
          .reduce((c, f) => D.max(0, c.minus(f.amount)), new D(0));
        const held = point.value?.plus(cash) ?? null;
        cut = held && (held.isZero() ? new D(0) : D.max(0, amount.minus(held)));
        settled = !!cut && paid.gt(0) && paid.gte(amount.minus(cut));
      }
      return { lent: cut && D.max(0, amount.minus(cut).minus(paid)), cut };
    });
  }
  const book = ledger(trades, method, true),
    native = ledger(trades, method);
  const tracks = book.map((p, n): Track => {
    const own = trades.filter((t) => t[6] === p.symbol && t[4] === p.account),
      quotes: Quote[] = [
        ...trades
          .filter((t) => t[6] === p.symbol && t[10] && num(t[10]).gt(0))
          .map((t) => ({
            symbol: p.symbol,
            provider: "İşlem fiyatı",
            price: t[10]!,
            currency: t[8]!,
            quality: "Kapanış" as const,
            date: t[1]!,
            rank: 0,
          })),
        // Kaynaktan fiyat geliyorsa elle girilen fiyat kullanılmaz.
        ...recorded
          .filter(
            (x) =>
              x.symbol === p.symbol &&
              !archive.prices.some(
                (a) => a.symbol === x.symbol && a.date >= nextDay(x.date, -STALE_DAYS),
              ),
          )
          .map((x) => ({ ...x, rank: 1 })),
        ...archive.prices.filter((x) => x.symbol === p.symbol).map((x) => ({ ...x, rank: 2 })),
        ...live.filter((x) => x.symbol === p.symbol).map((x) => ({ ...x, rank: 3 })),
      ]
        .filter((x) => x.date <= today)
        .sort((a, b) => a.date.localeCompare(b.date) || a.rank - b.rank);
    // Yakın tarihli piyasa fiyatı, daha yeni işlem fiyatından önce gelir. Hafta sonu emirleri böyle olur.
    // Bugün ise bugünkü işlem fiyatı dünkü piyasa fiyatından önce gelir, bugünkü değişim eski fiyatla
    // hesaplanmasın. Gün geçince kural geçmiş günler gibi işler.
    const quoteAt = (d: string) => {
      const past = quotes.filter((x) => x.date <= d);
      return (
        (d === today ? past.findLast((x) => x.date === d) : undefined) ??
        past.findLast((x) => x.rank > 0 && x.date >= nextDay(d, -STALE_DAYS)) ??
        past.at(-1) ??
        null
      );
    };
    let t = -1;
    const market = days.map((d, i): Point => {
      while (t + 1 < p.series.length && p.series[t + 1].date <= d) t++;
      const state = p.series[t],
        quote = state && quoteAt(d);
      if (!state) return { value: new D(0), gain: new D(0), guess: false };
      if (state.qty.isZero()) return { value: new D(0), gain: state.real, guess: false };
      const fx = quote && rate(quote.currency, i),
        value = fx ? state.qty.times(num(quote.price)).times(fx) : null;
      return {
        value,
        gain: value && state.real.plus(value).minus(state.cost),
        guess: !quote || quote.rank === 0 || quote.date < nextDay(d, -STALE_DAYS),
      };
    });
    const flows = own.flatMap((x) => {
      const fx = x[8] === "TRY" ? new D(1) : x[17] ? num(x[17]) : null;
      const amount = fx && num(x[16] ?? x[12]).times(fx);
      return amount
        ? [
            {
              day: at.get(x[1]!)!,
              order: trades.indexOf(x),
              amount: x[7] === "Alış" ? amount : amount.neg(),
              qty: x[7] === "Alış" ? num(x[9]) : num(x[9]).neg(),
              time: clockOf(x),
            },
          ]
        : [];
    });
    // Kâr/zarar kullanıcıya düşen bölümdür: anaparanın altına inen zarar emanet sahibinindir. O bölüm
    // covers içinde gün gün tutulur, ekranda ayrıca yazılır.
    const trust = entrust(p.symbol, p.account, market, flows),
      points = market.map((x, i) => ({ ...x, gain: x.gain && trust[i].cut && x.gain.plus(trust[i].cut!) })),
      spared = trust.at(-1)!.cut ?? new D(0);
    const closed = p.qty.isZero(),
      last = points.at(-1)!,
      end = p.series.at(-1)!,
      price = closed ? null : quoteAt(today),
      unknown = p.unknown;
    let since = end.date;
    for (let i = p.series.length - 1; i >= 0 && !(i < p.series.length - 1 && p.series[i].qty.isZero()); i--)
      since = p.series[i].date;
    const track: Track = {
      key: p.account + " / " + p.symbol,
      symbol: p.symbol,
      account: p.account,
      group: classOf(p.symbol, s.trades, archive.prices),
      since,
      qty: p.qty,
      cost: end.cost,
      real: closed ? end.real.plus(spared) : end.real,
      fees: p.fees ?? new D(0),
      tax: p.tax,
      excluded: unknown ? "Kur eksik" : p.missingTax ? "Stopaj eksik" : null,
      estimate: p.estimate,
      price,
      value: last.value,
      open: closed || unknown || !last.value ? null : last.value.minus(end.cost).plus(spared),
      openPercent: null,
      moved: null,
      movedDay: -1,
      daily: null,
      dailyPercent: null,
      dailyGuess: false,
      points,
      lent: trust.map((x) => x.lent),
      covers: trust.map((x) => x.cut),
      flows,
    };
    if (track.open && end.cost.gt(0)) track.openPercent = track.open.div(end.cost).times(100);
    const moved = price && price.date > end.date ? price.date : end.date;
    // Eski fiyatın son seans değişimi gösterilmez.
    if (!unknown && (!closed || end.date === today) && moved >= nextDay(today, -STALE_DAYS)) {
      track.moved = moved;
      track.movedDay = at.get(moved)!;
      const r = period([track], track.movedDay, track.movedDay, true);
      track.daily = r.gain;
      track.dailyPercent = r.percent;
      track.dailyGuess = !!points[track.movedDay - 1]?.guess;
    }
    const original = native[n];
    if (original.currency === "USD" && !original.unknown && track.group === "Yabancı Borsa" &&
        !trust.some((x) => !x.cut || x.cut.gt(0))) {
      let cursor = -1;
      const series = days.map((date): Point => {
        while (cursor + 1 < original.series.length && original.series[cursor + 1].date <= date) cursor++;
        const lot = original.series[cursor];
        if (!lot) return { value: new D(0), gain: new D(0), guess: false };
        const q = quoteAt(date),
          value = lot.qty.isZero() ? new D(0) : q?.currency === "USD" ? lot.qty.times(q.price) : null;
        return { value, gain: value && lot.real.plus(value).minus(lot.cost), guess: !q || q.rank === 0 };
      });
      const cost = original.cost!, value = series.at(-1)!.value,
        open = !closed && value ? value.minus(cost) : null;
      const usd: Track = {
        ...track, nativeUSD: true, cost, value, open, real: original.beforeUnknownTax!, fees: original.fees!, tax: original.tax,
        openPercent: open && cost.gt(0) ? open.div(cost).times(100) : null,
        excluded: original.missingTax ? "Stopaj eksik" : null, points: series,
        flows: own.map((x) => {
          const sign = x[7] === "Alış" ? 1 : -1;
          return { day: at.get(x[1]!)!, order: trades.indexOf(x), amount: num(x[16] ?? x[12]).times(sign),
            qty: num(x[9]).times(sign), time: clockOf(x) };
        }),
      };
      if (track.movedDay >= 0) {
        const r = period([usd], track.movedDay, track.movedDay, true);
        usd.daily = r.gain;
        usd.dailyPercent = r.percent;
      }
      track.usd = usd;
      // Kapanan lotta satış kuru, açık lotta son değerleme kuru.
      const fx = rate("USD", days.length - 1);
      track.priceEffect = unknown || original.missingTax || (!closed && (!open || !fx)) ? null :
        sum(original.series.flatMap((row, i) => row.gain ? [row.gain.times(own[i][17]!)] : []))
          .plus(open && fx ? open.times(fx) : 0);
    }
    return track;
  });
  return {
    days,
    tracks,
    // İşlem başına o günün kuru ve satışın TL sonucu. Alış kendi gününün, satış kendi gününün kuruyla çevrilir.
    rates: new Map(trades.map((t) => [t[0]!, t[8] === "TRY" ? "1" : t[17]!])),
    gains: new Map(book.flatMap((p) => p.series.map((x) => [x.id, x.gain] as const))),
  };
}
export type Performance = ReturnType<typeof performance>;
// Gün içinde bağlanan en yüksek sermaye. Aynı parayla yapılan al sat tekrar sayılmaz.
function capital(tracks: Track[], i: number) {
  let running = sum(tracks.map((t) => (i ? (t.points[i - 1].value ?? 0) : 0))),
    peak = running;
  for (const f of tracks
    .flatMap((t) => t.flows.filter((x) => x.day === i))
    .sort((a, b) => a.order - b.order)) {
    running = D.max(0, running.plus(f.amount));
    peak = D.max(peak, running);
  }
  return peak;
}
// Bir aralığın kârı ve aralıkta bağlanan ortalama sermayeye oranı. Gün sınırları dahildir.
export function period(all: Track[], from: number, to: number, include = false) {
  const tracks = include ? all : all.filter((t) => !t.excluded),
    total = (i: number) =>
      i < 0
        ? new D(0)
        : tracks.some((t) => !t.points[i].gain)
          ? null
          : sum(tracks.map((t) => t.points[i].gain!));
  const a = total(from - 1),
    b = total(to),
    gain = tracks.length && a && b ? b.minus(a) : null;
  const used: D[] = [];
  for (let i = from; i <= to; i++) {
    const c = capital(tracks, i);
    if (c.gt(0)) used.push(c);
  }
  // Aynı parayla kazanılan başka bir tutar da aynı ortalamaya bölünür ki iki yüzde karşılaştırılabilsin.
  const rate = (x: D | null) => (x && used.length ? x.div(sum(used).div(used.length)).times(100) : null);
  return { gain, percent: rate(gain), rate };
}
// Her varlığın son fiyat günündeki değişimi toplanır. Hafta sonu fon ve hisselerde cuma günü geçerlidir.
export function lastMove(all: Track[]) {
  const counted = all.filter((t) => t.moved && !t.excluded),
    gain =
      counted.length && counted.every((t) => t.daily) ? sum(counted.map((t) => t.daily!)) : null,
    base = sum(
      [...new Set(counted.map((t) => t.movedDay))].map((i) =>
        capital(counted.filter((t) => t.movedDay === i), i),
      ),
    );
  return { gain, percent: gain && base.gt(0) ? gain.div(base).times(100) : null };
}
// Kaynaklar toplamı günlük TL sonucuna eşittir. Döviz nakdi kur etkisine tek kez girer.
export function attribution(tracks: Track[], day: number, usd: D | null) {
  const parts = new Map<string, D | null>();
  const add = (name: string, amount: D | null) => {
    const old = parts.has(name) ? parts.get(name)! : new D(0);
    parts.set(name, old && amount && old.plus(amount));
  };
  for (const t of tracks) {
    if (t.excluded) continue;
    const { gain } = period([t], day, day);
    if (!t.qty.gt(0) && gain?.isZero()) continue;
    if (t.usd && usd) {
      const native = period([t.usd], day, day).gain;
      if (native && gain) {
        const effect = native.times(usd);
        add(t.group, effect);
        add("Kur etkisi", gain.minus(effect));
        continue;
      }
    }
    add(t.group === "Döviz" ? "Kur etkisi" : t.group, gain);
  }
  return [...parts].map(([name, gain]) => ({ name, gain }));
}
export function chartLira(archive: Archive, date: string, time: string | undefined, value: D | null) {
  const fx = time ? fxWithin(archive, "USD", date, epoch(date, time) + (time === "00:00" ? 86400000 : 0)) : fxOn(archive.fx, "USD", date);
  return value && fx && value.times(fx);
}
export type Moment = { date: string; time: string; day: number; deltas: (D | null)[] };
// Gün içindeki her adımda varlığın gün sonundan farkı: o anki adet ve fiyat, eksi gün sonu değeri,
// artı o andan sonraki alışların parası. Aynı fark hem servete hem kâr/zarara eklenir.
// 15 dakikalık fiyatı olmayan ve emanet taşıyan varlık gün boyunca gün sonu değeriyle kalır.
export function intraday(perf: Performance, archive: Archive, from: number, now: number, step: number): Moment[] {
  const start = epoch(perf.days[from], "00:00"),
    // Önceki günden gün sonuna kadar elde kalan döviz. Gün içinde gelen veya giden bölümün saati bilinmez.
    kept = perf.tracks.map((t) => {
      if (t.group !== "Döviz") return null;
      const moves = new Map(t.flows.map((f) => [f.day, new D(0)]));
      for (const f of t.flows) moves.set(f.day, moves.get(f.day)!.plus(f.qty));
      let held = new D(0);
      return perf.days.map((_, i) => {
        const was = held;
        held = held.plus(moves.get(i) ?? 0);
        return D.max(0, D.min(was, held));
      });
    }),
    series = perf.tracks.map((t) => {
      const b = archive.bars?.find((x) => x.symbol === t.symbol);
      if (!b || t.lent.some((x) => !x || x.gt(0))) return null;
      const flows = t.flows.map((f) => ({ ...f, at: epoch(perf.days[f.day], f.time ?? "00:00") })),
        // Saati bilinmeyen işlemin olduğu günde gün içi adet de bilinmez.
        blurred = new Set(t.flows.filter((f) => !f.time).map((f) => f.day));
      return { t, b, flows, blurred, next: 0 };
    });
  const out: Moment[] = [];
  for (let at = start + step; at < now; at += step) {
    const date = barDay(at / 1000),
      day = from + Math.round((Date.parse(date) - Date.parse(perf.days[from])) / 86400000);
    if (!perf.days[day]) break;
    out.push({
      date,
      time: local(at).slice(11, 16),
      day,
      deltas: series.map((x, i) => {
        if (kept[i]) {
          const { symbol } = perf.tracks[i],
            then = fxWithin(archive, symbol, date, at),
            end = fxOn(archive.fx, symbol, date);
          return then && end ? kept[i][day].times(then.minus(end)) : new D(0);
        }
        if (!x) return new D(0);
        const { t, b, flows } = x,
          end = t.points[day].value;
        while (x.next < b.rows.length && b.rows[x.next][0] * 1000 <= at) x.next++;
        const later = flows.filter((f) => f.day === day && f.at > at),
          qty = sum(flows.filter((f) => f.at <= at).map((f) => f.qty)),
          bar = b.rows[x.next - 1];
        if (!end) return null;
        if (x.blurred.has(day)) return new D(0);
        // Kapanan pozisyondan kalan yuvarlama farkı elde tutulan adet değildir.
        if (qty.isZero() || (end.isZero() && !later.length)) return end.neg().plus(sum(later.map((f) => f.amount)));
        // İlk dilimden önce ve uzun boşlukta gün sonu değeri korunur.
        if (!bar || at / 1000 - bar[0] > STALE_DAYS * 86400) return new D(0);
        const fx = t.nativeUSD ? new D(1) : fxWithin(archive, b.currency, perf.days[day], at);
        return fx ? qty.times(bar[1]).times(fx).minus(end).plus(sum(later.map((f) => f.amount))) : null;
      }),
    });
  }
  return out;
}
// Defterdeki elle girilmiş fiyatlar. Kaynağı olmayan varlıklar ve çevrimdışı kullanım içindir.
export function recordedPrices(b: Book, entries: Entry[]): Price[] {
  const row = (symbol: string, date: string, price: D): Price => ({
    symbol,
    provider: "Defter kaydı",
    price: price.toDecimalPlaces(18).toFixed(),
    currency: "TRY",
    quality: "Kapanış",
    date,
  });
  return [
    ...b.marks
      .filter((r) => r[8] && num(r[4]).gt(0))
      .map((r) => row(r[0]!, r[13]!, num(r[8]).div(num(r[4])))),
    ...entries.filter((e) => e.kind === "Fiyat").map((e) => row(e.symbol!, e.date, num(e.amount))),
  ];
}
// Ana sayfadaki alanlar yalnız açık pozisyonların sahibine düşen değerini karşılaştırır.
export function mapWeights(tracks: Track[]) {
  const positions = tracks.flatMap((t) => {
    const lent = t.lent.at(-1), value = lent && t.value?.minus(lent);
    return t.group !== "Nema" && t.qty.gt(0) && value?.gt(0) ? [{ t, value }] : [];
  }).sort((a, b) => b.value.cmp(a.value));
  const invested = sum(positions.map((p) => p.value));
  return positions.map((p) => ({ ...p, weight: p.value.div(invested).times(100) }));
}

// Günlük sonuçlar, kapanmış pozisyonlar dahil aynı dönem hesabından gelir.
export function returnCalendar(perf: Performance) {
  const tracks = perf.tracks.filter((t) => !t.excluded),
    start = Math.max(0, perf.days.length - 90);
  const days = perf.days.slice(start).map((date, i) => {
    const index = start + i, { gain, percent } = period(tracks, index, index);
    return { date, index, gain, percent };
  });
  const ranked = days.filter((d) => d.percent != null).sort((a, b) => a.percent!.cmp(b.percent!));
  return {
    days,
    up: days.filter((d) => d.gain?.toDecimalPlaces(2).gt(0)).length,
    down: days.filter((d) => d.gain?.toDecimalPlaces(2).lt(0)).length,
    best: ranked.at(-1),
    worst: ranked[0],
  };
}

export function dayDetails(perf: Performance, index: number) {
  const rows = perf.tracks.filter((t) => !t.excluded).map((t) => ({ t, gain: period([t], index, index).gain })),
    assets = rows.filter((r) => r.t.group !== "Nema" && r.gain).sort((a, b) => b.gain!.cmp(a.gain!)),
    group = (name: AssetClass) => {
      const parts = rows.filter((r) => r.t.group === name);
      return parts.some((r) => !r.gain) ? null : sum(parts.map((r) => r.gain!));
    };
  return {
    winner: assets.find((r) => r.gain!.toDecimalPlaces(2).gt(0)),
    loser: assets.findLast((r) => r.gain!.toDecimalPlaces(2).lt(0)),
    fx: group("Döviz"),
    interest: group("Nema"),
  };
}

// Ay ay değer ve sonuç. İlk ay ilk işlemle başlar.
export function monthly(p: Performance, tracks = p.tracks) {
  const months = [...new Set(p.days.map((d) => d.slice(0, 7)))];
  return months.map((month) => {
    const from = p.days.findIndex((d) => d.startsWith(month)),
      to = p.days.findLastIndex((d) => d.startsWith(month)),
      values = tracks.map((t) => t.points[to].value);
    return {
      month,
      value: values.some((v) => !v) ? null : sum(values.map((v) => v!)),
      ...period(tracks, from, to),
    };
  });
}

function reconciliation(e: Entry) {
  const v = num(e.amount);
  requireOk(v.eq("0.01") && (e.target === "Artış" || e.target === "Azalış") &&
    !(e.symbol || e.qty || e.fee || e.tax || e.lot), "Kuruş farkı yalnızca 0,01 artış veya azalış olabilir");
  requireOk(e.note.trim().replace(/^\d\d:\d\d\s*/, "").length >= 8, "Mutabakat gerekçesi en az 8 karakter olmalı");
  return e.target === "Artış" ? v : v.neg();
}

// Hareketin hesap bakiyelerine etkisi. replay() aynı sonucu denetimleriyle üretir.
export function effects(e: Entry) {
  return fundedEffects(e);
}
// Tek başına bir alışın toplam nakit etkisi bilinir; serbest/takas ayrımı replay sonucundan gelir.
function fundedEffects(e: Entry, pendingUsed = new D(0)): { account: string; free: D; pending: D }[] {
  if (cashExpense(e)) return [];
  const v = num(e.amount),
    zero = new D(0),
    one = (free: D, pending = zero) => [{ account: e.account, free, pending }];
  switch (e.kind) {
    case "Maaş":
    case "Masraf İadesi":
    case "Nema":
      return one(v);
    case "Harcama":
    case "Borç iadesi":
    case "Kart ödemesi":
      return one(v.neg());
    case "Döviz Alım/Satım":
      return [...one(v.plus(num(e.fee)).neg()), { account: e.target, free: num(e.received), pending: zero }];
    case "Transfer":
      return [...one(v.neg()), { account: e.target, free: v, pending: zero }];
    case "Kuruş farkı":
      return one(reconciliation(e));
    case "Takas":
      return one(v, v.neg());
    case "Alış":
      return one(v.plus(num(e.fee)).plus(num(e.tax)).minus(pendingUsed).neg(), pendingUsed.neg());
    case "Satış":
      return one(zero, v.minus(num(e.fee)).minus(num(e.tax)));
    default:
      return [];
  }
}
// Aracı A'ın nema koşulları, örnek yapılandırma. TL oranı brüttür, %17,5 stopaj
// düşülür. Oran değişirse yeni satır eklenir, eski günler kendi oranıyla kalır.
export const yields = [
  { bank: "Aracı A", ccy: "TRY", since: "2026-12-10", rate: "0.31", tax: "0.175", min: "15000", cutoff: "17:30" },
  { bank: "Aracı A", ccy: "USD", since: "2026-12-10", rate: "0.0325", tax: "0", min: "0", cutoff: "19:45" },
];
export type Credit = { account: string; ccy: string; date: string; amount: D };
// Günlük nemayı hesaplar, deftere yazmaz. Gün D'nin kesim saatindeki bakiyesi D+1 günü 00:30'da
// getiri olarak yansır. Kaydedilen nema, o güne kadar hesaplananın yerine geçer.
export function accrue(b: Book, s: ReturnType<typeof replay>, now: Date) {
  const opened = b.history.at(-1)![0]!,
    [today, time] = now.toLocaleString("sv-SE", { timeZone: "Europe/Istanbul" }).split(" "),
    reached = time >= "00:30" ? today : nextDay(today, -1);
  return s.accounts.flatMap((a) => {
    const rules = yields.filter((y) => y.bank === a.bank && y.ccy === a.ccy);
    if (!rules.length) return [];
    const moves = s.entries
      .filter((e) => !past(e, opened))
      .flatMap((e) => fundedEffects(e, s.purchasePending.get(e.id)).filter((x) => x.account === a.name).map((x) => ({ e, free: x.free })));
    const start = num(b.cash.find((r) => r[0] === a.name)![3]);
    let credits: Credit[] = [],
      rule = rules[0],
      base = new D(0),
      daily = new D(0);
    for (let d = opened; d <= reached; d = nextDay(d)) {
      if (moves.some((m) => m.e.kind === "Nema" && m.e.date === d)) credits = [];
      rule = rules.findLast((y) => y.since <= d) ?? rules[0];
      // Kesimden sonra gelen para o gün sayılmaz, kesimden sonra çıkan para sayılır.
      const late = (m: (typeof moves)[number]) =>
        m.e.date === d && m.free.gt(0) && (/^\d\d:\d\d\b/.exec(m.e.note)?.[0] ?? "") >= rule.cutoff;
      base = start
        .plus(sum(moves.filter((m) => m.e.date <= d && !late(m)).map((m) => m.free)))
        .plus(sum(credits.map((c) => c.amount)));
      daily = base.gt(0) && base.gte(rule.min)
        ? base.times(rule.rate).div(365).times(new D(1).minus(rule.tax)).toDecimalPlaces(2)
        : new D(0);
      if (d < reached && daily.gt(0))
        credits.push({ account: a.name, ccy: a.ccy, date: nextDay(d), amount: daily });
    }
    return [{ account: a.name, ccy: a.ccy, rule, base, daily, credits, pending: a.pending }];
  });
}
// Her günün serveti: yatırımlar ve nakit, eksi emanet para ve borçlar. Açılıştan önceki nakit,
// açılış bakiyesinden kayıtlı işlemler geri alınarak bulunur. Kaydı olmayan gider ve transferler
// o günlerde görünmez. Döviz alımları, alışın yapıldığı günün kuruyla TL'den karşılanmış sayılır.
export function wealth(
  b: Book,
  s: ReturnType<typeof replay>,
  perf: Performance,
  archive: Archive,
  credits: Credit[] = [],
) {
  type Move = { date: string; ccy: string; amount: D | null };
  const opened = b.history.at(-1)![0]!,
    ccyOf = new Map(s.accounts.map((a) => [a.name, a.ccy])),
    opening = new Map<string, D>(),
    before: Move[] = [],
    after: Move[] = credits.map((c) => ({ date: c.date, ccy: c.ccy, amount: c.amount }));
  for (const r of b.cash) opening.set(r[2]!, num(r[3]).plus(num(r[4])).plus(opening.get(r[2]!) ?? 0));
  const trades = b.trades.map(filled).sort((x, y) => x[1]!.localeCompare(y[1]!) || Number(x[0]) - Number(y[0]));
  for (const t of trades) {
    const net = num(t[16] ?? t[12]);
    before.push({ date: t[1]!, ccy: t[8]!, amount: t[7] === "Alış" ? net.neg() : net });
  }
  for (const ccy of opening.keys()) {
    const own = before.filter((m) => m.ccy === ccy);
    if (ccy === "TRY" || !own.length) continue;
    const swap = (date: string, amount: D) =>
      before.push(
        { date, ccy, amount },
        { date, ccy: "TRY", amount: fxDeal(archive, ccy, date)?.times(amount).neg() ?? null },
      );
    let held = new D(0);
    for (const m of own) {
      held = held.plus(m.amount!);
      if (!held.isNegative()) continue;
      swap(m.date, held.neg());
      held = new D(0);
    }
    const rest = opening.get(ccy)!.minus(held);
    if (!rest.isZero()) swap(own.at(-1)!.date, rest);
  }
  for (const r of b.flows)
    if (r[3] === "Gerçekleşti") before.push({ date: r[0]!, ccy: r[5]!, amount: num(r[6]) });
  for (const e of s.entries)
    // Açılış öncesi harcama servet geçmişine girmez, yalnız Harcamalar sayfasında sayılır.
    for (const x of e.kind === "Harcama" && past(e, opened) ? [] : fundedEffects(e, s.purchasePending.get(e.id)))
      (past(e, opened) ? before : after).push({
        date: e.date,
        ccy: ccyOf.get(x.account)!,
        amount: x.free.plus(x.pending),
      });
  const links = s.entries.filter((e) => e.kind === "Emanet"),
    first = links.reduce<string | null>((d, e) => (!d || e.date < d ? e.date : d), null),
    other = links.length ? s.principal.minus(D.max(...links.map((e) => num(e.amount)))) : s.principal;
  const total = (xs: (D | null)[]) => (xs.some((x) => !x) ? null : sum(xs.map((x) => x!)));
  const heldAt = (ccy: string, d: string) => {
      const out = total(before.filter((m) => m.ccy === ccy && m.date > d).map((m) => m.amount));
      return (
        out &&
        opening.get(ccy)!.minus(out).plus(sum(after.filter((m) => m.ccy === ccy && m.date <= d).map((m) => m.amount!)))
      );
    },
    rateAt = (ccy: string, d: string) =>
      fxOn(archive.fx, ccy, d) ?? (d >= opened ? (s.accounts.find((a) => a.ccy === ccy)?.fx ?? null) : null);
  const cashAt = (d: string) =>
    total(
      [...opening.keys()].map((ccy) => {
        const held = heldAt(ccy, d);
        if (!held || held.isZero()) return held;
        const fx = rateAt(ccy, d);
        return fx && held.times(fx);
      }),
    );
  // İki bacak aynı TL bedeliyle eşleşir. Çaprazda bedel, çıkan dövizin işlem günü değeridir.
  // Komisyon kaynak bakiyesinden çıkar ve yalnız bir kez maliyete girer.
  const exchanges = s.entries.filter((e) => e.kind === "Döviz Alım/Satım").flatMap((e) => {
    const from = ccyOf.get(e.account)!, to = ccyOf.get(e.target)!,
      sold = num(e.amount), received = num(e.received), fee = num(e.fee),
      unit = to === "TRY" ? num(e.rate) : fxDeal(archive, from, e.date) ?? rateAt(from, e.date),
      price = to === "TRY" ? received : unit?.times(sold.plus(fee)) ?? null,
      fees = unit?.times(fee) ?? null;
    return [
      { date: e.date, ccy: from, qty: sold.plus(fee).neg(), amount: price?.neg() ?? null, fees: to === "TRY" ? fees : new D(0) },
      { date: e.date, ccy: to, qty: received, amount: price, fees },
    ];
  });
  // Mutabakatı günün değerleme kuruyla nakit akışı say, farkı kur getirisine ekleme.
  const cashFlows = exchanges.concat(s.entries.filter((e) => e.kind === "Kuruş farkı").map((e) => {
    const ccy = ccyOf.get(e.account)!, qty = reconciliation(e);
    return { date: e.date, ccy, qty, amount: rateAt(ccy, e.date)?.times(qty) ?? null, fees: new D(0) };
  }));
  const legs = (ccy: string, d: string) => cashFlows.filter((x) => x.ccy === ccy && x.date === d);
  // Hisseye aktarılan TL ile nakitten çıkan TL eşit olmalı. Aynı farkı iki kez sayma.
  const transfers = s.trades.flatMap((t) => {
    if (t[8] === "TRY" || !t[17]) return [];
    const day = t[1]!, ccy = t[8]!, rate = num(t[17]),
      deal = fxDeal(archive, ccy, day) ?? rateAt(ccy, day),
      qty = num(t[16] ?? t[12]).times(t[7] === "Alış" ? -1 : 1);
    return [{ day, ccy, qty, delta: qty.times(rate.minus(deal ?? rate)) }];
  });
  const adjustment = (ccy: string, day: string) => {
    const all = transfers.filter((t) => t.ccy === ccy && t.day === day),
      incoming = all.filter((t) => t.qty.gt(0));
    return { delta: sum(all.map((t) => t.delta)), income: sum(incoming.map((t) => t.delta)), units: sum(incoming.map((t) => t.qty)) };
  };
  // Önceki günden elde kalan nakit dövizin o günkü kur farkı. O gün gelen veya giden dövizde işlemde kullanılan
  // kurla günün kuru arasındaki fark da buradadır. withCash bunu yatırım sonucuna katar.
  const drift = (d: string) =>
    total(
      [...opening.keys()]
        .filter((ccy) => ccy !== "TRY")
        .map((ccy) => {
          const [held, end] = [heldAt(ccy, nextDay(d, -1)), heldAt(ccy, d)];
          if (!held || !end) return null;
          const swaps = legs(ccy, d), { delta } = adjustment(ccy, d);
          if (held.isZero() && end.isZero() && !swaps.length && delta.isZero()) return held;
          const [was, now] = [rateAt(ccy, nextDay(d, -1)), rateAt(ccy, d)],
            deal = fxDeal(archive, ccy, d) ?? now;
          if (!now || !deal || (!was && !held.isZero())) return null;
          const basis = total(swaps.map((x) => x.amount));
          if (!basis) return null;
          const rest = end.minus(held).minus(sum(swaps.map((x) => x.qty)));
          return held.times(now.minus(was ?? now)).plus(end.minus(held).times(now)).minus(rest.times(deal)).minus(basis).minus(delta);
        }),
    );
  const foreign = (d: string) =>
    new Map(
      [...opening.keys()]
        .filter((ccy) => ccy !== "TRY")
        .map((ccy) => [ccy, { qty: heldAt(ccy, d), rate: rateAt(ccy, d), swaps: legs(ccy, d), ...adjustment(ccy, d) }] as const),
    );
  const cards = (d: string) =>
    sum([
      ...s.entries
        .filter((e) => e.kind.startsWith("Kart") && e.date <= d)
        .reduce((open, e) => {
          const old = open.get(e.target) ?? new D(0);
          return open.set(e.target, e.kind === "Kart ödemesi" ? D.max(0, old.minus(e.amount)) : old.plus(e.amount));
        }, new Map<string, D>())
        .values(),
    ]);
  const paid = (d: string) =>
    sum(s.entries.filter((e) => e.kind === "Borç iadesi" && e.date <= d).map((e) => num(e.amount)));
  return perf.days.map((date, i) => {
    const invested = total(perf.tracks.map((t) => t.points[i].value)),
      cash = cashAt(date),
      // Bağ kurulmadan önce borcun tamamı düşülür. Para o gün alınmadıysa nakitte de yoktur.
      linked = first !== null && date >= first,
      lent = linked ? total(perf.tracks.map((t) => t.lent[i])) : new D(0),
      owed = (linked ? other : s.principal.minus(paid(date))).plus(cards(date));
    return {
      date,
      invested,
      cash,
      lent,
      owed,
      drift: i ? drift(date) : new D(0),
      foreign: foreign(date),
      value: invested && cash && lent && invested.plus(cash).minus(lent).minus(owed),
    };
  });
}
// Nakit döviz de bir yatırımdır. Her para birimi kendi maliyeti ve sonucuyla varlıkların yanına eklenir.
// Gelen döviz işlem bedeliyle maliyete girer, giden döviz ortalama maliyetle çıkar.
export function withCash(
  perf: Performance,
  worth: ReturnType<typeof wealth>,
  s: ReturnType<typeof replay>,
  archive: Archive,
): Performance {
  const { days } = perf,
    trades = [...s.trades].sort((a, b) => a[1]!.localeCompare(b[1]!) || Number(a[0]) - Number(b[0]));
  const tracks = [...worth[0].foreign.keys()].flatMap((ccy): Track[] => {
    const rows = worth.map((w) => w.foreign.get(ccy)!);
    if (rows.every((r) => r.qty?.isZero() && !r.swaps.length && r.delta.isZero())) return [];
    const unknown = rows.some((r) => !r.qty || r.swaps.some((x) => !x.amount) || (!r.rate && (!r.qty.isZero() || r.swaps.length))),
      flows: Track["flows"] = [],
      points: Point[] = [];
    let held = new D(0),
      cost = new D(0),
      gain = new D(0),
      before: D | null = null,
      since = days[0];
    rows.forEach((r, i) => {
      const qty = r.qty ?? new D(0),
        rate = r.rate ?? new D(0),
        deal = (i && fxDeal(archive, ccy, days[i])) || rate,
        move = qty.minus(held).minus(sum(r.swaps.map((x) => x.qty)));
      if (before) gain = gain.plus(held.times(rate.minus(before)));
      gain = gain.plus(move.times(rate.minus(deal))).minus(r.delta);
      if (held.isZero() && qty.gt(0)) since = days[i];
      const apply = (change: D, amount: D) => {
        const next = held.plus(change);
        cost = change.gt(0) ? cost.plus(amount) : held.gt(0) ? cost.times(next).div(held) : new D(0);
        held = next;
      };
      if (move.gt(0)) {
        const part = r.units.gt(0) ? r.income.times(D.min(move, r.units)).div(r.units) : new D(0);
        apply(move, move.times(deal).plus(part));
      }
      for (const x of r.swaps) {
        const amount = x.amount ?? new D(0);
        gain = gain.plus(x.qty.times(rate)).minus(amount);
        apply(x.qty, amount);
        flows.push({ day: i, order: x.qty.gt(0) ? -1 : trades.length, amount, qty: x.qty, time: null });
      }
      if (move.lt(0)) apply(move, move.times(deal));
      // Hisse alınırken önce döviz azalır, satılırken önce hisse azalır. Aynı para iki kez sayılmaz.
      let rest = move,
        spent = move.times(deal).plus(r.delta);
      trades.forEach((t, n) => {
        if (t[1] !== days[i] || t[8] !== ccy) return;
        const buy = t[7] === "Alış",
          net = num(t[16] ?? t[12]).times(buy ? -1 : 1),
          amount = net.times(perf.rates.get(t[0]!) ?? deal);
        flows.push({ day: i, order: n + (buy ? -0.5 : 0.5), amount, qty: net, time: null });
        rest = rest.minus(net);
        spent = spent.minus(amount);
      });
      if (!rest.isZero() || !spent.isZero())
        flows.push({ day: i, order: rest.gt(0) ? -1 : trades.length, amount: spent, qty: rest, time: null });
      held = qty;
      before = r.rate;
      points.push({ value: qty.times(rate), gain, guess: false });
    });
    const value = points.at(-1)!.value!,
      quote = archive.fx.findLast((p) => p.symbol === ccy && p.date <= days.at(-1)!),
      open = held.gt(0) ? value.minus(cost) : null,
      movedDay = quote ? days.indexOf(quote.date) : -1;
    const track: Track = {
      key: "Döviz / " + ccy,
      symbol: ccy,
      account: "Nakit ve takas",
      group: "Döviz",
      since,
      qty: held,
      cost,
      real: gain.minus(open ?? 0),
      fees: sum(rows.flatMap((r) => r.swaps.map((x) => x.fees ?? 0))),
      tax: new D(0),
      excluded: unknown ? "Kur eksik" : null,
      estimate: false,
      price: quote ? { ...quote, rank: 3 } : null,
      value: rows.at(-1)!.rate || held.isZero() ? value : null,
      open: unknown ? null : open,
      openPercent: open && !unknown && cost.gt(0) ? open.div(cost).times(100) : null,
      moved: null,
      movedDay,
      daily: null,
      dailyPercent: null,
      dailyGuess: false,
      points,
      lent: days.map(() => new D(0)),
      flows,
    };
    // Bugün elde olmayan döviz günlük sonuca girmez.
    if (!unknown && movedDay >= 0 && (held.gt(0) || movedDay === days.length - 1)) {
      const r = period([track], movedDay, movedDay);
      Object.assign(track, { moved: quote!.date, daily: r.gain, dailyPercent: r.percent });
    }
    return [track];
  });
  return { ...perf, tracks: [...perf.tracks, ...tracks] };
}
// Nema boşta duran paranın kazancıdır ve sonuca girer. Servete eklendiği günde, o günün kuruyla sayılır.
// Para nakitte durduğu için satırın değeri ve maliyeti yoktur, yüzdelerin bölündüğü sermayeyi değiştirmez.
export function withInterest(
  perf: Performance,
  b: Book,
  s: ReturnType<typeof replay>,
  archive: Archive,
  credits: Credit[] = [],
): Performance {
  const { days } = perf,
    ccyOf = new Map(s.accounts.map((a) => [a.name, a.ccy])),
    all = [
      ...b.flows.filter((r) => r[2] === "Nema" && r[3] === "Gerçekleşti").map((r) => ({ date: r[0]!, ccy: r[5]!, amount: num(r[6]) })),
      ...s.entries.filter((e) => e.kind === "Nema").map((e) => ({ date: e.date, ccy: ccyOf.get(e.account)!, amount: num(e.amount) })),
      ...credits,
    ].filter((x) => x.date <= days.at(-1)!);
  const tracks = [...new Set(all.map((x) => x.ccy))].map((ccy): Track => {
    const own = all
        .filter((x) => x.ccy === ccy)
        .map((x) => ({ date: x.date, fx: ccy === "TRY" ? new D(1) : fxDeal(archive, ccy, x.date), amount: x.amount })),
      unknown = own.some((x) => !x.fx),
      upTo = (d: string) => sum(own.filter((x) => x.date <= d).map((x) => x.amount.times(x.fx ?? 0))),
      points = days.map((d) => ({ value: new D(0), gain: upTo(d), guess: false }));
    return {
      key: "Nema / " + ccy,
      symbol: ccy === "TRY" ? "Nema" : "Nema " + ccy,
      account: "Nakit ve takas",
      group: "Nema",
      since: own.reduce((d, x) => (x.date < d ? x.date : d), days.at(-1)!),
      qty: new D(0),
      cost: new D(0),
      real: points.at(-1)!.gain,
      fees: new D(0),
      tax: new D(0),
      excluded: unknown ? "Kur eksik" : null,
      estimate: false,
      price: null,
      value: new D(0),
      open: null,
      openPercent: null,
      moved: null,
      movedDay: -1,
      daily: null,
      dailyPercent: null,
      dailyGuess: false,
      points,
      lent: days.map(() => new D(0)),
      flows: [],
    };
  });
  return { ...perf, tracks: [...perf.tracks, ...tracks] };
}
// Para yatırıma değil para piyasası fonuna konsaydı ne olurdu? Varlığın her alışında aynı tutarla fon alınır,
// satışında fonun aynı oranı satılır. Fon kârından stopaj düşülür, zararından düşülmez.
// Elde duran fonun kendi kârı da stopaj öncesidir, onun karşısında satılmamış bölümden stopaj düşülmez.
// Sonuç varlık başına gün gün kârdır. O günlerin fon fiyatı yoksa boş kalır.
const FUND_TAX = new D("0.175");
export function parked(perf: Performance, archive: Archive, fund: string) {
  const rows = archive.prices.filter((p) => p.symbol === fund).sort((a, b) => a.date.localeCompare(b.date));
  let k = -1;
  const prices = perf.days.map((d) => {
    while (rows[k + 1]?.date <= d) k++;
    return rows[k]?.date >= nextDay(d, -FX_DAYS) ? num(rows[k].price) : null;
  });
  const net = (x: D) => (x.gt(0) ? x.times(new D(1).minus(FUND_TAX)) : x);
  return new Map(
    perf.tracks.map((t) => {
      // Boştaki para iki durumda da nema kazanırdı.
      if (t.group === "Nema") return [t.key, t.points.map((p) => p.gain)] as const;
      const flows = [...t.flows].sort((a, b) => a.day - b.day || a.order - b.order);
      let next = 0,
        held = new D(0),
        units = new D(0),
        cost = new D(0),
        real = new D(0),
        lost = false;
      const gains = perf.days.map((_, i) => {
        const price = prices[i];
        for (; flows[next]?.day === i; next++) {
          const { qty, amount } = flows[next];
          if (!price) lost = true;
          else if (qty.gt(0)) {
            held = held.plus(qty);
            units = units.plus(amount.div(price));
            cost = cost.plus(amount);
          } else if (held.gt(0)) {
            const left = held.plus(qty),
              part = left.lt("0.00001") ? new D(1) : qty.neg().div(held);
            real = real.plus(net(units.times(price).minus(cost).times(part)));
            units = units.times(new D(1).minus(part));
            cost = cost.times(new D(1).minus(part));
            held = part.eq(1) ? new D(0) : left;
          }
        }
        if (lost || (!price && units.gt(0))) return null;
        if (!price) return real;
        const open = units.times(price).minus(cost);
        return real.plus(t.group === "TEFAS Fon" ? open : net(open));
      });
      return [t.key, gains] as const;
    }),
  );
}

export const spendingKinds = [
  "Market",
  "Yemek / Restoran",
  "Kahve / Kafe",
  "Sigara / Tütün",
  "Ulaşım",
  "Alışveriş",
  "Dijital hizmetler",
  "Fatura",
  "Eczane / Sağlık",
  "Kişisel bakım",
  "Eğlence",
  "Kart aidatı",
  "Diğer",
];
// Asistanın okuyup onaydan sonra eklediği kart ekstresi. replaces, yerini aldığı toplu kayıtların ayıdır.
export type Statement = {
  id: string;
  card: string;
  closes: string;
  due: string;
  debt: string;
  replaces: string | null;
  lines: { date: string; month: string; name: string; category: string; amount: string; installment: string | null; financing: boolean }[];
};
// Kullanıcının düzenlemesi. target, toplu kaydı (card:sıra) veya ekstre satırını (line:ekstre:sıra) gösterir.
export type ExpenseEdit = { target: string; name: string; category: string; amount: string; excluded: boolean };
export type SpendingData = { statements: Statement[]; edits: ExpenseEdit[]; seen: number };
// Her kartın son ekstresi ve kalan borcu. Kesimden sonra girilen kart ödemeleri düşülür.
export const bills = (statements: Statement[], entries: Entry[]) =>
  [...new Map([...statements].sort((a, b) => a.closes.localeCompare(b.closes)).map((x) => [x.card, x])).values()].map((x) => {
    const paid = sum(entries.filter((e) => e.kind === "Kart ödemesi" && e.target === x.card && e.date >= x.closes).map((e) => num(e.amount)));
    return { ...x, left: D.max(0, new D(x.debt).minus(paid)) };
  });
export type Expense = { basisDate?: string; pending?: boolean; month: string; date: string | null; name: string; category: string; amount: D | null; from: string; entry?: Entry; installment?: string | null; key?: string; excluded?: boolean; original?: { name: string; category: string; amount: D } };
// Ay ay harcama. İade ve indirim eksi tutarla gelir. Kart ödemesi ve nakit avans anaparası harcama değildir. Nakit harcamanın kategorisi target alanındadır.
// Dövizli harcama işlem gününün resmî kuruyla çevrilir, kuru yoksa ayın toplamı boş kalır.
export function spending(
  s: { entries: Entry[]; accounts: { name: string; ccy: string }[] },
  cards: Row[],
  archive: Archive | undefined,
  today: string,
  data?: SpendingData | null,
  basis: "payment" | "transaction" = "payment",
) {
  const statements = data?.statements ?? [],
    edits = new Map(data?.edits.map((e) => [e.target, e])),
    replaced = new Set(statements.map((x) => x.replaces)),
    summary = cards.map((r, i) => ({ r, key: `card:${i + 1}` })).filter((x) => !replaced.has(x.r[1]!)),
    lines = statements.flatMap((x) => x.lines.map((l, i) => ({
      ...l,
      month: basis === "payment" ? x.due.slice(0, 7) : l.month,
      basisDate: basis === "payment" ? x.due : l.installment ? x.closes : l.date,
      from: x.card, key: `line:${x.id}:${i + 1}` }))),
    loans = [
      ...summary.filter(({ r }) => r[7] === "Finansman anaparası").map(({ r }) => ({ month: r[1]!, amount: r[3]! })),
      ...lines.filter((l) => l.financing),
    ];
  const items: Expense[] = [
    ...[
      ...lines.filter((l) => !l.financing).map((l) => ({ ...l, amount: new D(l.amount) })),
      ...summary
        .filter(({ r }) => r[7] !== "Finansman anaparası")
        .map(({ r, key }) => ({ key, month: basis === "transaction" && r[5] ? r[5].slice(0, 7) : r[1]!,
          date: r[5] ?? null, basisDate: basis === "transaction" ? r[5] ?? undefined : undefined,
          name: r[0]!, category: r[2]!, amount: new D(r[3]!), from: r[4] === "KartA" || r[4] === "KartB" ? r[4] : "Kredi Kartı" })),
    ].map((x) => {
      const e = edits.get(x.key);
      return e
        ? { ...x, name: e.name, category: e.category, amount: new D(e.amount), excluded: e.excluded, original: { name: x.name, category: x.category, amount: x.amount } }
        : x;
    }),
    ...s.entries
      .filter((e) => e.kind === "Harcama" || e.kind === "Kart harcaması")
      .map((e) => {
        const ccy = s.accounts.find((a) => a.name === e.account)?.ccy ?? "TRY",
          rate = ccy === "TRY" ? new D(1) : archive ? fxDeal(archive, ccy, e.date) : null,
          card = e.kind === "Kart harcaması";
        return {
          month: e.date.slice(0, 7),
          basisDate: e.date,
          pending: card && basis === "payment",
          date: e.date,
          name: e.note,
          category: (!card && e.target) || "Diğer",
          amount: rate && num(e.amount).times(rate),
          from: card ? e.target : e.account,
          entry: e,
        };
      }),
  ].sort((a, b) => (b.date ?? b.month).localeCompare(a.date ?? a.month));
  const pending = items.filter((x) => x.pending),
    booked = items.filter((x) => !x.pending),
    last = [...booked, ...loans].reduce((end, x) => x.month > end ? x.month : end, today.slice(0, 7));
  const present = today.slice(0, 7),
    months = [];
  for (let m = [...booked, ...loans].reduce((x, i) => (i.month < x ? i.month : x), present); m <= last; m = nextDay(m + "-28", 4).slice(0, 7)) {
    const inside = booked.filter((x) => x.month === m),
      valid = inside.filter((x) => !x.excluded),
      { total: net, categories } = expenseSummary(valid);
    months.push({
      month: m,
      items: inside,
      total: net,
      throughDay: valid.length && valid.every((x) => x.basisDate)
        ? expenseTotal(valid.filter((x) => x.basisDate!.slice(8) <= today.slice(8))) : null,
      categories,
      loans: sum(loans.filter((x) => x.month === m).map((x) => x.amount)),
    });
  }
  // Bitmemiş ay ve kaydı olmayan ay ortalamayı düşürmez.
  const full = months.filter((m) => m.month < present && m.items.length);
  return {
    items,
    pending,
    pendingTotal: expenseTotal(pending),
    months,
    average: full.length > 1 && full.every((m) => m.total) ? sum(full.map((m) => m.total!)).div(full.length) : null,
  };
}

export const cardName = (name: string) =>
  name === "KartA" ? "Kart A" : name === "KartB" ? "Kart B" : name;

export function expenseTotal(items: Expense[]) {
  const valid = items.filter((x) => !x.excluded);
  return valid.some((x) => !x.amount) ? null : sum(valid.map((x) => x.amount!));
}

function groupTotals(items: Expense[], key: "category" | "from") {
  const groups = new Map<string, Expense[]>();
  for (const row of items) {
    const name = row[key];
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name)!.push(row);
  }
  return new Map([...groups].map(([name, rows]) => [name, expenseTotal(rows)]));
}

export function expenseSummary(items: Expense[]) {
  const total = expenseTotal(items),
    categories = [...groupTotals(items.filter((x) => !x.excluded), "category")]
      .map(([name, value]) => ({ name, total: value, share: total?.gt(0) && value?.gt(0) ? value.div(total).times(100) : null }))
      .sort((a, b) => a.total && b.total ? b.total.cmp(a.total) : Number(!!b.total) - Number(!!a.total));
  return { items, total, categories };
}

// Hesaplama, arama sonrasında görünür kalan satırların ham tutarlarıyla yapılır.
export function expenseOrder(items: Expense[], key: "category" | "from" | "amount", direction: number) {
  const totals = key === "amount" ? null : groupTotals(items, key);
  const compare = (a: D | null, b: D | null, sign: number) =>
    a && b ? sign * a.cmp(b) : Number(!!b) - Number(!!a);
  return (a: Expense, b: Expense) => {
    if (key === "amount") return compare(a.amount, b.amount, direction);
    return compare(totals!.get(a[key])!, totals!.get(b[key])!, direction)
      || a[key].localeCompare(b[key], "tr") || compare(a.amount, b.amount, -1);
  };
}

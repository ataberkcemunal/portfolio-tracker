import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, afterEach, expect, it } from "vitest";
import { replay, spending, type Book, type Entry } from "../lib/engine";
import { amend, append, canonical, fixOf, unpack } from "../lib/journal";
import { propose } from "../lib/propose";

// Bütün değerler uydurmadır.
const owner = "00000000-0000-4000-8000-000000000001",
  stranger = "00000000-0000-4000-8000-000000000002",
  gate = "synthetic-gate-synthetic-gate-synthetic";
const day = "2020-01-01";
const trade = (
  seq: number,
  bank: string,
  symbol: string,
  side: string,
  ccy: string,
  qty: string,
  net: string | null,
  tax: string | null,
  close: string | null = null,
) => [
  String(seq),
  day,
  seq === 1 ? "14:43" : seq === 2 ? "03:31:55" : null,
  seq < 3 ? "Emir" : null,
  bank,
  "Pazar",
  symbol,
  side,
  ccy,
  qty,
  "1.500",
  net,
  net ?? "40",
  "0.10",
  tax,
  tax === null ? "Eksik" : "Doğrulandı",
  net,
  ccy === "TRY" ? "1" : null,
  "Sentetik",
  "https://example.test/" + seq,
  qty,
  close,
];
const book: Book = canonical({
  version: 1,
  source: "synthetic",
  trades: [
    trade(1, "Kurum A", "AAA", "Alış", "TRY", "10.500000000000000001", "100.10", "0"),
    trade(2, "Kurum B", "BBB", "Alış", "USD", "2.000001", "50", "0"),
    trade(3, "Kurum B", "BBB", "Satış", "USD", "2", "60", "0", "close"),
    trade(4, "Kurum A", "CCC", "Alış", "TRY", "5", "40", "0"),
    trade(5, "Kurum A", "CCC", "Satış", "TRY", "5", null, null),
  ],
  marks: [
    ["AAA", "Kurum A", "TRY", "10.5", "10.500000000000000001", "9.53", null, "100.10", "120.00", "2.5", "117.5", "19.90", "-0.0155", day, "Not", "https://example.test/m"],
  ],
  cash: [
    ["A TL", "Kurum A", "TRY", "500.00", "0", "1", "500", day, "", "https://example.test/c1"],
    ["B TL", "Kurum B", "TRY", "100", "0", "1"],
    ["B USD", "Kurum B", "USD", "0", "10", "5"],
    ["B USDT", "Kurum B", "USDT", "0", "0", null],
  ],
  debt: [["Borç", "Kişi", "TRY", "200", "0", "200", "Açık", null, null, null]],
  flows: [
    [day, "14:43", "Maaş", "Gerçekleşti", "Kurum B", "TRY", "90", "1", "2020-01", "", "https://example.test/f", "90", "90", false as unknown as string, null, null],
    ["2020-02-15", null, "Maaş", "Planlandı", "Kurum B", "TRY", "90"],
  ],
  cards: [["Kalem", "2020-01-01", "Market", "-12.30", "Bilinmiyor", null, null, "Toplu"]],
  history: [[day, "770.00", "200", null, "2.5", "570.00", "567.50", null, null, "Kısmi", "", null]],
  issues: [["Konu", "Açık", "Açıklama"]],
  diff: [["Tablo", "AAA", "Alan", null, "0"]],
  events: [],
});
const event = (id: string, kind: Entry["kind"], more: Partial<Entry> = {}): Entry => ({
  id, date: "2020-02-01", kind, account: "A TL", target: "", amount: "20", note: "", ...more,
});
const everyKind: Entry[] = [
  event("1", "Maaş"),
  event("2", "Harcama", { amount: "5.50" }),
  event("3", "Masraf İadesi"),
  event("4", "Transfer", { target: "B TL" }),
  event("5", "Borç iadesi"),
  event("6", "Takas", { account: "B USD", amount: "4" }),
  event("7", "Kart açılış borcu", { target: "Kart X" }),
  event("8", "Kart harcaması", { target: "Kart X" }),
  event("9", "Kart ödemesi", { target: "Kart X" }),
  event("10", "Alış", { symbol: "NEW", qty: "3.000000000000000001", fee: "0.10", tax: "0" }),
  event("11", "Satış", { symbol: "NEW", qty: "1", fee: "0", tax: "0.01", lot: "15" }),
  event("12", "Fiyat", { symbol: "AAA", amount: "12.345678901234567890".slice(0, 20), tax: "1" }),
  event("13", "Kur", { account: "B USD", amount: "5.2" }),
  event("96", "Nema", { amount: "3" }),
  event("97", "Nema", { date: "2019-12-20", amount: "4" }),
  event("98", "Emanet", { date: "2019-12-20", symbol: "AAA", amount: "1" }),
  event("99", "Harcama", { date: "2019-12-20", target: "Diğer", amount: "7" }),
];

// Supabase'in bu migration'ların dayandığı parçaları. Varsayılan geniş yetkiler bilerek taklit edilir.
const platform = `
    create role anon; create role authenticated; create role service_role;
    create schema auth; create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    create schema storage; create table storage.buckets(id text primary key,name text,public boolean);
    create table storage.objects(id uuid,bucket_id text,name text); alter table storage.objects enable row level security;
    create function storage.foldername(name text) returns text[] language sql immutable as $$ select string_to_array(name,'/') $$;
    grant usage on schema auth,public to anon,authenticated;
    alter default privileges in schema public grant all on tables to anon,authenticated;
    alter default privileges in schema public grant execute on functions to anon,authenticated;
    insert into auth.users values('${owner}'),('${stranger}');
`;

let db: PGlite;
beforeAll(async () => {
  db = new PGlite();
  await db.exec(platform);
  for (const file of ["001_journal", "002_ledger", "003_corrections", "004_prices", "005_opening_corrections", "006_trade_corrections", "007_interest", "008_entrusted", "009_bars", "010_statements", "011_proposals", "012_backdated_spending", "013_live_quotes", "20261215215322_job_live_quotes", "20261216075112_currency_exchange", "20261216082258_trade_fx",
    "20261216083411_trade_rates_key",
    "20261216155229_cash_expenses", "20261216170939_reconciliation"])
    await db.exec(readFileSync(`supabase/migrations/${file}.sql`, "utf8"));
  await db.query("insert into vault_app.owner(uid,gate_hash) values($1,decode($2,'hex'))", [
    owner,
    createHash("sha256").update(gate).digest("hex"),
  ]);
}, 60000);
afterAll(() => db.close());
// Her test geri alınan bir işlem içinde çalışır.
beforeEach(() => db.exec("begin"));
afterEach(() => db.exec("rollback"));

async function as<T>(who: string | null, secret: string, run: () => Promise<T>) {
  await db.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.headers',$2,true)", [
    who ?? "",
    JSON.stringify({ "x-portfolio-gate": secret }),
  ]);
  await db.exec(who ? "set local role authenticated" : "set local role anon");
  const result = await run();
  await db.exec("reset role");
  return result;
}
// Beklenen hata işlemi bozmasın diye kayıt noktası kullanılır.
async function denied(run: () => Promise<unknown>, message: RegExp) {
  await db.exec("savepoint attempt");
  await expect(run()).rejects.toThrow(message);
  await db.exec("rollback to savepoint attempt");
}
const save = (revision: number, next: unknown) =>
  db
    .query<{ r: number | null }>("select public.save_journal($1,$2::jsonb) as r", [revision, JSON.stringify(next)])
    .then((x) => x.rows[0].r);
const load = () =>
  db.query<{ revision: number; book: Book }>("select revision,book from public.journals").then((x) => x.rows[0]);
const mine = <T>(run: () => Promise<T>) => as(owner, gate, run);

it("stores and rebuilds an opening book without loss", async () => {
  replay(book);
  await mine(async () => {
    expect(await save(0, book)).toBe(1);
    const back = await load();
    expect(back).toEqual({ revision: 1, book });
    expect(replay(back.book).net?.toString()).toBe(replay(book).net?.toString());
  });
});
it("round-trips every movement kind and keeps the engine result", async () => {
  const next = append(book, everyKind);
  await mine(async () => {
    await save(0, book);
    expect(await save(1, next)).toBe(2);
    const back = await load();
    expect(back.book).toEqual(next);
    expect(JSON.parse(JSON.stringify(replay(back.book)))).toEqual(JSON.parse(JSON.stringify(replay(next))));
  });
  const { rows } = await db.query("select action,movement_count from vault_app.revisions order by revision");
  expect(rows).toEqual([
    { action: "Açılış", movement_count: 0 },
    { action: "Hareket", movement_count: everyKind.length },
  ]);
});
const correct = (revision: number, next: Book, seq: number, extra = {}) => {
  const t = next.trades.find((x) => x[0] === String(seq))!;
  const fix = { date: t[1], time: t[2], qty: t[9], price: t[10], gross: t[12], fee: t[13], tax: t[14], net: t[16], status: t[15], note: t[18] };
  return db
    .query<{ r: number | null }>("select public.correct_trade($1,$2,$3::jsonb) as r", [revision, seq, JSON.stringify({ ...fix, ...extra })])
    .then((x) => x.rows[0].r);
};
it("lets only the owner correct opening trades and keeps the original row", async () => {
  await mine(() => save(0, book));
  const was = fixOf(book.trades[4]),
    first = amend(book, { ...was, time: "14:21", tax: "1.75", note: "Sentetik düzeltme" }),
    second = amend(first, { ...fixOf(first.trades[4]), tax: "", gross: "41" }),
    third = amend(second, { ...fixOf(second.trades[3]), date: "2019-12-31", fee: "0.2" });
  await denied(() => as(stranger, gate, () => correct(1, first, 5)), /denied/);
  await denied(() => as(owner, "yanlis", () => correct(1, first, 5)), /denied/);
  await denied(() => as(null, gate, () => correct(1, first, 5)), /permission denied/);
  await denied(() => mine(() => correct(1, first, 99).catch((e) => { throw e; })), /trade|undefined/);
  await denied(() => mine(() => correct(1, first, 5, { net: "1" })), /amounts/);
  await mine(async () => {
    expect(await correct(7, first, 5)).toBe(null);
    expect(await correct(1, first, 5)).toBe(2);
    expect((await load()).book).toEqual(first);
    // Bilinen stopaj yeniden bilinmiyor yapılabilir.
    expect(await correct(2, second, 5)).toBe(3);
    expect((await load()).book).toEqual(second);
    expect(await correct(3, third, 4)).toBe(4);
    expect((await load()).book).toEqual(third);
    expect(await save(4, append(third, everyKind))).toBe(5);
  });
  expect((await db.query("select withholding_tax,traded_on::text from public.opening_trades where sequence=5")).rows).toEqual([
    { withholding_tax: null, traded_on: day },
  ]);
  await denied(() => db.query("delete from public.opening_corrections"), /değiştirilemez/);
  expect((await db.query("select action from vault_app.revisions order by revision")).rows.map((x) => (x as { action: string }).action)).toEqual([
    "Açılış",
    "Düzeltme",
    "Düzeltme",
    "Düzeltme",
    "Hareket",
  ]);
});
it("keeps earlier corrections when the owner path is added", async () => {
  const old = new PGlite();
  await old.exec(platform);
  for (const file of ["001_journal", "002_ledger", "003_corrections", "004_prices", "005_opening_corrections"])
    await old.exec(readFileSync(`supabase/migrations/${file}.sql`, "utf8"));
  await old.query("insert into vault_app.owner(uid,gate_hash) values($1,decode($2,'hex'))", [owner, createHash("sha256").update(gate).digest("hex")]);
  await old.query("insert into public.portfolios(owner_id,format_version,source_ref,revision) values($1,1,'synthetic',1)", [owner]);
  await old.query("select vault_app.insert_opening($1,$2::jsonb)", [owner, JSON.stringify(book)]);
  await old.query("select vault_app.correct_opening($1,1,5,'2020-01-01','14:21',1.75,'Hesaplandı','Sentetik oran',$2,'Giderildi')", [owner, book.issues[0][0]]);
  const build = () => old.query<{ b: Book }>("select public.build_book($1) as b", [owner]).then((x) => x.rows[0].b);
  const before = await build();
  expect([before.trades[4][14], before.trades[4][16], before.issues[0][1]]).toEqual(["1.75", "38.15", "Çözüldü"]);
  await old.exec(readFileSync("supabase/migrations/006_trade_corrections.sql", "utf8"));
  expect(await build()).toEqual(before);
  await old.close();
}, 60000);
it("cancels and corrects without touching the original rows", async () => {
  const rows = [
    event("1", "Maaş", { amount: "50" }),
    event("2", "Kart açılış borcu", { target: "Kart X" }),
    event("3", "Alış", { symbol: "NEW", qty: "2", fee: "0", tax: "0", date: "2020-02-03" }),
    event("4", "İptal", { corrects: "2", date: "2020-02-05" }),
    event("5", "Kart açılış borcu", { target: "Kart X", amount: "30", date: "2020-02-03" }),
    event("6", "Maaş", { amount: "40", corrects: "1", date: "2020-01-15" }),
    event("7", "İptal", { amount: "40", corrects: "6", date: "2020-02-05" }),
    event("8", "Maaş", { amount: "45", corrects: "6" }),
  ];
  await mine(async () => {
    await save(0, book);
    let next = book;
    for (const [i, row] of rows.entries()) {
      next = append(next, [row]);
      expect(await save(i + 1, next)).toBe(i + 2);
    }
    const back = (await load()).book;
    expect(back).toEqual(next);
    expect(replay(back).salary.toString()).toBe("135");
    const bad = (e: Entry) => save(rows.length + 1, { ...next, events: [...next.events, e] });
    await denied(() => bad(event("9", "İptal")), /check/);
    await denied(() => bad(event("9", "İptal", { corrects: "yok" })), /foreign key/);
    await denied(() => bad(event("9", "İptal", { corrects: "9" })), /check/);
    await denied(() => bad(event("9", "İptal", { corrects: "2" })), /unique/);
    await denied(() => bad(event("9", "İptal", { corrects: "4" })), /correction/);
    await denied(() => bad(event("9", "İptal", { corrects: "1", amount: "50" })), /correction/);
    await denied(() => bad(event("9", "İptal", { corrects: "8", amount: "1" })), /correction/);
    await denied(() => bad(event("9", "Maaş", { corrects: "1" })), /unique/);
    await denied(() => bad(event("9", "Maaş", { date: "2020-02-02" })), /date order/);
    // Açılış öncesi harcama sıranın dışındadır, açılıştan sonraki geç tarihli harcama değildir.
    await denied(() => bad(event("9", "Harcama", { date: "2020-02-02" })), /date order/);
  });
});
it("later migrations keep a filled ledger identical", async () => {
  const old = new PGlite();
  await old.exec(platform);
  for (const file of ["001_journal", "002_ledger"])
    await old.exec(readFileSync(`supabase/migrations/${file}.sql`, "utf8"));
  await old.query("insert into vault_app.owner(uid,gate_hash) values($1,decode($2,'hex'))", [
    owner,
    createHash("sha256").update(gate).digest("hex"),
  ]);
  await old.query("select set_config('request.jwt.claim.sub',$1,false),set_config('request.headers',$2,false)", [
    owner,
    JSON.stringify({ "x-portfolio-gate": gate }),
  ]);
  await old.query("select public.save_journal(0,$1::jsonb)", [JSON.stringify(book)]);
  await old.query("select public.save_journal(1,$1::jsonb)", [
    JSON.stringify(append(book, everyKind.filter((e) => !["Nema", "Emanet"].includes(e.kind) && e.id !== "99"))),
  ]);
  const read = async () => (await old.query("select revision,book from public.journals")).rows;
  const before = await read();
  for (const file of ["003_corrections", "004_prices", "005_opening_corrections", "006_trade_corrections", "007_interest", "008_entrusted", "009_bars", "010_statements", "011_proposals", "012_backdated_spending", "013_live_quotes", "20261215215322_job_live_quotes", "20261216075112_currency_exchange", "20261216082258_trade_fx",
    "20261216083411_trade_rates_key",
    "20261216155229_cash_expenses", "20261216170939_reconciliation"]) {
    await old.exec(readFileSync(`supabase/migrations/${file}.sql`, "utf8"));
    expect(await read()).toEqual(before);
  }
  const grants = await old.query(
    "select has_function_privilege('anon','public.build_book(uuid)','execute') as a,has_function_privilege('authenticated','vault_app.insert_movements(uuid,jsonb,integer,integer)','execute') as b",
  );
  expect(grants.rows).toEqual([{ a: false, b: false }]);
  await old.close();
}, 60000);
// Yedek dosyası, boş veritabanına sitedeki ilk aktarımla aynı yoldan yüklenir.
async function restore(file: string) {
  const source = unpack(file).book;
  replay(source);
  return mine(async () => {
    expect(await save(0, canonical(source))).toBe(1);
    return (await load()).book;
  });
}
const digest = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value, (_, v) =>
    v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v,
  )).digest("hex");
it("a downloaded backup with corrections restores into an empty database", async () => {
  const full = append(append(book, everyKind), [
    event("14", "Maaş", { corrects: "1", amount: "25" }),
    event("15", "İptal", { corrects: "3" }),
  ]);
  const back = await restore(JSON.stringify(full));
  expect(back).toEqual(canonical(full));
  for (const method of ["Ortalama", "FIFO", "Lot"] as const)
    expect(digest(replay(back, method))).toBe(digest(replay(full, method)));
  // Geri yüklenen defter kullanılmaya devam edebilir.
  await mine(async () => expect(await save(1, append(back, [event("16", "Maaş")]))).toBe(2));
});
// Gerçek yedek: BACKUP=private/portfolio.json pnpm test. Tutarlar yazdırılmaz.
it.skipIf(!process.env.BACKUP)("BACKUP file restores without loss", async () => {
  const file = readFileSync(process.env.BACKUP!, "utf8"),
    source = canonical(unpack(file).book);
  const back = await restore(file);
  expect(digest(back)).toBe(digest(source));
  for (const method of ["Ortalama", "FIFO", "Lot"] as const)
    expect(digest(replay(back, method))).toBe(digest(replay(source, method)));
  const { rows } = await db.query<{ h: string }>("select md5(public.build_book($1)::text) as h", [owner]);
  process.stderr.write(`Yedek doğrulandı: ${back.trades.length} işlem, ${back.events.length} hareket, md5 ${rows[0].h}\n`);
});
it("price archive is owner-only, append-only and lossless", async () => {
  const price = (more = {}) => ({ symbol: "AAA", provider: "Kaynak", price: "1.234567", currency: "TRY", quality: "NAV", date: "2020-02-03", ...more });
  const store = (prices: object[], fx: object[] = []) =>
    db.query<{ n: number }>("select public.save_prices($1::jsonb) as n", [JSON.stringify({ prices, fx })]).then((r) => r.rows[0].n);
  const archive = () => db.query<{ a: unknown }>("select public.read_prices() as a").then((r) => r.rows[0].a);
  const rate = price({ symbol: "USD", quality: "Resmî günlük", price: "6.5" });
  await mine(async () => {
    await save(0, book);
    expect(await store([price()], [rate])).toBe(2);
    // Aynı gün ikinci kez yazılmaz, ilk kayıt korunur.
    expect(await store([price({ price: "9" })], [rate])).toBe(0);
    expect(await archive()).toEqual({ prices: [price()], fx: [rate], bars: [] });
    expect((await load()).book).toEqual(book);
    await denied(() => store([price({ symbol: "YOK" })]), /null value/);
    await denied(() => store([price({ date: "2999-01-01" })]), /format/);
    await denied(() => store([price({ quality: "Canlı" })]), /format/);
    await denied(() => store([price({ date: "2020-02-04", price: "0" })]), /check/);
    await denied(() => db.query("insert into public.market_prices(provider) values('x')"), /permission denied/);
  });
  expect(await as(stranger, gate, archive)).toEqual({ prices: [], fx: [], bars: [] });
  expect(await as(owner, "wrong", archive)).toEqual({ prices: [], fx: [], bars: [] });
  await denied(() => as(owner, "wrong", () => store([])), /denied/);
  await denied(() => as(stranger, gate, () => store([])), /denied/);
  await denied(() => as(null, gate, archive), /permission denied/);
  await denied(() => as(null, gate, () => store([])), /permission denied/);
});
it("last live quotes are owner-only, never go back in time and only today's are read", async () => {
  const now = new Date(),
    at = (minutes: number) => new Date(now.getTime() + minutes * 60000).toISOString(),
    quote = (more = {}) => ({ kind: "price", symbol: "AAA", provider: "Kaynak", price: "12.5", currency: "TRY", quality: "Gecikmeli", at: at(-10), ...more });
  const store = (list: object[]) => db.query<{ n: number }>("select public.save_live($1::jsonb) as n", [JSON.stringify(list)]).then((r) => r.rows[0].n);
  const read = () => db.query<{ a: { live: { symbol: string; price: string; time: string }[]; rates: { symbol: string; rows: [number, string][] }[] } }>("select public.read_live() as a").then((r) => r.rows[0].a);
  await mine(async () => {
    await save(0, book);
    expect(await store([quote(), quote({ kind: "rate", symbol: "USD", price: "6.5", quality: "Canlı" })])).toBe(2);
    // Daha eski fiyat yenisinin yerine geçmez, yenisi geçer.
    expect(await store([quote({ price: "11", at: at(-20) })])).toBe(0);
    expect(await store([quote({ price: "13", at: at(-5) })])).toBe(1);
    const { live, rates } = await read();
    expect(live.map((x) => [x.symbol, x.price, x.time])).toEqual([["AAA", "13", at(-5)]]);
    expect(rates).toEqual([{ symbol: "USD", provider: "Kaynak", currency: "TRY", rows: [[Math.floor(Date.parse(at(-10)) / 1000), "6.5"]] }]);
    // Sahip de tabloya doğrudan yazamaz.
    await denied(() => db.query("update public.live_quotes set price=1"), /permission denied/);
    await denied(() => store([quote({ at: at(60) })]), /format/);
    await denied(() => store([quote({ quality: "NAV" })]), /check/);
    await denied(() => store([quote({ price: "0" })]), /check/);
    await denied(() => store([quote({ symbol: "A A" })]), /check/);
    await denied(() => db.query("insert into public.live_quotes(owner_id) values($1)", [owner]), /permission denied/);
  });
  // Bugünün kaydı yalnız sahibe döner.
  expect(await as(stranger, gate, read)).toEqual({ live: [], rates: [] });
  expect(await as(owner, "wrong", read)).toEqual({ live: [], rates: [] });
  // Dünkü kayıt açılışta dönmez, yerini resmî kapanış alır.
  await db.query("update public.live_quotes set observed_at=observed_at-interval '2 days'");
  expect(await mine(read)).toEqual({ live: [], rates: [] });
  await denied(() => as(owner, "wrong", () => store([quote()])), /denied/);
  await denied(() => as(stranger, gate, () => store([quote()])), /denied/);
  await denied(() => as(null, gate, read), /permission denied/);
});
it("the price job reads the book and writes only prices with its own key", async () => {
  const secret = "ab".repeat(32),
    now = Math.floor(Date.now() / 1000),
    old = Math.floor(Date.UTC(2020, 1, 3, 10) / 1000),
    rows = [[old, "1.10"], [old + 900, "1.20"], [old + 86400, "1.30"], [now - 1800, "2.00"], [now - 900, "2.10"]],
    payload = (list: unknown[]) => JSON.stringify({ prices: [], fx: [], bars: [{ symbol: "AAA", provider: "K", currency: "TRY", rows: list }] });
  await mine(() => save(0, book));
  await db.query("insert into vault_app.price_job(secret_hash) values(sha256(convert_to($1,'UTF8')))", [secret]);
  const job = async <T>(run: () => Promise<T>) => {
    await db.exec("set local role service_role");
    const r = await run();
    await db.exec("reset role");
    return r;
  };
  const write = (list: unknown[], key = secret) =>
    db.query<{ n: number }>("select public.job_save($1,$2::jsonb) as n", [key, payload(list)]).then((r) => r.rows[0].n);
  await db.exec("grant usage on schema public to service_role");
  const cache = (time: number, key = secret) =>
    db.query<{ n: number }>("select public.job_save($1,$2::jsonb) as n", [key, JSON.stringify({
      live: [{ kind: "price", symbol: "AAA", provider: "K", price: "12", currency: "TRY", quality: "Canlı", at: new Date(time).toISOString() }],
    })]).then((r) => r.rows[0].n);
  const at = Date.now();
  expect(await job(() => cache(at))).toBe(1);
  expect(await job(() => cache(at))).toBe(0);
  expect(await job(() => cache(at - 1000))).toBe(0);
  expect(await mine(() => db.query("select public.read_live()->'live'->0->>'symbol' as symbol"))).toMatchObject({ rows: [{ symbol: "AAA" }] });
  await denied(() => job(() => cache(at, "cd".repeat(32))), /denied/);
  await denied(() => job(() => cache(at + 600000)), /format/);
  await denied(() => mine(() => cache(at)), /permission denied/);
  expect(await job(() => write(rows))).toBe(5);
  expect(await job(() => write(rows))).toBe(0);
  const seen = await job(() =>
    db.query<{ r: { book: Book; archive: { bars: { rows: unknown }[] } } }>("select public.job_read($1) as r", [secret]).then((r) => r.rows[0].r),
  );
  expect(seen.book).toEqual(book);
  // Kırk günden eski günlerin yalnız son dilimi döner.
  expect(seen.archive.bars[0].rows).toEqual(rows.slice(1));
  const since = (t: number) =>
    mine(() => db.query<{ a: { bars: { rows: unknown }[] } }>("select public.read_prices(to_timestamp($1)) as a", [t]).then((r) => r.rows[0].a.bars));
  expect((await since(now - 1000))[0].rows).toEqual([[now - 900, "2.10"]]);
  expect(await since(now)).toEqual([]);
  await denied(() => job(() => write(rows, "cd".repeat(32))), /denied/);
  await denied(() => job(() => write(rows, "")), /denied/);
  await denied(() => job(() => write([[now + 3600, "1"]])), /format/);
  await denied(() => mine(() => write(rows)), /permission denied/);
  await denied(() => mine(() => db.query("select * from vault_app.price_job")), /permission denied/);
  await denied(() => db.query("delete from public.market_bars"), /değiştirilemez/);
  expect((await mine(load)).book).toEqual(book);
});
it("unknown tax stays null in storage", async () => {
  await mine(() => save(0, book));
  const { rows } = await db.query("select withholding_tax,net_amount from public.opening_trades where sequence=5");
  expect(rows).toEqual([{ withholding_tax: null, net_amount: null }]);
});
it("rejects stale revisions, rewritten history and duplicate movements", async () => {
  const one = append(book, [event("1", "Maaş")]);
  await mine(async () => {
    await save(0, book);
    expect(await save(0, book)).toBeNull();
    await save(1, one);
    expect(await save(1, one)).toBeNull();
    const two = append(one, [event("2", "Maaş")]);
    await denied(() => save(2, { ...two, source: "changed" }), /append only/);
    await denied(() => save(2, { ...two, events: [{ ...two.events[0], amount: "21" }, two.events[1]] }), /append only/);
    await denied(() => save(2, one), /append only/);
    await denied(() => save(2, { ...one, events: [one.events[0], one.events[0]] }), /unique/);
    expect((await load()).revision).toBe(2);
  });
});
it("rejects values the tables cannot hold exactly", async () => {
  await mine(async () => {
    await save(0, book);
    const bad = (e: object) => save(1, { ...book, events: [{ ...event("1", "Maaş"), ...e }] });
    const cent = { kind: "Kuruş farkı", amount: "0.01", target: "Azalış", note: "Örnek dekont" };
    await denied(() => bad({ ...cent, amount: "0.02" }), /movements_reconciliation_check/);
    await denied(() => bad({ ...cent, note: "12:30 az" }), /movements_reconciliation_check/);
    await denied(() => save(1, { ...book, events: ["1", "2"].map((id) => ({ ...event(id, "Maaş"), ...cent })) }), /duplicate reconciliation/);
    await denied(() => bad({ amount: "NaN" }), /check|violates/);
    await denied(() => bad({ amount: "0" }), /check|violates/);
    await denied(() => bad({ amount: "-5" }), /check|violates/);
    await denied(() => bad({ amount: "1.0000000000000000001" }), /check|violates/);
    await denied(() => bad({ amount: "007" }), /lossy/);
    await denied(() => bad({ unexpected: "x" }), /lossy/);
    await denied(() => bad({ account: "Yok" }), /unknown account/);
    await denied(() => bad({ kind: "Harcama", account: "Yok", target: "Market" }), /unknown account/);
    await denied(() => bad({ account: "Nakit" }), /movements_cash_source/);
    await denied(() => bad({ kind: "Transfer", target: "Yok" }), /check|violates/);
    await denied(() => bad({ kind: "Transfer", target: "A TL" }), /check|violates/);
    await denied(() => bad({ kind: "Alış", symbol: "NEW", qty: "1", fee: "0" }), /check|violates/);
    await denied(
      () => save(1, { ...book, events: [event("1", "Maaş"), event("2", "Maaş", { date: "2020-01-31" })] }),
      /date order/,
    );
  });
});
it("only the owner with the server gate can read or write", async () => {
  await mine(() => save(0, book));
  const tables = await db.query<{ name: string }>(
    "select c.relname as name from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in('r','v')",
  );
  expect(tables.rows.length).toBe(26);
  for (const { name } of tables.rows) {
    const count = () => db.query<{ n: number }>(`select count(*)::int as n from public.${name}`).then((r) => r.rows[0].n);
    await denied(() => as(null, gate, count), /permission denied/);
    expect(await as(stranger, gate, count), name).toBe(0);
    expect(await as(owner, "wrong", count), name).toBe(0);
  }
  await denied(() => as(null, gate, () => save(1, book)), /permission denied/);
  await denied(() => as(stranger, gate, () => save(0, book)), /denied/);
  await denied(() => as(owner, "wrong", () => save(0, book)), /denied/);
  await denied(() => as(owner, gate, () => db.query("select * from vault_app.revisions")), /permission denied/);
});
it("owner cannot bypass save_journal", async () => {
  await mine(() => save(0, book));
  for (const sql of [
    "update public.portfolios set revision=9",
    "delete from public.opening_trades",
    "insert into public.institutions(owner_id,name) values('" + owner + "','X')",
    "select vault_app.insert_opening('" + owner + "','{}')",
  ])
    await denied(() => mine(() => db.query(sql)), /permission denied/);
});
it("confirmed rows are immutable even for the administrator", async () => {
  await mine(() => save(0, append(book, [event("1", "Maaş")])));
  for (const sql of [
    "update public.movements set amount=1",
    "delete from public.opening_trades",
    "update public.accounts set name='x'",
    "truncate vault_app.revisions",
  ])
    await denied(() => db.query(sql), /değiştirilemez/);
});
it("every table has row level security", async () => {
  const { rows } = await db.query(
    "select relname from pg_class c join pg_namespace n on n.oid=c.relnamespace where nspname in('public','vault_app') and relkind='r' and not relrowsecurity",
  );
  expect(rows).toEqual([]);
});
it("deployment checks report no exposure", async () => {
  const { rows } = await db.query(readFileSync("supabase/checks.sql", "utf8"));
  expect(rows).toEqual([
    {
      unprotected_tables: 0,
      overexposed_tables: 0,
      anonymous_can_write: false,
      anonymous_can_build: false,
      public_bucket: false,
      users: 2,
      books: 0,
      movements: 0,
    },
  ]);
});
it("migration carries a filled opening journal over and keeps the original", async () => {
  // Excel aktarımı gibi kısa satırlar: sondaki boş alanlar yok.
  const short = JSON.parse(JSON.stringify(book)) as Book;
  for (const row of short.trades) if (row[21] === null) row.pop();
  const run = async (events: Entry[]) => {
    const old = new PGlite();
    await old.exec(platform);
    await old.exec(readFileSync("supabase/migrations/001_journal.sql", "utf8"));
    await old.query("insert into vault_app.owner(uid,gate_hash) values($1,'x')", [owner]);
    const stored = { ...short, events };
    await old.query("insert into public.journals(owner_id,revision,book) values($1,1,$2::jsonb)", [owner, JSON.stringify(stored)]);
    await old.query("insert into vault_app.audit(owner_id,revision,book) values($1,1,$2::jsonb)", [owner, JSON.stringify(stored)]);
    return old;
  };
  const migration = readFileSync("supabase/migrations/002_ledger.sql", "utf8");
  const filled = await run([]);
  await filled.exec(migration);
  expect((await filled.query("select revision,book from public.journals")).rows).toEqual([{ revision: 1, book }]);
  expect((await filled.query("select book from vault_app.legacy_journals")).rows).toEqual([{ book: short }]);
  expect((await filled.query("select book from vault_app.legacy_audit")).rows).toEqual([{ book: short }]);
  expect((await filled.query("select * from vault_app.revisions")).rows).toHaveLength(1);
  await filled.close();
  const moved = await run([event("1", "Maaş")]);
  await expect(moved.exec(migration)).rejects.toThrow(/yeni hareket/);
  await moved.exec("rollback");
  expect((await moved.query("select * from public.journals")).rows).toHaveLength(1);
  await moved.close();
}, 60000);
it("statements are added by the administrator only, must add up and keep old revisions", async () => {
  const line = (amount: string, more = {}) => ({ date: "2020-01-20", name: "Örnek", category: "Market", amount, ...more }),
    statement = { card: "Kart", closes_on: "2020-02-05", due_on: "2020-02-15", carried: "10", debt: "139.50", lines: [line("100.00"), line("-20.50"), line("50", { installment: "2/6" })] },
    add = (x: object) => db.query("select vault_app.add_statement($1)", [JSON.stringify(x)]),
    list = async () => (await db.query<{ r: { statements: { id: string; debt: string; lines: { month: string; amount: string }[] }[] } }>("select public.read_spending() r")).rows[0].r.statements;
  await denied(() => add({ ...statement, debt: "139.51" }), /total/);
  await add(statement);
  await denied(() => add(statement), /duplicate/);
  const [read] = await as(owner, gate, list);
  expect(read).toMatchObject({ card: "Kart", closes: "2020-02-05", due: "2020-02-15", debt: "139.50", replaces: null });
  // Taksit ekstrenin ayında, diğerleri harcandığı ayda sayılır.
  expect(read.lines.map((l) => [l.month, l.amount])).toEqual([["2020-01", "100.00"], ["2020-01", "-20.50"], ["2020-02", "50"]]);
  await add({ ...statement, correction: true, debt: "110", lines: [line("100")] });
  const fixed = await as(owner, gate, list);
  expect(fixed).toHaveLength(1);
  expect(fixed[0].lines).toHaveLength(1);
  expect((await db.query("select * from public.statements")).rows).toHaveLength(2);
  expect(await as(stranger, gate, list)).toEqual([]);
  await denied(() => as(owner, gate, () => add(statement)), /denied/);
  await denied(() => db.exec("delete from public.statement_lines"), /./);
});
it("expense edits are append only, owner only and reject stale screens", async () => {
  await db.query("select vault_app.add_statement($1)", [JSON.stringify({ card: "Kart", closes_on: "2020-02-05", due_on: "2020-02-15", carried: "0", debt: "100", lines: [{ date: "2020-01-20", name: "Örnek", category: "Market", amount: "100" }] })]);
  type Read = { statements: { id: string }[]; edits: { target: string; category: string; amount: string; excluded: boolean }[]; seen: number };
  const read = async () => (await db.query<{ r: Read }>("select public.read_spending() r")).rows[0].r,
    start = await as(owner, gate, read),
    target = `line:${start.statements[0].id}:1`,
    save = (seen: number, more = {}) =>
      db.query("select public.save_expense_edits($1)", [JSON.stringify({ seen, edits: [{ target, name: "Yeni", category: "Ulaşım", amount: "90.50", excluded: false, ...more }] })]);
  expect(start).toMatchObject({ edits: [], seen: 0 });
  await as(owner, gate, () => save(0));
  const one = await as(owner, gate, read);
  expect(one.edits).toMatchObject([{ target, category: "Ulaşım", amount: "90.50", excluded: false }]);
  await denied(() => as(owner, gate, () => save(0)), /conflict/);
  await denied(() => as(owner, gate, () => save(one.seen, { target: "card:99999" })), /target/);
  await denied(() => as(owner, gate, () => save(one.seen, { amount: "0" })), /check/);
  await denied(() => as(stranger, gate, () => save(one.seen)), /denied/);
  await denied(() => as(null, gate, () => save(one.seen)), /denied/);
  await as(owner, gate, () => save(one.seen, { excluded: true }));
  expect((await as(owner, gate, read)).edits).toMatchObject([{ excluded: true }]);
  expect((await db.query("select * from public.expense_edits")).rows).toHaveLength(2);
  expect((await as(stranger, gate, read)).edits).toEqual([]);
});
// Sohbetten kayıt kapısı. Ağ çağrısı ve anahtar kasası taklit edilir, denetimi gerçek kod yapar.
const jobKey = "ab".repeat(32);
async function gateway() {
  await db.exec(`create schema net; create table net.sent(url text,headers jsonb,body jsonb);
    create function net.http_post(url text,headers jsonb,body jsonb,timeout_milliseconds integer) returns bigint language sql as $$ insert into net.sent values($1,$2,$3); select 1::bigint $$;
    create schema vault; create table vault.decrypted_secrets(name text,decrypted_secret text);`);
  await db.query("insert into vault.decrypted_secrets values('journal_job',$1)", [jobKey]);
  await db.query("insert into vault_app.journal_job(secret_hash,url) values(sha256(convert_to($1,'UTF8')),'https://example.test/journal')", [jobKey]);
}
const one = <T>(sql: string, args: unknown[]) => db.query<{ r: T }>(sql, args).then((x) => x.rows[0].r);
let made = 0;
async function prepare(request: unknown, archive?: import("../lib/engine").Archive) {
  const id = await one<string>("select vault_app.prepare_entries($1::jsonb) as r", [JSON.stringify(request)]);
  await db.exec("set local role service_role");
  const data = await one<{ request: unknown; book: Book; prices: never[] }>("select public.proposal_read($1,$2) as r", [jobKey, id]);
  let result: object;
  try {
    result = propose(data.book, data.request, data.prices, () => "kapi-" + ++made, archive);
  } catch (e) {
    result = { problem: (e as Error).message };
  }
  await db.query("select public.proposal_result($1,$2,$3::jsonb)", [jobKey, id, JSON.stringify(result)]);
  await db.exec("reset role");
  const state = await one<{ durum: string; sorun: string | null; onizleme: { uyarilar: string[]; hesaplar: { hesap: string; once: string; sonra: string }[] } }>("select vault_app.read_proposal($1) as r", [id]);
  return { id, ...state };
}
const commit = (id: string) => one<{ durum: string; surum: number }>("select vault_app.save_proposal($1) as r", [id]);
const buy = { kind: "Alış", date: "2020-02-01", account: "A TL", symbol: "AAA", qty: "2", amount: "20.00", fee: "0.10", tax: "0", time: "14:35" };

it("locks historical and new rates only after confirmation without changing balances", async () => {
  await db.exec("grant usage on schema public to service_role");
  await mine(() => save(0, book));
  await gateway();
  const archive = { prices: [], fx: [day, buy.date].map((date) =>
    ({ symbol: "USD", date, price: "6", quality: "Resmî günlük" as const, provider: "TCMB", currency: "TRY" })) };
  const sec = Date.parse(day + "T03:30:00+03:00") / 1000;
  expect((await prepare({ lockRates: true, quotes: [{ symbol: "USD", rows: [[sec + 1, "7"]] }] }, archive)).durum).toBe("Reddedildi");
  const quote = await prepare({ lockRates: true, quotes: [{ symbol: "USD", rows: [[sec, "7"]] }] }, archive);
  expect(quote.durum).toBe("Hazır");
  expect((await load()).book).toEqual(book);
  await commit(quote.id);
  const locked = (await load()).book;
  expect(locked.trades[1][17]).toBe("7");
  expect(locked.trades[2][17]).toBe("6");
  expect(replay(locked).accounts).toEqual(replay(book).accounts);
  expect((await prepare({ lockRates: true }, archive)).durum).toBe("Reddedildi");
  const next = await prepare({ entries: [{ kind: "Takas", date: buy.date, account: "B USD", amount: "10" },
    { ...buy, account: "B USD", symbol: "BBB", amount: "5", qty: "1" }] }, archive);
  expect(next.durum).toBe("Hazır");
  await commit(next.id);
  expect((await load()).book.events[1]).toMatchObject({ tradeFx: "6", fxSource: "TCMB " + buy.date });
  await denied(() => db.exec("update public.trade_rates set rate=9"), /Kesinleşmiş kayıt değiştirilemez: trade_rates/);
});

it("exchanges are atomic, reversible and validated through the gateway", async () => {
  await db.exec("grant usage on schema public to service_role");
  await mine(() => save(0, book));
  await gateway();
  const swap = { kind: "Döviz Alım/Satım", date: buy.date, account: "A TL", target: "B USD", amount: "10.01", received: "2", rate: "5.004", fee: "1" };
  for (const bad of [{ target: "B TL" }, { rate: "6" }, { fee: "500" }, { fee: "" }, { received: "0" }])
    expect((await prepare({ entries: [{ ...swap, ...bad }] })).durum).toBe("Reddedildi");
  const ready = await prepare({ entries: [swap] });
  expect(ready.onizleme.hesaplar).toMatchObject([{ sonra: "488.99" }, { sonra: "2" }]);
  expect((await load()).book).toEqual(book);
  await commit(ready.id);
  const first = (await load()).book.events[0];
  expect(first).toMatchObject(swap);
  await commit((await prepare({ entries: [{ ...swap, corrects: first.id, fee: "0" }] })).id);
  const corrected = (await load()).book;
  expect(replay(corrected).accounts[0].free.toString()).toBe("489.99");
  await commit((await prepare({ entries: [{ kind: "İptal", date: buy.date, corrects: corrected.events[1].id }] })).id);
  expect(replay((await load()).book).accounts).toEqual(replay(book).accounts);
});

it("the gateway saves only the previewed entry, once", async () => {
  await db.exec("grant usage on schema public to service_role");
  await mine(() => save(0, book));
  await gateway();
  const ready = await prepare({ entries: [buy] });
  expect(ready).toMatchObject({ durum: "Hazır", sorun: null });
  expect(ready.onizleme.hesaplar).toMatchObject([{ hesap: "A TL", once: "500", sonra: "479.9" }]);
  // Önizleme defteri değiştirmez.
  expect((await load()).book).toEqual(book);
  expect(await commit(ready.id)).toMatchObject({ durum: "Kaydedildi", surum: 2 });
  const { book: now, revision } = await load();
  expect(revision).toBe(2);
  expect(now.events).toMatchObject([{ kind: "Alış", symbol: "AAA", qty: "2", amount: "20.00", note: "14:35" }]);
  expect(replay(now).accounts[0].free.toString()).toBe("479.9");
  await denied(() => commit(ready.id), /zaten eklendi/);
  // Aynı kayıt yeniden hazırlanırsa uyarı çıkar.
  expect((await prepare({ entries: [buy] })).onizleme.uyarilar.join()).toMatch(/iki kez/);
  // Düzeltme ve iptal eski kaydı silmez.
  const id = now.events[0].id,
    fixed = await prepare({ entries: [{ ...buy, amount: "30", corrects: id }] });
  await commit(fixed.id);
  const second = (await load()).book.events[1];
  expect(second).toMatchObject({ corrects: id, amount: "30" });
  await commit((await prepare({ entries: [{ kind: "İptal", date: "2020-02-02", corrects: second.id }] })).id);
  const last = (await load()).book;
  expect(last.events).toHaveLength(3);
  expect(replay(last).accounts[0].free.toString()).toBe("500");
  // Site aynı defterden devam eder.
  await mine(async () => expect(await save(4, append(last, [event("99", "Maaş", { date: "2020-02-03" })]))).toBe(5));
});
it("the gateway records spending before the opening for statistics only", async () => {
  await db.exec("grant usage on schema public to service_role");
  await mine(() => save(0, book));
  await gateway();
  await commit((await prepare({ entries: [{ ...buy, date: "2020-02-03" }] })).id);
  const was = replay((await load()).book),
    early = { kind: "Harcama", date: "2019-12-20", account: "A TL", target: "Diğer", amount: "600", note: "Sentetik eski harcama" };
  // Açılıştaki bakiyeden büyük tutar bile reddedilmez, çünkü para açılıştan önce çıkmıştır.
  const ready = await prepare({ entries: [early] });
  expect(ready).toMatchObject({ durum: "Hazır", sorun: null });
  expect(ready.onizleme.hesaplar).toEqual([]);
  await commit(ready.id);
  const now = (await load()).book,
    after = replay(now);
  expect(after.accounts.map((a) => a.free.toString())).toEqual(was.accounts.map((a) => a.free.toString()));
  expect(after.net?.toString()).toBe(was.net?.toString());
  const months = spending(after, [], undefined, "2020-02-10").months;
  expect(months.find((m) => m.month === "2019-12")!.total!.toString()).toBe("600");
  expect((await prepare({ entries: [early] })).onizleme.uyarilar.join()).toMatch(/iki kez/);
  // Açılış ve sonrasında kural aynıdır: bakiye yetmezse reddedilir, son hareketten eskiye yazılamaz.
  expect((await prepare({ entries: [{ ...early, date: "2020-02-03" }] })).sorun).toMatch(/Bakiye/);
  expect((await prepare({ entries: [{ ...early, date: "2020-02-02", amount: "1" }] })).sorun).toMatch(/Tarih/);
});
it("the gateway rejects broken, stale and expired requests", async () => {
  await db.exec("grant usage on schema public to service_role");
  await mine(() => save(0, book));
  await gateway();
  const reason = async (more: object) => {
    const x = await prepare({ entries: [{ ...buy, ...more }] });
    await denied(() => commit(x.id), /denetimden geçmedi/);
    return x.durum + ": " + x.sorun;
  };
  expect(await reason({ amount: "9000" })).toMatch(/Reddedildi: Bakiye/);
  expect(await reason({ kind: "Satış", qty: "999" })).toMatch(/Negatif pozisyon/);
  expect(await reason({ tax: "" })).toMatch(/tax eksik/);
  expect(await reason({ amount: 20 })).toMatch(/metin/);
  expect(await reason({ account: "Yok" })).toMatch(/Hesap bulunamadı/);
  expect(await reason({ date: "2999-01-01" })).toMatch(/Tarih/);
  expect(await reason({ kind: "Kart harcaması" })).toMatch(/ekstreyle/);
  expect(await reason({ fiyat: "10" })).toMatch(/kullanılmayan alan/);
  const stale = await prepare({ entries: [buy] }),
    old = await prepare({ entries: [buy] });
  await db.query("update vault_app.proposals set created_at=now()-interval '31 minutes' where id=$1", [old.id]);
  await denied(() => commit(old.id), /süresi doldu/);
  await mine(() => save(1, append(book, [event("1", "Maaş")])));
  await denied(() => commit(stale.id), /Defter bu arada değişti/);
  expect((await load()).book.events).toHaveLength(1);
});
it("the gateway corrects an opening trade and is closed to everyone else", async () => {
  await db.exec("grant usage on schema public to service_role");
  await mine(() => save(0, book));
  await gateway();
  const x = await prepare({ fix: { seq: "5", tax: "1.5" } });
  expect(x.durum).toBe("Hazır");
  await commit(x.id);
  expect((await load()).book).toEqual(amend(book, { ...fixOf(book.trades[4]), tax: "1.5" }));
  const id = x.id;
  for (const who of [owner, stranger, null])
    for (const sql of ["select vault_app.prepare_entries('{}')", `select vault_app.save_proposal('${id}')`, `select vault_app.read_proposal('${id}')`, "select * from vault_app.proposals", `select public.proposal_read('${jobKey}','${id}')`, `select public.proposal_result('${jobKey}','${id}','{}')`])
      await denied(() => as(who, gate, () => db.query(sql)), /permission denied/);
  await db.exec("set local role service_role");
  await denied(() => db.query("select public.proposal_read($1,$2)", ["cd".repeat(32), id]), /denied/);
  await denied(() => db.query(`select vault_app.save_proposal('${id}')`), /permission denied/);
  await db.exec("reset role");
});
const tradeArchive = { prices: [], fx: [{ symbol: "USD", currency: "TRY", quality: "Resmî günlük" as const, date: buy.date, price: "6", provider: "TCMB" }] };
it("the gateway warns about a likely typing mistake", () => {
  const price = { symbol: "BBB", provider: "Örnek", price: "180", currency: "USD", quality: "Kapanış" as const, date: "2020-01-31" },
    request = (amount: string) => ({ entries: [{ kind: "Maaş", date: "2020-02-01", account: "B TL", amount: "1" }, { kind: "Takas", date: "2020-02-01", account: "B USD", amount: "10" }, { ...buy, account: "B USD", symbol: "BBB", qty: "0.05", amount, fee: "0" }] }),
    run = (amount: string) => propose(book, request(amount), [price], () => "x" + ++made, tradeArchive).summary.uyarilar;
  expect(run("9")).toEqual([]);
  expect(run("5.4").join()).toMatch(/birim fiyatı 108 USD, son bilinen fiyat 180 USD/);
});
it("the gateway accepts a buy whose unit price does not terminate", () => {
  // 10 / 3 sonsuz ondalık verir. Önizleme geçmeli ve site hesabı (performance) bozulmamalı.
  const request = { entries: [{ kind: "Takas", date: "2020-02-01", account: "B USD", amount: "10" }, { ...buy, account: "B USD", symbol: "BBB", qty: "3", amount: "10", fee: "0" }] },
    p = propose(book, request, [], () => "n" + ++made, tradeArchive);
  expect(p.entries).toHaveLength(2);
  expect(p.summary.adetler).toContainEqual(expect.objectContaining({ sembol: "BBB", sonra: "3" }));
});

it("round trips accountless cash, warns on duplicates and preserves cancellation history", async () => {
  await db.exec("grant usage on schema public to service_role");
  await mine(() => save(0, book));
  await gateway();
  const cash = { kind: "Harcama", date: "2020-02-02", account: "Nakit", amount: "987.65", target: "Market" };
  const submit = (row: object) => prepare({ entries: [row] });
  for (const row of [{ ...cash, account: "Yok" }, { ...cash, target: "Yok" },
    { ...cash, amount: "0" }, { ...cash, date: "2999-05-10" }, { ...buy, account: "Nakit" }])
    expect((await submit(row)).durum).toBe("Reddedildi");
  await commit((await submit({ kind: "Maaş", account: "A TL", date: "2020-02-03", amount: "1" })).id);
  const before = (await load()).book, first = await submit(cash);
  expect(first.onizleme.hesaplar).toEqual([]);
  expect((await load()).book).toEqual(before);
  await commit(first.id);
  const after = (await load()).book;
  expect(after.events.at(-1)).toMatchObject(cash);
  expect((await submit(cash)).onizleme.uyarilar.join()).toContain("iki kez");
  const fix = await submit({ ...cash, corrects: after.events.at(-1)!.id, amount: "912", date: "2020-02-06" });
  await commit(fix.id);
  const fixed = (await load()).book;
  expect(replay(fixed).spent.toString()).toBe("912");
  await commit((await submit({ kind: "Maaş", account: "A TL", date: "2020-02-04", amount: "1" })).id);
  const cancel = await submit({ kind: "İptal", date: "2020-02-07", corrects: fixed.events.at(-1)!.id });
  expect(cancel.onizleme.hesaplar).toEqual([]);
  await commit(cancel.id);
  const final = (await load()).book;
  expect(final.events).toHaveLength(5);
  expect(replay(final).spent.toString()).toBe("0");
});

it("requires evidence and limits active reconciliations through corrections and cancellations", async () => {
  await db.exec("grant usage on schema public to service_role");
  await mine(() => save(0, book));
  await gateway();
  const row = { kind: "Kuruş farkı", date: "2020-02-02", account: "A TL", amount: "0.01", target: "Artış", note: "Örnek dekont" };
  const submit = (x: object) => prepare({ entries: [x] });
  for (const extra of [{ amount: "0.02" }, { target: "Yok" }, { note: "az", time: "12:10" }, { note: "" }, { fee: "1" }])
    expect((await submit({ ...row, ...extra })).durum).toBe("Reddedildi");
  const first = await submit(row);
  expect(first.onizleme.hesaplar).toHaveLength(1);
  await commit(first.id);
  expect((await submit(row)).durum).toBe("Reddedildi");
  const prev = (await load()).book.events.at(-1)!;
  expect(prev).toMatchObject(row);
  await commit((await submit({ ...row, corrects: prev.id, target: "Azalış" })).id);
  const fixed = (await load()).book.events.at(-1)!;
  await commit((await submit({ kind: "İptal", date: row.date, corrects: fixed.id })).id);
  expect(replay((await load()).book).accounts).toEqual(replay(book).accounts);
  expect((await submit(row)).durum).toBe("Hazır");
});

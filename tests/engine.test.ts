import { it, expect, vi, afterEach } from "vitest";
import { attribution, ledger, num, performance, replay, type Entry, type Book, type Row } from "../lib/engine";
import { append, parseCsv, validateChange } from "../lib/journal";
import { GET, PUT } from "../app/api/book/route";
const day = "2020-01-01";
function tx(
  id: number,
  buy: boolean,
  q: string,
  value: string,
  fee = "0",
  tax: string | null = "0",
): Row {
  return [
    String(id),
    day,
    null,
    null,
    "A",
    null,
    "XYZ",
    buy ? "Alış" : "Satış",
    "TRY",
    q,
    null,
    value,
    value,
    fee,
    tax,
    "Manuel",
    tax == null
      ? null
      : String(Number(value) + (buy ? 1 : -1) * (Number(fee) + Number(tax))),
    "1",
  ];
}
const b: Book = {
  version: 1,
  source: "test",
  trades: [],
  marks: [],
  cash: [
    ["A", "A", "TRY", "500", "100", "1"],
    ["B", "B", "TRY", "100", "0", "1"],
  ],
  debt: [["loan", "", "TRY", "200", "0", "200"]],
  history: [[day, "700", "200", null, "0", "500", "500"]],
  cards: [],
  issues: [],
  diff: [],
  events: [],
  flows: [[day, null, "Maaş", "Planlandı", "A", "TRY", "123"]],
};
const enter = (kind: Entry["kind"], amount = "20"): Entry => ({
  id: kind,
  date: day,
  kind,
  amount,
  account: "A",
  target: "B",
  note: "",
});
const run = (...events: Entry[]) => replay({ ...b, events });
it("planned and actual salary", () => {
  expect(run().salary.toString()).toBe("0");
  expect(run(enter("Maaş")).net?.toString()).toBe("520");
  expect(run(enter("Maaş")).trades).toHaveLength(0);
});
it("expense", () => expect(run(enter("Harcama")).net?.toString()).toBe("480"));
it("reimbursement", () =>
  expect(run(enter("Masraf İadesi")).salary.toString()).toBe("0"));
it("card payment settles liability once", () => {
  const s = run(enter("Kart harcaması"), enter("Kart ödemesi"));
  expect(s.net?.toString()).toBe("480");
  expect(s.spent.toString()).toBe("20");
});
it("debt principal", () => {
  const s = run(enter("Borç iadesi", "200"));
  expect(s.debt.toString()).toBe("0");
  expect(s.net?.toString()).toBe("500");
});
it("transfer", () => {
  const s = run(enter("Transfer"));
  expect(s.accounts.map((a) => a.free.toString())).toEqual(["480", "120"]);
  expect(s.net?.toString()).toBe("500");
});
it("settlement", () => expect(run(enter("Takas")).cash.toString()).toBe("700"));
it("disallows short", () =>
  expect(() => ledger([tx(1, false, "1", "3")])).toThrow());
it("reopen and fees", () => {
  const [p] = ledger([
    tx(1, true, "1", "8", "1"),
    tx(2, false, "1", "15", "1"),
    tx(3, true, "1", "5", "1"),
  ]);
  expect(p.cost?.toString()).toBe("6");
  expect(p.real?.toString()).toBe("5");
});
it("partial, FIFO and specific lots", () => {
  const a = [
    tx(1, true, "2", "20"),
    tx(2, true, "2", "40"),
    tx(3, false, "1", "30"),
  ];
  a[2][22] = "2";
  expect(ledger(a)[0].cost?.toString()).toBe("45");
  expect(ledger(a, "FIFO")[0].cost?.toString()).toBe("50");
  expect(ledger(a, "Lot")[0].cost?.toString()).toBe("40");
});
it("mixed currencies with missing FX", () => {
  const a = [
    tx(1, true, "1", "8"),
    tx(2, true, "0.00004217", "1"),
    tx(3, false, "1", "10"),
  ];
  a[1][8] = "USD";
  a[1][17] = null;
  expect(ledger(a)[0].qty.toFixed()).toBe("0.00004217");
  expect(ledger(a, "Ortalama", true)[0].real).toBeNull();
});
it("unknown tax is not zero", () =>
  expect(
    ledger([tx(1, true, "1", "10"), tx(2, false, "1", "12", "0", null)])[0]
      .real,
  ).toBeNull());
it("tax only once after sale", () => {
  const s = run(
    { ...enter("Alış"), symbol: "A", qty: "2", fee: "0", tax: "0" },
    { ...enter("Fiyat", "15"), symbol: "A", tax: "2" },
    { ...enter("Satış", "30"), symbol: "A", qty: "2", fee: "0", tax: "2" },
  );
  expect(s.net?.toFixed()).toBe("508");
  expect(s.tax.toFixed()).toBe("0");
});
it("non-terminating unit price stays a valid decimal", () => {
  // 100 / 3 sonsuz ondalık verir. Birim fiyat num() sınırını (18 basamak) aşmamalı.
  const s = run({ ...enter("Alış", "100"), symbol: "XYZ", qty: "3", fee: "0", tax: "0" });
  const price = s.trades[0][10]!;
  expect(price).toBe("33.333333333333333333");
  expect(() => num(price)).not.toThrow();
  expect(s.trades[0][11]).toBe("100");
  expect(ledger(s.trades)[0].cost?.toFixed()).toBe("100");
  expect(() => performance({ trades: s.trades }, [], { prices: [], fx: [] }, [], day)).not.toThrow();
});
it("duplicate import blocked but distinct identical rows retained", async () => {
  const a = await parseCsv(
    "date;kind;account;target;amount;note;symbol;qty;fee;tax\n2020-01-01;Maaş;A;;1;;;;;\n2020-01-01;Maaş;A;;1;;;;;",
  );
  expect(run(...a).net?.toString()).toBe("502");
  expect(() => run(...a, ...a)).toThrow();
});
it("history is immutable", () => {
  const next = append(b, [enter("Maaş")]);
  expect(() => validateChange(b, next)).not.toThrow();
  expect(() => validateChange(b, { ...next, source: "other" })).toThrow();
});
it("insufficient cash", () =>
  expect(() => run(enter("Harcama", "800"))).toThrow());
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
it("no configuration denies access", async () => {
  vi.stubEnv("APP_ORIGIN", "");
  expect((await GET(new Request("https://example.test/api/book"))).status).toBe(
    403,
  );
});
it("anonymous, CSRF and wrong user denied", async () => {
  vi.stubEnv("APP_ORIGIN", "https://example.test");
  vi.stubEnv("SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "mock");
  vi.stubEnv("OWNER_ID", "owner");
  const url = "https://example.test/api/book";
  expect((await GET(new Request(url))).status).toBe(401);
  expect((await PUT(new Request(url, { method: "PUT" }))).status).toBe(403);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      Response.json({ id: "different", email_confirmed_at: day }),
    ),
  );
  expect(
    (
      await GET(
        new Request(url, { headers: { cookie: "__Host-portfolio=fake" } }),
      )
    ).status,
  ).toBe(401);
});
import { POST as mcp } from "../app/mcp/route";
it("MCP disabled or anonymous", async () => {
  const r = new Request("https://example.test/mcp", { method: "POST" });
  vi.stubEnv("MCP_CLIENT_IDS", "");
  expect((await mcp(r)).status).toBe(503);
  vi.stubEnv("MCP_CLIENT_IDS", "client");
  vi.stubEnv("APP_ORIGIN", "https://example.test");
  vi.stubEnv("MCP_RESOURCE", r.url);
  vi.stubEnv("SUPABASE_URL", "https://example.supabase.co");
  expect((await mcp(r)).status).toBe(401);
});
import { incomePlan, realizedByCurrency } from "../lib/engine";
const fix = (id: string, kind: Entry["kind"], more: Partial<Entry> = {}): Entry => ({
  id, date: "2020-01-02", kind, account: "A", target: "", amount: "20", note: "", ...more,
});
it("interest before the opening is income only, later interest adds cash", () => {
  const early = run(fix("1", "Maaş"), fix("2", "Nema", { date: "2019-12-20", amount: "7" }));
  expect(early.interest.get("TRY")?.toString()).toBe("7");
  expect(early.net?.toString()).toBe(run(fix("1", "Maaş")).net?.toString());
  expect(early.series.map((x) => x.date)).toEqual([...early.series.map((x) => x.date)].sort());
  const late = run(fix("1", "Nema", { amount: "7" }));
  expect(late.net?.minus(run().net!).toString()).toBe("7");
  expect(late.salary.toString()).toBe(run().salary.toString());
  expect(run(fix("1", "Nema", { date: "2019-12-20" }), fix("2", "İptal", { corrects: "1" })).interest.size).toBe(0);
  expect(() => run(fix("1", "Maaş", { date: "2019-12-20" }))).toThrow(/Tarih/);
});
it("cancelled movement leaves no financial effect", () => {
  const rows = [fix("1", "Maaş"), fix("2", "Harcama", { amount: "5" })];
  const s = run(...rows, fix("3", "İptal", { corrects: "1" }));
  expect(s.net?.toString()).toBe(run(rows[1]).net?.toString());
  expect(s.salary.toString()).toBe(run().salary.toString());
  expect([...s.status.values()]).toEqual(["İptal edildi", "Geçerli", "İptal kaydı"]);
  expect(s.series).toHaveLength(2);
});
it("correction replaces the movement in its own place", () => {
  const rows = [fix("1", "Maaş"), fix("2", "Harcama", { date: "2020-01-05", amount: "5" })];
  const s = run(...rows, fix("3", "Maaş", { corrects: "1", amount: "30", date: "2020-01-03" }));
  expect(s.entries.map((e) => e.id)).toEqual(["3", "2"]);
  expect(s.salary.minus(run().salary).toString()).toBe("30");
  expect(s.status.get("1")).toBe("Düzeltildi");
});
it("wrong future date no longer blocks later entries after cancellation", () => {
  const late = fix("1", "Maaş", { date: "2020-03-01" });
  expect(() => run(late, fix("2", "Maaş"))).toThrow(/Tarih/);
  expect(run(late, fix("2", "İptal", { corrects: "1" }), fix("3", "Maaş")).entries).toHaveLength(1);
});
it("cancelled movement can be restored once corrected", () => {
  const s = run(fix("1", "Maaş"), fix("2", "İptal", { corrects: "1" }), fix("3", "Maaş", { corrects: "1" }));
  expect(s.entries.map((e) => e.id)).toEqual(["3"]);
});
it("invalid corrections are refused", () => {
  const one = fix("1", "Maaş");
  for (const bad of [
    [one, fix("2", "İptal")],
    [one, fix("2", "İptal", { corrects: "yok" })],
    [one, fix("2", "İptal", { corrects: "1", amount: "19" })],
    [one, fix("2", "İptal", { corrects: "1" }), fix("3", "İptal", { corrects: "1" })],
    [one, fix("2", "İptal", { corrects: "1" }), fix("3", "İptal", { corrects: "2" })],
    [one, fix("2", "Maaş", { corrects: "1" }), fix("3", "İptal", { corrects: "1" })],
    [one, fix("2", "Maaş", { corrects: "1", date: "2019-12-31" })],
  ])
    expect(() => run(...bad)).toThrow();
});
it("cancelling a purchase that later sales depend on is refused", () => {
  const buy = fix("1", "Alış", { symbol: "NEW", qty: "2", fee: "0", tax: "0" });
  const sell = fix("2", "Satış", { symbol: "NEW", qty: "1", fee: "0", tax: "0" });
  expect(() => run(buy, sell, fix("3", "İptal", { corrects: "1" }))).toThrow(/Negatif pozisyon/);
});
it("lot selection survives cancellation of an earlier purchase", () => {
  const buy = (id: string, amount: string) => fix(id, "Alış", { symbol: "NEW", qty: "1", fee: "0", tax: "0", amount });
  const lot = String(b.trades.length + 2);
  const sell = fix("3", "Satış", { symbol: "NEW", qty: "1", fee: "0", tax: "0", lot });
  const s = replay({ ...b, events: [buy("1", "10"), buy("2", "15"), sell, fix("4", "İptal", { corrects: "1", amount: "10" })] }, "Lot");
  expect(s.positions.find((p) => p.symbol === "NEW")?.real?.toString()).toBe("5");
});
it("history check notices a changed correction reference", () => {
  const base = { ...b, events: [fix("1", "Maaş"), fix("2", "Maaş"), fix("3", "İptal", { corrects: "1" })] };
  const next = append(base, [fix("4", "Maaş")]);
  next.events[2] = fix("3", "İptal", { corrects: "2" });
  expect(() => validateChange(base, next)).toThrow(/Geçmiş/);
});
it("projected payments do not create cash", () => {
  expect(incomePlan(b)).toHaveLength(12);
  expect(incomePlan(b)[11].date).toBe("2020-12-01");
  expect(run().cash.toFixed()).toBe("700");
});
it("investing excludes household activity", () => {
  const s = run(
    enter("Maaş"),
    enter("Harcama"),
    enter("Masraf İadesi"),
    { ...enter("Alış"), symbol: "XYZ", qty: "2", fee: "1", tax: "0" },
    { ...enter("Satış", "30"), symbol: "XYZ", qty: "2", fee: "1", tax: "2" },
  );
  expect(realizedByCurrency(s.trades, "Ortalama")[0].total?.toFixed()).toBe(
    "6",
  );
});
it("recognized closing precision is isolated and preserved on reopen", () => {
  const sale = tx(2, false, "1", "12");
  sale[21] = "close";
  const p = ledger([
    tx(1, true, "1.000001", "10"),
    sale,
    tx(3, true, "1", "14"),
  ])[0];
  expect(p.qty.toString()).toBe("1");
  expect(p.rounding.toFixed()).toBe("0.000001");
  expect(p.real?.toFixed()).toBe("2");
});
it("read-only client never sees writers", async () => {
  const url = "https://example.test/mcp";
  const claims = {
    iss: "https://example.supabase.co/auth/v1",
    client_id: "reader",
    sub: "owner",
    portfolio_scope: "portfolio.read",
    portfolio_resource: url,
    exp: Date.now() / 1000 + 600,
  };
  const token =
    "header." +
    Buffer.from(JSON.stringify(claims)).toString("base64url") +
    ".signature";
  for (const [k, v] of Object.entries({
    MCP_RESOURCE: url,
    MCP_CLIENT_IDS: "reader",
    SUPABASE_URL: "https://example.supabase.co",
    APP_ORIGIN: "https://example.test",
    SUPABASE_PUBLISHABLE_KEY: "mock",
    OWNER_ID: "owner",
  }))
    vi.stubEnv(k, v);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ id: "owner", email_confirmed_at: day })),
  );
  const res = await mcp(
    new Request(url, {
      method: "POST",
      headers: {
        authorization: "Bearer " + token,
        "content-type": "application/json",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    }),
  );
  const body = await res.json();
  expect(body.result.tools).toHaveLength(14);
  expect(
    body.result.tools.every(
      (x: { annotations: { readOnlyHint: boolean } }) =>
        x.annotations.readOnlyHint,
    ),
  ).toBe(true);
});

it("separates dollar performance and TL currency effects including sales at historical rates", () => {
  const buy = tx(1, true, "2", "200"), sale = tx(2, false, "1", "110");
  for (const t of [buy, sale]) {
    t[5] = "Nasdaq";
    t[8] = "USD";
  }
  buy[10] = "100"; buy[17] = "40";
  sale[1] = "2020-01-02"; sale[10] = "110"; sale[17] = "45";
  const archive = {
    prices: [],
    fx: ["40", "45", "50"].map((price, i) => ({ date: "2020-01-0" + (i + 1), price, currency: "TRY", symbol: "USD", provider: "Test", quality: "Resmî günlük" as const })),
  };
  const quote = { date: "2020-01-03", price: "105", currency: "USD", symbol: "XYZ", provider: "Test", quality: "Kapanış" as const };
  for (const method of ["Ortalama", "FIFO", "Lot"] as const) {
    const { tracks } = performance({ trades: [buy, sale] }, [], archive, [quote], quote.date, method);
    const t = tracks[0];
    expect(t.usd?.cost.toString()).toBe("100");
    expect(t.usd?.open?.toString()).toBe("5");
    expect(t.usd?.real.toString()).toBe("10");
    expect(t.cost.toString()).toBe("4000");
    expect(t.real.toString()).toBe("950");
    expect(t.open?.toString()).toBe("1250");
    expect(t.priceEffect?.toString()).toBe("700");
    expect(t.usd?.daily?.toString()).toBe("-5");
    expect(t.daily?.toString()).toBe("300");
    expect(attribution(tracks, 2, num("50")).map(({ name, gain }) => [name, gain?.toString()]))
      .toEqual([["Yabancı Borsa", "-250"], ["Kur etkisi", "550"]]);
  }
  const missing = performance({ trades: [buy, sale] }, [], { prices: [], fx: [] }, [quote], quote.date).tracks[0];
  expect(missing.value).toBeNull();
  expect(missing.usd?.value?.toString()).toBe("105");
  expect(missing.priceEffect).toBeNull();
});

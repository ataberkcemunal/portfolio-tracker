// Derlenmiş siteyi açar, sunucu yanıtlarını uydurma verilerle taklit eder. Önce pnpm build çalıştırın.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { setTimeout as tick } from "node:timers/promises";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { data } from "./example.mjs";
const base = "http://localhost:4173";
const server = spawn("node_modules/.bin/next", ["start", "-p", "4173"], { stdio: "ignore" });
let browser;
try {
  for (let i = 0; i < 50; i++) {
    if (await fetch(base).then((r) => r.ok, () => false)) break;
    await tick(200);
  }
  browser = await chromium.launch({ executablePath: process.env.CHROME });
  const today = new Date().toISOString().slice(0, 10);
  const row = (symbol, date, price, more = {}) => ({ symbol, provider: "Örnek kaynak", price, currency: "TRY", quality: "Kapanış", date, ...more });
  const market = {
    archive: { prices: [row("XYZ", "2020-01-02", "11"), row("XYZ", "2020-01-03", "12.5", { quality: "NAV" })], fx: [row("USD", "2020-01-03", "6.5", { quality: "Resmî günlük" })] },
    live: [row("UUU", today, "8.25", { currency: "USD", quality: "Canlı", time: new Date().toISOString() })],
    problems: ["Örnek uyarı"],
  };
  // Yenilemede oturum denetlenirken giriş formu görünmez, oturum yoksa açılır.
  {
    const page = await browser.newPage();
    for (const signedIn of [true, false]) {
      let answer;
      const held = new Promise((done) => (answer = done));
      await page.unroute("**/api/**");
      await page.route("**/api/**", async (r) => {
        if (!r.request().url().endsWith("/api/book")) return r.fulfill({ json: market });
        await held;
        return signedIn ? r.fulfill({ json: { revision: 1, book: JSON.parse(data) } }) : r.fulfill({ status: 401, json: {} });
      });
      await page.goto(base);
      assert.doesNotMatch(await page.content(), /Oturum aç/);
      await page.getByRole("status", { name: "Portföyün açılıyor" }).waitFor();
      // Boş ekran yerine uygulamanın çerçevesi durur, menü sonradan yerinden oynamaz.
      const menu = () => page.locator(".top nav a").first().boundingBox();
      await page.getByRole("heading", { name: "Genel bakış" }).waitFor();
      const before = await menu();
      await tick(600);
      assert.equal(await page.locator("input[type=password]").count(), 0);
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/acilis.png` });
      answer();
      await page.getByRole("heading", { name: signedIn ? "Genel bakış" : "Oturum aç", level: 1 }).waitFor();
      if (signedIn) {
        await page.locator(".hero strong").waitFor();
        assert.deepEqual(await menu(), before);
      }
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/acilis-${signedIn}.png` });
    }
    assert.doesNotMatch(await (await fetch(base)).text(), /Oturum aç/);
    // Koyu tema ilk çizimde hazırdır.
    await page.evaluate(() => localStorage.setItem("portfoyum-gorunum", "dark"));
    await page.reload({ waitUntil: "commit" });
    await page.waitForFunction(() => document.documentElement.dataset.theme === "dark" && document.body);
    for (const [path, type] of [["/icon.svg", "svg"], ["/favicon.ico", "icon"], ["/apple-icon.png", "png"]]) {
      const r = await fetch(base + path);
      assert.ok(r.ok && r.headers.get("content-type").includes(type), path);
    }
    assert.ok((await page.locator("link[rel=icon]").count()) >= 2);
    await page.close();
    console.log("opening and icons ok");
  }
  // Kayıtlı fiyatlar sayfayla gelir, kaynakların yanıtı beklenmez.
  {
    const page = await browser.newPage();
    let answer;
    const held = new Promise((done) => (answer = done));
    await page.route("**/api/book", (r) => r.fulfill({ json: { revision: 1, book: JSON.parse(data), prices: market.archive } }));
    await page.route("**/api/prices", async (r) => {
      await held;
      await r.fulfill({ json: market });
    });
    await page.goto(base);
    await page.locator(".hero strong", { hasText: "102,50 ₺" }).waitFor();
    await page.getByText("Güncelleniyor…").waitFor();
    answer();
    await page.getByText(/Kontrol · \d\d:\d\d/).waitFor();
    await page.close();
    console.log("saved prices ok");
  }
  // Fiyatlar kendiliğinden yenilenir, gizli sekmede istek gönderilmez.
  {
    const page = await browser.newPage(), asked = [];
    await page.clock.install();
    await page.route("**/api/book", (r) => r.fulfill({ json: { revision: 1, book: JSON.parse(data), prices: market.archive } }));
    await page.route("**/api/prices", (r) => {
      asked.push(r.request().postDataJSON().turn);
      const tick = asked.at(-1) === "tick",
        xyz = row("XYZ", today, asked.length > 1 ? "14" : "12.5", { quality: "Canlı", time: new Date().toISOString() });
      return r.fulfill({ json: tick ? { live: [xyz], problems: [] } : { ...market, live: [xyz] } });
    });
    await page.goto(base);
    await page.locator(".hero strong", { hasText: "102,50 ₺" }).waitFor();
    await page.getByText(/Kontrol · \d\d:\d\d/).waitFor();
    await page.clock.runFor(30500);
    await page.locator(".hero strong", { hasText: "104,00 ₺" }).waitFor();
    // Açılış hızlı turla gelir, günde bir yayımlanan kaynaklar sonraki turda tamamlanır.
    assert.deepEqual(asked, ["quick", "full"]);
    // Beş dakikada bir arşiv de tazelenir.
    for (let i = 0; i < 14; i++) {
      await page.clock.runFor(30000);
      await page.waitForTimeout(60);
    }
    assert.equal(asked[2], "tick");
    assert.ok(asked.slice(2).includes("quick"));
    const before = asked.length;
    await page.evaluate(() => Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true }));
    await page.clock.runFor(90000);
    assert.equal(asked.length, before);
    await page.evaluate(() => {
      Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await page.waitForResponse("**/api/prices").catch(() => {});
    assert.equal(asked.length, before + 1);
    await page.close();
    console.log("automatic refresh ok");
  }
  // Eldeki dolar güncel kurla (6,5), eski işlem o günün kuruyla (alış 4, satış 5) TL'ye çevrilir. Gizleyince o da gizlenir.
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 1000 } });
    page.setDefaultTimeout(5000);
    const deal = (seq, date, side, price, net, fx) => [seq, date, null, null, "B", "Nasdaq", "UUU", side, "USD", "2", price, net, net, "0", "0", "Manuel", net, fx, null, null, "2", null],
      book = {
        version: 1, source: "test", trades: [deal("1", "2020-01-01", "Alış", "10", "20", "4"), deal("2", "2020-01-02", "Satış", "12.5", "25", "5")],
        marks: [], debt: [], flows: [], cards: [], issues: [], diff: [], events: [],
        cash: [["Örnek USD", "B", "USD", "100", "8.5", "5"], ["Örnek TL", "B", "TRY", "90", "0", "1"]],
        history: [["2020-01-03", "632.5", "0", null, "0", "632.5", "632.5"]],
      };
    await page.route("**/api/book", (r) => r.fulfill({ json: { revision: 1, book, prices: market.archive } }));
    await page.route("**/api/prices", (r) => r.fulfill({ json: { ...market, live: [], problems: [] } }));
    await page.goto(base + "/#hesaplar");
    const usd = page.locator("tr", { hasText: "Örnek USD" });
    await usd.waitFor();
    assert.match(await usd.innerText(), /100,00 USD\s+650,00 ₺\s+8,50 USD\s+55,25 ₺\s+705,25 ₺/);
    assert.equal(await page.locator("tr", { hasText: "Örnek TL" }).locator(".lira").count(), 0);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/lira-hesap-${width}.png`, fullPage: true });
    await page.evaluate(() => (location.hash = "#islemler"));
    const sold = page.locator(".orders tr", { hasText: "Satış" });
    assert.match(await sold.innerText(), /25,00 USD\s+125,00 ₺\s+\+5,00 USD\s+\+45,00 ₺/);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/lira-emir-${width}.png`, fullPage: true });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    const menu = page.getByRole("button", { name: "Menü", exact: true });
    await menu.click();
    await page.locator("h1").click();
    assert.equal(await menu.getAttribute("aria-expanded"), "false");
    await menu.click();
    await page.keyboard.press("Escape");
    assert.equal(await menu.getAttribute("aria-expanded"), "false");
    await menu.click();
    await page.getByRole("link", { name: "Ayarlar" }).click();
    const preference = page.getByLabel("Yabancı hisselerde para birimi");
    assert.equal(await preference.inputValue(), "auto");
    await preference.selectOption("TRY");
    await page.reload();
    assert.equal(await preference.inputValue(), "TRY");
    await page.evaluate(() => (location.hash = "#islemler"));
    assert.match(await sold.innerText(), /125,00 ₺\s+25,00 USD\s+\+45,00 ₺\s+\+5,00 USD/);
    await page.evaluate(() => (location.hash = "#ayarlar"));
    await preference.selectOption("auto");
    await page.evaluate(() => (location.hash = "#islemler"));
    await sold.click();
    assert.match(await page.locator("dialog").innerText(), /Net tutar\s+25,00 USD\s+125,00 ₺/);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/lira-ayrinti-${width}.png` });
    await page.keyboard.press("Escape");
    await page.getByLabel("Tutarları gizle").click();
    assert.doesNotMatch(await sold.innerText(), /125|45,00|25,00/);
    // Yıllara yayılan geçmişte bütün aralıklar görünür, Genel bakış Tümü ile açılır.
    await page.evaluate(() => (location.hash = "#genel-bakis"));
    const spansOf = page.getByRole("group", { name: "Aralık" }).getByRole("button");
    await page.locator(".hero").waitFor();
    assert.deepEqual(await spansOf.allInnerTexts(), ["1G", "1H", "1A", "3A", "YB", "1Y", "Tümü"]);
    assert.equal(await spansOf.last().getAttribute("aria-pressed"), "true");
    await page.locator(".top nav").getByText("Performans").click();
    assert.match(await page.locator("#varliklar thead").innerText(), /Günlük\s+Haftalık\s+Aylık\s+Yıllık\s+Toplam/);
    await page.close();
    console.log(width, "lira ok");
  }
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 1000 } });
    page.setDefaultTimeout(5000);
    const date = (i) => new Date(Date.now() + 10800000 - i * 86400000).toISOString().slice(0, 10),
      book = {
        version: 1, source: "test", trades: [["1", date(3), null, null, "B", "Nasdaq", "UUU", "Alış", "USD", "1", "100", "100", "100", "0", "0", "Manuel", "100", "40", null, null, "1", null]],
        marks: [["UUU", "B", "USD", "1", "1", null, null, "4000", "4000", null, null, null, null, date(3)]],
        cash: [["Örnek TL", "B", "TRY", "100", "0", "1"]], debt: [], flows: [], cards: [], issues: [], diff: [], events: [],
        history: [[date(3), "4100", "0", null, "0", "0", "4100"]],
      },
      archive = {
        prices: [row("UUU", date(1), "100", { currency: "USD" }), row("UUU", date(0), "95", { currency: "USD" })],
        fx: [row("USD", date(3), "40"), row("USD", date(0), "45")],
      };
    await page.route("**/api/book", (r) => r.fulfill({ json: { revision: 1, book, prices: archive } }));
    await page.route("**/api/prices", (r) => r.fulfill({ json: { archive, live: [], problems: [] } }));
    await page.goto(base);
    const position = page.locator(".positions .pick").first();
    assert.match(await position.innerText(), /4\.275,00 ₺\s+95,00 USD[\s\S]*−5,00 USD[\s\S]*\+275,00 ₺/);
    assert.match(await page.locator(".today").innerText(), /Yabancı Borsa\s+▼ −225,00 ₺\s+Kur etkisi\s+▲ \+500,00 ₺\s+Toplam\s+▲ \+275,00 ₺/);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/para-${width}.png`, fullPage: true });
    await position.click();
    assert.match(await page.locator(".facts").innerText(), /100,00 USD\s+4\.000,00 ₺[\s\S]*95,00 USD\s+4\.275,00 ₺/);
    await page.locator(".plot").first().hover();
    assert.match(await page.locator(".tip").first().innerText(), /USD[\s\S]*₺/);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/varlik-${width}.png`, fullPage: true });
    await page.close();
    console.log(width, "double currency ok");
  }
  // Fona konan para ile yatırım yan yana gelir. Fon 1,00 → 1,20, satılan hisse 10 → 12, sonra 15 TL.
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 1000 } });
    page.setDefaultTimeout(5000);
    const ago = (n) => new Date(Date.now() + 10800000 - n * 86400000).toISOString().slice(0, 10),
      deal = (seq, date, group, symbol, side, qty, price, net) => [seq, date, null, null, "B", group, symbol, side, "TRY", qty, price, net, net, "0", "0", "Manuel", net, "1", null, null, qty, null],
      book = {
        version: 1, source: "test",
        trades: [deal("1", ago(20), "TEFAS", "FON", "Alış", "100", "1", "100"), deal("2", ago(20), "BIST", "HIS", "Alış", "100", "10", "1000"), deal("3", ago(10), "BIST", "HIS", "Satış", "100", "12", "1200")],
        marks: [["FON", "B", "TRY", "100", "100", null, null, "120", "120", null, null, null, null, ago(1)]],
        debt: [], flows: [], cards: [], issues: [], diff: [], events: [], cash: [["Örnek TL", "B", "TRY", "1200", "0", "1"]],
        history: [[ago(1), "1320", "0", null, "0", "1320", "1320"]],
      },
      fund = Array.from({ length: 22 }, (_, i) => row("FON", ago(21 - i), String(1 + Math.max(0, i - 1) * 0.01), { provider: "fonfiyat.com.tr / TEFAS", quality: "NAV" })),
      archive = { prices: [...fund, row("HIS", ago(20), "10"), row("HIS", ago(10), "12"), row("HIS", ago(1), "15")].sort((a, b) => a.date.localeCompare(b.date)), fx: [] };
    await page.route("**/api/book", (r) => r.fulfill({ json: { revision: 1, book, prices: archive } }));
    await page.route("**/api/prices", (r) => r.fulfill({ json: { archive, live: [], problems: [] } }));
    await page.goto(base);
    assert.equal(await page.locator(".results > div:last-child small").last().innerText(), "20 günde");
    // Hisse 200 TL kazandı, fonda 10 günde %10 ve stopajdan sonra 82,50 TL kazanırdı. Fon kendisiyle eşittir.
    // Karşılaştırma yalnız kâr/zarar görünümünde yazar.
    await page.locator(".hero .caption").first().waitFor();
    assert.doesNotMatch(await page.locator(".hero").innerText(), /PPF/);
    await page.locator(".hero").getByRole("button", { name: "Kâr / zarar" }).click();
    await page.getByText(/PPF’ye göre/).waitFor();
    assert.match(await page.locator(".hero").innerText(), /PPF’de kalsaydı \(FON\) (▲ )?\+102,50 ₺ \(\+16,20%\) · PPF’ye göre (▲ )?\+117,50 ₺ öndesin/);
    assert.equal(await page.locator(".line.other").count(), 1);
    assert.match(await page.locator(".legend").innerText(), /Senin sonucun[\s\S]*PPF’de kalsaydı \(FON\)/);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/ppf-${width}.png`, fullPage: true });
    await page.locator("#pozisyonlar").getByRole("button", { name: /Kapalı/ }).click();
    if (width > 800) assert.match(await page.locator("#pozisyonlar").innerText(), /Sattığından beri[\s\S]*\+25,00%\s+Şimdi 15,00 ₺/);
    if (process.env.SHOTS) await page.locator("#pozisyonlar").screenshot({ path: `${process.env.SHOTS}/kapali-${width}.png` });
    await page.evaluate(() => (location.hash = "#analiz"));
    assert.match(await page.locator("#olcut").innerText(), /Toplam\s+(▲ )?\+220,00 ₺\s+\+34,76%\s+(▲ )?\+102,50 ₺\s+\+16,20%\s+(▲ )?\+117,50 ₺\s+HIS\s+\+200,00 ₺\s+\+20,00%\s+\+82,50 ₺\s+\+8,25%\s+(▲ )?\+117,50 ₺/);
    if (process.env.SHOTS) await page.locator("#olcut").screenshot({ path: `${process.env.SHOTS}/olcut-${width}.png` });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    await page.close();
    console.log(width, "fund ok");
  }
  // Harcamalar ana menüdedir. Ay ve kategori seçimi listeyi ve grafiği süzer, yeni harcama kategorisiyle girilir.
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 1000 } });
    page.setDefaultTimeout(5000);
    const today = new Date(Date.now() + 10800000).toISOString().slice(0, 10),
      past = (n) => { const d = new Date(today.slice(0, 7) + "-15"); d.setUTCMonth(d.getUTCMonth() - n); return d.toISOString().slice(0, 7); },
      card = (n, category, amount, scope = "Net") => ["Örnek " + category, past(n), category, amount, "Örnek kart", null, null, scope, null],
      book = {
        version: 1, source: "test", trades: [], marks: [], debt: [], flows: [], issues: [], diff: [], events: [],
        cards: [card(1, "Market", "3000"), card(1, "Ulaşım", "1250"), card(1, "İndirim", "-250"), card(1, "Nakit avans", "9000", "Finansman anaparası"), card(2, "Market", "1500"), card(2, "Dijital hizmetler", "500"), card(3, "Yemek / Restoran", "2500")],
        cash: [["Örnek TL", "B", "TRY", "1200", "0", "1"]],
        history: [[today, "1200", "0", null, "0", "1200", "1200"]],
      };
    await page.route("**/api/book", (r) => r.fulfill({ json: { revision: 1, book, prices: { prices: [], fx: [] }, spending: { statements, edits: [], seen: 0 } } }));
    await page.route("**/api/prices", (r) => r.fulfill({ json: { archive: { prices: [], fx: [] }, live: [], problems: [] } }));
    // Bu ayın ekstresi serveti değiştirmez.
    const statements = [{ id: "a", card: "KartA", closes: today, due: today, debt: "600.00", replaces: null, lines: [
      { date: today, month: today.slice(0, 7), name: "Örnek Mağaza", category: "Alışveriş", amount: "600.00", installment: "2/6", financing: false }] }];
    await page.goto(base);
    await page.getByText("1.200,00 ₺").first().waitFor();
    await page.locator(".top nav").getByText("Harcamalar").click();
    assert.match(await page.locator("#ekstreler").innerText(), /Kart A[\s\S]*600,00 ₺[\s\S]*Son ödeme/);
    assert.match(await page.locator("tbody").innerText(), /Örnek Mağaza · taksit 2\/6/);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/ekstre-${width}.png`, fullPage: true });
    assert.equal(await page.getByRole("button", { name: "Ödeme ayı" }).getAttribute("aria-pressed"), "true");
    const bill = page.locator(".bill-open");
    await bill.click();
    assert.match(await page.locator(".statement").innerText(), /Örnek Mağaza · taksit 2\/6/);
    await bill.click();
    await page.locator(".months button").last().locator(".pillar i").first().hover();
    assert.doesNotMatch(await page.locator(".slice-info").innerText(), /Alışveriş|100,00%/);
    assert.match(await page.locator("tbody").innerText(), /Kart A/);
    await page.locator(".months button").last().locator(".pillar").hover({ position: { x: 2, y: 3 } });
    assert.doesNotMatch(await page.locator(".slice-info").innerText(), /100,00%/);
    await page.getByRole("button", { name: "Ödedim" }).click();
    assert.equal(await page.locator("dialog select[name=target]").inputValue(), "KartA");
    assert.equal(await page.locator("dialog input[name=amount]").inputValue(), "600.00");
    await page.getByRole("button", { name: "Kapat" }).click();
    await page.locator(".months button").nth(2).click();
    assert.match(await page.locator("tbody").innerText(), /Kredi Kartı/);
    // Harcamaya tıklayınca düzenlenir, sayfa yeni değerleri hemen gösterir.
    let sent;
    await page.route("**/api/spending", (r) => {
      sent = r.request().postDataJSON();
      return r.fulfill({ json: { statements, edits: sent.edits, seen: 1 } });
    });
    await page.locator("tbody tr").first().click();
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/duzenle-${width}.png` });
    await page.locator("#duzenle input[name=name]").fill("Düzenlenmiş");
    await page.locator("#duzenle select").selectOption("Eğlence");
    await page.locator("#duzenle input[name=amount]").fill("1.234,50");
    await page.locator("#duzenle").getByRole("button", { name: "Kaydet" }).click();
    await page.locator("#duzenle").waitFor({ state: "detached" });
    assert.equal(sent.seen, 0);
    assert.equal(sent.edits[0].amount, "1234.50");
    assert.match(await page.locator("tbody").innerText(), /Düzenlenmiş[\s\S]*Eğlence[\s\S]*1\.234,50 ₺/);
    await page.reload();
    await page.locator(".top nav").getByText("Harcamalar").click();
    await page.locator(".months button").nth(2).click();
    const hero = page.locator("#harcama");
    const nav = await page.locator(".top nav").evaluate((x) => [x.scrollWidth, x.clientWidth]);
    assert.ok(nav[0] <= nav[1], "Menü taşıyor");
    assert.match(await hero.innerText(), /4\.000,00 ₺[\s\S]*\+2\.000,00 ₺ · Aylık ortalaman 2\.833,33 ₺/);
    assert.match(await hero.innerText(), /nakit avans anaparası \(9\.000,00 ₺\) da sayılmadı/);
    assert.match(await page.locator(".cats").innerText(), /Market\s+3\.000,00 ₺\s+%?75,00%?\s+Ulaşım[\s\S]*İndirim\s+−250,00 ₺/);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/harcama-${width}.png`, fullPage: true });
    const total = page.locator(".bar small b"), firstAmount = page.locator("tbody tr").first().locator("td").last();
    assert.equal(await firstAmount.innerText(), "3.000,00 ₺");
    await page.locator("thead button").nth(4).click();
    assert.equal(await firstAmount.innerText(), "3.000,00 ₺");
    await page.locator("thead button").nth(4).click();
    assert.equal(await firstAmount.innerText(), "−250,00 ₺");
    await page.locator("thead button").nth(2).click();
    assert.equal(await firstAmount.innerText(), "3.000,00 ₺");
    await page.locator(".cats button").first().click();
    assert.equal(await page.locator("tbody tr").count(), 1);
    await page.locator(".cats button").nth(1).click();
    assert.equal(await total.innerText(), "4.250,00 ₺");
    await page.locator(".expense-filters").getByText("Ulaşım ×").click();
    assert.equal(await total.innerText(), "3.000,00 ₺");
    await page.locator(".expense-filters").getByText("Market ×").click();
    assert.equal(await total.innerText(), "4.000,00 ₺");
    await page.getByRole("button", { name: "Çoklu seçim" }).click();
    await page.locator(".months button").nth(1).click();
    assert.equal(await total.innerText(), "6.000,00 ₺");
    await page.getByRole("button", { name: "Tüm aylar", exact: true }).click();
    assert.equal(await total.innerText(), "9.100,00 ₺");
    await page.locator("thead button").nth(3).click();
    assert.equal(await page.locator("tbody tr").first().locator("td").nth(3).innerText(), "Kredi Kartı");
    await page.getByLabel("Tabloda ara").fill("Market");
    assert.equal(await total.innerText(), "4.500,00 ₺");
    await page.getByLabel("Tabloda ara").fill("eşleşmesiz");
    assert.equal(await total.innerText(), "0,00 ₺");
    await page.getByLabel("Tabloda ara").fill("");
    await page.locator(".months button").nth(2).click();
    await page.locator(".cats button").first().click();
    const months = page.locator(".months button"), target = months.nth(1);
    await target.locator(".pillar i").first().click();
    assert.equal(await target.getAttribute("aria-pressed"), "true");
    assert.equal(await page.locator('.cats [aria-pressed="true"]').count(), 0);
    assert.equal(await target.locator(".pillar i").count(), 2);
    assert.equal(await page.locator("tbody tr").count(), 2);
    assert.equal(await target.locator(".pillar span").evaluate((el) => getComputedStyle(el).opacity), "1");
    assert.ok(await months.nth(2).locator(".pillar span").evaluate((el) => Number(getComputedStyle(el).opacity) < 1));
    assert.match(await hero.innerText(), /2\.000,00 ₺/);
    await page.locator(".cats button").first().click();
    await target.click();
    assert.equal(await page.locator("tbody tr").count(), 2);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    await page.getByRole("button", { name: "Harcama ekle" }).click();
    await page.locator("dialog select[name=target]").selectOption("Fatura");
    await page.locator("dialog select[name=account]").selectOption("Nakit");
    await page.locator("dialog input[name=amount]").fill("934,12");
    await page.locator("dialog input[name=date]").fill("2020-01-02");
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/harcama-ekle-${width}.png` });
    await page.getByRole("button", { name: /Önizle/ }).click();
    await page.getByText(/Nakit → Fatura/).waitFor();
    await page.close();
    if (width > 800) {
      // Yedek, ekstreleri de taşır.
      const other = await browser.newPage();
      await other.route("**/api/book", (r) => r.fulfill({ json: { revision: 1, book, prices: { prices: [], fx: [] }, spending: { statements, edits: [], seen: 0 } } }));
      await other.route("**/api/prices", (r) => r.fulfill({ json: { archive: { prices: [], fx: [] }, live: [], problems: [] } }));
      await other.goto(base + "/#ayarlar");
      const [file] = await Promise.all([other.waitForEvent("download"), other.getByRole("button", { name: /JSON yedeği/ }).click()]);
      const saved = JSON.parse(readFileSync(await file.path(), "utf8"));
      assert.equal(saved.spending.statements[0].lines[0].amount, "600.00");
      assert.equal(saved.trades.length, book.trades.length);
      await other.close();
    }
    console.log(width, "spending ok");
  }
  // 100 dolar 20 gün önce 40, 3 gün önce 50 liraydı. Dolar da tabloda yer alır ve kendi sayfası açılır.
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 1000 } });
    page.setDefaultTimeout(5000);
    const ago = (n) => new Date(Date.now() + 10800000 - n * 86400000).toISOString().slice(0, 10),
      book = {
        version: 1, source: "test",
        trades: [["1", ago(20), null, null, "B", "BIST", "HIS", "Alış", "TRY", "10", "10", "100", "100", "0", "0", "Manuel", "100", "1", null, null, "10", null]],
        marks: [["HIS", "B", "TRY", "10", "10", null, null, "100", "100", null, null, null, null, ago(1)]],
        cash: [["B TL", "B", "TRY", "50", "0", "1"], ["B USD", "B", "USD", "100", "0", "50"]],
        debt: [], flows: [], cards: [], issues: [], diff: [],
        events: [{ id: "00000000-0000-4000-8000-000000000001", date: ago(1), kind: "Nema", account: "B TL", target: "", amount: "7.50", note: "" }],
        history: [[ago(1), "5150", "0", null, "0", "5150", "5150"]],
      },
      archive = {
        prices: [row("HIS", ago(20), "10"), row("HIS", ago(1), "10")],
        fx: Array.from({ length: 22 }, (_, i) => row("USD", ago(21 - i), 21 - i > 3 ? "40" : "50", { quality: "Resmî günlük" })),
      };
    await page.route("**/api/book", (r) => r.fulfill({ json: { revision: 1, book, prices: archive } }));
    await page.route("**/api/prices", (r) => r.fulfill({ json: { archive, live: [], problems: [] } }));
    await page.goto(base);
    await page.locator(".top nav").getByText("Performans").click();
    const results = page.locator("#varliklar");
    assert.match(await results.locator("thead").innerText(), /Günlük\s+Haftalık\s+Toplam/);
    if (process.env.SHOTS) await results.screenshot({ path: `${process.env.SHOTS}/varliklar-${width}.png` });
    assert.match(await results.innerText(), /Toplam[\s\S]*\+1\.007,50 ₺[\s\S]*USD[\s\S]*\+1\.000,00 ₺\s+\+24,14%[\s\S]*Nema[\s\S]*\+7,50 ₺/);
    await results.getByRole("button", { name: "USD", exact: true }).click();
    await page.getByRole("heading", { name: "USD" }).waitFor();
    // 20 günlük geçmişte daha uzun aralıklar Tümü ile aynı olur, gösterilmez. Yılbaşı araya girdiyse YB görünür.
    const turned = ago(20).slice(0, 4) !== ago(0).slice(0, 4);
    assert.deepEqual(await page.locator(".terms small").allInnerTexts(), ["1G", "1H", ...(turned ? ["YB"] : []), "Tümü"]);
    assert.match(await page.locator(".terms button").last().innerText(), /\+1\.000,00 ₺\s+\+\d+,\d\d%/);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/dolar-${width}.png`, fullPage: true });
    await page.getByRole("button", { name: "Kur", exact: true }).click();
    await page.locator("[aria-label^='USD kuru.']").first().waitFor();
    await page.close();
    console.log(width, "dollar ok");
  }
  // Kısa aralıklar ilk günlerinin gece yarısından başlar. Fiyat 7 gün öncesinin gece yarısına kadar 90,
  // bugünün gece yarısına kadar 100, sonra 110, şimdi 120.
  {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    page.setDefaultTimeout(5000);
    const day = (ms) => new Date(ms + 10800000).toISOString().slice(0, 10),
      hour = 3600000,
      slot = 900000,
      at = Date.now(),
      end = Math.floor(at / slot) * slot,
      bought = day(at - 20 * 24 * hour),
      midnight = Date.parse(day(at) + "T00:00:00+03:00"),
      week = midnight - 6 * 24 * hour,
      rows = Array.from({ length: 10 * 96 }, (_, i) => end - (10 * 96 - 1 - i) * slot).map((t) => [t / 1000, t <= week ? "90" : t <= midnight ? "100" : "110"]),
      book = {
        version: 1, source: "test",
        trades: [["1", bought, null, null, "B", "Kripto", "KKK", "Alış", "TRY", "10", "90", "900", "900", "0", "0", "Manuel", "900", "1", null, null, "10", null]],
        marks: [["KKK", "B", "TRY", "10", "10", null, null, "1200", "1200", null, null, null, null, day(at)]],
        debt: [], flows: [], cards: [], issues: [], diff: [], events: [], cash: [["Örnek TL", "B", "TRY", "100", "0", "1"]],
        history: [[day(at), "1300", "0", null, "0", "1300", "1300"]],
      },
      archive = { prices: [row("KKK", bought, "90", { provider: "BtcTurk" })], fx: [], bars: [{ symbol: "KKK", provider: "BtcTurk", currency: "TRY", rows }] },
      live = [row("KKK", day(at), "120", { provider: "BtcTurk", quality: "Canlı", time: new Date(at).toISOString() })];
    await page.route("**/api/book", (r) => r.fulfill({ json: { revision: 1, book, prices: archive } }));
    await page.route("**/api/prices", (r) => r.fulfill({ json: { archive, live, problems: [] } }));
    await page.goto(base);
    await page.getByText("1.300,00 ₺").first().waitFor();
    await page.getByRole("button", { name: "Kâr / zarar" }).click();
    const caption = page.locator(".caption").first();
    await page.locator(".hero").getByRole("button", { name: "1G", exact: true }).click();
    assert.match(await caption.innerText(), /^Bugün · ▲ \+200,00 ₺/);
    const selected = page.locator(".results > div:last-child");
    assert.match(await selected.innerText(), /Dönem kâr \/ zarar[\s\S]*\+200,00 ₺[\s\S]*Bugün/);
    // Pozisyonlar tablosundaki bugün sütunu da aynı hesaptır.
    assert.match(await page.locator("#pozisyonlar tr", { hasText: "KKK" }).innerText(), /\+200,00 ₺/);
    const tile = page.locator(".heat-board button").first();
    assert.match(await tile.getAttribute("aria-label"), /KKK.*\+200,00 ₺/);
    for (const width of [1440, 1920, 390]) {
      await page.setViewportSize({ width, height: 900 });
      const map = await page.locator(".heat-map").boundingBox();
      const distribution = await page.locator(".heat-side section").last().boundingBox();
      if (width > 800) assert.ok(Math.abs(map.y + map.height - distribution.y - distribution.height) < 1);
      else assert.ok(distribution.y > map.y + map.height);
      assert.ok((await page.locator(".heat-board").boundingBox()).height >= 220);
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await tile.hover();
    assert.match(await page.locator(".heat-info").first().innerText(), /\+200,00 ₺/);
    await page.locator(".heat-controls").getByText("1H").click();
    assert.match(await tile.getAttribute("aria-label"), /KKK.*\+300,00 ₺/);
    // Üstteki sonuçlar ve 7 günlük kart grafikle aynıdır.
    assert.match(await page.locator(".period").first().innerText(), /Son 7 gün[\s\S]*\+300,00 ₺/);
    assert.match(await page.locator(".results").innerText(), /Günlük kâr \/ zarar\s*▲ \+200,00 ₺[\s\S]*Haftalık kâr \/ zarar\s*▲ \+300,00 ₺[\s\S]*Aylık kâr \/ zarar\s*▲ \+300,00 ₺/);
    await page.locator(".hero").getByRole("button", { name: "1H", exact: true }).click();
    assert.match(await selected.innerText(), /\+300,00 ₺[\s\S]*Son 7 gün/);
    assert.match(await caption.innerText(), /^Son 7 gün · ▲ \+300,00 ₺/);
    await page.getByRole("button", { name: "Toplam servet" }).click();
    assert.match(await caption.innerText(), /^Son 7 gün · ▲ \+300,00 ₺/);
    // Varlık tablosu ve varlık sayfası aynı sonuçları yazar.
    await page.locator(".top nav").getByText("Performans").click();
    assert.match(await page.locator(".heat-day").innerText(), /\+200,00 ₺/);
    for (const name of ["Toplam", "KKK"])
      assert.match(await page.locator("#varliklar tr", { hasText: name }).last().innerText(), /\+200,00 ₺[\s\S]*\+300,00 ₺[\s\S]*\+300,00 ₺/);
    await page.locator("#varliklar").getByRole("button", { name: "KKK" }).click();
    const terms = page.locator(".terms button");
    assert.match(await terms.nth(0).innerText(), /1G\s+\+200,00 ₺\s+\+\d+,\d\d%/);
    assert.match(await terms.nth(1).innerText(), /1H\s+\+300,00 ₺/);
    await terms.nth(0).click();
    assert.equal(await terms.nth(0).getAttribute("aria-pressed"), "true");
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/varlik-1440.png`, fullPage: true });
    // Satılıp yeniden alınan varlık: ilk alım satım +300, ikincisi −200. Bütün dönemler ikisini birlikte sayar.
    const deal = (seq, n, side, price) => [seq, day(at - n * 24 * hour), null, null, "B", "Kripto", "KKK", side, "TRY", "10", String(price), String(price * 10), String(price * 10), "0", "0", "Manuel", String(price * 10), "1", null, null, "10", null],
      twice = { ...book, marks: [], history: [[day(at), "100", "0", null, "0", "100", "100"]], trades: [deal("1", 20, "Alış", 90), deal("2", 15, "Satış", 120), deal("3", 12, "Alış", 100), deal("4", 9, "Satış", 80)] };
    await page.unroute("**/api/book");
    await page.route("**/api/book", (r) => r.fulfill({ json: { revision: 1, book: twice, prices: archive } }));
    await page.goto(base + "/?twice#gelisim");
    const again = page.locator("#varliklar tr", { hasText: "KKK" });
    await again.waitFor();
    assert.match(await again.innerText(), /KKK\s+satıldı\s+0,00 ₺[\s\S]*?0,00 ₺[\s\S]*?\+100,00 ₺/);
    await again.getByRole("button", { name: "KKK" }).click();
    assert.match(await page.locator(".stats").first().innerText(), /Gerçekleşen kâr \/ zarar\s*▲ \+100,00 ₺/);
    assert.match(await terms.last().innerText(), /\+100,00 ₺/);
    await page.close();
    console.log("rolling range ok");
  }
  // 900 emanet ve 100 kendi parasıyla 10 adet 100'den alınır, fiyat 80'e iner. Zarar 200: 100'ü kullanıcıya,
  // anaparanın altına inen 100'ü emanet sahibine düşer.
  {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    page.setDefaultTimeout(5000);
    const day = (ms) => new Date(ms + 10800000).toISOString().slice(0, 10),
      now = day(Date.now()),
      bought = day(Date.now() - 3 * 86400000),
      book = {
        version: 1, source: "test",
        trades: [["1", bought, null, null, "B", "Kripto", "GGG", "Alış", "TRY", "10", "100", "1000", "1000", "0", "0", "Manuel", "1000", "1", null, null, "10", null]],
        marks: [["GGG", "B", "TRY", "10", "10", null, null, "800", "800", null, null, null, null, now]],
        debt: [["x", "x", "TRY", "900", "0", "900"]], flows: [], cards: [], issues: [], diff: [],
        events: [{ id: "e1", date: bought, kind: "Emanet", account: "Örnek TL", target: "", amount: "900", note: "", symbol: "GGG" }],
        cash: [["Örnek TL", "B", "TRY", "100", "0", "1"]],
        history: [[now, "900", "900", null, "0", "0", "0"]],
      },
      archive = { prices: [row("GGG", bought, "100", { provider: "BtcTurk" }), row("GGG", now, "80", { provider: "BtcTurk" })], fx: [] },
      // Kayıtlı arşivde bugünün fiyatı yok, yalnız son görülen anlık fiyat var.
      stored = { prices: archive.prices.slice(0, 1), fx: [] },
      seen = row("GGG", now, "80", { provider: "BtcTurk", quality: "Canlı", time: new Date(Date.now() - 60000).toISOString() });
    await page.route("**/api/book", (r) =>
      r.fulfill({ json: { revision: 1, book, prices: stored, live: { live: [seen], rates: [] } } }),
    );
    // Fiyat yanıtı gelmeden ilk görüntü son görülen anlık fiyatla açılır.
    let answer;
    const held = new Promise((done) => (answer = done));
    await page.route("**/api/prices", async (r) => {
      await held;
      return r.fulfill({ json: { archive, live: [], problems: [] } });
    });
    await page.clock.install();
    await page.clock.pauseAt(new Date(Date.now() + 1000));
    const requested = page.waitForRequest("**/api/prices");
    await page.goto(base);
    await requested;
    const line = page.locator("#pozisyonlar tr", { hasText: "GGG" });
    await page.clock.runFor(1999);
    assert.equal(await line.count(), 0);
    await page.clock.runFor(1);
    await line.waitFor();
    const personal = /−100,00 ₺\s+[−-]?\d+,\d\d%\s+▼ −100,00 ₺\s+[−-]?\d+,\d\d%$/;
    assert.match(await line.innerText(), /\t80,0000 ₺\n\d\d\.\d\d\.\d{4} \d\d:\d\d\n/);
    assert.match(await line.innerText(), personal);
    assert.match(await page.locator("button.live").innerText(), /Güncelleniyor/);
    answer();
    await page.locator("button.live", { hasText: "Kontrol" }).waitFor();
    // Her iki sütunda da yalnız kullanıcıya düşen zarar görünür.
    assert.match(await line.innerText(), personal);
    assert.equal(await page.locator(".note", { hasText: /GGG (zararı|için toplam zarar)/ }).count(), 0);
    const today = page.locator(".today");
    assert.equal(await today.locator("h3").innerText(), "Günlük getiri dağılımı");
    if (process.env.SHOTS) await today.screenshot({ path: `${process.env.SHOTS}/bugun.png` });
    assert.match(await today.innerText(), /Kripto\s+▼ −100,00 ₺\s+Toplam\s+▼ −100,00 ₺/);
    await line.click();
    assert.match(await page.locator(".note", { hasText: "GGG için toplam zarar" }).innerText(), /GGG için toplam zarar 200,00 ₺.*100,00 ₺ kısmını emanet sahibi karşılıyor.*yansıyan tutar −100,00 ₺/s);
    assert.match(await page.locator(".stats").first().innerText(), /Bugün\s*▼ −100,00 ₺\s*[−-]?\d+,\d\d% · Emanete −100,00 ₺/);
    assert.match(await page.locator(".stats").first().innerText(), /Açık kâr \/ zarar\s*▼ −100,00 ₺[\s\S]*Emanete düşen zarar\s*▼ −100,00 ₺\s*Toplam zarar −200,00 ₺/);
    // Aynı pozisyonun taze fiyatı varsa saati ilerletmeden ekrana gelir.
    const fresh = { ...seen, time: await page.evaluate(() => new Date().toISOString()) };
    await page.route("**/api/book", (r) =>
      r.fulfill({ json: { revision: 1, book, prices: stored, live: { live: [fresh], rates: [] } } }),
    );
    let release;
    const delayed = new Promise((done) => (release = done));
    await page.route("**/api/prices", async (r) => {
      await delayed;
      return r.fulfill({ json: { archive, live: [{ ...seen, price: "85" }], problems: [] } });
    });
    await page.goto("about:blank");
    await page.goto(base);
    await line.waitFor();
    assert.match(await line.innerText(), personal);
    release();
    await page.locator("button.live", { hasText: "Kontrol" }).waitFor();
    assert.match(await line.innerText(), personal);
    // Son seansta 80'den 95'e çıkışın 50'si kullanıcıya, 100'ü emanete gider.
    const yesterday = day(Date.now() - 86400000);
    const past = { prices: [archive.prices[0], row("GGG", day(Date.now() - 2 * 86400000), "80"), row("GGG", yesterday, "95")], fx: [] };
    book.marks[0][13] = yesterday;
    book.marks[0][8] = "950";
    book.history = [[now, "1050", "900", null, "0", "0", "150"]];
    await page.route("**/api/book", (r) => r.fulfill({ json: { revision: 1, book, prices: past } }));
    await page.route("**/api/prices", (r) => r.fulfill({ json: { archive: past, live: [], problems: [] } }));
    await page.clock.resume();
    await page.goto("about:blank");
    await page.goto(base);
    await line.waitFor();
    assert.match(await line.innerText(), /—\s+Son seans · \S+ \+50,00 ₺\s+▼ −50,00 ₺/);
    assert.doesNotMatch(await line.innerText(), /Emanete/);
    assert.match(await today.innerText(), /Kripto\s+0,00 ₺\s+Toplam\s+0,00 ₺/);
    await line.click();
    assert.match(await page.locator(".stats").first().innerText(), /Son seans \S+ \+50,00 ₺ · Emanete \+100,00 ₺/);
    await page.close();
    console.log("trust split ok");
  }
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 1000 } });
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    let fail = false;
    const turns = [];
    await page.route("**/api/book", (r) => r.fulfill({ json: { revision: 1, book: JSON.parse(data) } }));
    await page.route("**/api/prices", (r) => {
      turns.push(r.request().postDataJSON().turn);
      return fail ? r.fulfill({ status: 502, json: {} }) : r.fulfill({ json: market });
    });
    await page.goto(base);
    // 90 nakit + 12,50 güncel fiyat. Alış 10 TL, önceki fiyat 11 TL.
    await page.locator(".hero strong", { hasText: "102,50 ₺" }).waitFor();
    assert.equal(turns[0], "quick");
    const hero = await page.locator(".hero").innerText();
    // Eski günün hareketi bugünün sonucu sayılmaz. Fiyat 5 günden eski olduğu için son seansı da yazılmaz.
    assert.match(hero, /Günlük kâr \/ zarar\s*0,00 ₺/);
    assert.match(hero, /Toplam kâr \/ zarar\s*▲ \+2,50 ₺/);
    const line = await page.locator(".positions .pick").first().innerText();
    assert.match(line, /XYZ[\s\S]*12,50 ₺\s+—\s+Seans yok[\s\S]*\+25,00%/);
    // Sıralama kutusu kapalı listede kaybolur, sekmeler yerinden oynamaz.
    const tabs = page.getByRole("group", { name: "Pozisyon durumu" }),
      spot = () =>
        tabs.evaluate((e) => {
          const box = e.getBoundingClientRect(), card = e.closest("section").getBoundingClientRect();
          return { x: box.x - card.x, y: box.y - card.y };
        }),
      place = await spot();
    await tabs.getByRole("button", { name: /Kapalı/ }).click();
    assert.equal(await page.getByLabel("Sıralama").count(), 0);
    const then = await spot();
    assert.ok(Math.abs(then.x - place.x) < 0.5 && Math.abs(then.y - place.y) < 0.5, JSON.stringify([place, then]));
    await tabs.getByRole("button", { name: /Açık/ }).click();
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/fiyat-${width}.png`, fullPage: true });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    fail = true;
    const clicked = turns.length;
    await page.getByLabel("Fiyatları yenile").click();
    await page.getByText(/Güncel fiyatlar alınamadı/).waitFor();
    assert.equal(turns[clicked], "full");
    assert.equal(await page.locator("button.live").innerText(), "Son kayıt");
    // Yenileme başarısız olsa da son fiyatlar ekranda kalır.
    await page.locator(".hero strong", { hasText: "102,50 ₺" }).waitFor();
    await page.evaluate(() => (location.hash = "#mutabakat"));
    await page.getByText("Örnek uyarı").waitFor();
    await page.evaluate(() => (location.hash = "#varlik"));
    await page.getByRole("button", { name: "Fiyat", exact: true }).click();
    await page.getByRole("img", { name: /XYZ fiyatı/ }).waitFor();
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/gecmis-${width}.png`, fullPage: true });
    assert.deepEqual(errors, []);
    console.log(width, "prices ok");
    await page.close();
  }
} finally {
  await browser?.close();
  server.kill();
}

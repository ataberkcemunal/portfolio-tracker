import { data } from "./example.mjs";
import { chromium } from "playwright";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
const browser = await chromium.launch({ executablePath: process.env.CHROME });
try {
  const example = JSON.parse(data);
  example.cash.push(["A USD", "A", "USD", "0", "0", "5"]);
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    page.setDefaultTimeout(4000);
    page.on("pageerror", (e) => console.error(e.message));
    page.on("console", (m) => {
      if (m.type() === "error") console.error(m.text().slice(0, 130));
    });
    await page.goto(pathToFileURL("Portfoyum.html").href);
    await page
      .locator("input[type=file]")
      .setInputFiles({
        name: "example.json",
        mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify(example)),
      });
    await page.locator(".hero").waitFor();
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      width,
    );
    // Gizle bütün tutarları örter, yüzdeler kalır.
    await page.getByLabel("Tutarları gizle").click();
    assert.doesNotMatch(await page.locator("article").innerText(), /\d ₺/);
    await page.getByLabel("Tutarları göster").click();
    assert.match(await page.locator(".hero strong").innerText(), /100,00 ₺/);
    // Tablolar telefonda da kesilmeden sığar.
    for (const q of [".positions", ".orders"])
      assert.ok(await page.locator(q).evaluate((t) => t.scrollWidth <= t.parentElement.clientWidth), q);
    const map = page.locator(".heat-map");
    await map.getByText("Katkı (₺)").click();
    await map.getByText("YBB").click();
    await map.getByLabel("Varlık grubu").selectOption("Fon");
    await map.getByText(/açık pozisyon yok/).waitFor();
    await map.getByLabel("Varlık grubu").selectOption("Tümü");
    await map.locator(".heat-board button").click();
    await page.getByRole("heading", { level: 1, name: "Varlık" }).waitFor();
    await page.goBack();
    await page.locator(".top nav").getByText("Performans").click();
    const days = page.locator(".heat-days button");
    await days.first().waitFor();
    assert.equal(await days.count(), 90);
    await days.first().click();
    assert.equal(await days.first().getAttribute("aria-pressed"), "true");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    await page.goBack();
    await page.locator(".positions .pick").first().click();
    await page.getByRole("heading", { level: 1, name: "Varlık" }).waitFor();
    assert.equal(await page.evaluate(() => location.hash), "#varlik");
    await page.goBack();
    await page.getByRole("heading", { level: 1, name: "Genel bakış" }).waitFor();
    await page.goForward();
    await page.getByRole("heading", { level: 1, name: "Varlık" }).waitFor();
    await page.reload();
    await page
      .locator("input[type=file]")
      .setInputFiles({
        name: "example.json",
        mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify(example)),
      });
    await page.getByRole("heading", { level: 1, name: "Varlık" }).waitFor();
    await page.getByText("＋ İşlem ekle").click();
    await page.locator("dialog select").first().selectOption("Maaş");
    await page.locator("[name=amount]").fill("100");
    await page.getByText("Önizle →").click();
    await page.getByText(/Yeni toplam servet/).waitFor();
    const shot = (name) =>
      process.env.SHOTS &&
      page.screenshot({ path: `${process.env.SHOTS}/${name}-${width}.png` });
    const confirm = async () => {
      await page.getByText(/Yeni toplam servet/).waitFor();
      await page.getByText("Onayla ve güncel dosyayı indir").click();
      await page.locator("dialog").waitFor({ state: "hidden" });
    };
    const entryRow = (text) => page.locator("tbody tr", { hasText: text }).first();
    const total = async (text) => {
      await page.evaluate(() => (location.hash = "#genel-bakis"));
      await page.locator(".hero", { hasText: text }).waitFor();
      await page.goBack();
      await page.getByRole("heading", { level: 1, name: "İşlemler" }).waitFor();
    };
    await confirm();
    await total("200,00");
    // Düzeltme: alanlar dolu gelir, eski satır listede kalır.
    await entryRow("Geçerli").click();
    await page.getByText("Düzelt", { exact: true }).click();
    assert.equal(await page.locator("[name=amount]").inputValue(), "100");
    await page.locator("[name=amount]").fill("40");
    await page.getByText("Önizle →").click();
    await page.getByText(/Eski kayıt:/).waitFor();
    await shot("duzelt");
    await confirm();
    await total("140,00");
    assert.equal(await entryRow("Düzeltildi").count(), 1);
    // Düzeltilmiş eski satırda işlem yapılamaz.
    await entryRow("Düzeltildi").click();
    assert.equal(await page.getByText("İptal et", { exact: true }).count(), 0);
    await page.getByText("Kapat", { exact: true }).click();
    await entryRow("Geçerli").click();
    await shot("ayrinti");
    await page.getByText("İptal et", { exact: true }).click();
    await confirm();
    await total("100,00");
    await shot("defter");
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      width,
    );
    // Yeni kayıt formu önceki hareketin değerlerini taşımaz.
    await page.getByText("＋ İşlem ekle").click();
    assert.equal(await page.locator("[name=amount]").inputValue(), "");
    await page.locator("dialog select").first().selectOption("Kuruş farkı");
    assert.equal(await page.locator("[name=amount]").inputValue(), "0.01");
    assert.equal(await page.locator("[name=amount]").isEditable(), false);
    await page.locator("[name=target]").selectOption("Artış");
    await page.locator("[name=note]").fill("Örnek dekont");
    await page.getByText("Önizle →").click();
    await page.getByText(/Çekilebilir: 90,00 ₺ → 90,01 ₺/).waitFor();
    await page.keyboard.press("Escape");
    await page.getByText("＋ İşlem ekle").click();
    await page.locator("dialog select").first().selectOption("Döviz Alım/Satım");
    await page.locator("[name=target]").selectOption("A USD");
    for (const [name, value] of Object.entries({ amount: "10", received: "2", rate: "5", fee: "0,25" }))
      await page.locator(`[name=${name}]`).fill(value);
    await page.getByText("Önizle →").click();
    await page.getByText(/Çekilebilir: 90,00 ₺ → 79,75 ₺/).waitFor();
    await page.getByText(/Çekilebilir: 0,00 USD → 2,00 USD/).waitFor();
    await confirm();
    await entryRow("Döviz Alım/Satım").click();
    await page.getByText("Düzelt", { exact: true }).click();
    assert.equal(await page.locator("[name=fee]").inputValue(), "0.25");
    assert.equal(await page.locator("[name=rate]").inputValue(), "5");
    assert.equal(await page.locator("[name=received]").inputValue(), "2");
    await page.close();
    const pendingPage = await browser.newPage({ viewport: { width, height: 900 } });
    const pendingExample = JSON.parse(data);
    pendingExample.cash = [["Aracı A TL", "Aracı A", "TRY", "50", "40", "1"]];
    pendingExample.trades[0][4] = pendingExample.marks[0][1] = "Aracı A";
    await pendingPage.goto(pathToFileURL("Portfoyum.html").href);
    await pendingPage.locator("input[type=file]").setInputFiles({
      name: "pending.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(pendingExample)),
    });
    await pendingPage.locator(".hero").waitFor();
    await pendingPage.locator('.top nav a[href="#hesaplar"]').click();
    await pendingPage.getByRole("columnheader", { name: "Alım gücü (kayıtlı)" }).waitFor();
    const account = pendingPage.getByRole("row").filter({ hasText: "Aracı A TL" });
    assert.match(await account.innerText(), /50,00 ₺.*90,00 ₺.*40,00 ₺/s);
    await pendingPage.getByText("＋ İşlem ekle").click();
    await pendingPage.locator("dialog select").first().selectOption("Alış");
    for (const [name, value] of Object.entries({ symbol: "ABC", qty: "1", amount: "60", fee: "0", tax: "0" }))
      await pendingPage.locator(`[name=${name}]`).fill(value);
    await pendingPage.getByText("Önizle →").click();
    await pendingPage.getByText("Çekilebilir: 50,00 ₺ → 0,00 ₺").waitFor();
    await pendingPage.getByText("Alım gücü: 90,00 ₺ → 30,00 ₺").waitFor();
    await pendingPage.getByText("Takasta: 40,00 ₺ → 30,00 ₺").waitFor();
    assert.equal(await pendingPage.evaluate(() => document.documentElement.scrollWidth), width);
    await pendingPage.close();
    console.log(width, "ok");
  }
} finally {
  await browser.close();
}

import { JSDOM } from "jsdom";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { setTimeout as tick } from "node:timers/promises";
const html = readFileSync("Portfoyum.html", "utf8");
import { data } from "./example.mjs";
const { window: w } = new JSDOM(html, {
  runScripts: "dangerously",
  beforeParse(w) {
    w.scrollTo = () => {};
    w.HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    w.HTMLDialogElement.prototype.close = function () {
      this.open = false;
    };
  },
});
const el = (q) => w.document.querySelector(q);
await tick(100);
assert(
  !w.document
    .querySelector("main")
    .textContent.includes(JSON.parse(data).source),
);
let input = el("input[type=file]");
Object.defineProperty(input, "files", { value: [{ text: async () => data }] });
input.dispatchEvent(new w.Event("change", { bubbles: true }));
await tick(150);
assert(el(".hero"), el("main").textContent);
// Açık tema varsayılandır.
assert.equal(w.document.documentElement.dataset.theme, "light");
const seen = new Set();
const visit = async (link) => {
  link.click();
  await tick(35);
  assert(el("article").textContent.trim(), link.textContent);
  assert.equal(w.location.hash, link.getAttribute("href"));
  seen.add(w.location.hash);
};
const links = (q) => [...w.document.querySelectorAll(q)].map((a) => a.getAttribute("href"));
for (const href of links(".top nav a")) await visit(el(`.top nav a[href="${href}"]`));
for (const section of ["#gelisim", "#hesaplar"]) {
  el(`.top nav a[href="${section}"]`).click();
  await tick(35);
  for (const href of links(".sub a")) {
    await visit(el(`.sub a[href="${href}"]`));
    assert.equal(el("h1").textContent, el(".sub .active").textContent);
  }
}
for (const href of ["#mutabakat", "#ayarlar"]) {
  el("[aria-label=Menü]").click();
  await tick(35);
  await visit(el(`.sheet a[href="${href}"]`));
}
el(".brand").click();
await tick(35);
el(".positions .pick").click();
await tick(35);
assert.equal(w.location.hash, "#varlik");
assert.equal(el("article h2").textContent, "XYZ");
assert.equal(seen.size, 10);
// Önceki sürümün adresi yeni bölümü açar.
w.location.hash = "#islem-defteri";
await tick(35);
assert.equal(el("h1").textContent, "İşlemler");
w.location.hash = "#servet";
await tick(35);
assert.equal(el("h1").textContent, "Gelişim");
w.location.hash = "#bilinmeyen";
await tick(35);
assert.equal(el("h1").textContent, "Genel bakış");
// Baştan aktarılan işlem ekrandan düzeltilir, onaydan önce eski ve yeni değer görünür.
const press = async (name) => {
  [...w.document.querySelectorAll("dialog button")].find((b) => b.textContent.startsWith(name)).click();
  await tick(35);
};
el(".orders .pick").click();
await tick(35);
assert.equal(el("dialog h3").textContent, "İşlem ayrıntısı");
await press("Düzelt");
el("[name=fee]").value = "1,5";
const send = async () => {
  el("dialog form").dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true }));
  await tick(70);
};
await send();
assert.match(el("dialog .changes").textContent, /Komisyon.*1,50.*Net tutar.*11,50.*Toplam kâr/s);
await press("Geri dön");
assert.equal(el("[name=fee]").value, "1.5");
el("[name=qty]").value = "2";
await send();
assert.match(el("dialog .loss").textContent, /adedi uyuşmuyor/);
el("dialog").close();
el(".title .primary").click();
await tick(25);
assert.equal(el("dialog select").value, "Alış");
for (const [name, value] of [["qty", "2"], ["price", "12,5"]]) {
  el(`[name=${name}]`).value = value;
  el(`[name=${name}]`).dispatchEvent(new w.Event("input", { bubbles: true }));
}
assert.equal(el("[name=amount]").value, "25");
const kind = el("dialog select");
kind.value = "Maaş";
kind.dispatchEvent(new w.Event("change", { bubbles: true }));
await tick(35);
el("[name=amount]").value = "123";
el("form").dispatchEvent(
  new w.Event("submit", { bubbles: true, cancelable: true }),
);
await tick(70);
assert.match(el("dialog").textContent, /Yeni toplam servet/);
console.log("11 screens and salary preview OK");
w.close();

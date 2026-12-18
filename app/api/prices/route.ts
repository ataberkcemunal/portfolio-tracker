import { after } from "next/server";
import {
  authorized,
  limit,
  read,
  reply,
  resume,
  supa,
} from "../../../lib/server";
import { forex, keysOf, liveRows, refresh, tick, tracked } from "../../../lib/market";
import type { Archive, Bars, Price } from "../../../lib/engine";
export const maxDuration = 60;
// Anlık tur defteri yeniden okumaz, son turda izlenen varlıkları sorar.
let watched: ReturnType<typeof tracked> | null = null;
// Son yazılan anlık fiyatlar. Yalnız değişen satır veritabanına gider.
const saved = new Map<string, string>();
// Sayfa yeniden açıldığında dünkü kapanış yerine son görülen fiyat gösterilsin diye saklanır.
// Yanıttan sonra yazılır, fiyatı geciktirmez. Kaydedilemezse sonraki tur yeniden dener.
async function remember(token: string, live: Price[], rates: Bars[]) {
  const rows = liveRows(live, rates).filter((r) => saved.get(r.kind + ":" + r.symbol) !== r.at + " " + r.price);
  if (!rows.length) return;
  try {
    await supa("/rest/v1/rpc/save_live", token, { payload: rows });
    for (const r of rows) saved.set(r.kind + ":" + r.symbol, r.at + " " + r.price);
  } catch {}
}
// tick yalnız anlık fiyatı verir. quick ve full eksik günleri tamamlar, arşivi döndürür. since varsa
// yalnız o saniyeden yeni 15 dakikalık fiyatlar gönderilir. Defter kaydına yazmaz.
export async function POST(req: Request) {
  const cookies: string[] = [];
  const origin = process.env.APP_ORIGIN;
  if (
    !origin?.startsWith("https://") ||
    new URL(req.url).origin !== origin ||
    req.headers.get("origin") !== origin ||
    req.headers.get("content-type") !== "application/json"
  )
    return reply({}, 403);
  let token: string;
  try {
    token = await resume(req, cookies);
    await authorized(token);
    limit("prices", 60);
  } catch {
    return reply({}, 401, cookies);
  }
  try {
    const ask = await req.json().catch(() => null),
      since = Number.isInteger(ask?.since) && ask.since > 0 ? new Date(ask.since * 1000).toISOString() : null,
      keys = keysOf(process.env);
    // Anlık kur gelmezse resmî kur kullanılır, diğer fiyatlar beklemez.
    const rates = forex(ask?.turn === "full" || ask?.past === true).catch(() => []);
    if (ask?.turn === "tick" && watched) {
      const [live, now] = await Promise.all([tick(watched, keys), rates]);
      after(() => remember(token, live, now));
      return reply({ live, rates: now, problems: [] }, 200, cookies);
    }
    const { book } = await read(token);
    if (!book) return reply({}, 409, cookies);
    const load = (): Promise<Archive> =>
      supa("/rest/v1/rpc/read_prices", token, { since });
    let archive = await load();
    const { add, live, problems } = await refresh(book, archive, {
      quick: ask?.turn !== "full",
      keys,
    });
    if (add.prices.length + add.fx.length) {
      await supa("/rest/v1/rpc/save_prices", token, { payload: add });
      archive = await load();
    }
    watched = tracked(book, archive);
    const now = await rates;
    after(() => remember(token, live, now));
    return reply({ archive, live, rates: now, problems }, 200, cookies);
  } catch {
    return reply({}, 502, cookies);
  }
}

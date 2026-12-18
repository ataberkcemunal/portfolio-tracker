// Fiyat görevi. Veritabanındaki zamanlayıcı çağırır, site kapalıyken de arşivi günceller.
// Defteri yalnız okur. Kaynaklar ve kurallar lib/market.ts içindedir.
import process from "node:process";
import { keysOf, liveRows, refresh } from "../../../lib/market";

declare const Deno: { serve(handler: (req: Request) => Promise<Response>): void };
async function call(name: string, body: object) {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY!;
  const r = await fetch(`${process.env.SUPABASE_URL}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw Error(name + " " + r.status);
  return r.json();
}
Deno.serve(async (req) => {
  // Anahtarı veritabanı denetler. Yanlış anahtar hiçbir kaynağı çağırmaz.
  const secret = req.headers.get("x-job") ?? "";
  if (req.method !== "POST" || !/^[0-9a-f]{64}$/.test(secret)) return Response.json({}, { status: 403 });
  let data;
  try {
    data = await call("job_read", { secret });
  } catch {
    return Response.json({}, { status: 403 });
  }
  try {
    if (!data.book) return Response.json({}, { status: 409 });
    const { full } = await req.json().catch(() => ({})),
      keys = keysOf(process.env),
      { add, live, problems } = await refresh(data.book, data.archive, { quick: full !== true, bars: true, keys });
    const saved =
      add.prices.length + add.fx.length + (add.bars?.length ?? 0)
        ? await call("job_save", { secret, payload: add })
        : 0;
    // Arşiv başarıyla kaydedildikten sonra önbelleği ayrı güncelle.
    const rows = liveRows(live, []);
    let cached = 0;
    if (rows.length) {
      try {
        cached = await call("job_save", { secret, payload: { live: rows } });
      } catch {
        problems.push("Açılış fiyatları kaydedilemedi.");
      }
    }
    return Response.json({ saved, cached, problems, sources: { finnhub: !!keys.finnhub, alpaca: !!keys.alpaca } });
  } catch {
    return Response.json({}, { status: 502 });
  }
});

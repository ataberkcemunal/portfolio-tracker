// Kayıt kapısı. Veritabanındaki prepare_entries çağırır, önerilen kaydı sitenin hesap kurallarıyla denetler.
// Deftere yazmaz, yalnız önizlemeyi kaydeder. Kurallar lib/propose.ts ve lib/engine.ts içindedir.
import process from "node:process";
import { forex } from "../../../lib/market";
import type { Book } from "../../../lib/engine";
import { propose, suppliedRates } from "../../../lib/propose";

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
  const secret = req.headers.get("x-job") ?? "";
  if (req.method !== "POST" || !/^[0-9a-f]{64}$/.test(secret)) return Response.json({}, { status: 403 });
  const { id } = await req.json().catch(() => ({}));
  if (typeof id !== "string") return Response.json({}, { status: 400 });
  let data;
  try {
    data = await call("proposal_read", { secret, proposal: id });
  } catch {
    return Response.json({}, { status: 403 });
  }
  let result: object;
  try {
    const book: Book = data.book, request = data.request,
      currencies = new Set<string>();
    if (request?.lockRates === true)
      for (const t of book.trades) if (!t[17] && t[8]) currencies.add(t[8]);
    const entries = request?.lockRates === true ? book.events : request?.entries;
    if (Array.isArray(entries)) for (const e of entries) {
      if (!["Alış", "Satış"].includes(e?.kind)) continue;
      const ccy = book.cash.find((r) => r[0] === e.account)?.[2];
      if (ccy && ccy !== "TRY") currencies.add(ccy);
    }
    const warnings: string[] = [];
    for (const b of suppliedRates(request?.quotes)) {
      currencies.delete(b.symbol);
      warnings.push(`${b.symbol} için önizlemeye eklenen harici 15 dakikalık piyasa verisi kullanıldı.`);
    }
    const rates = (await Promise.all([...currencies].map((c) => forex(true, c).catch((e) => {
      const reason = e instanceof Error && /^HTTP \d{3}$|^Kur yanıtı$/.test(e.message) ? e.message : "veri alınamadı";
      warnings.push(`${c} piyasa kuru eksik (${reason}). TCMB yedeğini kontrol et.`);
      return [];
    })))).flat();
    const proposal = propose(book, request, data.prices, () => crypto.randomUUID(), { prices: [], fx: data.fx, rates });
    proposal.summary.uyarilar.push(...warnings);
    result = proposal;
  } catch (e) {
    result = { problem: e instanceof Error ? e.message : "Kayıt denetlenemedi" };
  }
  try {
    await call("proposal_result", { secret, proposal: id, result });
    return Response.json({});
  } catch {
    return Response.json({}, { status: 502 });
  }
});

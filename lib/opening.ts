import { usSession, type Bars, type Price, type replay } from "./engine";

export const POLL = 30_000;
export const OPENING_LIMIT = 2_000;

// Normal seans saatleri bekleme kararı içindir. Tatil ve yarım günlerde de süre sınırlıdır.
export function needsQuote(
  state: Pick<ReturnType<typeof replay>, "marks" | "trades" | "accounts">,
  recent: { live: Price[]; rates: Bars[] } | null | undefined,
  now: number,
) {
  const local = new Date(now + 10800000),
    minutes = local.getUTCHours() * 60 + local.getUTCMinutes(),
    bist = local.getUTCDay() >= 1 && local.getUTCDay() <= 5 && minutes >= 600 && minutes < 1090,
    fresh = (at: number) => at <= now && now - at <= POLL,
    currencies = new Set(state.accounts.filter((a) => !a.free.isZero() || !a.pending.isZero()).map((a) => a.ccy));
  for (const { symbol } of state.marks) {
    const trade = state.trades.find((t) => t[6] === symbol);
    if (!trade) continue;
    if (trade[8]) currencies.add(trade[8]);
    const market = trade[5] === "Kripto" ? "Kripto" : trade[8] === "USD" ? "ABD" : trade[5];
    if (market === "Kripto" || (market === "BIST" && bist) || (market === "ABD" && usSession(now))) {
      if (!recent?.live.some((p) => p.symbol === symbol && p.time && fresh(Date.parse(p.time)))) return true;
    }
  }
  for (const symbol of currencies) {
    // Hafta sonunda da USD için USDT/TL izlenir.
    if (symbol !== "USD" && !((symbol === "EUR" || symbol === "GBP") && usSession(now))) continue;
    const last = recent?.rates.find((r) => r.symbol === symbol)?.rows.at(-1);
    if (!last || !fresh(last[0] * 1000)) return true;
  }
  return false;
}

import { readFileSync } from "node:fs";
import { replay, sum, realizedByCurrency } from "../lib/engine.ts";
import assert from "node:assert/strict";
const b = JSON.parse(readFileSync("private/portfolio.json", "utf8"));
const s = replay({ ...b, events: [] });
const start = b.history.at(-1);
for (const [i, n] of [
  [1, s.gross],
  [2, s.owed],
  [4, s.tax],
  [5, s.personal],
  [6, s.net],
])
  assert(n.eq(start[i]));
for (const method of ["FIFO", "Lot", "Ortalama"]) {
  const result = replay(b, method);
  assert(result.positions.every((x) => !x.qty.isNegative()));
}
console.log(
  "İşlem",
  s.trades.length,
  "Brüt",
  s.gross.toFixed(2),
  "Kısmi net",
  s.net.toFixed(2),
  "Ekstre",
  sum(b.cards.map((t) => t[3])).toFixed(2),
  "Maaş",
  s.salary.toFixed(2),
);
for (const r of realizedByCurrency(s.trades, "Ortalama"))
  console.log(r.currency, r.total?.toFixed(2), "Hariç", r.excluded);
for (const p of s.positions)
  console.log(
    p.symbol,
    p.qty.toFixed(),
    p.real?.toFixed(2) ?? "—",
    p.cost?.toFixed(2) ?? "—",
  );

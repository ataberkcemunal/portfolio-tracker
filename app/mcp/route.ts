import { createHmac, timingSafeEqual } from "node:crypto";
import { read, write, authorized, reply, limit } from "../../lib/server";
import { replay, requireOk, kinds, type Entry } from "../../lib/engine";
import { append } from "../../lib/journal";
const methods = [
  "get_portfolio_summary",
  "get_current_holdings",
  "get_asset_performance",
  "get_realized_profit_loss",
  "get_unrealized_profit_loss",
  "get_all_time_profit_loss",
  "get_transaction_history",
  "get_cash_balances",
  "get_liabilities",
  "get_salary_history",
  "get_expense_summary",
  "get_wealth_history",
  "get_market_prices",
  "get_reconciliation_status",
];
const properties = {
  kind: { type: "string", enum: kinds.filter((k) => k !== "İptal") },
  id: { type: "string" },
  date: { type: "string" },
  account: { type: "string" },
  target: { type: "string" },
  amount: { type: "string" },
  note: { type: "string" },
  symbol: { type: "string" },
  qty: { type: "string" },
  fee: { type: "string" },
  tax: { type: "string" },
};
const entry = {
  type: "object",
  properties,
  additionalProperties: false,
  required: ["id", "kind", "account", "date", "amount", "target", "note"],
};
const readers = methods.map((name) => ({
  name,
  description:
    "Read recorded portfolio data. Unknown values are null. No real-time feed.",
  inputSchema: { type: "object", properties: {}, additionalProperties: false },
  annotations: { readOnlyHint: true },
}));
const writers = [
  {
    name: "preview_transaction",
    description:
      "Validate an accounting entry and get a confirmation code. Use a fresh UUID.",
    inputSchema: { type: "object", properties: { entry }, required: ["entry"] },
  },
  {
    name: "add_transaction",
    description:
      "Only after explicit user approval of preview. Appends a record, never executes trades.",
    inputSchema: {
      type: "object",
      properties: {
        entry,
        confirmation: { type: "string" },
        expires: { type: "number" },
        approved: { const: true },
      },
      required: ["entry", "confirmation", "expires", "approved"],
    },
  },
];
export async function POST(request: Request) {
  const {
    MCP_RESOURCE: resource,
    MCP_CLIENT_IDS: ids,
    MCP_CONFIRM_SECRET: secret,
    SUPABASE_URL: url,
    APP_ORIGIN: origin,
  } = process.env;
  if (
    !origin ||
    !url ||
    !ids ||
    resource !== origin + "/mcp" ||
    !origin.startsWith("https://")
  )
    return reply({}, 503);
  if (request.headers.has("origin") && request.headers.get("origin") !== origin)
    return reply({}, 403);
  let token = "",
    client = "",
    canWrite = false;
  try {
    token =
      request.headers.get("authorization")?.match(/^Bearer ([\w.-]+)$/i)?.[1] ??
      "";
    await authorized(token);
    // Read claims only after Supabase verifies this same token and its owner.
    const claims = JSON.parse(
      Buffer.from(token.split(".")[1], "base64url").toString(),
    );
    const scopes = String(claims.portfolio_scope ?? "").split(" ");
    client = claims.client_id;
    requireOk(
      claims.iss === url + "/auth/v1" &&
        claims.sub === process.env.OWNER_ID &&
        client &&
        ids.split(",").includes(client) &&
        claims.portfolio_resource === resource &&
        scopes.includes("portfolio.read") &&
        claims.exp > Date.now() / 1000,
      "unauthorized",
    );
    canWrite =
      !!secret && secret.length >= 32 && scopes.includes("portfolio.write");
    limit("mcp:" + client, 60);
  } catch {
    return new Response(null, {
      status: 401,
      headers: {
        "WWW-Authenticate":
          'Bearer resource_metadata="' +
          origin +
          '/.well-known/oauth-protected-resource/mcp"',
      },
    });
  }
  if (!request.headers.get("content-type")?.startsWith("application/json"))
    return reply({}, 415);
  let id: unknown = null;
  try {
    const msg = await request.json();
    id = msg.id ?? null;
    requireOk(msg.jsonrpc === "2.0", "RPC");
    const ok = (result: unknown) => reply({ jsonrpc: "2.0", id, result });
    if (msg.method === "initialize")
      return ok({
        protocolVersion: ["2025-03-26", "2025-06-18", "2025-11-25"].includes(
          msg.params?.protocolVersion,
        )
          ? msg.params.protocolVersion
          : "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "portfoyum", version: "0.1.0" },
      });
    if (id === null) return new Response(null, { status: 202 });
    if (msg.method === "ping") return ok({});
    if (msg.method === "tools/list")
      return ok({ tools: canWrite ? [...readers, ...writers] : readers });
    if (msg.method !== "tools/call")
      return reply({
        jsonrpc: "2.0",
        id,
        error: { code: -32601, message: "Method not found" },
      });
    const { name, arguments: a } = msg.params;
    const { revision, book } = await read(token);
    requireOk(book, "missing");
    const s = replay(book);
    const content = (value: unknown) =>
      ok({ content: [{ type: "text", text: JSON.stringify(value) }] });
    const perf = s.positions.map((p) => {
      const m = s.marks.find(
        (m) => m.symbol === p.symbol && m.bank === p.account,
      );
      const open = p.qty.isZero()
        ? "0"
        : p.currency === "TRY" && m?.value && p.cost
          ? m.value.minus(p.cost).toFixed()
          : null;
      return {
        symbol: p.symbol,
        account: p.account,
        currency: p.unknown ? "mixed" : p.currency,
        realized: p.real,
        open,
        total: p.real && open ? p.real.plus(open) : null,
        estimate: p.estimate,
        missingTax: p.missingTax,
      };
    });
    const values = [
      {
        gross: s.gross,
        partialNet: s.net,
        knownDebt: s.owed,
        knownPotentialTax: s.tax,
      },
      s.marks,
      perf,
      perf,
      perf,
      perf,
      s.trades,
      s.accounts,
      { principal: s.debt, cards: Object.fromEntries(s.cards) },
      book.flows
        .filter((x) => x[2] === "Maaş")
        .concat(
          s.entries
            .filter((x) => x.kind === "Maaş")
            .map((x) => [x.date, x.amount]),
        ),
      { newExpenses: s.spent, statements: book.cards },
      s.series,
      s.marks.map((m) => ({ asset: m.symbol, date: m.date, price: m.price })),
      book.issues,
    ];
    if (methods.includes(name)) return content(values[methods.indexOf(name)]);
    requireOk(
      canWrite && secret && writers.some((t) => t.name === name),
      "scope",
    );
    const e: Entry = a.entry;
    requireOk(
      /^[0-9a-f-]{36}$/i.test(e.id) &&
        Object.entries(e).every(
          ([k, v]) =>
            Object.hasOwn(properties, k) &&
            typeof v === "string" &&
            v.length <= 160,
        ),
      "invalid",
    );
    const next = append(book, [e]);
    const expires =
      name === "preview_transaction" ? Date.now() + 300000 : a.expires;
    const signed = createHmac("sha256", secret)
      .update(
        JSON.stringify([client, revision, expires, Object.entries(e).sort()]),
      )
      .digest();
    if (name === "preview_transaction")
      return content({
        entry: e,
        partialNet: replay(next).net,
        expires,
        confirmation: signed.toString("hex"),
      });
    requireOk(
      a.approved === true &&
        Number.isSafeInteger(expires) &&
        expires > Date.now() &&
        timingSafeEqual(signed, Buffer.from(a.confirmation, "hex")),
      "preview",
    );
    const updated = await write(token, revision, next);
    requireOk(updated, "conflict");
    return content({ revision: updated });
  } catch {
    return reply({
      jsonrpc: "2.0",
      id,
      error: {
        code: -32602,
        message: "İstek reddedildi. Yetki, kayıt veya sürümü kontrol edin.",
      },
    });
  }
}

import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { GET, POST, PUT, DELETE } from "../app/api/book/route";
const url = "https://example.test/api/book";
const DAY = 86400;
const now = () => Math.floor(Date.now() / 1000);
function jwt(start: number | null) {
  const body = start === null ? {} : { amr: [{ method: "password", timestamp: start }] };
  return `h.${Buffer.from(JSON.stringify(body)).toString("base64url")}.s`;
}
type Options = {
  start?: number | null;
  user?: string;
  token?: number;
  logout?: number;
  me?: number;
  prices?: number;
  live?: number;
};
let calls: string[];
function backend({ start = now(), user = "owner", token = 200, logout = 204, me = 200, prices = 200, live = 200 }: Options = {}) {
  calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string) => {
      const path = input.replace("https://example.supabase.co", "");
      calls.push(path);
      if (path.startsWith("/auth/v1/token"))
        return Response.json(
          { access_token: jwt(start), refresh_token: "next", expires_in: 3600 },
          { status: token },
        );
      if (path.startsWith("/auth/v1/logout"))
        return new Response(null, { status: logout });
      if (path === "/auth/v1/user")
        return Response.json(
          { id: user, email_confirmed_at: "2020-01-01" },
          { status: me },
        );
      if (path.endsWith("/read_spending")) return Response.json({ statements: [], edits: [], seen: 0 });
      if (path.endsWith("/read_live")) return Response.json({ live: [], rates: [] }, { status: live });
      if (path.endsWith("/read_prices"))
        return Response.json({ prices: [], fx: [] }, { status: prices });
      return Response.json([{ revision: 3 }]);
    }),
  );
}
function ask(method: string, cookie = "", body?: unknown) {
  return new Request(url, {
    method,
    headers: {
      cookie,
      origin: "https://example.test",
      "content-type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
}
const age = (r: Response, name: string) =>
  Number(
    r.headers
      .getSetCookie()
      .find((c) => c.startsWith(name + "="))
      ?.match(/Max-Age=(\d+)/)?.[1] ?? NaN,
  );
const ACCESS = "__Host-portfolio";
const REFRESH = "__Host-portfolio-refresh";
beforeEach(() => {
  vi.stubEnv("APP_ORIGIN", "https://example.test");
  vi.stubEnv("SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "mock");
  vi.stubEnv("OWNER_ID", "owner");
  vi.stubEnv("PORTFOLIO_GATE", "x".repeat(32));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
const login = { email: "a@example.test", password: "sentetik" };
it("login keeps the session for seven idle days in protected cookies", async () => {
  backend();
  const r = await POST(ask("POST", "", login));
  expect(r.status).toBe(200);
  expect(await r.json()).toEqual({});
  expect(age(r, ACCESS)).toBe(2700);
  expect(age(r, REFRESH)).toBe(7 * DAY);
  for (const c of r.headers.getSetCookie())
    expect(c).toMatch(/; Secure; HttpOnly; SameSite=Strict; Path=\/;/);
});
it("login by another user sets no cookie", async () => {
  backend({ user: "different" });
  const r = await POST(ask("POST", "", login));
  expect(r.status).toBe(401);
  expect(r.headers.getSetCookie()).toEqual([]);
});
it("login without an authentication time stays short", async () => {
  backend({ start: null });
  const r = await POST(ask("POST", "", login));
  expect(r.status).toBe(200);
  expect(age(r, ACCESS)).toBe(2700);
  expect(age(r, REFRESH)).toBe(0);
});
it("valid access cookie is not refreshed", async () => {
  backend();
  const r = await GET(ask("GET", `${ACCESS}=${jwt(now())}; ${REFRESH}=old`));
  expect(r.status).toBe(200);
  expect(calls.some((c) => c.includes("/token"))).toBe(false);
  expect(r.headers.getSetCookie()).toEqual([]);
});
it("missing access cookie is renewed and rotated", async () => {
  backend();
  const r = await GET(ask("GET", `${REFRESH}=old`));
  expect(r.status).toBe(200);
  expect(await r.json()).toEqual({
    revision: 3,
    prices: { prices: [], fx: [] },
    live: { live: [], rates: [] },
    spending: { statements: [], edits: [], seen: 0 },
  });
  expect(calls[0]).toBe("/auth/v1/token?grant_type=refresh_token");
  expect(r.headers.getSetCookie()[1]).toContain(REFRESH + "=next;");
});
it("thirty day limit shortens and then ends the session", async () => {
  backend({ start: now() - 28 * DAY });
  const near = await GET(ask("GET", `${REFRESH}=old`));
  expect(near.status).toBe(200);
  expect(age(near, REFRESH)).toBeGreaterThan(2 * DAY - 5);
  expect(age(near, REFRESH)).toBeLessThanOrEqual(2 * DAY);
  backend({ start: now() - 30 * DAY });
  const over = await GET(ask("GET", `${REFRESH}=old`));
  expect(over.status).toBe(401);
  expect(age(over, REFRESH)).toBe(0);
  expect(calls).toContain("/auth/v1/logout?scope=local");
  expect(calls.some((c) => c.startsWith("/rest/"))).toBe(false);
});
it("rejected refresh clears cookies, an outage keeps them", async () => {
  backend({ token: 400 });
  const rejected = await GET(ask("GET", `${REFRESH}=old`));
  expect(rejected.status).toBe(401);
  expect(age(rejected, REFRESH)).toBe(0);
  backend({ token: 503 });
  const outage = await GET(ask("GET", `${REFRESH}=old`));
  expect(outage.status).toBe(401);
  expect(outage.headers.getSetCookie()).toEqual([]);
});
it("rotated cookies survive a later failure", async () => {
  backend({ me: 503 });
  const r = await GET(ask("GET", `${REFRESH}=old`));
  expect(r.status).toBe(401);
  expect(r.headers.getSetCookie()[1]).toContain(REFRESH + "=next;");
});
it("refresh cannot bypass owner or origin checks", async () => {
  backend({ user: "different" });
  expect((await GET(ask("GET", `${REFRESH}=old`))).status).toBe(401);
  expect(calls.some((c) => c.startsWith("/rest/"))).toBe(false);
  backend();
  const forged = new Request(url, {
    method: "PUT",
    headers: {
      cookie: `${REFRESH}=old`,
      origin: "https://evil.test",
      "content-type": "application/json",
    },
  });
  expect((await PUT(forged)).status).toBe(403);
  expect(calls).toEqual([]);
});
it("sign out revokes one or all sessions", async () => {
  for (const [body, scope] of [
    [{ all: false }, "local"],
    [{ all: true }, "global"],
  ] as const) {
    backend();
    const r = await DELETE(ask("DELETE", `${REFRESH}=old`, body));
    expect(r.status).toBe(200);
    expect(age(r, ACCESS)).toBe(0);
    expect(age(r, REFRESH)).toBe(0);
    expect(calls.at(-1)).toBe("/auth/v1/logout?scope=" + scope);
  }
});
it("failed sign out is reported but clears this device", async () => {
  backend({ logout: 503 });
  const local = await DELETE(ask("DELETE", `${ACCESS}=${jwt(now())}`));
  expect(local.status).toBe(502);
  expect(age(local, REFRESH)).toBe(0);
  backend({ logout: 403 });
  const ended = await DELETE(ask("DELETE", `${ACCESS}=${jwt(now())}`));
  expect(ended.status).toBe(200);
  const all = await DELETE(
    ask("DELETE", `${ACCESS}=${jwt(now())}`, { all: true }),
  );
  expect(all.status).toBe(502);
});
it("unreadable price archive does not block the ledger", async () => {
  backend({ prices: 500, live: 500 });
  const r = await GET(ask("GET", `${ACCESS}=${jwt(now())}`));
  expect(r.status).toBe(200);
  expect(await r.json()).toEqual({ revision: 3, prices: null, live: null, spending: { statements: [], edits: [], seen: 0 } });
});

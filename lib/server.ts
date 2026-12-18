import { replay, type Book } from "./engine";
import { amend, canonical, validateChange, type Fix } from "./journal";
const hits = new Map<string, { count: number; end: number }>();
export function limit(key: string, max: number) {
  const now = Date.now();
  for (const [k, v] of hits) if (v.end <= now) hits.delete(k);
  const v = hits.get(key) ?? { count: 0, end: now + 60000 };
  hits.set(key, v);
  if (++v.count > max) throw Error("Limit");
}
export async function supa(path: string, token?: string, body?: unknown) {
  const {
    SUPABASE_URL: url,
    SUPABASE_PUBLISHABLE_KEY: key,
    OWNER_ID: owner,
  } = process.env;
  if (!url?.match(/^https:\/\/[a-z0-9-]+\.supabase\.co$/) || !key || !owner)
    throw Error("Setup");
  const extra: Record<string, string> = {};
  if (path.startsWith("/rest/")) {
    const gate = process.env.PORTFOLIO_GATE;
    if (!gate || gate.length < 32) throw Error("Setup");
    extra["x-portfolio-gate"] = gate;
  }
  const r = await fetch(url + path, {
    method: body ? "POST" : "GET",
    headers: {
      ...extra,
      apikey: key,
      ...(token ? { Authorization: "Bearer " + token } : {}),
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(8000),
  });
  // Geçici arıza oturumun geçersiz olduğu anlamına gelmez.
  if (!r.ok)
    throw Error(r.status >= 500 || r.status === 429 ? "Unavailable" : "Denied");
  return r.status === 204 ? null : r.json();
}
export async function authorized(token: string) {
  if (!token || !process.env.OWNER_ID) throw Error("No user");
  const user = await supa("/auth/v1/user", token);
  if (user.id !== process.env.OWNER_ID || !user.email_confirmed_at)
    throw Error("Denied");
}
export async function read(
  token: string,
): Promise<{ revision: number; book?: Book }> {
  const [row] = await supa("/rest/v1/journals?select=revision,book", token);
  return row ?? { revision: 0 };
}
export async function write(token: string, revision: number, book: Book) {
  const prev = await read(token);
  if (prev.revision !== revision) return null;
  if (prev.book) validateChange(prev.book, book);
  else replay(book);
  return supa("/rest/v1/rpc/save_journal", token, {
    expected: revision,
    payload: canonical(book),
  });
}
export async function correct(token: string, revision: number, fix: Fix) {
  const prev = await read(token);
  if (prev.revision !== revision || !prev.book) return null;
  const t = amend(prev.book, fix).trades.find((x) => x[0] === fix.seq)!;
  return supa("/rest/v1/rpc/correct_trade", token, {
    expected: revision,
    seq: Number(fix.seq),
    fix: {
      date: t[1],
      time: t[2],
      qty: t[9],
      price: t[10],
      gross: t[12],
      fee: t[13],
      tax: t[14],
      net: t[16],
      status: t[15],
      note: t[18],
    },
  });
}
const DAY = 86400;
const IDLE = 7 * DAY;
const MAX = 30 * DAY;
type Session = {
  access_token: string;
  refresh_token: string;
  expires_in: number;
};
function cookie(name: string, value: string, age: number) {
  return `${name}=${value}; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=${Math.max(0, Math.floor(age))}`;
}
function pick(req: Request, name: string) {
  for (const part of (req.headers.get("cookie") ?? "").split("; "))
    if (part.startsWith(name + "="))
      return part.slice(name.length + 1).match(/^[\w.-]+$/)?.[0] ?? "";
  return "";
}
export const signedOut = [
  cookie("__Host-portfolio", "", 0),
  cookie("__Host-portfolio-refresh", "", 0),
];
// Girişten bu yana geçen süre, Supabase'in belirtece yazdığı amr zamanından okunur.
// Yalnızca doğrudan Supabase'den alınan belirteçle çağırın, imza denetlenmez.
// Zaman okunamazsa null döner.
function remaining(token: string) {
  try {
    const { amr } = JSON.parse(
      Buffer.from(token.split(".")[1], "base64url").toString(),
    );
    const start = Math.min(
      ...amr.map((x: { timestamp?: unknown }) => Number(x.timestamp)),
    );
    return Number.isFinite(start)
      ? Math.min(MAX, start + MAX - Date.now() / 1000)
      : null;
  } catch {
    return null;
  }
}
export async function establish(s: Session) {
  const left = remaining(s.access_token);
  if (left !== null && left <= 0) {
    await supa("/auth/v1/logout?scope=local", s.access_token, {}).catch(
      () => null,
    );
    throw Error("Denied");
  }
  // Erişim çerezi belirteçten önce biter, yokluğu yenileme gerektiğini gösterir.
  const access = cookie(
    "__Host-portfolio",
    s.access_token,
    Math.min(2700, s.expires_in - 60, left ?? MAX),
  );
  // Giriş zamanı bilinmiyorsa üst sınır uygulanamaz, oturum uzatılmaz.
  if (left === null || !/^[\w.-]+$/.test(s.refresh_token ?? ""))
    return [access, cookie("__Host-portfolio-refresh", "", 0)];
  return [
    access,
    cookie("__Host-portfolio-refresh", s.refresh_token, Math.min(IDLE, left)),
  ];
}
// cookies dizisi, sonraki adım hata verse bile yanıta eklenmelidir.
export async function resume(req: Request, cookies: string[]) {
  const token = pick(req, "__Host-portfolio");
  if (token) return token;
  const refresh = pick(req, "__Host-portfolio-refresh");
  if (!refresh) return "";
  try {
    const s: Session = await supa(
      "/auth/v1/token?grant_type=refresh_token",
      undefined,
      { refresh_token: refresh },
    );
    cookies.push(...(await establish(s)));
    return s.access_token;
  } catch (e) {
    if (e instanceof Error && e.message === "Denied")
      cookies.push(...signedOut);
    throw e;
  }
}
export function reply(data: unknown, status = 200, cookies: string[] = []) {
  return Response.json(data, {
    status,
    headers: [
      ["Cache-Control", "private, no-store"],
      ...cookies.map((c): [string, string] => ["Set-Cookie", c]),
    ],
  });
}

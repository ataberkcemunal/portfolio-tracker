import {
  supa,
  authorized,
  read,
  write,
  correct,
  reply,
  limit,
  resume,
  establish,
  signedOut,
} from "../../../lib/server";
async function signOut(req: Request) {
  const all = (await req.json().catch(() => null))?.all === true;
  try {
    const token = await resume(req, []);
    if (token)
      await supa(
        "/auth/v1/logout?scope=" + (all ? "global" : "local"),
        token,
        {},
      );
    else if (all) return reply({}, 502, signedOut);
  } catch (e) {
    // Reddedilen belirteç bu oturumun zaten bittiğini gösterir, diğer cihazları göstermez.
    if (all || !(e instanceof Error) || e.message !== "Denied")
      return reply({}, 502, signedOut);
  }
  return reply({}, 200, signedOut);
}
async function route(req: Request) {
  const cookies: string[] = [];
  try {
    const origin = process.env.APP_ORIGIN;
    if (
      !origin?.startsWith("https://") ||
      new URL(req.url).origin !== origin ||
      (req.method !== "GET" &&
        (req.headers.get("origin") !== origin ||
          req.headers.get("content-type") !== "application/json"))
    )
      return reply({}, 403);
    if (req.method === "DELETE") return await signOut(req);
    if (req.method === "POST") {
      limit("login", 8);
      const { email, password } = await req.json();
      if (typeof email !== "string" || typeof password !== "string")
        return reply({}, 400);
      const session = await supa(
        "/auth/v1/token?grant_type=password",
        undefined,
        { email, password },
      );
      await authorized(session.access_token);
      return reply({}, 200, await establish(session));
    }
    const token = await resume(req, cookies);
    await authorized(token);
    limit("book", 100);
    if (req.method === "GET") {
      // Arşiv okunamazsa defter yine açılır, fiyatlar sonradan istenir.
      const [data, prices, live, spending] = await Promise.all([
        read(token),
        supa("/rest/v1/rpc/read_prices", token, {}).catch(() => null),
        // Bugün son görülen anlık fiyatlar. Okunamazsa ilk görüntü kayıtlı kapanışla açılır.
        supa("/rest/v1/rpc/read_live", token, {}).catch(() => null),
        // Ekstreler okunamazsa null döner, ekran bunu eksik veri olarak yazar.
        supa("/rest/v1/rpc/read_spending", token, {}).catch(() => null),
      ]);
      return reply({ ...data, prices, live, spending }, 200, cookies);
    }
    const { book, revision, fix } = await req.json();
    const result = fix
      ? await correct(token, revision, fix)
      : await write(token, revision, book);
    return result
      ? reply({ revision: result }, 200, cookies)
      : reply({}, 409, cookies);
  } catch {
    return reply({}, 401, cookies);
  }
}
export { route as GET, route as POST, route as PUT, route as DELETE };

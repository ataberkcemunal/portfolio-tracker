import { authorized, limit, reply, resume, supa } from "../../../lib/server";
// Harcamanın adı, kategorisi veya tutarı için düzenleme ekler. İlk kayıt değişmez. Defter kaydına yazmaz.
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
    limit("spending", 60);
  } catch {
    return reply({}, 401, cookies);
  }
  try {
    await supa("/rest/v1/rpc/save_expense_edits", token, { payload: await req.json() });
  } catch {
    return reply({}, 409, cookies);
  }
  try {
    return reply(await supa("/rest/v1/rpc/read_spending", token, {}), 200, cookies);
  } catch {
    return reply({}, 502, cookies);
  }
}

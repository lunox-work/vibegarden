// Tier 2's Auth.js and Better Auth, by an email and a password (Auth.js's
// Credentials, Better Auth's emailAndPassword) or a link by mail. Their
// sign-in service is the app's own server, so what stands in is what that
// server needs on this machine: the copy's kind of database (D2's
// makeDatabase, through database.mjs databaseFor), its settings pointed at
// it, and the mailbox (mailbox.mjs) for a link. Nobody is in that database
// but the demo login's own rows: the made-up person signs up through the
// app's own form (signin.mjs typeUp), else, for Better Auth, by the sign-up
// endpoint that form calls (signUpByApi). Nothing here writes a person's
// row by itself.
import { databaseFor } from "../database.mjs";

// Better Auth's routes, under its basePath (/api/auth unless the app says)
export async function basePathOf(scan) {
  for (const file of scan.sources ?? []) {
    const text = await scan.ctx.read(file).catch(() => null);
    if (!text || !/better-auth/.test(text)) continue;
    const m = /\bbasePath\s*:\s*["'`](\/[^"'`]*)["'`]/.exec(text);
    if (m) return m[1].replace(/\/$/, "");
  }
  return "/api/auth";
}

// { env, said, close, basePath }: env the app's database settings, where a
// database could be made
export async function passwordStandIn({ library, dir, scan, home }) {
  const made = await databaseFor({ dir, scan, home }).catch((error) => ({ said: `none made: ${String(error?.message ?? error).split("\n")[0]}` }));
  return { env: made.env ?? {}, said: made.said ?? null, close: async () => { await made.close?.().catch(() => {}); }, basePath: library === "better-auth" ? await basePathOf(scan) : "/api/auth" };
}

// Better Auth's own sign-up, from the person's context, as its form would
// call it: { ok, status }
export async function signUpByApi(context, url, basePath, { email, password, name = "Corpus Member" }) {
  const origin = new URL(url).origin;
  const response = await context.request.post(new URL(`${basePath}/sign-up/email`, url).href, { data: { email, password, name }, headers: { origin, referer: `${origin}/` }, timeout: 30000 }).catch((error) => ({ ok: () => false, status: () => String(error.message ?? error).split("\n")[0] }));
  return { ok: response.ok(), status: response.status() };
}

// The app's own sign-out, from the person's context, best effort: Better
// Auth's endpoint, or Auth.js's with its CSRF token
export async function signOutByApi(context, url, library, basePath) {
  const origin = new URL(url).origin, headers = { origin, referer: `${origin}/` };
  try {
    if (library === "better-auth") { await context.request.post(new URL(`${basePath}/sign-out`, url).href, { data: {}, headers, timeout: 15000 }); return; }
    const csrf = await (await context.request.get(new URL("/api/auth/csrf", url).href, { timeout: 15000 })).json().catch(() => ({}));
    if (csrf?.csrfToken) await context.request.post(new URL("/api/auth/signout", url).href, { form: { csrfToken: csrf.csrfToken }, headers, timeout: 15000 });
  } catch { /* the person's browser is emptied all the same */ }
}

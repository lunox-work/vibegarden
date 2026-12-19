// Tier 2's Supabase: a local server that answers as its sign-in service
// would, so an app's own library holds a session it believes, for a made-up
// person on nobody's account. Sign up and sign in by password, the user, a
// refresh (in the same session, each refresh token once, with Supabase's
// reuse interval and detection), a sign-out; access tokens signed with a made-up secret (HS256),
// as short-lived as asked; rows as a demo login's (answerSupabase in
// src/demo/supabase.mjs) for a signed-in request, none for a visitor. Every
// write but a sign-in is refused, and what it heard is kept.
// Started from the lab's stand-in (scripts/lab/backend.mjs).
//
//   const sb = await supabaseStandIn({ people: [{ email, password, role }], ttl: 3600 })
//   sb.url, sb.anonKey, sb.heard, sb.ttl = 30, sb.signOut(email), sb.close()
import { createHash, createHmac, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { answerSupabase } from "../../../src/demo/supabase.mjs";
import { fromOf } from "../open.mjs";

export const STAND_IN_SECRET = "corpus-stand-in-secret-not-anyones-0123456789";
const b64 = (v) => Buffer.from(typeof v === "string" ? v : JSON.stringify(v)).toString("base64url");
export function sign(claims, secret = STAND_IN_SECRET) {
  const body = `${b64({ alg: "HS256", typ: "JWT" })}.${b64(claims)}`;
  return `${body}.${createHmac("sha256", secret).update(body).digest("base64url")}`;
}
// The claims of a token this stand-in signed, still good, or null with why
export function verify(token, { secret = STAND_IN_SECRET, now = Date.now() } = {}) {
  const [head, body, mac] = String(token ?? "").split(".");
  if (!head || !body || !mac) return { claims: null, why: "no token" };
  if (createHmac("sha256", secret).update(`${head}.${body}`).digest("base64url") !== mac) return { claims: null, why: "bad signature" };
  let claims;
  try { claims = JSON.parse(Buffer.from(body, "base64url").toString()); } catch { return { claims: null, why: "unreadable" }; }
  if (claims.exp && claims.exp * 1000 <= now) return { claims: null, why: "expired" };
  return { claims, why: null };
}
// Supabase's refresh token reuse interval, in seconds
const REUSE_S = 10;
const idOf = (email) => { const h = createHash("sha1").update(`corpus:${email}`).digest("hex"); return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`; };
const AT = "2026-01-01T00:00:00.000Z";

export async function supabaseStandIn({ people = [], ttl = 3600, shapes = null, whoFor = null, now = Date.now } = {}) {
  const users = new Map(people.map((p) => [p.email.toLowerCase(), { ...p, id: idOf(p.email.toLowerCase()) }]));
  const sessions = new Map(), refreshes = new Map(), heard = [];
  const state = { ttl };
  const userOf = (u) => ({ id: u.id, aud: "authenticated", role: "authenticated", email: u.email, email_confirmed_at: AT, confirmed_at: AT, last_sign_in_at: AT, app_metadata: { provider: "email", providers: ["email"], role: u.role ?? null }, user_metadata: { full_name: u.name ?? u.email.split("@")[0], role: u.role ?? null }, identities: [], created_at: AT, updated_at: AT, is_anonymous: false });
  // A sign-in opens a session; a refresh goes on in the same one, as
  // Supabase's does, so an access token given before it still reads until
  // it runs out
  const open = (u, sid = randomUUID()) => {
    const iat = Math.floor(now() / 1000), refresh = randomUUID().replaceAll("-", "");
    if (!sessions.has(sid)) sessions.set(sid, { email: u.email, live: true });
    refreshes.set(refresh, { sid, used: null });
    const access = sign({ sub: u.id, email: u.email, role: "authenticated", aud: "authenticated", iat, exp: iat + state.ttl, session_id: sid, user_role: u.role ?? null, app_metadata: { role: u.role ?? null } });
    return { access_token: access, refresh_token: refresh, token_type: "bearer", expires_in: state.ttl, expires_at: iat + state.ttl, user: userOf(u) };
  };
  const err = (status, code, msg) => ({ status, body: { code: status, error_code: code, msg, message: msg, error: code, error_description: msg } });
  // Who a request's bearer token is, or why not
  const bearer = (headers) => {
    const token = /^Bearer (.+)$/i.exec(headers.authorization ?? "")?.[1];
    const { claims, why } = verify(token, { now: now() });
    if (!claims) return { user: null, why };
    if (claims.role !== "authenticated") return { user: null, why: "anon" };
    if (!sessions.get(claims.session_id)?.live) return { user: null, why: "session_not_found" };
    return { user: users.get(claims.email), claims, why: null };
  };

  async function answer(req, url, text) {
    let body = {};
    try { body = text ? JSON.parse(text) : {}; } catch {}
    const path = url.pathname;
    if (path === "/auth/v1/health") return { status: 200, body: { name: "GoTrue", version: "corpus" } };
    if (path === "/auth/v1/settings") return { status: 200, body: { external: { email: true }, disable_signup: false, mailer_autoconfirm: true } };
    if (req.method === "POST" && path === "/auth/v1/token") {
      const grant = url.searchParams.get("grant_type");
      if (grant === "password") {
        const u = users.get(String(body.email ?? "").trim().toLowerCase());
        return u && u.password === body.password ? { status: 200, body: open(u) } : err(400, "invalid_credentials", "Invalid login credentials");
      }
      if (grant === "refresh_token") {
        // Each refresh token once. Used again within REUSE_S it renews as
        // Supabase's reuse interval lets it; later, the whole session ends,
        // as Supabase's reuse detection ends it: what the app's server
        // renewing a copy of the person's token did to the person's own
        const token = refreshes.get(String(body.refresh_token ?? ""));
        const session = token && sessions.get(token.sid);
        if (!session?.live) return err(400, "refresh_token_not_found", "Invalid Refresh Token: Refresh Token Not Found");
        if (token.used !== null && now() - token.used > REUSE_S * 1000) { session.live = false; return err(400, "refresh_token_already_used", "Invalid Refresh Token: Already Used"); }
        token.used ??= now();
        return { status: 200, body: open(users.get(session.email), token.sid) };
      }
      return err(400, "unsupported_grant_type", "Unsupported grant type");
    }
    if (req.method === "POST" && path === "/auth/v1/signup") {
      const email = String(body.email ?? "").trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+$/.test(email) || !body.password) return err(422, "validation_failed", "Signup requires a valid email and password");
      if (!users.has(email)) users.set(email, { email, password: body.password, id: idOf(email), role: null });
      return { status: 200, body: open(users.get(email)) };
    }
    if (path === "/auth/v1/user") {
      const who = bearer(req.headers);
      if (!who.user) return who.why === "session_not_found" ? err(403, "session_not_found", "Session from session_id claim in JWT does not exist") : err(401, who.why === "expired" ? "bad_jwt" : "no_authorization", who.why === "expired" ? "invalid JWT: unable to parse or verify signature, token has invalid claims: token is expired" : "This endpoint requires a valid Bearer token");
      return req.method === "GET" ? { status: 200, body: userOf(who.user) } : err(403, "corpus_read_only", "The stand-in doesn't change users");
    }
    if (req.method === "POST" && path === "/auth/v1/logout") {
      const { claims } = verify(/^Bearer (.+)$/i.exec(req.headers.authorization ?? "")?.[1]);
      if (claims?.session_id && sessions.has(claims.session_id)) sessions.get(claims.session_id).live = false;
      return { status: 204, body: null };
    }
    if (path.startsWith("/auth/v1/")) return err(403, "corpus_signed_out", "The stand-in can't sign in this way");
    // Rows: a signed-in person's as a demo login's would be, a visitor's none
    if (/^\/rest\/v1\//.test(path)) {
      if (!["GET", "HEAD"].includes(req.method) && !/^\/rest\/v1\/rpc\//.test(path)) return { status: 403, body: { code: "corpus_read_only", message: "The stand-in answers reads only" } };
      const who = bearer(req.headers);
      // A token that ran out is turned away, as PostgREST does; one whose
      // session was signed out still reads until it runs out, as there
      if (who.why === "expired") return { status: 401, body: { code: "PGRST301", details: null, hint: null, message: "JWT expired" } };
      if (who.user && shapes && whoFor) {
        const said = await Promise.resolve(answerSupabase({ method: req.method, url, headers: req.headers, body, text }, whoFor(who.user), shapes)).catch(() => null);
        if (said) return said.empty ?? said;
      }
      return { status: 200, body: [], headers: { "content-range": "*/0" } };
    }
    return { status: 403, body: { code: "corpus_read_only", message: `The stand-in doesn't answer ${req.method} ${path}` } };
  }

  const server = createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", async () => {
      const url = new URL(req.url, "http://stand-in"), text = Buffer.concat(chunks).toString("utf8");
      const cors = { "access-control-allow-origin": req.headers.origin ?? "*", "access-control-allow-credentials": "true", "access-control-allow-methods": "GET, HEAD, POST, PATCH, PUT, DELETE, OPTIONS", "access-control-allow-headers": req.headers["access-control-request-headers"] ?? "*", "access-control-expose-headers": "content-range, x-total-count" };
      if (req.method === "OPTIONS") { res.writeHead(204, cors); res.end(); return; }
      const said = await answer(req, url, text).catch((error) => ({ status: 500, body: { message: error.message } }));
      heard.push({ at: now(), method: req.method, path: url.pathname, grant: url.searchParams.get("grant_type"), status: said.status, person: req.headers["x-corpus-person"] === "1", from: fromOf(req.headers), text });
      res.writeHead(said.status, { ...cors, ...(said.body === null || said.body === undefined ? {} : { "content-type": "application/json" }), ...(said.headers ?? {}) });
      res.end(said.body === null || said.body === undefined || req.method === "HEAD" ? undefined : said.text ?? JSON.stringify(said.body));
    });
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const url = `http://127.0.0.1:${server.address().port}`;
  return {
    url, heard,
    anonKey: sign({ role: "anon", iss: "supabase", iat: 1767225600, exp: 4070908800 }),
    get ttl() { return state.ttl; }, set ttl(s) { state.ttl = s; },
    // Every session of this person's ends, as their own sign-out would
    signOut(email) { for (const s of sessions.values()) if (s.email === email.toLowerCase()) s.live = false; },
    // What the garden's browser asked to renew: a refresh not from the
    // person, from a browser or (from: "server") the app's own server
    gardenRefreshes: (from = null) => heard.filter((h) => h.grant === "refresh_token" && !h.person && (!from || h.from === from)).length,
    close: () => { server.closeAllConnections?.(); server.close(); },
  };
}

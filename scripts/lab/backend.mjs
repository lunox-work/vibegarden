// The lab's stand-in for a Lovable app's hosted Supabase project, so the
// lab never calls someone else's live backend.
//
//   node scripts/lab/backend.mjs --port 5241 [--seed DIR] [--log FILE]
//
// It answers what a signed-out page asks for:
//   GET  /rest/v1/<table>      rows from <seed>/<table>.json (a missing file is
//                              no rows), kept by eq. and in. filters; a
//                              single-row request (Accept:
//                              application/vnd.pgrst.object+json) gets one
//                              row, or 406 like PostgREST with none
//   HEAD /rest/v1/<table>      the count, in Content-Range
//   POST /rest/v1/rpc/<name>   a read-only function: rows from
//                              <seed>/rpc/<name>.json, { args, page, rows }.
//                              args maps an argument to the column it keeps
//                              by (an array argument keeps rows whose value is
//                              in it; against an array column, rows that
//                              contain it); page names the limit and offset
//                              arguments; count, a column set to the number
//                              of rows kept. Other arguments are ignored. A
//                              function with no file is refused
//   GET /functions/v1/<name>   an edge function read by GET: the JSON in
//                              <seed>/functions/<name>.json, whatever the
//                              query. One with no file is refused
//   /auth/v1/*                 a lab sign-in, so the garden's Sign in can be
//                              tried: any email with any password signs in
//                              (POST /auth/v1/token), and Continue with Google
//                              comes back signed in as member@lab.local
//                              (GET /auth/v1/authorize, the implicit flow).
//                              admin@lab.local is an admin, by its row in
//                              <seed>/user_roles.json. Tokens are made-up
//                              JWTs that nothing checks; /auth/v1/user reads
//                              its user from one. Sign-up and other auth calls
//                              are refused
//   /realtime/v1/websocket     joins and heartbeats answered, nothing ever sent:
//                              a refused socket is retried with a console
//                              error each time, which would read as page errors
//   anything else              refused with 403 and a JSON error: writes,
//                              other functions, other edge functions, storage
// Other filters, ordering and embedded selects are ignored: a seed row
// carries its embedded rows under the keys the app's selects name. Each
// request is one line in --log, so a check can prove what a page asked for.
import { createHash } from "node:crypto";
import { appendFileSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { options } from "../args.mjs";

const argv = process.argv.slice(2);
const { opt } = options(argv);
const port = Number(opt("--port", "5241"));
const seed = opt("--seed");
const log = opt("--log");

// A wildcard never covers Authorization, which a signed-in page sends, so
// the headers a preflight asks for are allowed by name
const cors = (req) => ({
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, HEAD, POST, PATCH, PUT, DELETE, OPTIONS",
  "access-control-allow-headers": req.headers["access-control-request-headers"] || "*",
  "access-control-expose-headers": "content-range, x-total-count",
});

// ---- auth: a lab user for any email, with a fixed id from it
const SIGNED_IN_AT = "2026-01-01T00:00:00.000Z";
const b64u = (v) => Buffer.from(typeof v === "string" ? v : JSON.stringify(v)).toString("base64url");
function userId(email) {
  const h = createHash("sha1").update(`lab:${email}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
function user(email, provider = "email") {
  const name = email.split("@")[0];
  return {
    id: userId(email), aud: "authenticated", role: "authenticated", email,
    email_confirmed_at: SIGNED_IN_AT, confirmed_at: SIGNED_IN_AT, last_sign_in_at: SIGNED_IN_AT,
    app_metadata: { provider, providers: [provider] },
    user_metadata: { full_name: name[0].toUpperCase() + name.slice(1), email },
    identities: [], created_at: SIGNED_IN_AT, updated_at: SIGNED_IN_AT, is_anonymous: false,
  };
}
function session(email, provider) {
  const iat = Math.floor(Date.now() / 1000), expires_in = 3600, u = user(email, provider);
  const claims = { sub: u.id, email, role: "authenticated", aud: "authenticated", iat, exp: iat + expires_in, session_id: userId(`${email}:${iat}`) };
  return {
    access_token: `${b64u({ alg: "HS256", typ: "JWT" })}.${b64u(claims)}.${b64u("lab")}`,
    refresh_token: `lab-${b64u(`${provider}:${email}`)}`,
    token_type: "bearer", expires_in, expires_at: iat + expires_in, user: u,
  };
}
// The email a token was made for, or null
function bearerEmail(req) {
  const token = /^Bearer (.+)$/i.exec(req.headers.authorization ?? "")?.[1];
  try { const c = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8")); return c.role === "authenticated" && c.email ? c.email : null; } catch { return null; }
}
const isLocal = (address) => { try { return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(address).hostname) || new URL(address).hostname.endsWith(".localhost"); } catch { return false; } };
const authError = (status, error_code, msg) => [status, { code: status, error_code, msg }];
function auth(req, url, body) {
  const path = url.pathname;
  if (path === "/auth/v1/health") return [200, { name: "lab", description: "the lab's stand-in" }];
  if (path === "/auth/v1/settings") return [200, { external: { email: true, google: true }, disable_signup: true }];
  if (path === "/auth/v1/user" && req.method === "GET") {
    const email = bearerEmail(req);
    return email ? [200, user(email)] : authError(401, "no_authorization", "Signed out in the lab");
  }
  if (req.method === "POST" && path === "/auth/v1/logout") return [204];
  if (req.method === "POST" && path === "/auth/v1/token") {
    let args = {};
    try { args = body ? JSON.parse(body) : {}; } catch {}
    const grant = url.searchParams.get("grant_type");
    if (grant === "password") {
      const email = String(args.email ?? "").trim().toLowerCase();
      return /^[^@\s]+@[^@\s]+$/.test(email) && args.password ? [200, session(email)] : authError(400, "invalid_credentials", "Invalid login credentials");
    }
    if (grant === "refresh_token") {
      const was = /^lab-(.+)$/.exec(String(args.refresh_token ?? ""))?.[1];
      const [provider, email] = was ? Buffer.from(was, "base64url").toString("utf8").split(/:(.*)/s) : [];
      return email ? [200, session(email, provider)] : authError(400, "refresh_token_not_found", "Invalid Refresh Token: Refresh Token Not Found");
    }
  }
  if (req.method === "GET" && path === "/auth/v1/authorize") {
    const back = url.searchParams.get("redirect_to");
    if (url.searchParams.get("code_challenge")) return authError(400, "lab_no_pkce", "The lab signs in by the implicit flow only");
    if (!back || !isLocal(back)) return authError(400, "lab_redirect", "The lab sends a sign-in back to localhost only");
    const s = session("member@lab.local", url.searchParams.get("provider") || "google");
    const hash = new URLSearchParams({ access_token: s.access_token, expires_at: String(s.expires_at), expires_in: String(s.expires_in), refresh_token: s.refresh_token, token_type: s.token_type });
    return [303, null, { location: `${back.split("#")[0]}#${hash}` }];
  }
  return authError(403, "lab_signed_out", "The lab can't sign in this way");
}

function rows(table) {
  if (!seed || !/^[a-z_][a-z0-9_]*$/.test(table)) return [];
  try { const data = JSON.parse(readFileSync(join(seed, `${table}.json`), "utf8")); return Array.isArray(data) ? data : []; } catch { return []; }
}

// PostgREST filters the stand-in keeps: col=eq.value and col=in.(a,b)
const RESERVED = new Set(["select", "order", "limit", "offset", "on_conflict", "columns", "apikey"]);
function filtered(all, params) {
  let kept = all;
  for (const [col, value] of params) {
    if (RESERVED.has(col)) continue;
    const eq = /^eq\.(.*)$/.exec(value), inList = /^in\.\((.*)\)$/.exec(value);
    if (eq) kept = kept.filter((row) => String(row[col]) === eq[1]);
    else if (inList) { const set = new Set(inList[1].split(",").map((v) => v.replace(/^"|"$/g, ""))); kept = kept.filter((row) => set.has(String(row[col]))); }
  }
  const limit = Number(params.get("limit"));
  return limit > 0 ? kept.slice(0, limit) : kept;
}

// A read-only Postgres function, from <seed>/rpc/<name>.json
function rpc(name, args) {
  if (!seed || !/^[a-z_][a-z0-9_]*$/.test(name)) return null;
  let spec;
  try { spec = JSON.parse(readFileSync(join(seed, "rpc", `${name}.json`), "utf8")); } catch { return null; }
  let kept = Array.isArray(spec.rows) ? spec.rows : [];
  for (const [arg, col] of Object.entries(spec.args ?? {})) {
    const want = args?.[arg];
    if (want == null) continue;
    const wanted = Array.isArray(want) ? want.map(String) : [String(want)];
    kept = kept.filter((row) => { const have = row[col]; return Array.isArray(have) ? have.some((v) => wanted.includes(String(v))) : wanted.includes(String(have)); });
  }
  const offset = Number(args?.[spec.page?.offset]) || 0, limit = Number(args?.[spec.page?.limit]) || kept.length;
  const page = kept.slice(offset, offset + limit);
  return spec.count ? page.map((row) => ({ ...row, [spec.count]: kept.length })) : page;
}

function answer(req, body) {
  const url = new URL(req.url, "http://lab");
  const path = url.pathname;
  if (req.method === "OPTIONS") return [204];
  const fn = path.match(/^\/rest\/v1\/rpc\/([^/]+)$/);
  if (fn && req.method === "POST") {
    let args = {};
    try { args = body ? JSON.parse(body) : {}; } catch {}
    const out = rpc(fn[1], args);
    if (out) return [200, out];
  }
  const rest = path.match(/^\/rest\/v1\/([^/]+)$/);
  if (rest && (req.method === "GET" || req.method === "HEAD")) {
    const all = filtered(rows(rest[1]), url.searchParams);
    const range = { "content-range": all.length ? `0-${all.length - 1}/${all.length}` : "*/0" };
    if (req.method === "HEAD") return [200, null, range];
    if ((req.headers.accept ?? "").includes("vnd.pgrst.object")) {
      return all.length ? [200, all[0], range] : [406, { code: "PGRST116", details: "The result contains 0 rows", hint: null, message: "JSON object requested, multiple (or no) rows returned" }, range];
    }
    return [200, all, range];
  }
  if (path.startsWith("/auth/v1/")) return auth(req, url, body);
  // An edge function read by GET: a fixed answer from its seed file
  const edge = path.match(/^\/functions\/v1\/([\w-]+)$/);
  if (edge && req.method === "GET") {
    try { return [200, JSON.parse(readFileSync(join(seed, "functions", `${edge[1]}.json`), "utf8"))]; } catch {}
  }
  return [403, { code: "lab_read_only", message: `The lab's stand-in answers reads only: ${req.method} ${path}` }];
}

const logLine = (entry) => { if (log) appendFileSync(log, `${JSON.stringify(entry)}\n`); };

// ---- realtime: a websocket that speaks just enough Phoenix
function frame(text) {
  const body = Buffer.from(text), n = body.length;
  const head = n < 126 ? Buffer.from([0x81, n]) : n < 65536 ? Buffer.from([0x81, 126, n >> 8, n & 255]) : Buffer.concat([Buffer.from([0x81, 127]), (() => { const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(n)); return b; })()]);
  return Buffer.concat([head, body]);
}
function reply(message) {
  // vsn 2.0.0 sends [join_ref, ref, topic, event, payload]; 1.0.0 an object
  const [joinRef, ref, topic, event, payload] = Array.isArray(message) ? message : [message.join_ref ?? null, message.ref, message.topic, message.event, message.payload];
  const response = event === "phx_join" ? { postgres_changes: (payload?.config?.postgres_changes ?? []).map((c, i) => ({ ...c, id: i + 1 })) } : {};
  const answer = { status: "ok", response };
  return Array.isArray(message) ? [joinRef, ref, topic, "phx_reply", answer] : { topic, event: "phx_reply", payload: answer, ref, join_ref: joinRef };
}
function realtime(req, socket) {
  const key = req.headers["sec-websocket-key"];
  if (!key) { socket.destroy(); return; }
  const accept = createHash("sha1").update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  logLine({ method: "WS", path: req.url, status: 101 });
  let buf = Buffer.alloc(0);
  socket.on("error", () => {});
  socket.on("data", (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    while (buf.length >= 2) {
      const opcode = buf[0] & 0x0f, masked = buf[1] & 0x80;
      let len = buf[1] & 0x7f, at = 2;
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); at = 4; }
      else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); at = 10; }
      const mask = masked ? buf.subarray(at, at + 4) : null;
      if (masked) at += 4;
      if (buf.length < at + len) return;
      const data = Buffer.from(buf.subarray(at, at + len));
      if (mask) for (let i = 0; i < data.length; i++) data[i] ^= mask[i % 4];
      buf = buf.subarray(at + len);
      if (opcode === 8) { socket.end(Buffer.from([0x88, 0])); return; }
      if (opcode === 9) { socket.write(Buffer.concat([Buffer.from([0x8a, data.length]), data])); continue; }
      if (opcode !== 1) continue;
      let message;
      try { message = JSON.parse(data.toString("utf8")); } catch { continue; }
      const event = Array.isArray(message) ? message[3] : message.event;
      if (event === "phx_join") logLine({ method: "WS", path: `join ${Array.isArray(message) ? message[2] : message.topic}`, status: 200 });
      socket.write(frame(JSON.stringify(reply(message))));
    }
  });
}

createServer((req, res) => {
  const chunks = [];
  req.on("data", (c) => { if (chunks.length < 64) chunks.push(c); }); // a function's arguments; other bodies are only drained
  req.on("end", () => {
    const [status, data = null, headers = {}] = answer(req, Buffer.concat(chunks).toString("utf8"));
    logLine({ method: req.method, path: req.url, status });
    res.writeHead(status, { ...cors(req), ...headers, ...(data == null ? {} : { "content-type": "application/json; charset=utf-8" }) });
    res.end(data == null || req.method === "HEAD" ? undefined : JSON.stringify(data));
  });
}).on("upgrade", (req, socket) => {
  if (new URL(req.url, "http://lab").pathname.startsWith("/realtime/v1/websocket")) realtime(req, socket);
  else socket.destroy();
}).listen(port, "127.0.0.1", () => console.log(`Stand-in backend: http://127.0.0.1:${port}`));

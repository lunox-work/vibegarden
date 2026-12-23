// A demo login put into one of Vibegarden's own browser contexts: what the
// app asks about who is signed in is answered there, with the made-up
// account its code describes (src/demo/account.mjs). The app's own code runs
// as it is. Everything it asks goes one of four ways:
//
// - a question about the person (a session, a profile, a role): answered
// - any other read: sent on as a visitor's, the made-up token taken off
// - a read that answers "sign in" to a visitor: answered with nothing there
// - anything that would save: dropped, whichever server it was for
//
// Spec: docs/specs/2026-12-17-demo-login-design.md
import { savesInGraphql } from "../graphql-read.mjs";
import { readMatcher } from "../guard.mjs";
import { DEMO_EMAIL, DEMO_ID, DEMO_NAME, demoId, demoKeys, demoPerson, demoRow, demoSession, demoToken, demoWho, filledBy, filledIn, FUNCTION, isDemo, plain, rowType, TENANT } from "./account.mjs";
import { pageCookies, tellsOf } from "./apart.mjs";
import { clerkScript, clerkUiScript, demoInit } from "./browser.mjs";
import { createFirebase, firebaseAccount, isFirebase } from "./firebase.mjs";
import { answerGraphql, graphqlIn } from "./graphql.mjs";
import { answerAppwrite, answerOrganization, answerPocketBase, createConvex, isAppwrite } from "./services.mjs";
import { answerSupabase, isSupabase, sessionCookies } from "./supabase.mjs";
import { personName } from "./reads.mjs";
import { namedShape, snake } from "./shapes.mjs";

const PAST = "2026-01-01T00:00:00.000Z", FUTURE = "2099-01-01T00:00:00.000Z";
// White space before a made-up answer, for the forgiving way (browser.mjs)
const SOFT = " \n\t \n\t ";
const MARK = demoToken({ role: "user" }, null).split(".").at(-1);
// Where an app's own API says who is signed in
const ME = /\/(?:me|whoami|current[-_]?user|who-?am-?i|get-?session|session|user-?info|auth\/(?:user|check|status|verify|validate|profile|account|current)|users?\/(?:me|profile|current|info|self)|(?:api|api\/v\d+|v\d+)\/(?:user|auth|profile|account))\/?$/i;
const NOT_ME = /\/(?:log-?in|log-?out|sign-?(?:in|up|out)|register|callback|providers|csrf)\b/i;
const RENEW = /\/(?:refresh(?:[-_]?token)?|token\/refresh|auth\/(?:verify|check|validate))\/?$/i;
const TRPC = /\/trpc\/([\w.,-]+)$/;
const TRPC_ME = /(?:^|\.)(?:me|whoami|get_?session|session|current_?user|get_?user|get_?me|profile|get_?profile)$/i;
const ROLE_PATH = /\/(?:is-?admin|check-?admin|admin\/check|user-?role|my-?role|role)\/?$/i;
const READS = new Set(["GET", "HEAD", "OPTIONS"]);

// The person as an app's API might wrap them: the fields at the top, and
// again under each name an answer is usually read by
export function envelope(person, who, shapes) {
  const token = demoToken(who, shapes, { role: who.role });
  const session = { id: "demo", token, userId: person.id, user: person, activeOrganizationId: demoId("organization"), expiresAt: FUTURE, expires: FUTURE, createdAt: PAST, updatedAt: PAST };
  const held = { user: person, profile: person, account: person, session, token, accessToken: token, access_token: token, authenticated: true, isAuthenticated: true, isLoggedIn: true, loggedIn: true, success: true, ok: true, valid: true, expires: FUTURE };
  return { ...held, data: { ...person, ...held }, ...person };
}
// The type the app's code names at an address, which it may know by its end
// alone (/me, under a client whose address ends in /api)
function typedAt(path, demo) {
  return known(demo.lists, path);
}
const asPattern = new Map();
const matches = (known, path) => { if (!known.includes(":x")) return path.endsWith(known); if (!asPattern.has(known)) asPattern.set(known, new RegExp(`${known.split(":x").map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[^/]+")}$`)); return asPattern.get(known).test(path); };
function known(map, path) {
  if (!map) return null;
  if (map.has(path)) return map.get(path);
  const end = [...map.keys()].filter((p) => matches(p, path)).sort((a, b) => b.length - a.length)[0];
  return end ? map.get(end) : null;
}
// What an address that says "sign in" to a visitor is answered with: what
// its type says, else no more than whether it is a list
function emptyAt(path, demo, who) {
  const said = bareAt(path, demo, who);
  if (said && !Array.isArray(said) && typeof said === "object") return "data" in said ? said : { ...said, data: { ...said } };
  return demo.enveloped && Array.isArray(said) && !/\/apps\/[\w-]+\/entities\//.test(path) ? { success: true, data: said } : said;
}
function bareAt(path, demo, who) {
  // Base44's entities: /entities/Vehicle is its list, /entities/Vehicle/1 one
  const entity = /\/apps\/[\w-]+\/entities\/(\w+)(\/[\w-]+)?\/?$/.exec(path);
  if (entity) return entity[2] ? plain(demoRow(entity[1], who, demo.shapes)) : who.rows ? [plain(demoRow(entity[1], who, demo.shapes))] : [];
  const type = typedAt(path, demo), { shapes } = demo, wrap = who.declared ? null : wrapAt(path, demo);
  if (type?.t === "object") return plain(filledIn(path.split("/").filter(Boolean).at(-1) ?? "", demoKeys(type.keys ?? {}, who, shapes), who, shapes));
  // One team, shop or workspace of this person's: an app asks for one first
  if (type?.t === "array") return (TENANTS.test(path) || who.rows) && type.of?.t === "object" ? [plain(demoKeys(type.of.keys ?? {}, who, shapes))] : [];
  if (wrap) return plain(wrapped(wrap, path, who, shapes));
  if (listed(path)) return TENANTS.test(path) && !who.declared ? [plain({ id: demoId("organization"), name: "Example", slug: "example", role: who.role, ...demoRow(path.split("/").filter(Boolean).at(-1), who, shapes) })] : [];
  return plain(filledIn(path.split("/").filter(Boolean).at(-1) ?? "", {}, who, shapes));
}
const TENANTS = /\/(?:organi[sz]ations?|orgs?|workspaces?|teams|compan(?:y|ies)|tenants?|memberships|accounts|stores|shops)(?:\/(?:list|mine|my))?\/?$/i;
const wrapAt = (path, demo) => known(demo.wraps, path);
// The names an answer is read by, each with what the code does with it
export function wrapped(wrap, path, who, shapes) {
  const out = {};
  for (const [k, use] of Object.entries(wrap)) {
    const known = shapes.fields?.get(snake(k));
    // Teams, workspaces, memberships: an app asks a person for one first
    if (TENANT.test(snake(k)) && (known?.t === "array" || ["array", "list", "unknown"].includes(use.t))) { out[k] = [known?.of?.t === "object" ? demoKeys(known.of.keys ?? {}, who, shapes) : { name: "Example", slug: "example", ...demoRow(k, who, shapes), role: who.role }]; continue; }
    if (use.t === "array" || (use.t === "list" && !use.asked) || (!["object", "string", "number"].includes(use.t) && /[^s]s$/.test(k) && !shapes.reads?.has(snake(k)))) out[k] = [];
    else if (use.t === "number" || /count|total$/i.test(k)) out[k] = 0;
    else if (personName(k) && use.t !== "string") out[k] = { ...demoPerson(who, shapes), ...rowType(k, who, shapes) };
    else if (use.keys) out[k] = { ...rowType(k, who, shapes), ...wrapped(use.keys, path, who, shapes) };
    else if (use.t === "unknown" || use.t === "string" || use.t === "date" || use.t === "boolean") out[k] = rowType(k, who, shapes) ?? filledBy(new Map([[k, use]]), {}, who, shapes)[k] ?? null;
    else out[k] = rowType(k, who, shapes) ?? filledIn(k, {}, who, shapes);
  }
  return out;
}
// As JSON carries it: a key that holds a function is left out
// The typed answer with the person's fields where it has any of their own
// (id, email), and the envelope's round it
function meAt(path, demo, asked) {
  const who = { ...asked, mine: true };
  const person = demoPerson(who, demo.shapes), type = typedAt(path, demo), all = envelope(person, who, demo.shapes);
  // { staff: … }: the person under the name this code reads them by
  for (const [k, use] of Object.entries(who.declared ? {} : wrapAt(path, demo) ?? {})) if (!(k in all) && use.t !== "array" && use.t !== "string" && use.t !== "number") all[k] = rowType(k, who, demo.shapes) ? { ...person, ...rowType(k, who, demo.shapes) } : person;
  if (type?.t !== "object" || who.declared) return all;
  const typed = plain(demoKeys(type.keys ?? {}, who, demo.shapes)), over = (a, b) => (a && b && typeof a === "object" && typeof b === "object" && !Array.isArray(a) && !Array.isArray(b) ? Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].map((k) => [k, k in b && b[k] !== null ? (k in a ? over(a[k], b[k]) : b[k]) : a[k] ?? b[k]])) : b);
  return over(all, typed);
}
// An address whose type is the person's, whatever it is called: one whose
// answer holds a user, or is one
const whoTyped = (path, demo) => { const type = typedAt(path, demo); return type?.t === "object" && !/\d|\/(?:users|members|stats|dashboard)\b/.test(path) && Object.entries(type.keys ?? {}).some(([k, v]) => personName(k) && ["object", "user"].includes(v.t)); };
// Whether an address with no type ends in a plural
function listed(path) {
  const last = path.split("/").filter(Boolean).at(-1) ?? "";
  return /(?:list|all|history|recent)$/i.test(last) || (/s$/i.test(last) && !/(?:stats|status|settings|analytics|metrics|preferences|details|address|progress|access)$/i.test(last));
}

// The answer to one request, as { status, body | text, headers }, { forward,
// empty }, { drop } or null for one that is none of the demo login's
export function answerFor(request, demo, who, fire) {
  const { method, url, headers } = request, { shapes } = demo, read = READS.has(method), path = url.pathname;
  const graphql = answerGraphql(request, who, shapes, { reads: read || demo.reads(method, path) });
  if (graphql) return graphql;
  if (isSupabase(url)) return answerSupabase(request, who, shapes);
  if (isFirebase(url)) return fire.answer(request);
  if (demo.uses?.pocketbase) { const held = answerPocketBase(request, who, shapes); if (held) return held; }
  if (demo.uses?.appwrite && isAppwrite(url, headers)) return answerAppwrite(request, who, shapes, demo.env);
  const org = answerOrganization(path, who);
  if (org && (read || /set-active|has-permission/.test(path))) return org;
  if (/(?:^|\.)clerk\./.test(url.hostname) || /\.clerk\.accounts\.dev$/.test(url.hostname)) return read ? { forward: true } : { status: 200, body: {} };
  if (demo.auth0 && url.hostname.endsWith(".auth0.com") && /\/oauth\/token$/.test(path)) {
    const claims = { iss: `${url.origin}/`, aud: request.body?.client_id ?? new URLSearchParams(request.text ?? "").get("client_id") ?? demo.auth0.clientId, nickname: "someone", role: who.role, nonce: demo.auth0.nonce ?? undefined };
    return { status: 200, body: { access_token: demoToken(who, shapes), id_token: demoToken(who, shapes, claims, "RS256"), scope: "openid profile email", expires_in: 86400, token_type: "Bearer" } };
  }
  const person = () => demoPerson(who, shapes);
  const trpc = TRPC.exec(path);
  if (trpc) {
    const asked = trpc[1].split(","), wrap = (v) => ({ result: { data: demo.superjson ? { json: v } : v } });
    if (!read) return { drop: true };
    if (asked.every((p) => TRPC_ME.test(p))) { const all = asked.map(() => wrap(person())); return { status: 200, body: url.searchParams.has("batch") ? all : all[0] }; }
    return { forward: true, patch: (status, body) => (Array.isArray(body) ? body : [body]).length && { status: 200, body: (Array.isArray(body) ? body : asked.map(() => ({ error: {} }))).map((item, i) => (TRPC_ME.test(asked[i] ?? "") ? wrap(person()) : item?.error ? wrap(procedure(asked[i] ?? "", who, demo)) : item)) } };
  }
  if (!NOT_ME.test(path)) {
    if (ROLE_PATH.test(path) && read) return { status: 200, body: { role: who.role, isAdmin: who.admin, admin: who.admin, is_admin: who.admin, success: true } };
    if ((read && (ME.test(path) || whoTyped(path, demo))) || (method === "POST" && RENEW.test(path))) {
      // Auth.js and Better Auth say exactly what their clients read
      if (/\/api\/auth\/session\/?$/.test(path)) return { status: 200, body: { user: { ...person(), image: null }, expires: FUTURE } };
      return { status: 200, body: meAt(path, demo, who) };
    }
  }
  const empty = { status: 200, body: emptyAt(path, demo, who) };
  if (!read && (!demo.reads(method, path) || savesInGraphql(request.text))) return { drop: true };
  return headers.authorization?.includes(MARK) || headers.cookie?.includes(MARK) || isDemo(url.href) || demo.own(url) ? { forward: true, only: (status) => status >= 400, empty } : null;
}

// What the code says of a procedure's answer, or undefined
export function askedFor(address, demo, who) {
  const type = demo.lists.get(address), wrap = demo.wraps.get(address);
  if (type?.t === "object") return plain(demoKeys(type.keys ?? {}, who, demo.shapes));
  if (wrap) return plain(wrapped(wrap, address, who, demo.shapes));
  return type?.t === "array" ? [] : undefined;
}
// shows.current, projects.list, billing.summary: one of theirs, a list, or
// what the code reads off it
function procedure(name, who, demo) {
  const { shapes } = demo, asked = who.declared ? null : askedFor(`trpc:${name}`, demo, who);
  if (asked !== undefined && asked !== null) return asked;
  const [of, fn] = name.split(".").slice(-2), key = snake(fn ?? "");
  if (who.declared) return /(?:list|all|s)$/i.test(name) ? [] : null;
  if (/^(?:current|mine|my|active|get|me|by_id|own|one)(?:_[a-z]*[^s])?$/.test(key) && !/^get_(?:all|list)/.test(key)) return plain(demoRow(of, who, shapes));
  if (/stat|summary|overview|usage|total|dashboard|status|settings|progress/.test(key)) return plain(filledIn(fn, rowType(fn, who, shapes) ?? rowType(of, who, shapes) ?? {}, who, shapes));
  return [];
}

// The made-up cookies, put in a context's store for the app's host. A name
// that starts __Secure- or __Host- (what Better Auth and Auth.js call theirs
// on https, and a middleware often asks for beside the plain one) is refused
// by the browser unless the cookie is marked secure; localhost and 127.0.0.1
// are sent one so marked over http all the same. One the browser won't take
// is left out: it must not cost the journey its demo login
export async function giveCookies(context, cookies, hostname) {
  const all = cookies.map((c) => ({ ...c, domain: hostname.replace(/^\[|\]$/g, ""), path: "/", sameSite: "Lax", ...(/^__(?:Secure|Host)-/i.test(c.name) ? { secure: true } : {}) }));
  try { await context.addCookies(all); } catch { for (const c of all) await context.addCookies([c]).catch(() => {}); }
}

// Puts journey's demo login into a context. fuller: the last way tried
// (demoWho). The app's hook is swapped, and its pages reached from inside,
// by whoever opens them (src/pictures.mjs). harmless(request): one that may
// save and is let through all the same; onDrop(entry): one that isn't.
// apart: nothing made up reaches the app's own server either (apart.mjs):
// its cookies are the page's alone, and what still names the account's
// token goes without it, or not at all where it is in the address or body
export async function answerDemo(context, demo, journey, { baseUrl, journeys = [], fuller = false, declared = false, soft = false, settings = {}, harmless = null, samples = false, apart = false, onDrop = () => {}, onSample = () => {} }) {
  const who = { ...demoWho(journey, journeys, demo.shapes, { fuller }), declared, rows: soft, samples }, { shapes } = demo;
  const named = (name) => namedShape(name, shapes), app = new URL(baseUrl), fire = createFirebase(who, shapes, named);
  const local = (h) => /^(?:localhost|127\.0\.0\.1|\[::1\])$/.test(h), reads = readMatcher(settings.reads ?? []);
  const auth0 = demo.auth0 ? { ...demo.auth0 } : null;
  const spec = { ...demo, auth0, reads, own: (url) => url.origin === app.origin || local(url.hostname) };
  const seeds = demo.seedsFor(who);
  const cookies = [...(demo.cookiesFor?.(who) ?? [...demo.supabaseRefs.flatMap((ref) => sessionCookies(ref, who, shapes)), ...Object.entries(seeds.cookies).map(([name, value]) => ({ name, value }))]), ...(demo.auth0?.clientId ? [`auth0.${demo.auth0.clientId}.is.authenticated`, `_legacy_auth0.${demo.auth0.clientId}.is.authenticated`].map((name) => ({ name, value: "true" })) : [])];
  const tells = tellsOf(MARK, cookies);
  if (apart) await context.addInitScript(pageCookies, { origin: app.origin, cookies: cookies.map(({ name, value }) => ({ name, value: String(value) })) });
  await context.addInitScript(demoInit, { origin: app.origin, seeds, keys: demo.sessionKeys, supabase: demo.uses.supabase ? JSON.stringify(demoSession(who, shapes)) : null, firebase: demo.uses.firebase ? firebaseAccount(who, shapes) : null, convex: demo.uses.convex ? demoToken(who, shapes) : null, soft, mark: SOFT });
  if (cookies.length && !apart) await giveCookies(context, cookies, app.hostname);
  const cors = { "access-control-allow-origin": app.origin, "access-control-allow-credentials": "true", "access-control-expose-headers": "content-range, x-http-session-id, x-client-wire-protocol, x-total-count", "cache-control": "no-store" };
  // onSample(page): a list on that page was given sample rows
  const reply = (route, { status, body, text, headers = {}, samples: sampled = false }) => { if (sampled) { try { onSample(route.request().frame().page()); } catch { /* a worker's */ } } return route.fulfill({ status, headers: { ...cors, ...(text === undefined && body !== null ? { "content-type": "application/json" } : {}), ...headers }, body: text ?? (body === null || body === undefined ? "" : (soft ? SOFT : "") + JSON.stringify(body)) }); };

  // On its way as it is, but for what is made up in it
  const send = async (route) => {
    if (!apart) return route.fallback();
    const request = route.request();
    if (tells(request.url()) || tells(request.postDataBuffer() ?? "")) return route.abort("blockedbyclient");
    const headers = await request.allHeaders(), kept = Object.fromEntries(Object.entries(headers).filter(([, value]) => !tells(value)));
    return Object.keys(kept).length === Object.keys(headers).length ? route.fallback() : route.fallback({ headers: kept });
  };
  await context.route(() => true, async (route) => {
    const request = route.request(), type = request.resourceType(), url = new URL(request.url());
    try {
      if (!/^https?:$/.test(url.protocol)) return await route.fallback();
      if (type === "script" && /\/@clerk\/clerk-js@?[^/]*\/dist\/clerk(?:\.[\w-]+)*\.js$/.test(url.pathname)) return await route.fulfill({ status: 200, headers: { ...cors, "content-type": "text/javascript" }, body: clerkScript(clerkAccount(who, shapes)) });
      // Its newer libraries load the screens in a script of their own and
      // wait for it before anything else
      if (type === "script" && /\/@clerk\/ui@?[^/]*\/dist\/ui(?:\.[\w-]+)*\.js$/.test(url.pathname)) return await route.fulfill({ status: 200, headers: { ...cors, "content-type": "text/javascript" }, body: clerkUiScript() });
      // Auth0's silent sign-in: a hidden frame that tells the page a code
      if (auth0 && type === "document" && url.hostname.endsWith(".auth0.com") && url.pathname === "/authorize" && url.searchParams.get("response_mode") === "web_message") {
        auth0.nonce = url.searchParams.get("nonce");
        const said = JSON.stringify({ type: "authorization_response", response: { code: "vibegarden-demo", state: url.searchParams.get("state") } });
        return await route.fulfill({ status: 200, contentType: "text/html", body: `<script>parent.postMessage(${said.replace(/</g, "\\u003c")}, ${JSON.stringify(app.origin)})</script>` });
      }
      // Its sign-in page: straight back, as for someone already signed in
      if (auth0 && type === "document" && url.pathname === "/authorize" && url.searchParams.get("response_type") === "code" && url.searchParams.get("redirect_uri")?.startsWith(app.origin)) {
        auth0.nonce = url.searchParams.get("nonce");
        const back = new URL(url.searchParams.get("redirect_uri"));
        back.searchParams.set("code", "vibegarden-demo");
        if (url.searchParams.get("state")) back.searchParams.set("state", url.searchParams.get("state"));
        return await route.fulfill({ status: 200, contentType: "text/html", body: `<script>location.replace(${JSON.stringify(back.href).replace(/</g, "\\u003c")})</script>` });
      }
      const read = READS.has(request.method());
      if (type !== "fetch" && type !== "xhr" && (read || (type !== "other" && type !== "ping"))) return await send(route);
      if (harmless?.(request)) return await send(route);
      const headers = await request.allHeaders(), text = request.postData() ?? undefined;
      let body;
      try { body = text === undefined ? undefined : JSON.parse(text); } catch {}
      // A stream, and the parts a server draws (Next's, React Router's). Some
      // GraphQL clients say they take a stream with every question
      if (!graphqlIn({ method: request.method(), url, body }) && (/text\/(?:event-stream|x-component)/.test(headers.accept ?? "") || headers.rsc || url.searchParams.has("_rsc") || /\.data$|\/__manifest$/.test(url.pathname))) return await send(route);
      const answer = await answerFor({ method: request.method(), url, headers, body, text }, spec, who, fire);
      if (!answer) return await send(route);
      if (answer.drop) {
        const entry = { method: request.method(), path: url.pathname, host: local(url.hostname) ? null : url.hostname };
        try { Object.defineProperty(entry, "page", { value: request.frame().page() }); } catch { /* a worker's */ }
        onDrop(entry);
        return await route.abort("blockedbyclient");
      }
      if (!answer.forward) return await reply(route, answer);
      return await forward(route, url, headers, answer);
    } catch { return route.abort().catch(() => {}); }
  });

  // A backend's live socket would be told the made-up token, and can save:
  // open, and silent. The app's own address keeps its, for its dev server
  await context.routeWebSocket((url) => url.host !== app.host, () => {});
  // apart: that one isn't told it either
  if (apart) await context.routeWebSocket((url) => url.host === app.host, (socket) => {
    if (tells(socket.url())) return;
    const server = socket.connectToServer();
    socket.onMessage((said) => { if (!tells(said)) server.send(said); });
  });
  // Convex's socket, answered here: nothing of it is sent on
  if (demo.uses.convex) await context.routeWebSocket((url) => /\/api\/[\d.]+\/sync$/.test(url.pathname), (socket) => {
    const convex = createConvex(who, shapes, (path) => (who.declared ? undefined : askedFor(`convex:${path}`, demo, who)));
    socket.onMessage((text) => { try { for (const said of convex(JSON.parse(String(text)))) socket.send(JSON.stringify(said)); } catch { /* not its protocol */ } });
  });

  // On to the backend, as a visitor: the made-up token and cookies off. The
  // server of a copy of the app is the one it was made up for
  async function forward(route, url, headers, { empty, patch, only }) {
    const sent = { ...headers }, ours = demo.inCopy && url.origin === app.origin;
    if (!ours && sent.authorization?.includes(MARK)) { if (isSupabase(url) && sent.apikey) sent.authorization = `Bearer ${sent.apikey}`; else delete sent.authorization; }
    if (!ours && sent.cookie) { const kept = sent.cookie.split(/;\s*/).filter((c) => !cookies.some((d) => c.startsWith(`${d.name}=`))); if (kept.length) sent.cookie = kept.join("; "); else delete sent.cookie; }
    if (apart) {
      if (tells(url.href)) return empty ? reply(route, empty) : route.abort("blockedbyclient");
      for (const [name, value] of Object.entries(sent)) if (tells(value)) delete sent[name];
    }
    if (!empty && !patch) return route.fallback({ headers: sent });
    let response = null;
    try { response = await route.fetch({ headers: sent, timeout: 8000 }); } catch { return empty ? reply(route, empty) : route.abort(); }
    const status = response.status();
    if (patch) { const held = await response.json().catch(() => null), made = patch(status, held); return made ? reply(route, made) : route.fulfill({ response }); }
    // A visitor was kept out, or there was nothing there
    const none = only ? only(status) : status >= 400 || (empty.status === 200 && /^\s*\[\s*\]\s*$/.test(await response.text().catch(() => "")));
    return none ? reply(route, empty) : route.fulfill({ response });
  }
  return { who, close: () => fire.close() };
}
const clerkAccount = (who, shapes) => ({
  id: DEMO_ID, name: DEMO_NAME, email: DEMO_EMAIL, admin: who.admin, since: PAST, until: FUTURE, token: demoToken(who, shapes, { role: who.role }),
  metadata: { role: who.role, onboardingComplete: true, onboarded: true, onboardingCompleted: true, isAdmin: who.admin, plan: "pro" },
  claims: { sub: DEMO_ID, sid: "sess_demo", iss: "https://clerk.example.test", exp: Date.parse(FUTURE) / 1000, iat: Date.parse(PAST) / 1000, nbf: Date.parse(PAST) / 1000, __raw: "", metadata: { role: who.role, onboardingComplete: true }, org_id: "org_demo", org_role: who.admin ? "org:admin" : "org:member" },
});

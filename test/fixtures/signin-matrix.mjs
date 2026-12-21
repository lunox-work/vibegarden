// Small apps for the sign-in matrix (test/signin-matrix.mjs): one for each
// way most sites keep a session, and each way they stop a visitor. Each is
// a server on 127.0.0.1 that answers its pages as plain HTML with a little
// script, and the routes it has written as React Router code, committed to
// git, so the garden reads its pages from code as it does any app's.
//
// A cell is a way of keeping a session (KINDS) and a way of stopping a
// visitor at a page behind a check (GATES). A control is a cell where the
// person never signed in: their browser holds nothing, a cache, or what a
// visitor's browser holds. Signed in, a page behind the check says
// "Welcome back, member@example.com"; it never does otherwise.
// Spec: docs/specs/2026-12-18-sign-in-that-holds-design.md (F6)
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

export const EMAIL = "member@example.com";
export const WELCOME = "Welcome back";
const b64u = (s) => Buffer.from(s).toString("base64url");
// A token shaped as a JWT (eyJ…): only the server that made it takes it
export const jwtLike = (claims = {}) => `${b64u(JSON.stringify({ alg: "HS256", typ: "JWT" }))}.${b64u(JSON.stringify({ sub: "u-1", email: EMAIL, exp: Math.floor(Date.now() / 1000) + 3600, ...claims }))}.${randomBytes(24).toString("base64url")}`;
const opaque = (n = 24) => randomBytes(n).toString("hex");

// How a signed-in browser keeps its session. mode: "spa", the page's own
// script reads it and asks /api/me with it as a Bearer token; "ssr", the
// server reads its cookies. Each kind's what(token) is what the browser
// holds, as the app's library writes it
export const KINDS = {
  // Supabase's client, hosted project and local one: a JSON session in
  // localStorage
  "supabase-hosted": { mode: "spa", stack: "Vite × Supabase, hosted", deps: { "@supabase/supabase-js": "2" }, local: (t) => ({ "sb-abcdefghijklmnopqrst-auth-token": supabaseSession(t) }) },
  "supabase-local": { mode: "spa", stack: "Vite × Supabase, local", deps: { "@supabase/supabase-js": "2" }, local: (t) => ({ "sb-127-auth-token": supabaseSession(t) }) },
  // @supabase/ssr: the same session, base64 and split in chunks, in
  // cookies a script can read, read by the server
  "supabase-ssr": { mode: "ssr", stack: "Next.js × Supabase SSR cookies", deps: { "@supabase/ssr": "0", next: "15" }, cookies: (t) => chunks("sb-127-auth-token", `base64-${Buffer.from(supabaseSession(t)).toString("base64url")}`) },
  // Firebase: the user and its tokens in its own IndexedDB database
  firebase: { mode: "spa", stack: "Vite × Firebase", deps: { firebase: "11" }, idb: true },
  // localForage (Ionic's storage and the like): a token under a key of the
  // app's own, in a database named for the library, not for a session
  localforage: { mode: "spa", stack: "Vite × a token in localForage's IndexedDB", deps: { localforage: "1" }, idb: "localforage", token: () => opaque(32) },
  // Auth.js: an encrypted JWT in an HttpOnly cookie
  // ... a session that ends in 90 s, its cookie with a Max-Age, made anew every
  // 15 s by the person's tab (Auth.js's session update); the copy can't
  "authjs-live": { mode: "ssr", stack: "Next.js × Auth.js, the session as it lives", deps: { "next-auth": "5", next: "15" }, short: 90, maxAge: true, cookies: (t) => [{ name: "authjs.session-token", value: t, httpOnly: true }], token: () => `eyJhbGciOiJkaXIiLCJlbmMiOiJBMjU2Q0JDLUhTNTEyIn0..${opaque(8)}.${opaque(40)}.${opaque(8)}` },
  authjs: { mode: "ssr", stack: "Next.js × Auth.js", deps: { "next-auth": "5", next: "15" }, cookies: (t) => [{ name: "authjs.session-token", value: t, httpOnly: true }], token: () => `eyJhbGciOiJkaXIiLCJlbmMiOiJBMjU2Q0JDLUhTNTEyIn0..${opaque(8)}.${opaque(40)}.${opaque(8)}` },
  // Better Auth: an opaque signed token in an HttpOnly cookie
  "better-auth": { mode: "ssr", stack: "Next.js × Better Auth", deps: { "better-auth": "1", next: "15" }, cookies: (t) => [{ name: "better-auth.session_token", value: t, httpOnly: true }], token: () => `${opaque(16)}.${randomBytes(32).toString("base64url")}` },
  // The app's own JWT in localStorage, sent as a Bearer token
  "own-jwt": { mode: "spa", stack: "Vite × its own token", deps: {}, local: (t) => ({ token: t }) },
  // The app's own session id in an HttpOnly cookie (express-session)
  "own-cookie": { mode: "ssr", stack: "its own HttpOnly session cookie", deps: { express: "4", "express-session": "1" }, cookies: (t) => [{ name: "sid", value: t, httpOnly: true }], token: () => opaque() },
  // The same, readable by a script, as PHP's own sessions are by default
  "own-cookie-readable": { mode: "ssr", stack: "its own session cookie a script can read", deps: {}, cookies: (t) => [{ name: "PHPSESSID", value: t, httpOnly: false }], token: () => opaque(13) },
  // A store kept whole in localStorage (Zustand's persist, Redux Persist):
  // an opaque token under a camelCase key, in a key named for the app
  "persisted-store": { mode: "spa", stack: "Vite × a store persisted in localStorage", deps: { zustand: "5" }, local: (t) => ({ "app-storage": JSON.stringify({ state: { user: { id: "u-1", email: EMAIL }, accessToken: t }, version: 0 }) }), token: () => opaque() },
  // A session the app keeps for the tab alone
  "session-storage": { mode: "spa", stack: "Vite × its own token in sessionStorage", deps: {}, session: (t) => ({ auth: JSON.stringify({ token: t }) }) },
  // Appwrite's client: a secret under a name of its own, in an object it
  // calls cookieFallback, where a cookie can't be set across sites. Neither
  // the key nor the value says "session" or holds a JWT
  appwrite: { mode: "spa", stack: "Vite × Appwrite", deps: { appwrite: "17" }, local: (t) => ({ cookieFallback: JSON.stringify({ a_session_65f2c1d0a4: t }) }), token: () => opaque(32) },
  // Clerk in development: its short session JWT and the client's mark
  // ... as it lives: a session JWT that ends in a minute, made anew every 15 s
  // by the app's own tab (clerk-js), which the garden's copy has no way to do
  "clerk-live": { mode: "ssr", stack: "Next.js × Clerk (development), the session as it lives", deps: { "@clerk/nextjs": "6", next: "15" }, short: 60, cookies: (t) => [{ name: "__session", value: t, httpOnly: false }, { name: "__client_uat", value: String(Math.floor(Date.now() / 1000)), httpOnly: false }, { name: "__clerk_db_jwt", value: `dvb_${opaque(12)}`, httpOnly: false }] },
  clerk: { mode: "ssr", stack: "Next.js × Clerk (development)", deps: { "@clerk/nextjs": "6", next: "15" }, cookies: (t) => [{ name: "__session", value: t, httpOnly: false }, { name: "__client_uat", value: String(Math.floor(Date.now() / 1000)), httpOnly: false }, { name: "__clerk_db_jwt", value: `dvb_${opaque(12)}`, httpOnly: false }] },
};
const supabaseSession = (t) => JSON.stringify({ access_token: t, token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: opaque(6), user: { id: "u-1", aud: "authenticated", role: "authenticated", email: EMAIL } });
const chunks = (name, value, size = 180) => (value.length <= size ? [{ name, value, httpOnly: false }] : Array.from({ length: Math.ceil(value.length / size) }, (_, i) => ({ name: `${name}.${i}`, value: value.slice(i * size, (i + 1) * size), httpOnly: false })));
const FIREBASE_KEY = "firebase:authUser:AIzaSyFakeKeyForTheMatrix0000:[DEFAULT]";

// How a page behind the check stops a visitor: sent to /login; a panel
// that says to sign in, with no form; a spinner, then sent to /login; sent
// to /401, a page that asks everyone to log in, signed in or not; or every
// page open but one
export const GATES = {
  redirect: "sent to /login",
  panel: "a panel asking to sign in, no form",
  spinner: "a spinner, then sent to /login",
  error401: "sent to /401, which asks everyone to log in",
  // `if (!user) router.push("/")`: sent home, to a page that asks nothing
  home: "sent home, to /",
  // `if (!user) return <NotFound />`: the app's own not-found page in place
  notfound: "the not-found page in its place",
  "one-closed": "every page open but one",
  slow: "sent to /login, the page 5 s slow to answer",
  // next-intl's middleware: every address sent on to its language first
  locale: "every page sent on to /en, then to /en/login",
};
// Where the locale gate puts every page: under its language
const LANG = "/en";
const SLOW_MS = 5000;
// Where a base cell's app serves its pages, as Vite does with base: "/app/"
const BASE = "/app/";
// A cell's base without its slash ("/app"), or ""
export const baseOf = (cell) => (cell.base ?? "").replace(/\/+$/, "");
const BEHIND = ["/dashboard", "/settings", "/projects"];
export const behindOf = (gate) => (gate === "one-closed" ? ["/settings"] : BEHIND);
export const pagesOf = (gate) => ["/", "/pricing", "/login", ...BEHIND, ...(gate === "error401" ? ["/401"] : [])];

// Every cell, by id: each kind sent to /login, and every gate on a kind
// kept in the browser and one kept on the server; then the controls
export const CELLS = [
  ...Object.keys(KINDS).map((kind) => ({ id: `${kind}/redirect`, kind, gate: "redirect", ...(KINDS[kind].short ? { hold: 150000 } : {}) })),
  ...["panel", "spinner", "error401", "home", "notfound", "one-closed", "slow", "locale"].flatMap((gate) => ["supabase-local", "own-cookie"].map((kind) => ({ id: `${kind}/${gate}`, kind, gate }))),
  ...["empty", "cache", "visitor"].flatMap((control) => ["supabase-local", "own-cookie"].map((kind) => ({ id: `control-${control}/${kind}`, kind, gate: "redirect", control }))),
  // A visitor's own state where a page shows a panel, a spinner or /401 in
  // its place: what a visitor is shown, or only a wait, is never in
  ...["panel", "spinner", "error401", "home", "notfound", "locale"].map((gate) => ({ id: `control-visitor/own-cookie-${gate}`, kind: "own-cookie", gate, control: "visitor" })),
  // Signed in, then out: the store kept whole, emptied
  { id: "control-signed-out/persisted-store", kind: "persisted-store", gate: "redirect", control: "signed-out" },
  // An app served under a base path (Vite's base: "/app/"): every page,
  // its links and where it sends a visitor are under it (F8)
  ...["supabase-local", "own-cookie"].map((kind) => ({ id: `${kind}/base`, kind, gate: "redirect", base: BASE })),
  // The same once the person has closed their tabs: nothing makes the
  // session anew, the copy ends within the minute, and the garden must say
  // so (its sign-in out) once it has, not go on saying it is in
  { id: "control-ended/clerk-live", kind: "clerk-live", gate: "redirect", control: "ended", hold: 150000, closed: true },
  // (clerk-live/redirect, a session that ends in a minute and is made anew by
  // the person's tab, is held 150 s after it is taken, then the garden's copy
  // opens a page: hold)
  { id: "control-visitor/own-cookie-base", kind: "own-cookie", gate: "redirect", control: "visitor", base: BASE },
];

// The app's code: its routes in React Router, its library in its package,
// committed so each page has a last change
export async function writeCellApp(root, cell) {
  const paths = pagesOf(cell.gate), name = (p) => (p === "/" ? "Home" : p === "/401" ? "Unauthorized" : p[1].toUpperCase() + p.slice(2));
  const files = {
    "package.json": JSON.stringify({ name: "matrix-app", private: true, type: "module", dependencies: { react: "18", "react-router-dom": "6", ...KINDS[cell.kind].deps }, devDependencies: { vite: "6" } }, null, 2),
    "src/App.tsx": ['import { Routes, Route } from "react-router-dom";', ...paths.map((p) => `import ${name(p)} from "./screens/${name(p)}";`), "export const App = () => (<Routes>", ...paths.map((p) => `  <Route path="${p}" element={<${name(p)} />} />`), "</Routes>);", ""].join("\n"),
    ...Object.fromEntries(paths.map((p) => [`src/screens/${name(p)}.tsx`, `export default function ${name(p)}() { return <h1>${name(p)}</h1>; }\n`])),
    ...(cell.base ? { "vite.config.ts": `export default { base: ${JSON.stringify(cell.base)} };\n` } : {}),
  };
  for (const [path, text] of Object.entries(files)) { await mkdir(dirname(join(root, path)), { recursive: true }); await writeFile(join(root, path), text); }
  const git = (...args) => execFileSync("git", args, { cwd: root, stdio: "ignore" });
  git("init", "-q");
  git("add", ".");
  git("-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-qm", "The app");
}

const TITLES = { "/": "Home", "/pricing": "Pricing", "/login": "Log in", "/dashboard": "Dashboard", "/settings": "Settings", "/projects": "Projects", "/401": "401" };
const html = (title, body, script = "") => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body><nav><a href="/">Home</a> <a href="/pricing">Pricing</a> <a href="/dashboard">Dashboard</a> <a href="/login">Log in</a></nav><main id="root">${body}</main>${script ? `<script>${script}</script>` : ""}</body></html>`;
const signedInBody = (path, who) => `<h1>${TITLES[path]}</h1><p>${WELCOME}, ${who}. ${path === "/projects" ? "You have 3 projects: Alpha, Beta and Gamma." : path === "/settings" ? "Your plan is Pro. Change your password or your email here." : "Here is what changed in your projects since you were last here."}</p><a href="/settings">Settings</a> <a href="/projects">Projects</a>`;
const openBody = (path) => `<h1>${TITLES[path]}</h1><p>${path === "/" ? "The app that does the thing." : path === "/pricing" ? "Free, Pro and Team plans." : "An open page."}</p>`;
const PANEL = "<h1>Members area</h1><p>Please sign in to see this page.</p>";
const SPINNER = "<p>Loading…</p>";
const UNAUTHORIZED = '<h1>401</h1><p>Unauthorized. Please log in.</p><a href="/login">Log in</a>';
const loginForm = (spa) => `<h1>Log in</h1><form ${spa ? 'id="login"' : 'method="post" action="/login"'}><label>Email <input type="email" name="email"></label><label>Password <input type="password" name="password"></label><button type="submit">Log in</button></form>`;

// The page's own script for a kind kept in the browser: reads the session
// as its library would, asks /api/me with it, and draws the page or stops
// the visitor as the gate does
function spaScript(cell) {
  const kind = KINDS[cell.kind];
  const read = kind.idb === "localforage"
    ? `new Promise((done) => { const o = indexedDB.open("localforage", 2); o.onupgradeneeded = () => o.result.createObjectStore("keyvaluepairs"); o.onerror = () => done(null); o.onsuccess = () => { const r = o.result.transaction("keyvaluepairs").objectStore("keyvaluepairs").get("authToken"); r.onsuccess = () => done(r.result ?? null); r.onerror = () => done(null); }; })`
    : kind.idb
    ? `new Promise((done) => { const o = indexedDB.open("firebaseLocalStorageDb", 1); o.onupgradeneeded = () => o.result.createObjectStore("firebaseLocalStorage", { keyPath: "fbase_key" }); o.onerror = () => done(null); o.onsuccess = () => { const db = o.result; const r = db.transaction("firebaseLocalStorage").objectStore("firebaseLocalStorage").get(${JSON.stringify(FIREBASE_KEY)}); r.onsuccess = () => done(r.result?.value?.stsTokenManager?.accessToken ?? null); r.onerror = () => done(null); }; })`
    : cell.kind === "appwrite" ? 'Promise.resolve(Object.values(JSON.parse(localStorage.getItem("cookieFallback") || "{}"))[0] ?? null)'
    : cell.kind === "own-jwt" ? 'Promise.resolve(localStorage.getItem("token"))'
    : cell.kind === "persisted-store" ? 'Promise.resolve(JSON.parse(localStorage.getItem("app-storage") || "{}").state?.accessToken ?? null)'
    : cell.kind === "session-storage" ? 'Promise.resolve(JSON.parse(sessionStorage.getItem("auth") || "{}").token ?? null)'
    : `Promise.resolve(JSON.parse(localStorage.getItem(${JSON.stringify(Object.keys(kind.local("x"))[0])}) || "{}").access_token ?? null)`;
  const save = kind.idb === "localforage"
    ? `(t) => new Promise((done) => { const o = indexedDB.open("localforage", 2); o.onupgradeneeded = () => o.result.createObjectStore("keyvaluepairs"); o.onsuccess = () => { const tx = o.result.transaction("keyvaluepairs", "readwrite"); tx.objectStore("keyvaluepairs").put(t, "authToken"); tx.oncomplete = () => done(); }; })`
    : kind.idb
    ? `(t) => new Promise((done) => { const o = indexedDB.open("firebaseLocalStorageDb", 1); o.onupgradeneeded = () => o.result.createObjectStore("firebaseLocalStorage", { keyPath: "fbase_key" }); o.onsuccess = () => { const tx = o.result.transaction("firebaseLocalStorage", "readwrite"); tx.objectStore("firebaseLocalStorage").put({ fbase_key: ${JSON.stringify(FIREBASE_KEY)}, value: { uid: "u-1", email: ${JSON.stringify(EMAIL)}, stsTokenManager: { refreshToken: "AMf-${opaque(8)}", accessToken: t, expirationTime: Date.now() + 3600000 }, apiKey: "AIzaSyFakeKeyForTheMatrix0000", appName: "[DEFAULT]" } }); tx.oncomplete = () => done(); }; })`
    : kind.session ? `(t) => { for (const [k, v] of Object.entries((${kind.session.toString()})(t))) sessionStorage.setItem(k, v); }`
    : `(t) => { const EMAIL = ${JSON.stringify(EMAIL)}; ${kind.local === KINDS["supabase-local"].local || kind.local === KINDS["supabase-hosted"].local ? `const opaque = () => Math.random().toString(16).slice(2); const supabaseSession = ${supabaseSessionInPage};` : ""} for (const [k, v] of Object.entries((${kind.local.toString()})(t))) localStorage.setItem(k, v); }`;
  return `
const BEHIND = ${JSON.stringify(behindOf(cell.gate))}, GATE = ${JSON.stringify(cell.gate)}, BASE = ${JSON.stringify(baseOf(cell))}, LANG = GATE === "locale" ? ${JSON.stringify(LANG)} : "";
const path = (BASE && location.pathname.startsWith(BASE) ? location.pathname.slice(BASE.length) : location.pathname).replace(/\\/+$/, "").slice(LANG.length) || "/", root = document.getElementById("root");
const token = () => ${read};
const save = ${save};
async function me() { const t = await token(); if (!t) return null; const r = await fetch("/api/me", { headers: { authorization: "Bearer " + t } }); return r.ok ? (await r.json()).email : null; }
async function draw() {
  if (path === "/login") {
    document.getElementById("login").addEventListener("submit", async (e) => { e.preventDefault(); const r = await fetch("/api/login", { method: "POST" }); await save((await r.json()).token); location.assign(BASE + (new URLSearchParams(location.search).get("next") || LANG + "/dashboard")); });
    return;
  }
  if (!BEHIND.includes(path)) { const who = ["/dashboard", "/projects"].includes(path) ? await me() : null; if (who) root.innerHTML = ${JSON.stringify("")} + signedIn(path, who); return; }
  root.innerHTML = ${JSON.stringify(SPINNER)};
  const who = await me();
  if (who) { root.innerHTML = signedIn(path, who); return; }
  if (GATE === "panel") root.innerHTML = ${JSON.stringify(PANEL)};
  else if (GATE === "spinner") setTimeout(() => location.replace("/login?next=" + encodeURIComponent(path)), 1500);
  else if (GATE === "error401") location.replace("/401");
  else if (GATE === "home") location.replace(BASE + "/");
  else if (GATE === "notfound") root.innerHTML = "<h1>Page not found</h1>";
  // Under a base the server writes it in only where the address is a
  // literal, so this one, built from LANG, carries it itself
  else location.replace(BASE + LANG + "/login?next=" + encodeURIComponent(LANG + path));
}
const TITLES = ${JSON.stringify(TITLES)}, WELCOME = ${JSON.stringify(WELCOME)};
const signedIn = ${signedInBody.toString()};
draw();`;
}
// supabaseSession, for the page (opaque() there is the page's own)
const supabaseSessionInPage = `(t) => JSON.stringify({ access_token: t, token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: opaque(), user: { id: "u-1", aud: "authenticated", role: "authenticated", email: EMAIL } })`;

const cookiesOf = (req) => Object.fromEntries((req.headers.cookie ?? "").split(/;\s*/).filter(Boolean).map((c) => { const i = c.indexOf("="); return [c.slice(0, i), decodeURIComponent(c.slice(i + 1))]; }));
// The token a server-read kind's cookies carry, or null
function tokenInCookies(cell, jar) {
  if (cell.kind === "supabase-ssr") {
    const whole = jar["sb-127-auth-token"] ?? Object.keys(jar).filter((n) => /^sb-127-auth-token\.\d+$/.test(n)).sort((a, b) => Number(a.split(".").pop()) - Number(b.split(".").pop())).map((n) => jar[n]).join("");
    try { return JSON.parse(Buffer.from(whole.replace(/^base64-/, ""), "base64url").toString()).access_token ?? null; } catch { return null; }
  }
  const name = { authjs: "authjs.session-token", "better-auth": "better-auth.session_token", "own-cookie": "sid", "own-cookie-readable": "PHPSESSID", clerk: "__session", "clerk-live": "__session", "authjs-live": "authjs.session-token" }[cell.kind];
  return jar[name] ?? null;
}

// Serves the cell's app on a free port of 127.0.0.1. Returns { origin,
// close }. A visitor's browser gets an anonymous id of the app's own (an
// HttpOnly cookie and a key in storage) in the visitor control
export async function serveCell(cell) {
  const kind = KINDS[cell.kind], issued = new Set(), spa = kind.mode === "spa";
  const lives = new Map();
  const newToken = () => { const t = kind.token ? kind.token() : jwtLike(kind.short ? { exp: Math.floor(Date.now() / 1000) + kind.short } : {}); issued.add(t); if (kind.short) lives.set(t, Date.now() + kind.short * 1000); return t; };
  const setCookies = (t) => kind.cookies(t).map((c) => `${c.name}=${encodeURIComponent(c.value)}; Path=/; SameSite=Lax${c.httpOnly ? "; HttpOnly" : ""}${kind.maxAge ? `; Max-Age=${kind.short}` : ""}`);
  // A token the server made, and where it has an end, not past it
  const live = (t) => !!t && issued.has(t) && (!kind.short || lives.get(t) > Date.now());
  // Under a base: a page outside it is Vite's 404, its Home sent to it, and
  // every address the app writes (a link, a form, where it sends the
  // browser) under it. Its API stays at the root
  const under = baseOf(cell);
  const atBase = (text) => (under ? text.replace(/(href="|action="|location\.replace\(")\//g, `$1${under}/`) : text);
  const server = createServer((req, res) => {
    let url = new URL(req.url, "http://localhost");
    if (under && !url.pathname.startsWith("/api/")) {
      if (url.pathname === "/") { res.writeHead(302, { location: `${under}/` }); return res.end(); }
      if (url.pathname !== under && !url.pathname.startsWith(`${under}/`)) { res.writeHead(404, { "content-type": "text/html" }); return res.end(`The server is configured with a public base URL of ${under}/`); }
      url = new URL(url.pathname.slice(under.length) + url.search, "http://localhost");
      const head = res.writeHead.bind(res);
      res.writeHead = (status, headers = {}) => head(status, typeof headers.location === "string" && headers.location.startsWith("/") ? { ...headers, location: `${under}${headers.location}` } : headers);
      const end = res.end.bind(res);
      res.end = (body, ...rest) => end(typeof body === "string" ? atBase(body) : body, ...rest);
    }
    let path = url.pathname.replace(/\/+$/, "") || "/";
    // Every address without its language sent on to it, as next-intl's
    // middleware does (307 keeps a form's POST); then the page itself
    const lang = cell.gate === "locale" ? LANG : "";
    if (lang && !path.startsWith("/api/")) {
      if (path !== lang && !path.startsWith(`${lang}/`)) { res.writeHead(307, { location: `${lang}${path === "/" ? "" : path}${url.search}` }); return res.end(); }
      path = path.slice(lang.length) || "/";
    }
    const extra = cell.control === "visitor" ? { "set-cookie": [`anon_id=${opaque(8)}; Path=/; HttpOnly; SameSite=Lax`] } : {};
    const send = (status, body, headers = {}) => { res.writeHead(status, { "content-type": "text/html; charset=utf-8", ...extra, ...headers }); res.end(body); };
    const json = (status, body) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
    if (path === "/api/login" && req.method === "POST") return json(200, { token: newToken() });
    if (path === "/api/me") { const t = (req.headers.authorization ?? "").replace(/^Bearer /, ""); return setTimeout(() => (live(t) ? json(200, { email: EMAIL }) : json(401, { error: "not signed in" })), cell.gate === "slow" ? SLOW_MS : 0); }
    // The app's own tab asking for the session to be made anew
    if (path === "/api/refresh" && req.method === "POST") {
      if (!live(tokenInCookies(cell, cookiesOf(req)))) return json(401, { error: "not signed in" });
      res.writeHead(200, { "content-type": "application/json", "set-cookie": setCookies(newToken()) });
      return res.end("{}");
    }
    if (path === "/login" && req.method === "POST") {
      const t = newToken(), next = url.searchParams.get("next") || `${lang}/dashboard`;
      res.writeHead(303, { location: next, "set-cookie": setCookies(t) });
      return res.end();
    }
    if (!pagesOf(cell.gate).includes(path)) return send(404, html("Not found", "<h1>Page not found</h1>"));
    const visitorId = cell.control === "visitor" ? `localStorage.setItem("ajs_anonymous_id", ${JSON.stringify(JSON.stringify(opaque(8)))});` : "";
    if (path === "/401") return send(200, html("401", UNAUTHORIZED, visitorId));
    if (spa) return send(200, html(TITLES[path], path === "/login" ? loginForm(true) : BEHIND.includes(path) ? SPINNER : openBody(path), visitorId + spaScript(cell)));
    if (path === "/login") return send(200, html("Log in", loginForm(false).replace('action="/login"', `action="${lang}/login${url.search}"`), visitorId));
    if (cell.gate === "slow" && BEHIND.includes(path) && !req.headers["x-slow-done"]) { req.headers["x-slow-done"] = "1"; return setTimeout(() => server.emit("request", req, res), SLOW_MS); }
    const t = tokenInCookies(cell, cookiesOf(req)), who = live(t) ? EMAIL : null;
    if (!behindOf(cell.gate).includes(path)) return send(200, html(TITLES[path], who && BEHIND.includes(path) ? signedInBody(path, who) : openBody(path), visitorId));
    if (who) return send(200, html(TITLES[path], signedInBody(path, who), visitorId + (kind.short ? `setInterval(() => fetch("/api/refresh", { method: "POST" }), 15000);` : "")));
    if (cell.gate === "panel") return send(200, html(TITLES[path], PANEL, visitorId));
    if (cell.gate === "spinner") return send(200, html(TITLES[path], SPINNER, `${visitorId}setTimeout(() => location.replace("/login?next=" + encodeURIComponent(${JSON.stringify(path)})), 1500);`));
    if (cell.gate === "error401") { res.writeHead(302, { location: "/401", ...extra }); return res.end(); }
    if (cell.gate === "notfound") return send(200, html("Not found", "<h1>Page not found</h1>", visitorId));
    if (cell.gate === "home") { res.writeHead(302, { location: "/", ...extra }); return res.end(); }
    res.writeHead(302, { location: `${lang}/login?next=${encodeURIComponent(lang + path)}`, ...extra });
    res.end();
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  return { origin: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((done) => { server.closeAllConnections?.(); server.close(() => done()); }) };
}

// What the person does in their own browser before opening the garden: signs
// in at /login, as anyone would, and checks they got in. A control does
// what its name says instead. at: the address the app is reached at
export async function personSignsIn(page, cell, at) {
  if (cell.control === "empty") return;
  // Under a base, every page is there
  const b = baseOf(cell);
  at = `${new URL(at).origin}${b}/`;
  if (cell.control === "visitor") {
    for (const path of ["", "pricing", "dashboard"]) { await page.goto(`${at}${path}`); await page.waitForTimeout(800); }
    return;
  }
  if (cell.control === "cache") {
    await page.goto(at);
    await page.evaluate(() => { localStorage.setItem("app-cache", JSON.stringify({ products: [{ id: 1, name: "Pro" }], at: Date.now() })); localStorage.setItem("theme", "dark"); localStorage.setItem("user-prefs", JSON.stringify({ lang: "en" })); });
    return;
  }
  const lang = cell.gate === "locale" ? LANG : "";
  await page.goto(`${at}${lang.slice(1)}${lang ? "/" : ""}login?next=${encodeURIComponent(`${lang}/dashboard`)}`);
  await page.fill("input[type=email]", EMAIL);
  await page.fill("input[type=password]", "a-password");
  await page.click("button[type=submit]");
  await page.waitForURL((u) => u.pathname === `${b}${lang}/dashboard`, { timeout: 15000 });
  await page.getByText(WELCOME).waitFor({ timeout: 15000 });
  // Signed out, as a persisted store does: its keys kept, emptied
  if (cell.control === "signed-out") await page.evaluate(() => localStorage.setItem("app-storage", JSON.stringify({ state: { user: null, accessToken: null }, version: 0 })));
}

// What a signed-in browser holds for each kind, as Playwright's
// storageState keeps it (with the tab's sessionStorage beside it, as a copy
// carries it: src/session-storage.mjs), with no browser: for the unit checks
export function heldState(kind, origin = "http://127.0.0.1:5173") {
  const k = KINDS[kind], t = k.token ? k.token() : jwtLike(), host = new URL(origin).hostname;
  const cookies = (k.cookies?.(t) ?? []).map((c) => ({ name: c.name, value: c.value, domain: host, path: "/", expires: -1, httpOnly: !!c.httpOnly, secure: false, sameSite: "Lax" }));
  const localStorage = Object.entries(k.local?.(t) ?? {}).map(([name, value]) => ({ name, value }));
  const sessionStorage = Object.entries(k.session?.(t) ?? {}).map(([name, value]) => ({ name, value }));
  const indexedDB = k.idb === "localforage" ? [{ name: "localforage", version: 2, stores: [{ name: "keyvaluepairs", autoIncrement: false, keyPath: null, indexes: [], records: [{ key: "authToken", value: t }] }] }] : k.idb ? [{ name: "firebaseLocalStorageDb", version: 1, stores: [{ name: "firebaseLocalStorage", autoIncrement: false, keyPath: "fbase_key", indexes: [], records: [{ value: { fbase_key: FIREBASE_KEY, value: { uid: "u-1", email: EMAIL, stsTokenManager: { refreshToken: "AMf-x", accessToken: t, expirationTime: Date.now() + 3600000 } } } }] }] }] : [];
  return { cookies, origins: localStorage.length || indexedDB.length || sessionStorage.length ? [{ origin, localStorage, ...(indexedDB.length ? { indexedDB } : {}), ...(sessionStorage.length ? { sessionStorage } : {}) }] : [] };
}

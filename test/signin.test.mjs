// Signing in for a page the garden couldn't get into, on an app that keeps
// its session in the browser's storage (as Supabase does), with no session
// endpoint: the window opens on the page, the app sends it to sign in and
// back, and only a sign-in that opens the page counts
import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "node:http";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { borrowedState, dropBorrowed, opensWith, openSignin, RAN_OUT, parseSigninArgs, profileDir, saveBorrowed, savedRoles, signin, someoneElse, SIGNIN_CANCELLED, SIGNIN_CLOSED, SIGNIN_NONE } from "../src/signin.mjs";
import { isRenewal } from "../src/guard.mjs";
import { launchBrowser } from "../src/browser.mjs";
import { createFrameProxy } from "../src/host/frame.mjs";

const TOKEN = "sb-app-auth-token";
// /admin goes to /login without a token and Home with a member's, and
// opens with an admin's. /login's form keeps the account typed in as the
// token and goes back
const html = (body) => `<!doctype html><html><head><title>App</title></head><body>${body}</body></html>`;
const ADMIN = html(`<script>
  const token = localStorage.getItem(${JSON.stringify(TOKEN)});
  if (!token) location.replace("/login?redirect=/admin");
  else if (token !== "admin") location.replace("/");
  else document.body.innerHTML = "<h1>Admin</h1>";
</script>`);
const LOGIN = html(`<h1>Sign in</h1><form id="f"><input id="who" name="who"><input type="password" id="pw"><button>Sign in</button></form><script>
  document.getElementById("f").onsubmit = (e) => {
    e.preventDefault();
    localStorage.setItem(${JSON.stringify(TOKEN)}, document.getElementById("who").value);
    location.replace(new URLSearchParams(location.search).get("redirect") || "/");
  };
</script>`);
const HOME = html("<h1>Home</h1>");

async function setup(t) {
  const base = await mkdtemp(join(tmpdir(), "vibegarden-signin-"));
  t.after(() => rm(base, { recursive: true, force: true }));
  const was = process.env.VIBEGARDEN_SESSIONS;
  process.env.VIBEGARDEN_SESSIONS = join(base, "sessions");
  t.after(() => { if (was === undefined) delete process.env.VIBEGARDEN_SESSIONS; else process.env.VIBEGARDEN_SESSIONS = was; });
  const app = createServer((req, res) => {
    const path = new URL(req.url, "http://x").pathname;
    // No session endpoint: the session is in the browser alone
    if (path.startsWith("/api/")) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(path === "/admin" ? ADMIN : path === "/login" ? LOGIN : HOME);
  });
  await new Promise((done) => app.listen(0, "127.0.0.1", done));
  t.after(() => new Promise((done) => { app.closeAllConnections(); app.close(() => done()); }));
  return { repo: join(base, "my-app"), app: `http://127.0.0.1:${app.address().port}`, sessions: join(base, "sessions", "my-app") };
}
// The person signing in, a moment after the window shows
const signsInAs = (who) => async (page) => {
  await page.waitForSelector("#pw");
  await page.fill("#who", who);
  await page.fill("#pw", "secret");
  await page.click("button");
};

test("a sign-in kept in storage counts once the page opens with it, and is saved privately", async (t) => {
  const { repo, app, sessions } = await setup(t);
  let waiting = 0;
  const result = await openSignin({ repo, app, who: "admin", path: "/admin", headless: true, waitMs: 20000, onWaiting: () => waiting++, onPage: signsInAs("admin") });
  assert.equal(waiting, 1);
  assert.equal(result.opens, true);
  assert.equal(result.file, join(sessions, "admin.json"));
  assert.equal((await stat(result.file)).mode & 0o777, 0o600);
  const state = JSON.parse(await readFile(result.file, "utf8"));
  assert.equal(state.origins.find((o) => o.origin === app)?.localStorage.find((e) => e.name === TOKEN)?.value, "admin");
});

test("a sign-in that still can't open the page is kept, and says so", async (t) => {
  const { repo, app } = await setup(t);
  const result = await openSignin({ repo, app, who: "member", path: "/admin", headless: true, waitMs: 6000, onPage: signsInAs("member") });
  assert.equal(result.opens, false);
  const state = JSON.parse(await readFile(result.file, "utf8"));
  assert.equal(state.origins.find((o) => o.origin === app)?.localStorage.find((e) => e.name === TOKEN)?.value, "member");
});

test("a whole journey's sign-in is judged by a few pages: one that opens is enough", async (t) => {
  const { repo, app } = await setup(t);
  // A member can't open /admin, and can open Home
  const result = await openSignin({ repo, app, who: "member", path: "/admin", also: ["/"], headless: true, waitMs: 20000, onPage: signsInAs("member") });
  assert.equal(result.opens, true);
});

test("no sign-in within the wait saves nothing", async (t) => {
  const { repo, app, sessions } = await setup(t);
  await assert.rejects(openSignin({ repo, app, who: "member", path: "/admin", headless: true, waitMs: 2500 }), { message: SIGNIN_NONE });
  await assert.rejects(stat(join(sessions, "member.json")), { code: "ENOENT" });
});

test("a window closed before a sign-in says so, and saves nothing", async (t) => {
  const { repo, app, sessions } = await setup(t);
  await assert.rejects(openSignin({ repo, app, who: "member", path: "/admin", headless: true, waitMs: 20000, onPage: (page) => { page.close().catch(() => {}); } }), { message: SIGNIN_CLOSED });
  await assert.rejects(stat(join(sessions, "member.json")), { code: "ENOENT" });
});

test("the command, with no page to check, counts a form gone and storage kept", async (t) => {
  const { repo, app } = await setup(t);
  // The command opens Home: the person goes to sign in from there
  const result = await openSignin({ repo, app, who: "member", headless: true, waitMs: 20000, onPage: async (page) => { await page.goto(`${app}/login`); await signsInAs("member")(page); } });
  assert.equal(result.opens, null);
});

test("the garden's Cancel closes the waiting window, and nothing is saved", async (t) => {
  const { repo, app, sessions } = await setup(t);
  const stop = new AbortController();
  let window = null;
  const started = Date.now();
  await assert.rejects(openSignin({ repo, app, who: "member", path: "/admin", headless: true, waitMs: 20000, signal: stop.signal, onPage: (page) => { window = page; setTimeout(() => stop.abort(), 300); } }), { message: SIGNIN_CANCELLED });
  assert.ok(Date.now() - started < 10000, "the wait ends at once");
  assert.equal(window.isClosed(), true, "the window is closed");
  await assert.rejects(stat(join(sessions, "member.json")), { code: "ENOENT" });
});

test("the window keeps a profile of its own beside the sign-ins, and opens with the app's own sign-in cleared", async (t) => {
  const { repo, app, sessions } = await setup(t);
  const year = Math.floor(Date.now() / 1000) + 365 * 24 * 3600;
  // The first sign-in leaves a provider's cookie in the profile, and the
  // app's own cookie (at localhost, which every loopback port shares)
  await openSignin({ repo, app, who: "member", path: "/admin", also: ["/"], headless: true, waitMs: 20000, onPage: async (page) => {
    await page.context().addCookies([
      { name: "provider", value: "remembered", domain: "provider.example", path: "/", expires: year },
      { name: "sid", value: "member", domain: "localhost", path: "/", expires: year },
      { name: "sid2", value: "member", domain: "127.0.0.1", path: "/", expires: year },
    ]);
    await signsInAs("member")(page);
  } });
  const profile = profileDir(repo);
  assert.equal(profile, join(sessions, "..", ".chrome", "my-app"));
  assert.equal((await stat(profile)).mode & 0o777, 0o700, "kept privately");
  assert.deepEqual((await savedRoles(repo)).map((r) => r.name), ["member"], "and never taken for a sign-in");
  // The next window: the provider is remembered, the app's sign-in isn't
  let seen = null;
  const result = await openSignin({ repo, app, who: "admin", path: "/admin", headless: true, waitMs: 20000, onPage: async (page) => {
    const cookies = await page.context().cookies();
    seen = { token: await page.evaluate((k) => localStorage.getItem(k), TOKEN), names: cookies.map((c) => c.name).sort() };
    await signsInAs("admin")(page);
  } });
  assert.deepEqual(seen, { token: null, names: ["provider"] });
  assert.equal(result.opens, true);
  const state = JSON.parse(await readFile(result.file, "utf8"));
  assert.equal(state.origins.find((o) => o.origin === app)?.localStorage.find((e) => e.name === TOKEN)?.value, "admin", "the sign-in made now, never the last one");
});

test("a profile in use by another window gives way to a window without it", async (t) => {
  const { repo, app } = await setup(t);
  const { chromium } = await import("playwright");
  // As Chrome answers while another window holds the profile (the
  // bundled headless shell shares a profile without a word)
  let tried = 0;
  const busy = { launch: (options) => chromium.launch(options), launchPersistentContext: async () => { tried++; throw new Error("browserType.launchPersistentContext: Failed to create a ProcessSingleton for your profile directory."); } };
  const result = await openSignin({ repo, app, who: "admin", path: "/admin", headless: true, waitMs: 20000, chromium: busy, onPage: signsInAs("admin") });
  assert.equal(tried, 1);
  assert.equal(result.opens, true);
});

// ---------- This browser's own sign-in ---------------------------------------------------------
// An app that renews its session as it starts, the way Supabase does, and
// says what came of it
const RENEWS = (body) => html(`<h1 id="said"></h1><script>
  const token = localStorage.getItem(${JSON.stringify(TOKEN)});
  if (!token) location.replace("/login");
  else fetch("/auth/v1/token?grant_type=refresh_token", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ refresh_token: "r" }) })
    .then(() => "renewed", () => "not renewed").then((said) => { document.getElementById("said").textContent = "${body} as " + token + ", " + said; });
</script>`);
async function renewingApp(t) {
  const renewals = [];
  const app = createServer((req, res) => {
    const url = new URL(req.url, "http://x");
    if (url.pathname === "/auth/v1/token") { renewals.push(req.method); res.writeHead(200, { "content-type": "application/json" }); res.end("{}"); return; }
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(url.pathname === "/login" ? LOGIN : RENEWS("Dashboard"));
  });
  await new Promise((done) => app.listen(0, "127.0.0.1", done));
  t.after(() => new Promise((done) => { app.closeAllConnections(); app.close(() => done()); }));
  return { origin: `http://127.0.0.1:${app.address().port}`, renewals };
}

test("what renews a session: a refresh grant in the address or the body, and nothing else", () => {
  assert.equal(isRenewal("POST", "https://abc.supabase.co/auth/v1/token?grant_type=refresh_token", "{}"), true);
  assert.equal(isRenewal("POST", "https://tenant.auth0.com/oauth/token", "grant_type=refresh_token&client_id=x"), true);
  assert.equal(isRenewal("POST", "https://tenant.auth0.com/oauth/token", '{"grant_type": "refresh_token"}'), true);
  assert.equal(isRenewal("POST", "https://abc.supabase.co/auth/v1/token?grant_type=password", "{}"), false);
  assert.equal(isRenewal("GET", "https://abc.supabase.co/auth/v1/token?grant_type=refresh_token"), false);
  assert.equal(isRenewal("POST", "https://abc.supabase.co/rest/v1/notes", '{"text":"grant_type=refresh_token"}'), false);
});

test("the browser holding a sign-in copied from the person's never renews it: an app that asks to has run out", async (t) => {
  const { origin, renewals } = await renewingApp(t);
  const { chromium } = await import("playwright");
  const state = borrowedState({ app: origin, cookie: "sid=1; seen=2", seen: ["seen"], storage: { [TOKEN]: "member", "vibegarden:theme": "night" } });
  assert.deepEqual(state.origins, [{ origin, localStorage: [{ name: TOKEN, value: "member" }] }]);
  // This app asks to renew as it starts: the copy's browser drops that, and
  // a page whose renewal was dropped is no page got into (E3)
  const whys = [];
  assert.equal(await opensWith(chromium, state, [`${origin}/dashboard`], { renewals: false, onTry: ({ why }) => whys.push(why) }), false, "it ran out");
  assert.deepEqual(whys, [RAN_OUT]);
  assert.deepEqual(renewals, [], "and the app's renewal never left the browser");
  assert.equal(await opensWith(chromium, borrowedState({ app: origin, storage: {} }), [`${origin}/dashboard`], { renewals: false }), false, "a browser that isn't signed in doesn't get in");
  // A sign-in of the garden's own renews as the app asks: here its own
  // server's renewal, which the writes guard lets through only as a read
  // the settings name
  assert.equal(await opensWith(chromium, state, [`${origin}/dashboard`], { settings: { reads: ["POST /auth/v1/token"] } }), true);
  assert.deepEqual(renewals, ["POST"]);
  // The check sits behind the writes guard: without that setting the
  // local POST never leaves the browser
  assert.equal(await opensWith(chromium, state, [`${origin}/dashboard`]), true);
  assert.deepEqual(renewals, ["POST"], "a local write is dropped by the guard");
});

test("a borrowed sign-in is saved privately with its mark, and only a borrowed one is dropped", async (t) => {
  const { repo, sessions } = await setup(t);
  const file = await saveBorrowed(repo, "member", { cookies: [], origins: [] });
  assert.equal((await stat(file)).mode & 0o777, 0o600);
  assert.deepEqual(await savedRoles(repo), [{ name: "member", storageState: join(sessions, "member.json"), borrowed: true }]);
  await assert.rejects(saveBorrowed(repo, "guest", {}));
  await assert.rejects(saveBorrowed(repo, "../x", {}));
  assert.equal(await dropBorrowed(repo, "member"), true);
  assert.deepEqual(await savedRoles(repo), []);
  assert.equal(await dropBorrowed(repo, "member"), false);
});

test("in a live frame a borrowed sign-in never renews: the app's renewal fails as if offline", async (t) => {
  const { origin, renewals } = await renewingApp(t);
  const { repo, sessions } = await setup(t);
  await saveBorrowed(repo, "member", borrowedState({ app: origin, storage: { [TOKEN]: "member" } }));
  const frames = createFrameProxy({ repo, target: async () => origin });
  const port = await frames.start();
  t.after(() => frames.close());
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.goto(`http://member.localhost:${port}/dashboard`);
  await page.waitForFunction(() => document.getElementById("said")?.textContent);
  assert.equal(await page.locator("#said").textContent(), "Dashboard as member, not renewed");
  assert.deepEqual(renewals, []);
  // The copy changed (the person's browser renewed it): the frame takes the new one
  await saveBorrowed(repo, "member", borrowedState({ app: origin, storage: { [TOKEN]: "member-2" } }));
  await page.reload();
  await page.waitForFunction(() => document.getElementById("said")?.textContent);
  assert.equal(await page.locator("#said").textContent(), "Dashboard as member-2, not renewed");
  assert.match(await readFile(join(sessions, "member.json"), "utf8"), /member-2/, "and wrote nothing back");
});

test("vibegarden signin opens the garden in the person's own browser where it can take the sign-in, and the window otherwise", async (t) => {
  // An app with the garden at its own address, which says whose sign-in its page can take
  let says = { pages: 3, signin: "member" };
  const app = createServer((req, res) => {
    if (req.url === "/vibegarden/status.json") { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(says)); return; }
    res.writeHead(200, { "content-type": "text/html" }); res.end(HOME);
  });
  await new Promise((done) => app.listen(0, "127.0.0.1", done));
  t.after(() => new Promise((done) => { app.closeAllConnections(); app.close(() => done()); }));
  const origin = `http://127.0.0.1:${app.address().port}`;
  const run = async (argv) => {
    const lines = [], opened = [], windows = [];
    await signin([...argv, "--url", origin], { log: (line) => lines.push(line), open: (address) => opened.push(address), openWindow: async (options) => { windows.push(options.who); return { file: "/kept/member.json", opens: null }; } });
    return { lines, opened, windows };
  };
  assert.deepEqual(await run([]), { lines: ["Opened the garden in your browser to sign in."], opened: [`${origin}/vibegarden/#signin=member`], windows: [] });
  // Another account, and --window: the Chrome window, as before
  let ran = await run(["admin"]);
  assert.deepEqual([ran.opened, ran.windows], [[], ["admin"]]);
  assert.match(ran.lines[0], /^Signed in: the garden now pictures Admin · Signed in pages too\.$/);
  ran = await run(["--window"]);
  assert.deepEqual([ran.opened, ran.windows], [[], ["member"]]);
  // A garden with nothing to take a sign-in for (it has one, or no page turned a visitor away)
  says = { pages: 3 };
  ran = await run([]);
  assert.deepEqual([ran.opened, ran.windows], [[], ["member"]]);
  assert.equal(parseSigninArgs(["--window", "admin"]).window, true);
  assert.equal(parseSigninArgs([]).window, false);
});

test("signed in as somebody else: kept for the user the app says it is, asked with the app's own cookies alone", async (t) => {
  const { repo, sessions } = await setup(t), heard = [];
  // /client says it is for clients only, which is still a page that opens
  const app = createServer((req, res) => {
    const path = new URL(req.url, "http://x").pathname, who = /sid=(\w+)/.exec(req.headers.cookie ?? "")?.[1];
    if (path === "/api/auth/session") { heard.push(req.headers.cookie ?? ""); res.writeHead(200, { "content-type": "application/json" }); return res.end(who ? JSON.stringify({ user: { email: "someone@example.test", persona: who } }) : "null"); }
    if (path === "/in") { res.writeHead(302, { "set-cookie": `sid=${new URL(req.url, "http://x").searchParams.get("who")}; Path=/; HttpOnly`, location: "/client" }); return res.end(); }
    if (!who && path !== "/login") { res.writeHead(302, { location: "/login" }); return res.end(); }
    res.writeHead(200, { "content-type": "text/html" });
    res.end(html(path === "/login" ? "<h1>Sign in</h1><input id=who><input type=password>" : who === "client" ? "<h1>Client</h1>" : "<h1>For clients only</h1>"));
  });
  await new Promise((done) => app.listen(0, "127.0.0.1", done));
  t.after(() => new Promise((done) => { app.closeAllConnections(); app.close(() => done()); }));
  const at = `http://127.0.0.1:${app.address().port}`, people = [{ name: "guest" }, { name: "client", fields: { persona: "client" } }, { name: "recruiter", fields: { persona: "recruiter" } }];
  const signIn = (who, as) => openSignin({ repo, app: at, who, path: "/client", headless: true, waitMs: 20000, isOther: (state) => someoneElse(state, at, people, who), onPage: async (page) => { await page.context().addCookies([{ name: "theirs", value: "x", domain: "accounts.example.com", path: "/" }]); await page.goto(`${at}/in?who=${as}`); } });
  assert.deepEqual(await signIn("client", "recruiter"), { file: join(sessions, "recruiter.json"), opens: false, is: "recruiter" });
  await assert.rejects(stat(join(sessions, "client.json")));
  assert.deepEqual(await signIn("client", "client"), { file: join(sessions, "client.json"), opens: true });
  assert.ok(heard.some((c) => c === "sid=recruiter") && heard.every((c) => !c.includes("theirs")), "a provider's cookie is never sent to the app");
  // A name that is nobody in the code is the person's own choice
  assert.equal(await someoneElse({ cookies: [{ name: "sid", value: "recruiter", domain: "127.0.0.1" }], origins: [] }, at, people, "boss"), null);
});

// `vibegarden signin` on an app that keeps a Supabase-shaped session in
// localStorage alone, with no cookie and no session endpoint: once a form was
// seen, the window settles on storage that changed and saves it
test("vibegarden signin saves a session kept only in localStorage, with no session endpoint", async (t) => {
  const { repo, sessions } = await setup(t);
  const key = "sb-localref-auth-token";
  const jwt = (o) => `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify(o)).toString("base64url")}.c2ln`;
  const SPA = html(`<div id="root"></div><script>
    const raw = localStorage.getItem(${JSON.stringify(key)});
    if (location.pathname === "/login") {
      document.getElementById("root").innerHTML = '<h1>Sign in</h1><form id="f"><input id="who"><input type="password" id="pw"><button>Sign in</button></form>';
      document.getElementById("f").onsubmit = (e) => {
        e.preventDefault();
        localStorage.setItem(${JSON.stringify(key)}, JSON.stringify({ access_token: ${JSON.stringify(jwt({ sub: "u1", role: "authenticated" }))}, refresh_token: "r1", token_type: "bearer", expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: "u1", email: "someone@example.test" } }));
        history.pushState(null, "", "/");
        document.getElementById("root").innerHTML = "<h1>Dashboard</h1>";
      };
    } else if (!raw) history.replaceState(null, "", "/login"), location.reload();
    else document.getElementById("root").innerHTML = "<h1>Dashboard</h1>";
  </script>`);
  const heard = [];
  const app = createServer((req, res) => {
    const path = new URL(req.url, "http://x").pathname;
    heard.push(path);
    if (path.startsWith("/api/")) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(SPA);
  });
  await new Promise((done) => app.listen(0, "127.0.0.1", done));
  t.after(() => new Promise((done) => { app.closeAllConnections(); app.close(() => done()); }));
  const at = `http://127.0.0.1:${app.address().port}`, lines = [];
  await signin(["member", "--window", "--url", at], { dir: repo, log: (line) => lines.push(line), openWindow: (options) => openSignin({ ...options, headless: true, waitMs: 20000, settings: {}, onPage: async (page) => {
    await page.waitForSelector("#pw");
    await page.fill("#who", "someone");
    await page.fill("#pw", "secret");
    await page.click("button");
  } }) });
  assert.match(lines.at(-2), /^Signed in: the garden now pictures/);
  const state = JSON.parse(await readFile(join(sessions, "member.json"), "utf8"));
  assert.deepEqual(state.cookies, []);
  assert.match(state.origins.find((o) => o.origin === at)?.localStorage.find((e) => e.name === key)?.value ?? "", /"access_token":"eyJ/);
});

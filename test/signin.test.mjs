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
import { openSignin, SIGNIN_NONE } from "../src/signin.mjs";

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

test("no sign-in within the wait saves nothing", async (t) => {
  const { repo, app, sessions } = await setup(t);
  await assert.rejects(openSignin({ repo, app, who: "member", path: "/admin", headless: true, waitMs: 2500 }), { message: SIGNIN_NONE });
  await assert.rejects(stat(join(sessions, "member.json")), { code: "ENOENT" });
});

test("the command, with no page to check, counts a form gone and storage kept", async (t) => {
  const { repo, app } = await setup(t);
  // The command opens Home: the person goes to sign in from there
  const result = await openSignin({ repo, app, who: "member", headless: true, waitMs: 20000, onPage: async (page) => { await page.goto(`${app}/login`); await signsInAs("member")(page); } });
  assert.equal(result.opens, null);
});

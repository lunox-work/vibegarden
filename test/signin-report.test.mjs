// How the garden got in as each user: each try with why it failed, the same
// answer counted once, and nothing of a sign-in itself ever said
import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createTake, TAKE_HEADER } from "../src/host/take.mjs";
import { createMend, MEND_HEADER } from "../src/host/mend.mjs";
import { SIGNIN_CLOSED } from "../src/signin.mjs";
import { createSigninLog, followSaved, signinReport } from "../src/signin-report.mjs";
import { SIGNIN_PATH, asksForSignin, elsewhere } from "../src/signin-words.mjs";
import { pageIn } from "../src/pages.mjs";

const role = (name, extra = {}) => ({ name, kind: "account", ...extra });
const page = (who, path, extra = {}) => ({ id: `${who}${path}`, type: "page", role: who, path, status: "source-only", ...extra });

async function borrow(t, { opens = async () => true, aim = { who: "member", paths: ["/home"] }, roles = [role("guest"), role("member", { signin: "none" })], app = "http://localhost:5173" } = {}) {
  const dir = await mkdtemp(join(tmpdir(), "vibegarden-report-")), was = process.env.VIBEGARDEN_SESSIONS;
  process.env.VIBEGARDEN_SESSIONS = dir;
  t.after(async () => { if (was === undefined) delete process.env.VIBEGARDEN_SESSIONS; else process.env.VIBEGARDEN_SESSIONS = was; await rm(dir, { recursive: true, force: true }); });
  // The app's folder never appears: its sign-ins' is dir/app, and an app
  // folder made meanwhile would change its name (homeName)
  const again = { n: 0 }, log = createSigninLog(), take = createTake({ repo: join(dir, "code", "app"), log, opens, garden: { graph: { roles }, state: { scan: { roles } }, borrowAim: () => aim, appAddress: async () => app, signedIn: async () => { again.n++; } } });
  const offer = (cookie, body = {}, action = "take") => take.respond({ method: "POST", action, origin: "http://localhost:5173", header: (name) => ({ [TAKE_HEADER]: take.token, "content-type": "application/json", cookie })[name], text: JSON.stringify({ storage: {}, seen: [], ...body }) });
  return { log, take, offer, again, said: () => log.view().tries.map((x) => [x.way, x.state, x.outcome, x.why, x.n]) };
}

test("this browser's sign-in says why it wasn't taken, by the names of what it holds and never their values", async (t) => {
  const why = { path: "/home", why: "sent to /login" };
  const a = await borrow(t, { opens: async (_s, _h, _set, { onTry }) => { onTry(why); return false; } });
  await a.offer("");
  await a.offer("");
  await a.offer("session=s3cret; theme=dark");
  assert.deepEqual(a.said(), [
    ["browser", "no", "none here", "this browser keeps nothing for the app", 2],
    ["browser", "no", "didn't get in", "/home: sent to /login; it holds session, theme", 1],
  ]);
  assert.doesNotMatch(JSON.stringify(a.log.view()), /s3cret/);
  const none = await borrow(t, { aim: null });
  await none.offer("session=x");
  assert.deepEqual(none.said(), [["browser", "off", "no page to judge it by", "no page has stopped a visitor at a sign-in yet", 1]]);
  const good = await borrow(t, { opens: async (_s, _h, _set, { onTry }) => { onTry({ path: "/home", why: null }); return true; } });
  await good.offer("session=x");
  assert.deepEqual(good.said(), [["browser", "in", "got in", "opened /home", 1]]);
  await good.offer("", { who: "member" }, "drop");
  await good.offer("session=x");
  assert.equal(good.said().at(-1)[2], "turned off");
});

test("a sign-in being judged as they are forgotten isn't kept, and one refused before is judged afresh", async (t) => {
  let open = null, asked = 0;
  const a = await borrow(t, { opens: () => { asked++; return new Promise((done) => { open = done; }); } });
  const first = a.offer("session=x");
  while (!open) await new Promise((r) => setTimeout(r, 2));
  a.take.forget();
  open(true);
  assert.equal((await first).body.took, false);
  assert.equal(a.said().at(-1)[2], "forgotten");
  open = null;
  const again = a.offer("session=x");
  while (!open) await new Promise((r) => setTimeout(r, 2));
  open(false);
  await again;
  await a.offer("session=x");
  assert.equal(asked, 2, "refused once, not asked again");
  a.take.forget();
  open = null;
  const fresh = a.offer("session=x");
  while (!open) await new Promise((r) => setTimeout(r, 2));
  open(true);
  assert.equal((await fresh).body.took, true);
});

test("this browser's sign-in is another user's: kept for them once, however often it is offered, and said", async (t) => {
  const token = `eyJhbGciOiJub25lIn0.${Buffer.from('{"app_metadata":{"persona":"recruiter"}}').toString("base64url")}.x`;
  const a = await borrow(t, { app: "http://127.0.0.1:9", aim: { who: "client", paths: ["/client"] }, roles: [role("guest"), role("client", { signin: "none", fields: { persona: "client" } }), role("recruiter", { signin: "none", fields: { persona: "recruiter" } })] });
  const offer = () => a.offer("", { storage: { "sb-auth-token": JSON.stringify({ access_token: token }) } });
  assert.deepEqual((await offer()).body, { ok: true, took: true, who: "recruiter", is: "recruiter" });
  assert.deepEqual((await offer()).body, { ok: true, took: false, who: "client", is: "recruiter" });
  assert.equal(a.again.n, 1, "their pages aren't taken again each time");
  assert.deepEqual(a.said().map((x) => x.slice(0, 4)), [["browser", "no", "is a Recruiter's", "kept for that user instead"], ["browser", "in", "got in", "the app says this browser's sign-in is a Recruiter's"]]);
});

test("the sign-in window says how it ended, and a reset cancels one that waits", async () => {
  const log = createSigninLog();
  let end = null;
  const mend = createMend({ repo: "/app", log, garden: { appAddress: async () => "http://localhost:1", signedIn: async () => {} }, openSignin: ({ onTry, signal }) => new Promise((done, fail) => { end = { done, fail, onTry }; signal.addEventListener("abort", () => fail(new Error("cancelled"))); }) });
  const ask = () => mend.respond({ method: "POST", action: "signin", header: (n) => ({ [MEND_HEADER]: mend.token, "content-type": "application/json" })[n], text: JSON.stringify({ who: "member", path: "/home" }) });
  const last = () => { const t = log.view().tries.at(-1); return [t.state, t.outcome, t.why]; };
  await ask();
  assert.deepEqual(last(), [null, "under way", "waiting for a person to sign in, from /home"]);
  end.onTry({ path: "/home", why: "asked to sign in on the page" });
  end.done({ opens: false });
  await mend.running;
  assert.deepEqual(last(), ["no", "signed in, but it doesn't get in", "/home: asked to sign in on the page"]);
  await ask();
  end.done({ opens: false, is: "recruiter" });
  await mend.running;
  assert.deepEqual(last(), ["no", "is a Recruiter's", "kept for that user instead"]);
  assert.deepEqual([mend.state.who, mend.state.is], ["member", "recruiter"]);
  await ask();
  end.fail(new Error(SIGNIN_CLOSED));
  await mend.running;
  assert.deepEqual(last(), ["no", "closed before a sign-in", null]);
  await ask();
  await mend.forget();
  assert.deepEqual(last(), ["off", "cancelled", null]);
  assert.equal(mend.state, null);
});

test("each user: how the garden got in, what the person building the app sees, and which pages are bare or short of data", () => {
  const graph = {
    roles: [role("guest"), role("member", { signin: "ok" }), role("admin", { signin: "none" }), { name: "owner", kind: "context" }],
    nodes: [page("guest", "/", { status: "observed" }), page("guest", "/home", { status: "blocked" }), page("member", "/home", { status: "observed" }), page("admin", "/admin"), page("owner", "/home")],
  };
  const pictures = new Map([
    ["guest /", { role: "guest", path: "/", status: "captured" }], ["guest /home", { role: "guest", path: "/home", status: "redirected", landed: "/login" }],
    ["member /home", { role: "member", path: "/home", status: "captured", dropped: ["POST /home", "POST metrics.example/collect"] }],
  ]);
  const log = createSigninLog(), follow = followSaved(log);
  follow(graph, pictures);
  follow(graph, pictures);
  const why = "its data is in MongoDB, on another machine", report = (extra) => signinReport({ graph, pictures, log: log.view(), plan: { how: "Auth.js", server: null, why }, ...extra });
  const [guest, member, admin, owner] = report();
  assert.deepEqual([guest.how, guest.state, guest.bare, guest.sees], ["needs no sign-in", null, [{ path: "/home", why: "sent to /login" }], "1 of 2 pages as they are."]);
  assert.deepEqual([member.how, member.state, member.tried.map((x) => [x.outcome, x.why, x.n])], ["saved sign-in", "in", [["got in", "opened /home", 1]]]);
  assert.deepEqual([member.sees, member.missing], ["1 of 1 pages as they are, signed in.", [{ path: "/home", requests: ["POST /home", "POST metrics.example/collect"] }]]);
  assert.equal(admin.state, "no");
  assert.match(admin.sees, /^1 bare branches and a padlock/);
  assert.deepEqual(admin.tried.map((x) => [x.way, x.outcome]), [["saved", "none saved"], ["demo", "waiting for the app and its pictures"]]);
  const told = (plan, more = {}) => { const x = report({ plan, ...more })[2].tried[1]; return [x.outcome, x.why]; };
  assert.deepEqual(told(null, { sketching: false }), ["turned off", null]);
  const admins = graph.roles[2], kept = { role: "admin", path: "/admin", status: "sketch", reason: "Went to /login instead" };
  pictures.set("sketch admin /admin", kept);
  admins.demo = { state: "copy" };
  assert.deepEqual(told({ server: null, why }), ["the app's server kept it out: needs a private copy of the app", why]);
  assert.match(report()[2].sees, /Make a demo login, which runs a private copy of the app\.$/);
  admins.demo = { state: "stuck" };
  assert.deepEqual(told({ server: {}, how: "Auth.js" }), ["opened none of 1 pages", "/admin: Went to /login instead; the app's server can answer too, through Auth.js"]);
  // Opened as someone made up: offered, then used, and never said to be in
  admins.demo = { state: "ready", appData: true };
  pageIn(graph, "admin", "/admin").sketch = { heading: "Admin" };
  pictures.set("sketch admin /admin", { role: "admin", path: "/admin", status: "sketch", way: "server", screenshot: "shots/a.jpg", dropped: [] });
  const drawn = report()[2];
  assert.deepEqual([drawn.state, drawn.how, drawn.bare, drawn.pages], ["demo", "demo login, offered", [], { all: 1, opened: 0, demo: 1 }]);
  assert.match(drawn.sees, /^A padlock, with Sign in and Use a demo login: 1 of 1 pages as an Admin, made up, over the data the app is running on\.$/);
  assert.deepEqual([drawn.tried[1].outcome, drawn.tried[1].why], ["opened 1 of 1 pages", `1 by the app's own server answering for them; ${why}`]);
  Object.assign(pageIn(graph, "admin", "/admin"), { status: "observed", sketch: undefined });
  admins.signin = "demo";
  const used = report()[2];
  assert.deepEqual([used.state, used.how, used.pages, used.tried[1].outcome], ["demo", "demo login", { all: 1, opened: 0, demo: 1 }, "in use: opened 1 of 1 pages"]);
  assert.match(used.sees, /^1 of 1 pages as an Admin, made up/);
  for (const u of report()) assert.deepEqual(Object.keys(u).filter((k) => /next|copy|aim/.test(k)), [], "nothing to run");
  assert.equal(owner.state, null);
  // It runs out, then is forgotten
  graph.roles[1].signin = "out";
  pictures.set("member /home", { role: "member", path: "/home", status: "redirected", landed: "/login", opened: true });
  follow(graph, pictures);
  graph.roles[1].signin = "none";
  follow(graph, pictures);
  assert.deepEqual(log.view().tries.filter((x) => x.who === "member").map((x) => [x.outcome, x.why]), [["got in", "opened /home"], ["ran out", "/home was sent to /login"], ["forgotten", null]]);
});

test("what asks for a sign-in: a page that says little else, never a full page or the sign-in page itself", () => {
  assert.ok(asksForSignin({ text: "Home Menu Please log in to continue", own: "Please log in to continue", path: "/settings" }));
  assert.ok(asksForSignin({ text: "You must be signed in", path: "/x" }));
  assert.ok(asksForSignin({ text: "Silakan login untuk melanjutkan", path: "/x" }));
  assert.ok(asksForSignin({ text: "Continue with Google", path: "/invite" }));
  assert.ok(!asksForSignin({ text: "Log in to continue Email Password", path: "/en/login" }));
  assert.ok(!asksForSignin({ text: `${"An article. ".repeat(40)} Log in to view comments`, path: "/blog/a" }));
  assert.ok(!asksForSignin({ text: "Already have an account? Sign in", path: "/pricing" }));
  for (const path of ["/login", "/en/sign-in", "/auth/callback", "/sso", "/login.html"]) assert.ok(SIGNIN_PATH.test(path), path);
  for (const path of ["/login-help", "/authors", "/auth-settings", "/design"]) assert.ok(!SIGNIN_PATH.test(path), path);
  assert.equal(elsewhere("http://127.0.0.1:3000/a", "http://localhost:3000"), null);
  assert.deepEqual(elsewhere("https://x.accounts.example.com/?next=1", "http://localhost:3000"), { host: "x.accounts.example.com", at: "x.accounts.example.com/", signin: true });
  assert.equal(elsewhere("https://shop.example.com/cart", "http://localhost:3000").signin, false);
});

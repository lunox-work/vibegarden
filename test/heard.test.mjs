// The person's session where the app reads it (F3): the garden inside the
// app's dev server reads the app's own cookies, HttpOnly ones too, off the
// person's requests to it, and offers a change to take as their page would
// (src/host/take.mjs heard). Cookies alone, from the person's own browser
// on the app's origin; a copy whose cookie went from it is let go once what
// the browser sends now opens nothing
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import { join } from "node:path";
import { tempFolder } from "./fixtures/folder.mjs";
import { TAKE_HEADER, cookiePairs, copyGone, createTake, fromPerson, heardPrint, maybeSession } from "../src/host/take.mjs";
import { accountIn } from "../src/no-refresh.mjs";
import { savedRoles, savedState } from "../src/signin.mjs";
import { createSigninLog } from "../src/signin-report.mjs";

test("a Cookie header as the browser sent it: each name once, never the garden's own, and a bounded number", () => {
  assert.deepEqual(cookiePairs("authjs.session-token=eyJ.a.b; theme=dark;  __vibegarden_seeded=1; theme=light; bare; =x; sid=a=b"), [["authjs.session-token", "eyJ.a.b"], ["theme", "dark"], ["sid", "a=b"]]);
  assert.deepEqual(cookiePairs(""), []);
  assert.deepEqual(cookiePairs(undefined), []);
  assert.equal(cookiePairs(Array.from({ length: 500 }, (_, i) => `c${i}=v`).join("; ")).length, 200);
});

test("heard only from the person's own browser, on the app's own origin", () => {
  const app = "http://127.0.0.1:3000";
  assert.equal(fromPerson({ site: "same-origin", origin: "http://127.0.0.1:3000", app }), true, "the garden's page or the bubble");
  assert.equal(fromPerson({ site: "none", origin: "http://localhost:3000", app }), true, "the garden typed in, at another of this machine's names");
  assert.equal(fromPerson({ site: "cross-site", origin: "http://127.0.0.1:3000", app }), false, "a page on another site");
  assert.equal(fromPerson({ site: "same-site", origin: "http://127.0.0.1:3000", app }), false, "another port of this machine");
  assert.equal(fromPerson({ site: null, origin: "http://127.0.0.1:3000", app }), false, "Node, the garden's own checks: no such header");
  assert.equal(fromPerson({ site: "same-origin", origin: "http://127.0.0.1:4100", app }), false, "the garden beside the app, on a port of its own");
  assert.equal(fromPerson({ site: "same-origin", origin: "nonsense", app }), false);
});

test("what a sign-in may be made of: named for one, or a cookie the page's script never said it reads", () => {
  const readable = new Set(["theme", "sb-127-auth-token"]);
  assert.equal(maybeSession(["theme", "dark"], readable), false, "a theme the page reads");
  assert.equal(maybeSession(["acme", "Fe26.2*1*abc"], readable), true, "one no script reads: it may be HttpOnly");
  assert.equal(maybeSession(["sb-127-auth-token", "base64-x"], readable), true, "named for a session");
  // The print: the same whatever order, and a theme changes nothing
  const a = heardPrint([["acme", "1"], ["theme", "dark"]], readable), b = heardPrint([["theme", "light"], ["acme", "1"]], readable);
  assert.equal(a, b);
  assert.notEqual(a, heardPrint([["acme", "2"], ["theme", "dark"]], readable));
  assert.equal(heardPrint([["theme", "dark"]], readable), "", "nothing a sign-in could be");
  assert.match(a, /^[0-9a-f]{64}$/, "a print, never the values");
});

test("signed out, by what the browser sends: a cookie of the copy's gone, with nothing of its name set in its place", () => {
  const copy = [{ name: "authjs.session-token", value: "eyJ.a.b", httpOnly: true }, { name: "authjs.csrf-token", value: "c", httpOnly: true }];
  const before = [["authjs.session-token", "eyJ.a.b"], ["authjs.csrf-token", "c"]];
  assert.equal(copyGone(before, [["authjs.csrf-token", "c"]], copy), true, "Auth.js's sign-out: its session token goes, the rest stays");
  assert.equal(copyGone(before, before, copy), false);
  assert.equal(copyGone(before, [["authjs.csrf-token", "c2"], ["authjs.callback-url", "u"]], copy), true, "and a new CSRF cookie set as it signs out");
  assert.equal(copyGone(before, [["authjs.session-token", "eyJ.c.d"], ["authjs.csrf-token", "c"]], copy), false, "renewed in place");
  assert.equal(copyGone(before, [["authjs.session-token.0", "eyJ.c"], ["authjs.session-token.1", "d"], ["authjs.csrf-token", "c"]], copy), false, "renewed, split in pieces");
  // Supabase's cookie split in two and put together again: one goes, the other changes
  const sb = [{ name: "sb-127-auth-token.0", value: "base64-a", httpOnly: false }, { name: "sb-127-auth-token.1", value: "b", httpOnly: false }];
  assert.equal(copyGone([["sb-127-auth-token.0", "base64-a"], ["sb-127-auth-token.1", "b"]], [["sb-127-auth-token", "base64-c"]], sb), false, "renewed under another name");
  assert.equal(copyGone([["sb-127-auth-token.0", "base64-a"], ["sb-127-auth-token.1", "b"]], [], sb), true, "signed out: all of it gone");
  // A cookie of other things that goes by itself (a flash message the page reads) is not a sign-out
  assert.equal(copyGone([["flash", "x"], ["acme", "1"]], [["acme", "1"]], [{ name: "flash", value: "x", httpOnly: false }, { name: "acme", value: "1", httpOnly: true }]), false);
  assert.equal(copyGone([["sb-127-auth-token", "base64-a"]], [["sb-127-auth-token.0", "base64-b"], ["sb-127-auth-token.1", "c"]], [{ name: "sb-127-auth-token", value: "base64-a" }]), false, "split in pieces as it grew");
  assert.equal(copyGone([], [], copy), false, "nothing heard before");
});

// A take on a garden whose first signed-in user wants a sign-in. opens: the
// check, given the state and the pages. Its roles follow what is saved, as
// the garden's do (signedIn)
async function hearing(t, { opens = async () => true, app = "http://127.0.0.1:3000", settleMs = 20, fronts = false } = {}) {
  const dir = await tempFolder(t, "heard"), was = process.env.VIBEGARDEN_SESSIONS;
  process.env.VIBEGARDEN_SESSIONS = join(dir, "sessions");
  t.after(() => { if (was === undefined) delete process.env.VIBEGARDEN_SESSIONS; else process.env.VIBEGARDEN_SESSIONS = was; });
  const repo = join(dir, "code", "app"), roles = [{ name: "guest", kind: "account" }, { name: "member", kind: "account", signin: "none" }];
  const checked = [], log = createSigninLog({ file: join(dir, "out", "signin", "log.jsonl") });
  const garden = {
    graph: { roles }, state: { scan: { roles } }, appAddress: async () => app,
    borrowAim: (who) => (!who || who === "member" ? { who: "member", paths: ["/dashboard"] } : null),
    signedIn: async () => { const saved = (await savedRoles(repo)).find((r) => r.name === "member"); Object.assign(roles[1], saved?.borrowed ? { signin: "ok", borrowed: true } : { signin: "none", borrowed: undefined }); },
  };
  const take = createTake({ repo, garden, log, settleMs, fronts, opens: async (state, hrefs) => { checked.push(state); return opens(state, hrefs); } });
  const hear = async (cookie, { site = "same-origin", origin = app, agent } = {}) => { await take.heard({ cookie, site, origin, agent }); await new Promise((done) => setTimeout(done, settleMs + 20)); await take.hearing; };
  const offer = (cookie, body = {}, site = "same-origin") => take.respond({ method: "POST", action: "take", origin: app, header: (name) => ({ [TAKE_HEADER]: take.token, "content-type": "application/json", cookie, "sec-fetch-site": site })[name], text: JSON.stringify({ storage: {}, seen: [], ...body }) });
  return { take, hear, offer, checked, roles, repo, log, member: () => roles[1] };
}

test("an HttpOnly session heard on the garden's own requests is taken with no click, HttpOnly kept, and names only logged", async (t) => {
  const h = await hearing(t);
  // The page offered what it sees: nothing that looks like a sign-in
  await h.offer("theme=dark", { seen: ["theme"] });
  assert.equal(h.checked.length, 0);
  // Then the app's server set its session, which no script there can see
  await h.hear("theme=dark; acme_session=Fe26.2**s3cret");
  assert.equal(h.member().borrowed, true, "taken");
  const saved = await savedState(h.repo, "member");
  assert.deepEqual(saved.cookies.map((c) => [c.name, c.httpOnly, c.domain]), [["theme", false, "127.0.0.1"], ["acme_session", true, "127.0.0.1"]], "HttpOnly where no script of the page could read it, at the app's own host");
  assert.doesNotMatch(JSON.stringify(h.log.view()), /s3cret/, "names only");
  // The same heard again: nothing to do
  const n = h.checked.length;
  await h.hear("theme=dark; acme_session=Fe26.2**s3cret");
  await h.hear("acme_session=Fe26.2**s3cret; theme=light");
  assert.equal(h.checked.length, n, "the same sign-in, and a theme changes nothing");
});

test("a second browser open on the garden with nobody signed in says nothing of the first one's sign-in", async (t) => {
  const h = await hearing(t, { opens: async (state) => state.cookies.some((c) => c.name === "acme_session") });
  await h.hear("acme_session=1", { agent: "Chrome" });
  assert.equal(h.member().borrowed, true, "taken from the first");
  await h.hear("", { agent: "Claude" });
  await h.hear("theme=dark", { agent: "Claude" });
  assert.equal(h.member().borrowed, true, "the second never held it");
  await h.hear("", { agent: "Chrome" });
  assert.ok(!h.member().borrowed, "the first signed out");
});

test("only the person's own browser on the app's origin is heard, and nothing is heard twice when the page offers it itself", async (t) => {
  const h = await hearing(t);
  await h.hear("acme_session=1", { site: null });
  await h.hear("acme_session=1", { site: "cross-site" });
  await h.hear("acme_session=1", { origin: "http://127.0.0.1:4100" });
  assert.equal(h.checked.length, 0, "Node, another site, the garden beside: never heard");
  // The bubble's status.json, then its own take within the moment the host waits
  const slow = await hearing(t, { settleMs: 200 });
  const asked = slow.take.heard({ cookie: "acme_session=2", site: "same-origin", origin: "http://127.0.0.1:3000" });
  await asked;
  await slow.offer("acme_session=2");
  await new Promise((done) => setTimeout(done, 300));
  await slow.take.hearing;
  assert.equal(slow.checked.length, 1, "judged once: the page's own offer");
});

test("signed out where no script could see it: the copy goes once what the browser sends opens nothing", async (t) => {
  let getsIn = true;
  const h = await hearing(t, { opens: async () => getsIn });
  // Before signing in: a CSRF cookie, HttpOnly and named for a token, opens nothing
  getsIn = false;
  await h.offer("authjs.csrf-token=c", { seen: [] });
  getsIn = true;
  await h.hear("authjs.csrf-token=c; authjs.session-token=eyJhbGciOiJkaXIifQ..abc.def");
  assert.equal(h.member().borrowed, true);
  // Signed out: the session cookie goes, and a new CSRF cookie (HttpOnly, named for a token) comes
  getsIn = false;
  await h.hear("authjs.csrf-token=c2");
  assert.equal(h.member().borrowed, undefined, "let go");
  assert.deepEqual(await savedRoles(h.repo), []);
  const said = h.log.view().tries.map((x) => [x.outcome, x.why]);
  assert.deepEqual(said.at(-1), ["signed out", "this browser held the sign-in its copy was made of, and holds none now"]);
  // Signed in again: taken again
  getsIn = true;
  await h.hear("authjs.csrf-token=c2; authjs.session-token=eyJhbGciOiJkaXIifQ..xyz.uvw");
  assert.equal(h.member().borrowed, true);
});

test("a cookie of the copy's gone while what is left still gets in is kept, and a copy whose sign-in is in its storage is the page's", async (t) => {
  const h = await hearing(t);
  await h.hear("a_session=1; b_session=2");
  assert.equal(h.member().borrowed, true);
  await h.hear("a_session=1");
  assert.equal(h.member().borrowed, true, "still gets in: kept, as what it sends now");
  assert.deepEqual((await savedState(h.repo, "member")).cookies.map((c) => c.name), ["a_session"]);
  // Taken by the page with its session in storage: the host leaves it to the page
  const s = await hearing(t);
  await s.offer("", { storage: { "sb-x-auth-token": JSON.stringify({ access_token: "eyJabcdefghij.klmnopqrst.uv" }) } });
  assert.equal(s.member().borrowed, true);
  const n = s.checked.length;
  await s.hear("analytics_user=1");
  await s.hear("");
  assert.equal(s.checked.length, n, "nothing offered for it");
  assert.equal(s.member().borrowed, true, "nor let go");
});

test("the page's offer after the host's: the same sign-in, kept with what the page says its script reads", async (t) => {
  const h = await hearing(t);
  await h.hear("sb-127-auth-token=base64-abc");
  assert.deepEqual((await savedState(h.repo, "member")).cookies.map((c) => [c.name, c.httpOnly]), [["sb-127-auth-token", true]], "not known yet: HttpOnly");
  const n = h.checked.length;
  const answer = await h.offer("sb-127-auth-token=base64-abc", { seen: ["sb-127-auth-token"] });
  assert.equal(answer.body.same, true);
  assert.equal(h.checked.length, n, "no browser opened");
  assert.deepEqual((await savedState(h.repo, "member")).cookies.map((c) => [c.name, c.httpOnly]), [["sb-127-auth-token", false]], "a script reads it: kept so");
});

test("taking off, the person's say and a busy check hold for what is heard too", async (t) => {
  const h = await hearing(t);
  await h.hear("acme_session=1");
  assert.equal(h.member().borrowed, true);
  await h.take.respond({ method: "POST", action: "drop", origin: "http://127.0.0.1:3000", header: (name) => ({ [TAKE_HEADER]: h.take.token, "content-type": "application/json" })[name], text: JSON.stringify({ who: "member" }) });
  await h.hear("acme_session=2");
  assert.equal(h.checked.length, 1, "turned off by the person: nothing heard is taken");
  // A check under way: heard again on the next request
  let release, calls = 0;
  const busy = await hearing(t, { opens: () => (calls++ ? Promise.resolve(true) : new Promise((done) => { release = done; })) });
  const first = busy.offer("one_session=1");
  await new Promise((done) => setTimeout(done, 20));
  await busy.hear("two_session=2");
  release(true);
  await first;
  await busy.hear("two_session=2");
  assert.equal(busy.checked.length, 2, "the one heard while busy is judged on the next request");
});

// The garden as a proxy in front of the app (startProxy): the person's browser
// is on the proxy's own origin, not the app's
test("in front of the app, an HttpOnly session heard on the proxy's own origin is taken; beside it, on a port of its own, it is not", async (t) => {
  const proxy = "http://localhost:4100";
  const beside = await hearing(t);
  await beside.hear("acme_session=Fe26.2**one", { origin: proxy });
  assert.equal(beside.member().borrowed, undefined, "beside the app: another origin's, not heard");
  const front = await hearing(t, { fronts: true });
  await front.hear("acme_session=Fe26.2**one", { origin: proxy });
  assert.equal(front.member().borrowed, true, "in front: taken");
  const n = front.checked.length;
  await front.hear("acme_session=Fe26.2**two", { origin: proxy });
  assert.equal(front.checked.length, n + 1, "and its renewal, made anew by the app, is taken again");
  await front.hear("acme_session=Fe26.2**three", { origin: proxy, site: "cross-site" });
  assert.equal(front.checked.length, n + 1, "a page on another site is still not heard");
});

// Auth.js writes its cookie anew each time it is read, so only the app can
// say whose it is: asked once, as the sign-in is saved, and kept as a print
test("whose a sign-in is comes from the app's session endpoint where its cookie doesn't say, and outlives a cookie written anew", async (t) => {
  const people = { "a1": "ana@example.test", "a2": "ana@example.test", "b1": "ben@example.test" };
  const server = createServer((req, res) => {
    const who = people[/authjs\.session-token=(\w+)/.exec(req.headers.cookie ?? "")?.[1]];
    if (req.url !== "/api/auth/session") { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(who ? { user: { email: who } } : null));
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  const app = `http://127.0.0.1:${server.address().port}`, h = await hearing(t, { app });
  const whose = async (value) => { await h.hear(`authjs.session-token=${value}`, { origin: app }); return accountIn(await savedState(h.repo, "member")); };
  const ana = await whose("a1");
  assert.match(ana, /^[0-9a-f]{16}$/);
  assert.equal(await whose("a2"), ana, "the same person, their cookie written anew");
  assert.notEqual(await whose("b1"), ana, "another");
  assert.doesNotMatch(JSON.stringify(await savedState(h.repo, "member")), /example\.test/, "a print, never the address");
});

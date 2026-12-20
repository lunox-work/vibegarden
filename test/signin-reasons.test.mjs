// Reasons a program can read: the fixed list, the reason of each kind of
// try the garden makes, and those the corpus's record keeps. And a sign-in
// that ended: one that only ever showed a wait got in nowhere, and a copy
// goes once the browser it came from was signed out.
// Spec: docs/specs/2026-12-18-sign-in-that-holds-design.md, E1 and E3
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createTake, SIGNED_OUT, TAKE_HEADER } from "../src/host/take.mjs";
import { notInWith, pictureKey, signinOf } from "../src/pictures.mjs";
import { stillWaiting } from "../src/screen.mjs";
import { savedRoles } from "../src/signin.mjs";
import { createSigninLog, followSaved } from "../src/signin-report.mjs";
import { REASON_NAMES, REASONS, isReason, reasonFor, reasonFromWords, reasonWords } from "../src/signin-reasons.mjs";

test("the list: every reason the plan names, each with its words, and other for the rest", () => {
  for (const name of ["in", "renewed", "still-trying", "no-start", "no-install", "timed-out", "needs-dev-server", "no-init", "secret-unknown", "session-not-in-db", "refused-by-server", "sign-in-page", "blank", "not-found", "no-session-here", "ran-out", "signed-out", "control-got-in", "other"]) {
    assert.ok(isReason(name), `${name} is on the list`);
    assert.ok(reasonWords(name).length > 10, `${name} has words`);
  }
  assert.deepEqual(REASON_NAMES, Object.keys(REASONS));
  assert.ok(REASON_NAMES.every((n) => /^[a-z]+(?:-[a-z]+)*$/.test(n)), "short names a program reads");
  assert.equal(isReason("toString"), false);
  assert.equal(reasonWords("nonsense"), REASONS.other);
});

test("each kind of try the garden makes has its reason", () => {
  const cases = [
    [{ state: "in", outcome: "got in", why: "opened /home" }, "in"],
    [{ state: "demo", outcome: "opened 3 of 4 pages" }, "demo"],
    [{ state: "no", outcome: "none here", why: "this browser keeps nothing for the app" }, "no-session-here"],
    [{ state: "no", outcome: "forgotten", why: "it never held a sign-in" }, "no-session-here"],
    [{ state: "no", outcome: "forgotten" }, "off"],
    [{ state: "off", outcome: "turned off", why: "someone chose not to use this browser's sign-in" }, "off"],
    [{ state: "off", outcome: "took too long", why: "/home: opened; stopped after 20 s" }, "timed-out"],
    [{ state: "off", outcome: "no page to judge it by" }, "no-page"],
    [{ state: "no", outcome: "none saved" }, "none-saved"],
    [{ state: "no", outcome: "is a Recruiter's", why: "kept for that user instead" }, "someone-else"],
    [{ state: "no", outcome: "ran out", why: "/home asks to sign in" }, "ran-out"],
    [{ state: "no", outcome: "signed out", why: SIGNED_OUT }, "signed-out"],
    [{ state: "no", outcome: "didn't get in", why: "/home: sent to /login; it holds session" }, "sign-in-page"],
    [{ state: "no", outcome: "didn't get in", why: "/home: asked to sign in on the page" }, "sign-in-page"],
    [{ state: "no", outcome: "didn't get in", why: "/home: shows what a visitor is shown" }, "same-as-visitor"],
    [{ state: "no", outcome: "didn't get in", why: "/admin: said this user may not open it" }, "refused-by-server"],
    [{ state: "no", outcome: "didn't get in", why: "/home: was still loading" }, "blank"],
    [{ state: "no", outcome: "didn't get in", why: "/home: its session ran out: the app asked to renew it" }, "ran-out"],
    [{ state: "no", outcome: "didn't get in", why: "/home: sent to /welcome" }, "sent-away"],
    [{ state: "no", outcome: "didn't get in", why: "/home: didn't load: net::ERR_CONNECTION_REFUSED" }, "app-error"],
    [{ state: "no", outcome: "closed before a sign-in" }, "no-sign-in"],
    [{ state: "no", outcome: "no sign-in in five minutes" }, "no-sign-in"],
    [{ state: "no", outcome: "the app's server kept it out: needs a private copy of the app" }, "needs-copy"],
    [{ state: "no", outcome: "opened none of 4 pages", why: "/a: Sign-in gate; Vibegarden isn't part of the app's dev server, so what that checks can't be answered" }, "needs-dev-server"],
    [{ state: "no", outcome: "opened none of 4 pages", why: "/a: Showed a blank page" }, "blank"],
    [{ state: "no", outcome: "opened none of 4 pages", why: "/a: Went to /sign-in instead" }, "sign-in-page"],
    [{ state: null, outcome: "trying: opened 3 of 5 pages so far", why: null }, "still-trying"],
    [{ state: null, outcome: "trying: opened 0 of 2 pages so far", why: "the app's server can answer too, through its dev server" }, "still-trying"],
    [{ state: null, outcome: "a private copy of the app is running to make it", why: null }, "still-trying"],
    [{ state: null, outcome: "waiting for the app and its pictures", why: null }, "still-trying"],
    [{ state: "no", outcome: "nothing to try it on", why: "no page of theirs has an address to open yet" }, "nothing-to-try"],
    // What held it back, where why names it, comes first
    [{ state: null, outcome: "trying: opened 0 of 4 pages so far", why: "Vibegarden isn't part of the app's dev server, so what that checks can't be answered" }, "needs-dev-server"],
    [{ state: "no", outcome: "something nobody wrote down yet", why: "a reason of its own" }, "other"],
  ];
  for (const [t, want] of cases) assert.equal(reasonFor(t), want, `${t.outcome}: ${t.why ?? ""}`);
  for (const [t] of cases) assert.ok(isReason(reasonFor(t)));
  assert.equal(reasonFromWords(""), null);
  assert.equal(reasonFromWords("/x: the app's not-found page"), "not-found");
});

test("the sign-in log: each finished try has its reason, in the ring and in the file", () => {
  const log = createSigninLog({ now: () => 1 });
  log.say("member", "browser", "no", "none here", "this browser keeps nothing for the app");
  log.say("member", "saved", "in", "got in", "opened /home");
  const going = log.begin("member", "window", "waiting");
  assert.equal(log.view().tries.at(-1).reason, undefined, "none while it is under way");
  going.done("no", "closed before a sign-in");
  assert.deepEqual(log.view().tries.map((t) => t.reason), ["no-session-here", "in", "no-sign-in"]);
});

const role = (name, extra = {}) => ({ name, kind: "account", ...extra });
const node = (who, path) => ({ id: `${who}${path}`, type: "page", role: who, path, status: "source-only", evidence: [] });

test("a sign-in that only ever showed a wait got in nowhere, and one the app asked to renew ran out", () => {
  const graph = { roles: [role("guest"), role("member")], nodes: [node("guest", "/home"), node("member", "/home"), node("member", "/notes")] };
  const pictures = (entries) => new Map(entries.map((p) => [pictureKey(p.role, p.path), p]));
  const visitor = { role: "guest", path: "/home", status: "redirected", landed: "/login" };
  // A spinner on every page: not in, however many pictures
  signinOf(graph, pictures([visitor, { role: "member", path: "/home", status: "captured", waiting: true }, { role: "member", path: "/notes", status: "captured", waiting: true }]), new Set(["member"]));
  assert.equal(graph.roles[1].signin, "out");
  // One page shown, another still waiting: in
  signinOf(graph, pictures([visitor, { role: "member", path: "/home", status: "captured" }, { role: "member", path: "/notes", status: "captured", waiting: true }]), new Set(["member"]));
  assert.equal(graph.roles[1].signin, "ok");
  // The page drawn before the app gave up on a session it asked to renew:
  // out, whatever it showed
  signinOf(graph, pictures([visitor, { role: "member", path: "/home", status: "captured", renewal: true }, { role: "member", path: "/notes", status: "captured" }]), new Set(["member"]));
  assert.equal(graph.roles[1].signin, "out");
  // Each is taken again once a newer sign-in is saved
  for (const p of [{ status: "captured", waiting: true }, { status: "captured", renewal: true }, { status: "gate" }]) assert.equal(notInWith(p), true);
  assert.equal(notInWith({ status: "captured" }), false);
  // The log says why: the app asked to renew the copy's session
  const said = [], log = { say: (...row) => said.push(row), note() {} }, follow = followSaved(log);
  const g = { roles: [role("guest"), role("member", { signin: "out", borrowed: true })], nodes: graph.nodes };
  follow(g, pictures([visitor, { role: "member", path: "/home", status: "captured", waiting: true, renewal: true }]));
  assert.deepEqual(said[0].slice(0, 4), ["member", "browser", "no", "ran out"]);
  assert.match(said[0][4], /asked to renew its session; \/home was still loading/);
  assert.equal(reasonFor({ state: said[0][2], outcome: said[0][3], why: said[0][4] }), "ran-out");
});

test("what still stands in a page's place: a wait, nothing drawn, no words or an error of its own", () => {
  const screen = (more) => ({ text: "Notes", waiting: false, blank: false, broke: false, ...more });
  assert.equal(stillWaiting(screen()), false);
  for (const more of [{ waiting: true }, { blank: true }, { text: "" }, { broke: true }]) assert.equal(stillWaiting(screen(more)), true);
});

// The person's browser held the sign-in the copy was made of, and holds
// none now: the copy goes, and the log says they signed out
test("a copy goes once the browser it came from is signed out, and only then", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "vibegarden-ended-")), was = process.env.VIBEGARDEN_SESSIONS;
  process.env.VIBEGARDEN_SESSIONS = dir;
  t.after(async () => { if (was === undefined) delete process.env.VIBEGARDEN_SESSIONS; else process.env.VIBEGARDEN_SESSIONS = was; await rm(dir, { recursive: true, force: true }); });
  const member = role("member", { signin: "none" }), roles = [role("guest"), member], again = { n: 0 }, log = createSigninLog(), repo = join(dir, "code", "app");
  const take = createTake({ repo, log, opens: async () => true, garden: { graph: { roles }, state: { scan: { roles } }, borrowAim: () => ({ who: "member", paths: ["/home"] }), appAddress: async () => "http://localhost:5173", signedIn: async () => { again.n++; } } });
  const offer = (cookie, body = {}) => take.respond({ method: "POST", action: "take", origin: "http://localhost:5173", header: (name) => ({ [TAKE_HEADER]: take.token, "content-type": "application/json", cookie })[name], text: JSON.stringify({ storage: {}, seen: [], ...body }) });
  assert.equal((await offer("session=x")).body.took, true);
  Object.assign(member, { signin: "ok", borrowed: true });
  const names = async () => (await savedRoles(repo)).map((r) => r.name);
  assert.deepEqual(await names(), ["member"]);
  // Nothing here, but not said to have ended: another browser, say
  assert.equal((await offer("")).body.signedOut, undefined);
  assert.deepEqual(await names(), ["member"], "kept");
  // Said to have ended, but a session is still here: kept
  assert.equal((await offer("session=y", { ended: true })).body.signedOut, undefined);
  assert.deepEqual(await names(), ["member"]);
  const before = again.n;
  const out = await offer("theme=dark", { ended: true, seen: ["theme"] });
  assert.deepEqual(out.body, { ok: true, took: false, who: "member", signedOut: true });
  assert.deepEqual(await names(), [], "the copy goes");
  assert.equal(again.n, before + 1, "and its pages are pending again");
  const row = log.view().tries.at(-1);
  assert.deepEqual([row.way, row.state, row.outcome, row.why, row.reason], ["browser", "no", "signed out", SIGNED_OUT, "signed-out"]);
  // A sign-in made in the window is the person's own: never let go so
  Object.assign(member, { borrowed: false });
  assert.equal((await offer("", { ended: true })).body.signedOut, undefined);
});

// A copy holds no refresh token (F2): one that was due ran out, said so,
// with no renewal to drop; the newest copy is kept; one offered already due
// opens no browser and is said to have run out
test("a copy with no refresh token: due, it ran out and is said so; the newest is kept; one offered already due opens nothing", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "vibegarden-due-")), was = process.env.VIBEGARDEN_SESSIONS;
  process.env.VIBEGARDEN_SESSIONS = dir;
  t.after(async () => { if (was === undefined) delete process.env.VIBEGARDEN_SESSIONS; else process.env.VIBEGARDEN_SESSIONS = was; await rm(dir, { recursive: true, force: true }); });
  // The log: a page it didn't get into once it was due
  const said = [], follow = followSaved({ say: (...row) => said.push(row), note() {} });
  const pictures = (entries) => new Map(entries.map((p) => [pictureKey(p.role, p.path), p]));
  const g = { roles: [role("guest"), role("member", { signin: "out", borrowed: true })], nodes: [] };
  follow(g, pictures([{ role: "guest", path: "/home", status: "redirected", landed: "/login" }, { role: "member", path: "/home", status: "redirected", landed: "/login", expired: true }]));
  assert.deepEqual(said[0].slice(0, 4), ["member", "browser", "no", "ran out"]);
  assert.match(said[0][4], /^its session ran out; /);
  assert.equal(reasonFor({ state: said[0][2], outcome: said[0][3], why: said[0][4] }), "ran-out");
  // A page taken once the copy was due is no page got into, whatever it
  // showed, and is taken again with a newer one
  const gx = { roles: [role("guest"), role("member")], nodes: [] };
  signinOf(gx, pictures([{ role: "guest", path: "/home", status: "redirected", landed: "/login" }, { role: "member", path: "/home", status: "captured", expired: true }]), new Set(["member"]), new Set(["member"]));
  assert.equal(gx.roles[1].signin, "out");
  assert.equal(notInWith({ status: "captured", expired: true }), true);

  const member = role("member", { signin: "none" }), roles = [role("guest"), member], log = createSigninLog(), repo = join(dir, "code", "app"), opened = [];
  const take = createTake({ repo, log, opens: async (state) => { opened.push(state); return true; }, garden: { graph: { roles }, state: { scan: { roles } }, borrowAim: () => ({ who: "member", paths: ["/home"] }), appAddress: async () => "http://localhost:5173", signedIn: async () => {} } });
  const session = (ends, token) => JSON.stringify({ access_token: token, refresh_token: "r3fr3sh", expires_at: Math.floor(ends / 1000), user: { id: "u1" } });
  const offer = (storage) => take.respond({ method: "POST", action: "take", origin: "http://localhost:5173", header: (name) => ({ [TAKE_HEADER]: take.token, "content-type": "application/json" })[name], text: JSON.stringify({ storage, seen: [] }) });
  const now = Date.now();
  // Already due: no browser opened, said ran out, and not again
  const due = await offer({ "sb-a-auth-token": session(now + 30_000, "t0") });
  assert.deepEqual(due.body, { ok: true, took: false, who: "member", ranOut: true });
  assert.equal(opened.length, 0);
  assert.deepEqual([log.view().tries.at(-1).outcome, log.view().tries.at(-1).reason], ["ran out", "ran-out"]);
  await offer({ "sb-a-auth-token": session(now + 30_000, "t0") });
  assert.equal(log.view().tries.length, 1, "said once");
  // A live one: kept, with no refresh token
  assert.equal((await offer({ "sb-a-auth-token": session(now + 600_000, "t2") })).body.took, true);
  Object.assign(member, { signin: "ok", borrowed: true });
  const saved = JSON.parse((await import("node:fs")).readFileSync(join(dir, "app", "member.json"), "utf8"));
  assert.doesNotMatch(JSON.stringify(saved), /r3fr3sh/);
  // An older one after it (another tab, not yet renewed): the newest stays
  const older = await offer({ "sb-a-auth-token": session(now + 300_000, "t1") });
  assert.deepEqual(older.body, { ok: true, took: true, who: "member", same: true });
  assert.equal(opened.length, 1, "nothing opened for it");
  // A newer one: judged, and kept in its place
  assert.equal((await offer({ "sb-a-auth-token": session(now + 900_000, "t3") })).body.took, true);
  assert.equal(opened.length, 2);
  assert.match((await import("node:fs")).readFileSync(join(dir, "app", "member.json"), "utf8"), /t3/);
});

test("the sign-in logs' report reads its reasons from the list, and a dev sign-in's have theirs", async () => {
  const { reasonOf } = await import("../scripts/signin-report.mjs");
  for (const name of REASON_NAMES) assert.equal(reasonOf({ reason: name, outcome: "got in" }), name);
  assert.equal(reasonOf({ reason: "not-a-reason", outcome: "got in" }), "got in");
  assert.equal(reasonFor({ state: "no", outcome: "didn't get in", why: "opening /dev/sign-in left nothing for the app" }), "no-session-here");
  assert.equal(reasonFor({ state: "no", outcome: "didn't get in", why: "/dev/sign-in answered 404" }), "not-found");
  assert.equal(reasonFor({ state: "no", outcome: "didn't get in", why: "/dev/sign-in answered 500" }), "app-error");
  assert.equal(reasonFor({ state: "in", outcome: "got in", why: "opened /home" }), "in");
});

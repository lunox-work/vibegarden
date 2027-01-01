// The changes compared before anybody opens them
// (src/visual-history.mjs): which are picked, when it waits, that it
// is the same each time, and what it says of each. How it ends is
// test/change-deadline.test.mjs. A comparison made as it is
// opened, and what a version can't do, are test/change-versions.test.mjs
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { scanRepository } from "../src/scan.mjs";
import { FIRST_PAGES, addressesIn, createVisualHistory, journeysAhead, journeysIn } from "../src/visual-history.mjs";
import { PERSON_ALONE } from "../src/change-demo.mjs";
import { main, onTop, pagesFor, site } from "./fixtures/change-site.mjs";
import { tempFolder } from "./fixtures/folder.mjs";
import { createWorkLog } from "../src/work-log.mjs";

// Ids and figures that come out otherwise each time, as a framework's own do,
// a slide that may or may not have come round, and a shape that never rests
const restless = (heading) => `const id = ":r" + Math.floor(performance.timeOrigin % 1e6).toString(36) + ":";
document.body.innerHTML = '<label for="' + id + '">${heading}</label><input id="' + id + '"><p>' + Math.random() + " " + Date.now() + '</p><i>Slide 1</i>';
setInterval(() => { document.querySelector("i").textContent += "+"; }, 1000);
const blob = document.body.appendChild(document.createElement("b"));
blob.style.color = "red";
(function pulse(now) { blob.style.transform = "scale(" + (1 + Math.sin(now / 500) / 5) + ")"; requestAnimationFrame(pulse); })(0);
`;
async function filesOf(dir) {
  const all = {};
  for (const entry of await readdir(dir, { recursive: true, withFileTypes: true })) if (entry.isFile()) {
    const file = join(entry.parentPath, entry.name);
    all[file.slice(dir.length + 1)] = (await readFile(file)).toString("base64");
  }
  return all;
}

// A page as the tree has it once the journey's pictures are in: opened, sent
// elsewhere, or never opened
const seen = (role, path, url = path) => ({ type: "page", role, path, status: "observed", reason: null, evidence: [{ kind: "browser", url: `http://localhost:5173${url}` }] });
const sent = (role, path, to) => ({ type: "page", role, path, status: "blocked", reason: `Went to ${to} instead`, evidence: [] });
const unseen = (role, path) => ({ type: "page", role, path, status: "source-only", reason: null, evidence: [] });
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
// The versions opened, in turn: the Dev panel's rows
const versionsOpened = (log) => log.view().rows.filter((r) => /^version /.test(r.label)).sort((a, b) => a.start - b.start).map((r) => r.label.slice(8, 16));

test("the newest changes are compared before they are opened, the same each time, and a later garden starts from what was kept", async (t) => {
  const { repo, entry } = await site(t, { "src/main.js": restless("Old") }, { "src/main.js": restless("New") });
  const said = [];
  const graph = { roles: [{ name: "guest" }, { name: "member" }], nodes: ["guest", "member"].flatMap((role) => pagesFor(role, "/", "/account", "/orders")) };
  const log = createWorkLog();
  const garden = (out) => {
    const api = createVisualHistory({ repo, out, log, history: async () => ({ changes: [entry] }), push: () => said.push(structuredClone(api.comparisons)) });
    t.after(() => api.close());
    return api;
  };
  const outs = [await tempFolder(t, "ahead-a", {}), await tempFolder(t, "ahead-b", {})];
  for (const out of outs) {
    const api = garden(out);
    await api.prefetch({ graph, changes: [entry], role: "guest", full: true });
    assert.equal(api.comparisons.going, false);
    // Each version's own copy gone; a warm one runs until the garden closes
    assert.deepEqual((await readdir(join(out, "worktrees"))).filter((name) => !name.startsWith("warm-")), []);
    assert.ok(!existsSync(join(out, "compare", "index.lock")), "the lock is given back");
  }
  // The Dev panel hears of it, each version with its pages, and every row ended
  const { rows, status } = log.view();
  assert.equal(status, "The changes shown are compared. Any other is compared when it is opened.");
  assert.ok(rows.length && rows.every((r) => r.end !== null));
  // Visitor's journey alone: the other's pages are compared as they are opened
  assert.deepEqual(said.at(-1).pages, { c: { guest: { "/": "ready", "/account": "ready", "/orders": "ready" } } });
  assert.deepEqual(said.at(-1).why, {});
  assert.deepEqual(said.at(-1).prefetch, { c: { state: "done", why: null } }, "and how the change came out");
  assert.equal(said.at(-1).whole, undefined);
  // And what changed, once for the pages that say the same
  assert.deepEqual(said.at(-1).words.c.lines, [{ name: "Page", text: "“Old” → “New”" }]);
  assert.deepEqual(said.at(-1).words.c.at.guest["/orders"], [0]);
  assert.deepEqual(said[0], { going: true, pages: {}, why: {}, planned: ["c"], words: {}, rules: {} }, "nothing is ready before it is kept and outlined");
  assert.equal(said.at(-1).going, false);
  const [first, second] = await Promise.all(outs.map((out) => filesOf(join(out, "compare"))));
  assert.equal(Object.keys(first).filter((f) => f.startsWith("captures/")).length, 6);
  assert.deepEqual(Object.keys(second).sort(), Object.keys(first).sort());
  assert.deepEqual(second, first);

  // Nothing is left to take, so it opens with no version started
  const later = garden(outs[0]), asked = Date.now();
  const { body } = await later.compare({ header: later.token, search: new URLSearchParams({ id: "c", path: "/orders", role: "guest" }), graph });
  assert.ok(Date.now() - asked < 1000, "opened from what was kept");
  assert.match(body.before.html, /Old<\/label>/);
  assert.match(body.after.html, /New<\/label>/);
  // For the one page to turn into the other: a picture of each, and where each part went
  const { status: turned, body: turn } = await later.compare({ header: later.token, search: new URLSearchParams({ id: "c", path: "/orders", role: "guest", moving: "1" }), graph });
  assert.equal(turned, 200);
  assert.deepEqual(turn.pictures.map((src) => src.slice(0, 22)), ["data:image/png;base64,", "data:image/png;base64,"]);
  assert.ok(turn.moves.length && turn.moves.every(({ from, to, p }, i) => from.length === 4 && to.length === 4 && p < i));
  assert.match(body.after.html, /<i [^>]*>Slide 1<\/i>/);
  assert.doesNotMatch(body.after.html, /[^-]transform:matrix/, "the shape is laid at rest");
  assert.ok(body.boxes.length);
  // And one opened is said to every open page as well
  assert.deepEqual(later.comparisons.pages, { c: { guest: { "/orders": "ready" } } });
});

test("a prompt listed before its first edit is compared once it has one, and again when it has more", async (t) => {
  const { repo, entry } = await site(t, { "src/main.js": main("Old", false) }, { "src/main.js": main("New", false) });
  const out = await tempFolder(t, "ahead-typed", {}), graph = { roles: [{ name: "guest" }], nodes: pagesFor("guest", "/", "/orders") };
  let changes = [{ ...entry, id: "p", kind: "prompt", recipe: null, files: [], byPage: {} }];
  const api = createVisualHistory({ repo, out, history: async () => ({ changes }) });
  t.after(() => api.close());
  const look = async (more) => { changes = [{ ...changes[0], ...more }]; await api.prefetch({ graph, changes, role: "guest", full: true }); };
  // Typed, and nothing edited yet
  await look({});
  assert.deepEqual([api.comparisons.pages.p, api.comparisons.planned], [undefined, undefined]);
  await look({ recipe: entry.recipe, files: entry.files, byPage: { "/": [] } });
  assert.deepEqual(Object.keys(api.comparisons.pages.p.guest), ["/"]);
  const first = api.comparisons.pages.p.guest["/"];
  // Nothing new in it: not looked at again. With no edit left, what was said of it goes
  await look({});
  assert.equal(api.comparisons.pages.p.guest["/"], first);
  await look({ recipe: { base: entry.recipe.commit, before: {}, files: {} }, byPage: { "/": [], "/orders": [] } });
  assert.deepEqual(api.comparisons.pages.p.guest, { "/": "same", "/orders": "same" });
});

test("what is asked for is compared: those with a version to open, a prompt's only from the whole history, in every journey asked for, each change looked at once", async (t) => {
  const { repo, entry } = await site(t, { "src/main.js": main("Old", false) }, { "src/main.js": main("New", false) });
  const out = await tempFolder(t, "ahead-picked", {}), said = [];
  const commits = Array.from({ length: 7 }, (_, i) => ({ ...entry, id: `c${i}`, byPage: { "/": [] } }));
  // A prompt's change, the same files before and after; one on a page no journey has; one on a signed-in user's alone
  const prompt = { ...entry, id: "prompt", recipe: { base: entry.recipe.commit, before: {}, files: {} }, byPage: { "/": [] } };
  const nowhere = { ...entry, id: "nowhere", byPage: { "/nowhere": [], "src/app.css": [] } }, theirs = { ...entry, id: "theirs", byPage: { "/account": [] } };
  const changes = [prompt, nowhere, theirs, ...commits];
  const graph = { roles: [{ name: "guest" }, { name: "member" }], nodes: [...pagesFor("guest", "/"), ...pagesFor("member", "/", "/account")] };
  let leafed = false;
  const api = createVisualHistory({ repo, out, history: async () => ({ changes }), ready: () => leafed, push: () => said.push(structuredClone(api.comparisons)) });
  t.after(() => api.close());
  const ids = () => Object.keys(api.comparisons.pages).sort();
  // Visitor's pictures aren't in: nothing at all
  await api.prefetch({ graph, changes, role: "guest", full: false });
  assert.deepEqual([ids(), said, existsSync(join(out, "compare"))], [[], [], false]);
  leafed = true;
  await api.prefetch({ graph, changes, role: "guest", full: false });
  assert.deepEqual(ids(), ["c0", "c1", "c2", "c3", "c4", "c5", "c6"]);
  assert.deepEqual([said.some((now) => now.going), said.at(-1).going, api.comparisons.going], [true, false, false]);
  // The list waits on the prompt's until the whole history is in
  assert.deepEqual(api.comparisons.planned, ["prompt"]);
  assert.deepEqual(said[0].planned, changes.map((c) => c.id), "they are on their way from the first word");
  // The whole history is in: its prompt, and none of the others again
  await api.prefetch({ graph, changes, role: "guest", full: true });
  assert.deepEqual(ids(), ["c0", "c1", "c2", "c3", "c4", "c5", "c6", "prompt"]);
  assert.equal(api.comparisons.pages.prompt.guest["/"], "same");
  assert.equal(api.comparisons.planned, undefined, "nothing left on its way");
  // A journey the tree doesn't have: the first in order
  const later = { ...commits[0], id: "later" };
  await api.prefetch({ graph, changes: [later, nowhere, theirs], role: "admin", full: true });
  assert.deepEqual(Object.keys(api.comparisons.pages.later), ["guest"]);
  // Every journey asked for, Visitor's first
  const both = { ...theirs, id: "both", byPage: { "/": [], "/account": [] } };
  await api.prefetch({ graph, changes: [both], role: "guest", roles: ["guest", "member"], full: true });
  assert.deepEqual(Object.keys(api.comparisons.pages.both), ["guest", "member"]);
  assert.deepEqual(Object.keys(api.comparisons.pages.both.member).sort(), ["/", "/account"]);
  // A garden that takes no pictures compares nothing beforehand: nothing is on its way
  const none = createVisualHistory({ repo, out: await tempFolder(t, "ahead-by-hand", {}), history: async () => ({ changes }) });
  t.after(() => none.close());
  none.plan(changes.map((c) => c.id));
  assert.deepEqual(none.comparisons.planned, changes.map((c) => c.id));
  none.onlyAsOpened();
  none.plan(changes.map((c) => c.id));
  assert.deepEqual([none.comparisons.planned, none.comparisons.asOpened], [undefined, true]);
});

test("a change is asked for by name: it alone is compared, in every journey, and whoever waits hears when it has been looked at and whether it came to nothing", async (t) => {
  const { repo, entry } = await site(t, { "src/main.js": main("Old", false) }, { "src/main.js": main("New", false) });
  const paths = ["/", "/a", "/b", "/c", "/d", "/e"], at = (...some) => Object.fromEntries(some.map((path) => [path, []]));
  const shown = { ...entry, byPage: at(...paths) }, other = { ...entry, id: "other", byPage: at("/") };
  // The same files before and after
  const still = { ...entry, id: "still", kind: "prompt", recipe: { base: entry.recipe.commit, before: {}, files: {} }, byPage: at("/") };
  const nothing = { ...entry, id: "nothing", recipe: { commit: entry.recipe.commit, parent: entry.recipe.commit }, byPage: at("/") };
  const changes = [shown, other, still, nothing], graph = { roles: [{ name: "guest" }, { name: "member" }], nodes: [...pagesFor("guest", ...paths), ...pagesFor("member", ...paths)] };
  const api = createVisualHistory({ repo, out: await tempFolder(t, "ahead-named", {}), history: async () => ({ changes }) });
  t.after(() => api.close());
  assert.equal(await api.looked("c"), false, "nothing asked: nothing to wait for");
  api.prefetch({ graph, changes, ids: ["c"], roles: ["guest", "member"], full: true });
  assert.equal(await api.looked("c"), true);
  assert.deepEqual(Object.keys(api.comparisons.pages), ["c"], "no other change");
  assert.deepEqual(Object.keys(api.comparisons.pages.c.guest).sort(), paths);
  assert.equal(Object.keys(api.comparisons.pages.c.member).length, paths.length);
  assert.equal(paths.length, FIRST_PAGES + 2);
  assert.equal(api.comparisons.later?.c, undefined, "two over the first few: all at once");
  assert.equal(api.alike(shown), false);
  assert.equal(api.alike(nothing), false, "not looked at yet: nothing is said of it");
  await api.prefetch({ graph, changes, ids: ["still", "nothing"], full: true });
  assert.deepEqual([api.comparisons.pages.nothing.guest["/"], api.alike(nothing)], ["same", true]);
  assert.equal(api.alike(still), false, "a prompt is somebody's words: it keeps its place");
  assert.ok(!("other" in api.comparisons.pages));
});

test("a page no way in opened is no page that looks the same: the change keeps its place, and the page its button", async (t) => {
  const app = (word) => `if (location.pathname !== "/login") location.replace("/login"); else document.body.innerHTML = "<form><h1>Sign in</h1><input type=password></form>"; const v = "${word}";`;
  const { repo, entry } = await site(t, { "src/main.js": app("Old") }, { "src/main.js": app("New") });
  const change = { ...entry, byPage: { "/account": { files: [] } } }, graph = { roles: [{ name: "member", kind: "account" }], nodes: pagesFor("member", "/account") };
  // Every way is tried on the version while it runs, however many there are
  const api = createVisualHistory({ repo, out: await tempFolder(t, "ahead-shut", {}), ways: () => ["samples", "answers", "samples inside", "inside"], history: async () => ({ changes: [change] }) });
  t.after(() => api.close());
  await api.prefetch({ graph, changes: [change], ids: ["c"], role: "member", full: true });
  assert.equal(api.alike(change), false);
  assert.deepEqual(api.comparisons.pages, { c: { member: { "/account": "signin" } } }, "a button still, which says a sign-in may open it");
});

test("before the journeys' pictures are in, a page with no address yet waits for them, and the change is looked at again then", async (t) => {
  const { repo, entry } = await site(t, { "src/main.js": main("Old", false) }, { "src/main.js": main("New", false) });
  const change = { ...entry, byPage: { "/": [], "/items/:id": [] } }, graph = (item) => ({ roles: [{ name: "guest" }], nodes: [seen("guest", "/"), item] });
  const api = createVisualHistory({ repo, out: await tempFolder(t, "ahead-early", {}), history: async () => ({ changes: [change] }) });
  t.after(() => api.close());
  api.prefetch({ graph: graph(unseen("guest", "/items/:id")), changes: [change], ids: ["c"], full: true, early: true });
  assert.equal(await api.looked("c"), false, "not all of it");
  assert.deepEqual(api.comparisons.pages, { c: { guest: { "/": "ready" } } }, "what can be opened is, and nothing is said of the other");
  assert.deepEqual(api.comparisons.planned, ["c"], "still on its way");
  api.prefetch({ graph: graph(seen("guest", "/items/:id", "/items/1")), changes: [change], ids: ["c"], full: true });
  assert.equal(await api.looked("c"), true);
  assert.deepEqual(api.comparisons.pages, { c: { guest: { "/": "ready", "/items/:id": "ready" } } });
  assert.equal(api.comparisons.planned, undefined);
});

test("among the changes asked for, versions are opened each once, the likeliest change's two sides first, then by the history, newest first; a change to tests or tooling alone is never started", async (t) => {
  const { repo, entry } = await site(t, { "src/main.js": main("Old", false) }, { "src/main.js": main("New", false) });
  // Newest first: a chore, a feature, then the site's own change (a fix)
  const [chore, feat, fix] = onTop(repo, entry, [{ "src/main.js": main("Newer", false) }, { "src/main.js": main("Newest", false) }]);
  const page = { byPage: { "/": [] }, files: [{ path: "src/main.js", added: 1, removed: 1 }] };
  Object.assign(chore, page, { subject: "chore: tidy imports" });
  Object.assign(feat, page, { subject: "feat: price badge" });
  Object.assign(fix, page, { subject: "fix: the total" });
  const tests = { ...entry, byPage: { "/": [] }, id: "tests", subject: "add tests", files: [{ path: "src/__tests__/main.test.js", added: 9, removed: 0 }, { path: "knip.config.ts", added: 1, removed: 0 }] };
  const changes = [chore, tests, feat, fix];
  const log = createWorkLog(), api = createVisualHistory({ repo, out: await tempFolder(t, "likely", {}), log, history: async () => ({ changes }) });
  t.after(() => api.close());
  await api.prefetch({ graph: { roles: [{ name: "guest" }], nodes: pagesFor("guest", "/") }, changes, role: "guest", full: true });
  // Four versions for three changes, each opened once: the feature's after
  // and before, the fix's before, then the chore's after
  const [after, featAfter, fixAfter] = [chore, feat, fix].map((c) => c.recipe.commit.slice(0, 8));
  const oldest = execFileSync("git", ["-C", repo, "rev-parse", `${fix.recipe.commit}^`], { encoding: "utf8" }).trim().slice(0, 8);
  assert.deepEqual(versionsOpened(log), [featAfter, fixAfter, oldest, after]);
  assert.deepEqual(Object.keys(api.comparisons.pages).sort(), ["c", "c1", "c2"]);
  assert.ok([chore, feat, fix].every((c) => api.comparisons.pages[c.id].guest["/"] === "ready"));
  assert.equal(api.comparisons.prefetch?.tests, undefined, "no version started");
  assert.equal(api.comparisons.planned, undefined);
});

test("a journey that opens pages as a visitor does is compared as Visitor: only its own pages ahead, and as itself once it has a sign-in", async (t) => {
  const { repo, entry } = await site(t, { "src/main.js": main("Old", false) }, { "src/main.js": main("New", false) });
  const change = { ...entry, byPage: { "/": [], "/account": [] } };
  const member = { name: "member", kind: "account", signin: "none", demo: { state: "stuck" } };
  const graph = (more) => ({ roles: [{ name: "guest", kind: "account" }, { ...member, ...more }], nodes: [...pagesFor("guest", "/"), ...pagesFor("member", "/", "/account")] });
  const api = createVisualHistory({ repo, out: await tempFolder(t, "as-visitor", {}), history: async () => ({ changes: [change] }) });
  t.after(() => api.close());
  await api.prefetch({ graph: graph(), changes: [change], role: "guest", roles: ["guest", "member"], full: true });
  assert.deepEqual(api.comparisons.asVisitor, ["member"]);
  assert.deepEqual(Object.keys(api.comparisons.pages.c.guest), ["/"]);
  assert.deepEqual(Object.keys(api.comparisons.pages.c.member), ["/account"], "Visitor's page once, as Visitor");
  // A sign-in saved: Member is compared as itself
  await api.prefetch({ graph: graph({ signin: "saved" }), changes: [change], role: "guest", roles: ["guest", "member"], full: true });
  assert.equal(api.comparisons.asVisitor, undefined);
  assert.deepEqual(Object.keys(api.comparisons.pages.c.member).sort(), ["/", "/account"]);
});

test("every journey is compared beforehand; a signed-in one runs in a copy of the app only once the person asked a copy for it, and is looked at again then", async (t) => {
  const { repo, entry } = await site(t, { "src/main.js": main("Old", false) }, { "src/main.js": main("New", false) });
  const out = await tempFolder(t, "ahead-signed-in", {});
  // Member's /account opened with a demo login (pending, with its sketch)
  const sketched = (path) => ({ type: "page", role: "member", path, status: "pending", reason: null, evidence: [], sketch: { screenshot: "shots/s.jpg", at: "2026-01-01T00:00:00.000Z" } });
  const graph = { roles: [{ name: "owner", kind: "context" }, { name: "member" }, { name: "guest" }], nodes: [...pagesFor("guest", "/"), sketched("/account")] };
  assert.deepEqual(journeysAhead(graph), ["guest", "member", "owner"], "every journey, Visitor's first");
  const mine = { ...entry, id: "mine", byPage: { "/account": [] } };
  const lines = [], error = console.error, was = process.env.VIBEGARDEN_DEBUG;
  process.env.VIBEGARDEN_DEBUG = "1";
  console.error = (...values) => lines.push(values.join(" "));
  t.after(() => { console.error = error; if (was === undefined) delete process.env.VIBEGARDEN_DEBUG; else process.env.VIBEGARDEN_DEBUG = was; });
  let copies = [];
  const api = createVisualHistory({ repo, out, history: async () => ({ changes: [mine] }), ways: () => [], copiesAhead: () => copies });
  t.after(() => api.close());
  const asMember = () => lines.filter((line) => /prefetch: mine .* as member: 1 page/.test(line)).length;
  await api.prefetch({ graph, changes: [mine], role: "guest", roles: journeysAhead(graph), full: true });
  assert.deepEqual(Object.keys(api.comparisons.pages.mine), ["member"], "compared beforehand with no copy asked for");
  assert.deepEqual(api.comparisons.prefetch, { mine: { state: "done", why: null } });
  assert.equal(asMember(), 1);
  // The same again: nothing new to look at
  await api.prefetch({ graph, changes: [mine], role: "guest", roles: journeysAhead(graph), full: true });
  assert.equal(asMember(), 1);
  // A copy asked for Member: its pages are looked at again, as they may open in one
  copies = ["member"];
  await api.prefetch({ graph, changes: [mine], role: "guest", roles: journeysAhead(graph), full: true });
  assert.equal(asMember(), 2);
  assert.deepEqual(api.comparisons.prefetch, { mine: { state: "done", why: null } });
  // Shown with a demo login so far, and now the person signed in: once more, with that
  const signed = (signin) => ({ ...graph, roles: graph.roles.map((r) => (r.name === "member" ? { ...r, signin } : r)) });
  assert.notDeepEqual(journeysIn(signed("ok")), journeysIn(signed("demo")), "the host asks again");
  await api.prefetch({ graph: signed("demo"), changes: [mine], role: "guest", roles: journeysAhead(graph), full: true });
  assert.equal(asMember(), 2);
  for (let i = 0; i < 2; i++) await api.prefetch({ graph: signed("ok"), changes: [mine], role: "guest", roles: journeysAhead(graph), full: true });
  assert.equal(asMember(), 3);
});

test("a page a demo login is stopped at is opened with the person's sign-in while its version runs: each version started once", async (t) => {
  // Only a real sign-in opens it: the app reads its session itself
  const app = (heading) => `const who = localStorage.getItem("k7");
if (location.pathname !== "/login" && !who) location.replace("/login");
else document.body.innerHTML = location.pathname === "/login" ? '<input type="password">' : "<h1>${heading}</h1><p>" + who + "</p>";
`;
  const { repo, entry } = await site(t, { "src/main.js": app("Old") }, { "src/main.js": app("New") });
  const change = { ...entry, byPage: { "/account": ["src/main.js"] } };
  const lines = [], error = console.error, was = process.env.VIBEGARDEN_DEBUG;
  process.env.VIBEGARDEN_DEBUG = "1";
  console.error = (...values) => lines.push(values.join(" "));
  t.after(() => { console.error = error; if (was === undefined) delete process.env.VIBEGARDEN_DEBUG; else process.env.VIBEGARDEN_DEBUG = was; });
  const graph = { roles: [{ name: "guest" }, { name: "member", signin: "ok" }], nodes: [{ type: "page", role: "member", path: "/account", status: "observed", reason: null, evidence: [] }] };
  const api = createVisualHistory({ repo, out: await tempFolder(t, "ahead-held", {}), history: async () => ({ changes: [change] }), signin: async (who) => (who === "member" ? { cookies: [], storage: [{ name: "k7", value: "Sam" }] } : null) });
  t.after(() => api.close());
  await api.prefetch({ graph, changes: [change], role: "member", roles: ["member"], full: true });
  assert.deepEqual(api.comparisons.pages.c, { member: { "/account": "ready" } });
  assert.equal(lines.filter((line) => /compare: visited /.test(line)).length, 2, "before once and after once");
  // Where no demo login can get in, none is tried: the sign-in's time is its own
  const kept = await tempFolder(t, "ahead-alone", {});
  const alone = createVisualHistory({ repo, out: kept, history: async () => ({ changes: [change] }), signin: async () => ({ cookies: [], storage: [{ name: "k7", value: "Sam" }] }), ways: (who, path, { held }) => (held ? [PERSON_ALONE] : ["answers"]) });
  t.after(() => alone.close());
  await alone.prefetch({ graph, changes: [change], role: "member", roles: ["member"], full: true });
  assert.deepEqual(alone.comparisons.pages.c, { member: { "/account": "ready" } });
  const captures = join(kept, "compare", "captures"), taken = await Promise.all((await readdir(captures)).map(async (name) => JSON.parse(await readFile(join(captures, name), "utf8")).as));
  assert.deepEqual(taken, ["signin", "signin"]);
});

test("another person's sign-in has a before and after of its own, never one side seen as each", async (t) => {
  const app = (heading) => `const s = localStorage.getItem("sb-x-auth-token"), who = s && JSON.parse(atob(JSON.parse(s).access_token.split(".")[1])).sub;
if (location.pathname !== "/login" && !who) location.replace("/login");
else document.body.innerHTML = location.pathname === "/login" ? '<input type="password">' : "<h1>${heading}</h1><p>Hello " + who + "</p>";
`;
  const { repo, entry } = await site(t, { "src/main.js": app("Old") }, { "src/main.js": app("New") });
  const change = { ...entry, byPage: { "/account": ["src/main.js"] } }, graph = (turn) => ({ roles: [{ name: "guest" }, { name: "member", signin: "ok", ...(turn ? { turn } : {}) }], nodes: [{ type: "page", role: "member", path: "/account", status: "observed", reason: null, evidence: [] }] });
  let who = "ana";
  const signin = async () => ({ cookies: [], storage: [{ name: "sb-x-auth-token", value: JSON.stringify({ access_token: `e30.${Buffer.from(JSON.stringify({ sub: who })).toString("base64")}.x` }) }] });
  assert.notDeepEqual(journeysIn(graph(0)), journeysIn(graph(1)), "the host asks again");
  const out = await tempFolder(t, "ahead-people", {}), api = createVisualHistory({ repo, out, history: async () => ({ changes: [change] }), signin, ways: (_, path, { held }) => (held ? [PERSON_ALONE] : ["answers"]) });
  t.after(() => api.close());
  const seen = async () => { const { body } = await api.compare({ header: api.token, search: new URLSearchParams({ id: "c", path: "/account", role: "member" }), graph: graph(0) }); return [body.before.html, body.after.html].map((html) => /Hello (\w+)/.exec(html)?.[1]); };
  await api.prefetch({ graph: graph(0), changes: [change], role: "member", roles: ["member"], full: true });
  assert.deepEqual(await seen(), ["ana", "ana"]);
  who = "ben";
  await api.prefetch({ graph: graph(1), changes: [change], role: "member", roles: ["member"], full: true });
  assert.deepEqual(await seen(), ["ben", "ben"]);
});

test("so it is where only the app can say whose a sign-in is: a session in a cookie nothing else can read", async (t) => {
  const app = (heading) => `const who = /better-auth.session_token=(\\w+)/.exec(document.cookie)?.[1];
if (location.pathname !== "/login" && !who) location.replace("/login");
else document.body.innerHTML = location.pathname === "/login" ? '<input type="password">' : "<h1>${heading}</h1><p>Hello " + who + "</p>";
`;
  const { repo, entry } = await site(t, { "src/main.js": app("Old") }, { "src/main.js": app("New") });
  const change = { ...entry, byPage: { "/account": ["src/main.js"] } }, graph = (turn) => ({ roles: [{ name: "guest" }, { name: "member", signin: "ok", ...(turn ? { turn } : {}) }], nodes: [{ type: "page", role: "member", path: "/account", status: "observed", reason: null, evidence: [] }] });
  let who = "ana";
  const signin = async () => ({ cookies: [{ name: "better-auth.session_token", value: who, domain: "127.0.0.1", path: "/", expires: -1, httpOnly: false, secure: false, sameSite: "Lax" }], storage: [], account: `print of ${who}` });
  const out = await tempFolder(t, "ahead-cookie-people", {}), api = createVisualHistory({ repo, out, history: async () => ({ changes: [change] }), signin, ways: (_, path, { held }) => (held ? [PERSON_ALONE] : ["answers"]) });
  t.after(() => api.close());
  const seen = async () => { const { body } = await api.compare({ header: api.token, search: new URLSearchParams({ id: "c", path: "/account", role: "member" }), graph: graph(0) }); return [body.before.html, body.after.html].map((html) => /Hello (\w+)/.exec(html)?.[1]); };
  await api.prefetch({ graph: graph(0), changes: [change], role: "member", roles: ["member"], full: true });
  assert.deepEqual(await seen(), ["ana", "ana"]);
  who = "ben";
  await api.prefetch({ graph: graph(1), changes: [change], role: "member", roles: ["member"], full: true });
  assert.deepEqual(await seen(), ["ben", "ben"]);
});

test("a page at a pattern has its change looked at again once some journey has an address for it", async (t) => {
  const { repo, entry } = await site(t, { "src/main.js": main("Old", false) }, { "src/main.js": main("New", false) });
  const change = { ...entry, byPage: { "/tools/:id": ["src/main.js"] } };
  const page = (more) => ({ type: "page", role: "guest", path: "/tools/:id", status: "source-only", reason: null, evidence: [], ...more });
  const before = { roles: [{ name: "guest" }], nodes: [...pagesFor("guest", "/"), page()] };
  const after = { ...before, nodes: [...pagesFor("guest", "/"), page({ status: "observed", evidence: [{ kind: "browser", url: "http://localhost:5210/tools/1", screenshot: "shots/s.jpg" }] })] };
  assert.deepEqual([addressesIn(before), addressesIn(after)], [[], ["/tools/:id"]], "the host asks again");
  const api = createVisualHistory({ repo, out: await tempFolder(t, "ahead-address", {}), history: async () => ({ changes: [change] }) });
  t.after(() => api.close());
  await api.prefetch({ graph: before, changes: [change], role: "guest", full: true });
  assert.deepEqual(api.comparisons.pages.c, { guest: { "/tools/:id": "none" } });
  await api.prefetch({ graph: after, changes: [change], role: "guest", full: true });
  assert.deepEqual(api.comparisons.pages.c, { guest: { "/tools/:id": "ready" } });
});

test("a change's pages are compared the likeliest first, and the rest after the first few: every one is kept before it is opened", async (t) => {
  const { repo, entry } = await site(t, { "src/main.js": main("Old", false) }, { "src/main.js": main("New", false) });
  const paths = ["/", "/a", "/b", "/c", "/d", "/e", "/f"];
  // "/e" has a file of the change's: first
  const change = { ...entry, byPage: Object.fromEntries(paths.map((path) => [path, { files: path === "/e" ? ["src/main.js"] : [] }])) };
  const graph = { roles: [{ name: "guest" }], nodes: pagesFor("guest", ...paths) };
  const api = createVisualHistory({ repo, out: await tempFolder(t, "ahead-later", {}), history: async () => ({ changes: [change] }) });
  t.after(() => api.close());
  await api.prefetch({ graph, changes: [change], role: "guest", full: true });
  assert.equal(FIRST_PAGES, 4);
  assert.deepEqual(api.comparisons.pages, { c: { guest: Object.fromEntries(paths.map((path) => [path, "ready"])) } }, "every page, the rest after the first few");
  assert.equal(api.comparisons.later, undefined);
  assert.deepEqual(api.comparisons.prefetch, { c: { state: "done", why: null } });
  // Opened, it is the one kept
  const { body } = await api.compare({ header: api.token, search: new URLSearchParams({ id: "c", path: "/c", role: "guest" }), graph });
  assert.match(body.after.html, /New/);
  assert.equal(api.comparisons.pages.c.guest["/c"], "ready");
});

test("where none of a change's first few pages opens, the rest are left for when somebody opens them", async (t) => {
  // As a dev server's own error page says it
  const broken = (word) => `const at = document.body.appendChild(document.createElement("vite-error-overlay")).attachShadow({ mode: "open" }); at.innerHTML = "<pre class=message>No such file: ${word}</pre>";`;
  const { repo, entry } = await site(t, { "src/main.js": broken("a.svg") }, { "src/main.js": broken("b.svg") });
  const paths = ["/", "/a", "/b", "/c", "/d", "/e", "/f"], change = { ...entry, byPage: Object.fromEntries(paths.map((path) => [path, { files: [] }])) };
  const graph = { roles: [{ name: "guest" }], nodes: pagesFor("guest", ...paths) }, log = createWorkLog();
  const api = createVisualHistory({ repo, out: await tempFolder(t, "ahead-broken", {}), log, history: async () => ({ changes: [change] }) });
  t.after(() => api.close());
  await api.prefetch({ graph, changes: [change], role: "guest", full: true });
  assert.deepEqual(api.comparisons.pages, { c: { guest: { "/": "none", "/a": "none", "/b": "none", "/c": "none" } } });
  assert.deepEqual(api.comparisons.later, { c: { guest: ["/d", "/e", "/f"] } });
  assert.equal(api.comparisons.why.c.guest["/"], "This version showed an error from the dev server.");
  const notes = JSON.stringify(log.view());
  assert.match(notes, /No such file: a\.svg/, "what it said is in the work log");
});

test("a commit that only reformats code is never opened, and leaves the list; the one before it is compared", async (t) => {
  const { repo, entry } = await site(t, { "src/main.js": main("Old", false) }, { "src/main.js": main("New", false) });
  // Quotes, semicolons and a comment: what a formatter changes
  const tidied = `// the page\n${main("New", false).replace(/"/g, "'").replace(/;$/gm, "")}`;
  const files = [{ path: "src/main.js", added: 1, removed: 1 }];
  const [tidy, real] = onTop(repo, { ...entry, files, byPage: { "/": [] } }, [{ "src/main.js": tidied }]);
  const graph = { roles: [{ name: "guest" }], nodes: pagesFor("guest", "/") };
  const log = createWorkLog(), api = createVisualHistory({ repo, out: await tempFolder(t, "ahead-format", {}), history: async () => ({ changes: [tidy, real] }), log });
  t.after(() => api.close());
  await api.prefetch({ graph, changes: [tidy, real], role: "guest", full: true });
  assert.deepEqual(Object.keys(api.comparisons.pages), ["c"]);
  assert.equal(api.comparisons.pages.c.guest["/"], "ready");
  assert.equal((api.comparisons.planned ?? []).includes(tidy.id), false);
  // Its versions never started: only the real change's two
  assert.equal(versionsOpened(log).length, 2);
});

test("a branch that only reformatted code is compared once a commit of it does more", async (t) => {
  const { repo, entry } = await site(t, { "src/main.js": main("Old", false) }, { "src/main.js": main("New", false) });
  const files = [{ path: "src/main.js", added: 1, removed: 1 }], tidied = main("New", false).replace(/"/g, "'");
  const [real, tidy] = onTop(repo, { ...entry, files, byPage: { "/": [] } }, [{ "src/main.js": main("More", false) }, { "src/main.js": tidied }].reverse());
  const graph = { roles: [{ name: "guest" }], nodes: pagesFor("guest", "/") }, branch = (recipe) => ({ ...entry, id: "branch:feat", kind: "branch", files, byPage: { "/": [] }, recipe });
  const api = createVisualHistory({ repo, out: await tempFolder(t, "ahead-branch-format", {}), history: async () => ({ changes: [real, tidy] }) });
  t.after(() => api.close());
  await api.prefetch({ graph, changes: [branch(tidy.recipe)], role: "guest", full: true });
  assert.deepEqual(api.comparisons.pages, {}, "nothing but how the code is written");
  await api.prefetch({ graph, changes: [branch({ ...real.recipe, parent: tidy.recipe.parent })], role: "guest", full: true });
  assert.equal(api.comparisons.pages["branch:feat"]?.guest["/"], "ready");
});

test("a commit made while a version of the branch is open: nothing is said of a page it no longer changes", async (t) => {
  const pages = (home, orders) => ({ "src/main.js": `document.body.innerHTML = "<h1>" + (location.pathname === "/orders" ? "${orders}" : "${home}") + "</h1>";` });
  const { repo, entry } = await site(t, pages("Old", "Orders"), pages("Base", "Orders")), files = [{ path: "src/main.js", added: 1, removed: 1 }];
  const [second, first] = onTop(repo, entry, [pages("One", "Orders two"), pages("Two", "Orders")]), parent = first.recipe.parent;
  const branch = (commit, ...paths) => ({ ...entry, id: "branch:feat", kind: "branch", files, byPage: Object.fromEntries(paths.map((path) => [path, []])), recipe: { commit, parent } });
  const was = branch(first.recipe.commit, "/", "/orders"), now = branch(second.recipe.commit, "/"), graph = { roles: [{ name: "guest" }], nodes: pagesFor("guest", "/", "/orders") };
  // The last of its four pictures is in, and nothing is said of them yet
  let kept = 0, again = null;
  const log = createWorkLog(), api = createVisualHistory({ repo, out: await tempFolder(t, "ahead-branch-moves", {}), history: async () => ({ changes: [] }), log: { ...log, count: (name) => { if (name === "pages kept" && ++kept === 4) again = api.prefetch({ graph, changes: [now], role: "guest", full: true }); } } });
  t.after(() => api.close());
  await api.prefetch({ graph, changes: [was], role: "guest", full: true });
  assert.ok(again, "the commit came while it was compared");
  await again;
  assert.deepEqual(api.comparisons.pages, { "branch:feat": { guest: { "/": "ready" } } });
});

test("asked again while it runs, it goes on with the new list after the version in hand", async (t) => {
  const { repo, entry } = await site(t, { "src/main.js": main("Old", false) }, { "src/main.js": main("New", false) });
  const out = await tempFolder(t, "ahead-again", {}), graph = { roles: [{ name: "guest" }], nodes: pagesFor("guest", "/", "/orders") };
  const one = (id, path) => ({ ...entry, id, byPage: { [path]: [] } }), first = [one("a0", "/"), one("a1", "/"), one("a2", "/")], second = [one("b0", "/orders")];
  let again = null;
  const log = createWorkLog(), api = createVisualHistory({ repo, out, history: async () => ({ changes: first }), log: { ...log, count: (name) => { if (name === "pages kept") again ??= api.prefetch({ graph, changes: second, role: "guest", full: true }); } } });
  t.after(() => api.close());
  await api.prefetch({ graph, changes: first, role: "guest", full: true });
  await again;
  // The first list's three share their versions: the one in hand had only
  // one side of theirs, and the new list doesn't have them
  assert.deepEqual(Object.keys(api.comparisons.pages).sort(), ["b0"]);
  assert.equal(api.comparisons.going, false);
  // Asked for again, they are compared from where it stopped
  await api.prefetch({ graph, changes: first, role: "guest", full: true });
  assert.deepEqual(Object.keys(api.comparisons.pages).sort(), ["a0", "a1", "a2", "b0"]);
});

test("a comparison somebody opens is answered between two versions of the walk, not after it", async (t) => {
  const { repo, entry } = await site(t, { "src/main.js": main("Old", false) }, { "src/main.js": main("New", false) });
  const changes = onTop(repo, { ...entry, byPage: { "/": [] } }, [{ "src/main.js": main("3", false) }, { "src/main.js": main("4", false) }]);
  const graph = { roles: [{ name: "guest" }], nodes: pagesFor("guest", "/") }, ended = [];
  let opened = null;
  // Once the walk has kept its first page, the oldest change is opened: its versions are the walk's last
  const log = createWorkLog(), api = createVisualHistory({ repo, out: await tempFolder(t, "ahead-between", {}), history: async () => ({ changes }), log: { ...log, count: (name) => {
    if (name === "pages kept") opened ??= api.compare({ header: api.token, search: new URLSearchParams({ id: "c", path: "/", role: "guest" }), graph }).then(({ body }) => { ended.push("opened"); return body; });
  } } });
  t.after(() => api.close());
  await api.prefetch({ graph, changes, role: "guest", full: true }).then(() => ended.push("ahead"));
  const body = await opened;
  assert.match(body.after.html, /New/);
  assert.deepEqual(ended, ["opened", "ahead"]);
  assert.deepEqual(Object.keys(api.comparisons.prefetch).sort(), ["c", "c1", "c2"]);
});


test("every page of a change asked for is compared, opened by the journey's browser or not, and a page with no address says why: sent elsewhere, or no address", async (t) => {
  const { repo, entry } = await site(t, { "src/main.js": main("Old", false) }, { "src/main.js": main("New", false) });
  const out = await tempFolder(t, "ahead-opened", {});
  const one = (id, ...paths) => ({ ...entry, id, byPage: Object.fromEntries(paths.map((path) => [path, []])) });
  // Sent to sign in at a page and at a pattern; a pattern nobody opened; a page still pending
  const changes = [one("shut", "/account"), one("lost", "/items/:id"), one("pending", "/orders"), one("mixed", "/", "/account", "/items/:id", "/notes/:id", "/orders", "/posts/:slug")];
  const graph = {
    roles: [{ name: "guest" }, { name: "member" }],
    nodes: [seen("guest", "/"), sent("guest", "/account", "/login"), sent("guest", "/items/:id", "/login"), unseen("guest", "/notes/:id"), unseen("guest", "/orders"), seen("guest", "/posts/:slug", "/posts/first"),
      seen("member", "/"), seen("member", "/account"), sent("member", "/items/:id", "/plans")],
  };
  const lines = [], error = console.error, was = process.env.VIBEGARDEN_DEBUG;
  process.env.VIBEGARDEN_DEBUG = "1";
  console.error = (...values) => lines.push(values.join(" "));
  t.after(() => { console.error = error; if (was === undefined) delete process.env.VIBEGARDEN_DEBUG; else process.env.VIBEGARDEN_DEBUG = was; });
  const api = createVisualHistory({ repo, out, history: async () => ({ changes }) });
  t.after(() => api.close());
  await api.prefetch({ graph, changes, role: "guest", full: true });
  console.error = error;
  const away = "Visitors are sent to /login, so there is no before and after for Visitor.";
  // Every page is compared, the one still pending too; those with no address
  // say why with no version started: nothing is left on its way
  const pages = (more) => ({ guest: more });
  assert.deepEqual(api.comparisons.pages, {
    shut: pages({ "/account": "none" }), lost: pages({ "/items/:id": "none" }), pending: pages({ "/orders": "ready" }),
    mixed: pages({ "/": "ready", "/account": "none", "/items/:id": "none", "/notes/:id": "none", "/orders": "ready", "/posts/:slug": "ready" }),
  });
  // One the browser was sent away from at its address is opened, and the version says where it went
  assert.deepEqual(api.comparisons.why.mixed, { guest: { "/account": "This version sent the browser to /login.", "/items/:id": away, "/notes/:id": "The browser has no concrete address for this page." } });
  assert.deepEqual(api.comparisons.prefetch.mixed, { state: "done", why: null });
  assert.equal(api.comparisons.planned, undefined);
  assert.equal(api.comparisons.whole, undefined, "nothing here is about a version");
  // Each step is said with VIBEGARDEN_DEBUG
  const told = lines.filter((line) => line.startsWith("[vibegarden] compare: prefetch:")).join("\n");
  assert.match(told, /as guest; picked 4 of 4 changes \(shut, lost, pending, mixed\)/);
  assert.match(told, /mixed “[^”]*” as guest: 6 pages, [\d.]+ s, done/);
  // Opened all the same, each says the same, in the journey asked of
  const open = async (id, path, role) => (await api.compare({ header: api.token, search: new URLSearchParams({ id, path, role }), graph })).body;
  assert.deepEqual((await open("lost", "/items/:id", "guest")).before, { reason: away });
  assert.deepEqual((await open("lost", "/items/:id", "member")).after, { reason: "Members are sent to /plans, so there is no before and after for Member." });
  assert.equal(api.comparisons.why.lost.guest["/items/:id"], away);
});

test("the newest change is compared once Visitor’s pictures are in; the others wait while any journey’s pictures are taken or owed, all of them while the app isn’t answering, and it goes on by itself where that never ends", async (t) => {
  const { repo, entry } = await site(t, { "src/main.js": main("Old", false) }, { "src/main.js": main("New", false) });
  // The newest change, and an older one with a version of its own
  const [newer, own] = onTop(repo, { ...entry, byPage: { "/": [] } }, [{ "src/main.js": main("Newer", false) }]);
  const change = { ...newer, id: "c" }, older = { ...own, id: "d1" };
  const graph = { roles: [{ name: "guest" }, { name: "member" }], nodes: [seen("guest", "/"), unseen("member", "/")] };
  // Its own waits don't keep a process alive: a host's server does
  const alive = setInterval(() => {}, 1000);
  t.after(() => clearInterval(alive));
  let taking = true, gone = true;
  const said = [], api = createVisualHistory({ repo, out: await tempFolder(t, "ahead-lanes", {}), history: async () => ({ changes: [change, older] }), busy: () => taking, away: () => gone, push: () => said.push(structuredClone(api.comparisons)) });
  t.after(() => api.close());
  const run = api.prefetch({ graph, changes: [change, older], role: "guest", full: true });
  await pause(1500);
  assert.deepEqual([said.filter((now) => now.going || Object.keys(now.pages).length), api.comparisons.going], [[], false], "the app isn’t answering: nothing is begun, and nothing is said to be going");
  assert.deepEqual(api.comparisons.planned, ["c", "d1"], "but both are on their way");
  // A comparison somebody opens doesn't wait for them
  const { body } = await api.compare({ header: api.token, search: new URLSearchParams({ id: "c", path: "/", role: "guest" }), graph });
  assert.match(body.after.html ?? body.after.reason, /Newer/);
  assert.equal(api.comparisons.prefetch, undefined);
  // The app answers, a journey's pictures still being taken: the newest alone
  gone = false;
  for (const end = Date.now() + 60000; Date.now() < end && !api.comparisons.prefetch?.c;) await pause(50);
  assert.deepEqual(api.comparisons.prefetch, { c: { state: "done", why: null } });
  await pause(800);
  assert.deepEqual([api.comparisons.going, Object.keys(api.comparisons.prefetch)], [true, ["c"]], "the version only the older one wants waits for the pictures");
  taking = false;
  await run;
  assert.deepEqual([said.some((now) => now.going), api.comparisons.going, api.comparisons.prefetch], [true, false, { c: { state: "done", why: null }, d1: { state: "done", why: null } }]);
  // Pictures that never end, an app that never answers: after its wait it goes on
  for (const [name, never] of [["on", { busy: () => true }], ["away", { away: () => true }]]) {
    const late = createVisualHistory({ repo, out: await tempFolder(t, `ahead-lanes-${name}`, {}), history: async () => ({ changes: [change, older] }), ...never, lanesMs: 400 });
    t.after(() => late.close());
    await late.prefetch({ graph, changes: [change, older], role: "guest", full: true });
    assert.deepEqual(late.comparisons.pages, { c: { guest: { "/": "ready" } }, d1: { guest: { "/": "ready" } } });
  }
});

test("the code alone says a change's logic, those of who gets in first, and the rules of changes nothing is compared of; one that can't be read says nothing", async (t) => {
  const page = (role, max) => `import { createRoot } from "react-dom/client";\nconst canInvite = (user) => user.role === "${role}";\nfunction App({ user }) { return <form><input name="title" maxLength={${max}} />{canInvite(user) && <button>Invite</button>}</form>; }\ncreateRoot(document.body).render(<App user={{ role: "x" }} />);\n`;
  const made = await site(t, { "src/main.jsx": page("admin", 40) }, { "src/main.jsx": page("owner", 80) }), { repo } = made, entry = { ...made.entry, files: [{ path: "src/main.jsx" }] }, scan = await scanRepository(repo);
  const api = createVisualHistory({ repo, out: await tempFolder(t, "ahead-logic", {}), scan: () => scan, history: async () => ({ changes: [entry] }) });
  t.after(() => api.close());
  const lines = await api.logicOf(entry);
  assert.deepEqual(lines.map(({ name, before, after, access }) => [name, before, after, !!access]), [["User role checked", "admin", "owner", true], ["Title max length", "40", "80", false]]);
  assert.ok(lines.every((line) => !("code" in line) && !("file" in line)), "no code, and no file");
  assert.deepEqual(api.comparisons.rules ?? {}, {}, "said of its gap alone");
  assert.deepEqual(await api.logicOf({ id: "typed", kind: "prompt", recipe: null }), []);
  await api.readRules([entry]);
  for (const end = Date.now() + 5000; !api.comparisons.rules?.[entry.id] && Date.now() < end;) await new Promise((go) => setTimeout(go, 20));
  assert.equal(api.comparisons.rules[entry.id].length, 2);
  // A prompt that gained edits has its rules read again, where no comparison will
  const typed = { ...entry, id: "prompt:p", kind: "prompt" }, ruled = async (of) => { await api.readRules([of]); for (const end = Date.now() + 3000; !api.comparisons.rules?.[of.id] && Date.now() < end;) await new Promise((go) => setTimeout(go, 20)); return api.comparisons.rules[of.id]?.length; };
  assert.equal(await ruled(typed), 2);
  assert.equal(await ruled({ ...typed, recipe: { ...typed.recipe, again: 1 } }), 2);
});

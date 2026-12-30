// The before and after a coding agent shows in its chat: `vibegarden shots`
// (src/shots.mjs) and the garden that answers it (src/host/shots.mjs)
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdir, readFile, readdir, stat, utimes, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { test } from "node:test";
import { createHost } from "../src/host/core.mjs";
import { changeOf, createShots } from "../src/host/shots.mjs";
import { SHOTS_RULE, withShotsRule } from "../src/init.mjs";
import { SHOTS_HEADER, ask, fileName, proves, shotsIn, sweepShots, writeShots } from "../src/shots-files.mjs";
import { shotsFor, wordsFor } from "../src/shots.mjs";
import { HOOK, main, pagesFor, site } from "./fixtures/change-site.mjs";
import { tempFolder } from "./fixtures/folder.mjs";

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
const graphOf = (...nodes) => ({ nodes: nodes.map((node, i) => ({ id: `n${i}`, label: node.path === "/" ? "Home" : "Account", ...node })), roles: [{ name: "guest" }, { name: "member" }] });
// The fixture's change as the list has a commit, made since the prompt
const since = [{ id: "x", at: "2025-12-31T00:00:00Z" }], commit = (entry, ...paths) => Object.assign(entry, { kind: "commit", byPage: Object.fromEntries(paths.map((path) => [path, []])) });
// A garden with one change in hand, asked straight
async function asked({ out, visual, graph, entry, settings = {}, prompts = since, waitMs = 20_000 }) {
  const garden = { graph, state: { settings }, historyDir: out, historyNow: async () => ({}), historySoFar: () => ({ changes: entry ? [entry] : [], full: true }) };
  const { respond } = createShots({ out, garden, visual, waitMs, lookMs: 20, archive: async () => [{ session: "s", prompts }] });
  const proof = await ask(out);
  return respond({ method: "POST", header: (name) => (name === SHOTS_HEADER ? proof.header : undefined), text: JSON.stringify({ session: "s" }) });
}
const files = async (dir) => (await readdir(dir, { recursive: true, withFileTypes: true }).catch(() => [])).filter((f) => f.isFile()).map((f) => f.name).sort();

test("the pages a change made look different become files: a visitor's and a demo login's, from the comparison that is kept", async (t) => {
  const { open, api, out, entry } = await site(t, { "src/useAuth.js": HOOK, "src/main.js": main("Old") }, { "src/main.js": main("New") }, () => ({ ways: () => ["hook", "answers"] }));
  const graph = graphOf(...pagesFor("guest", "/"), ...pagesFor("member", "/account"));
  commit(entry, "/", "/account");
  assert.deepEqual((await api.pictured(entry, graph)).need, [{ path: "/", role: "guest" }, { path: "/account", role: "member" }], "nothing is opened to look");
  assert.equal((await asked({ out, visual: api, graph, entry, waitMs: 200 })).body.state, "waiting");
  await open("/", "guest");
  await api.compare({ header: api.token, search: new URLSearchParams({ id: "c", path: "/account", role: "member" }), graph });
  const { status, body } = await asked({ out, visual: api, graph, entry, waitMs: 1500 });
  assert.deepEqual([status, body.state, body.own, body.more], [200, "ready", 0, 0]);
  assert.deepEqual(body.pages.map((p) => [p.label, p.demo, relative(shotsIn(out), p.before), relative(shotsIn(out), p.after)]), [
    ["Home", false, "c/home-before.png", "c/home-after.png"], ["Account", true, "c/account-before.png", "c/account-after.png"]]);
  const [before, after] = await Promise.all([body.pages[0].before, body.pages[0].after].map((file) => readFile(file)));
  assert.ok(before.subarray(0, 4).equals(PNG) && after.subarray(0, 4).equals(PNG) && !before.equals(after));
  assert.equal((await stat(body.pages[0].after)).mode & 0o777, 0o600);
});

test("where nothing is compared ahead, the garden opens the pages itself", async (t) => {
  const { api, out, entry } = await site(t, { "src/main.js": main("Old", false) }, { "src/main.js": main("New", false) });
  commit(entry, "/");
  api.onlyAsOpened();
  assert.equal(api.comparisons.asOpened, true);
  const { body } = await asked({ out, visual: api, graph: graphOf(...pagesFor("guest", "/")), entry });
  assert.deepEqual([body.state, body.pages.map((p) => p.path), body.whole], ["ready", ["/"], true]);
});

// Its session is in the browser's storage, where only the person's sign-in puts it
const kept = (heading) => `const who = localStorage.getItem("k7");
if (location.pathname === "/account" && !who) location.replace("/login");
else document.body.innerHTML = location.pathname === "/login" ? '<input type="password">' : "<h1>${heading}</h1><p>" + (who ?? "Nobody") + "</p>";
`;
test("a page opened with the person's own sign-in is in the garden's comparison, and in no file", async (t) => {
  const { api, out, entry } = await site(t, { "src/main.js": kept("Old") }, { "src/main.js": kept("New") }, () => ({ signin: async (who) => (who === "member" ? { cookies: [], storage: [{ name: "k7", value: "ann@example.test" }] } : null) }));
  const graph = graphOf(...pagesFor("member", "/account"));
  commit(entry, "/account");
  const { body: seen } = await api.compare({ header: api.token, search: new URLSearchParams({ id: "c", path: "/account", role: "member" }), graph });
  assert.match(seen.after.html ?? seen.after.reason, /ann@example\.test/);
  assert.equal(seen.after.as, "signin");
  const { body } = await asked({ out, visual: api, graph, entry, waitMs: 1500 });
  assert.deepEqual([body.own, body.pages], [1, []]);
  assert.deepEqual(await files(shotsIn(out)), []);
});

// The visual history, saying what it is told: its token, and pictures of a few bytes
const saying = (found, more = {}) => ({ token: "t", comparisons: {}, pictured: async () => ({ pages: [], own: 0, need: [], why: null, done: true, ...found }), pngsOf: async (hashes) => hashes.map(() => PNG), ...more });
const page = (path, more = {}) => ({ path, role: "guest", kind: null, as: null, samples: false, sides: ["a", "b"], ...more });
const ENTRY = { id: "prompt:p", kind: "prompt", at: "2026-12-30T00:00:00Z", recipe: {} };

test("a page only the person's own sign-in shows is counted, and never becomes a file", async (t) => {
  const out = await tempFolder(t, "shots"), graph = graphOf(...pagesFor("guest", "/"));
  const { body } = await asked({ out, visual: saying({ own: 2 }), graph, entry: ENTRY, prompts: [{ id: "p", at: ENTRY.at }] });
  assert.deepEqual([body.state, body.own, body.pages], ["own", 2, []]);
  assert.deepEqual(await files(shotsIn(out)), []);
  assert.equal(wordsFor(body), "2 pages were opened with the person’s sign-in, so their pictures stay in the garden.");
});

test("three pages at most, a new page with only an after, and what is still to come", async (t) => {
  const out = await tempFolder(t, "shots"), graph = graphOf(...pagesFor("guest", "/")), prompts = [{ id: "p", at: ENTRY.at }];
  const five = [page("/", { kind: "new", sides: [null, "b"] }), page("/a", { kind: "gone", sides: ["a", null] }), page("/boards/:id", { as: "demo", samples: true }), page("/c"), page("/d")];
  const { body } = await asked({ out, visual: saying({ pages: five, done: false }), graph, entry: ENTRY, prompts });
  assert.deepEqual(await files(shotsIn(out)), ["a-before.png", "boards-id-after.png", "boards-id-before.png", "home-after.png"]);
  const dir = join(shotsIn(out), "prompt-p");
  assert.equal(wordsFor(body), ["Before and after of 3 pages:", "  Home (new page)", `    after:  ${join(dir, "home-after.png")}`, "  A (removed page)", `    before: ${join(dir, "a-before.png")}`,
    "  Board (opened with a demo login, with sample data)", `    before: ${join(dir, "boards-id-before.png")}`, `    after:  ${join(dir, "boards-id-after.png")}`, "And 2 more in the garden.",
    "Show them to the person: send these files if you have a tool that does, else end your last reply with a link to each, as in [Home, before](/path/to/home-before.png). No need to open them."].join("\n"));
  // Asked again with fewer: the older files are gone
  await asked({ out, visual: saying({ pages: [page("/c")] }), graph, entry: ENTRY, prompts });
  assert.deepEqual(await files(shotsIn(out)), ["c-after.png", "c-before.png"]);
});

test("each way there is nothing to show is said, and a comparison that never ends is waited for no longer than it says", async (t) => {
  const out = await tempFolder(t, "shots"), graph = graphOf(...pagesFor("guest", "/")), prompts = [{ id: "p", at: ENTRY.at }];
  const said = async (more) => wordsFor((await asked({ out, visual: saying({}), graph, entry: ENTRY, prompts, waitMs: 150, ...more })).body);
  assert.equal(await said({}), "No page looks different.");
  assert.equal(await said({ entry: null }), "No page looks different.");
  assert.equal(await said({ visual: saying({ why: "Its packages aren’t installed." }) }), "There is no before and after: Its packages aren’t installed.");
  const waiting = "The before and after isn’t ready yet. It will be in the garden.";
  assert.equal(await said({ visual: saying({ done: false, need: [{ path: "/", role: "guest" }] }) }), waiting);
  const began = Date.now();
  assert.equal(await said({ visual: saying({}, { pictured: () => new Promise(() => {}) }) }), waiting);
  assert.ok(Date.now() - began < 3000);
  assert.equal(await said({ graph: null }), waiting);
  assert.equal(await said({ settings: { shots: false } }), "The app’s settings turn this off, so there is no before and after to show.");
});

test("the change is the session's own prompt, else what isn't committed yet, else the commit made since", () => {
  const prompt = { id: "p", at: "2026-12-30T10:00:00Z" }, own = { ...ENTRY, at: prompt.at }, working = { id: "working:h", kind: "working", at: prompt.at, recipe: {} };
  const commit = (at) => ({ id: `commit:${at}`, kind: "commit", at, recipe: {} }), after = commit("2026-12-30T10:05:00Z"), old = commit("2026-12-30T09:00:00Z");
  assert.equal(changeOf([working, after, own], prompt), own);
  assert.equal(changeOf([working, after, { ...own, recipe: undefined }], prompt), working, "a prompt with no files of its own yet");
  assert.equal(changeOf([after, old], prompt), after);
  assert.equal(changeOf([old], prompt), null, "never an older change");
  assert.equal(changeOf([{ ...own, id: "prompt:another" }], prompt), null, "nor another session's");
  assert.equal(changeOf([old], null), null);
});

test("only a program that can write to the output folder is answered, once for each proof", async (t) => {
  const out = await tempFolder(t, "shots"), { header, forget } = await ask(out);
  assert.equal(await proves(out, undefined), false);
  assert.equal(await proves(out, header.replace(/.$/, (c) => (c === "0" ? "1" : "0"))), false);
  assert.equal(await proves(out, `../${header}`), false);
  assert.equal(await proves(out, header), true);
  assert.equal(await proves(out, header), false, "once");
  await forget();
  const late = await ask(out), [id] = late.header.split("."), long = new Date(Date.now() - 120_000);
  await utimes(join(shotsIn(out), "asks", id), long, long);
  assert.equal(await proves(out, late.header), false, "not one from a while ago");
});

test("over HTTP: a page is refused, a proof is answered, and a builder's preview has no such address", async (t) => {
  const serve = async (options = {}) => {
    const repo = await tempFolder(t, "shots-site", { "src/routes.ts": 'export const paths = { home: "/" };\n' }), out = await tempFolder(t, "shots-out");
    const host = createHost({ repo, out, agentOptions: null, ...options }), server = createServer((req, res) => { if (!host.handleNode(req, res)) res.writeHead(200).end(); });
    await new Promise((done) => { server.listen(0, "127.0.0.1", done); });
    t.after(() => { host.close(); server.closeAllConnections(); server.close(); });
    return { repo, out, host, origin: `http://127.0.0.1:${server.address().port}` };
  };
  const { out, host, origin } = await serve(), shown = await serve({ preview: true });
  const post = async (at, headers = {}) => fetch(`${at}/vibegarden/shots`, { method: "POST", headers, body: "{}" }).then((r) => r.status);
  assert.equal(await post(origin), 403);
  const page = await ask(out);
  assert.equal(await post(origin, { origin, [SHOTS_HEADER]: page.header }), 403);
  await page.forget();
  assert.equal(await fetch(`${origin}/vibegarden/shots`).then((r) => r.status), 405);
  assert.equal(await post(shown.origin, { [SHOTS_HEADER]: (await ask(shown.out)).header }), 405);
  const web = await host.handleWeb(new Request(`${origin}/vibegarden/shots`, { method: "POST", body: "{}" }));
  assert.equal(web.status, 403);
  while (!host.garden.graph) await new Promise((done) => { setTimeout(done, 25); });
  // Outside git, with nothing changed
  const find = async () => ({ origin });
  assert.equal(await shotsFor({ dir: out, out, find, session: "a" }), "No page looks different.");
  assert.deepEqual(await readdir(join(shotsIn(out), "asks")), [], "its proof is gone");
});

test("the command says what is wrong and never fails: no garden, another kind, one that never answers", async (t) => {
  const out = await tempFolder(t, "shots");
  const none = "No garden is running, so there is no before and after.";
  assert.equal(await shotsFor({ dir: out, out, find: async () => ({ origin: null }) }), none);
  assert.equal(await shotsFor({ dir: out, out, find: async () => { throw new Error("no"); } }), none);
  const server = createServer((req, res) => { if (req.headers.host.startsWith("localhost")) res.writeHead(404).end(); });
  await new Promise((done) => { server.listen(0, "127.0.0.1", done); });
  t.after(() => { server.closeAllConnections(); server.close(); });
  const { port } = server.address();
  assert.equal(await shotsFor({ dir: out, out, find: async () => ({ origin: `http://localhost:${port}` }) }), "The garden that is running can’t give a before and after here.");
  assert.equal(await shotsFor({ dir: out, out, find: async () => ({ origin: `http://127.0.0.1:${port}` }), giveUpMs: 200 }), "The before and after isn’t ready yet. It will be in the garden.");
  server.closeAllConnections();
  await new Promise((done) => { server.close(done); });
  assert.equal(await shotsFor({ dir: out, out, find: async () => ({ origin: `http://localhost:${port}` }) }), "The garden didn’t answer, so there is no before and after here.");
});

test("files are named for their page, two of one name apart, and a week later they go", async (t) => {
  assert.deepEqual(["/", "/Team/:id", "/../../etc", "/*"].map(fileName), ["home", "team-id", "etc", "home"]);
  const out = await tempFolder(t, "shots"), [a, b] = await writeShots(out, "working:../x", [{ path: "/a-b", before: PNG, after: null }, { path: "/a/b", before: null, after: PNG }]);
  assert.deepEqual([relative(shotsIn(out), a.before), a.after, relative(shotsIn(out), b.after)], ["working-x/a-b-before.png", null, "working-x/a-b-2-after.png"]);
  const old = join(shotsIn(out), "old"), long = new Date(Date.now() - 8 * 24 * 3600_000);
  await mkdir(old);
  await writeFile(join(old, "home-after.png"), PNG);
  await utimes(old, long, long);
  await sweepShots(out);
  assert.deepEqual(await readdir(shotsIn(out)), ["working-x"]);
});

test("the rule lets that one command run, beside the person's own, and never over one of theirs about it", () => {
  assert.equal(SHOTS_RULE, "Bash(npx vibegarden shots)");
  const mine = '{\n  "permissions": {\n    "allow": [\n      "Bash(ls)"\n    ]\n  }\n}\n', added = withShotsRule(mine, true);
  assert.deepEqual(JSON.parse(added), { permissions: { allow: ["Bash(ls)", SHOTS_RULE] } });
  assert.equal(withShotsRule(added, true), null);
  assert.equal(withShotsRule(added, false), mine);
  assert.deepEqual(JSON.parse(withShotsRule(withShotsRule('{ "model": "opus" }', true), false)), { model: "opus" });
  for (const list of ["ask", "deny"]) assert.equal(withShotsRule(JSON.stringify({ permissions: { [list]: [SHOTS_RULE] } }), true), null);
  assert.equal(withShotsRule('{ "permissions": { "allow": "all" } }', true), null);
  assert.equal(withShotsRule("{ // mine", true), null);
});

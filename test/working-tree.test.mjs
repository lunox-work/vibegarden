import assert from "node:assert/strict";
import { test } from "node:test";
import { execFile } from "node:child_process";
import { mkdtemp, mkdir, writeFile, readFile, rm, realpath, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { promisify } from "node:util";
import { blobHash, stableJson } from "../src/archive.mjs";
import { buildChanges } from "../src/changes.mjs";
import { scanRepository } from "../src/scan.mjs";
import { comparisonVersions, withChangeTree } from "../src/change-copy.mjs";
import { MAX_BYTES, readWorking, saveWorking } from "../src/working-tree.mjs";
import { keepTurn } from "../src/turn-end.mjs";
import { standing } from "../src/turn-start.mjs";

const exec = promisify(execFile);

// A small app in git, and its archive, as the garden keeps them
async function setup(t) {
  const base = await realpath(await mkdtemp(join(tmpdir(), "vibegarden-working-")));
  t.after(() => rm(base, { recursive: true, force: true }));
  const app = join(base, "app"), out = join(base, "out"), dir = join(out, "changes");
  const git = (args, at) => exec("git", ["-C", app, ...args], { env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1", HOME: base, ...(at ? { GIT_AUTHOR_DATE: at, GIT_COMMITTER_DATE: at } : {}) } });
  const write = async (path, text) => { await mkdir(dirname(join(app, path)), { recursive: true }); await writeFile(join(app, path), text); };
  await mkdir(app);
  await git(["init", "-q", "-b", "main"]);
  await git(["config", "user.name", "Sam Lee"]);
  await git(["config", "user.email", "sam@example.com"]);
  const commit = async (message, at) => { await git(["add", "-A"]); await git(["commit", "-q", "-m", message], at); return (await git(["rev-parse", "HEAD"])).stdout.trim(); };
  const blob = async (text) => { const h = blobHash(text); await mkdir(join(dir, "blobs"), { recursive: true }); await writeFile(join(dir, "blobs", h), text); return h; };
  const session = async (id, prompts) => { await mkdir(join(dir, "sessions"), { recursive: true }); await writeFile(join(dir, "sessions", `${id}.json`), stableJson({ version: 1, session: id, prompts })); };
  return { base, app, out, dir, git, write, commit, blob, session };
}
const prompt = (id, at, text, extra = {}) => ({ id, at, branch: "main", cwd: "", text, images: 0, shell: false, edits: [], changes: [], commands: [], snapshot: {}, deltas: {}, ...extra });
const edit = (path, at, oldStart, oldLines, newLines, lines) => ({ path, at, hunks: [{ oldStart, oldLines, newStart: oldStart, newLines, lines }] });
const APP = `import { Routes, Route } from "react-router-dom";
import Home from "./pages/Home";
export default function App() { return <Routes><Route path="/" element={<Home />} /></Routes>; }
`;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0xff, 0xfe, 0x00, 0x80]);

test("what isn't committed is saved by hash, binary files and removals too, and only when it says something else", async (t) => {
  const { app, dir, write, commit } = await setup(t);
  await write("src/Home.tsx", "home\n");
  await write("gone.txt", "bye\n");
  const head = await commit("Start", "2026-12-01T09:00:00Z");
  assert.equal(await saveWorking(app, dir), false, "everything is committed: the list reads as it did");
  assert.deepEqual((await readWorking(dir)).files, {});
  assert.equal(await saveWorking(app, dir), false, "nothing new to say");
  await write("src/Home.tsx", "hello\nthere\n");
  await write("public/logo.png", PNG);
  await unlink(join(app, "gone.txt"));
  assert.equal(await saveWorking(app, dir), true);
  const saved = await readWorking(dir);
  assert.equal(saved.head, head);
  assert.deepEqual(saved.files, { "gone.txt": null, "public/logo.png": blobHash(PNG), "src/Home.tsx": blobHash("hello\nthere\n") });
  assert.deepEqual(saved.lines["src/Home.tsx"], { added: 2, removed: 1 });
  assert.deepEqual(saved.lines["public/logo.png"], { added: 0, removed: 0 });
  // The image is kept byte for byte
  assert.deepEqual(await readFile(join(dir, "blobs", blobHash(PNG))), PNG);
  assert.equal(await saveWorking(app, dir), false, "the same files say the same");
  // Saved again with nothing changed, the time it was first seen stays
  const at = saved.at;
  await write("src/Home.tsx", "hello\nthere\n");
  await saveWorking(app, dir);
  assert.equal((await readWorking(dir)).at, at);
});

test("a file too large to keep: left out where it isn't the app's code, else the change can't be rebuilt", async (t) => {
  const { app, dir, write, commit } = await setup(t);
  await write("src/Home.tsx", "home\n");
  await commit("Start");
  await write("dump.zip", Buffer.alloc(MAX_BYTES + 1, 1));
  await write("src/Home.tsx", "hello\n");
  await saveWorking(app, dir);
  let saved = await readWorking(dir);
  assert.deepEqual(Object.keys(saved.files), ["src/Home.tsx"]);
  assert.deepEqual(saved.left, ["dump.zip"]);
  assert.equal(saved.cannot, undefined);
  await write("src/Big.tsx", `export const big = "${"x".repeat(MAX_BYTES)}";\n`);
  await saveWorking(app, dir);
  saved = await readWorking(dir);
  assert.equal(saved.cannot, "A file not committed yet is too large to keep");
  const { changes } = await buildChanges({ app, scan: null, dir });
  assert.deepEqual(changes[0].recipe, { cannot: "A file not committed yet is too large to keep" });
  assert.equal(changes[0].kind, "working");
});

test("Not committed yet: the files no prompt explains, each before as its last prompt left it, the rest on both sides", async (t) => {
  const { app, dir, write, commit, blob, session } = await setup(t);
  await write("package.json", JSON.stringify({ name: "app", dependencies: { react: "^18.0.0", "react-router-dom": "^6.0.0" } }));
  await write("src/App.tsx", APP);
  await write("src/pages/Home.tsx", "home\n");
  await write("src/card.css", "a {}\n");
  await write("src/notes.ts", "one\n");
  const c0 = await commit("Start", "2026-12-01T09:00:00Z");
  // The agent edits Home with its own tool and leaves it uncommitted; it also
  // edits notes.ts, which the person then changes by hand; the person edits
  // the stylesheet alone
  const home0 = await blob("home\n"), notes0 = await blob("one\n");
  await session("s1", [
    prompt("p1", "2026-12-01T10:00:00.000Z", "Say hello on the home page", { edits: ["src/pages/Home.tsx", "src/notes.ts"],
      deltas: { "src/pages/Home.tsx": home0, "src/notes.ts": notes0 },
      changes: [edit("src/pages/Home.tsx", "2026-12-01T10:01:00.000Z", 1, 1, 1, ["-home", "+hello"]), edit("src/notes.ts", "2026-12-01T10:01:00.000Z", 1, 1, 1, ["-one", "+two"])] }),
  ]);
  await write("src/pages/Home.tsx", "hello\n");
  await write("src/notes.ts", "two\nthree by hand\n");
  await write("src/card.css", "a { color: red }\n");
  await saveWorking(app, dir);
  const { changes } = await buildChanges({ app, scan: null, dir });
  const row = changes.find((c) => c.kind === "working");
  assert.equal(row.id, `working:${c0}`);
  assert.equal(row.by, "Sam Lee");
  assert.equal(row.uncommitted, true);
  assert.deepEqual(row.files.map((f) => f.path), ["src/card.css", "src/notes.ts"]);
  assert.deepEqual(row.recipe, {
    base: c0,
    // Home is the prompt's, on both sides; notes.ts was as the prompt left it
    before: { "src/notes.ts": blobHash("two\n"), "src/pages/Home.tsx": blobHash("hello\n") },
    files: { "src/card.css": blobHash("a { color: red }\n"), "src/notes.ts": blobHash("two\nthree by hand\n"), "src/pages/Home.tsx": blobHash("hello\n") },
  });
  // The prompt keeps its own, still not committed
  const p1 = changes.find((c) => c.id === "prompt:p1");
  assert.equal(p1.uncommitted, true);
  // Newest first, never before the commit it is on
  assert.ok(Date.parse(row.at) > Date.parse("2026-12-01T09:00:00Z"));
  // Built again from the same archive and git: the same
  assert.deepEqual((await buildChanges({ app, scan: null, dir })).changes, changes);
});

test("the note an agent wrote goes with its prompt, before the commit and after it, and never with the person's own edit", async (t) => {
  const { app, dir, write, commit, blob, session } = await setup(t), NOTE = ".vibegarden/changes/2026-12-01-hello.json";
  const text = '{"version":1,"lines":[{"kind":"visual","says":"Home says hello","file":"src/pages/Home.tsx","code":"hello"}]}\n';
  await write("src/App.tsx", APP);
  await write("src/pages/Home.tsx", "home\n");
  await write("src/card.css", "a {}\n");
  await commit("Start", "2026-12-01T09:00:00Z");
  await session("s1", [
    prompt("p1", "2026-12-01T10:00:00.000Z", "Say hello on the home page", { edits: ["src/pages/Home.tsx", NOTE], deltas: { "src/pages/Home.tsx": await blob("home\n"), [NOTE]: null },
      changes: [edit("src/pages/Home.tsx", "2026-12-01T10:01:00.000Z", 1, 1, 1, ["-home", "+hello"]), edit(NOTE, "2026-12-01T10:02:00.000Z", 0, 0, 1, [`+${text.trim()}`])] }),
  ]);
  await write("src/pages/Home.tsx", "hello\n");
  await write(NOTE, text);
  await write("src/card.css", "a { color: red }\n");
  await saveWorking(app, dir);
  const now = async () => (await buildChanges({ app, scan: null, dir })).changes, of = (changes, kind) => changes.find((c) => c.kind === kind);
  const before = await now();
  assert.deepEqual(of(before, "prompt").notes, [{ path: NOTE, blob: blobHash(text) }]);
  assert.deepEqual(of(before, "prompt").files.map((f) => f.path), ["src/pages/Home.tsx"]);
  assert.deepEqual([of(before, "working").files.map((f) => f.path), of(before, "working").notes], [["src/card.css"], undefined]);
  await commit("Hello", "2026-12-01T10:05:00Z");
  await saveWorking(app, dir);
  const after = await now();
  assert.deepEqual(of(after, "prompt").notes, [{ path: NOTE, blob: blobHash(text) }]);
  assert.deepEqual(after.filter((c) => c.notes).map((c) => c.kind), ["prompt"], "said of one change alone");
});

test("committed: the row goes, a save of another HEAD isn't read, and a clean folder has none", async (t) => {
  const { app, dir, write, commit } = await setup(t);
  await write("src/Home.tsx", "home\n");
  await commit("Start", "2026-12-01T09:00:00Z");
  await write("src/Home.tsx", "hello\n");
  await saveWorking(app, dir);
  assert.equal((await buildChanges({ app, scan: null, dir })).changes.filter((c) => c.kind === "working").length, 1);
  // Committed, and not saved since: the old save is of another HEAD
  await commit("Hello", "2026-12-01T10:00:00Z");
  assert.equal((await buildChanges({ app, scan: null, dir })).changes.filter((c) => c.kind === "working").length, 0);
  await saveWorking(app, dir);
  const { changes } = await buildChanges({ app, scan: null, dir });
  assert.equal(changes.filter((c) => c.kind === "working").length, 0);
  assert.equal(changes[0].label, "Hello");
});

test("a version is given each saved file exactly, an image too", async (t) => {
  const { app, out, dir, write, commit } = await setup(t);
  await write("src/Home.tsx", "home\n");
  await commit("Start");
  await write("public/logo.png", PNG);
  await write("src/Home.tsx", "hello\n");
  await saveWorking(app, dir);
  const row = (await buildChanges({ app, scan: null, dir })).changes.find((c) => c.kind === "working");
  const { before, after } = await comparisonVersions(app, row.recipe);
  const read = (version) => withChangeTree({ repo: app, out, version, signal: new AbortController().signal }, async (copy) => ({
    home: await readFile(join(copy, "src/Home.tsx"), "utf8"), logo: await readFile(join(copy, "public/logo.png")).catch(() => null),
  }));
  assert.deepEqual(await read(before), { home: "home\n", logo: null });
  assert.deepEqual(await read(after), { home: "hello\n", logo: PNG });
});

test("an edit the shell made is its prompt's, from the hook's turn, before it is committed and after", async (t) => {
  const { app, dir, write, commit, session } = await setup(t);
  await write("src/pages/Home.tsx", "home\n");
  await write("src/pages/About.tsx", "about\n");
  const c0 = await commit("Start", "2026-12-01T09:00:00Z");
  // The person changed About by hand before the prompt; the agent then ran sed on Home and About
  await write("src/pages/About.tsx", "about by hand\n");
  // The hook notes the prompt a moment after the transcript has it
  const sent = Date.now(), was = { at: sent + 300, began: sent + 300, head: c0, ...(await standing(app, null, dir)) };
  await write("src/pages/Home.tsx", "hello\n");
  await write("src/pages/About.tsx", "about by sed\n");
  await write("src/pages/New.tsx", "new\n");
  const now = await standing(app, null, dir);
  assert.equal(await keepTurn({ repo: app, keep: dir, session: "s1", was, now, made: { paths: [] } }), true);
  await session("s1", [
    prompt("p1", new Date(sent).toISOString(), "Use sed to say hello", { shell: true, commands: ["sed -i '' s/home/hello/ src/pages/Home.tsx"] }),
    prompt("p2", new Date(Date.now() + 60000).toISOString(), "Thanks"),
  ]);
  await saveWorking(app, dir);
  let { changes } = await buildChanges({ app, scan: null, dir });
  const p1 = changes.find((c) => c.id === "prompt:p1");
  assert.deepEqual(p1.files, [
    { path: "src/pages/About.tsx", added: 1, removed: 1 }, { path: "src/pages/Home.tsx", added: 1, removed: 1 }, { path: "src/pages/New.tsx", added: 1, removed: 0 },
  ]);
  assert.equal(p1.uncommitted, true);
  assert.deepEqual(p1.recipe, {
    base: c0,
    // About began as the person left it, which no commit holds: kept by the hook
    before: { "src/pages/About.tsx": blobHash("about by hand\n") },
    files: { "src/pages/About.tsx": blobHash("about by sed\n"), "src/pages/Home.tsx": blobHash("hello\n"), "src/pages/New.tsx": blobHash("new\n") },
  });
  // Every uncommitted file is the prompt's: no row
  assert.equal(changes.filter((c) => c.kind === "working").length, 0);
  // Committed: the prompt lands there, and the commit has no row of its own
  const c1 = await commit("Hello", new Date(Date.now() + 120000).toISOString());
  await saveWorking(app, dir);
  ({ changes } = await buildChanges({ app, scan: null, dir }));
  assert.deepEqual(changes.find((c) => c.id === "prompt:p1").landed, [c1]);
  assert.equal(changes.find((c) => c.id === "prompt:p1").uncommitted, undefined);
  assert.equal(changes.find((c) => c.id === `commit:${c1}`), undefined);
});

test("a prompt that didn't run the shell takes nothing from the hook's turn: a hand edit meanwhile is the row's", async (t) => {
  const { app, dir, write, commit, session } = await setup(t);
  await write("src/Home.tsx", "home\n");
  const c0 = await commit("Start", "2026-12-01T09:00:00Z");
  const sent = Date.now(), was = { at: sent + 200, head: c0, ...(await standing(app, null, dir)) };
  await write("src/Home.tsx", "by hand\n");
  assert.equal(await keepTurn({ repo: app, keep: dir, session: "s1", was, now: await standing(app, null, dir), made: { paths: [] } }), true);
  await session("s1", [prompt("p1", new Date(sent).toISOString(), "What does Home show?")]);
  await saveWorking(app, dir);
  const { changes } = await buildChanges({ app, scan: null, dir });
  assert.deepEqual(changes.find((c) => c.id === "prompt:p1").files, []);
  assert.deepEqual(changes.find((c) => c.kind === "working").files.map((f) => f.path), ["src/Home.tsx"]);
});

test("the hook keeps a turn whatever it did: a file committed in it, one removed, one new, from one read of git", async (t) => {
  const { app, dir, write, commit } = await setup(t);
  await write("src/a.tsx", "a\n");
  await write("src/b.tsx", "b\n");
  const c0 = await commit("Start");
  const was = { at: 1, began: 1, head: c0, ...(await standing(app, null, dir)) };
  await write("src/a.tsx", "a2\n");
  const c1 = await commit("A");
  await unlink(join(app, "src/b.tsx"));
  await write("src/c.tsx", "c\n");
  const now = { head: c1, ...(await standing(app, null, dir)) };
  assert.equal(await keepTurn({ repo: app, keep: dir, session: "s9", was, now, made: { paths: ["src/a.tsx"] } }), true);
  const kept = JSON.parse(await readFile(join(dir, "turns", "s9.json"), "utf8"));
  assert.deepEqual(kept.turns[0].files, {
    "src/a.tsx": { start: blobHash("a\n"), end: blobHash("a2\n") },
    "src/b.tsx": { start: blobHash("b\n"), end: null },
    "src/c.tsx": { start: null, end: blobHash("c\n") },
  });
  // Every content is in the archive, to be laid over a version
  for (const text of ["a\n", "a2\n", "b\n", "c\n"]) assert.equal(await readFile(join(dir, "blobs", blobHash(text)), "utf8"), text);
  // A second Stop of the same turn keeps the first's start
  await write("src/c.tsx", "c2\n");
  await keepTurn({ repo: app, keep: dir, session: "s9", was: { ...was, ...now, at: 2, began: 1 }, now: { head: c1, ...(await standing(app, null, dir)) }, made: { paths: [] } });
  const again = JSON.parse(await readFile(join(dir, "turns", "s9.json"), "utf8"));
  assert.equal(again.turns.length, 1);
  assert.deepEqual(again.turns[0].files["src/c.tsx"], { start: null, end: blobHash("c2\n") });
});

test("a turn kept before it ends has what the shell changed so far, and its end says it anew", async (t) => {
  const { app, dir, write, commit, session } = await setup(t);
  await write("src/pages/Home.tsx", "home\n");
  await write("src/style.css", "a\n");
  const c0 = await commit("Start", "2026-12-01T09:00:00Z");
  const sent = Date.now(), was = { at: sent, began: sent, ...(await standing(app, null, dir)) }, read = async () => JSON.parse(await readFile(join(dir, "turns", "s1.json"), "utf8")).turns;
  const keep = async (open) => keepTurn({ repo: app, keep: dir, session: "s1", was, now: await standing(app, null, dir), made: { paths: [] }, open });
  assert.equal(was.head, c0);
  assert.equal(await keep(true), false, "nothing yet");
  await write("src/pages/Home.tsx", "hello\n");
  await write("src/style.css", "b\n");
  assert.equal(await keep(true), true);
  await session("s1", [prompt("p1", new Date(sent).toISOString(), "Say hello", { shell: true, commands: ["sed -i '' s/home/hello/ src/pages/Home.tsx"] })]);
  await saveWorking(app, dir);
  const { changes } = await buildChanges({ app, scan: null, dir });
  assert.deepEqual(changes.find((c) => c.id === "prompt:p1").recipe.files, { "src/pages/Home.tsx": blobHash("hello\n"), "src/style.css": blobHash("b\n") });
  // The style is put back and the page changed further before the turn ends
  await write("src/style.css", "a\n");
  await write("src/pages/Home.tsx", "hello again\n");
  assert.equal(await keep(false), true);
  const [turn, ...others] = await read();
  assert.deepEqual([others.length, turn.open, turn.files], [0, undefined, { "src/pages/Home.tsx": { start: blobHash("home\n"), end: blobHash("hello again\n") } }]);
  // All of it put back: no turn is left
  const later = { ...was, at: sent + 1, began: sent + 1, ...(await standing(app, null, dir)) }, more = async (open) => keepTurn({ repo: app, keep: dir, session: "s1", was: later, now: await standing(app, null, dir), made: { paths: [] }, open });
  await write("src/style.css", "c\n");
  assert.equal(await more(true), true);
  await write("src/style.css", "a\n");
  assert.equal(await more(false), false);
  assert.deepEqual((await read()).map((one) => one.at), [sent]);
});

test("a prompt on top of another session's uncommitted work starts from it, as the hook saw it", async (t) => {
  const { app, dir, write, commit, blob, session } = await setup(t);
  await write("src/style.css", "a\n");
  await write("src/Home.tsx", "home\n");
  const c0 = await commit("Start", "2026-12-01T09:00:00Z");
  // Left by another session, and by hand
  await write("src/style.css", "a\nb\n");
  await write("src/Cards.tsx", "cards\n");
  await write(".vibegarden/changes/x.json", "{}\n");
  const sent = Date.now(), was = { at: sent, began: sent, ...(await standing(app, null, dir)) };
  await write("src/style.css", "a\nb\nc\n");
  const said = [prompt("p1", new Date(sent).toISOString(), "Add a line to src/style.css", { edits: ["src/style.css"], deltas: { "src/style.css": await blob("a\nb\n") },
    changes: [{ path: "src/style.css", at: new Date(sent + 1).toISOString(), hunks: [{ oldStart: 2, oldLines: 1, newLines: 2, lines: [" b", "+c"] }] }] })];
  await session("s1", said);
  await saveWorking(app, dir);
  const recipe = async () => (await buildChanges({ app, scan: null, dir })).changes.find((c) => c.id === "prompt:p1").recipe;
  assert.deepEqual(await recipe(), { cannot: "It started from code no commit holds" });
  await keepTurn({ repo: app, keep: dir, session: "s1", was, now: await standing(app, null, dir), made: { paths: [] } });
  const style = blobHash("a\nb\n"), cards = blobHash("cards\n");
  assert.deepEqual(await recipe(), { base: c0, before: { "src/Cards.tsx": cards, "src/style.css": style }, files: { "src/Cards.tsx": cards, "src/style.css": blobHash("a\nb\nc\n") } });
  // A file too large to keep: its start isn't whole
  await rm(join(dir, "turns"), { recursive: true });
  await keepTurn({ repo: app, keep: dir, session: "s1", was: { ...was, hashes: { ...was.hashes, "big.bin": "" } }, now: await standing(app, null, dir), made: { paths: [] } });
  assert.deepEqual(await recipe(), { cannot: "It started from code no commit holds" });
});

test("a backend edit not committed yet names the part and the pages behind which it is", async (t) => {
  const { app, dir, write, commit } = await setup(t);
  await write("package.json", JSON.stringify({ name: "app", dependencies: { react: "^18.0.0", "react-router-dom": "^6.0.0" } }));
  await write("src/App.tsx", `import { Routes, Route } from "react-router-dom";
import Home from "./pages/Home";
import Pricing from "./pages/Pricing";
export default function App() { return <Routes><Route path="/" element={<Home />} /><Route path="/pricing" element={<Pricing />} /></Routes>; }
`);
  await write("src/pages/Home.tsx", "export default function Home() { return <main>Home</main>; }\n");
  await write("src/pages/Pricing.tsx", 'export default function Pricing() {\n  const send = () => fetch("/api/orders", { method: "POST" });\n  return <button onClick={send}>Buy</button>;\n}\n');
  await write("api/orders.ts", "export default function handler(req, res) { res.json([]); }\n");
  await commit("Start", "2026-12-01T09:00:00Z");
  await write("api/orders.ts", "export default function handler(req, res) { res.json([1]); }\n");
  await saveWorking(app, dir);
  const row = (await buildChanges({ app, scan: await scanRepository(app), dir })).changes.find((c) => c.kind === "working");
  assert.deepEqual(row.files.map((f) => f.path), ["api/orders.ts"]);
  assert.ok(row.parts.length, "the API route is a part that changed");
  assert.deepEqual(row.pagesBehind, ["/pricing"]);
  assert.deepEqual(row.pages, []);
});

test("a prompt sent from the garden, which no hook notes, takes the turn that began at the Stop before; the prompt before it doesn't", async (t) => {
  const { app, dir, write, commit, session } = await setup(t);
  await write("src/Home.tsx", "home\n");
  const c0 = await commit("Start", "2026-12-01T09:00:00Z");
  const first = Date.now() - 120000, stopped = first + 20000, sent = stopped + 40000;
  // The turn of the garden's prompt: noted from the last Stop, kept at its own
  const was = { at: stopped, began: stopped, head: c0, ...(await standing(app, null, dir)) };
  await write("src/Home.tsx", "hello\n");
  await keepTurn({ repo: app, keep: dir, session: "s1", was, now: await standing(app, null, dir), made: { paths: [] } });
  await session("s1", [
    prompt("p0", new Date(first).toISOString(), "Look around", { shell: true, commands: ["ls"] }),
    prompt("p1", new Date(sent).toISOString(), "Say hello", { shell: true, commands: ["sed -i '' s/home/hello/ src/Home.tsx"] }),
  ]);
  const { changes } = await buildChanges({ app, scan: null, dir });
  assert.deepEqual(changes.find((c) => c.id === "prompt:p0").files, []);
  assert.deepEqual(changes.find((c) => c.id === "prompt:p1").files.map((f) => f.path), ["src/Home.tsx"]);
});

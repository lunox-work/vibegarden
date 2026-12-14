import assert from "node:assert/strict";
import { test } from "node:test";
import { execFile } from "node:child_process";
import { mkdtemp, mkdir, writeFile, rm, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { promisify } from "node:util";
import { scanRepository } from "../src/scan.mjs";
import { blobHash, stableJson } from "../src/archive.mjs";
import { buildChanges, writeChanges, labelOf, promptLabel } from "../src/changes.mjs";

const exec = promisify(execFile);

// A small app in git, and an archive as src/archive.mjs writes it
async function setup(t) {
  const base = await realpath(await mkdtemp(join(tmpdir(), "vibegarden-changes-")));
  t.after(() => rm(base, { recursive: true, force: true }));
  const app = join(base, "app"), dir = join(base, "out", "changes");
  await mkdir(join(dir, "sessions"), { recursive: true });
  await mkdir(join(dir, "blobs"), { recursive: true });
  const git = (args, at) => exec("git", ["-C", app, ...args], { env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1", HOME: base, ...(at ? { GIT_AUTHOR_DATE: at, GIT_COMMITTER_DATE: at } : {}) } });
  const write = async (path, text) => { await mkdir(dirname(join(app, path)), { recursive: true }); await writeFile(join(app, path), text); };
  await mkdir(app);
  await git(["init", "-q", "-b", "main"]);
  await git(["config", "user.name", "Sam Lee"]);
  await git(["config", "user.email", "sam@example.com"]);
  const commit = async (message, at) => { await git(["add", "-A"]); await git(["commit", "-q", "-m", message], at); return (await git(["rev-parse", "HEAD"])).stdout.trim(); };
  const blob = async (text) => { const h = blobHash(text); await writeFile(join(dir, "blobs", h), text); return h; };
  const session = (id, prompts) => writeFile(join(dir, "sessions", `${id}.json`), stableJson({ version: 1, session: id, prompts }));
  return { app, dir, git, write, commit, blob, session };
}

const prompt = (id, at, text, extra = {}) => ({ id, at, branch: "main", cwd: "", text, images: 0, shell: false, edits: [], changes: [], commands: [], snapshot: {}, deltas: {}, ...extra });
const edit = (path, at, oldStart, oldLines, newLines, lines) => ({ path, at, hunks: [{ oldStart, oldLines, newStart: oldStart, newLines, lines }] });
const APP = `import { Routes, Route } from "react-router-dom";
import Home from "./pages/Home";
import About from "./pages/About";
export default function App() { return <Routes><Route path="/" element={<Home />} /><Route path="/about" element={<About />} /></Routes>; }
`;

test("a history of turns and commits: explained commits give way to their turns, others take them", async (t) => {
  const { app, dir, git, write, commit, blob, session } = await setup(t);
  await write("package.json", JSON.stringify({ name: "app", dependencies: { react: "^18.0.0", "react-router-dom": "^6.0.0" } }));
  await write("src/App.tsx", APP);
  await write("src/pages/Home.tsx", "home\n");
  await write("src/pages/About.tsx", "about\n");
  const c0 = await commit("Start", "2026-12-01T09:00:00Z");
  // The agent adds a FAQ in two turns; its commit holds exactly that
  await write("src/pages/About.tsx", "about\nfaq\nmore\n");
  const c1 = await commit("Add a FAQ", "2026-12-01T10:11:00Z");
  // The agent says hello on Home; the person adds "!" by hand before committing
  await write("src/pages/Home.tsx", "hello!\n");
  const c2 = await commit("Home greeting", "2026-12-01T10:25:00Z");
  // A sed the agent ran, committed by the person under a subject that says nothing
  await write("src/pages/About.tsx", "about\nfaq\nmost\n");
  const c3 = await commit("Changes", "2026-12-01T10:35:00Z");
  // A branch merged with a merge commit: one step
  await git(["switch", "-q", "-c", "feature"]);
  await write("src/pages/Extra.tsx", "extra\n");
  const f1 = await commit("Add an extra page", "2026-12-01T10:40:00Z");
  await git(["switch", "-q", "main"]);
  await git(["merge", "-q", "--no-ff", "-m", "Merge branch 'feature'", "feature"], "2026-12-01T10:45:00Z");
  const m = (await git(["rev-parse", "HEAD"])).stdout.trim();
  // The last turn, not committed
  await write("src/pages/Home.tsx", "hello!\ncontact\n");

  const about = { v0: await blob("about\n"), v1: await blob("about\nfaq\n"), v2: await blob("about\nfaq\nmore\n") };
  const home = { v0: await blob("home\n"), hand: await blob("hello!\n") };
  await session("s1", [
    prompt("p1", "2026-12-01T10:00:00.000Z", "Which page is the about page?"),
    prompt("p2", "2026-12-01T10:01:00.000Z", "Add a FAQ to the about page. Keep it short.", { edits: ["src/pages/About.tsx"], deltas: { "src/pages/About.tsx": about.v0 },
      changes: [edit("src/pages/About.tsx", "2026-12-01T10:02:00.000Z", 1, 1, 2, [" about", "+faq"])] }),
    prompt("p3", "2026-12-01T10:05:00.000Z", "ok continue", { edits: ["src/pages/About.tsx"], snapshot: { "src/pages/About.tsx": about.v1 },
      changes: [edit("src/pages/About.tsx", "2026-12-01T10:06:00.000Z", 1, 2, 3, [" about", " faq", "+more"])] }),
    prompt("p4", "2026-12-01T10:10:00.000Z", "Commit this please", { shell: true, commands: ["git commit -am faq"], snapshot: { "src/pages/About.tsx": about.v2 } }),
    prompt("p5", "2026-12-01T10:20:00.000Z", "Make the home page say hello", { edits: ["src/pages/Home.tsx"], snapshot: { "src/pages/About.tsx": about.v2 }, deltas: { "src/pages/Home.tsx": home.v0 },
      changes: [edit("src/pages/Home.tsx", "2026-12-01T10:21:00.000Z", 1, 1, 1, ["-home", "+hello"])] }),
    prompt("p6", "2026-12-01T10:30:00.000Z", "Use sed to change more to most in the about page", { shell: true, commands: ["sed -i '' s/more/most/ src/pages/About.tsx"],
      snapshot: { "src/pages/About.tsx": about.v2, "src/pages/Home.tsx": home.hand } }),
    prompt("p7", "2026-12-01T10:50:00.000Z", "Add a contact line to the home page", { edits: ["src/pages/Home.tsx"],
      snapshot: { "src/pages/About.tsx": await blob("about\nfaq\nmost\n"), "src/pages/Home.tsx": home.hand },
      changes: [edit("src/pages/Home.tsx", "2026-12-01T10:51:00.000Z", 1, 1, 2, [" hello!", "+contact"])] }),
  ]);
  // A session that only asked: not in the history
  await session("s2", [prompt("q1", "2026-12-01T11:00:00.000Z", "What does this app do?")]);

  const history = await buildChanges({ app, scan: await scanRepository(app), dir });
  const short = history.changes.map((c) => [c.id, c.label, c.labelFrom, c.prompts.map((p) => p.id), c.commit ?? null, `+${c.added} -${c.removed}`]);
  assert.deepEqual(short, [
    ["turn:p7", "Add a contact line to the home page", "prompt", ["p7"], null, "+1 -0"],
    [`commit:${m}`, "Merge branch 'feature'", "subject", [], null, "+1 -0"],
    [`commit:${c3}`, "Use sed to change more to most in the about page", "prompt", ["p6"], null, "+1 -1"],
    [`commit:${c2}`, "Home greeting", "subject", ["p5"], null, "+1 -1"],
    ["turn:p3", "Add a FAQ to the about page", "prompt", ["p3", "p4"], c1, "+1 -0"],
    ["turn:p2", "Add a FAQ to the about page", "prompt", ["p1", "p2"], c1, "+1 -0"],
    [`commit:${c0}`, "Start", "subject", [], null, "+7 -0"],
  ]);
  const by = Object.fromEntries(history.changes.map((c) => [c.id, c]));
  assert.deepEqual(by["turn:p2"].pages, ["/about"]);
  // What is on the page: its own files this change touched
  assert.deepEqual(by["turn:p2"].byPage, { "/about": { files: ["src/pages/About.tsx"] } });
  assert.deepEqual(by[`commit:${m}`].commits, [f1, m]);
  assert.deepEqual(by[`commit:${c2}`].recipe, { commit: c2 });
  // A turn's code: the commit it started from and what it left
  assert.deepEqual(by["turn:p3"].recipe, { base: c0, files: { "src/pages/About.tsx": about.v2 } });
  assert.deepEqual(by["turn:p7"].recipe, { base: m, files: { "src/pages/Home.tsx": blobHash("hello!\ncontact\n") } });

  // Built again: the same bytes
  assert.equal(await writeChanges(dir, history), true);
  assert.equal(await writeChanges(dir, await buildChanges({ app, scan: await scanRepository(app), dir })), false);
});

test("a turn whose start no commit or earlier turn holds says it can't be rebuilt", async (t) => {
  const { app, dir, write, commit, blob, session } = await setup(t);
  await write("a.txt", "one\n");
  await commit("Start", "2026-12-01T09:00:00Z");
  await session("s1", [prompt("p1", "2026-12-01T10:00:00.000Z", "Change the first line of a.txt to two", { edits: ["a.txt"],
    deltas: { "a.txt": await blob("edited by hand first\n") }, changes: [edit("a.txt", "2026-12-01T10:01:00.000Z", 1, 1, 1, ["-edited by hand first", "+two"])] })]);
  const [change] = (await buildChanges({ app, scan: null, dir })).changes;
  assert.equal(change.id, "turn:p1");
  assert.deepEqual(change.recipe, { cannot: "It started from code no commit holds" });
});

test("a short reply with no change before it takes the ask folded into its change", async (t) => {
  const { app, dir, write, commit, blob, session } = await setup(t);
  await write("a.txt", "one\n");
  await commit("Start", "2026-12-01T09:00:00Z");
  await session("s1", [
    prompt("p1", "2026-12-01T10:00:00.000Z", "Plan how to make the footer darker and bolder"),
    prompt("p2", "2026-12-01T10:05:00.000Z", "continue", { edits: ["a.txt"], deltas: { "a.txt": await blob("one\n") },
      changes: [edit("a.txt", "2026-12-01T10:06:00.000Z", 1, 1, 1, ["-one", "+two"])] }),
  ]);
  const [change] = (await buildChanges({ app, scan: null, dir })).changes;
  assert.deepEqual([change.label, change.prompts.map((p) => p.id)], ["Plan how to make the footer darker and bolder", ["p1", "p2"]]);
});

test("labels: a prompt's first sentence, a leading ok dropped, cut on a word; what changed when nothing says it", () => {
  assert.equal(promptLabel("ok, also add one about fees"), "Also add one about fees");
  assert.equal(promptLabel("Make the hero friendlier. Then check mobile."), "Make the hero friendlier");
  assert.equal(promptLabel(`yes ${"word ".repeat(30)}`), `${"Word word word word word word word word word word word word word word word word".slice(0, 80)}…`);
  assert.equal(labelOf({ subject: "Changes", pages: ["/a", "/b", "/c", "/d"] }), "Changed /a, /b, /c and 1 more");
  assert.equal(labelOf({ subject: "Changes", parts: [{ kind: "table", name: "plans" }] }), "Changed table plans");
  assert.equal(labelOf({ subject: "Add pricing" }), "Add pricing");
});

test("outside git: no changes, never an error", async (t) => {
  const base = await mkdtemp(join(tmpdir(), "vibegarden-changes-nogit-"));
  t.after(() => rm(base, { recursive: true, force: true }));
  assert.deepEqual(await buildChanges({ app: base, scan: null, dir: join(base, "changes") }), { version: 1, changes: [] });
});

test("a pull request merged on GitHub is labelled by its title, a branch merged by hand by its subject", async (t) => {
  const { app, dir, git, write, commit } = await setup(t);
  await write("README.md", "hello\n");
  await commit("Start", "2026-12-01T10:00:00Z");
  for (const [branch, message, at] of [["faq", "Merge pull request #7 from sam/faq\n\nAdd a FAQ to the about page", "2026-12-01T11:00:00Z"], ["notes", "Merge branch 'notes'", "2026-12-01T12:00:00Z"]]) {
    await git(["checkout", "-q", "-b", branch, "main"]);
    await write(`${branch}.md`, `${branch}\n`);
    await commit(`Work on ${branch}`, at);
    await git(["checkout", "-q", "main"]);
    await git(["merge", "-q", "--no-ff", "-m", message, branch], at);
  }
  const { changes } = await buildChanges({ app, scan: null, dir });
  assert.deepEqual(changes.map((c) => [c.label, c.subject]), [
    ["Merge branch 'notes'", "Merge branch 'notes'"],
    ["Add a FAQ to the about page", "Merge pull request #7 from sam/faq"],
    ["Start", "Start"],
  ]);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { execFile } from "node:child_process";
import { mkdtemp, mkdir, writeFile, rm, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { promisify } from "node:util";
import { scanRepository } from "../src/scan.mjs";
import { blobHash, readBlob, stableJson } from "../src/archive.mjs";
import { buildChanges, writeChanges, labelOf, changesForGraph, PROMPT_SHOWN } from "../src/changes.mjs";
import { originOf } from "../src/last-change.mjs";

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

test("a history of prompts and commits: every prompt with what it changed, a commit for what no prompt made", async (t) => {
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
  const short = history.changes.map((c) => [c.id, c.kind === "prompt" ? c.text : c.label, c.files.map((f) => f.path), c.landed ?? null, `+${c.added} -${c.removed}`]);
  assert.deepEqual(short, [
    ["prompt:q1", "What does this app do?", [], null, "+0 -0"],
    ["prompt:p7", "Add a contact line to the home page", ["src/pages/Home.tsx"], [], "+1 -0"],
    [`commit:${m}`, "Merge branch 'feature'", ["src/pages/Extra.tsx"], null, "+1 -0"],
    // The sed it ran: the file its command names, in the commit after it
    ["prompt:p6", "Use sed to change more to most in the about page", ["src/pages/About.tsx"], [c3], "+1 -1"],
    // The person's "!" on top is in the same file: the prompt's
    ["prompt:p5", "Make the home page say hello", ["src/pages/Home.tsx"], [c2], "+1 -1"],
    ["prompt:p4", "Commit this please", [], null, "+0 -0"],
    ["prompt:p3", "ok continue", ["src/pages/About.tsx"], [c1], "+1 -0"],
    ["prompt:p2", "Add a FAQ to the about page. Keep it short.", ["src/pages/About.tsx"], [c1], "+1 -0"],
    ["prompt:p1", "Which page is the about page?", [], null, "+0 -0"],
    [`commit:${c0}`, "Start", ["package.json", "src/App.tsx", "src/pages/About.tsx", "src/pages/Home.tsx"], null, "+7 -0"],
  ]);
  const by = Object.fromEntries(history.changes.map((c) => [c.id, c]));
  assert.equal(by["prompt:p7"].uncommitted, true);
  assert.equal(by["prompt:p2"].uncommitted, undefined);
  assert.equal(by["prompt:p1"].agent, "claude-code");
  assert.deepEqual(by["prompt:p2"].pages, ["/about"]);
  // What is on the page: its own files this prompt touched
  assert.deepEqual(by["prompt:p2"].byPage, { "/about": { files: ["src/pages/About.tsx"] } });
  assert.equal(by["prompt:p1"].pages, undefined, "a question changed no page");
  assert.deepEqual(by[`commit:${m}`].commits, [f1, m]);
  assert.deepEqual(by[`commit:${c0}`].recipe, { commit: c0 });
  assert.deepEqual(by["prompt:p6"].recipe, { commit: c3 });
  // A turn's code: the commit it started from and what it left
  assert.deepEqual(by["prompt:p3"].recipe, { base: c0, before: { "src/pages/About.tsx": about.v1 }, files: { "src/pages/About.tsx": about.v2 } });
  assert.deepEqual(by["prompt:p7"].recipe, { base: m, files: { "src/pages/Home.tsx": blobHash("hello!\ncontact\n") } });
  assert.equal(await readBlob(dir, by["prompt:p7"].recipe.files["src/pages/Home.tsx"]), "hello!\ncontact\n");
  assert.equal(by["prompt:p1"].recipe, undefined);

  // Built again: the same bytes
  assert.equal(await writeChanges(dir, history), true);
  assert.equal(await writeChanges(dir, await buildChanges({ app, scan: await scanRepository(app), dir })), false);
});

test("a turn's recipe carries what its session had changed and not committed, on both sides", async (t) => {
  const { app, dir, write, commit, blob, session } = await setup(t);
  await write("card.js", "card\n");
  await write("jobs.js", "jobs\n");
  await write("same.js", "same\n");
  const c0 = await commit("Start", "2026-12-01T09:00:00Z");
  const jobs = await blob("jobs\nlabel\n"), card = await blob("card\nlabel\n"), added = await blob("new\n"), same = await blob("same\n");
  await session("s1", [
    prompt("p1", "2026-12-01T10:00:00.000Z", "Show a label", { edits: ["card.js", "jobs.js"], deltas: { "card.js": await blob("card\n"), "jobs.js": await blob("jobs\n"), "new.js": null },
      changes: [edit("card.js", "2026-12-01T10:01:00.000Z", 1, 1, 2, [" card", "+label"]), edit("jobs.js", "2026-12-01T10:01:00.000Z", 1, 1, 2, [" jobs", "+label"]),
        { path: "new.js", at: "2026-12-01T10:01:00.000Z", hunks: [], content: added }] }),
    prompt("p2", "2026-12-01T10:05:00.000Z", "smaller please", { edits: ["card.js"], snapshot: { "card.js": card, "jobs.js": jobs, "new.js": added, "same.js": same },
      changes: [edit("card.js", "2026-12-01T10:06:00.000Z", 1, 2, 2, [" card", "-label", "+small"])] }),
  ]);
  const { changes } = await buildChanges({ app, scan: null, dir });
  assert.deepEqual(changes.find((c) => c.id === "prompt:p2").recipe, {
    base: c0, before: { "card.js": card, "jobs.js": jobs, "new.js": added }, files: { "card.js": blobHash("card\nsmall\n"), "jobs.js": jobs, "new.js": added },
  });
});

test("a turn whose start no commit or earlier turn holds says it can't be rebuilt", async (t) => {
  const { app, dir, write, commit, blob, session } = await setup(t);
  await write("a.txt", "one\n");
  await commit("Start", "2026-12-01T09:00:00Z");
  await session("s1", [prompt("p1", "2026-12-01T10:00:00.000Z", "Change the first line of a.txt to two", { edits: ["a.txt"],
    deltas: { "a.txt": await blob("edited by hand first\n") }, changes: [edit("a.txt", "2026-12-01T10:01:00.000Z", 1, 1, 1, ["-edited by hand first", "+two"])] })]);
  const [change] = (await buildChanges({ app, scan: null, dir })).changes;
  assert.equal(change.id, "prompt:p1");
  assert.deepEqual(change.recipe, { cannot: "It started from code no commit holds" });
});

test("a commit's label: its subject, else what it changed; a long prompt cut on the graph", () => {
  const long = "x".repeat(PROMPT_SHOWN + 50);
  const [shown] = changesForGraph({ changes: [{ id: "prompt:p", kind: "prompt", text: long, recipe: { commit: "a" } }] });
  assert.equal(shown.text, `${"x".repeat(PROMPT_SHOWN)}…`);
  assert.equal("recipe" in shown, false);
  assert.equal(labelOf({ subject: "Changes", pages: ["/a", "/b", "/c", "/d"] }), "Changed /a, /b, /c and 1 more");
  assert.equal(labelOf({ subject: "Changes", parts: [{ kind: "table", name: "plans" }] }), "Changed table plans");
  assert.equal(labelOf({ subject: "Add pricing" }), "Add pricing");
});

test("outside git: no changes, never an error", async (t) => {
  const base = await mkdtemp(join(tmpdir(), "vibegarden-changes-nogit-"));
  t.after(() => rm(base, { recursive: true, force: true }));
  assert.deepEqual(await buildChanges({ app: base, scan: null, dir: join(base, "changes") }), { version: 2, changes: [] });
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

test("a commit links to where the repository lives: its origin, or a local mirror's own origin", async (t) => {
  const { app, dir, git, write, commit } = await setup(t);
  await write("README.md", "hello\n");
  const c0 = await commit("Start", "2026-12-01T10:00:00Z");
  assert.equal((await buildChanges({ app, scan: null, dir })).changes[0].url, undefined, "no origin, no link");
  // A clone of a mirror on this machine, the mirror cloned from GitHub
  const mirror = join(dirname(app), "mirror.git");
  await exec("git", ["clone", "-q", "--bare", app, mirror]);
  await exec("git", ["-C", mirror, "remote", "set-url", "origin", "git@github.com:sam/app.git"]);
  await git(["remote", "add", "origin", mirror]);
  assert.equal(await originOf(app), "git@github.com:sam/app.git");
  assert.equal((await buildChanges({ app, scan: null, dir })).changes[0].url, `https://github.com/sam/app/commit/${c0}`);
});

test("a part every page shows round it, in their layout, changes every page under it; a helper they share changes none", async (t) => {
  const { app, dir, write, commit } = await setup(t);
  await write("package.json", JSON.stringify({ name: "app", dependencies: { react: "^18.0.0", "react-router-dom": "^6.0.0" } }));
  await write("src/App.tsx", `import { Routes, Route } from "react-router-dom";
import Shell from "./components/Shell";
import Home from "./pages/Home";
import About from "./pages/About";
import Login from "./pages/Login";
export default function App() { return <Routes><Route element={<Shell />}><Route path="/" element={<Home />} /><Route path="/about" element={<About />} /></Route><Route path="/login" element={<Login />} /></Routes>; }
`);
  await write("src/components/Shell.tsx", `import Header from "./Header";\nexport default function Shell() { return <><Header /></>; }\n`);
  await write("src/components/Header.tsx", "import { stamp } from \"../lib/format\";\nexport default function Header() { return <nav>{stamp()}</nav>; }\n");
  await write("src/lib/format.ts", "export const stamp = () => \"\";\n");
  for (const name of ["Home", "About", "Login"]) await write(`src/pages/${name}.tsx`, `export default function ${name}() { return null; }\n`);
  await commit("Start", "2026-12-01T09:00:00Z");
  await write("src/components/Header.tsx", "import { stamp } from \"../lib/format\";\nexport default function Header() { return <nav className=\"on\">{stamp()}</nav>; }\n");
  await commit("Light the header link", "2026-12-01T10:00:00Z");
  await write("src/lib/format.ts", "export const stamp = () => \"\";\nexport const unused = 1;\n");
  await commit("Add a helper", "2026-12-01T11:00:00Z");
  const [helper, header] = (await buildChanges({ app, scan: await scanRepository(app), dir })).changes;
  assert.deepEqual(header.pages, ["/", "/about"], "the sign-in page has no header");
  assert.deepEqual(header.byPage["/about"], { files: ["src/components/Header.tsx"] });
  assert.deepEqual(helper.pages, [], "a shared helper draws nothing itself");
});

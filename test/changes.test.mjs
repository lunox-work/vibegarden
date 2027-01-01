import assert from "node:assert/strict";
import { test } from "node:test";
import { execFile } from "node:child_process";
import { mkdtemp, mkdir, writeFile, readFile, chmod, rm, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { promisify } from "node:util";
import { scanRepository } from "../src/scan.mjs";
import { blobHash, readBlob, stableJson } from "../src/archive.mjs";
import { branchOf, buildChanges, mainsPrint, writeChanges, labelOf, changesForGraph, PROMPT_SHOWN, whatChanged } from "../src/changes.mjs";
import { originOf, pageFiles } from "../src/last-change.mjs";
import { codeReach } from "../src/code-reach.mjs";
import { appContext } from "../src/routes/files.mjs";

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
  // A commit's recipe names its first parent, the version before it; a root has none
  assert.deepEqual(by[`commit:${c0}`].recipe, { commit: c0 });
  assert.deepEqual(by[`commit:${m}`].recipe, { commit: m, parent: c3 });
  assert.deepEqual(by["prompt:p6"].recipe, { commit: c3, parent: c2 });
  assert.equal(history.more, false);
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

test("a stylesheet a page imports is never read as code, and a statement cut short as it is typed stops nothing", async (t) => {
  const { app, dir, write, commit } = await setup(t);
  await write("package.json", JSON.stringify({ dependencies: { "react-router-dom": "6", "@supabase/supabase-js": "2" } }));
  await write("src/App.tsx", APP);
  await write("src/styles/theme.css", ".note { font-family:\nvar(--font-body); }\n");
  await write("src/pages/Home.tsx", 'import "../styles/theme.css";\nimport "./typing";\nimport { supabase } from "../client";\nexport default function Home() { supabase.functions.invoke("hello"); return null; }\n');
  await write("src/pages/typing.ts", "export const done = 1;\nconst\n");
  await write("src/pages/About.tsx", "export default function About() { return null; }\n");
  await write("src/client.ts", 'import { createClient } from "@supabase/supabase-js";\nexport const supabase = createClient("", "");\n');
  await write("supabase/functions/hello/index.ts", "Deno.serve(() => new Response('hi'));\n");
  await commit("Start");
  const { changes } = await buildChanges({ app, scan: await scanRepository(app), dir });
  assert.deepEqual(changes.map((c) => c.subject ?? c.label), ["Start"]);
});

test("only scripts, components and MDX are read as code: a catalogue of translations has no parts, a page in MDX has its imports", async () => {
  const texts = {
    "src/App.tsx": 'import { messages } from "../locales/en/messages.po";\nexport const App = () => messages;\n',
    "locales/en/messages.po": Array.from({ length: 300 }, (_, i) => `#: src/App.tsx:${i}\nmsgid "word ${i}"\nmsgstr "word ${i}"\n`).join("\n"),
    "src/guide.mdx": 'import { Plans } from "./Plans";\n\n# Guide\n\n<Plans />\n',
    "src/Plans.tsx": 'export const Plans = () => fetch("/api/plans");\n',
  };
  const reach = codeReach(appContext("/app", Object.keys(texts), new Map(Object.entries(texts))));
  assert.equal((await reach.at("locales/en/messages.po")).units.length, 0);
  assert.ok((await reach.from([{ file: "src/App.tsx" }])).units.has("src/App.tsx"));
  assert.ok((await reach.from([{ file: "src/guide.mdx" }])).paths.has("/api/plans"), "what a page in MDX imports is followed");
});

test("outside git: no changes, never an error", async (t) => {
  const base = await mkdtemp(join(tmpdir(), "vibegarden-changes-nogit-"));
  t.after(() => rm(base, { recursive: true, force: true }));
  assert.deepEqual(await buildChanges({ app: base, scan: null, dir: join(base, "changes") }), { version: 2, changes: [], more: false });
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

// What git itself says a merge brought in
const gitFolded = async (git, sha) => (await git(["rev-list", "--reverse", `${sha}^1..${sha}`])).stdout.split("\n").filter(Boolean);

test("read from a monorepo's root, a change to the web app names its pages, and one to an app it takes nothing from isn't its own", async (t) => {
  const { app, dir, write, commit } = await setup(t);
  await write("package.json", JSON.stringify({ name: "shop", private: true, workspaces: ["apps/*"] }));
  await write("apps/api/package.json", JSON.stringify({ name: "api" }));
  await write("apps/api/src/pages/About.tsx", "not a page\n");
  await write("apps/web/package.json", JSON.stringify({ name: "web", dependencies: { react: "^18.0.0", "react-router-dom": "^6.0.0" } }));
  await write("apps/web/src/App.tsx", APP);
  await write("apps/web/src/pages/Home.tsx", "home\n");
  await write("apps/web/src/pages/About.tsx", "about\n");
  await commit("Start", "2026-12-01T09:00:00Z");
  await write("apps/web/src/pages/About.tsx", "about us\n");
  await commit("Say more about us", "2026-12-01T10:00:00Z");
  await write("apps/api/src/pages/About.tsx", "still not a page\n");
  await commit("Change the API", "2026-12-01T11:00:00Z");
  const scan = await scanRepository(app);
  assert.equal(scan.app, "apps/web");
  const { changes } = await buildChanges({ app, scan, dir });
  assert.deepEqual(changes.map((c) => [c.label, c.pages]), [["Say more about us", ["/about"]], ["Start", ["/", "/about"]]]);
  assert.deepEqual(changes[0].files.map((f) => f.path), ["apps/web/src/pages/About.tsx"], "its files are named as git names them");
});

test("nested merges: each merge's commits are the ones git lists, in git's order", async (t) => {
  const { app, dir, git, write, commit } = await setup(t);
  let minute = 0;
  const now = () => new Date(Date.UTC(2026, 11, 1, 9, minute++)).toISOString();
  const add = async (name) => { await write(`${name}.txt`, `${name}\n`); return commit(`Add ${name}`, now()); };
  const merge = async (branch) => { await git(["merge", "-q", "--no-ff", "-m", `Merge branch '${branch}'`, branch], now()); return (await git(["rev-parse", "HEAD"])).stdout.trim(); };
  await add("c0");
  // A branch with a branch of its own merged into it
  await git(["switch", "-q", "-c", "a"]);
  await add("a1");
  await git(["switch", "-q", "-c", "b"]);
  await add("b1");
  await git(["switch", "-q", "a"]);
  await add("a2");
  await merge("b");
  await git(["switch", "-q", "main"]);
  await add("c1");
  // A branch started before the first merge, merged after it
  await git(["switch", "-q", "-c", "c"]);
  await add("x1");
  await git(["switch", "-q", "main"]);
  const m1 = await merge("a");
  // A branch that took main in before it was merged back
  await git(["switch", "-q", "-c", "d"]);
  await add("d1");
  await git(["switch", "-q", "main"]);
  await add("c2");
  const m2 = await merge("c");
  await git(["switch", "-q", "d"]);
  await merge("main");
  await add("d2");
  await git(["switch", "-q", "main"]);
  await add("c3");
  const m3 = await merge("d");

  const { changes } = await buildChanges({ app, scan: null, dir });
  const by = Object.fromEntries(changes.map((c) => [c.id, c]));
  for (const sha of [m1, m2, m3]) {
    const want = await gitFolded(git, sha);
    assert.ok(want.length > 1);
    assert.deepEqual(by[`commit:${sha}`].commits, want);
  }
  assert.equal(by[`commit:${m1}`].commits.length, 5, "both branches' commits, the inner merge and the merge");
  assert.equal(changes.filter((c) => c.commits).length, 3, "only merges carry commits");
});

// A history written in one go: `merges` branches of one commit each, merged
// one after another, a commit a minute
async function manyMerges(app, merges) {
  const lines = [];
  const who = (n) => `committer Sam Lee <sam@example.com> ${1764579600 + n * 60} +0000`;
  const data = (text) => `data ${Buffer.byteLength(text)}\n${text}`;
  let mark = 0, tick = 0;
  lines.push("commit refs/heads/main", `mark :${++mark}`, who(tick++), data("Start"), "M 100644 inline start.txt", data("start\n"));
  for (let i = 0; i < merges; i++) {
    const main = mark;
    lines.push("commit refs/heads/side", `mark :${++mark}`, who(tick++), data(`Work ${i}`), `from :${main}`, `M 100644 inline side-${i}.txt`, data(`${i}\n`));
    lines.push("commit refs/heads/main", `mark :${++mark}`, who(tick++), data(`Merge ${i}`), `from :${main}`, `merge :${mark - 1}`, `M 100644 inline side-${i}.txt`, data(`${i}\n`));
  }
  await new Promise((done, fail) => {
    const child = execFile("git", ["-C", app, "fast-import", "--quiet"], (error) => (error ? fail(error) : done()));
    child.stdin.end(lines.join("\n") + "\n");
  });
}

test("a history of 300 merges is read with as many git processes as one of 3", async (t) => {
  const small = await setup(t), big = await setup(t), warm = await setup(t);
  await manyMerges(warm.app, 3);
  await manyMerges(small.app, 3);
  await manyMerges(big.app, 300);
  // Every git process in this test goes through a script that counts it
  const real = (await exec("which", ["git"])).stdout.trim(), bin = join(dirname(big.app), "bin"), tally = join(bin, "tally");
  await mkdir(bin);
  await writeFile(join(bin, "git"), `#!/bin/sh\necho x >> "${tally}"\nexec "${real}" "$@"\n`);
  await chmod(join(bin, "git"), 0o755);
  // Run once before anything is counted: the first run of a script just
  // written can wait many seconds on the system's own check of it
  await exec(join(bin, "git"), ["--version"], { timeout: 120000 }).catch(() => {});
  const path = process.env.PATH;
  const counted = async ({ app, dir }) => {
    await writeFile(tally, "");
    process.env.PATH = `${bin}:${path}`;
    try {
      const history = await buildChanges({ app, scan: null, dir });
      return { history, calls: (await readFile(tally, "utf8")).split("\n").filter(Boolean).length };
    } finally {
      process.env.PATH = path;
    }
  };
  // And once the way it is counted, on a repository of its own so the two
  // counted are both first reads, its count dropped: the first such run is
  // the one slowed down, and under load its origin lookup outran its
  // 3 s limit before the script could count it
  await counted(warm);
  const few = await counted(small), many = await counted(big);
  assert.equal(few.history.changes.length, 4);
  assert.equal(many.history.changes.length, 301);
  assert.ok(few.calls > 0, "the processes were counted");
  assert.equal(many.calls, few.calls, `${many.calls} git processes for 300 merges, ${few.calls} for 3`);
  // Each merge brought in its branch's one commit
  const merges = many.history.changes.filter((c) => c.commits);
  assert.equal(merges.length, 300);
  assert.ok(merges.every((c) => c.commits.length === 2 && `commit:${c.commits[1]}` === c.id));
  assert.deepEqual(merges[0].commits, await gitFolded(big.git, merges[0].id.slice("commit:".length)));
  assert.equal(many.history.more, false);
  // Built again with no commit since, git isn't asked for the log or a file
  // already asked about; a commit since and it is
  const again = await counted(big);
  assert.ok(again.calls < many.calls, `${again.calls} git processes again, ${many.calls} the first time`);
  assert.deepEqual(again.history, many.history);
  await big.git(["commit", "-q", "--allow-empty", "-m", "Nothing yet"]);
  await writeFile(join(big.app, "new.txt"), "new\n");
  await big.git(["add", "new.txt"]);
  await big.git(["commit", "-q", "-m", "A new file"]);
  assert.equal((await counted(big)).history.changes[0].label, "A new file");
});

const shortOf = (c) => [c.id, c.kind === "prompt" ? c.text : c.label, c.files, c.landed ?? null, c.commits ?? null];

test("a limit reads the newest steps and says whether there are more; what it lists is what the full history lists", async (t) => {
  const { app, dir, git, write, commit, blob, session } = await setup(t);
  await write("a.txt", "one\n");
  await commit("Start", "2026-12-01T09:00:00Z");
  await write("b.txt", "b\n");
  await commit("Add b", "2026-12-01T10:00:00Z");
  await git(["switch", "-q", "-c", "side"]);
  await write("side.txt", "side\n");
  await commit("Work on the side", "2026-12-01T10:30:00Z");
  await git(["switch", "-q", "main"]);
  await git(["merge", "-q", "--no-ff", "-m", "Merge branch 'side'", "side"], "2026-12-01T11:00:00Z");
  const c2 = (await git(["rev-parse", "HEAD"])).stdout.trim();
  await write("a.txt", "one\ntwo\n");
  await write("c.txt", "c\n");
  const c3 = await commit("Changes", "2026-12-01T12:00:00Z");

  const full = await buildChanges({ app, scan: null, dir });
  assert.equal(full.more, false);
  assert.equal(full.changes.length, 4);
  const two = await buildChanges({ app, scan: null, dir, limit: 2 });
  assert.equal(two.more, true);
  assert.deepEqual(two.changes.map((c) => c.id), [`commit:${c3}`, `commit:${c2}`]);
  assert.deepEqual(two.changes, full.changes.slice(0, 2), "the same entries, recipes and a merge's commits included");
  assert.deepEqual(two.changes[1].commits, await gitFolded(git, c2));
  // A limit at the end, and one past it: the whole history, no more
  for (const limit of [4, 50]) assert.deepEqual(await buildChanges({ app, scan: null, dir, limit }), full);
  assert.equal((await buildChanges({ app, scan: null, dir, limit: 3 })).more, true);

  // With prompts, all typed inside the window
  const one = await blob("one\n");
  await session("s1", [
    prompt("p1", "2026-12-01T11:30:00.000Z", "What is in a.txt?"),
    prompt("p2", "2026-12-01T11:40:00.000Z", "Add a second line to a.txt", { edits: ["a.txt"], deltas: { "a.txt": one },
      changes: [edit("a.txt", "2026-12-01T11:41:00.000Z", 1, 1, 2, [" one", "+two"])] }),
    prompt("p3", "2026-12-01T12:30:00.000Z", "Thanks"),
  ]);
  const fullWith = await buildChanges({ app, scan: null, dir }), twoWith = await buildChanges({ app, scan: null, dir, limit: 2 });
  assert.deepEqual(twoWith.changes.map((c) => c.id), ["prompt:p3", `commit:${c3}`, "prompt:p2", "prompt:p1", `commit:${c2}`]);
  assert.deepEqual(twoWith.changes.map(shortOf), fullWith.changes.slice(0, twoWith.changes.length).map(shortOf));
  const p2 = twoWith.changes.find((c) => c.id === "prompt:p2");
  assert.deepEqual(p2.landed, [c3]);
  // Every step is said with its time, one a prompt wrote whole (no row of its own) too
  assert.deepEqual(full.commits.map(([sha]) => sha), (await git(["log", "--first-parent", "--format=%H"])).stdout.trim().split("\n"));
  assert.ok(full.commits.every(([, at]) => Number.isFinite(at)));
  assert.deepEqual(twoWith.changes.find((c) => c.id === `commit:${c3}`).files.map((f) => f.path), ["c.txt"], "the prompt's file is the prompt's");
  // Its base is inside the window here, so its recipe is the full build's too
  assert.deepEqual(p2.recipe, { base: c2, files: { "a.txt": blobHash("one\ntwo\n") } });
  assert.deepEqual(p2.recipe, fullWith.changes.find((c) => c.id === "prompt:p2").recipe);
});

test("a prompt typed before a limited build's oldest step is left out, and takes no file from a step in it", async (t) => {
  const { app, dir, write, commit, blob, session } = await setup(t);
  await write("a.txt", "one\n");
  const c0 = await commit("Start", "2026-12-01T09:00:00Z");
  await write("b.txt", "b\n");
  await commit("Add b", "2026-12-01T10:00:00Z");
  await write("a.txt", "one\nthree\n");
  const c2 = await commit("A third line", "2026-12-01T11:00:00Z");
  await write("b.txt", "b\nb\n");
  const c3 = await commit("More b", "2026-12-01T12:00:00Z");
  // Typed before the first commit, which holds its work; a.txt changes again in the window
  await session("s1", [
    prompt("old", "2026-12-01T08:00:00.000Z", "Start a.txt with one", { edits: ["a.txt"], deltas: { "a.txt": null },
      changes: [{ path: "a.txt", at: "2026-12-01T08:01:00.000Z", hunks: [], content: await blob("one\n") }] }),
    prompt("asked", "2026-12-01T08:30:00.000Z", "Is that all?"),
    prompt("new", "2026-12-01T11:30:00.000Z", "And now?"),
  ]);
  const full = await buildChanges({ app, scan: null, dir });
  assert.deepEqual(full.changes.find((c) => c.id === "prompt:old").landed, [c0]);
  const { changes, more } = await buildChanges({ app, scan: null, dir, limit: 2 });
  assert.equal(more, true);
  assert.deepEqual(changes.map((c) => c.id), [`commit:${c3}`, "prompt:new", `commit:${c2}`]);
  assert.deepEqual(changes.find((c) => c.id === `commit:${c2}`).files.map((f) => f.path), ["a.txt"]);
  assert.deepEqual(changes.map(shortOf), full.changes.slice(0, 3).map(shortOf));
});

test("a shallow clone, whose oldest commits name parents it doesn't hold, is read without an error", async (t) => {
  const { app, dir, git, write, commit } = await setup(t);
  await write("a.txt", "a\n");
  await commit("Start", "2026-12-01T09:00:00Z");
  await git(["switch", "-q", "-c", "side"]);
  await write("s1.txt", "s\n");
  await commit("Side one", "2026-12-01T09:10:00Z");
  await write("s2.txt", "s\n");
  const s2 = await commit("Side two", "2026-12-01T09:20:00Z");
  await git(["switch", "-q", "main"]);
  await write("b.txt", "b\n");
  await commit("Add b", "2026-12-01T09:30:00Z");
  await git(["merge", "-q", "--no-ff", "-m", "Merge branch 'side'", "side"], "2026-12-01T09:40:00Z");
  const m = (await git(["rev-parse", "HEAD"])).stdout.trim();
  const shallow = join(dirname(app), "shallow");
  await exec("git", ["clone", "-q", "--depth", "2", `file://${app}`, shallow]);
  const { changes } = await buildChanges({ app: shallow, scan: null, dir });
  assert.equal(changes[0].id, `commit:${m}`);
  assert.deepEqual(changes[0].commits, [s2, m], "the commits of the branch the clone holds");
  assert.deepEqual(changes[0].commits, (await exec("git", ["-C", shallow, "rev-list", "--reverse", `${m}^1..${m}`])).stdout.split("\n").filter(Boolean));
});

test("shared words, pictures and JSON change every page that shows them; a shared helper none", async (t) => {
  const page = (name, up = "..") => `import { plans } from "${up}/data/plans";\nimport en from "${up}/data/en.json";\nimport { money } from "${up}/data/money";\nexport default function ${name}() { return <main><img src="/hero.png" /><List from={fetch("/data/faqs.json")} />{plans[0].name}{en.hi}{money(9)}</main>; }\n`;
  const files = { "app/page.tsx": page("Home"), "app/plans/page.tsx": page("Plans", "../.."), "data/plans.ts": 'export const plans = [{ name: "Small team", price: 9 }];\n', "data/en.json": '{"hi":"Hello"}', "data/money.ts": "export function money(n) { return `${n} a month`; }\n", "public/hero.png": "picture", "public/data/faqs.json": "[]" };
  const ctx = { files: new Set(Object.keys(files)), aliases: [], read: async (file) => files[file] ?? null };
  const owned = await pageFiles(ctx, [{ path: "/", files: ["app/page.tsx"] }, { path: "/plans", files: ["app/plans/page.tsx"] }]);
  const pages = (file) => whatChanged([file], { owned, parts: [], calls: new Map() }).pages;
  for (const file of ["data/plans.ts", "data/en.json", "public/hero.png", "public/data/faqs.json"]) assert.deepEqual(pages(file), ["/", "/plans"], file);
  assert.deepEqual(pages("data/money.ts"), []);
});

test("the branch checked out is one change, from where it left main to its last commit; none on main, for one commit, or where nothing differs", async (t) => {
  const { app, dir, git, write, commit } = await setup(t), built = async (at = app) => (await buildChanges({ app: at, scan: await scanRepository(at), dir })).branch;
  const sha = async (name) => (await git(["rev-parse", name])).stdout.trim();
  await write("src/words.js", "export const a = 1;\n");
  await commit("Start", "2026-12-01T09:00:00Z");
  await git(["branch", "-M", "main"]);
  const start = await sha("HEAD");
  assert.equal(await built(), undefined, "on main");
  await git(["switch", "-q", "-c", "feat/plans"]);
  await write("src/words.js", "export const a = 2;\n");
  await commit("Two", "2026-12-01T09:10:00Z");
  assert.equal(await built(), undefined, "one commit is the latest change");
  await write("src/words.js", "export const a = 3;\n");
  await write("src/gone.js", "export const b = 1;\n");
  await commit("Three", "2026-12-01T09:20:00Z");
  await git(["rm", "-q", "src/gone.js"]);
  await commit("Four", "2026-12-01T09:30:00Z");
  const row = await built();
  assert.deepEqual([row.id, row.kind, row.label, row.of, row.ahead, row.at], ["branch:feat/plans", "branch", "feat/plans", "main", 3, "2026-12-01T09:30:00.000Z"]);
  assert.deepEqual(row.recipe, { commit: await sha("HEAD"), parent: start });
  assert.deepEqual(row.files, [{ path: "src/words.js", added: 1, removed: 1 }], "what came and went is in none of it");
  // Main goes on and is merged in: what came from it isn't the branch's. A main here that is behind doesn't count
  await git(["switch", "-q", "main"]);
  await write("src/other.js", "export const c = 1;\n");
  await commit("On main", "2026-12-01T09:40:00Z");
  const main = await sha("HEAD");
  await git(["switch", "-q", "feat/plans"]);
  await git(["merge", "-q", "--no-ff", "-m", "Merge main", "main"], "2026-12-01T09:50:00Z");
  await git(["update-ref", "refs/remotes/origin/main", main]);
  await git(["update-ref", "refs/heads/main", start]);
  const merged = await built();
  assert.deepEqual([merged.recipe.parent, merged.files.map((f) => f.path)], [main, ["src/words.js"]]);
  // Another name for main, as origin says
  await git(["update-ref", "refs/remotes/origin/feat/plans", "HEAD"]);
  await git(["symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/feat/plans"]);
  assert.equal(await built(), undefined, "the branch everyone works on is the main one");
  await git(["symbolic-ref", "-d", "refs/remotes/origin/HEAD"]);
  await git(["checkout", "-q", "--detach"]);
  assert.equal(await built(), undefined, "no branch checked out");
  await git(["switch", "-q", "feat/plans"]);
  await write("src/words.js", "export const a = 1;\n");
  await commit("Back", "2026-12-01T10:00:00Z");
  assert.equal(await built(), undefined, "nothing differs in the end");
});

test("where a branch left main is what a pull request would say, and the notes it has are its own", async (t) => {
  const { app, dir, git, write, commit } = await setup(t), built = async () => (await buildChanges({ app, scan: await scanRepository(app), dir })).branch;
  const note = (name) => `.vibegarden/changes/${name}.json`, sha = async (name) => (await git(["rev-parse", name])).stdout.trim();
  await write("src/words.js", "export const a = 1;\n");
  const start = await commit("Start", "2026-12-01T09:00:00Z");
  await git(["update-ref", "refs/remotes/origin/main", start]);
  // Two on main here that aren't pushed: a pull request would hold them
  for (const n of [2, 3]) { await write("src/words.js", `export const a = ${n};\n`); await commit(`On main ${n}`, `2026-12-01T09:0${n}:00Z`); }
  await git(["switch", "-q", "-c", "feat/notes"]);
  await write(note("kept"), "{}\n");
  await write(note("gone"), "{ }\n");
  await write("src/words.js", "export const a = 4;\n");
  await commit("With notes", "2026-12-01T09:10:00Z");
  await git(["rm", "-q", note("gone")]);
  await write("src/words.js", "export const a = 5;\n");
  await commit("Without one", "2026-12-01T09:20:00Z");
  const row = await built();
  assert.deepEqual([row.ahead, row.recipe.parent, row.files.map((f) => f.path)], [4, start, ["src/words.js"]]);
  assert.deepEqual(row.notes, [{ path: note("kept"), blob: blobHash("{}\n") }], "not one that is gone again");
  // Main's own note comes in with main
  await git(["switch", "-q", "main"]);
  await write(note("of-main"), "{  }\n");
  await write("src/other.js", "export const b = 1;\n");
  const main = await commit("Main goes on", "2026-12-01T09:30:00Z"), before = await mainsPrint(join(app, ".git"));
  await git(["update-ref", "--create-reflog", "refs/remotes/origin/main", main]);
  assert.notEqual(await mainsPrint(join(app, ".git")), before, "a garden that is running sees main move");
  await git(["switch", "-q", "feat/notes"]);
  await git(["merge", "-q", "--no-ff", "-m", "Merge main", "main"], "2026-12-01T09:40:00Z");
  assert.deepEqual((await built()).notes.map((n) => n.path), [note("kept")]);
  // origin still names a main that went: main or master is, and has no card itself
  await git(["symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/old"]);
  assert.equal((await branchOf(app)).of, "main");
  await git(["switch", "-q", "main"]);
  await git(["update-ref", "refs/remotes/origin/master", start]);
  await git(["symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/master"]);
  assert.equal(await branchOf(app), null);
  // Nobody else's copy of main: the one here
  for (const ref of ["refs/remotes/origin/main", "refs/remotes/origin/master"]) await git(["update-ref", "-d", ref]);
  await git(["symbolic-ref", "-d", "refs/remotes/origin/HEAD"]);
  await git(["switch", "-q", "feat/notes"]);
  const own = await branchOf(app);
  assert.deepEqual([own.base, own.head], [await sha("main"), await sha("HEAD")]);
  // That one moved on, as in another worktree: seen by a garden that is running
  const still = await mainsPrint(join(app, ".git"));
  await git(["update-ref", "--create-reflog", "refs/heads/main", "feat/notes~1"]);
  assert.notEqual(await mainsPrint(join(app, ".git")), still);
  await git(["update-ref", "refs/heads/main", main]);
  // A tag of the same name changes nothing
  await git(["tag", "feat/notes"]);
  assert.equal((await branchOf(app)).name, "feat/notes");
  await git(["tag", "main", start]);
  await git(["symbolic-ref", "HEAD", "refs/heads/main"]);
  assert.equal(await branchOf(app), null);
});

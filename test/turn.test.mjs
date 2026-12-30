import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtemp, mkdir, readFile, readdir, realpath, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { gardenAddress } from "../src/garden-address.mjs";
import { gardenId } from "../src/host/core.mjs";
import { turnEnd, turnSoFar } from "../src/turn-end.mjs";
import { meaningOf, wordsFor } from "../src/turn-meaning.mjs";
import { archiveIn, readTurn, turnStart, turnsIn } from "../src/turn-start.mjs";

const exec = promisify(execFile), HOOK = fileURLToPath(new URL("../bin/hook.mjs", import.meta.url));
let base, home;
const had = { HOME: process.env.HOME, VIBEGARDEN_SESSIONS: process.env.VIBEGARDEN_SESSIONS };
before(async () => {
  base = await realpath(await mkdtemp(join(tmpdir(), "vibegarden-turn-test-")));
  home = join(base, "home");
  await mkdir(home);
  process.env.HOME = home;
  delete process.env.VIBEGARDEN_SESSIONS;
});
after(async () => {
  for (const [name, value] of Object.entries(had)) if (value === undefined) delete process.env[name]; else process.env[name] = value;
  await rm(base, { recursive: true, force: true });
});

// A React Router app as an agent leaves one: two pages with a card they
// share, a header round the router, an API route, migrations, docs, tests
const FILES = {
  "package.json": JSON.stringify({ name: "shop", scripts: { dev: "vite" }, dependencies: { react: "18", "react-router-dom": "6" }, devDependencies: { vite: "6" } }),
  "index.html": '<div id="root"></div><script type="module" src="/src/main.tsx"></script>',
  "vite.config.ts": "export default {};\n",
  "CLAUDE.md": "# Shop\n",
  "src/main.tsx": 'import "./index.css";\nimport App from "./App";\nApp();\n',
  "src/index.css": "body { color: black; }\n",
  "src/App.tsx": `import { BrowserRouter, Routes, Route } from "react-router-dom";
import { Header } from "./components/Header";
import Home from "./pages/Home";
import Pricing from "./pages/Pricing";
import About from "./pages/About";
export default function App() {
  return <BrowserRouter><Header /><Routes>
    <Route path="/" element={<Home />} />
    <Route path="/pricing" element={<Pricing />} />
    <Route path="/about" element={<About />} />
  </Routes></BrowserRouter>;
}
`,
  "src/components/Header.tsx": "export const Header = () => <h1>Shop</h1>;\n",
  "src/components/Card.tsx": "export const Card = () => <div>card</div>;\n",
  "src/lib/price.ts": "export const price = (n: number) => `$${n}`;\n",
  "src/pages/Home.tsx": 'import { Card } from "../components/Card";\nimport { price } from "../lib/price";\nexport default function Home() { return <main><Card />{price(1)}</main>; }\n',
  "src/pages/Pricing.tsx": 'import { Card } from "../components/Card";\nimport { price } from "../lib/price";\nexport default function Pricing() {\n  const send = () => fetch("/api/orders", { method: "POST" });\n  return <main><Card /><p>Plans</p><input name="title" maxLength={20} />{price(2)}<button onClick={send}>Buy</button></main>;\n}\n',
  "src/pages/About.tsx": "export default function About() { return <main>About</main>; }\n",
  "src/pages/Home.test.tsx": 'test("home", () => {});\n',
  "api/orders.ts": "export default function handler(req, res) { res.json([]); }\n",
  "supabase/migrations/1_init.sql": "create table orders (id int);\n",
  "README.md": "# Shop\n",
};

const T0 = "/transcript/";
// An app in git, and turns run in it as Claude Code runs them
async function project(name, { files = FILES, at = "", args = {} } = {}) {
  const repo = join(base, name), app = at || null;
  const git = (...a) => exec("git", ["-C", repo, "-c", "user.name=Sam", "-c", "user.email=sam@example.com", ...a]);
  const write = async (path, text) => { await mkdir(dirname(join(repo, path)), { recursive: true }); await writeFile(join(repo, path), text); };
  const sub = async (path, from, to) => { const text = await readFile(join(repo, path), "utf8"); assert.ok(text.includes(from), `${path} has ${from}`); await write(path, text.replace(from, to)); };
  await mkdir(repo, { recursive: true });
  for (const [path, text] of Object.entries(files)) await write(at ? `${at}/${path}` : path, text);
  await git("init", "-q", "-b", "main");
  const commit = async (message) => { await git("add", "-A"); await git("commit", "-q", "-m", message); return (await git("rev-parse", "HEAD")).stdout.trim(); };
  await commit("Start");
  let n = 0;
  // Its transcript, as Claude Code writes one
  const session = () => {
    const id = `s${++n}`, file = join(base, `${name}${T0.replaceAll("/", "-")}${id}.jsonl`), lines = [];
    const add = (o) => lines.push(JSON.stringify({ sessionId: id, cwd: repo, timestamp: new Date().toISOString(), ...o }));
    return {
      id, file, input: { session_id: id, transcript_path: file, cwd: repo, ...args },
      prompt: (uuid) => add({ type: "user", uuid, origin: { kind: "human" }, message: { role: "user", content: "do it" } }),
      tool: (tool, input = {}) => add({ type: "assistant", message: { content: [{ type: "tool_use", name: tool, input }] } }),
      edited: (path) => add({ type: "user", message: { content: [{ type: "tool_result" }] }, toolUseResult: { filePath: join(repo, path), structuredPatch: [{ lines: [] }] } }),
      save: () => writeFile(file, `${lines.join("\n")}\n`),
    };
  };
  const find = async () => ({ origin: "http://localhost:5173", command: "npx vibegarden" });
  const start = (s) => turnStart({ input: s.input, dir: repo, app });
  const stop = (s, more = {}) => turnEnd({ input: { ...s.input, ...more }, dir: repo, app, find });
  // One turn: `edits` by the edit tools (true) or the shell. Everything is
  // put back after it, unless kept
  async function turn(work, { shell = false, keep = false, tools = [], uuid = "11112222-3333" } = {}) {
    const s = session();
    await start(s);
    s.prompt(uuid);
    const paths = (await work()) ?? [];
    for (const path of paths) { if (shell) continue; s.tool("Edit", { file_path: path }); s.edited(path); }
    if (shell) s.tool("Bash", { command: "sed -i" });
    for (const name of tools) s.tool(name);
    await s.save();
    const line = await stop(s);
    if (!keep) { await git("reset", "-q", "--hard", "HEAD"); await git("clean", "-qfd"); }
    return line;
  }
  return { repo, app, git, write, sub, commit, session, start, stop, turn };
}
const LINK = "http://localhost:5173/vibegarden/";
const edited = (words) => `Vibegarden: ${words}. See it on the tree: ${LINK}#change=11112222`;

test("a turn that changed something to look at is told, and a turn that didn't is silent", async () => {
  const p = await project("shop"), { sub, write, turn } = p;
  const cases = [
    ["a page", () => sub("src/pages/Pricing.tsx", "Plans", "Our plans").then(() => ["src/pages/Pricing.tsx"]), edited("edited Pricing")],
    ["a component two pages show", () => sub("src/components/Card.tsx", "card", "a card").then(() => ["src/components/Card.tsx"]), edited("edited Home and Pricing")],
    ["the global CSS", () => sub("src/index.css", "black", "green").then(() => ["src/index.css"]), edited("edited every page")],
    ["the header round the router", () => sub("src/components/Header.tsx", "Shop", "The shop").then(() => ["src/components/Header.tsx"]), edited("edited every page")],
    ["the routes' own file, no page of it", () => sub("src/App.tsx", "<Header />", "<Header /><hr />").then(() => ["src/App.tsx"]), edited("edited App.tsx, round every page")],
    ["an API route", () => sub("api/orders.ts", "[]", "[1]").then(() => ["api/orders.ts"]), edited("edited /api/orders, behind Pricing")],
    ["shared code no page draws", () => sub("src/lib/price.ts", "$${n}", "£${n}").then(() => ["src/lib/price.ts"]), edited("edited price.ts, behind Home and Pricing")],
    ["a rule in a page", () => sub("src/pages/Pricing.tsx", "{20}", "{30}").then(() => ["src/pages/Pricing.tsx"]), edited("edited Pricing; Title max length: 20 → 30")],
    ["a new page", async () => {
      await write("src/pages/Reports.tsx", "export default () => <main>Reports</main>;\n");
      await sub("src/App.tsx", 'import About', 'import Reports from "./pages/Reports";\nimport About');
      await sub("src/App.tsx", '<Route path="/about"', '<Route path="/reports" element={<Reports />} />\n    <Route path="/about"');
      return ["src/pages/Reports.tsx", "src/App.tsx"];
    }, edited("added Reports")],
    ["the agent's docs", () => sub("README.md", "Shop", "The shop").then(() => ["README.md"]), null],
    ["CLAUDE.md", () => sub("CLAUDE.md", "Shop", "The shop").then(() => ["CLAUDE.md"]), null],
    ["a test", () => sub("src/pages/Home.test.tsx", "home", "the home").then(() => ["src/pages/Home.test.tsx"]), null],
    ["a config", () => sub("vite.config.ts", "{}", "{ base: '/' }").then(() => ["vite.config.ts"]), null],
    ["package.json", () => sub("package.json", "shop", "shop2").then(() => ["package.json"]), null],
    ["formatting", () => sub("src/pages/About.tsx", "{ return <main>About</main>; }", "{\n  return (\n    <main>About</main>\n  );\n}").then(() => ["src/pages/About.tsx"]), null],
    ["a comment", () => sub("src/pages/About.tsx", "export", "// About us\nexport").then(() => ["src/pages/About.tsx"]), null],
    ["a type", () => sub("src/lib/price.ts", "(n: number)", "(n: number | bigint)").then(() => ["src/lib/price.ts"]), null],
    ["a file nothing uses", () => write("src/lib/unused.ts", "export const a = 1;\n").then(() => ["src/lib/unused.ts"]), null],
    ["a question", async () => [], null],
  ];
  for (const [what, work, want] of cases) {
    const line = await turn(work);
    assert.equal(line, want, what);
  }
});

test("through the shell: a page removed, a migration, a commit in the turn, and the link each has", async () => {
  const p = await project("shell"), { sub, write, turn, git, repo } = p;
  assert.equal(await turn(async () => {
    await rm(join(repo, "src/pages/About.tsx"));
    await sub("src/App.tsx", 'import About from "./pages/About";\n', "");
    await sub("src/App.tsx", '    <Route path="/about" element={<About />} />\n', "");
  }, { shell: true }), `Vibegarden: removed About. See it on the tree: ${LINK}#change=11112222`);
  // The turn is kept for the history, so its prompt names a shell edit, committed or not
  assert.equal(await turn(() => sub("src/pages/Pricing.tsx", "Plans", "Our plans"), { shell: true }), edited("edited Pricing"));
  assert.match(await turn(() => write("supabase/migrations/2_more.sql", "alter table orders add column paid bool not null;\n"), { shell: true }), /^Vibegarden: (?:a database migration|orders|Orders)/);
  assert.match(await turn(() => rm(join(repo, "api/orders.ts")), { shell: true }), /^Vibegarden: removed \/api\/orders\. /);
  // Committed as the turn ran, with nothing left uncommitted
  const line = await turn(async () => { await sub("src/pages/Pricing.tsx", "Plans", "Our plans"); await p.commit("Plans"); }, { shell: true });
  const sha = (await git("rev-parse", "HEAD")).stdout.trim();
  assert.equal(line, edited("edited Pricing"));
  // A turn noted before the hook kept its files: the commit it went into
  const s = p.session(), noted = join(turnsIn(repo, p.app), `${s.id}.json`);
  await p.start(s);
  const old = JSON.parse(await readFile(noted, "utf8"));
  delete old.hashes;
  await writeFile(noted, JSON.stringify(old));
  s.prompt("11112222-3333");
  await sub("src/pages/Pricing.tsx", "Our plans", "Plans");
  const back = await p.commit("Plans back");
  s.tool("Bash", { command: "git commit" });
  await s.save();
  assert.notEqual(back, sha);
  assert.equal(await p.stop(s), `Vibegarden: edited Pricing. See it on the tree: ${LINK}#change=${back.slice(0, 8)}`);
});

test("what was there before the turn, or came from someone else, isn't the turn's", async () => {
  const p = await project("before"), { sub, turn, git } = p;
  await sub("src/pages/Home.tsx", "<main>", "<main>Hi");
  // Uncommitted before the turn, and untouched by it
  assert.equal(await turn(() => sub("src/pages/About.tsx", "About</", "About us</").then(() => ["src/pages/About.tsx"]), { keep: true }), edited("edited About"));
  assert.equal(await turn(async () => [], { keep: true }), null);
  // The same file edited again by the turn
  assert.equal(await turn(() => sub("src/pages/Home.tsx", "Hi", "Hello").then(() => ["src/pages/Home.tsx"]), { keep: true }), edited("edited Home"));
  // Only committed by the turn
  assert.equal(await turn(async () => { await p.commit("Both"); }, { shell: true, keep: true }), null);
  // Saved by the person while the agent answered a question
  assert.equal(await turn(async () => { await sub("src/pages/Home.tsx", "Hello", "Hey"); return []; }, { tools: ["Read", "Grep"] }), null);
  // Pulled in while the turn ran: a commit from before it
  await git("checkout", "-q", "-b", "theirs");
  await sub("src/pages/Home.tsx", "Hello", "Theirs");
  await git("add", "-A");
  await exec("git", ["-C", p.repo, "-c", "user.name=Kim", "-c", "user.email=kim@example.com", "commit", "-q", "-m", "Theirs"], { env: { ...process.env, GIT_COMMITTER_DATE: "2026-01-01T00:00:00Z", GIT_AUTHOR_DATE: "2026-01-01T00:00:00Z" } });
  await git("checkout", "-q", "main");
  assert.equal(await turn(async () => { await git("merge", "-q", "--ff-only", "theirs"); }, { shell: true }), null);
});

test("a stop is told once; a turn that was stopped, and a background agent's work, are told at the next", async () => {
  const p = await project("many"), { sub } = p, s = p.session();
  const edit = async (from, to) => { await sub("src/pages/Pricing.tsx", from, to); s.edited("src/pages/Pricing.tsx"); await s.save(); };
  await p.start(s);
  s.prompt("11112222-3333");
  await edit("Plans", "One");
  assert.equal(await p.stop(s), edited("edited Pricing"));
  assert.equal(await p.stop(s, { stop_hook_active: true }), null, "another hook sent the agent on: nothing new");
  // Stopped by the person: no Stop. The next prompt keeps where it began
  await p.start(s);
  await edit("One", "Two");
  await p.start(s);
  await s.save();
  assert.equal(await p.stop(s), edited("edited Pricing"));
  // A background agent still at work as the turn ends
  await p.start(s);
  await s.save();
  assert.equal(await p.stop(s, { background_tasks: [{ type: "subagent", status: "running" }] }), null);
  await edit("Two", "Three");
  await p.start(s);
  await s.save();
  assert.equal(await p.stop(s), edited("edited Pricing"));
});

test("a subagent's edits are the turn's", async () => {
  const p = await project("sub"), s = p.session();
  await p.start(s);
  s.prompt("11112222-3333");
  s.tool("Agent");
  await s.save();
  await p.sub("src/pages/About.tsx", "About</", "About us</");
  const dir = join(s.file.replace(/\.jsonl$/, ""), "subagents");
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "agent-1.jsonl"), `${JSON.stringify({ type: "user", isSidechain: true, cwd: p.repo, timestamp: new Date().toISOString(), toolUseResult: { filePath: join(p.repo, "src/pages/About.tsx"), structuredPatch: [{ lines: [] }] } })}\n`);
  assert.equal(await p.stop(s), edited("edited About"));
});

test("an app in a folder of its repository, and an app with no router", async () => {
  const p = await project("mono", { at: "apps/web" });
  assert.equal(await p.turn(() => p.sub("apps/web/src/pages/Pricing.tsx", "Plans", "Our plans").then(() => ["apps/web/src/pages/Pricing.tsx"])), edited("edited Pricing"));
  assert.equal(await p.turn(() => p.write("packages/x/index.ts", "export const a = 1;\n").then(() => ["packages/x/index.ts"])), null);
  const one = await project("one", { files: { ...Object.fromEntries(["package.json", "index.html", "src/main.tsx", "src/index.css", "src/components/Header.tsx"].map((k) => [k, FILES[k]])), "src/App.tsx": 'import { Header } from "./components/Header";\nexport default function App() { return <Header />; }\n' } });
  for (const path of ["src/components/Header.tsx", "src/App.tsx"]) assert.equal(await one.turn(() => one.sub(path, path.includes("App.tsx") ? "return <Header />" : "Shop", path.includes("App.tsx") ? "return <p><Header /></p>" : "Hi").then(() => [path])), edited("edited Home"), path);
});

// Apps whose layouts, data and actions the framework finds by their files' names
test("on Next.js and SvelteKit a layout, its styles, an action and a deleted page are told", async () => {
  const page = (name) => `export default function ${name}() { return <main>${name}</main>; }\n`;
  const next = await project("next", { files: {
    "package.json": JSON.stringify({ name: "shop", dependencies: { next: "15", react: "19" } }),
    "app/layout.tsx": 'import "./globals.css";\nimport { Bar } from "../components/Bar";\nexport default function Layout({ children }) { return <html><body><Bar />{children}</body></html>; }\n',
    "app/globals.css": "body { color: black; }\n", "components/Bar.tsx": "export const Bar = () => <nav>Shop</nav>;\n",
    "app/page.tsx": page("Home"), "app/plans/page.tsx": page("Plans"),
    "app/admin/layout.tsx": "export default function Admin({ children }) { return <section>{children}</section>; }\n",
    "app/admin/page.tsx": page("Admin"), "app/admin/users/page.tsx": page("Users"),
  } });
  const kit = await project("kit", { files: {
    "package.json": JSON.stringify({ name: "shop", devDependencies: { "@sveltejs/kit": "2", svelte: "5" } }), "svelte.config.js": "export default {};\n",
    "src/routes/+layout.svelte": '<script>\n  import "../app.css";\n</script>\n<slot />\n', "src/app.css": "body { color: black; }\n",
    "src/routes/+page.svelte": "<h1>Home</h1>\n", "src/routes/login/+page.svelte": "<h1>Login</h1>\n", "src/routes/about/+page.svelte": "<h1>About</h1>\n",
    "src/routes/login/+page.server.ts": 'export const actions = { default: async () => ({ error: "no" }) };\n',
  } });
  const cases = [
    [next, "app/globals.css", "black", "green", "edited every page"],
    [next, "components/Bar.tsx", "Shop", "The shop", "edited every page"],
    [next, "app/admin/layout.tsx", "<section>", "<section><hr />", "edited Admin and Users"],
    [kit, "src/app.css", "black", "green", "edited every page"],
    [kit, "src/routes/+layout.svelte", "<slot />", "<hr /><slot />", "edited every page"],
    [kit, "src/routes/login/+page.server.ts", '"no"', '"wrong password"', "edited Login; Form action, “error”: no → wrong password"],
  ];
  for (const [p, path, from, to, words] of cases) assert.equal(await p.turn(() => p.sub(path, from, to).then(() => [path])), edited(words), path);
  // A page's file deleted and its route left in place
  const p = await project("gone");
  assert.equal(await p.turn(() => rm(join(p.repo, "src/pages/About.tsx")), { shell: true }), edited("edited About"));
});

test("past its time the line leaves out what a rule was, and says the rest", async () => {
  const p = await project("late"), path = "src/pages/Pricing.tsx", before = FILES[path];
  await p.sub(path, "{20}", "{30}");
  const of = { repo: p.repo, head: (await p.git("rev-parse", "HEAD")).stdout.trim(), files: [{ path, before, after: await readFile(join(p.repo, path), "utf8") }] };
  assert.equal(wordsFor(await meaningOf({ ...of, until: Date.now() - 1 })), "edited Pricing");
  assert.equal(wordsFor(await meaningOf(of)), "edited Pricing; Title max length: 20 → 30");
});

test("a line of Changes with no before or after is said by its name, and once", () => {
  const m = { added: [], removed: [], edited: [], every: false, frame: [], behind: [], rules: [], shared: [], migrations: { files: [], pages: [] } };
  assert.equal(wordsFor({ ...m, rules: [{ kind: "sql", name: "Orders: new column “paid”", before: null, after: null }] }), "Orders: new column “paid”");
  const plans = { kind: "backend", name: "/api/plans: changed", before: null, after: null }, guard = { kind: "backend", name: "Check before pages open: changed", before: null, after: null };
  assert.equal(wordsFor({ ...m, rules: [plans, guard], behind: [{ kind: "api", name: "/api/plans", did: "edited", pages: ["/pricing"] }] }), "Check before pages open: changed; edited /api/plans, behind Pricing");
  // One that says what the edit does stands in place of the part's name
  const refuses = { ...plans, label: "/api/plans", name: "/api/plans: changed, can now answer “sign in first” (401)", pages: ["/pricing"] }, price = { ...plans, label: "Code behind /api/plans", name: "Code behind /api/plans, Team “cents”", before: "1200", after: "1500", file: "lib/billing.ts", pages: ["/pricing"] };
  assert.equal(wordsFor({ ...m, rules: [refuses], behind: [{ kind: "api", name: "/api/plans", did: "edited", pages: ["/pricing"] }] }), "/api/plans: changed, can now answer “sign in first” (401), behind Pricing");
  assert.equal(wordsFor({ ...m, rules: [price], shared: [{ file: "lib/billing.ts", pages: ["/pricing"] }] }), "Code behind /api/plans, Team “cents”: 1200 → 1500, behind Pricing");
});

test("the notes are kept private, hold no secrets, and are kept by session", async () => {
  const p = await project("notes"), s = p.session();
  await p.write(".env", "SECRET=1\n");
  await p.write("src/pages/Home.tsx", "export default () => <p>mine</p>;\n");
  await p.start(s);
  const dir = turnsIn(p.repo, null), kept = await readTurn(dir, s.id);
  assert.deepEqual(Object.keys(kept.files), ["src/pages/Home.tsx"]);
  assert.equal((await stat(join(dir, `${s.id}.json`))).mode & 0o777, 0o600);
  assert.deepEqual(await readdir(dir), [`${s.id}.json`], "nothing half written is left");
});

test("the hook's command: one JSON object for the person, exit 0 whatever happens", async () => {
  const p = await project("bin"), s = p.session();
  const run = (verb, input, env = {}) => new Promise((done) => {
    const child = spawn(process.execPath, [HOOK, verb], { env: { ...process.env, CLAUDE_PROJECT_DIR: p.repo, VIBEGARDEN_HOOK_MS: "60000", ...env }, stdio: ["pipe", "pipe", "pipe"] });
    let out = "", err = "";
    child.stdout.on("data", (c) => { out += c; });
    child.stderr.on("data", (c) => { err += c; });
    child.on("close", (code) => done({ code, out, err }));
    child.stdin.on("error", () => {});
    child.stdin.end(typeof input === "string" ? input : JSON.stringify(input));
  });
  const quiet = { code: 0, out: "", err: "" };
  assert.deepEqual(await run("turn-start", s.input), quiet, "what it printed would go to the agent");
  s.prompt("11112222-3333");
  await p.sub("src/pages/Pricing.tsx", "Plans", "Our plans");
  s.edited("src/pages/Pricing.tsx");
  await s.save();
  const { code, out, err } = await run("turn-end", s.input);
  assert.deepEqual([code, err], [0, ""]);
  const said = JSON.parse(out);
  assert.deepEqual(Object.keys(said), ["systemMessage"], "nothing that continues the turn");
  assert.equal(said.systemMessage, "Vibegarden: edited Pricing. To see it on the tree, run: npx vibegarden");
  for (const [verb, input, env] of [["turn-end", "not json"], ["turn-end", {}], ["turn-end", { session_id: "never-started" }], ["turn-start", s.input, { CLAUDE_PROJECT_DIR: base }], ["turn-end", s.input, { CLAUDE_PROJECT_DIR: join(base, "gone") }],
    ["prompt", s.input], ["edit", s.input], ["bash", s.input], ["stop", s.input], ["", ""]]) assert.deepEqual(await run(verb, input, env), quiet, verb);
  // Turned off by one person
  await p.start(s);
  await p.sub("src/pages/Pricing.tsx", "Our plans", "Plans here");
  s.edited("src/pages/Pricing.tsx");
  await s.save();
  assert.deepEqual(await run("turn-end", s.input, { VIBEGARDEN_HOOK: "0" }), quiet);
});

test("a turn still running is kept as far as it has come, by its session, and still told as it ends", async () => {
  const p = await project("so-far"), s = p.session();
  const kept = async () => JSON.parse(await readFile(join(archiveIn(p.repo, null), "turns", `${s.id}.json`), "utf8")).turns;
  assert.equal(await turnSoFar({ dir: p.repo, session: s.id }), false, "no hook noted its start");
  assert.equal(await turnSoFar({ dir: p.repo, session: null }), false);
  await p.start(s);
  s.prompt("99998888-7777");
  await p.sub("src/pages/Home.tsx", "<Card />", "<Card />Hi");
  s.tool("Bash", { command: "sed" });
  await s.save();
  assert.equal(await turnSoFar({ dir: p.repo, session: s.id }), true);
  assert.deepEqual((await kept()).map((t) => [t.open, Object.keys(t.files)]), [[true, ["src/pages/Home.tsx"]]]);
  assert.match(await p.stop(s), /edited Home\..*#change=99998888/);
  assert.deepEqual((await kept()).map((t) => [t.open, Object.keys(t.files)]), [[undefined, ["src/pages/Home.tsx"]]]);
});

test("the link goes to this app's garden, and never another's", async (t) => {
  const p = await project("where", { at: "apps/web" });
  const serve = async (garden) => {
    const server = createServer((req, res) => { if (garden === null) return; res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ garden })); });
    await new Promise((done) => { server.listen(0, "127.0.0.1", done); });
    t.after(() => { server.closeAllConnections(); server.close(); });
    return server.address().port;
  };
  const mine = await serve(await gardenId(p.repo, "apps/web")), theirs = await serve("0123456789abcdef"), app = join(p.repo, "apps/web");
  const at = (servers, dir = p.repo) => gardenAddress({ repo: p.repo, app: "apps/web", dir, servers: async () => servers });
  const one = (port, cwd = app) => ({ port, pid: port, host: "127.0.0.1", cwd, command: "node vite" });
  assert.equal((await at([one(theirs), one(mine)])).origin, `http://localhost:${mine}`);
  assert.deepEqual(await at([one(theirs)]), { origin: null, command: "cd apps/web && npx vibegarden" });
  assert.equal((await at([], app)).command, "npx vibegarden");
  // Where it answered last is asked first, and believed only while it is this app's
  const kept = join(base, "kept"), again = (servers) => gardenAddress({ repo: p.repo, app: "apps/web", servers, kept });
  assert.equal((await again(async () => [one(mine)])).origin, `http://localhost:${mine}`);
  assert.equal((await again(() => assert.fail("no need to look"))).origin, `http://localhost:${mine}`);
  await writeFile(kept, `http://localhost:${theirs}\n`);
  assert.equal((await again(async () => [])).origin, null);
  // A dev server with the garden in it that is slow to answer is still it
  const slow = await serve(null);
  assert.equal((await at([one(slow)])).origin, null);
  await writeFile(join(app, "vite.config.ts"), 'import vibegarden from "vibegarden/vite";\n');
  assert.equal((await at([one(slow)])).origin, `http://localhost:${slow}`);
  // With the garden in the app's own dev server, that is what brings it up
  assert.equal((await at([], app)).command, "npm run dev, then open /vibegarden");
  await writeFile(join(p.repo, "pnpm-lock.yaml"), "");
  assert.equal((await at([])).command, "cd apps/web && pnpm dev, then open /vibegarden");
});

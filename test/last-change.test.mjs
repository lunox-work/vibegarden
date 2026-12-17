// No background pictures here: pictures.test.mjs covers them
process.env.VIBEGARDEN_PICTURES ??= "0";
import assert from "node:assert/strict";
import { test } from "node:test";
import { execFile } from "node:child_process";
import { mkdtemp, mkdir, writeFile, appendFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { promisify } from "node:util";
import { scanRepository } from "../src/scan.mjs";
import { readLastChanges, readChanges, redirectFree, whoMade, commitUrl } from "../src/last-change.mjs";
import { createGarden } from "../src/garden.mjs";

const exec = promisify(execFile);

// A throwaway app in its own git repository: commits are made at fixed
// times, by whoever `as` names
async function gitApp(t, files) {
  const root = await mkdtemp(join(tmpdir(), "vibegarden-last-change-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const git = (args, env = {}) => exec("git", ["-C", root, ...args], { env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1", HOME: root, ...env } });
  await git(["init", "-q", "-b", "main"]);
  await git(["config", "user.name", "Sam Lee"]);
  await git(["config", "user.email", "sam@example.com"]);
  const write = async (path, text) => { await mkdir(dirname(join(root, path)), { recursive: true }); await writeFile(join(root, path), text); };
  for (const [path, text] of Object.entries(files)) await write(path, text);
  const commit = async (message, at, as = {}) => {
    await git(["add", "-A"]);
    const env = { GIT_AUTHOR_DATE: at, GIT_COMMITTER_DATE: at, ...(as.name ? { GIT_AUTHOR_NAME: as.name, GIT_AUTHOR_EMAIL: as.email } : {}) };
    await git(["commit", "-q", "-m", message, ...(as.body ? ["-m", as.body] : [])], env);
  };
  return { root, write, commit, append: (path, text) => appendFile(join(root, path), text) };
}

const ROUTER_APP = {
  "package.json": JSON.stringify({ name: "app", dependencies: { react: "^18.0.0", "react-router-dom": "^6.0.0" } }),
  "src/App.tsx": `import { Routes, Route } from "react-router-dom";
import Home from "./pages/Home";
import Pricing from "./pages/Pricing";
export default function App() { return <Routes><Route path="/" element={<Home />} /><Route path="/pricing" element={<Pricing />} /></Routes>; }
`,
  "src/components/Button.tsx": "export const Button = () => <button />;\n",
  "src/components/PlanCard.tsx": `import { Button } from "./Button";\nexport const PlanCard = () => <Button />;\n`,
  "src/pages/Home.tsx": `import { Button } from "../components/Button";\nexport default function Home() { return <Button />; }\n`,
  "src/pages/Pricing.tsx": `import { PlanCard } from "../components/PlanCard";\nexport default function Pricing() { return <PlanCard />; }\n`,
};

test("each page's last change comes from git: its own files, a file only it uses, work not committed yet; never a shared file", async (t) => {
  const app = await gitApp(t, ROUTER_APP);
  await app.commit("First pages", "2026-11-20T10:00:00Z");
  await app.append("src/pages/Home.tsx", "// friendlier\n");
  await app.commit("Make the hero friendlier", "2026-12-01T10:00:00Z", { name: "gpt-engineer-app[bot]", email: "159125892+gpt-engineer-app[bot]@users.noreply.github.com" });
  await app.append("src/components/PlanCard.tsx", "// annual\n");
  await app.commit("Add an annual toggle", "2026-12-03T10:00:00Z", { body: "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" });
  // A shared part changes last: no page takes it
  await app.append("src/components/Button.tsx", "// rounder\n");
  await app.commit("Round the buttons", "2026-12-05T10:00:00Z");

  let changes = await readLastChanges(await scanRepository(app.root));
  assert.deepEqual(changes.get("/"), { at: "2026-12-01T10:00:00.000Z", file: "src/pages/Home.tsx", files: 1, commit: changes.get("/").commit, subject: "Make the hero friendlier", by: "Lovable" });
  assert.match(changes.get("/").commit, /^[0-9a-f]{7,}$/);
  assert.equal(changes.get("/pricing").file, "src/components/PlanCard.tsx", "a file only Pricing reaches is Pricing's");
  assert.equal(changes.get("/pricing").by, "Claude Code");
  assert.equal(changes.get("/pricing").at, "2026-12-03T10:00:00.000Z", "the shared Button's later commit belongs to no page");

  // The agent at work: a change not committed takes the file's own time
  const before = Date.now() - 1000;
  await app.append("src/pages/Pricing.tsx", "// seats\n");
  await app.write("src/components/Seats.tsx", "export const Seats = () => null;\n");
  await app.append("src/pages/Pricing.tsx", `import { Seats } from "../components/Seats";\n`);
  changes = await readLastChanges(await scanRepository(app.root));
  const pricing = changes.get("/pricing");
  assert.equal(pricing.uncommitted, true);
  assert.ok(Date.parse(pricing.at) >= before, "the time is the file's, just now");
  assert.equal(pricing.files, 2, "Pricing.tsx and the new Seats.tsx, which nothing has committed");
  assert.equal(pricing.commit, undefined);
  assert.equal(changes.get("/").by, "Lovable", "Home is untouched");
});

test("the garden reports its repository's first authored day when history is complete", async (t) => {
  const app = await gitApp(t, ROUTER_APP);
  const out = await mkdtemp(join(tmpdir(), "vibegarden-first-date-"));
  t.after(() => rm(out, { recursive: true, force: true }));
  const dateOf = async (repo) => {
    const garden = createGarden({ repo, out, history: false });
    try { return (await garden.start()).firstCommitDate; }
    finally { await garden.close(); }
  };
  assert.equal(await dateOf(app.root), undefined, "a repository with no commits");
  await app.commit("First pages", "2026-11-20T23:45:00-08:00");
  await app.append("src/pages/Home.tsx", "// friendlier\n");
  await app.commit("Update Home", "2026-12-01T10:00:00Z");
  assert.equal(await dateOf(app.root), "2026-11-20", "keep the authored date in its original time zone");

  const shallow = await mkdtemp(join(tmpdir(), "vibegarden-shallow-"));
  t.after(() => rm(shallow, { recursive: true, force: true }));
  await exec("git", ["clone", "--quiet", "--depth=1", "--no-local", app.root, shallow]);
  assert.equal(await dateOf(shallow), undefined, "a shallow boundary does not date the repository");
});

test("a commit links to its page on GitHub, GitLab or Bitbucket, from the origin remote", async (t) => {
  assert.equal(commitUrl("git@github.com:sam/app.git", "3f9a2c1"), "https://github.com/sam/app/commit/3f9a2c1");
  assert.equal(commitUrl("https://x-access-token:abc@github.com/sam/app.git", "3f9a2c1"), "https://github.com/sam/app/commit/3f9a2c1", "no token carried over");
  assert.equal(commitUrl("ssh://git@gitlab.com/team/sub/app.git", "3f9a2c1"), "https://gitlab.com/team/sub/app/-/commit/3f9a2c1");
  assert.equal(commitUrl("https://bitbucket.org/team/app", "3f9a2c1"), "https://bitbucket.org/team/app/commits/3f9a2c1");
  assert.equal(commitUrl("https://git.example.com/team/app.git", "3f9a2c1"), null, "a host we don't know gets no link");
  assert.equal(commitUrl("/Users/sam/app.git", "3f9a2c1"), null);
  assert.equal(commitUrl(null, "3f9a2c1"), null);
  const app = await gitApp(t, ROUTER_APP);
  await app.commit("First pages", "2026-11-20T10:00:00Z");
  let changes = await readLastChanges(await scanRepository(app.root));
  assert.equal(changes.get("/").url, undefined, "no remote, no link");
  await exec("git", ["-C", app.root, "remote", "add", "origin", "git@github.com:sam/app.git"]);
  changes = await readLastChanges(await scanRepository(app.root));
  assert.equal(changes.get("/").url, `https://github.com/sam/app/commit/${changes.get("/").commit}`);
});

test("a Next.js folder like [id] is read as a name, not a pattern; a monorepo app keeps its own paths", async (t) => {
  const app = await gitApp(t, {
    "package.json": JSON.stringify({ name: "root", private: true, workspaces: ["apps/*"] }),
    "apps/web/package.json": JSON.stringify({ name: "web", dependencies: { next: "15.0.0", react: "^19.0.0" } }),
    "apps/web/app/page.tsx": "export default function Home() { return null; }\n",
    "apps/web/app/projects/[id]/page.tsx": "export default function Project() { return null; }\n",
    "apps/web/app/projects/i/page.tsx": "export default function I() { return null; }\n",
  });
  await app.commit("Pages", "2026-11-01T10:00:00Z");
  // Only the one-letter folder changes: a glob [id] would match it too
  await app.append("apps/web/app/projects/i/page.tsx", "// i\n");
  await app.commit("Touch i", "2026-12-01T10:00:00Z");
  const changes = await readLastChanges(await scanRepository(app.root));
  assert.equal(changes.get("/projects/:id").at, "2026-11-01T10:00:00.000Z");
  assert.equal(changes.get("/projects/:id").file, "apps/web/app/projects/[id]/page.tsx", "a path from the repository, as evidence is");
  assert.equal(changes.get("/projects/i").at, "2026-12-01T10:00:00.000Z");
});

test("outside git there are no times, and the garden carries them onto every journey's page", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "vibegarden-no-git-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const [path, text] of Object.entries(ROUTER_APP)) { await mkdir(dirname(join(root, path)), { recursive: true }); await writeFile(join(root, path), text); }
  assert.equal((await readLastChanges(await scanRepository(root))).size, 0, "file dates alone are never used");

  const app = await gitApp(t, ROUTER_APP);
  await app.commit("First pages", "2026-11-20T10:00:00Z");
  const out = await mkdtemp(join(tmpdir(), "vibegarden-last-change-out-"));
  t.after(() => rm(out, { recursive: true, force: true }));
  const garden = createGarden({ repo: app.root, out, lastRun: false });
  const graph = await garden.start();
  garden.close();
  const pages = graph.nodes.filter((n) => n.type === "page");
  assert.ok(pages.length >= 2);
  for (const p of pages) assert.equal(p.lastChange?.subject, "First pages", `${p.role} ${p.path}`);
});

// A git whose status takes 4 s while `slow` is there, as on a large repo or
// a busy disk: past the 3 s a read is given
async function slowGit(t) {
  const bin = await mkdtemp(join(tmpdir(), "vibegarden-slow-git-"));
  const { stdout: real } = await exec("which", ["git"]);
  await writeFile(join(bin, "git"), `#!/bin/sh\ncase "$*" in *status*) [ -f ${bin}/slow ] && sleep 4;; esac\nexec ${real.trim()} "$@"\n`, { mode: 0o755 });
  const path = process.env.PATH;
  process.env.PATH = `${bin}:${path}`;
  t.after(async () => { process.env.PATH = path; await rm(bin, { recursive: true, force: true }); });
  return { on: () => writeFile(join(bin, "slow"), ""), off: () => rm(join(bin, "slow"), { force: true }) };
}
const until = async (ok, ms) => { for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 100))) if (ok()) return true; return ok(); };

test("a slow git says so, apart from no git at all; the garden keeps the dates it had, and reads a first that timed out again", { timeout: 60000 }, async (t) => {
  const root = await mkdtemp(join(tmpdir(), "vibegarden-no-git-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const [path, text] of Object.entries(ROUTER_APP)) { await mkdir(dirname(join(root, path)), { recursive: true }); await writeFile(join(root, path), text); }
  assert.equal((await readChanges(await scanRepository(root))).failed, undefined, "outside git, nothing failed");

  const app = await gitApp(t, ROUTER_APP);
  await app.commit("First pages", "2026-11-20T10:00:00Z");
  const git = await slowGit(t);
  await git.on();
  assert.equal((await readChanges(await scanRepository(app.root))).failed, true);

  // A first read that timed out: no dates yet, then one more read with
  // longer to finish brings them
  const out = await mkdtemp(join(tmpdir(), "vibegarden-last-change-out-"));
  t.after(() => rm(out, { recursive: true, force: true }));
  const garden = createGarden({ repo: app.root, out, lastRun: false, throttleMs: 0 });
  t.after(() => garden.close());
  const dated = () => garden.graph.nodes.filter((n) => n.type === "page" && n.lastChange).length;
  const seen = [];
  garden.subscribe((s) => seen.push(s));
  await garden.start();
  assert.equal(dated(), 0);
  assert.ok(await until(() => dated() >= 2, 15000), "the dates come in the background");
  assert.ok(seen.at(-1).graph.nodes.some((n) => n.lastChange), "and go out to the viewer");

  // A later read that times out keeps the dates the garden had
  await app.append("src/pages/Pricing.tsx", "// seats\n");
  await garden.changed([join(app.root, "src/pages/Pricing.tsx")]);
  assert.ok(dated() >= 2, "the last good dates stay");
  await git.off();
});

test("who made a commit: agents by their marks, anyone else by name", () => {
  const c = (author, email, body = "") => whoMade({ author, email, body });
  assert.equal(c("gpt-engineer-app[bot]", "159125892+gpt-engineer-app[bot]@users.noreply.github.com"), "Lovable");
  assert.equal(c("lovable-dev[bot]", "x@users.noreply.github.com"), "Lovable");
  assert.equal(c("Sam Lee", "sam@example.com", "Fix it\n\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"), "Claude Code");
  assert.equal(c("Sam Lee", "sam@example.com", "Fix it\n\n🤖 Generated with [Claude Code](https://claude.com/claude-code)"), "Claude Code");
  assert.equal(c("Sam Lee", "sam@example.com", "Fix\n\nCo-authored-by: Cursor Agent <cursoragent@cursor.com>"), "Cursor");
  assert.equal(c("Copilot", "198982749+Copilot@users.noreply.github.com"), "Copilot");
  assert.equal(c("Sam Lee", "sam@example.com", "Fix\n\nReplit-Commit-Author: Agent"), "Replit");
  assert.equal(c("Sam Lee", "sam@example.com", "Tighten the hero"), "Sam Lee");
  assert.equal(c("", "", ""), null);
});

// A Vite app on Supabase with a small Express server beside it
const BACKEND_APP = {
  "package.json": JSON.stringify({ name: "app", dependencies: { react: "^18.0.0", "react-router-dom": "^6.0.0", express: "^4.0.0" } }),
  "src/App.tsx": `import { Routes, Route } from "react-router-dom";
import Home from "./pages/Home";
import Pricing from "./pages/Pricing";
import Projects from "./pages/Projects";
import Project from "./pages/Project";
export default function App() { return <Routes><Route path="/" element={<Home />} /><Route path="/pricing" element={<Pricing />} /><Route path="/projects" element={<Projects />} /><Route path="/projects/:id" element={<Project />} /></Routes>; }
`,
  "src/lib/supabase.ts": "export const supabase = {} as any;\n",
  // An API client every page imports: its calls belong to no page
  "src/lib/api.ts": "export const me = () => fetch(\"/api/me\");\n",
  "src/pages/Home.tsx": `import { me } from "../lib/api";\nexport default function Home() { fetch(\`\${import.meta.env.VITE_API}/api/posts?limit=5\`); me(); return null; }\n`,
  "src/pages/Pricing.tsx": `import { supabase } from "../lib/supabase";\nimport { me } from "../lib/api";\nexport default function Pricing() { supabase.functions.invoke("get-plans"); me(); return null; }\n`,
  "src/pages/Projects.tsx": `import { supabase } from "../lib/supabase";\nimport { me } from "../lib/api";\nexport default function Projects() { supabase.from("projects").select(); supabase.storage.from("plans"); me(); return null; }\n`,
  "src/pages/Project.tsx": `import { supabase } from "../lib/supabase";\nimport { me } from "../lib/api";\nexport default function Project({ id }) { supabase.from("projects").select().eq("id", id); supabase.rpc("archive_project"); me(); return null; }\n`,
  "server/index.ts": `import express from "express";\nimport posts from "./posts";\nconst app = express();\napp.use("/api", posts);\napp.get("/api/me", (req, res) => res.json({}));\n`,
  "server/posts.ts": `import { Router } from "express";\nimport { list } from "./db";\nconst router = Router();\nrouter.get("/posts", (req, res) => res.json(list()));\nexport default router;\n`,
  "server/db.ts": "export const list = () => [];\n",
  "supabase/functions/get-plans/index.ts": "Deno.serve(() => new Response(\"[]\"));\n",
  "supabase/functions/_shared/cors.ts": "export const cors = {};\n",
  // Both tables at once: this migration belongs to neither
  "supabase/migrations/20261101_init.sql": "create table public.projects (id uuid);\ncreate table plans (id uuid);\n",
};

test("the code behind a page: an API route, an edge function or a table its own code calls, dated by git; never a shared file", async (t) => {
  const app = await gitApp(t, BACKEND_APP);
  await app.commit("First pages", "2026-11-01T10:00:00Z");
  await app.append("server/db.ts", "// cache for a minute\n");
  await app.commit("Cache the post list", "2026-12-01T10:00:00Z");
  await app.append("supabase/functions/get-plans/index.ts", "// annual\n");
  await app.commit("Return annual prices", "2026-12-02T10:00:00Z", { body: "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" });
  await app.write("supabase/migrations/20261203_archive.sql", "alter table projects add column archived_at timestamptz;\n");
  await app.commit("Add archived_at to projects", "2026-12-03T10:00:00Z", { name: "gpt-engineer-app[bot]", email: "1+gpt-engineer-app[bot]@users.noreply.github.com" });
  // A shared server file and the shared migration change last: no page takes them
  await app.append("server/index.ts", "// logging\n");
  await app.write("supabase/functions/_shared/cors.ts", "export const cors = { origin: \"*\" };\n");
  await app.commit("Log every request", "2026-12-05T10:00:00Z");

  const { pages, behind } = await readChanges(await scanRepository(app.root));
  assert.deepEqual(behind.get("/"), { at: "2026-12-01T10:00:00.000Z", file: "server/db.ts", files: 1, commit: behind.get("/").commit, subject: "Cache the post list", by: "Sam Lee", through: { kind: "api", name: "/posts" } },
    "a router mounted under /api still answers /api/posts; the file it alone imports is its own");
  assert.equal(behind.get("/pricing").by, "Claude Code");
  assert.deepEqual(behind.get("/pricing").through, { kind: "function", name: "get-plans" });
  assert.equal(behind.get("/pricing").file, "supabase/functions/get-plans/index.ts");
  assert.equal(behind.get("/projects").subject, "Add archived_at to projects");
  assert.deepEqual(behind.get("/projects").through, { kind: "table", name: "projects" }, "storage.from(\"plans\") is a bucket, not the plans table");
  assert.equal(behind.get("/projects/:id").by, "Lovable");
  assert.equal(pages.get("/").subject, "First pages", "the page's own code is dated apart");

  // The agent at work on the table: work not committed yet
  const before = Date.now() - 1000;
  await app.write("supabase/migrations/20261210_owner.sql", "alter table public.projects add column owner uuid;\n");
  const now = (await readChanges(await scanRepository(app.root))).behind.get("/projects");
  assert.equal(now.uncommitted, true);
  assert.ok(Date.parse(now.at) >= before);
  assert.equal(now.file, "supabase/migrations/20261210_owner.sql");
});

test("Next.js route handlers answer the addresses a page spells, with or without a parameter", async (t) => {
  const app = await gitApp(t, {
    "package.json": JSON.stringify({ name: "web", dependencies: { next: "15.0.0", react: "^19.0.0" } }),
    "app/pricing/page.tsx": "export default async function Pricing() { await fetch(\"/api/plans\"); return null; }\n",
    "app/projects/[id]/page.tsx": "export default function Project({ id }) { fetch(`/api/projects/${id}/runs`, { method: \"POST\" }); return null; }\n",
    "app/about/page.tsx": "export default function About() { return <a href=\"/api\">API</a>; }\n",
    "app/api/plans/route.ts": "export async function GET() { return Response.json([]); }\n",
    "app/api/projects/[id]/runs/route.ts": "export async function POST() { return Response.json({}); }\n",
  });
  await app.commit("Pages and routes", "2026-11-01T10:00:00Z");
  await app.append("app/api/projects/[id]/runs/route.ts", "// queue\n");
  await app.commit("Queue runs", "2026-12-04T10:00:00Z");
  const { behind } = await readChanges(await scanRepository(app.root));
  assert.deepEqual(behind.get("/pricing").through, { kind: "api", name: "/api/plans" });
  assert.equal(behind.get("/projects/:id").subject, "Queue runs");
  assert.deepEqual(behind.get("/projects/:id").through, { kind: "api", name: "/api/projects/:id/runs" });
  assert.equal(behind.has("/about"), false, "a link to /api calls nothing");
});

test("shared code dates a page's pictures alone: a part two pages reach, the app's frame and its CSS, the style config; never the code behind", async (t) => {
  const app = await gitApp(t, {
    ...ROUTER_APP,
    "src/main.tsx": `import App from "./App";\nimport "./index.css";\nexport default App;\n`,
    "src/index.css": "body { margin: 0; }\n",
    "src/App.tsx": ROUTER_APP["src/App.tsx"].replace(`import Home`, `import { Layout } from "./components/Layout";\nimport Home`),
    "src/components/Layout.tsx": `import { Header } from "./Header";\nexport const Layout = () => <Header />;\n`,
    "src/components/Header.tsx": "export const Header = () => <header />;\n",
    "tailwind.config.ts": "export default {};\n",
    "src/pages/Home.tsx": `import { Button } from "../components/Button";\nexport default function Home() { fetch("/api/plans"); return <Button />; }\n`,
    "api/plans.ts": "export default function handler() {}\n",
  });
  await app.commit("First pages", "2026-11-20T10:00:00Z");
  let { pages, shared } = await readChanges(await scanRepository(app.root));
  assert.equal(shared.get("/").at, "2026-11-20T10:00:00.000Z");

  // The header in the app's frame: every page shows it, none owns it
  await app.append("src/components/Header.tsx", "// taller\n");
  await app.commit("A taller header", "2026-12-01T10:00:00Z");
  ({ pages, shared } = await readChanges(await scanRepository(app.root)));
  assert.equal(shared.get("/").at, "2026-12-01T10:00:00.000Z");
  assert.equal(shared.get("/").file, "src/components/Header.tsx");
  assert.equal(shared.get("/pricing").at, "2026-12-01T10:00:00.000Z");
  assert.equal(pages.get("/").at, "2026-11-20T10:00:00.000Z", "the page's own change is still its own");

  // Button: Home reaches it, and Pricing through PlanCard
  await app.append("src/components/Button.tsx", "// rounder\n");
  await app.commit("Round the buttons", "2026-12-02T10:00:00Z");
  ({ shared } = await readChanges(await scanRepository(app.root)));
  assert.equal(shared.get("/").file, "src/components/Button.tsx");
  assert.equal(shared.get("/pricing").file, "src/components/Button.tsx");

  // The global CSS and the style config
  await app.append("src/index.css", "h1 { color: navy; }\n");
  await app.commit("Navy headings", "2026-12-03T10:00:00Z");
  ({ shared } = await readChanges(await scanRepository(app.root)));
  assert.equal(shared.get("/pricing").file, "src/index.css");
  await app.append("tailwind.config.ts", "// colours\n");
  await app.commit("Colours", "2026-12-04T10:00:00Z");
  ({ shared } = await readChanges(await scanRepository(app.root)));
  assert.equal(shared.get("/").file, "tailwind.config.ts");

  // The code behind is not shared code
  await app.append("api/plans.ts", "// cheaper\n");
  await app.commit("Cheaper plans", "2026-12-05T10:00:00Z");
  const after = await readChanges(await scanRepository(app.root));
  assert.equal(after.shared.get("/").at, "2026-12-04T10:00:00.000Z");
  assert.equal(after.behind.get("/").at, "2026-12-05T10:00:00.000Z");
});

test("a Next.js layout dates the pages below its folder", async (t) => {
  const app = await gitApp(t, {
    "package.json": JSON.stringify({ name: "web", dependencies: { next: "15.0.0", react: "^19.0.0" } }),
    "app/layout.tsx": `import { Nav } from "./nav";\nexport default function Root({ children }) { return <html><body><Nav />{children}</body></html>; }\n`,
    "app/nav.tsx": "export const Nav = () => <nav />;\n",
    "app/page.tsx": "export default function Home() { return null; }\n",
    "app/dashboard/layout.tsx": "export default function Dash({ children }) { return children; }\n",
    "app/dashboard/page.tsx": "export default function Dashboard() { return null; }\n",
  });
  await app.commit("Pages", "2026-11-01T10:00:00Z");
  await app.append("app/dashboard/layout.tsx", "// sidebar\n");
  await app.commit("A sidebar", "2026-12-01T10:00:00Z");
  let { shared } = await readChanges(await scanRepository(app.root));
  assert.equal(shared.get("/dashboard").file, "app/dashboard/layout.tsx");
  assert.equal(shared.get("/").at, "2026-11-01T10:00:00.000Z", "Home is outside the dashboard's folder");
  await app.append("app/nav.tsx", "// links\n");
  await app.commit("Links", "2026-12-02T10:00:00Z");
  ({ shared } = await readChanges(await scanRepository(app.root)));
  assert.equal(shared.get("/").file, "app/nav.tsx", "the root layout's nav is over every page");
  assert.equal(shared.get("/dashboard").file, "app/nav.tsx");
});

test("a Svelte, Vue or Astro page's imports are followed: shared code they show dates their pictures", async (t) => {
  const app = await gitApp(t, {
    "package.json": JSON.stringify({ name: "kit", devDependencies: { "@sveltejs/kit": "2", svelte: "5", vite: "6" } }),
    "src/routes/+page.svelte": `<script>\n  import Card from "$lib/Card.svelte";\n</script>\n<Card />\n`,
    "src/routes/about/+page.svelte": `<script lang="ts">\n  import Card from "../../lib/Card.svelte";\n  import { title } from "$lib/title";\n</script>\n<h1>{title}</h1><Card />\n`,
    "src/lib/Card.svelte": "<div>card</div>\n",
    "src/lib/title.ts": "export const title = 'About';\n",
  });
  await app.commit("Pages", "2026-11-01T10:00:00Z");
  await app.append("src/lib/Card.svelte", "<!-- rounder -->\n");
  await app.commit("A rounder card", "2026-12-01T10:00:00Z");
  await app.append("src/lib/title.ts", "// about us\n");
  await app.commit("About us", "2026-12-02T10:00:00Z");
  const { pages, shared } = await readChanges(await scanRepository(app.root));
  assert.equal(shared.get("/").file, "src/lib/Card.svelte", "the card both pages import");
  assert.equal(shared.get("/about").file, "src/lib/Card.svelte");
  assert.equal(pages.get("/about").file, "src/lib/title.ts", "a file only About imports is About's own");
  assert.equal(pages.get("/").at, "2026-11-01T10:00:00.000Z");
});

test("a page none of whose code can move the browser needs no wait for a redirect", async (t) => {
  const app = await gitApp(t, {
    ...ROUTER_APP,
    "src/pages/Home.tsx": `import { Button } from "../components/Button";\nimport { useLocation } from "react-router-dom";\nexport default function Home() { const location = useLocation(); return <Button />; }\n`,
    "src/pages/Pricing.tsx": `import { useNavigate } from "react-router-dom";\nexport default function Pricing() { const navigate = useNavigate(); if (!session) navigate("/auth"); return null; }\n`,
  });
  await app.commit("Pages", "2026-11-01T10:00:00Z");
  assert.deepEqual([...await redirectFree(await scanRepository(app.root))], ["/"], "a location read is no redirect");
  // A hand-made router that reaches the history by a name it builds
  await app.write("src/pages/Home.tsx", `export default function Home() { const go = (to, r) => history[r ? "replaceState" : "pushState"](null, "", to); setTimeout(() => go("/auth", true), 400); return null; }\n`);
  assert.deepEqual([...await redirectFree(await scanRepository(app.root))], [], "pushState or replaceState, however reached");
  await app.write("src/pages/Home.tsx", `import { useRouter } from "next/navigation";\nexport default function Home() { const r = useRouter(); r.push("/auth"); return null; }\n`);
  assert.deepEqual([...await redirectFree(await scanRepository(app.root))], [], "a router held under any name");
  await app.write("src/pages/Home.tsx", `export default function Home() { return null; }\n`);
  assert.deepEqual([...await redirectFree(await scanRepository(app.root))], ["/"]);
  // A guard in the app's frame: every page may be sent away
  await app.write("src/App.tsx", ROUTER_APP["src/App.tsx"].replace("export default", `const Guard = () => <Navigate to="/auth" />;\nexport default`));
  assert.deepEqual([...await redirectFree(await scanRepository(app.root))], []);
});

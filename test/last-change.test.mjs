// No background pictures here: pictures.test.mjs covers them
process.env.VIBEGARDEN_PICTURES ??= "0";
import assert from "node:assert/strict";
import { test } from "node:test";
import { execFile, spawn } from "node:child_process";
import { mkdtemp, mkdir, writeFile, appendFile, readFile, rename, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { promisify } from "node:util";
import { scanRepository } from "../src/scan.mjs";
import { importsReader, readLastChanges, readChanges, redirectFree, saysWords, whoMade, commitUrl, lastCommits } from "../src/last-change.mjs";
import { createGarden } from "../src/garden.mjs";
import { oldShape } from "./fixtures/old-shape.mjs";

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
  return { root, write, commit, git, append: (path, text) => appendFile(join(root, path), text) };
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
  const pages = oldShape(graph).nodes.filter((n) => n.type === "page");
  assert.ok(pages.length >= 2);
  for (const p of pages) assert.equal(p.lastChange?.subject, "First pages", `${p.role} ${p.path}`);
});

// A script just written is run once before any read is timed through it:
// the first run of a new program can wait many seconds on the system's own
// check of it (macOS, more so with other test files running), and every
// call made meanwhile waits with it. Later runs start at once
const firstRun = (script) => exec(script, ["--version"], { timeout: 120000 }).catch(() => {});

// A git whose status doesn't answer while `slow` is there, as on a large
// repo or a busy disk: whatever a read is given runs out, however fast or
// slow this machine is. Off, a status held meanwhile answers
async function slowGit(t) {
  const bin = await mkdtemp(join(tmpdir(), "vibegarden-slow-git-"));
  const { stdout: real } = await exec("which", ["git"]);
  await writeFile(join(bin, "git"), `#!/bin/sh\ncase "$*" in *status*) while [ -f ${bin}/slow ]; do sleep 0.05; done;; esac\nexec ${real.trim()} "$@"\n`, { mode: 0o755 });
  await firstRun(join(bin, "git"));
  const path = process.env.PATH;
  process.env.PATH = `${bin}:${path}`;
  t.after(async () => { process.env.PATH = path; await rm(bin, { recursive: true, force: true }); });
  return { on: () => writeFile(join(bin, "slow"), ""), off: () => rm(join(bin, "slow"), { force: true }) };
}
const until = async (ok, ms) => { for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 100))) if (ok()) return true; return ok(); };

test("a slow git says so, apart from no git at all; the garden keeps the dates it had, and reads a first that timed out again", { timeout: 180000 }, async (t) => {
  const root = await mkdtemp(join(tmpdir(), "vibegarden-no-git-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const [path, text] of Object.entries(ROUTER_APP)) { await mkdir(dirname(join(root, path)), { recursive: true }); await writeFile(join(root, path), text); }
  // Time enough on a busy machine: this is about no git, not how fast
  assert.equal((await readChanges(await scanRepository(root), { timeoutMs: 120000 })).failed, undefined, "outside git, nothing failed");

  const app = await gitApp(t, ROUTER_APP);
  await app.commit("First pages", "2026-11-20T10:00:00Z");
  const git = await slowGit(t);
  await git.on();
  assert.equal((await readChanges(await scanRepository(app.root))).failed, true);

  // A first read that timed out: no dates yet, then one more read with
  // longer to finish brings them, once git answers
  const out = await mkdtemp(join(tmpdir(), "vibegarden-last-change-out-"));
  // The garden's own reads, each with the time it gives git. One read again
  // has longer than the first, here as long as this machine needs: a busy
  // one can use the whole 30 s before git answers at all
  const gave = [];
  const readDates = (scan, options = {}) => { gave.push(options.timeoutMs ?? null); return readChanges(scan, options.timeoutMs ? { timeoutMs: 600000 } : options); };
  const garden = createGarden({ repo: app.root, out, lastRun: false, throttleMs: 0, readDates });
  // Closed before its folder goes: what it was writing is done
  t.after(async () => { await garden.close(); await rm(out, { recursive: true, force: true }); });
  const pagesOf = (graph) => oldShape(graph).nodes.filter((n) => n.type === "page");
  const dated = () => pagesOf(garden.graph).filter((n) => n.lastChange).length;
  // The first snapshot from now on that `ok` says yes to
  const published = (ok) => new Promise((done) => { const off = garden.subscribe((s) => { if (ok(s.graph)) { off(); done(s); } }); });
  await garden.start();
  assert.equal(dated(), 0);
  const datedOut = published((graph) => pagesOf(graph).filter((n) => n.lastChange).length >= 2);
  await git.off();
  await datedOut;
  assert.ok(dated() >= 2, "the dates come in the background, and go out to the viewer");
  assert.deepEqual(gave, [null, 30000], "the first read has the usual time, the one again 30 s");

  // A later read that times out keeps the dates the garden had
  await git.on();
  await app.append("src/pages/Pricing.tsx", "// seats\n");
  await garden.changed([join(app.root, "src/pages/Pricing.tsx")]);
  assert.ok(dated() >= 2, "the last good dates stay");
  // and the read after it, once git answers, brings the change
  const changedOut = published((graph) => pagesOf(graph).some((n) => n.lastChange?.uncommitted));
  await git.off();
  await changedOut;
});

// How the dates were read before: every wanted path given to git as a
// pathspec. Path → the short hash of its newest commit
async function byPathspec(dir, paths) {
  const { stdout } = await exec("git", ["-c", "core.quotePath=false", "--literal-pathspecs", "-C", dir, "log", "--relative", "--name-only", "--no-merges",
    "--format=%x1e%h%x1d", "--", ...paths], { maxBuffer: 64 * 1024 * 1024 });
  const found = new Map();
  for (const record of stdout.split("\x1e")) {
    const end = record.indexOf("\x1d");
    if (end < 0) continue;
    for (const f of record.slice(end + 1).split("\n")) if (paths.includes(f) && !found.has(f)) found.set(f, record.slice(0, end));
  }
  return found;
}

// A git that notes every call (its own process id, then its arguments). A
// log it reads plain notes how it ends: `ended` and git's code once git has
// written all of it, or `stopped` when it is told to end first. While `hang`
// is there it stays after a log has been written out, until it is ended
async function watchedGit(t) {
  const bin = await mkdtemp(join(tmpdir(), "vibegarden-watched-git-"));
  const { stdout } = await exec("which", ["git"]);
  const real = stdout.trim();
  await writeFile(join(bin, "git"), `#!/bin/sh
echo "$$ $*" >> ${bin}/calls
case "$*" in *--name-only*)
  trap 'echo "$$ stopped" >> ${bin}/ends; [ -n "$git" ] && kill $git 2>/dev/null; exit 143' TERM
  ${real} "$@" & git=$!
  wait $git; code=$?
  echo "$$ ended $code" >> ${bin}/ends
  [ -f ${bin}/hang ] && exec sleep 600
  exit $code;;
esac
exec ${real} "$@"
`, { mode: 0o755 });
  await firstRun(join(bin, "git"));
  await rm(join(bin, "calls"), { force: true });
  const path = process.env.PATH;
  process.env.PATH = `${bin}:${path}`;
  t.after(async () => { process.env.PATH = path; await rm(bin, { recursive: true, force: true }); });
  const lines = async (file) => (await readFile(join(bin, file), "utf8").catch(() => "")).split("\n").filter(Boolean).map((line) => ({ pid: Number(line.split(" ")[0]), args: line.slice(line.indexOf(" ") + 1) }));
  return {
    calls: () => lines("calls"),
    // How the log read by process `pid` ended, once it has
    ended: async (pid) => { for (;;) { const end = (await lines("ends")).find((e) => e.pid === pid); if (end) return end.args; await new Promise((r) => setTimeout(r, 50)); } },
    clear: () => rm(join(bin, "calls"), { force: true }),
    hang: () => writeFile(join(bin, "hang"), ""),
  };
}

test("one pass over the log gives the dates pathspecs gave: merges, a moved file, an app below the repository's root", async (t) => {
  const web = (files) => Object.fromEntries(Object.entries(files).map(([path, text]) => [`apps/web/${path}`, text]));
  const app = await gitApp(t, {
    "package.json": JSON.stringify({ name: "root", private: true, workspaces: ["apps/*"] }),
    "docs/notes.md": "notes\n",
    ...web({ ...ROUTER_APP, "src/components/Old.tsx": "export const Old = () => null;\n" }),
  });
  await app.commit("First pages", "2026-11-01T10:00:00Z");
  // A side branch changes Home, main changes PlanCard, and they merge
  await app.git(["checkout", "-q", "-b", "side"]);
  await app.append("apps/web/src/pages/Home.tsx", "// friendlier\n");
  await app.commit("Make the hero friendlier", "2026-11-05T10:00:00Z");
  await app.git(["checkout", "-q", "main"]);
  await app.append("apps/web/src/components/PlanCard.tsx", "// annual\n");
  await app.commit("Add an annual toggle", "2026-11-06T10:00:00Z");
  const merged = { GIT_AUTHOR_DATE: "2026-11-07T10:00:00Z", GIT_COMMITTER_DATE: "2026-11-07T10:00:00Z" };
  await app.git(["merge", "-q", "--no-ff", "-m", "Merge side", "side"], merged);
  // A file moves and the page takes it under its new name
  await rename(join(app.root, "apps/web/src/components/Old.tsx"), join(app.root, "apps/web/src/components/Seats.tsx"));
  await app.append("apps/web/src/pages/Pricing.tsx", `import { Old as Seats } from "../components/Seats";\n`);
  await app.commit("Move the seats", "2026-11-10T10:00:00Z");
  // Outside the app, and a file of the same name as one in it
  await app.write("src/pages/Home.tsx", "// not the app's\n");
  await app.append("docs/notes.md", "more\n");
  await app.commit("Notes", "2026-12-01T10:00:00Z");

  const dir = join(app.root, "apps/web");
  const paths = ["src/pages/Home.tsx", "src/pages/Pricing.tsx", "src/components/PlanCard.tsx", "src/components/Seats.tsx", "src/components/Button.tsx", "src/App.tsx", "src/components/Never.tsx"];
  const before = await byPathspec(dir, paths);
  const now = await lastCommits(dir, paths, Date.now() + 30000);
  assert.equal(now.cut, undefined);
  assert.deepEqual(new Map([...now].map(([f, c]) => [f, c.commit])), before, "path for path, the commit a pathspec read names");
  assert.equal(now.get("src/pages/Home.tsx").subject, "Make the hero friendlier", "the side branch's commit, not the merge and not the file outside the app");
  assert.equal(now.get("src/components/Seats.tsx").subject, "Move the seats");
  assert.deepEqual(now.get("src/components/Seats.tsx").files.sort(), ["src/components/Seats.tsx", "src/pages/Pricing.tsx"]);
  assert.equal(now.get("src/components/Button.tsx").subject, "First pages");
  assert.equal(now.has("src/components/Never.tsx"), false, "a file no commit lists has no date");

  const { pages } = await readChanges(await scanRepository(app.root), { timeoutMs: 30000 });
  assert.deepEqual(pages.get("/"), { at: "2026-11-05T10:00:00.000Z", file: "apps/web/src/pages/Home.tsx", files: 1, commit: before.get("src/pages/Home.tsx"), subject: "Make the hero friendlier", by: "Sam Lee" });
  assert.equal(pages.get("/pricing").subject, "Move the seats");
  assert.equal(pages.get("/pricing").files, 2, "Pricing.tsx and the moved Seats.tsx, in one commit");
});

test("the log is read by one git process however many files there are, and none is named to it", async (t) => {
  const files = { ...ROUTER_APP };
  const names = Array.from({ length: 300 }, (_, i) => `Part${i}`);
  for (const name of names) files[`src/parts/${name}.tsx`] = `export const ${name} = () => null;\n`;
  files["src/pages/Home.tsx"] = `${names.map((n) => `import { ${n} } from "../parts/${n}";`).join("\n")}\nexport default function Home() { return [${names.join(", ")}]; }\n`;
  const app = await gitApp(t, files);
  await app.commit("First pages", "2026-11-20T10:00:00Z");
  await app.append("src/parts/Part7.tsx", "// seven\n");
  await app.commit("Part seven", "2026-12-01T10:00:00Z");
  const scan = await scanRepository(app.root);
  const git = await watchedGit(t);
  await git.clear();
  // Time enough on a busy machine: this is about how git is asked, not how fast
  const { pages, failed } = await readChanges(scan, { timeoutMs: 120000 });
  assert.equal(failed, undefined);
  assert.equal(pages.get("/").subject, "Part seven");
  assert.equal(pages.get("/").file, "src/parts/Part7.tsx");
  // This repository's: a read left from an earlier test (a garden's, in the
  // background) may still be asking git about its own
  const logs = (await git.calls()).filter((c) => c.args.includes(` -C ${app.root} `) && / log /.test(` ${c.args} `));
  assert.equal(logs.length, 1, logs.map((c) => c.args).join("\n"));
  assert.doesNotMatch(logs[0].args, /Part\d|\.tsx| -- /, "no pathspecs");
});

// A long history made at once: `count` commits, each touching twelve of
// 600 files below old/, then one newest commit touching a.txt and b.txt
function longHistory(root, count) {
  return new Promise((done, failed) => {
    const git = spawn("git", ["-C", root, "fast-import", "--quiet"], { stdio: ["pipe", "ignore", "inherit"] });
    git.on("error", failed);
    git.on("close", (code) => (code ? failed(new Error(`git fast-import: ${code}`)) : done()));
    const commit = (n, message, files) => {
      let text = `commit refs/heads/main\nmark :${n}\ncommitter Sam Lee <sam@example.com> ${1700000000 + n * 60} +0000\ndata ${Buffer.byteLength(message)}\n${message}\n${n > 1 ? `from :${n - 1}\n` : ""}`;
      for (const [path, body] of files) text += `M 100644 inline ${path}\ndata ${Buffer.byteLength(body)}\n${body}\n`;
      return text;
    };
    let all = "";
    for (let n = 1; n <= count; n++) all += commit(n, `Change ${n}`, [...Array.from({ length: 12 }, (_, i) => [`old/dir${(n + i) % 30}/file${(n * 7 + i) % 20}.txt`, `${n}\n`]), ...(n === 1 ? [["a.txt", "a\n"], ["b.txt", "b\n"]] : [])]);
    all += commit(count + 1, "The newest", [["a.txt", "a again\n"], ["b.txt", "b again\n"]]);
    git.stdin.end(all);
  });
}
const gone = (pid) => { try { process.kill(pid, 0); return false; } catch (error) { return error.code === "ESRCH"; } };

test("git is stopped as soon as every file has its commit, long before the whole log is read", { timeout: 120000 }, async (t) => {
  const root = await mkdtemp(join(tmpdir(), "vibegarden-long-history-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await exec("git", ["-C", root, "init", "-q", "-b", "main"]);
  await longHistory(root, 4500);
  // The whole log is far more than a pipe holds, so git can't have written
  // it all before it is read: one stopped early still had lines to give
  const { stdout: all } = await exec("git", ["-C", root, "log", "--name-only", "--no-merges"], { maxBuffer: 64 * 1024 * 1024 });
  assert.ok(all.length > 1024 * 1024, `the whole log is ${all.length} bytes`);
  const git = await watchedGit(t);
  // Each read's answer, and how its git ended. Time enough on a busy
  // machine: this is about when git is stopped, not how fast
  const read = async (paths) => {
    await git.clear();
    const found = await lastCommits(root, paths, Date.now() + 60000);
    const [log] = (await git.calls()).filter((c) => /--name-only/.test(c.args));
    return { found, end: await git.ended(log.pid) };
  };
  const whole = await read(["a.txt", "b.txt", "never.txt"]);
  assert.equal(whole.found.get("a.txt").subject, "The newest");
  assert.equal(whole.found.has("never.txt"), false);
  assert.equal(whole.found.cut, undefined, "the whole log was read, to its end");
  assert.equal(whole.end, "ended 0", "git wrote the whole log out");
  const early = await read(["a.txt", "b.txt"]);
  assert.equal(early.found.get("a.txt").subject, "The newest");
  assert.equal(early.found.get("a.txt"), early.found.get("b.txt"), "one commit for both");
  assert.deepEqual(early.found.get("a.txt").files, ["a.txt", "b.txt"]);
  assert.equal(early.found.cut, undefined);
  assert.equal(early.end, "stopped", "git was stopped with most of the log still to write");

  // The same with a git that stays after its last line: the answer doesn't
  // wait for it, as git won't end before the deadline, and it is ended
  await git.hang();
  await git.clear();
  const found = await lastCommits(root, ["a.txt", "b.txt"], Date.now() + 60000);
  assert.equal(found.cut, undefined, "no wait for git to end by itself");
  assert.equal(found.get("b.txt").subject, "The newest");
  const [log] = (await git.calls()).filter((c) => /--name-only/.test(c.args));
  assert.ok(await until(() => gone(log.pid), 60000), "git was ended");
  // A file never found is given up on at the deadline, with what was found:
  // git, staying, never ends the read itself
  const late = await lastCommits(root, ["a.txt", "never.txt"], Date.now() + 5000);
  assert.equal(late.cut, true);
  assert.equal(late.get("a.txt").subject, "The newest");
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
import { oldShape } from "./fixtures/old-shape.mjs";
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
  assert.deepEqual(behind.get("/"), { at: "2026-12-01T10:00:00.000Z", file: "server/db.ts", files: 1, commit: behind.get("/").commit, subject: "Cache the post list", by: "Sam Lee", through: { kind: "api", name: "/api/posts" } },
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

test("a shared module says something of a page where it writes out what pages show, helpers beside it or not", () => {
  for (const [text, says] of [
    ['export const plans = [{ name: "Growing team", price: 12 }];', true], ['export const TABS = [{ label: "Overview" }] as const;', true],
    ['export const button = cva("px-2", {});', true], ['export const palette = { brand: "#2563eb" };', true], ['export const T = { hi: "こんにちは" };', true],
    ['export const T = ["Save changes"];\nexport function f() { return 1; }', true],
    ["export function each(x) { return `${x} each month`; }", false], ['export const KEY = "acme_theme"; export const API = "/api/v1";', false], ['export const ROLES = ["admin", "member"];', false],
  ]) assert.equal(saysWords(text), says, text);
});

test("a stylesheet's own imports are followed, and a folder of texts a script loads", async () => {
  const files = { "src/app.scss": '@use "tokens";\n@import "./theme.css";\n', "src/_tokens.scss": "", "src/theme.css": "", "src/blog.ts": 'const all = import.meta.glob("./posts/*.md");', "src/posts/a.md": "", "src/posts/deep/b.md": "", "src/disk.ts": 'readdirSync("content/news");', "content/news/c.mdx": "", "content/other/d.mdx": "" };
  const { importsOf } = importsReader({ files: new Set(Object.keys(files)), aliases: [], read: async (f) => files[f] });
  assert.deepEqual((await importsOf("src/app.scss")).sort(), ["src/_tokens.scss", "src/theme.css"]);
  assert.deepEqual(await importsOf("src/blog.ts"), ["src/posts/a.md"]);
  assert.deepEqual(await importsOf("src/disk.ts"), ["content/news/c.mdx"]);
});

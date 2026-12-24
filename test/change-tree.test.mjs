// A version's files read from git with nothing checked out
// (src/change-tree.mjs), and its routes read from them (src/change-routes.mjs)
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { withChangeTree } from "../src/change-copy.mjs";
import { createRoutes, listFromGit, listOf } from "../src/change-routes.mjs";
import { createBlobs, versionFiles } from "../src/change-tree.mjs";
import { tempFolder } from "./fixtures/folder.mjs";

const git = (repo, ...args) => execFileSync("git", ["-C", repo, "-c", "user.name=T", "-c", "user.email=t@example.test", "-c", "commit.gpgsign=false", ...args], { encoding: "utf8" }).trim();
const head = (repo) => git(repo, "rev-parse", "HEAD");
async function repoOf(t, name, files) {
  const repo = await tempFolder(t, name, files);
  git(repo, "init", "-q"); git(repo, "add", "."); git(repo, "commit", "-qm", "One");
  return repo;
}
const processes = () => execFileSync("ps", ["-Ao", "command"], { encoding: "utf8" }).split("\n");

test("what git holds is read by its name or as a commit has it, bytes as they are, in the order asked, and kept", async (t) => {
  const repo = await repoOf(t, "blobs", { "a.txt": "one\n", "src/b.txt": "twö" });
  await writeFile(join(repo, "c.bin"), Buffer.from([0, 255, 10, 13, 200]));
  git(repo, "add", "."); git(repo, "commit", "-qm", "Two");
  const rev = head(repo), blobs = createBlobs(repo);
  t.after(() => blobs.close());
  const a = git(repo, "rev-parse", `${rev}:a.txt`);
  assert.equal(await blobs.text(a), "one\n");
  assert.equal(await blobs.text(`${rev}:src/b.txt`), "twö");
  assert.deepEqual([...await blobs.bytes(`${rev}:c.bin`)], [0, 255, 10, 13, 200], "no byte is read as text");
  assert.equal(await blobs.text(`${rev}:none.txt`), null, "the commit has no such file");
  assert.equal(await blobs.text("0".repeat(40)), null, "git has no such blob");
  assert.equal(await blobs.text(`${rev}:src`), null, "a folder is no file");
  for (const name of ["HEAD:a.txt", "a.txt", `${rev}:a\nb`, "", null]) assert.equal(await blobs.bytes(name), null, `never asked: ${JSON.stringify(name)}`);
  const many = await Promise.all([`${rev}:a.txt`, `${rev}:none`, `${rev}:src/b.txt`, a, `${rev}:c.bin`].map((name) => blobs.bytes(name)));
  assert.deepEqual(many.map((b) => b?.length ?? null), [4, null, 4, 4, 5]);
  assert.equal(await blobs.bytes(a), await blobs.bytes(a), "kept: the same bytes are handed out again");
});

test("the one git process ends when nothing is asked for a while, starts again when asked, and a failure is said", { skip: process.platform === "win32" }, async (t) => {
  const repo = await repoOf(t, "blobs-idle", { "a.txt": "one" }), rev = head(repo);
  const blobs = createBlobs(repo, { idleMs: 50, kept: 0 });
  t.after(() => blobs.close());
  const mine = () => processes().filter((line) => line.includes(repo) && line.includes("cat-file")).length;
  assert.equal(await blobs.text(`${rev}:a.txt`), "one");
  assert.equal(mine(), 1);
  await new Promise((done) => setTimeout(done, 400));
  assert.equal(mine(), 0, "ended by itself");
  assert.equal(await blobs.text(`${rev}:a.txt`), "one", "asked again, with nothing kept");
  blobs.close();

  const nowhere = createBlobs(join(repo, "none"));
  await assert.rejects(nowhere.bytes(`${rev}:a.txt`), "no repository there: not said to be a missing file");
});

test("a commit's files are listed and read as a folder on disk is, under its app folder, a link being no file", { skip: process.platform === "win32" }, async (t) => {
  const repo = await repoOf(t, "version-files", { "package.json": "{}", "web/package.json": { name: "web" }, "web/src/a.ts": "a", "web/src/deep/b.ts": "b", "docs/readme.md": "r" });
  await symlink("a.ts", join(repo, "web/src/link.ts"));
  git(repo, "add", "."); git(repo, "commit", "-qm", "A link");
  const rev = head(repo), blobs = createBlobs(repo);
  t.after(() => blobs.close());
  const fs = await versionFiles(repo, "web", rev, blobs);
  const names = async (path) => (await fs.readdir(join(fs.root, path), { withFileTypes: true })).map((e) => `${e.name}${e.isDirectory() ? "/" : ""}`).sort();
  assert.deepEqual(await names(""), ["package.json", "src/"]);
  assert.deepEqual(await names("src"), ["a.ts", "deep/"]);
  assert.equal(JSON.parse(await fs.readFile(join(fs.root, "package.json"), "utf8")).name, "web");
  assert.equal(await fs.readFile(join(fs.root, "src/deep/b.ts"), "utf8"), "b");
  assert.equal((await fs.stat(join(fs.root, "src"))).isDirectory(), true);
  assert.equal((await fs.stat(join(fs.root, "src/a.ts"))).isDirectory(), false);
  for (const path of ["src/link.ts", "src/none.ts", "../docs/readme.md", "../package.json"]) await assert.rejects(fs.readFile(join(fs.root, path), "utf8"), { code: "ENOENT" }, path);
  await assert.rejects(fs.readdir(join(fs.root, "none")), { code: "ENOENT" });
  await assert.rejects(fs.stat(join(fs.root, "none")), { code: "ENOENT" });
  assert.equal(fs.failed(), false, "a file that isn't there is no failure");

  assert.deepEqual(await (await versionFiles(repo, null, rev, blobs)).readdir((await versionFiles(repo, null, rev, blobs)).root).then((all) => all.map((e) => e.name).sort()), ["docs", "package.json", "web"]);
  assert.equal(await versionFiles(repo, "mobile", rev, blobs), null, "no such app folder in the commit");
  await assert.rejects(versionFiles(repo, "web", "0".repeat(40), blobs), "no such commit");

  const gone = { ...blobs, text: async () => { throw new Error("git stopped answering"); } };
  const broken = await versionFiles(repo, "web", rev, gone);
  await assert.rejects(broken.readFile(join(broken.root, "src/a.ts"), "utf8"));
  assert.equal(broken.failed(), true, "what was read with it can't be trusted");
});

const APPS = {
  "a Next app": { "package.json": { dependencies: { next: "15" } }, "app/page.tsx": "", "app/plans/page.tsx": "", "app/old/page.tsx": "import { redirect } from 'next/navigation';\nexport default function Page() { redirect('/plans'); }\n", "app/(shop)/cart/page.tsx": "", "dist/app/built/page.tsx": "", "README.md": "# App" },
  "routes in code": {
    "package.json": { dependencies: { "react-router-dom": "6", vite: "5" } }, "tsconfig.json": { compilerOptions: { paths: { "@/*": ["./src/*"] } } }, "index.html": "<div id=root>",
    "src/paths.ts": "export const ROUTES = { team: '/team' };\n",
    "src/App.tsx": "import { Routes, Route } from 'react-router-dom';\nimport Home from '@/pages/Home';\nimport { Team } from './pages';\nimport { ROUTES } from './paths';\nexport default function App() { return <Routes><Route path='/' element={<Home />} /><Route path={ROUTES.team} element={<Team />} /><Route path='/users/:id' element={<Home />} /></Routes>; }\n",
    "src/pages/Home.tsx": "export default function Home() { return null; }\n", "src/pages/index.ts": "export * from './Team';\n", "src/pages/Team.tsx": "export function Team() { return null; }\n",
  },
  "an app in a workspace": { "package.json": { workspaces: ["apps/*"] }, "apps/docs/package.json": { dependencies: { astro: "5" } }, "apps/docs/src/pages/index.astro": "", "apps/docs/src/pages/guide/start.md": "", "apps/web/package.json": { dependencies: { "@sveltejs/kit": "2" } }, "apps/web/src/routes/+page.svelte": "", "apps/web/src/routes/blog/[slug]/+page.svelte": "" },
  "only a README": { "README.md": "# Soon" },
};
for (const [name, files] of Object.entries(APPS)) {
  test(`${name}: its routes read from git are those read from its files checked out`, async (t) => {
    const repo = await repoOf(t, "routes-git", files), out = await tempFolder(t, "routes-git-out", {}), rev = head(repo), { signal } = new AbortController();
    const blobs = createBlobs(repo);
    t.after(() => blobs.close());
    const version = { rev, key: rev };
    const fromGit = await listFromGit({ repo, app: null, version, blobs });
    const fromFiles = await withChangeTree({ repo, app: null, out, version, signal }, (dir) => listOf(dir));
    assert.notEqual(fromGit, undefined);
    assert.deepEqual(fromGit, fromFiles);
    if (name !== "only a README") assert.ok(fromGit.paths.length >= 2, JSON.stringify(fromGit));
    else assert.deepEqual(fromGit, { empty: true, paths: [] });
  });
}

test("a version is read from its files checked out where git alone can't say: files of its own, no such app folder, git not answering", async (t) => {
  const repo = await repoOf(t, "routes-fallback", { "package.json": { dependencies: { next: "15" } }, "app/page.tsx": "", "app/plans/page.tsx": "" }), out = await tempFolder(t, "routes-fallback-out", {});
  const rev = head(repo), blobs = createBlobs(repo), { signal } = new AbortController();
  t.after(() => blobs.close());
  assert.equal(await listFromGit({ repo, app: null, version: { rev, key: "own", files: { "app/new/page.tsx": "0".repeat(40) } }, blobs }), undefined, "files laid over the commit");
  assert.equal(await listFromGit({ repo, app: null, version: { rev, key: "empty own", files: {} }, blobs }) === undefined, false);
  assert.equal(await listFromGit({ repo, app: "mobile", version: { rev, key: rev }, blobs }), undefined);
  assert.equal(await listFromGit({ repo, app: null, version: { rev: "0".repeat(40), key: "none" }, blobs }), undefined);
  assert.equal(await listFromGit({ repo, app: null, version: { reason: "There was no earlier commit.", first: true }, blobs }), undefined);
  const silent = { bytes: async () => { throw new Error("git stopped answering"); }, text: async () => { throw new Error("git stopped answering"); } };
  assert.equal(await listFromGit({ repo, app: null, version: { rev, key: rev }, blobs: silent }), undefined);

  // The routes are still read, by a checkout, and nothing stays checked out
  const lists = new Map(), store = { routes: (key) => lists.get(key), setRoutes: async (key, list) => { lists.set(key, list); } };
  const routes = createRoutes({ repo, app: null, out, store, blobs: silent });
  const between = await routes.between([{ reason: "There was no earlier commit.", first: true }, { rev, key: rev }], signal);
  assert.deepEqual([...between.values()].map(({ path, kind }) => `${kind} ${path}`), ["new /", "new /plans"]);
  assert.equal(git(repo, "worktree", "list", "--porcelain").split("\n").filter((line) => line.startsWith("worktree ")).length, 1);
});

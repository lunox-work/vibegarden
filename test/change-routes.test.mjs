// Which pages are new or gone with a change (src/change-routes.mjs), told
// from each version's routes
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { comparisonVersions, removeLiveWorktrees, sweepCopies, withChangeTree } from "../src/change-copy.mjs";
import { createRoutes, pagesBetween } from "../src/change-routes.mjs";
import { tempFolder } from "./fixtures/folder.mjs";

const list = (paths, more) => ({ app: "", frameworks: ["next"], paths, ...more });
const said = (before, after) => [...pagesBetween(before, after).values()].map(({ path, kind }) => `${kind} ${path}`);

test("a page is new or gone by the routes of both versions, and one at another address is both", () => {
  assert.deepEqual(said(list(["/", "/plans"]), list(["/", "/pricing"])), ["new /pricing", "gone /plans"]);
  assert.deepEqual(said(list(["/blog/:id", "/docs/:rest*"]), list(["/blog/:slug", "/docs/:path*"])), [], "a parameter renamed");
  assert.deepEqual(said(list(["/docs/:id"]), list(["/docs/:id*"])), ["new /docs/:id*", "gone /docs/:id"]);
  assert.deepEqual(said(list(["/about"]), list(["/", "/about"])), [], "every app answers at /");
});

test("every page is new in an app's first version, and nothing is said where a version can't be told", () => {
  assert.deepEqual(said(null, list(["/", "/about"])), ["new /", "new /about"]);
  assert.deepEqual(said({ empty: true, paths: [] }, list(["/"])), ["new /"], "only a README before it");
  for (const [before, after] of [[list(null), list(["/a"])], [list(["/a"]), list(null)], [null, list(null)],
    [list(["/a"], { frameworks: ["router-code"] }), list(["/b"])], [list(["/a"], { app: "apps/web" }), list(["/b"])]]) assert.deepEqual(said(before, after), []);
});

const git = (repo, ...args) => execFileSync("git", ["-C", repo, "-c", "user.name=T", "-c", "user.email=t@example.test", "-c", "commit.gpgsign=false", "-c", "protocol.file.allow=always", ...args], { encoding: "utf8" }).trim();
const head = (repo) => git(repo, "rev-parse", "HEAD");

test("each version's routes are read from its own files, once; a copy of the repository cut short has no first version", async (t) => {
  const repo = await tempFolder(t, "routes", { "package.json": { dependencies: { next: "15" } }, "app/page.tsx": "", "app/plans/page.tsx": "" }), out = await tempFolder(t, "routes-out", {});
  git(repo, "init", "-q"); git(repo, "add", "."); git(repo, "commit", "-qm", "One");
  const first = head(repo);
  git(repo, "mv", "app/plans", "app/pricing"); git(repo, "commit", "-qm", "Two");
  const second = head(repo);
  // Not committed, so in no version
  await writeFile(join(repo, "app/later.tsx"), "");

  const lists = new Map(), writes = [];
  const store = { routes: (key) => lists.get(key), setRoutes: async (key, list) => { writes.push(key); lists.set(key, list); } };
  const routes = createRoutes({ repo, app: null, out, store }), { signal } = new AbortController();
  const versions = async (commit, from = repo) => { const { before, after } = await comparisonVersions(from, { commit }); return [before, after].map((v) => ({ ...v, ...(v.rev ? { key: v.rev } : {}) })); };
  const moved = await versions(second);
  assert.equal(routes.known(moved), undefined);
  const kinds = async (versions) => [...(await routes.between(versions, signal)).values()].map(({ path, kind }) => `${kind} ${path}`);
  assert.deepEqual(await kinds(moved), ["new /pricing", "gone /plans"]);
  assert.deepEqual(await kinds(await versions(first)), ["new /", "new /plans"]);
  assert.deepEqual(writes.sort(), [first, second].sort());

  const cut = join(await tempFolder(t, "routes-cut", {}), "copy");
  execFileSync("git", ["clone", "-q", "--depth", "1", pathToFileURL(repo).href, cut]);
  const [before] = await versions(second, cut);
  assert.deepEqual(before, { reason: "The commit before it isn’t in this copy of the repository." });
  assert.deepEqual(await kinds(await versions(second, cut)), []);
});

const trees = (repo) => git(repo, "worktree", "list", "--porcelain").split("\n").filter((line) => line.startsWith("worktree ")).length;
async function twice(t) {
  const repo = await tempFolder(t, "trees", { "a.txt": "one" }), out = await tempFolder(t, "trees-out", {});
  git(repo, "init", "-q"); git(repo, "add", "."); git(repo, "commit", "-qm", "One");
  const first = head(repo);
  await writeFile(join(repo, "a.txt"), "two"); git(repo, "commit", "-qam", "Two");
  return { repo, out, first, second: head(repo) };
}

test("the commit before a change is taken from its recipe, with no git call; a recipe saved without one still asks git", async (t) => {
  const { repo, first, second } = await twice(t);
  // No repository here, so git could say nothing of either commit
  const nowhere = await tempFolder(t, "trees-nowhere", {});
  assert.deepEqual(await comparisonVersions(nowhere, { commit: second, parent: first }), { before: { rev: first }, after: { rev: second } });
  assert.deepEqual(await comparisonVersions(repo, { commit: second, parent: first }), { before: { rev: first }, after: { rev: second } });
  assert.deepEqual(await comparisonVersions(repo, { commit: second }), { before: { rev: first }, after: { rev: second } }, "a history saved earlier");
  for (const parent of ["HEAD~1", first.slice(0, 12), `${first}^`, 7, null]) {
    assert.deepEqual(await comparisonVersions(repo, { commit: second, parent }), { before: { rev: first }, after: { rev: second } }, `not a full hash: ${parent}`);
  }
  assert.deepEqual(await comparisonVersions(repo, { commit: first }), { before: { reason: "There was no earlier commit.", first: true }, after: { rev: first } });
});

test("a version still checked out as the process ends is removed, and git no longer lists it", async (t) => {
  const { repo, out, first } = await twice(t), { signal } = new AbortController();
  let at = null;
  await withChangeTree({ repo, app: null, out, version: { rev: first }, signal }, async (dir, copy) => {
    at = copy;
    assert.equal(trees(repo), 2);
    // What the exit handler runs
    removeLiveWorktrees();
    assert.equal(trees(repo), 1);
    assert.equal(await stat(dirname(copy)).catch(() => null), null, "its folder is gone");
  });
  assert.ok(at);
  assert.equal(git(repo, "worktree", "list", "--porcelain").includes(at), false);

  // One that ended by itself is not in hand any more: nothing to remove, nothing fails
  await withChangeTree({ repo, app: null, out, version: { rev: first }, signal }, async () => {});
  assert.equal(trees(repo), 1);
  removeLiveWorktrees();
  assert.equal(trees(repo), 1);
  assert.equal(process.listenerCount("SIGINT") + process.listenerCount("SIGTERM"), 0, "no signal is listened for: Ctrl-C still ends the process");
});

test("a start prunes a worktree git still lists whose folder is gone", async (t) => {
  const { repo, out, first } = await twice(t);
  const left = join(out, "worktrees", `comparison-${process.pid}-left`, "app");
  await mkdir(dirname(left), { recursive: true });
  git(repo, "worktree", "add", "-q", "--detach", left, first);
  assert.equal(trees(repo), 2);
  await rm(dirname(left), { recursive: true, force: true });
  assert.equal(trees(repo), 2, "git lists it still");
  // Nothing of an ended garden is there to sweep
  await sweepCopies(repo, out);
  assert.equal(trees(repo), 1);
});

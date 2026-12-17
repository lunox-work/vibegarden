// Which pages are new or gone with a change (src/change-routes.mjs), told
// from each version's routes
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { comparisonVersions } from "../src/change-copy.mjs";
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

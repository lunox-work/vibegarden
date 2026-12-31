// An app's packages in a copy of it (src/place-packages.mjs): a link for each,
// or, for an app whose dev server needs them inside the copy, hard links
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { lstat, mkdir, readFile, readlink, realpath, rm, stat, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { needsInside, placeAll, placePackages } from "../src/place-packages.mjs";
import { tempFolder } from "./fixtures/folder.mjs";

// Packages as installers leave them: a package, a .bin link to it, a .bin
// launcher, a link to the app's own workspace package, an installer's record
// and Vite's prepared folder, and Nitro's
async function app(t, start = "1.166.0") {
  const root = await realpath(await tempFolder(t, "place", {
    "app/node_modules/@tanstack/react-start/package.json": { name: "@tanstack/react-start", version: start },
    "app/node_modules/@tanstack/react-start/dist/client.js": "export default 1;\n",
    "app/node_modules/react/package.json": { name: "react", version: "19.0.0" },
    "app/node_modules/.bin/next": "app's launcher\n", "app/node_modules/.modules.yaml": "layoutVersion: 5\n",
    "app/node_modules/.vite/deps/react.js": "", "app/node_modules/.nitro/vite/dev-worker.mjs": "", "app/packages/ui/index.js": "", "copy/package.json": "{}",
  }));
  const modules = join(root, "app/node_modules");
  await symlink("../@tanstack/react-start/dist/client.js", join(modules, ".bin/start"));
  await symlink("../packages/ui", join(modules, "ui"));
  return { root, modules, target: join(root, "copy/node_modules") };
}

test("only TanStack Start before 1.169 needs its packages inside the copy", async (t) => {
  assert.equal(await needsInside((await app(t, "1.132.56")).modules), true);
  assert.equal(await needsInside((await app(t, "1.168.0")).modules), true);
  assert.equal(await needsInside((await app(t, "1.169.0")).modules), false);
  assert.equal(await needsInside(join((await app(t)).root, "copy")), false, "an app without it");
  const astro = await tempFolder(t, "astro-modules", { "astro/package.json": "{}" });
  assert.equal(await needsInside(astro), true, "Astro finds its own components under the app's folder alone");
});

test("any other app's packages are a link each, and Vite's prepared folder stays the app's", async (t) => {
  const { modules, target } = await app(t, "1.170.0");
  await placeAll([[target, modules]]);
  assert.ok((await lstat(join(target, "react"))).isSymbolicLink());
  assert.equal(await realpath(join(target, "react")), join(modules, "react"));
  await assert.rejects(stat(join(target, ".vite")));
  await assert.rejects(stat(join(target, ".nitro")), "nor what Nitro wrote: a copy's would go into the running app's");
});

test("packages that have to lie inside the copy are hard links there, links among them lead where they did, and what a package manager writes over is the copy's own", async (t) => {
  const { root, modules, target } = await app(t);
  await placePackages(modules, target, { inside: true });
  const file = "@tanstack/react-start/dist/client.js";
  assert.equal(await realpath(join(target, file)), join(target, file), "a path inside the copy");
  assert.equal((await stat(join(target, file))).ino, (await stat(join(modules, file))).ino, "the same file");
  assert.equal(await readlink(join(target, ".bin/start")), "../@tanstack/react-start/dist/client.js");
  assert.equal(await realpath(join(target, "ui")), join(root, "app/packages/ui"), "the copy has no packages folder of its own to lead to");
  await assert.rejects(stat(join(target, ".vite")));
  await assert.rejects(stat(join(target, ".nitro")), "nor what Nitro wrote: a copy's would go into the running app's");
  // Written over in place, as an installer does
  await writeFile(join(target, ".bin/next"), "copy's launcher\n");
  await writeFile(join(target, ".modules.yaml"), "layoutVersion: 6\n");
  assert.equal(await readFile(join(modules, ".bin/next"), "utf8"), "app's launcher\n");
  assert.equal(await readFile(join(modules, ".modules.yaml"), "utf8"), "layoutVersion: 5\n");
});

test("an app in a workspace that shares the root's packages shares the copy's, so no package is there twice", async (t) => {
  const { root, modules, target } = await app(t), web = join(root, "copy/apps/web");
  await mkdir(web, { recursive: true });
  await placeAll([[target, modules], [join(web, "node_modules"), modules]]);
  assert.equal(await realpath(join(web, "node_modules/react")), join(target, "react"));
  assert.equal(await realpath(join(target, "react")), join(target, "react"));
});

// An app in apps/web and a package beside it, linked as npm does; an older
// version of both in a copy. dist and generated are ignored by git
async function workspace(t, more = {}) {
  const root = await realpath(await tempFolder(t, "place-own", {
    "repo/.gitignore": "node_modules\ndist/\ngenerated\n.env\n*.db\n", "repo/apps/web/package.json": "{}",
    "repo/apps/web/dist/index.js": "the app's",
    "repo/node_modules/react/package.json": { name: "react", version: "19.0.0" }, "repo/node_modules/@acme/icons/package.json": { name: "@acme/icons" },
    "repo/packages/ui/package.json": { name: "@acme/ui" }, "repo/packages/ui/button.js": "today", "repo/packages/ui/dist/index.js": "built",
    "repo/packages/ui/src/generated/client.js": "made", "repo/packages/ui/.env": "KEY=1", "repo/packages/ui/dev.db": "rows",
    "repo/packages/ui/node_modules/clsx/package.json": { name: "clsx" },
    "copy/apps/web/package.json": "{}", "copy/packages/ui/package.json": { name: "@acme/ui" }, "copy/packages/ui/button.js": "then", ...more,
  }));
  const repo = join(root, "repo"), copy = join(root, "copy"), modules = join(repo, "node_modules");
  execFileSync("git", ["init", "-q", repo]);
  await symlink("../../packages/ui", join(modules, "@acme/ui"));
  await symlink("../apps/web", join(modules, "web"));
  return { root, repo, copy, modules, own: await placeAll([[join(copy, "node_modules"), modules], [join(copy, "apps/web/node_modules"), modules]], { repo, copy }) };
}

test("the app's own packages in a copy are the ones that version had, and what others installed stays a link to it", async (t) => {
  const { repo, copy, modules } = await workspace(t);
  assert.equal(await readFile(join(copy, "node_modules/@acme/ui/button.js"), "utf8"), "then");
  assert.equal(await realpath(join(copy, "node_modules/@acme/icons")), join(modules, "@acme/icons"));
  assert.equal(await realpath(join(copy, "node_modules/react")), join(modules, "react"));
  assert.equal(await realpath(join(copy, "packages/ui/node_modules/clsx")), join(repo, "packages/ui/node_modules/clsx"), "a package's own packages come with it");
  assert.equal(await realpath(join(modules, "@acme/ui")), join(repo, "packages/ui"), "the app's own links are left as they were");
});

test("a workspace installed for an older version gives its packages, and its own packages are that version's code", async (t) => {
  const { repo, copy, root } = await workspace(t, {
    "set/node_modules/react/package.json": { name: "react", version: "18.0.0" }, "set/packages/ui/package.json": { name: "@acme/ui" },
    "set/packages/ui/node_modules/clsx/package.json": { name: "clsx", version: "1.0.0" }, "set/apps/web/node_modules/next/package.json": { name: "next" }, "older/packages/ui/package.json": { name: "@acme/ui" }, "older/packages/ui/button.js": "older", "older/apps/web/package.json": "{}",
  }), set = join(root, "set"), older = join(root, "older");
  await mkdir(join(set, "node_modules/@acme"));
  await symlink("../../packages/ui", join(set, "node_modules/@acme/ui"));
  await placeAll([[join(older, "node_modules"), join(set, "node_modules"), set], [join(older, "apps/web/node_modules"), join(set, "apps/web/node_modules"), set]], { repo, copy: older });
  assert.equal(await readFile(join(older, "node_modules/@acme/ui/button.js"), "utf8"), "older");
  assert.equal(await realpath(join(older, "node_modules/react")), join(set, "node_modules/react"));
  assert.equal(await realpath(join(older, "apps/web/node_modules/next")), join(set, "apps/web/node_modules/next"));
  assert.equal(await realpath(join(older, "packages/ui/node_modules/clsx")), join(set, "packages/ui/node_modules/clsx"), "with the packages it had then");
  assert.equal(await readFile(join(copy, "packages/ui/button.js"), "utf8"), "then");
});

test("built and generated code git ignores is today's, and a package's keys and rows are not lent", async (t) => {
  const { copy } = await workspace(t), ui = join(copy, "packages/ui");
  assert.equal(await readFile(join(ui, "dist/index.js"), "utf8"), "built");
  assert.equal(await readFile(join(ui, "src/generated/client.js"), "utf8"), "made");
  await assert.rejects(lstat(join(ui, ".env")));
  await assert.rejects(lstat(join(ui, "dev.db")));
  await assert.rejects(lstat(join(copy, "apps/web/dist")), "nor is anything to the app itself, which runs there and may write it");
});

test("a copy switched to another version leads to that one's packages, and nothing goes through a link into the repository", async (t) => {
  const { repo, copy, own } = await workspace(t), ui = join(copy, "packages/ui"), link = join(copy, "node_modules/@acme/ui");
  await own.lift();
  await assert.rejects(lstat(join(ui, "dist")), "a version that has a dist of its own writes it in the copy");
  // A version from before the package was there
  await rm(join(ui, "package.json"));
  await own.settle();
  assert.equal(await realpath(link), join(repo, "packages/ui"));
  await own.lift();
  await writeFile(join(ui, "package.json"), "{}");
  await mkdir(join(ui, "dist"));
  await writeFile(join(ui, "dist/index.js"), "its own");
  await own.settle();
  assert.equal(await realpath(link), ui);
  assert.equal(await readFile(join(link, "dist/index.js"), "utf8"), "its own");
  assert.equal(await readFile(join(repo, "packages/ui/dist/index.js"), "utf8"), "built");
});

test("packages that have to lie inside the copy lead to that version's own packages too", async (t) => {
  const { repo, copy, modules } = await workspace(t, { "repo/node_modules/@tanstack/react-start/package.json": { name: "@tanstack/react-start", version: "1.166.0" } });
  assert.equal(await realpath(join(copy, "node_modules/react")), join(copy, "node_modules/react"));
  assert.equal(await readFile(join(copy, "node_modules/@acme/ui/button.js"), "utf8"), "then");
  assert.equal(await realpath(join(modules, "@acme/ui")), join(repo, "packages/ui"));
});

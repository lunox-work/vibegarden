// An app's packages in a copy of it (src/place-packages.mjs): a link for each,
// or, for an app whose dev server needs them inside the copy, hard links
import assert from "node:assert/strict";
import { lstat, mkdir, readFile, readlink, realpath, stat, symlink, writeFile } from "node:fs/promises";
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

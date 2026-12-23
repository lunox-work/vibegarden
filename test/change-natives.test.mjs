// The native parts of two sets of packages as one file (src/change-natives.mjs)
import assert from "node:assert/strict";
import { chmod, mkdir, readFile, readdir, stat, utimes, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { borrowBuilt, shareNatives } from "../src/change-natives.mjs";
import { tempFolder } from "./fixtures/folder.mjs";

const TOOL = "x".repeat(200_000);
const PNPM = "node_modules/.pnpm/bundler-darwin-arm64@1.0.0/node_modules/@bundler/bundler-darwin-arm64/bundler.node";
const FLAT = "node_modules/@esbuild/darwin-arm64/bin/esbuild", SCRIPT = "node_modules/@esbuild/darwin-arm64/README.md", OTHER = "node_modules/plain/plain.node";
async function set(t, files) {
  const dir = await tempFolder(t, "natives-set", {});
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(dir, path)), { recursive: true });
    await writeFile(join(dir, path), text);
    if (path === FLAT) await chmod(join(dir, path), 0o755);
  }
  return { modules: join(dir, "node_modules"), inode: async (path) => (await stat(join(dir, path))).ino, text: (path) => readFile(join(dir, path), "utf8"), mode: async (path) => (await stat(join(dir, path))).mode & 0o777 };
}

test("the same native file in two sets is one on disk, and a file that differs in anything, or isn't native, stays the set's own", async (t) => {
  const kept = join(await tempFolder(t, "natives-kept", {}), "natives");
  const same = { [PNPM]: "native one", [FLAT]: TOOL, [SCRIPT]: "read me", [OTHER]: "plain" };
  const a = await set(t, same), b = await set(t, same), c = await set(t, { ...same, [PNPM]: "native two" });
  assert.deepEqual([await shareNatives(a.modules, kept), await shareNatives(b.modules, kept), await shareNatives(c.modules, kept)], [0, 2, 1]);
  for (const path of [PNPM, FLAT]) assert.equal(await b.inode(path), await a.inode(path));
  for (const path of [SCRIPT, OTHER]) assert.notEqual(await b.inode(path), await a.inode(path));
  assert.notEqual(await c.inode(PNPM), await a.inode(PNPM));
  assert.equal(await c.text(PNPM), "native two");
  assert.deepEqual([await b.text(PNPM), await b.mode(FLAT)], ["native one", 0o755]);
});

test("a native file no set has any more goes after two weeks", async (t) => {
  const kept = join(await tempFolder(t, "natives-old", {}), "natives");
  await mkdir(kept);
  for (const name of ["old", "new"]) await writeFile(join(kept, name), name);
  const then = new Date(Date.now() - 15 * 24 * 60 * 60_000);
  await utimes(join(kept, "old"), then, then);
  await shareNatives(join(kept, "nothing"), kept);
  assert.deepEqual(await readdir(kept), ["new"]);
});

test("a package its own script builds has its .node files from the person's install, at the very same version alone", async (t) => {
  const pkg = (name, version, built) => ({
    [`node_modules/${name}/package.json`]: JSON.stringify({ name, version }), [`node_modules/${name}/binding.gyp`]: "{}",
    ...(built ? { [`node_modules/${name}/build/Release/it.node`]: built, [`node_modules/${name}/build/Release/obj.o`]: "left by the build" } : {}),
  });
  const mine = await set(t, { ...pkg("better-sqlite3", "12.1.0", "sqlite"), ...pkg("@scope/bcrypt", "6.0.0", "bcrypt"), ...pkg("canvas", "3.0.0", "canvas"), ...pkg("own", "1.0.0", "mine") });
  const theirs = await set(t, { ...pkg("better-sqlite3", "12.1.0"), ...pkg("@scope/bcrypt", "6.0.0"), ...pkg("canvas", "2.0.0"), ...pkg("own", "1.0.0", "its own") });
  assert.equal(await borrowBuilt(theirs.modules, mine.modules), 2);
  const at = (name, file = "it.node") => theirs.text(`node_modules/${name}/build/Release/${file}`).catch(() => null);
  assert.deepEqual([await at("better-sqlite3"), await at("@scope/bcrypt"), await at("canvas"), await at("own"), await at("better-sqlite3", "obj.o")], ["sqlite", "bcrypt", null, "its own", null]);
  assert.equal(await borrowBuilt(theirs.modules, mine.modules), 0, "once");
});

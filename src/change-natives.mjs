// The native parts of a version's packages (Vite's bundler, its CSS tools),
// each one file on disk however many sets hold it. macOS checks a program
// file the first time it is loaded, by file and not by what is in it: two
// thirds of a second for each fresh copy, and many seconds where the checks
// queue up, with the version's dev server standing still meanwhile. A set
// installed for another version mostly brings copies of the very same files,
// so each is made a link to the one already checked.
// Measured in docs/runs/2026-12-22-faster-before-after.md
import { createHash, randomBytes } from "node:crypto";
import { constants, createReadStream } from "node:fs";
import { copyFile, link, lstat, mkdir, readFile, readdir, rename, rm, stat, utimes } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { pipeline } from "node:stream/promises";

// Packages made for one machine say so in their names (@esbuild/darwin-arm64,
// lightningcss-darwin-arm64), and fsevents is macOS's alone
const FOR_MACHINE = /darwin|fsevents/, UNUSED = 14 * 24 * 60 * 60_000;
const list = (dir) => readdir(dir, { withFileTypes: true }).catch(() => []);

// The folders of such packages under a node_modules, pnpm's own store in it too
async function machinePackages(modules) {
  const found = [];
  for (const entry of await list(modules)) {
    const path = join(modules, entry.name);
    if (entry.name === ".pnpm") {
      for (const held of await list(path)) if (FOR_MACHINE.test(held.name)) found.push(...await machinePackages(join(path, held.name, "node_modules")));
    } else if (!entry.isDirectory()) continue;
    else if (entry.name.startsWith("@")) { for (const one of await list(path)) if (one.isDirectory() && (FOR_MACHINE.test(one.name))) found.push(join(path, one.name)); } else if (FOR_MACHINE.test(entry.name)) found.push(path);
  }
  return found;
}
async function* files(dir) {
  for (const entry of await list(dir)) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* files(path);
    else if (entry.isFile()) yield path;
  }
}
async function print(file) {
  const hash = createHash("sha256");
  await pipeline(createReadStream(file), hash);
  return hash.digest("hex");
}

// Every native file of a set (its node_modules) made a link to the one kept
// in `kept` with the same contents and mode, or kept there where it is the
// first. How many were linked. A file it can't do this for stays as it is
export async function shareNatives(modules, kept) {
  let linked = 0;
  await mkdir(kept, { recursive: true, mode: 0o700 });
  for (const folder of await machinePackages(modules)) {
    for await (const file of files(folder)) {
      try {
        const { mode, size } = await lstat(file);
        if (!file.endsWith(".node") && !(mode & 0o111 && size > 100_000)) continue;
        const one = join(kept, `${await print(file)}-${(mode & 0o777).toString(8)}`), now = new Date();
        if (!await stat(one).catch(() => null)) { await link(file, one); continue; }
        // Put in place whole: never a moment without the file
        const beside = `${file}.${randomBytes(4).toString("hex")}`;
        await link(one, beside);
        await rename(beside, file).catch(async (error) => { await rm(beside, { force: true }); throw error; });
        await utimes(one, now, now);
        linked++;
      } catch {}
    }
  }
  // One no set has any more, and that none has wanted for two weeks
  for (const { name } of await list(kept)) {
    const at = await stat(join(kept, name)).catch(() => null);
    if (at?.nlink === 1 && Date.now() - at.mtimeMs > UNUSED) await rm(join(kept, name), { force: true }).catch(() => {});
  }
  return linked;
}

// A set is installed with no package's own script run, so one that is built
// or fetched by its script (better-sqlite3, bcrypt) has no .node file, and an
// app that opens its database with it stops at once. The person's own install
// has that file: where the package is there at the very same version, its
// .node files are copied to the set, each where it was. Nothing is built or
// fetched for it. How many were copied
export async function borrowBuilt(modules, installed) {
  const names = [];
  for (const { name } of await list(installed)) {
    if (name.startsWith("@")) for (const one of await list(join(installed, name))) names.push(join(name, one.name));
    else if (!name.startsWith(".")) names.push(name);
  }
  const versionIn = (dir) => readFile(join(dir, "package.json"), "utf8").then((text) => JSON.parse(text).version, () => null);
  let copied = 0;
  for (const name of names) {
    const from = join(installed, name), to = join(modules, name);
    if (!await stat(join(from, "binding.gyp")).catch(() => null)) continue;
    const version = await versionIn(from);
    if (!version || version !== await versionIn(to)) continue;
    for await (const file of files(from)) {
      const at = relative(from, file);
      if (!at.endsWith(".node") || /(?:^|[\\/])node_modules[\\/]/.test(at)) continue;
      try {
        await mkdir(dirname(join(to, at)), { recursive: true });
        await copyFile(file, join(to, at), constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE);
        copied++;
      } catch {}
    }
  }
  return copied;
}

// The app's installed packages, put in a copy of it (a version before or
// after a change, src/change-copy.mjs, or a demo login's private copy,
// src/demo/copy.mjs) without copying them: a link for each, which takes no
// time. What the copy prepares for itself (.vite, .cache, .nitro) stays its own.
//
// Some dev servers serve nothing from a package that lies outside the folder
// they run in (TanStack Start before 1.169: its client entry answers 404, and
// every page stays blank; Astro looks for its own components under the app's
// folder: every page that uses one answers 500). For those alone every file is a hard link, so each
// path lies inside the copy: seconds for a large app. A file a package
// manager writes over in place (a .bin launcher, .modules.yaml) is copied
// there, so writing the copy's never writes the app's own.
import { copyFile, link, mkdir, readFile, readdir, readlink, rm, stat, symlink } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, resolve, sep } from "node:path";

// Working files a dev server or a tool keeps among the packages. Linked, a
// copy's would write the running app's own (Nitro's name files by their path)
const OWN = /^\.(?:vite(?:-temp)?|cache|nitro|astro|mf|tmp)$/;
const START = ["react-start", "solid-start", "vue-start"];

// Whether packages linked from elsewhere would leave the app's pages blank
export async function needsInside(modules) {
  if (await stat(join(modules, "astro", "package.json")).then(() => true, () => false)) return true;
  for (const name of START) {
    const version = await readFile(join(modules, "@tanstack", name, "package.json"), "utf8").then((t) => String(JSON.parse(t).version), () => null);
    const [major, minor] = version?.split(".").map(Number) ?? [];
    if (major === 0 || (major === 1 && minor < 169)) return true;
  }
  return false;
}

// Every one waited for, also where one fails: nothing is still being made
// when what was made is taken away again
async function all(work) {
  const failed = (await Promise.allSettled(work)).find((r) => r.status === "rejected");
  if (failed) throw failed.reason;
}

// A link among the packages (pnpm's, a .bin entry) is made again as it was;
// one out of them that would lead nowhere from its new place leads to where
// it did (a workspace package the copy doesn't hold)
async function relink(from, to, modules) {
  const aim = await readlink(from), was = resolve(dirname(from), aim);
  const kept = !isAbsolute(aim) && (was.startsWith(modules + sep) || await stat(resolve(dirname(to), aim)).then(() => true, () => false));
  await symlink(kept ? aim : was, to);
}

async function tree(from, to, modules) {
  await mkdir(to, { recursive: true });
  const written = from === modules || basename(from) === ".bin";
  await all((await readdir(from, { withFileTypes: true })).map(async (entry) => {
    if (from === modules && OWN.test(entry.name)) return;
    const a = join(from, entry.name), b = join(to, entry.name);
    if (entry.isDirectory()) await tree(a, b, modules);
    else if (entry.isSymbolicLink()) await relink(a, b, modules);
    else if (entry.isFile()) await (written ? copyFile(a, b) : link(a, b));
  }));
}

// modules: the app's node_modules, links resolved; target: the copy's, not
// there yet. inside: whether each path has to lie in the copy (needsInside).
// Where that can't be (the copy is on another disk) the packages are linked
export async function placePackages(modules, target, { inside = false } = {}) {
  if (inside) {
    try { return await tree(modules, target, modules); } catch { await rm(target, { recursive: true, force: true }); }
  }
  await mkdir(target, { recursive: true });
  for (const entry of await readdir(modules, { withFileTypes: true })) {
    if (OWN.test(entry.name)) continue;
    await symlink(join(modules, entry.name), join(target, entry.name), entry.isDirectory() ? "dir" : "file");
  }
}

// The packages of each folder of a copy: placed is [[target, modules]], the
// repository's own folder first. Two folders that share one set (an app in a
// workspace, its packages at the root) share the copy's too: placed twice,
// one package would be two to the app, and React's hooks fail between them
export async function placeAll(placed) {
  let inside = false;
  for (const [, modules] of placed) inside ||= await needsInside(modules);
  const at = new Map();
  for (const [target, modules] of placed) {
    await placePackages(at.get(modules) ?? modules, target, { inside: inside && !at.has(modules) });
    if (inside && !at.has(modules)) at.set(modules, target);
  }
}

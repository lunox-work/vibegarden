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
import { execFile } from "node:child_process";
import { copyFile, link, lstat, mkdir, readFile, readdir, readlink, realpath, rm, stat, symlink } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";
import { exists } from "./util.mjs";

const exec = promisify(execFile);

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
// Where that can't be (the copy is on another disk) the packages are linked.
// apart: names left out, which placeAll links itself (ownLinks)
export async function placePackages(modules, target, { inside = false, apart = new Set() } = {}) {
  if (inside) {
    try { return await tree(modules, target, modules); } catch { await rm(target, { recursive: true, force: true }); }
  }
  await mkdir(target, { recursive: true });
  const scopes = new Set([...apart].filter((name) => name.includes("/")).map((name) => name.split("/")[0]));
  for (const entry of await readdir(modules, { withFileTypes: true })) {
    if (OWN.test(entry.name) || apart.has(entry.name)) continue;
    // A scope that holds one of them is a folder of the copy's own
    if (scopes.has(entry.name)) {
      await mkdir(join(target, entry.name));
      for (const one of await readdir(join(modules, entry.name), { withFileTypes: true })) if (!apart.has(`${entry.name}/${one.name}`)) await symlink(join(modules, entry.name, one.name), join(target, entry.name, one.name), one.isDirectory() ? "dir" : "file");
      continue;
    }
    await symlink(join(modules, entry.name), join(target, entry.name), entry.isDirectory() ? "dir" : "file");
  }
}

// The app's own packages among those installed: in a workspace each is a link
// to its folder in the repository (node_modules/@acme/ui to packages/ui).
// Name → that folder, from the repository's top. repo: its real path
async function ownLinks(modules, repo) {
  const own = new Map();
  const look = async (dir, scope = "") => {
    for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
      if (!scope && entry.name.startsWith("@") && entry.isDirectory()) await look(join(dir, entry.name), `${entry.name}/`);
      if (!entry.isSymbolicLink()) continue;
      const at = relative(repo, await realpath(join(dir, entry.name)).catch(() => repo));
      if (at && !at.startsWith("..") && !isAbsolute(at) && !at.split(sep).includes("node_modules") && await exists(join(repo, at, "package.json"))) own.set(scope + entry.name, at);
    }
  };
  await look(modules);
  return own;
}

// What git ignores in the repository that a package may be made of: its built
// code (dist), a generated client. Not what a tool keeps for itself, nor
// what a copy is given its own of or goes without (.env files, databases)
const NOT_CODE = /(?:^|\/)(?:node_modules|\.(?!generated)[^/]*|coverage|test-results|playwright-report|[^/]*\.(?:tsbuildinfo|log|pem|key|(?:db3?|sqlite3?)(?:-\w+)?))(?:\/|$)/i;
const ignoredIn = (repo) => exec("git", ["-C", repo, "ls-files", "--others", "--ignored", "--exclude-standard", "--directory", "-z"], { maxBuffer: 64e6 })
  .then(({ stdout }) => stdout.split("\0").filter((path) => path && !NOT_CODE.test(path)).map((path) => path.replace(/\/$/, "")), () => []);

// The packages of each folder of a copy: placed is [[target, modules, home]],
// the repository's own folder first. home: where the workspace they were
// installed in is, the repository or a set installed for an older version
// (change-packages.mjs), whose own packages are links to folders there. Two folders that share one set (an app in a
// workspace, its packages at the root) share the copy's too: placed twice,
// one package would be two to the app, and React's hooks fail between them.
// of: { repo, copy }, for a copy of an older version: the app's own packages
// lead to the copy's folders of them, as that version had them, each with the
// packages of its own (pnpm) and today's of what git ignores there (built or
// generated code). Without it, or where the version has no such folder, they
// lead to today's. Gives null where there are none, or for a copy that is
// switched to another version { lift, settle }: lift() before its files
// change, so nothing is written or removed through a link into the
// repository, and settle() after
export async function placeAll(placed, of = null) {
  let inside = false;
  for (const [, modules] of placed) inside ||= await needsInside(modules);
  const at = new Map(), repo = of && await realpath(of.repo), homes = new Map(), links = [], given = new Set(), laid = [];
  // The app is linked as well (npm does). It runs here and may write what
  // git ignores, so none of today's is lent to it
  const runs = new Set(placed.map(([target]) => dirname(target)));
  let ignored = null;
  const lift = async () => { for (const path of laid.splice(0)) if ((await lstat(path).catch(() => null))?.isSymbolicLink()) await rm(path, { force: true }); };
  const place = async (target, modules, home) => {
    const own = of ? await ownLinks(modules, home) : new Map();
    await placePackages(at.get(modules) ?? modules, target, { inside: inside && !at.has(modules), apart: new Set(own.keys()) });
    if (inside && !at.has(modules)) at.set(modules, target);
    for (const [name, folder] of own) { links.push([join(target, name), folder]); homes.set(folder, home); }
  };
  const settle = async () => {
    const lent = new Set();
    // It grows as a package's own packages bring in others
    for (const [link, folder] of links) {
      const theirs = join(of.copy, folder), there = await exists(join(theirs, "package.json")), aim = there ? theirs : join(repo, folder);
      if (await readlink(link).catch(() => null) !== aim) {
        await rm(link, { recursive: true, force: true });
        await mkdir(dirname(link), { recursive: true });
        await symlink(aim, link, "dir");
      }
      if (!there || lent.has(folder) || runs.has(theirs)) continue;
      lent.add(folder);
      for (const path of await (ignored ??= ignoredIn(repo))) {
        const at = join(of.copy, path);
        if (!path.startsWith(`${folder.split(sep).join("/")}/`) || await lstat(at).catch(() => null)) continue;
        await mkdir(dirname(at), { recursive: true });
        await symlink(join(repo, path), at, (await stat(join(repo, path)).catch(() => null))?.isDirectory() ? "dir" : "file");
        laid.push(at);
      }
      if (given.has(folder)) continue;
      given.add(folder);
      const modules = await realpath(join(homes.get(folder), folder, "node_modules")).catch(() => null);
      if (modules && !await exists(join(theirs, "node_modules"))) await place(join(theirs, "node_modules"), modules, homes.get(folder));
    }
  };
  for (const [target, modules, home] of placed) await place(target, modules, of && await realpath(home ?? of.repo));
  await settle();
  return links.length ? { lift, settle } : null;
}

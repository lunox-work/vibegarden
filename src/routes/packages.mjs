// The packages beside an app in one repository, and the files of theirs it
// takes in: apps/web draws the buttons of packages/ui. A file outside the
// app's folder joins when the app's own code reaches it by imports, through
// any number of packages: by a package's name, by a path of the app's
// tsconfig or Vite config, or by a relative import. The rest of a package is
// not read, and nothing here ever adds a page.
// Spec: docs/specs/2026-12-27-shared-packages-design.md
import { execFile } from "node:child_process";
import { posix } from "node:path";
import { promisify } from "node:util";
import ts from "typescript";
import { inApp, inRepo, isOutside } from "../app-paths.mjs";
import { COMPONENT, scriptOf } from "../last-change.mjs";
import { SOURCE, isSource, skippedFolder } from "../source-files.mjs";
import { ignoredIn, walk } from "./files.mjs";
import { resolveImport, resolveStyle, tsconfigAliases } from "./imports.mjs";

const exec = promisify(execFile);
const STYLE = /\.(?:css|scss|sass|less)$/;
const parentOf = (file) => { const dir = posix.dirname(file); return dir === "." ? "" : dir; };

// Whether git tracks something of a folder in a repository. A home folder kept
// in git holds none of the apps under it: nothing is looked for above those.
// True outside git, where the folder was named by the person
export async function isTracked(repo, folder) {
  return exec("git", ["--no-optional-locks", "--literal-pathspecs", "-C", repo, "ls-files", "-z", "--", folder], { timeout: 10000, maxBuffer: 256 * 1024 * 1024 })
    .then(({ stdout }) => stdout.length > 0, (error) => /not a git repository/i.test(String(error?.stderr ?? "")) || error?.code === "ENOENT");
}

// Every file of the repository that git tracks or would, those deleted aside,
// without the folders that hold no app code; outside git, a walk of it.
// None where git is too slow to say
export async function repoFiles(repo) {
  const listed = await exec("git", ["--no-optional-locks", "-c", "core.quotePath=false", "-C", repo, "ls-files", "-z", "-t", "--cached", "--others", "--deleted", "--exclude-standard"], { timeout: 10000, maxBuffer: 256 * 1024 * 1024 }).then(({ stdout }) => stdout, (error) => (error?.killed ? "" : null));
  if (listed === null) return walk(repo, { skip: await ignoredIn(repo) });
  const files = new Set(), gone = new Set(), folders = new Map();
  // A folder is out where it or one above it is
  const out = (dir) => {
    if (!dir) return false;
    if (!folders.has(dir)) folders.set(dir, out(parentOf(dir)) || skippedFolder(dir));
    return folders.get(dir);
  };
  for (const row of listed.split("\0")) {
    if (row.length < 3) continue;
    const path = row.slice(2);
    if (row[0] === "R") gone.add(path);
    else if (!out(parentOf(path))) files.add(path);
  }
  for (const path of gone) files.delete(path);
  return [...files];
}

// Each package.json among some files, as { dir, name, json }, the deepest
// first: the first whose folder a file is in is its own. read: a file's text
export async function packagesIn(files, read) {
  const out = [];
  await Promise.all(files.filter((file) => posix.basename(file) === "package.json").map(async (file) => {
    let json = null;
    try { json = JSON.parse((await read(file)) ?? ""); } catch { return; }
    if (json && typeof json === "object") out.push({ dir: parentOf(file), name: typeof json.name === "string" && json.name ? json.name : null, json });
  }));
  return out.sort((a, b) => b.dir.length - a.dir.length || (a.dir < b.dir ? -1 : 1));
}
export const inFolder = (file, dir) => !dir || file.startsWith(`${dir}/`);

// ---- What a package's name leads to

const ENDS = [".tsx", ".ts", ".jsx", ".js", ".mjs", ".mts", ".vue", ".svelte", ".css", ".scss"];
const BUILT = /(^|\/)(?:dist|build|lib|out)\//;
// The file a path of package.json stands for: itself, or where it names a
// built one that isn't in the repository, its source under src/ or beside it
function sourceAt(path, has) {
  const at = posix.normalize(path);
  for (const base of new Set([at, at.replace(BUILT, "$1src/"), at.replace(BUILT, "$1")])) {
    if (has(base) && !base.endsWith(".d.ts")) return base;
    const stem = base.replace(/\.d\.[cm]?ts$|\.[cm]?[jt]sx?$/, "");
    for (const end of ENDS) if (has(stem + end)) return stem + end;
    for (const end of ENDS) if (has(`${stem}/index${end}`)) return `${stem}/index${end}`;
  }
  return null;
}
const leaves = (value) => (typeof value === "string" ? [value] : Array.isArray(value) ? value.flatMap(leaves) : value && typeof value === "object" ? Object.values(value).flatMap(leaves) : []);
// What exports gives for "." or "./button": its own entry, else the pattern
// with the longest beginning ("./*"), as Node picks one
function exported(exports, key) {
  const map = typeof exports === "object" && exports !== null && !Array.isArray(exports) && Object.keys(exports).some((name) => name.startsWith(".")) ? exports : { ".": exports };
  if (Object.hasOwn(map, key)) return leaves(map[key]);
  const found = Object.keys(map).map((name) => name.split("*")).filter(([from, to]) => to !== undefined && key.startsWith(from) && key.endsWith(to) && key.length >= from.length + to.length).sort((a, b) => b[0].length - a[0].length)[0];
  if (!found) return [];
  const [from, to] = found, star = key.slice(from.length, key.length - to.length);
  return leaves(map[`${from}*${to}`]).map((path) => path.replaceAll("*", star));
}
// asked: what follows the package's name ("" or "button"). has: whether the
// repository has a file, from its top. A path from its top, or null
export function leadsTo({ dir, json }, asked, has) {
  const said = json.exports !== undefined ? exported(json.exports, asked ? `./${asked}` : ".")
    : asked ? [] : [json.source, json.module, json.main, json.types].filter((path) => typeof path === "string");
  for (const path of said) { const file = sourceAt(posix.join(dir, path), has); if (file) return file; }
  return sourceAt(posix.join(dir, "src", asked || "index"), has) ?? sourceAt(posix.join(dir, asked || "index"), has);
}

// ---- What the app takes in

// What a file asks for by name: a script's imports, a stylesheet's
const asks = (file, text) => (STYLE.test(file) ? [...text.matchAll(/@(?:import|use|forward)\s+(?:url\(\s*)?["']([^"':]+)["']/g)].map((m) => m[1])
  : ts.preProcessFile(scriptOf(file, text) ?? "", true, true).importedFiles.map((one) => one.fileName));
const reads = (file) => SOURCE.test(file) || COMPONENT.test(file) || STYLE.test(file);
const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Adds to the app's context (appContext) the files outside its folder that
// its own files reach:
//   ctx.joined    their paths from the app's folder (../../packages/ui/src/x.tsx)
//   ctx.packages  the folders they are in, from the repository's top: a
//                 package's whole folder, else the file's own
//   ctx.beside    every package of the repository (packagesIn)
//   ctx.tops      the folders at the repository's top
// and to ctx.has and ctx.aliases what resolves them. ctx.files stays the
// app's own. laid: files as another version had them, laid over those there
export async function joinPackages(ctx, { repo, app, laid = null }) {
  ctx.joined = [];
  ctx.packages = [];
  if (!app || !(await isTracked(repo, app))) return ctx;
  const all = new Set(await repoFiles(repo));
  for (const [file, text] of laid ?? []) if (isOutside(file)) { if (text === null) all.delete(inRepo(app, file)); else all.add(inRepo(app, file)); }
  ctx.tops = new Set([...all].filter((path) => path.includes("/")).map((path) => path.slice(0, path.indexOf("/"))));
  const readTop = (path) => ctx.read(inApp(app, path)), packages = ctx.beside = await packagesIn([...all], readTop);
  const named = new Map();
  for (const p of packages) if (p.name && p.dir && p.dir !== app && !named.has(p.name)) named.set(p.name, p);
  const ownerOf = (path) => packages.find((p) => inFolder(path, p.dir));

  const mine = ctx.has, there = (file) => (isOutside(file) ? all.has(inRepo(app, file)) : mine(file));
  // Only a file that says a package's name, or an alias or a path that leads
  // out of the folder, is read for its imports
  const leading = ctx.aliases.filter((a) => a.prefix && a.targets.some(isOutside)).map((a) => a.prefix);
  const names = [...named.keys(), ...leading], says = names.length ? new RegExp(`["'](?:${names.map(escaped).join("|")})`) : null;
  const mayLeave = (file, text) => says?.test(text) || text.includes("../".repeat(file.split("/").length));

  const aliases = new Map(), own = new Map(), joined = new Set();
  // A package's own short names (its tsconfig's), for its files alone
  const ownAliases = async (dir) => (await tsconfigAliases((name) => readTop(dir ? `${dir}/${name}` : name)))
    .map((alias) => ({ ...alias, under: inApp(app, `${dir}/`), targets: alias.targets.map((target) => inApp(app, posix.join(`${dir}/`, target))) }));
  const nameOf = (asked) => { const parts = asked.split("/"), name = parts.slice(0, asked.startsWith("@") ? 2 : 1).join("/"); return named.has(name) ? [named.get(name), parts.slice(asked.startsWith("@") ? 2 : 1).join("/")] : null; };
  const lead = async (file, asked) => {
    const known = [...own.values()].flat();
    const found = resolveImport(file, asked, there, [...known, ...ctx.aliases]) ?? (STYLE.test(file) ? resolveStyle(file, asked, there) : null);
    if (found || asked.startsWith(".")) return found;
    const plain = asked.replace(/\?[^/]*$/, "");
    if (aliases.has(plain)) return aliases.get(plain);
    const [of, rest] = nameOf(plain) ?? [], path = of ? leadsTo(of, rest, (at) => all.has(at)) : null;
    if (path) aliases.set(plain, inApp(app, path));
    return path ? inApp(app, path) : null;
  };

  const queue = [];
  const take = (file) => { if (!file || !isOutside(file) || joined.has(file)) return; joined.add(file); queue.push(file); };
  for (const file of ctx.files) {
    if (!reads(file) || (SOURCE.test(file) && !isSource(file))) continue;
    const text = await ctx.read(file);
    if (text && mayLeave(file, text)) for (const asked of asks(file, text)) take(await lead(file, asked));
  }
  while (queue.length) {
    const file = queue.shift(), dir = ownerOf(inRepo(app, file))?.dir;
    if (dir && !own.has(dir)) own.set(dir, await ownAliases(dir));
    const text = reads(file) ? await ctx.read(file) : null;
    if (text) for (const asked of asks(file, text)) take(await lead(file, asked));
  }
  if (!joined.size) return ctx;

  ctx.joined = [...joined].sort();
  const folders = new Set(ctx.joined.map((file) => { const path = inRepo(app, file), dir = ownerOf(path)?.dir; return dir ? dir : parentOf(path); }));
  // Never one the app is in
  ctx.packages = [...folders].filter((dir) => dir && !inFolder(app, dir)).sort();
  ctx.has = (file) => mine(file) || joined.has(file);
  // A package's own names first, for its own files; then the app's
  ctx.aliases = [...[...own.values()].flat().sort((a, b) => b.prefix.length - a.prefix.length), ...ctx.aliases, ...[...aliases].map(([prefix, file]) => ({ prefix, exact: true, targets: [file] }))];
  return ctx;
}

// Whether a path is of the app before it was moved into the folder it is in
// now (src/app/page.tsx, today apps/web/src/app/page.tsx): in a folder the
// repository's top has no more. It goes by the name the app has for it
export const beforeMove = (scan, path) => {
  const { tops } = scan?.ctx ?? {}, at = path.indexOf("/");
  return !!tops && at > 0 && !tops.has(path.slice(0, at));
};
// Whether a path, from the repository's top, is the app's own or in a package
// it takes in. Every path is, where the app is the whole repository
export function isTaken(scan, path) {
  if (!scan?.app || inFolder(path, scan.app)) return true;
  return (scan.ctx?.packages ?? []).some((dir) => inFolder(path, dir)) || !!scan.ctx?.joined?.length && scan.ctx.has(inApp(scan.app, path));
}

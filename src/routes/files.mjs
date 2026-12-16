// The repository's files, walked in a fixed order: names are compared by
// code unit, never by locale, so the same tree gives the same list on every
// machine whatever order the file system returns
import { execFile } from "node:child_process";
import { readdir as fsReaddir, readFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { promisify } from "node:util";
import ts from "typescript";

import { SKIP_DIRS } from "../source-files.mjs";
export { SKIP_DIRS };
export const byCodeUnit = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

const exec = promisify(execFile);
// What git ignores under root, as "/" paths relative to it: a folder ignored
// whole by its own name, a file git tracks never. Nothing outside git, and
// nothing in an app its repository ignores, which is read as it stands
export async function ignoredIn(root) {
  const git = (...args) => exec("git", ["--no-optional-locks", "-C", root, ...args], { timeout: 5000, maxBuffer: 32 * 1024 * 1024 });
  const [listed, whole] = await Promise.all([
    git("ls-files", "--others", "--ignored", "--exclude-standard", "--directory", "-z").then(({ stdout }) => stdout, () => ""),
    git("check-ignore", "-q", ".").then(() => true, () => false),
  ]);
  return new Set(whole ? [] : listed.split("\0").filter(Boolean).map((path) => path.replace(/\/$/, "")));
}

// Every file under root as a "/" path relative to it. Hidden folders
// (.git, .next, .svelte-kit, .vibegarden), SKIP_DIRS and the paths in skip
// are left out. onLimit() when there are more files than limit, the rest
// not read
export async function walk(root, { limit = 20000, readdir = fsReaddir, skip = new Set(), onLimit = () => {} } = {}) {
  const found = [];
  let full = false;
  async function at(dir) {
    let entries;
    try { entries = await readdir(dir, { withFileTypes: true }); } catch { return; }
    entries = [...entries].sort((a, b) => byCodeUnit(a.name, b.name));
    for (const entry of entries) {
      if (full) return;
      const path = relative(root, join(dir, entry.name)).split(sep).join("/");
      if (skip.has(path)) continue;
      if (entry.isDirectory()) {
        if (!entry.name.startsWith(".") && !SKIP_DIRS.has(entry.name)) await at(join(dir, entry.name));
      } else if (entry.isFile()) {
        if (found.length >= limit) { full = true; onLimit(); return; }
        found.push(path);
      }
    }
  }
  await at(root);
  return found;
}

// What adapters read the app through: its file list, and cached reads and
// parses, so a file two adapters need is read once
export function appContext(root, files) {
  const texts = new Map(), trees = new Map();
  const read = async (file) => {
    if (!texts.has(file)) texts.set(file, await readFile(join(root, file), "utf8").catch(() => null));
    return texts.get(file);
  };
  const parse = async (file) => {
    if (!trees.has(file)) {
      const text = await read(file);
      trees.set(file, text == null ? null : ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, /x$/.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS));
    }
    return trees.get(file);
  };
  // Looked up once per import: a set, not a walk of every file
  const known = new Set(files);
  return { root, files, has: (file) => known.has(file), read, parse };
}

// A string literal's text ('x', "x" or `x` with nothing put in), else null
export const literalText = (node) => (node && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) ? node.text : null);
export const lineOf = (source, node) => source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;

// What a page of one version was made from, so that another version with the
// same files shows it without being opened: the files its dev server sent the
// browser, and those it reads without saying so. In doubt the whole app has
// to be the same, or the page is always opened.
// Decision: docs/architecture.md (a page is opened once for all the versions made from the same files)
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { isAbsolute, join, relative, sep } from "node:path";
import { promisify } from "node:util";
import { digest } from "./change-store.mjs";

const exec = promisify(execFile);
const STYLE = /\.(?:css|scss|sass|less|styl(?:us)?|pcss|postcss)$/i;
// Compiled from more than itself: a type, a partial, a folder of posts
const MORE = /\.(?:vue|svelte|astro|mdx?)$/i;
const CODE = /\.(?:[cm]?[jt]sx?)$/i;
// Beside the app, and nothing a page is made from
const ASIDE = /(?:^|\/)(?:[^/]+\.md|LICENSE[^/]*|\.gitignore|\.gitattributes|\.editorconfig|\.?(?:eslint|prettier|playwright|vitest|jest|cypress)[^/]*)$/i;
const CONFIG = /^(?:vite|postcss|tailwind|babel|svelte|uno|windi|panda)\.config\.[cm]?[jt]s$|^\.(?:babelrc|postcssrc|swcrc)[^/]*$/i;
// A config that looks at the commit, the time or files of its own choosing
const LOOKS = /child_process|\bexeca\b|["'](?:node:)?fs(?:\/promises)?["']|fast-glob|ssrLoadModule|configureServer|Date\.now|new Date\b|import\.meta\.glob/;
const LOCAL = /(?:from|import|require)\s*\(?\s*["']\.{1,2}\//;

// files: every path of a version → its blob, with what is laid over it
export function createVersionFiles(repo, app = "") {
  const prefix = app ? `${app.replace(/\/$/, "")}/` : "", trees = new Map(), texts = new Map();
  async function treeOf(version) {
    if (!trees.has(version.key)) trees.set(version.key, (async () => {
      const { stdout } = await exec("git", ["-C", repo, "ls-tree", "-r", "-z", version.rev], { maxBuffer: 256e6 });
      const files = new Map(stdout.split("\0").filter(Boolean).map((line) => [line.slice(line.indexOf("\t") + 1), line.split(/[ \t]/)[2]]));
      for (const [file, blob] of Object.entries(version.files ?? {})) blob === null ? files.delete(file) : files.set(file, blob);
      return files;
    })().catch((error) => { trees.delete(version.key); throw error; }));
    return trees.get(version.key);
  }
  // A file's words, read once however many pages load it
  const textOf = (root, file, blob) => {
    if (!texts.has(blob)) texts.set(blob, readFile(join(root, file), "utf8").catch(() => ""));
    return texts.get(blob);
  };
  const atRoot = (file) => !file.includes("/") || (file.startsWith(prefix) && !file.slice(prefix.length).includes("/"));

  // What a page asked its dev server for (addresses), as { paths, styles,
  // all }: what another version must have alike. Null: it is always opened.
  // dir: the version's app folder, framework: what its dev command runs
  async function made(version, { addresses, dir, framework }) {
    // A page a server draws is made from files the browser never asks for
    if (framework !== "vite") return null;
    const files = await treeOf(version), root = prefix ? dir.slice(0, -prefix.length) : dir;
    if (!files.has(`${prefix}index.html`)) return null;
    let styles = false, all = false;
    for (const [file, blob] of files) {
      if (!atRoot(file) || !CONFIG.test(file.slice(file.lastIndexOf("/") + 1))) continue;
      const text = await textOf(root, file, blob);
      if (LOOKS.test(text)) return null;
      if (LOCAL.test(text)) all = true;
    }
    const paths = new Set();
    for (const address of addresses) {
      let path;
      try { path = decodeURIComponent(new URL(address).pathname); } catch { all = true; continue; }
      // The packages: their lockfile says them
      if (/\/node_modules\/|^\/@vite\/|^\/@react-refresh$/.test(path)) continue;
      if (path.startsWith("/@fs/")) {
        const file = relative(root, path.slice(process.platform === "win32" ? 5 : 4));
        if (file.startsWith("..") || isAbsolute(file)) return null;
        paths.add(file.split(sep).join("/"));
      // A module a plugin makes up, from what can't be told
      } else if (path.startsWith("/@")) all = true;
      else {
        const at = path.replace(/^\/+|\/+$/g, "");
        // Either may be what answered, and neither: one added later would
        for (const file of at ? [at, `public/${at}`, `${at}.html`, `${at}/index.html`] : ["index.html"]) paths.add(prefix + file);
      }
    }
    for (const file of paths) {
      const blob = files.get(file);
      if (!blob) continue;
      if (MORE.test(file)) all = true;
      else if (STYLE.test(file)) {
        // It may take in others on the server
        styles = true;
        if (/@(?:plugin|config)\b/.test(await textOf(root, file, blob))) all = true;
      } else if (CODE.test(file) && /import\.meta\.glob/.test(await textOf(root, file, blob))) all = true;
    }
    return { paths: [...paths].sort(), styles, all };
  }

  // Those files as a version has them. setup: the packages and .env files here
  const prints = new Map();
  async function print(version, name, { paths, styles, all }, setup) {
    const key = `${version.key} ${name} ${setup}`;
    if (!prints.has(key)) {
      // A page that takes in a package of the repository: in doubt that
      // package has to be the same too, so all of it is asked
      const files = await treeOf(version), said = [], wide = all && paths.some((file) => !file.startsWith(prefix));
      for (const [file, blob] of files) {
        if ((atRoot(file) && !ASIDE.test(file)) || (styles && STYLE.test(file)) || (all && (wide || file.startsWith(prefix)))) said.push([file, blob]);
      }
      prints.set(key, digest([setup, said.sort(([a], [b]) => (a < b ? -1 : 1)), paths.map((file) => files.get(file) ?? null)]));
    }
    return prints.get(key);
  }
  return { made, print };
}

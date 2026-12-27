// Finding the file an import names, among the app's files: relative
// specifiers, and the aliases its tsconfig and its Vite config give
import { posix } from "node:path";
import ts from "typescript";

const EXTENSIONS = [".tsx", ".ts", ".jsx", ".js", ".mjs", ".cjs", ".mts", ".cts", ".vue", ".svelte"];

// "./mailer.js", as TypeScript has a module's import written: mailer.ts
const MADE = { ".js": [".ts", ".tsx"], ".jsx": [".tsx"], ".mjs": [".mts"], ".cjs": [".cts"] };
function candidates(base) {
  const made = /\.[cm]?jsx?$/.exec(base)?.[0];
  return [base, ...(MADE[made] ?? []).map((e) => base.slice(0, -made.length) + e), ...EXTENSIONS.map((e) => base + e), ...EXTENSIONS.map((e) => `${base}/index${e}`)];
}

// aliases: [{ prefix: "@/", targets: ["src/"] }], from tsconfigAliases; one
// with `under` is for the files of that folder alone (a package's own)
export function resolveImport(from, asked, has, aliases = []) {
  // "./page.html?raw", as Vite imports a file's own text or address: the file
  const specifier = asked.replace(/\?[^/]*$/, "");
  let bases = [];
  if (specifier.startsWith(".")) bases = [posix.normalize(posix.join(posix.dirname(from), specifier))];
  else for (const { prefix, exact, targets, under } of aliases) {
    if (under && !from.startsWith(under)) continue;
    if (exact ? specifier === prefix : specifier.startsWith(prefix)) bases.push(...targets.map((t) => posix.normalize(exact ? t : t + specifier.slice(prefix.length))));
  }
  for (const base of bases) for (const file of candidates(base.replace(/^\.\//, "").replace(/(.)\/$/, "$1"))) if (has(file)) return file;
  return null;
}

// The stylesheet another takes in by a name beside it: @import "theme.css",
// @use "tokens" (_tokens.scss)
export function resolveStyle(from, name, has) {
  const at = posix.join(posix.dirname(from), name), under = posix.join(posix.dirname(at), `_${posix.basename(at)}`);
  return ["", ".css", ".scss", ".sass", ".less"].flatMap((end) => [`${at}${end}`, `${under}${end}`]).find(has) ?? null;
}

// JSON with comments and trailing commas, as TypeScript reads its config.
// Strings are skipped whole, so a glob like "src/**/*.ts" is not a comment
export function parseJsonc(text) {
  const keepStrings = (pattern) => (s) => s.replace(new RegExp(`("(?:[^"\\\\]|\\\\.)*")|${pattern}`, "g"), (m, string) => string ?? "");
  return JSON.parse(keepStrings(",(?=\\s*[}\\]])")(keepStrings("\\/\\*[\\s\\S]*?\\*\\/|\\/\\/[^\\n]*")(text)));
}

// compilerOptions.paths from tsconfig.json or jsconfig.json at the app
// root ("@/*": ["./src/*"]), relative to the app. Last, where one names a
// baseUrl, any name at all from there ("src/pages/Home"): a package's finds no
// file of the app's
export async function tsconfigAliases(read) {
  let under = null;
  for (const name of ["tsconfig.json", "jsconfig.json", "tsconfig.app.json"]) {
    const text = await read(name);
    if (!text) continue;
    let config;
    try { config = parseJsonc(text); } catch { continue; }
    const options = config?.compilerOptions ?? {};
    const baseUrl = (typeof options.baseUrl === "string" ? options.baseUrl : ".").replace(/^\.(?:\/|$)/, "");
    if (typeof options.baseUrl === "string") { const at = posix.join(baseUrl, "/").replace(/^\.?\//, ""); under ??= at.startsWith("..") ? null : { prefix: "", exact: false, targets: [at] }; }
    const paths = options.paths && typeof options.paths === "object" ? options.paths : {};
    // A target written as a string is a list of one; anything else is left out
    const aliases = Object.entries(paths).map(([key, given]) => {
      const exact = !key.endsWith("*");
      const targets = (Array.isArray(given) ? given : [given]).filter((t) => typeof t === "string");
      return {
        prefix: exact ? key : key.slice(0, -1), exact,
        // "./*", as Next.js writes it for an app with no src folder, is the
        // app's own folder: no prefix at all
        targets: targets.map((t) => { const at = posix.join(baseUrl, exact ? t : t.slice(0, -1)).replace(/^\.(?:\/|$)/, ""); return at + (exact || !t.endsWith("/*") || !at ? "" : "/"); }).map((t) => t.replace(/\/\/$/, "/")),
      };
    });
    const usable = aliases.filter((a) => a.targets.length);
    if (usable.length) return [...usable.sort((a, b) => b.prefix.length - a.prefix.length), ...(under && !usable.some((a) => a.prefix === "" && !a.exact) ? [under] : [])];
  }
  return under ? [under] : [];
}

// resolve.alias from the app's Vite config, for an app that names its folders
// there alone (one in JavaScript has no tsconfig): { "@": path.resolve(__dirname,
// "./src") } or [{ find, replacement }]. Only what is written out: a folder
// under the app's own, by path.resolve, path.join, new URL or as it is
const VITE_FILES = ["ts", "js", "mjs", "mts", "cjs", "cts"].map((ext) => `vite.config.${ext}`);
const HERE = /^(?:__dirname|process\.cwd\(\)|import\.meta\.dirname|import\.meta\.url)$/;
// A pattern that is a plain beginning: ^@/ , ^src(.+)
const BEGINS = /^\/\^((?:\\\/|[\w@~#$\-/])+)(?:\(\.[+*]\))?\$?\/$/;
function folderAt(node, source) {
  if (ts.isStringLiteralLike(node)) return node.text.startsWith("/") ? node.text.slice(1) : null;
  if (ts.isNewExpression(node) && node.expression.getText(source) === "URL" && node.arguments?.length === 2) return ts.isStringLiteralLike(node.arguments[0]) && HERE.test(node.arguments[1].getText(source)) ? node.arguments[0].text : null;
  if (ts.isPropertyAccessExpression(node) && node.name.text === "pathname") return folderAt(node.expression, source);
  if (!ts.isCallExpression(node)) return null;
  const called = node.expression.getText(source).split(".").at(-1), given = [...node.arguments];
  if (called === "fileURLToPath" && given.length === 1) return folderAt(given[0], source);
  if (called !== "resolve" && called !== "join") return null;
  // path.resolve("src") starts from the folder the server runs in
  if (given.length && HERE.test(given[0].getText(source))) given.shift(); else if (called === "join") return null;
  return given.every(ts.isStringLiteralLike) ? posix.join(".", ...given.map((g) => g.text)) : null;
}
export async function viteAliases(read) {
  for (const name of VITE_FILES) {
    const text = await read(name);
    if (!text) continue;
    if (!/\balias\b/.test(text)) return [];
    const source = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true), out = [];
    const add = (find, to) => {
      const at = to && folderAt(to, source)?.replace(/^(?:\.\/)+/, "").replace(/\/?\$1$/, "").replace(/\/$/, "");
      if (typeof at !== "string" || !find) return;
      const folder = at === "." || !at ? "" : `${at}/`, bare = find.replace(/\/$/, "");
      // A name and all under it, as Vite takes a string
      if (bare === find && at) out.push({ prefix: bare, exact: true, targets: [at] });
      out.push({ prefix: `${bare}/`, exact: false, targets: [folder] });
    };
    const nameOf = (node) => (ts.isStringLiteralLike(node) || ts.isIdentifier(node) ? node.text : ts.isRegularExpressionLiteral(node) ? BEGINS.exec(node.text)?.[1].replace(/\\\//g, "/") : null);
    const visit = (node) => {
      if (ts.isPropertyAssignment(node) && node.name.getText(source) === "alias") {
        if (ts.isObjectLiteralExpression(node.initializer)) for (const p of node.initializer.properties) if (ts.isPropertyAssignment(p)) add(nameOf(p.name), p.initializer);
        if (ts.isArrayLiteralExpression(node.initializer)) for (const one of node.initializer.elements) if (ts.isObjectLiteralExpression(one)) {
          const of = (key) => one.properties.find((p) => ts.isPropertyAssignment(p) && p.name.getText(source) === key)?.initializer, find = of("find");
          if (find) add(nameOf(find), of("replacement"));
        }
        return;
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
    return out;
  }
  return [];
}

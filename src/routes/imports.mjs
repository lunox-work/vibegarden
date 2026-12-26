// Finding the file an import names, among the app's files: relative
// specifiers, and tsconfig "paths" aliases when given
import { posix } from "node:path";

const EXTENSIONS = [".tsx", ".ts", ".jsx", ".js", ".mjs", ".cjs", ".mts", ".cts", ".vue", ".svelte"];

// "./mailer.js", as TypeScript has a module's import written: mailer.ts
const MADE = { ".js": [".ts", ".tsx"], ".jsx": [".tsx"], ".mjs": [".mts"], ".cjs": [".cts"] };
function candidates(base) {
  const made = /\.[cm]?jsx?$/.exec(base)?.[0];
  return [base, ...(MADE[made] ?? []).map((e) => base.slice(0, -made.length) + e), ...EXTENSIONS.map((e) => base + e), ...EXTENSIONS.map((e) => `${base}/index${e}`)];
}

// aliases: [{ prefix: "@/", targets: ["src/"] }], from tsconfigAliases
export function resolveImport(from, asked, has, aliases = []) {
  // "./page.html?raw", as Vite imports a file's own text or address: the file
  const specifier = asked.replace(/\?[^/]*$/, "");
  let bases = [];
  if (specifier.startsWith(".")) bases = [posix.normalize(posix.join(posix.dirname(from), specifier))];
  else for (const { prefix, exact, targets } of aliases) {
    if (exact ? specifier === prefix : specifier.startsWith(prefix)) bases.push(...targets.map((t) => posix.normalize(exact ? t : t + specifier.slice(prefix.length))));
  }
  for (const base of bases) for (const file of candidates(base.replace(/^\.\//, ""))) if (has(file)) return file;
  return null;
}

// JSON with comments and trailing commas, as TypeScript reads its config.
// Strings are skipped whole, so a glob like "src/**/*.ts" is not a comment
export function parseJsonc(text) {
  const keepStrings = (pattern) => (s) => s.replace(new RegExp(`("(?:[^"\\\\]|\\\\.)*")|${pattern}`, "g"), (m, string) => string ?? "");
  return JSON.parse(keepStrings(",(?=\\s*[}\\]])")(keepStrings("\\/\\*[\\s\\S]*?\\*\\/|\\/\\/[^\\n]*")(text)));
}

// compilerOptions.paths from tsconfig.json or jsconfig.json at the app
// root ("@/*": ["./src/*"]), relative to the app
export async function tsconfigAliases(read) {
  // With a baseUrl, "models/invoice" is a file of the app's own: tried last
  let based = null;
  for (const name of ["tsconfig.json", "jsconfig.json", "tsconfig.app.json"]) {
    const text = await read(name);
    if (!text) continue;
    let config;
    try { config = parseJsonc(text); } catch { continue; }
    const options = config?.compilerOptions ?? {};
    const baseUrl = (typeof options.baseUrl === "string" ? options.baseUrl : ".").replace(/^\.\/?/, "");
    if (typeof options.baseUrl === "string" && !baseUrl.startsWith("..")) based ??= { prefix: "", exact: false, targets: [baseUrl && !baseUrl.endsWith("/") ? `${baseUrl}/` : baseUrl] };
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
    if (usable.length) return [...usable.sort((a, b) => b.prefix.length - a.prefix.length), ...(based && !usable.some((a) => !a.prefix) ? [based] : [])];
  }
  return based ? [based] : [];
}

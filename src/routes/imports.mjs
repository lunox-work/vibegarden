// Finding the file an import names, among the app's files: relative
// specifiers, and tsconfig "paths" aliases when given
import { posix } from "node:path";

const EXTENSIONS = [".tsx", ".ts", ".jsx", ".js", ".mjs", ".cjs", ".mts", ".cts", ".vue", ".svelte"];

function candidates(base) {
  return [base, ...EXTENSIONS.map((e) => base + e), ...EXTENSIONS.map((e) => `${base}/index${e}`)];
}

// aliases: [{ prefix: "@/", targets: ["src/"] }], from tsconfigAliases
export function resolveImport(from, specifier, has, aliases = []) {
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
  for (const name of ["tsconfig.json", "jsconfig.json", "tsconfig.app.json"]) {
    const text = await read(name);
    if (!text) continue;
    let config;
    try { config = parseJsonc(text); } catch { continue; }
    const options = config?.compilerOptions ?? {};
    const baseUrl = (options.baseUrl ?? ".").replace(/^\.\/?/, "");
    const paths = options.paths ?? {};
    const aliases = Object.entries(paths).map(([key, targets]) => {
      const exact = !key.endsWith("*");
      return {
        prefix: exact ? key : key.slice(0, -1), exact,
        targets: targets.map((t) => posix.join(baseUrl, exact ? t : t.slice(0, -1)).replace(/^\.\//, "") + (exact || !t.endsWith("/*") ? "" : "/")).map((t) => t.replace(/\/\/$/, "/")),
      };
    });
    if (aliases.length) return aliases.sort((a, b) => b.prefix.length - a.prefix.length);
  }
  return [];
}

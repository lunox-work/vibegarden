// What an old version's dev server is told beside its own config, in the
// garden's copy of it and never in the app. One thing: an icon package that
// lists every icon as an import() of its own (@tabler/icons-*) is split by
// Vite's dev server into a file for each, and every page then asks for all of
// them, thousands, a second or more a page and many times that with the garden
// looking at each request. Left as the import() it is, each icon is fetched if
// it is ever asked for, and the page asks for a hundred files.
// Measured in docs/runs/2026-12-23-five-stops.md
import { readFile, realpath, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const LISTS_ALL = /^@tabler\/icons-/;
const CONFIGS = ["js", "mjs", "ts", "cjs", "mts", "cts"].map((ext) => `vite.config.${ext}`);
// From here on Vite bundles its packages with another tool, which takes no esbuild plugin
const OTHER_BUNDLER = 8;

// The config: the app's own, read as Vite reads it, with the one plugin added.
// The files it imports are watched as Vite would (own): one of them changed by
// a move to another version starts the server again.
// More import()s than MOST in one file of a package is a list of everything
const source = (vite) => `import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { loadConfigFromFile, mergeConfig } from ${JSON.stringify(vite)};
const MOST = 200, lists = new Map();
const all = (file) => { if (!lists.has(file)) lists.set(file, readFileSync(file, "utf8").split("import(").length > MOST); return lists.get(file); };
const lazy = { name: "vibegarden-lazy-lists", setup(build) {
  build.onResolve({ filter: /^\\.\\.?\\// }, (args) => (args.kind === "dynamic-import" && /[\\\\/]node_modules[\\\\/]/.test(args.importer) && all(args.importer) ? { path: "/@fs/" + join(args.resolveDir, args.path).replace(/\\\\/g, "/").replace(/^\\//, ""), external: true } : null));
} };
export default async (env) => {
  const read = await loadConfigFromFile(env, undefined, process.cwd());
  const own = { name: "vibegarden-own-config", configResolved(config) { config.configFileDependencies.push(...(read?.dependencies ?? []).map((file) => resolve(file).replace(/\\\\/g, "/"))); } };
  return mergeConfig(read?.config ?? {}, { plugins: [own], optimizeDeps: { esbuildOptions: { plugins: [lazy] } } });
};
`;

// The arguments a version's Vite is started with for it: none where the app
// has no such package, deals with it itself, or runs a Vite that couldn't.
// dir: the version's app; scratch: a folder of the garden's own; args: its dev script's
export async function lazyLists(dir, scratch, args = "") {
  try {
    const pkg = JSON.parse(await readFile(join(dir, "package.json"), "utf8"));
    if (!Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).some((name) => LISTS_ALL.test(name)) || /(?:^|\s)(?:-c|--config)\b/.test(args)) return [];
    const own = (await Promise.all(CONFIGS.map((name) => readFile(join(dir, name), "utf8").catch(() => "")))).join("\n");
    if (own.includes("@tabler/icons-")) return [];
    const vite = await realpath(join(dir, "node_modules", "vite"));
    if (!(parseInt(JSON.parse(await readFile(join(vite, "package.json"), "utf8")).version, 10) < OTHER_BUNDLER)) return [];
    const file = join(scratch, "vite.config.mjs");
    await writeFile(file, source(pathToFileURL(join(vite, "dist", "node", "index.js")).href));
    return ["--config", file];
  } catch { return []; }
}

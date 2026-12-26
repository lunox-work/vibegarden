// What an old version's dev server is told beside its own config, in the
// garden's copy of it and never in the app. Two things.
// An icon package that lists every icon as an import() of its own (@tabler/icons-*) is split by
// Vite's dev server into a file for each, and every page then asks for all of
// them, thousands, a second or more a page and many times that with the garden
// looking at each request. Left as the import() it is, each icon is fetched if
// it is ever asked for, and the page asks for a hundred files.
// Measured in docs/runs/2026-12-23-five-stops.md.
// And the copy's packages, links to a folder beside it, while Vite serves
// files only from the folders it allows. A file a page asks for by its own
// address is refused there: SvelteKit's code for the browser, so no page of
// such an app ran any of its own, and a font of a package's stylesheet. From
// Vite 8 an app whose pages a server of its own makes (Nitro, as TanStack
// Start has it, or Cloudflare's) answers every page 503 without them
import { readFile, realpath, writeFile } from "node:fs/promises";
import { join, sep } from "node:path";
import { pathToFileURL } from "node:url";

const LISTS_ALL = /^@tabler\/icons-/;
const CONFIGS = ["js", "mjs", "ts", "cjs", "mts", "cts"].map((ext) => `vite.config.${ext}`);
// From here on Vite bundles its packages with another tool, which takes no esbuild plugin
const OTHER_BUNDLER = 8;
// The first Vite whose own code this file's config can import
const READS = 3;

// The config: the app's own, read as Vite reads it, with what it needs added.
// The files it imports are watched as Vite would (own): one of them changed by
// a move to another version starts the server again.
// lists: More import()s than MOST in one file of a package is a list of everything.
// allow: a folder beside those the app allows, or beside Vite's own default
const LAZY = `import { readFileSync } from "node:fs";
import { join } from "node:path";
const MOST = 200, lists = new Map();
const all = (file) => { if (!lists.has(file)) lists.set(file, readFileSync(file, "utf8").split("import(").length > MOST); return lists.get(file); };
const lazy = { name: "vibegarden-lazy-lists", setup(build) {
  build.onResolve({ filter: /^\\.\\.?\\// }, (args) => (args.kind === "dynamic-import" && /[\\\\/]node_modules[\\\\/]/.test(args.importer) && all(args.importer) ? { path: "/@fs/" + join(args.resolveDir, args.path).replace(/\\\\/g, "/").replace(/^\\//, ""), external: true } : null));
} };
`;
const source = (vite, { lists, allow }) => `${lists ? LAZY : ""}import { resolve } from "node:path";
// By a name Vite can't follow, or it would bundle itself into this file
const vite = ${JSON.stringify(vite)}, { loadConfigFromFile, mergeConfig, searchForWorkspaceRoot } = await import(vite);
export default async (env) => {
  const read = await loadConfigFromFile(env, undefined, process.cwd()), app = read?.config ?? {};
  const own = { name: "vibegarden-own-config", configResolved(config) { config.configFileDependencies.push(...(read?.dependencies ?? []).map((file) => resolve(file).replace(/\\\\/g, "/"))); } };
  return mergeConfig(app, { plugins: [own]${lists ? ", optimizeDeps: { esbuildOptions: { plugins: [lazy] } }" : ""}${allow ? `, server: { fs: { allow: [...(app.server?.fs?.allow ? [] : [searchForWorkspaceRoot(process.cwd())]), ${JSON.stringify(allow)}] } }` : ""} });
};
`;

// The arguments a version's Vite is started with for them: none where the app
// needs neither (its packages in its own folder), or names a config in its dev script (args).
// dir: the version's app; scratch: a folder of the garden's own
export async function configArgs(dir, scratch, args = "") {
  try {
    const pkg = JSON.parse(await readFile(join(dir, "package.json"), "utf8")), asked = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
    const icons = asked.some((name) => LISTS_ALL.test(name));
    if (/(?:^|\s)(?:-c|--config)\b/.test(args)) return [];
    const vite = await realpath(join(dir, "node_modules", "vite")), major = parseInt(JSON.parse(await readFile(join(vite, "package.json"), "utf8")).version, 10);
    // Not where the app's config deals with the icon package itself
    const lists = icons && major < OTHER_BUNDLER && !(await Promise.all(CONFIGS.map((name) => readFile(join(dir, name), "utf8").catch(() => "")))).join("\n").includes("@tabler/icons-");
    // The folder the packages are linked from, where they are
    const inner = `${sep}node_modules${sep}`, from = vite.slice(0, vite.indexOf(inner) + inner.length - 1);
    const allow = major >= READS && !from.startsWith(`${await realpath(dir)}${sep}`) ? from : null;
    if (!lists && !allow) return [];
    const file = join(scratch, "vite.config.mjs");
    await writeFile(file, source(pathToFileURL(join(vite, "dist", "node", "index.js")).href, { lists, allow }));
    return ["--config", file];
  } catch { return []; }
}

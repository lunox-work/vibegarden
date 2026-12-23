// What an old version's Vite is told beside its own config (src/change-vite.mjs):
// only where an icon package would be split into thousands of files. The Vite
// here is a stand-in that reads the config as the real one does
import assert from "node:assert/strict";
import { access } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { lazyLists } from "../src/change-vite.mjs";
import { putFiles, tempFolder } from "./fixtures/folder.mjs";

const VITE = `export const loadConfigFromFile = async (env, file, root) => ({ config: { mode: env.mode, root }, dependencies: ["vite.config.ts", "build/extra.ts"] });
export const mergeConfig = (a, b) => ({ ...a, ...b });
`;
const app = (more = {}, version = "5.4.11") => ({
  "package.json": { dependencies: { "@tabler/icons-react": "^3.24.0" }, devDependencies: { vite: "^5" } }, "vite.config.ts": "export default {}",
  "node_modules/vite/package.json": { version, type: "module" }, "node_modules/vite/dist/node/index.js": VITE, ...more,
});

test("an app whose icon package lists every icon as an import() is started with those left as they are, on its own config", async (t) => {
  const dir = await tempFolder(t, "vite-lists", app()), scratch = await tempFolder(t, "vite-scratch", {});
  const args = await lazyLists(dir, scratch, "--clearScreen=false");
  assert.deepEqual(args, ["--config", join(scratch, "vite.config.mjs")], "in a folder of the garden's own");
  const config = await (await import(pathToFileURL(args[1]).href)).default({ mode: "development", command: "serve" });
  assert.equal(config.mode, "development", "the app's own config is read");
  // What the app's config imports is watched as Vite would watch it
  const resolved = { configFileDependencies: ["/garden/vite.config.mjs"] };
  config.plugins[0].configResolved(resolved);
  assert.deepEqual(resolved.configFileDependencies, ["/garden/vite.config.mjs", resolve("vite.config.ts"), resolve("build/extra.ts")]);
  const [plugin] = config.optimizeDeps.esbuildOptions.plugins, asked = [];
  plugin.setup({ onResolve: (_, resolve) => asked.push(resolve) });
  const list = join(dir, "node_modules/@tabler/icons-react/dist/list.mjs"), few = join(dir, "node_modules/few/index.mjs"), at = join(dir, "node_modules/x");
  await putFiles(dir, { [relative(dir, list)]: 'import("./a.mjs");'.repeat(300), [relative(dir, few)]: 'import("./a.mjs")' });
  const of = (importer, kind) => asked[0]({ importer, kind, resolveDir: at, path: "./a.mjs" });
  assert.deepEqual(of(list, "dynamic-import"), { path: `/@fs${join(at, "a.mjs")}`, external: true });
  assert.equal(of(list, "import-statement"), null, "one the page uses is bundled as ever");
  assert.equal(of(few, "dynamic-import"), null, "a package that loads a few parts later is left alone");
});

test("no other app is started otherwise: one without the package, one that deals with it, one with a config named in its script, a Vite that takes no such plugin, no Vite at all", async (t) => {
  const none = async (files, args = "") => {
    const dir = await tempFolder(t, "vite-plain", files), scratch = await tempFolder(t, "vite-scratch", {});
    assert.deepEqual(await lazyLists(dir, scratch, args), []);
    await assert.rejects(access(join(scratch, "vite.config.mjs")));
  };
  await none(app({ "package.json": { dependencies: { "lucide-react": "1" } } }));
  await none(app({ "vite.config.ts": "export default { resolve: { alias: { '@tabler/icons-react': '@tabler/icons-react/dist/esm/icons/index.mjs' } } }" }));
  await none(app(), "--config other.ts");
  await none(app({}, "8.0.1"));
  await none({ "package.json": { dependencies: { "@tabler/icons-react": "3" } } });
});

// Starts the lab app's own Vite with this checkout's plugin added inline, so
// nothing is written into the app and any commit can be checked out under it.
//
//   node scripts/lab/serve.mjs --app DIR --port 5240 --backend http://127.0.0.1:5241
//
// Vite comes from the app's node_modules (its version, its config file and
// plugins); vibegarden() comes from this checkout's src/. Process env wins
// over the app's .env in Vite, so VITE_SUPABASE_* here point the app at the
// stand-in and its committed hosted project is never called.
// One process per start: the lab restarts it to load an edited engine.
// Once init has put the plugin in the app's config, the app's own copy runs.
import { execFileSync } from "node:child_process";
import { readFileSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { options } from "../args.mjs";

const argv = process.argv.slice(2);
const { opt } = options(argv);
// Its real path: Vite resolves modules to real paths, and a root reached
// through a link would serve them untransformed
const app = realpathSync(resolve(opt("--app") ?? ""));
const port = Number(opt("--port", "5240"));
const backend = opt("--backend", "http://127.0.0.1:5241");

// Tailwind and other tools find their config from the working folder
process.chdir(app);
Object.assign(process.env, {
  VITE_SUPABASE_URL: backend,
  VITE_SUPABASE_PUBLISHABLE_KEY: "lab-anon-key",
  VITE_SUPABASE_PROJECT_ID: "lab",
});

const vitePkg = join(app, "node_modules", "vite", "package.json");
// Vite 5 to 7 name the entry under `import` (a string, or an object with `default`); Vite 8 gives the string itself
const root = JSON.parse(readFileSync(vitePkg, "utf8")).exports["."];
const entry = typeof root === "string" ? root : root.import;
const { createServer } = await import(pathToFileURL(join(app, "node_modules", "vite", typeof entry === "string" ? entry : entry.default)).href);
const { default: vibegarden } = await import("../../src/host/vite.mjs");

// After `npm run lab -- init` the app's own config has the plugin (linked to
// this checkout): adding it here too would serve /vibegarden twice
const ownConfig = ["vite.config.ts", "vite.config.js", "vite.config.mts", "vite.config.mjs"].map((f) => { try { return readFileSync(join(app, f), "utf8"); } catch { return ""; } }).join("\n");
const hasPlugin = /from\s+["']vibegarden\/vite["']/.test(ownConfig);
// An app's own plugins may write generated files as Vite starts (Lovable's
// MCP plugin bundles a Supabase edge function from the env, so the stand-in's
// project id lands in it). The lab never runs them, and a changed file would
// stop at, step and reset --keep, so what the start changed is put back
const changed = () => { try { return new Set(execFileSync("git", ["diff", "--name-only"], { encoding: "utf8" }).split("\n").filter(Boolean)); } catch { return new Set(); } };
const before = changed();
const putBack = () => {
  const files = [...changed()].filter((f) => !before.has(f));
  if (!files.length) return;
  execFileSync("git", ["checkout", "--", ...files]);
  console.log(`[lab] put back what the app's own plugins wrote as it started: ${files.join(", ")}`);
};
const server = await createServer({
  root: app,
  clearScreen: false,
  server: { host: "127.0.0.1", port, strictPort: true, open: false },
  plugins: hasPlugin ? [] : [vibegarden()],
});
await server.listen();
server.printUrls();
putBack();
const stop = () => server.close().finally(() => process.exit(0));
process.on("SIGTERM", stop);
process.on("SIGINT", stop);

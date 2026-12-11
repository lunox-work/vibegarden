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
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const argv = process.argv.slice(2);
const opt = (name, fallback = null) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : fallback; };
const app = resolve(opt("--app") ?? "");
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
const entry = JSON.parse(readFileSync(vitePkg, "utf8")).exports["."].import;
const { createServer } = await import(pathToFileURL(join(app, "node_modules", "vite", typeof entry === "string" ? entry : entry.default)).href);
const { default: vibegarden } = await import("../../src/host/vite.mjs");

// After `npm run lab -- init` the app's own config has the plugin (linked to
// this checkout): adding it here too would serve /vibegarden twice
const ownConfig = ["vite.config.ts", "vite.config.js", "vite.config.mts", "vite.config.mjs"].map((f) => { try { return readFileSync(join(app, f), "utf8"); } catch { return ""; } }).join("\n");
const hasPlugin = /from\s+["']vibegarden\/vite["']/.test(ownConfig);
const server = await createServer({
  root: app,
  clearScreen: false,
  server: { host: "127.0.0.1", port, strictPort: true, open: false },
  plugins: hasPlugin ? [] : [vibegarden()],
});
await server.listen();
server.printUrls();
const stop = () => server.close().finally(() => process.exit(0));
process.on("SIGTERM", stop);
process.on("SIGINT", stop);

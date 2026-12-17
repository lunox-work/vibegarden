// The vibegarden command: read the app's pages from its code, write
// flow.json and the viewer, then keep the garden live beside the app's dev
// server. Never writes into the scanned repository
import { readFile, mkdir, realpath, rename, stat, writeFile } from "node:fs/promises";
import { basename, resolve, join, relative, isAbsolute, sep } from "node:path";
import { spawn } from "node:child_process";
import { createGarden, STAGES } from "./garden.mjs";
import { outFor } from "./suite-paths.mjs";
import { renderHtml } from "./render.mjs";
import { withParts } from "./pictures.mjs";
import { physicalPath } from "./util.mjs";
import { journeyOrder, roleState, roleUser } from "./journeys.mjs";
import { journeyRoles } from "./signin.mjs";

export const USAGE = "vibegarden [<folder>] [--live] [--port N] [--json] [--config roles.json] [--out DIR] [--app DIR] [--open | --no-open]";

// `vibegarden --help`: every command, then the options
export const HELP = `Vibegarden draws a web app's pages as the branches of a tree, with a picture of each and when it last changed.

Usage, in your app's folder:
  vibegarden                  Draw the tree. At a terminal it stays live at /vibegarden while your dev server runs
  vibegarden signin [who]     Sign in once; the garden then pictures that journey's pages too
  vibegarden init             Put /vibegarden in the app's own dev server
  vibegarden traffic <file>   Show measured traffic on the garden

Options:
  --open, --no-open        Open the tree in your browser, or don't (from a terminal it opens)
  --json                   Print the run as JSON instead of the summary
  --live                   Keep the live garden running even when no dev server answers
  --port N                 The live garden's port (5199)
  --out <dir>              Write somewhere other than ~/.vibegarden/<repo>
  --app <dir>              In a monorepo, the app to read
  --config <roles.json>    Journeys beyond the ones found in the code (owner, collaborator)

Each command takes --help. More: https://github.com/lunox-work/vibegarden#readme`;

const VALUES = { "--config": "config", "--out": "out", "--app": "app", "--port": "port" };

// `vibegarden [<folder>]`
export function parseArgs(argv) {
  const options = { repo: null, config: null, out: null, app: null, open: true, json: false, live: false, port: 5199, help: false, version: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") options.help = true;
    else if (arg === "--version" || arg === "-v") options.version = true;
    else if (arg === "--no-open") options.open = false;
    else if (arg === "--open") options.open = "always";
    else if (arg === "--json") options.json = true;
    else if (arg === "--live") options.live = true;
    else if (Object.hasOwn(VALUES, arg)) {
      const value = argv[++i];
      const key = VALUES[arg];
      if (!value) throw new Error(`${arg} needs a value`);
      options[key] = key === "port" ? Number(value) : value;
    } else if (!arg.startsWith("-") && !options.repo) options.repo = arg;
    else throw new Error(`unknown argument ${arg}`);
  }
  if (options.help || options.version) return options;
  // A JSON run is for an agent: it never opens a window unless --open asks
  if (options.json && options.open === true) options.open = false;
  // No folder named: the one it was run from, so `npx vibegarden` just works
  options.repo ??= ".";
  if (!Number.isInteger(options.port) || options.port < 1 || options.port > 65535) throw new Error("--port needs a port number");
  return options;
}

// Progress in plain words, on stderr so a piped summary stays clean
const progressLine = (stream = process.stderr) => ({ say(text) { stream.write(text + "\n"); } });

// One file at a time, each complete before it takes its name
async function writeWhole(path, text) {
  const tmp = `${path}.${process.pid}.tmp`;
  await writeFile(tmp, text);
  await rename(tmp, path);
}

// The output folder (outFor): named as the live hosts name theirs, so an
// app below a monorepo's root (apps/web) lays the pictures its own dev
// server took over its tree
export { outFor };

// keep: the garden stays open, to go live with (returned as garden); its
// pictures wait for appUrl() to name the app
export async function run(opt, { progress = progressLine(), keep = false, appUrl = null } = {}) {
  // A mistyped folder, said as such rather than as the file system's error
  const repo = await realpath(resolve(opt.repo)).then(async (path) => ((await stat(path)).isDirectory() ? path : null), (error) => { if (error.code === "ENOENT" || error.code === "ENOTDIR") return null; throw error; });
  if (!repo) throw new Error(`no folder at ${resolve(opt.repo)}`);
  const name = basename(resolve(opt.repo));
  const out = await physicalPath(resolve(opt.out || await outFor(opt.repo, opt.app)));
  const fromRepo = relative(repo, out);
  if (!fromRepo || (!isAbsolute(fromRepo) && fromRepo !== ".." && !fromRepo.startsWith(`..${sep}`))) throw new Error("output must be outside the scanned repository");
  // The role config's journeys, then every saved sign-in
  const configured = await journeyRoles(opt.repo, opt.config);

  // The engine a live garden starts from: the same pages, with the pictures
  // a live garden already took of them. This run opens no browser; a kept
  // garden is the live one, so the code is read once and --config holds
  const live = keep ? { appUrl, timings: (await import("./host/dev.mjs")).devToolsOn() } : {};
  const garden = createGarden({ repo, app: opt.app, out, name, configRoles: configured, ...live,
    onStage: (text) => { if (Object.values(STAGES).includes(text)) progress.say(text); } });
  try {
    await garden.start();
    // The saved file carries the history of changes, built after the tree
    await garden.historyDone();
    const graph = garden.graph;
    await mkdir(out, { recursive: true });
    // A saved file carries each picture's parts, which a live garden fetches
    const saved = await withParts(graph, out);
    // And each page's own history, which a live garden reads when it is opened
    const pageHistories = await garden.pageHistories.all();
    await writeWhole(join(out, "flow.json"), JSON.stringify(saved, null, 2) + "\n");
    await writeWhole(join(out, "index.html"), renderHtml({ ...saved, ...(pageHistories ? { pageHistories } : {}) }));
    if (!keep) garden.close();
    return keep ? { out, graph, garden } : { out, graph };
  } catch (error) {
    garden.close();
    throw error;
  }
}

// Journeys grouped by who, as the viewer's picker shows them:
// "Visitor · Member: Signed in, Owner · Admin: Signed in"
function journeysLine(roles) {
  const byUser = new Map();
  for (const r of journeyOrder(roles)) {
    const user = r.user ?? roleUser({ name: r.name, kind: r.kind }), state = r.state ?? roleState({ name: r.name, kind: r.kind });
    byUser.set(user, [...(byUser.get(user) ?? []), state]);
  }
  return [...byUser].map(([user, states]) => states.length === 1 && states[0] === "Signed out" ? user : `${user}: ${states.join(", ")}`).join(" · ");
}

export function summaryLines({ out, graph }) {
  const lines = [`Vibegarden: ${join(out, "index.html")}`];
  // Only the Home every tree has, with nothing in the code behind it
  if (graph.nodes && !graph.nodes.some((n) => n.type === "page" && n.evidence?.length)) lines.push(`No pages found in ${graph.name}. Run vibegarden in your app's folder, or pass --app.`);
  else if (graph.source?.guessed) lines.push("Pages guessed from paths in the code.");
  if (graph.source?.fileLimit) lines.push(`Stopped at ${graph.source.fileLimit.toLocaleString("en-US")} files, so pages may be missing.`);
  for (const problem of graph.settingProblems ?? []) lines.push(`Setting not used: ${problem}`);
  lines.push(`Journeys: ${journeysLine(graph.roles)}`);
  return lines;
}

// Opens the tree in the default browser for a person at a terminal: not
// when output is piped, in CI, or with --no-open. --open asks for it anyway,
// as an agent does for the person it works for
export function shouldOpen(opt, { stdout = process.stdout, env = process.env } = {}) {
  return opt.open === "always" || !!(opt.open && stdout.isTTY && !env.CI);
}
// Whether a run hands over to the live garden: --live, or a person at a
// terminal (not piped, not CI, not --json). The caller also needs a dev
// server answering unless --live
export function wantsLive(opt, { stdout = process.stdout, env = process.env } = {}) {
  if (opt.json) return false;
  return opt.live || !!(stdout.isTTY && !env.CI);
}
// A file path or a URL, in the default browser
export function openFile(file) {
  const [cmd, args] = process.platform === "darwin" ? ["open", [file]] : process.platform === "win32" ? ["cmd", ["/c", "start", "", file]] : ["xdg-open", [file]];
  try { spawn(cmd, args, { stdio: "ignore", detached: true }).on("error", () => {}).unref(); } catch {}
}

// The run for an agent: what the summary says, as data
export function runJson({ out, graph }) {
  const journey = (name) => graph.roles.find((r) => r.name === name)?.label ?? name;
  return {
    tree: join(out, "index.html"),
    guessed: !!graph.source?.guessed,
    ...(graph.source?.fileLimit ? { fileLimit: graph.source.fileLimit } : {}),
    journeys: graph.roles.map((r) => ({ name: r.name, label: r.label ?? r.name })),
    pages: graph.nodes.filter((n) => n.type === "page").map((n) => ({ path: n.path, name: n.label, journey: journey(n.role), status: n.status, changed: n.lastChange?.at ?? null })),
  };
}

// The picture browser, readied by the person's own command as init readies
// it: Playwright and Chromium install here, once, and the garden that found
// none takes its pictures when they are there. A failure is said and the
// garden goes on without pictures
export function readyPictures(garden, { launch = null, say = (line) => process.stderr.write(line + "\n") } = {}) {
  return (async () => {
    launch ??= (await import("./browser.mjs")).launchBrowser;
    const browser = await launch({ say });
    await browser.close();
    garden.browserReady?.();
  })().catch((error) => {
    const first = String(error?.message ?? error).split("\n")[0].trim();
    say(`Couldn't get the browser ready: ${/[.!?]$/.test(first) ? first : `${first}.`} The garden has no pictures until it is: stop it and run vibegarden again to try once more.`);
  });
}

// The live garden in front of the running app, until stopped. A port that
// already serves a garden is opened, not fought over. live: the run's garden
// and the holder its appUrl reads
async function goLive(opt, dir, { out, garden }, live, app) {
  const { startProxy, servesGarden, findApp } = await import("./host/proxy.mjs");
  const target = app ?? await findApp(null, dir);
  live.origin = target.origin;
  let proxy;
  try {
    proxy = await startProxy({ dir, url: target.origin, port: opt.port, out, garden, say: (line) => console.log(line) });
  } catch (error) {
    garden.close();
    if (error.code !== "EADDRINUSE") throw error;
    const address = `http://localhost:${opt.port}/vibegarden/`;
    if (!(await servesGarden(`http://localhost:${opt.port}`))) throw new Error(`Port ${opt.port} is busy. Choose another with --port.`);
    console.log(`Live garden: ${address} (already open)`);
    if (shouldOpen(opt)) openFile(address);
    return;
  }
  // Its pictures start now that the app's address is known
  garden.appAt?.(target.origin);
  if (process.env.VIBEGARDEN_PICTURES !== "0") readyPictures(garden);
  console.log("Stop it with Ctrl-C.");
  if (shouldOpen(opt)) openFile(`${proxy.address}/vibegarden/`);
  const stop = () => proxy.close().then(() => process.exit(0));
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
}

// `vibegarden`
async function tree(argv) {
  const opt = parseArgs(argv);
  if (opt.help) { console.log(HELP); return; }
  if (opt.version) { console.log(JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8")).version); return; }
  const dir = opt.app ? join(resolve(opt.repo), opt.app) : resolve(opt.repo);
  const goingLive = wantsLive(opt), live = { origin: null };
  const result = await run(opt, { keep: goingLive, appUrl: () => live.origin });
  if (opt.json) console.log(JSON.stringify(runJson(result), null, 2));
  else for (const line of summaryLines(result)) console.log(line);
  if (goingLive) {
    const { runningApp, servesGarden } = await import("./host/proxy.mjs");
    const app = await runningApp(dir);
    // The app's own dev server serves the garden already (after init): that
    // one is opened, and no second garden pictures the same pages
    if (app && await servesGarden(app.origin)) {
      result.garden.close();
      const address = `${app.origin}/vibegarden/`;
      console.log(`Live garden: ${address} (already open)`);
      if (shouldOpen(opt)) openFile(address);
      return;
    }
    if (opt.live || app) return goLive(opt, dir, result, live, app);
    result.garden.close();
    console.log("Start your dev server and run vibegarden again to keep this tree live at /vibegarden.");
  }
  if (shouldOpen(opt)) openFile(join(result.out, "index.html"));
}

// Commands set aside on 2026-12-12 (stash/README.md). Refused by name, so
// `vibegarden test` never reads a folder called test as the app
const SET_ASIDE = new Set(["test", "before", "after"]);
export const setAsideText = (verb) => `vibegarden ${verb} is set aside for now. Run vibegarden to draw the tree.`;

const COMMANDS = {
  signin: async (argv) => (await import("./signin.mjs")).signin(argv),
  init: async (argv) => { await (await import("./init.mjs")).init(argv); },
  traffic: async (argv) => (await import("./traffic/cli.mjs")).importTraffic(argv),
  help: async () => { console.log(HELP); },
};

export async function main(argv) {
  if (SET_ASIDE.has(argv[0])) throw new Error(setAsideText(argv[0]));
  if (Object.hasOwn(COMMANDS, argv[0])) return COMMANDS[argv[0]](argv.slice(1));
  return tree(argv);
}

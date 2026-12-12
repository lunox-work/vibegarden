// The vibegarden command: read the app's pages from its code, write
// flow.json and the viewer, then keep the garden live beside the app's dev
// server. Never writes into the scanned repository
import { readFile, mkdir, realpath, rename, writeFile } from "node:fs/promises";
import { basename, resolve, join, relative, isAbsolute, sep } from "node:path";
import { spawn } from "node:child_process";
import { createGarden, STAGES } from "./garden.mjs";
import { defaultOut } from "./suite-paths.mjs";
import { renderHtml } from "./render.mjs";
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

export async function run(opt, { progress = progressLine() } = {}) {
  const repo = await realpath(resolve(opt.repo)), name = basename(resolve(opt.repo));
  const out = await physicalPath(resolve(opt.out || defaultOut(opt.repo)));
  const fromRepo = relative(repo, out);
  if (!fromRepo || (!isAbsolute(fromRepo) && fromRepo !== ".." && !fromRepo.startsWith(`..${sep}`))) throw new Error("output must be outside the scanned repository");
  // The role config's journeys, then every saved sign-in
  const configured = await journeyRoles(opt.repo, opt.config);

  // The engine a live garden starts from: the same pages, with the pictures
  // a live garden already took of them. This run opens no browser
  const garden = createGarden({ repo, app: opt.app, out, name, configRoles: configured,
    onStage: (text) => { if (Object.values(STAGES).includes(text)) progress.say(text); } });
  const graph = await garden.start();
  garden.close();
  await mkdir(out, { recursive: true });
  await writeWhole(join(out, "flow.json"), JSON.stringify(graph, null, 2) + "\n");
  await writeWhole(join(out, "index.html"), renderHtml(graph));
  return { out, graph };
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
  if (graph.source?.guessed) lines.push("Pages guessed from paths in the code.");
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
    journeys: graph.roles.map((r) => ({ name: r.name, label: r.label ?? r.name })),
    pages: graph.nodes.filter((n) => n.type === "page").map((n) => ({ path: n.path, name: n.label, journey: journey(n.role), status: n.status, changed: n.lastChange?.at ?? null })),
  };
}

// The live garden in front of the running app, until stopped. A port that
// already serves a garden is opened, not fought over
async function goLive(opt, dir, out) {
  const { startProxy, servesGarden } = await import("./host/proxy.mjs");
  let proxy;
  try {
    proxy = await startProxy({ dir, url: null, port: opt.port, out, say: (line) => console.log(line) });
  } catch (error) {
    if (error.code !== "EADDRINUSE") throw error;
    const address = `http://localhost:${opt.port}/vibegarden/`;
    if (!(await servesGarden(`http://localhost:${opt.port}`))) throw new Error(`Port ${opt.port} is busy. Choose another with --port.`);
    console.log(`Live garden: ${address} (already open)`);
    if (shouldOpen(opt)) openFile(address);
    return;
  }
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
  const result = await run(opt);
  if (opt.json) console.log(JSON.stringify(runJson(result), null, 2));
  else for (const line of summaryLines(result)) console.log(line);
  if (wantsLive(opt)) {
    const { runningApp } = await import("./host/proxy.mjs");
    if (opt.live || await runningApp(dir)) return goLive(opt, dir, result.out);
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

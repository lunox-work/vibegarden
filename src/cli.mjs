// The vibegarden command: read the app's pages from its code, write
// flow.json and the viewer, then keep the garden live beside the app's dev
// server. Never writes into the scanned repository, but for the first run a
// person makes in an app, which runs init (firstUse in init.mjs; --no-init)
import { readFile, mkdir, realpath, stat } from "node:fs/promises";
import { basename, resolve, join, relative, isAbsolute, sep } from "node:path";
import { spawn } from "node:child_process";
import { createGarden, STAGES } from "./garden.mjs";
import { pickStops } from "./change-stops.mjs";
import { findApp } from "./routes/detect.mjs";
import { isTracked } from "./routes/packages.mjs";
import { appLocation, outFor } from "./suite-paths.mjs";
import { renderHtml } from "./render.mjs";
import { withParts } from "./pictures.mjs";
import { firstLine, physicalPath, writeWhole } from "./util.mjs";
import { journeyOrder, roleState, roleUser } from "./journeys.mjs";
import { everyView, pageNodes } from "./pages.mjs";
import { journeyRoles } from "./signin.mjs";
import { ROOM, packagesSize } from "./change-packages.mjs";

export const USAGE = "vibegarden [<folder>] [--live] [--port N] [--json] [--config roles.json] [--out DIR] [--app DIR] [--open | --no-open] [--no-init]";

// `vibegarden --help`: every command, then the options
export const HELP = `Vibegarden draws a web app's pages as the branches of a tree, with a picture of each and when it last changed.

Usage, in your app's folder:
  vibegarden                  Draw the tree. At a terminal it stays live at /vibegarden while your dev server runs
  vibegarden signin [who]     Sign in once; the garden then pictures that journey's pages too
  vibegarden init             Put /vibegarden in the app's own dev server. The first run at a terminal does this by itself
  vibegarden traffic <file>   Show measured traffic on the garden
  vibegarden shots            For your coding agent: the before and after of the pages it just changed

Options:
  --open, --no-open        Open the tree in your browser, or don't (from a terminal it opens)
  --no-init                Leave the app as it is: don't run init on the first run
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
  const options = { repo: null, config: null, out: null, app: null, open: true, init: true, json: false, live: false, port: 5199, help: false, version: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") options.help = true;
    else if (arg === "--version" || arg === "-v") options.version = true;
    else if (arg === "--no-open") options.open = false;
    else if (arg === "--no-init") options.init = false;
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

// The output folder (outFor): named as the live hosts name theirs, so an
// app below a monorepo's root (apps/web) lays the pictures its own dev
// server took over its tree
export { outFor };

// The repository a folder is in and the app's place in it. A folder that is
// the repository's top, or that no repository holds, is read as it is
async function placeOf(folder, app) {
  const top = (await appLocation(folder)).repo;
  if (top === folder || !(await isTracked(top, relative(top, folder)))) return { repo: folder, app };
  const { dir } = await findApp(folder, app);
  return { repo: top, app: relative(top, dir).split(sep).join("/") };
}

// What a run needs before anything is read: the folder and the output
// folder checked, the role config's journeys, and the garden that will read
// the app, not yet started. keep: the garden is the live one; its pictures
// wait for appUrl() to name the app
async function prepare(opt, { progress = progressLine(), keep = false, appUrl = null } = {}) {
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
  // Started in an app's own folder (apps/web), the repository it is in is
  // read, as a garden in the app's dev server reads it: the packages beside
  // the app are there. Its name and its sign-ins stay the folder's
  const at = await placeOf(repo, opt.app);
  const garden = createGarden({ repo: at.repo, app: at.app, signinsOf: repo, out, name, configRoles: configured, ...live,
    onStage: (text) => { if (Object.values(STAGES).includes(text)) progress.say(text); } });
  return { out, garden };
}

// flow.json and the viewer, from a garden that has read the code
async function save({ out, garden }) {
  // The saved file carries the history of changes, built after the tree
  await garden.historyDone();
  const graph = garden.graph;
  await mkdir(out, { recursive: true });
  // A saved file carries each picture's parts, which a live garden fetches
  const saved = { ...(await withParts(graph, out)) };
  // And every change: a live garden's graph has none (its page asks for
  // them), a saved file has nothing to ask
  const changes = garden.changesList?.() ?? [];
  if (changes.length) saved.changes = changes;
  // Which five the list is of, by their place alone: nothing is compared here
  const stops = pickStops(changes).ids;
  if (stops.length) saved.stops = stops;
  // And each page's own history, which a live garden reads when it is opened
  const pageHistories = await garden.pageHistories.all();
  await writeWhole(join(out, "flow.json"), JSON.stringify(saved, null, 2) + "\n");
  await writeWhole(join(out, "index.html"), renderHtml({ ...saved, ...(pageHistories ? { pageHistories } : {}) }));
  return { out, graph };
}

// keep: the garden stays open, to go live with (returned as garden); its
// pictures wait for appUrl() to name the app
export async function run(opt, options = {}) {
  const made = await prepare(opt, options), { garden } = made, { keep = false } = options;
  try {
    await garden.start();
    const result = await save(made);
    if (!keep) garden.close();
    return keep ? { ...result, garden } : result;
  } catch (error) {
    garden.close();
    throw error;
  }
}

// Journeys grouped by who, as the viewer's picker shows them:
// "Visitor · Member: Signed in, Owner · Admin: Signed in". A state says what
// the browser shows for it where that is something else: a journey with no
// sign-in that gets in "needs a sign-in" (never "Signed in", which nobody
// is), and one whose pictures wait or stopped says so, as its plank does
function shownState(r, state, lanes) {
  if (r.signin === "none" || r.signin === "out") return state === "Signed in" ? "needs a sign-in" : `${state} (needs a sign-in)`;
  const lane = !lanes ? null : r.filling?.state === "stopped" ? "Stopped" : r.filling?.state === "queued" ? "Waiting its turn" : null;
  if (!lane) return state;
  return state === "Signed in" || state === "Signed out" ? lane : `${state} (${lane})`;
}
// lanes: false for a run that takes no pictures itself (it found the app's
// garden already open, or no app to open): where its pictures are is left
// out, since none of its lanes will ever run
export function journeysLine(roles, { lanes = true } = {}) {
  const byUser = new Map();
  for (const r of journeyOrder(roles)) {
    const user = r.user ?? roleUser({ name: r.name, kind: r.kind }), state = shownState(r, r.state ?? roleState({ name: r.name, kind: r.kind }), lanes);
    byUser.set(user, [...(byUser.get(user) ?? []), state]);
  }
  return [...byUser].map(([user, states]) => states.length === 1 && states[0] === "Signed out" ? user : `${user}: ${states.join(", ")}`).join(" · ");
}

// The line that says where the saved tree is: printed once the file is there
// An app whose dev server init set up for the garden, and which didn't answer there
export const INSIDE_SILENT = "Your app’s dev server didn’t answer at /vibegarden, so the garden runs beside your app instead.";
export const savedLine = (out) => `Vibegarden: ${join(out, "index.html")}`;

// Bytes as a person reads them: "1.2 GB", "430 MB"
export const sizeWords = (bytes) => (bytes >= 1e9 ? `${(Math.round(bytes / 1e8) / 10).toLocaleString("en-US")} GB` : `${Math.max(1, Math.round(bytes / 1e6))} MB`);
// The room old versions' packages take of the output folder
// (packagesSize in src/change-packages.mjs), where there are any
export const packagesLine = (bytes) => `Old versions’ packages: ${sizeWords(bytes)}, cleared past ${sizeWords(ROOM)}`;

// saved: false for a garden that hasn't written its file yet (a live run):
// the file's line is left out, and printed when it is written (savedLine).
// packages: the bytes old versions' packages take, null for none
export function summaryLines({ out, graph }, { saved = true, lanes = true, packages = null } = {}) {
  const lines = saved ? [savedLine(out)] : [];
  // Only the Home every tree has, with nothing in the code behind it
  if (graph.nodes && !pageNodes(graph).some((n) => n.evidence?.length)) lines.push(`No pages found in ${graph.name}. Run vibegarden in your app's folder, or pass --app.`);
  else if (graph.source?.guessed) lines.push("Pages guessed from paths in the code.");
  if (graph.source?.fileLimit) lines.push(`Stopped at ${graph.source.fileLimit.toLocaleString("en-US")} files, so pages may be missing.`);
  for (const problem of graph.settingProblems ?? []) lines.push(`Setting not used: ${problem}`);
  lines.push(`Journeys: ${journeysLine(graph.roles, { lanes })}`);
  if (packages !== null) lines.push(packagesLine(packages));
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
    pages: everyView(graph).map((n) => ({ path: n.path, name: n.label, journey: journey(n.role), status: n.status, changed: n.lastChange?.at ?? null })),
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
    const first = firstLine(error).trim();
    say(`Couldn't get the browser ready: ${/[.!?]$/.test(first) ? first : `${first}.`} The garden has no pictures until it is: stop it and run vibegarden again to try once more.`);
  });
}

// The live garden in front of the running app, until stopped. A port that
// already serves this app's garden is opened, not fought over: false then,
// and the run's garden is left to its caller. One that holds another app's
// garden (status.json's `garden` names another app, or none) is left to it:
// this garden takes the next free port and prints that address. live: the
// holder the garden's appUrl reads, and where a stop is noted. The app's
// address is not fixed for the run: a dev server that comes up on another
// port is moved to (startProxy), and the garden asks the new one.
// saving: the run's saved files ({ again, last }), written once more as the
// command stops
async function goLive(opt, dir, { out, garden }, live, app, saving = null) {
  const { startProxy, servesGarden, ownGardenAt, findApp, answers, canHave } = await import("./host/proxy.mjs");
  const target = app ?? await findApp(null, dir);
  const busy = () => new Error(`Port ${opt.port} is busy. Choose another with --port.`);
  const openThere = (address) => {
    // No garden of this run's opens the app's pages: the one already open does
    console.log(`Live garden: ${address} (already open)`);
    if (shouldOpen(opt)) openFile(address);
    return false;
  };
  // The port is looked at before anything is started on it: a garden whose
  // port was taken would have to be closed, and this one is still wanted
  // (at both of localhost's addresses: a dev server may hold ::1 alone)
  let port = opt.port;
  if (await answers("localhost", port)) {
    const there = `http://localhost:${port}`;
    if (await ownGardenAt(there, dir)) return openThere(`${there}/vibegarden/`);
    if (!(await servesGarden(there))) throw busy();
    // Another app's garden: the next port nothing holds, the app's own aside
    const last = Math.min(65535, opt.port + PORTS_ON);
    do { port++; } while (port <= last && (String(port) === target.port || await answers("localhost", port) || !(await canHave(port))));
    if (port > last) throw busy();
  }
  live.origin = target.origin;
  let proxy;
  try {
    proxy = await startProxy({ dir, at: target, port, out, garden, say: (line) => console.log(line),
      onTarget: (origin) => { live.origin = origin; garden.appAt?.(origin); } });
  } catch (error) {
    // Taken between the look and the start
    live.origin = null;
    if (error.code !== "EADDRINUSE") throw error;
    const there = `http://localhost:${port}`;
    if (!(await ownGardenAt(there, dir))) throw busy();
    return openThere(`${there}/vibegarden/`);
  }
  // Its pictures start now that the app's address is known
  garden.appAt?.(live.origin);
  if (process.env.VIBEGARDEN_PICTURES !== "0") readyPictures(garden);
  console.log("Stop it with Ctrl-C.");
  if (shouldOpen(opt)) openFile(`${proxy.address}/vibegarden/`);
  // The work in flight is given a moment to end (an old version's worktree
  // is removed, not left behind), and the command exits either way. The
  // saved files are written once more first, with the pictures taken since
  const stop = async () => {
    live.stopped = true;
    const within = (ms) => new Promise((done) => setTimeout(done, ms));
    // The save has half of that moment, so the closing keeps the rest
    await Promise.race([(async () => { await Promise.race([Promise.resolve(saving?.last()).catch(() => {}), within(STOP_MS / 2)]); await proxy.close().catch(() => {}); })(), within(STOP_MS)]);
    process.exit(0);
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  return true;
}
const STOP_MS = 3000;
// How many ports past the first a garden looks at for a free one
const PORTS_ON = 20;

// `vibegarden`
async function tree(argv) {
  const opt = parseArgs(argv);
  if (opt.help) { console.log(HELP); return; }
  if (opt.version) { console.log(JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8")).version); return; }
  const dir = opt.app ? join(resolve(opt.repo), opt.app) : resolve(opt.repo);
  // A run for an agent, a pipe or CI: the tree is read and saved, and it ends
  if (!wantsLive(opt)) {
    const result = await run(opt);
    if (opt.json) console.log(JSON.stringify(runJson(result), null, 2));
    else for (const line of summaryLines(result, { packages: await packagesSize(result.out) })) console.log(line);
    if (shouldOpen(opt)) openFile(join(result.out, "index.html"));
    return;
  }
  // The first time a person runs it in an app, the app is set up
  let fresh = false;
  const { firstUse, setsUp } = await import("./init.mjs");
  if (setsUp(opt)) fresh = await firstUse(dir);
  // A live run: nothing waits for the garden to read the code. The proxy
  // and the browser open at once, on the garden's shell, and the garden
  // starts reading as the proxy begins to listen (its host starts it); the
  // summary and the saved files follow as the code and its history are read
  const live = { origin: null, stopped: false };
  const made = await prepare(opt, { keep: true, appUrl: () => live.origin }), { garden, out } = made;
  let started = null;
  const start = () => { if (!started) { started = garden.start(); started.catch(() => {}); } return started; };
  const summary = async (how) => {
    const graph = await start();
    for (const line of summaryLines({ out, graph }, { ...how, packages: await packagesSize(out) })) console.log(line);
  };
  // The saved files, one write at a time. again: now. last: once more as the
  // command stops, only after a first write (the history is read by then)
  const saving = { queue: Promise.resolve(), wrote: false, said: false };
  saving.again = () => (saving.queue = saving.queue.catch(() => {}).then(async () => {
    await save(made);
    saving.wrote = true;
    if (!saving.said) { saving.said = true; console.log(savedLine(out)); }
  }));
  saving.last = () => (saving.wrote ? saving.again() : Promise.resolve());
  try {
    const { runningApp, servesGarden, setUpInside } = await import("./host/proxy.mjs");
    const app = await runningApp(dir);
    // The app's own dev server serves the garden already (after init): that
    // one is opened, and no second garden pictures the same pages. It is
    // this app's by the server it is in, whatever it says of itself
    const elsewhere = app && await servesGarden(app.origin);
    // One init set up that doesn't answer: the garden beside it, said so
    if (app && !elsewhere && await setUpInside(dir)) console.log(INSIDE_SILENT);
    if (elsewhere) {
      const address = `${app.origin}/vibegarden/`;
      console.log(`Live garden: ${address} (already open)`);
      if (shouldOpen(opt)) openFile(address);
    } else if ((opt.live || app) && await goLive(opt, dir, made, live, app, saving)) {
      // In the background, beside the live garden. A failure is said in one
      // line and the garden stays up: its page says the same, and a saved
      // file tries again
      const failed = (error) => { if (!live.stopped) console.error(`vibegarden: ${firstLine(error).trim()}`); };
      (async () => { await summary({ saved: false }); await saving.again(); })().catch(failed);
      // And once every journey's pictures have ended, each time they do:
      // how the journeys ended where that reads differently now, and the
      // saved files again, with the pictures in them
      let ended = false, line = null;
      start().then((graph) => { line = journeysLine(graph.roles); }, () => {});
      garden.subscribe((snapshot) => {
        const now = !!garden.leafed;
        if (now === ended) return;
        ended = now;
        if (!now || live.stopped || !snapshot.graph) return;
        const said = journeysLine(snapshot.graph.roles);
        if (line !== null && said !== line) console.log(`Journeys: ${said}`);
        line = said;
        saving.again().catch(failed);
      });
      return;
    }
    // No garden of this run's stays: the tree is saved as a run that isn't
    // live saves it, and none of its journeys' pictures will be taken
    await start();
    await save(made);
    await summary({ lanes: false });
    await garden.close();
    if (elsewhere || opt.live || app) return;
    // init has just said to start the dev server, and where the garden is
    if (!fresh) console.log("Start your dev server and run vibegarden again to keep this tree live at /vibegarden.");
    if (shouldOpen(opt)) openFile(join(out, "index.html"));
  } catch (error) {
    garden.close();
    throw error;
  }
}

// Commands set aside on 2026-12-12 (stash/README.md). Refused by name, so
// `vibegarden test` never reads a folder called test as the app
const SET_ASIDE = new Set(["test", "before", "after"]);
export const setAsideText = (verb) => `vibegarden ${verb} is set aside for now. Run vibegarden to draw the tree.`;

const COMMANDS = {
  signin: async (argv) => (await import("./signin.mjs")).signin(argv),
  init: async (argv) => { await (await import("./init.mjs")).init(argv); },
  traffic: async (argv) => (await import("./traffic/cli.mjs")).importTraffic(argv),
  shots: async (argv) => (await import("./shots.mjs")).shots(argv),
  help: async () => { console.log(HELP); },
};

export async function main(argv) {
  if (SET_ASIDE.has(argv[0])) throw new Error(setAsideText(argv[0]));
  if (Object.hasOwn(COMMANDS, argv[0])) return COMMANDS[argv[0]](argv.slice(1));
  return tree(argv);
}

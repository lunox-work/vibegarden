// Tier 1 with the garden inside the app's dev server, as `vibegarden init`
// puts it there: the corpus's clone is a throwaway, so init runs in it
// before it starts (npm run corpus -- open, --init by default). This is how
// a demo login's `server` way is measured, which only the garden inside the
// dev server can answer for (src/stand-in-server.mjs).
//
// vibegarden is this checkout, copied into the clone's packages, so init
// installs nothing and the run measures this commit. The garden is read the way the
// viewer reads it: its snapshots (/vibegarden/events), its demo logins
// turned on through /vibegarden/mend/demo, the controls offered to
// /vibegarden/signin/take, and its pictures and sign-in log from its output
// folder, in the dev server's own HOME. Its browser is fenced by
// fence.mjs, preloaded into the dev server: no name but this machine's is
// looked up. What init changed is put back as it was once the run ends.
// Spec: docs/specs/2026-12-18-sign-in-that-holds-design.md, E5
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { cp, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rm, rmdir, symlink } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { init } from "../../src/init.mjs";
import { readPictures } from "../../src/pictures.mjs";
import { takeWord } from "./controls.mjs";
import { backend, startLine } from "./open.mjs";
import { readGarden, readSigninLog } from "./record.mjs";

const HERE = fileURLToPath(new URL("../..", import.meta.url));
export const FENCE = pathToFileURL(fileURLToPath(new URL("./fence.mjs", import.meta.url))).href;
const BASE = "/vibegarden";

// This checkout as the package the app has: its files copied into the
// app's node_modules, as an install puts them, and its own packages linked.
// Not a link to the checkout: Next takes a package whose files lie outside
// node_modules for the app's own code, and bundles it
export async function placeCheckout(at) {
  const pkg = JSON.parse(await readFile(join(HERE, "package.json"), "utf8"));
  await mkdir(at, { recursive: true });
  for (const entry of ["package.json", ...pkg.files]) await cp(join(HERE, entry), join(at, entry), { recursive: true });
  await symlink(join(HERE, "node_modules"), join(at, "node_modules"), "dir");
}

// init in the clone, with this checkout put in as vibegarden: nothing is
// installed, no browser readied, nothing opened. { changed, said, ms, undo }:
// changed, the files it wrote, relative to the clone; said, its words when it
// changed nothing (why it couldn't); undo() puts the clone back
export async function initClone(repo, appDir) {
  const t = Date.now(), lines = [], link = join(appDir, "node_modules", "vibegarden");
  await mkdir(dirname(link), { recursive: true });
  const had = await lstat(link).then(() => true, () => false);
  if (!had) await placeCheckout(link);
  let changed = [], error = null;
  try {
    ({ changed } = await init(["--no-open"], {
      cwd: appDir, say: (line) => lines.push(String(line)),
      run: async () => ({ code: 1, tail: "the corpus installs nothing" }),
      browser: async () => {}, sql: async () => {}, open: async () => false, running: async () => null, serves: async () => false,
    }));
  } catch (e) { error = String(e.message ?? e).split("\n")[0]; }
  const undo = async () => {
    for (const file of changed) {
      const tracked = (() => { try { execFileSync("git", ["ls-files", "--error-unmatch", relative(repo, file)], { cwd: repo, stdio: "ignore" }); return true; } catch { return false; } })();
      if (tracked) execFileSync("git", ["checkout", "-q", "--", relative(repo, file)], { cwd: repo, stdio: "ignore" });
      else {
        await rm(file, { force: true });
        // The folders it made for a route, once empty
        for (let at = dirname(file); at.startsWith(appDir) && at !== appDir; at = dirname(at)) if (await rmdir(at).then(() => false, () => true)) break;
      }
    }
    if (!had) await rm(link, { recursive: true, force: true });
  };
  const said = changed.length ? null : (error ?? lines.find((l) => /Changed nothing|can't|isn't|instead/.test(l)) ?? lines[0] ?? "init changed nothing").slice(0, 200);
  return { changed: changed.map((f) => relative(repo, f)), said, ms: Date.now() - t, undo };
}

// What the dev server is given for a garden inside it: the fence, the
// browsers Playwright installed (its HOME is a folder of its own), and no
// reading of agents' transcripts; and the page limit the corpus gives its
// own gardens (PICTURE_LIMIT), so one app isn't pictured whole
export const PICTURE_LIMIT = 12;
export function insideEnv(env = process.env) {
  const browsers = env.PLAYWRIGHT_BROWSERS_PATH ?? [join(homedir(), "Library", "Caches", "ms-playwright"), join(homedir(), ".cache", "ms-playwright")].find(existsSync);
  return { NODE_OPTIONS: `--import=${FENCE}`, VIBEGARDEN_PROMPTS: "0", VIBEGARDEN_OLD_ENV: "1", VIBEGARDEN_PICTURE_LIMIT: String(PICTURE_LIMIT), ...(browsers ? { PLAYWRIGHT_BROWSERS_PATH: browsers } : {}) };
}

// The garden's snapshots as they come: the latest graph, stage and pictures
// under way, and when the last came
function watch(url) {
  const state = { graph: null, stage: undefined, picturing: null, at: Date.now() }, stop = new AbortController();
  (async () => {
    const response = await fetch(`${url}${BASE}/events`, { signal: stop.signal });
    const decoder = new TextDecoder();
    let buffer = "";
    for await (const chunk of response.body) {
      buffer += decoder.decode(chunk, { stream: true });
      for (let at; (at = buffer.indexOf("\n\n")) >= 0;) {
        const data = buffer.slice(0, at).split("\n").filter((l) => l.startsWith("data: ")).map((l) => l.slice(6)).join("\n");
        buffer = buffer.slice(at + 2);
        if (!data) continue;
        const s = JSON.parse(data);
        if (s.graph) state.graph = s.graph;
        if ("stage" in s) state.stage = s.stage;
        if ("picturing" in s) state.picturing = s.picturing;
        if (!("beat" in s)) state.at = Date.now();
      }
    }
  })().catch(() => {});
  return { state, close: () => stop.abort() };
}
const ENDED = ["done", "stopped", "needs-signin"];
// A demo login still "trying" once its journey's pictures ended is idle
// (the viewer says nothing for it either): only a copy being made is work
const DEMO_BUSY = ["making"];
// Nothing under way for a while: no stage, no pictures, every journey's ended
// and no copy being made for a demo login. False at the deadline
async function settled(w, until, stopped = () => null) {
  for (;;) {
    if (stopped()) return false;
    const s = w.state, roles = s.graph?.roles ?? [];
    const busy = !s.graph || s.stage !== null || s.picturing || roles.some((r) => (r.filling && !ENDED.includes(r.filling.state)) || DEMO_BUSY.includes(r.demo?.state));
    if (!busy && Date.now() - s.at > 4000) return true;
    if (Date.now() > until) return false;
    await delay(400);
  }
}

// The garden's own output folder, in the dev server's HOME
async function outIn(home) {
  const root = join(home, ".vibegarden");
  for (const name of (await readdir(root).catch(() => [])).filter((n) => !n.startsWith("."))) if (existsSync(join(root, name, "pictures.json"))) return join(root, name);
  return null;
}

// One app through the garden inside its dev server. serve: devServer(…)
// with insideEnv. visitorPages(browser): the controls' visitor state,
// { storage, seen, cookie } (controls.mjs heldBy), from the corpus's own
// fenced browser. Returns what openOne records: { visitor, users, controls,
// sent, notes, late }
export async function tryInside({ serve, deadlineMs, visitorState }) {
  const base = await realpath(await mkdtemp(join(tmpdir(), "vibegarden-inside-")));
  const api = await backend();
  let dev = null, w = null;
  try {
    dev = await serve({ repo: null, api, base });
    const until = Date.now() + deadlineMs, garden = `${dev.url}${BASE}`;
    // The viewer's page starts the garden, and carries the tokens its
    // buttons send
    let live = null, said = "no answer";
    for (const end = Date.now() + 120000; !live && Date.now() < end;) {
      const response = await fetch(`${garden}/`, { signal: AbortSignal.timeout(90000) }).catch((error) => ({ error }));
      const page = response.error ? "" : await response.text().catch(() => "");
      said = response.error ? String(response.error.cause?.code ?? response.error.message) : `HTTP ${response.status}`;
      try { live = JSON.parse(/const LIVE = (\{.*?\});\n/s.exec(page)?.[1] ?? "null"); } catch { live = null; }
      if (!live) await delay(2000);
    }
    // The app started and the garden in it didn't answer: the run tries
    // the garden beside it (noGarden), as the person's own vibegarden does
    if (!live) throw Object.assign(new Error(`didn't start: the garden inside the dev server didn't answer (${said})${startLine(dev.said()) ? `: ${startLine(dev.said())}` : ""}`), { noGarden: true });
    w = watch(dev.url);
    let late = !await settled(w, until, dev.stopped);
    const post = async (path, token, header, body, cookie = "") => {
      const response = await fetch(`${garden}${path}`, { method: "POST", headers: { [header]: token, "content-type": "application/json", ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body), signal: AbortSignal.timeout(60000) }).catch(() => null);
      return response ? { status: response.status, body: await response.json().catch(() => null) } : { status: null };
    };
    // Each journey's demo login turned on where it opened a page, and the
    // copy made where its server kept it out, as a person's press does
    // (Use a demo login, Make a demo login: on, nothing more)
    const accounts = () => (w.state.graph?.roles ?? []).filter((r) => r.name !== "guest" && r.kind !== "context");
    for (let round = 0, asked = new Set(); !late && live.mend && round < 3; round++) {
      const now = accounts().filter((r) => !asked.has(r.name) && ["ready", "copy"].includes(r.demo?.state));
      if (!now.length) break;
      for (const r of now) { asked.add(r.name); await post("/mend/demo", live.mend.token, live.mend.header, { who: r.name, on: true }); }
      await delay(1500);
      late = !await settled(w, until, dev.stopped);
    }
    // An app whose server stopped by itself didn't start, whatever it drew first
    if (dev.stopped()) throw new Error(`didn't start: it stopped: ${dev.stopped()}`);
    const out = await outIn(join(base, "home"));
    const pictures = out ? await readPictures(out) : new Map();
    const state = readGarden({ graph: w.state.graph, pictures }, { file: out ? await readSigninLog(out) : null });
    // The controls, offered as the garden's own page offers this browser's sign-in
    let controls = { emptyState: null, visitorState: null };
    if (live.take) {
      const offer = async (held) => takeWord(await post("/signin/take", live.take.token, live.take.header, { storage: held.storage ?? {}, seen: held.seen ?? [] }, held.cookie ?? ""));
      controls.emptyState = await offer({});
      const held = await visitorState(dev.url, [...pictures.values()].filter((p) => p.role === "guest" && p.status === "captured").map((p) => p.url ?? p.path)).catch(() => null);
      controls.visitorState = held ? await offer(held) : null;
      if (["late", "busy"].includes(controls.visitorState)) { await delay(2000); controls.visitorState = await offer(held); }
    } else controls = { emptyState: "no take in the garden", visitorState: null };
    const heard = api.heard;
    const wrote = heard.filter((h) => !["GET", "HEAD", "OPTIONS"].includes(h.method));
    const sent = { writes: wrote.length, written: wrote.slice(0, 20).map((h) => ({ method: h.method, path: h.url.split("?")[0], from: h.from })), demoToken: heard.filter((h) => h.demo).length, elsewhere: ["(the garden's browser looks up no other name)"] };
    // What was still under way at the deadline, in the garden's own terms
    const g = w.state;
    const notes = late ? [`stage: ${JSON.stringify(g.stage ?? null)}`, `picturing: ${JSON.stringify(g.picturing ?? null)}`.slice(0, 300), ...(g.graph?.roles ?? []).map((r) => `${r.name}: filling ${r.filling?.state ?? "–"}${r.filling?.why ? ` (${r.filling.why})` : ""}, demo ${r.demo?.state ?? "–"}`)] : [];
    return { ...state, controls, sent, late, notes, inside: true, start: { ms: dev.ms, warmMs: dev.warm?.ms ?? null, warmed: dev.warm?.pages ?? null } };
  } finally {
    w?.close();
    await dev?.close();
    api.close();
    await rm(base, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
  }
}

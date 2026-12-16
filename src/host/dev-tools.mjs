// Working on Vibegarden itself: the Dev panel's actions (src/viewer/dev.js),
// only with VIBEGARDEN_DEVTOOLS=1 from a checkout (devToolsOn in dev.mjs),
// never in a builder's preview.
//
//   GET  /vibegarden/dev/state      what the output folder holds, and the lab's
//   POST /vibegarden/dev/zero       remove the output folder, then grow the garden from nothing
//   POST /vibegarden/dev/restart    grow it again from the code, keeping what it saved
//   POST /vibegarden/dev/pictures   remove the garden's own pictures and take them again
//   POST /vibegarden/dev/history    the lab's history index, built again from nothing
//   POST /vibegarden/dev/lab        npm run lab -- reset: the app back to its pinned
//                                   commit, output and sign-ins removed, the app restarted
//
// Every request carries the page's token in x-vibegarden-dev: a header a
// page on another site can't send without asking first, so it can't reach
// these at 127.0.0.1 even though the host answers loopback requests.
// The timings themselves ride on the snapshots (garden.timeline); the
// lab's own tasks (the history index) are kept here and sent the same way.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, openSync, readFileSync } from "node:fs";
import { readdir, readFile, rm, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PICTURES_FILE } from "../pictures.mjs";
import { newTimeline, timelineStep, timelineView } from "../garden.mjs";

const CHECKOUT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const DEV_HEADER = "x-vibegarden-dev";
export const DEV_ACTIONS = ["zero", "restart", "pictures", "history", "lab"];
const seconds = (ms) => `${(ms / 1000).toFixed(ms < 10000 ? 2 : 1)} s`;
const size = (bytes) => (bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

// Files and bytes under a folder; nothing for a folder that isn't there
async function measure(dir) {
  let files = 0, bytes = 0;
  const walk = async (d) => {
    for (const e of await readdir(d, { withFileTypes: true }).catch(() => [])) {
      const p = join(d, e.name);
      if (e.isDirectory()) await walk(p);
      else if (e.isFile()) { files++; bytes += (await stat(p).catch(() => ({ size: 0 }))).size; }
    }
  };
  await walk(dir);
  return { files, bytes };
}

// Only an output folder directly in ~/.vibegarden (or the root given) is
// ever removed, never that folder itself, sign-ins or the runtime
export function removable(out, root = join(homedir(), ".vibegarden")) {
  const target = resolve(out);
  if (dirname(target) !== resolve(root) || basename(target).startsWith(".")) return `Won't remove ${target}: the Dev panel only clears an output folder directly in ${root}.`;
  return null;
}

export async function outputState(out) {
  const count = async (dir, test = () => true) => (await readdir(join(out, dir)).catch(() => [])).filter(test).length;
  const has = (file) => existsSync(join(out, file));
  const { files, bytes } = await measure(out);
  return {
    out: out.replace(homedir(), "~"), exists: existsSync(out), files, bytes, size: size(bytes),
    pictures: await count("shots", (f) => f.startsWith("live-") && !f.endsWith(".parts.json")),
    picturesFile: has(PICTURES_FILE), savedGarden: has("flow.json"),
  };
}

export function createDevTools({ garden, out, push = () => {}, labDir = process.env.VIBEGARDEN_LAB || null, outRoot, clearWith = (clear) => clear() } = {}) {
  const token = randomBytes(16).toString("hex");
  const lab = labDir && existsSync(join(labDir, "lab.json")) ? resolve(labDir) : null;
  const historyScript = join(CHECKOUT, "scripts", "lab", "history.mjs");
  // The lab's own tasks, on a timeline of their own
  let tasks = null, busy = null, failure = null;
  const step = (id, label, opts = {}) => timelineStep(tasks, id, label, { ...opts, onChange: push });
  const pin = () => { try { return JSON.parse(readFileSync(join(lab, "lab.json"), "utf8")).pin; } catch { return null; } };

  async function clearOutput(addStep) {
    const stopping = addStep("stop-changes", "Stopping the comparisons of changes");
    await clearWith(async () => {
      stopping.done();
      const s = addStep("clear", "Removing Vibegarden's output", { detail: out.replace(homedir(), "~") });
      const { files, bytes } = await measure(out);
      // Something else may still write there (git, another garden): tried
      // again, then said, and the garden grows all the same
      try {
        await rm(out, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
        s.done(`${files} files, ${size(bytes)}`);
      } catch (error) {
        s.done(`failed: ${error.message}`);
        failure = `Couldn't remove all of ${out.replace(homedir(), "~")}: ${error.message}`;
      }
    });
  }
  async function clearPictures(addStep) {
    const s = addStep("clear", "Removing the garden's own pictures");
    const shots = (await readdir(join(out, "shots")).catch(() => [])).filter((f) => f.startsWith("live-"));
    await Promise.all(shots.map((f) => rm(join(out, "shots", f), { force: true })));
    await rm(join(out, PICTURES_FILE), { force: true });
    s.done(`${shots.filter((f) => !f.endsWith(".parts.json")).length} pictures and ${PICTURES_FILE}`);
  }

  // The history index, from nothing: its second clone and its answer go
  // first, then scripts/lab/history.mjs runs as npm run lab -- history does
  async function rebuildHistory() {
    const sha = pin();
    if (!sha) throw new Error("The lab has no pinned commit yet.");
    const short = sha.slice(0, 7), tree = join(lab, "history-tree"), now = join(lab, "history", `${short}.json`), expected = join(lab, "history", `${short}.expected.json`);
    tasks = newTimeline("history", { fresh: false });
    const total = step("history", "Rebuilding the history index", { detail: short });
    const removing = step("history-clear", "Removing the old index and its clone");
    await rm(tree, { recursive: true, force: true });
    await rm(now, { force: true });
    removing.done();
    const reading = step("history-read", "Reading every commit (git and source)");
    const t0 = performance.now();
    const code = await new Promise((done) => {
      const child = spawn(process.execPath, [historyScript, "--mirror", join(lab, "upstream.git"), "--pin", sha, "--tree", tree, "--out", now], { stdio: ["ignore", "ignore", "pipe"] });
      let err = "";
      child.stderr.on("data", (d) => { err = (err + d).slice(-2000); });
      child.on("close", (c) => done({ c, err }));
      child.on("error", (e) => done({ c: -1, err: e.message }));
    });
    if (code.c !== 0) { reading.done(`failed (${code.c}): ${code.err.trim().split("\n").at(-1) ?? ""}`); total.done("failed"); return; }
    const text = await readFile(now, "utf8");
    const steps = JSON.parse(text).steps.length;
    reading.done(`${steps} steps · ${seconds((performance.now() - t0) / Math.max(1, steps))} each`);
    const answer = existsSync(expected) ? ((await readFile(expected, "utf8")) === text ? "matches the expected answer" : "differs from the expected answer (npm run lab -- history shows how)") : "no expected answer yet";
    total.done(`${steps} steps · ${answer}`);
  }

  // npm run lab -- reset, in a process of its own: it restarts this one
  function resetLab() {
    const log = openSync(join(lab, "reset.log"), "w");
    const child = spawn(process.execPath, [join(CHECKOUT, "scripts", "lab.mjs"), "reset"], {
      cwd: CHECKOUT, detached: true, stdio: ["ignore", log, log],
      env: Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^npm_|^VIBEGARDEN_(DEV|LAB)$/.test(k))),
    });
    child.unref();
  }

  async function act(action) {
    if (busy) return { status: 409, body: { ok: false, message: `Still busy: ${busy}.` } };
    const refused = removable(out, outRoot);
    if (action === "zero") {
      if (refused) return { status: 400, body: { ok: false, message: refused } };
      busy = "starting from zero";
      // Answered once the old output is gone; the garden then grows on its own
      failure = null;
      try { await garden.reset({ kind: "zero", clean: clearOutput }); } catch (error) { failure ??= `Couldn't start from zero: ${error.message}`; } finally { busy = null; }
      return failure ? { status: 500, body: { ok: false, message: failure } } : { status: 200, body: { ok: true } };
    }
    if (action === "restart") {
      busy = "restarting the garden";
      try { await garden.reset({ kind: "restart" }).catch(() => {}); } finally { busy = null; }
      return { status: 200, body: { ok: true } };
    }
    if (action === "pictures") {
      if (refused) return { status: 400, body: { ok: false, message: refused } };
      busy = "retaking the pictures";
      try { await garden.retakePictures({ clean: clearPictures }); } finally { busy = null; }
      return { status: 200, body: { ok: true } };
    }
    if (action === "history") {
      if (!lab || !existsSync(historyScript)) return { status: 400, body: { ok: false, message: "The history index is the lab's: start it with npm run lab." } };
      busy = "rebuilding the history index";
      rebuildHistory().catch((error) => { if (tasks) step("history-failed", `Failed: ${error.message}`, { mark: true }); }).finally(() => { busy = null; push(); });
      return { status: 202, body: { ok: true } };
    }
    if (action === "lab") {
      if (!lab) return { status: 400, body: { ok: false, message: "Only in npm run lab." } };
      busy = "resetting the lab";
      resetLab();
      return { status: 202, body: { ok: true, message: "Resetting the lab: the app restarts, and this page picks it up again." } };
    }
    return { status: 404, body: { ok: false, message: `No action ${action}.` } };
  }

  async function state() {
    const sha = lab && pin();
    return {
      output: await outputState(out),
      busy,
      lab: lab ? { pin: sha?.slice(0, 7) ?? null, index: !!sha && existsSync(join(lab, "history", `${sha.slice(0, 7)}.json`)), history: existsSync(historyScript) } : null,
    };
  }

  // A request to /vibegarden/dev/<action>: { status, body } as JSON
  async function respond({ method, action, header }) {
    if (header(DEV_HEADER) !== token) return { status: 403, body: { ok: false, message: "This page's token is missing: reload it." } };
    if (action === "state" && (method === "GET" || method === "HEAD")) return { status: 200, body: await state() };
    if (method !== "POST" || !DEV_ACTIONS.includes(action)) return { status: 405, body: { ok: false, message: "Not an action." } };
    return act(action);
  }

  return {
    token, lab: !!lab, respond,
    // The lab's tasks, for the snapshots
    get tasks() { return tasks ? timelineView(tasks) : null; },
  };
}

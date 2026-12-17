// Working on Vibegarden itself: the Dev panel's actions (src/viewer/dev.js),
// only with VIBEGARDEN_DEVTOOLS=1 from a checkout (devToolsOn in dev.mjs),
// never in a builder's preview.
//
//   GET  /vibegarden/dev/state     what the output folder holds
//   GET  /vibegarden/dev/work      what each step, and the visual and logic history, did
//   GET  /vibegarden/dev/app       what the app is built on, who uses it, and how each was got in as
//   POST /vibegarden/dev/all       remove the output folder and the sign-ins, then grow everything from nothing
//   POST /vibegarden/dev/tree      remove the garden's pictures, then grow the tree from the code
//   POST /vibegarden/dev/history   remove the visual and logic history, then build it from nothing
//   POST /vibegarden/dev/auth      forget the sign-ins, with what was seen signed in, then try again from none
//
// The tree and the history lose only what can be made again: the copy of
// the prompts, the addresses seen while browsing and the outcomes a person
// kept go with "all" alone. The sign-ins go with "all" and "auth".
//
// Every request carries the page's token in x-vibegarden-dev: a header a
// page on another site can't send without asking first, so it can't reach
// these at 127.0.0.1 even though the host answers loopback requests.
// The timings themselves ride on the snapshots (garden.timeline); what is
// under them (src/work-log.mjs) is asked for while the panel is open.
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { readdir, rm, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { PICTURES_FILE } from "../pictures.mjs";

export const DEV_HEADER = "x-vibegarden-dev";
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

// What the history keeps that it can make again: the pages of every version
// and what differs (visual), each example's answers (logic)
const HISTORY = ["compare", join("behavior", "runs")];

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

// clearHistoryWith(clear): runs clear with the visual and logic history
// stopped, and begins them again after it. work(): what they, and the steps
// of the garden's timeline, did. app(): the lunox tab's (app-profile.mjs,
// signin-report.mjs). forgetSignins(): every saved sign-in of this app's
// gone, and how many there were
export function createDevTools({ garden, out, outRoot, clearHistoryWith = (clear) => clear(), work = () => ({}), app = async () => ({}), forgetSignins = async () => 0 } = {}) {
  const token = randomBytes(16).toString("hex");
  let busy = null, failure = null;

  async function clearOutput(addStep) {
    const stopping = addStep("stop-history", "Stopping the visual and logic history");
    await clearHistoryWith(async () => {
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
    const auth = addStep("signins", "Forgetting the sign-ins");
    const n = await forgetSignins();
    auth.done(n ? `${n} forgotten` : "none were saved");
  }
  async function clearPictures(addStep) {
    const s = addStep("clear", "Removing the garden's own pictures");
    const shots = (await readdir(join(out, "shots")).catch(() => [])).filter((f) => /^(?:live|sketch)-/.test(f));
    await Promise.all(shots.map((f) => rm(join(out, "shots", f), { force: true })));
    await rm(join(out, PICTURES_FILE), { force: true });
    s.done(`${shots.filter((f) => !f.endsWith(".parts.json")).length} pictures and ${PICTURES_FILE}`);
  }
  async function clearHistory() {
    let files = 0, bytes = 0;
    await clearHistoryWith(async () => {
      for (const dir of HISTORY.map((name) => join(out, name))) {
        const held = await measure(dir);
        files += held.files;
        bytes += held.bytes;
        await rm(dir, { recursive: true, force: true });
      }
    });
    return `Removed ${files} files, ${size(bytes)}.`;
  }

  // Answered once what was saved is gone; what follows grows on its own.
  // Each may give a line to show
  const resets = {
    all: () => garden.reset({ kind: "all", clean: clearOutput }).then(() => null, (error) => { failure ??= `Couldn't start from zero: ${error.message}`; return null; }),
    tree: () => garden.reset({ kind: "tree", clean: clearPictures }).then(() => null, () => null),
    history: clearHistory,
    auth: async () => {
      const n = await garden.signedOut(forgetSignins);
      return `${n ? `Forgot ${n} sign-in${n === 1 ? "" : "s"}` : "No sign-in was saved"}. Trying again from none.`;
    },
  };
  async function act(action) {
    if (busy) return { status: 409, body: { ok: false, message: `Still busy: resetting ${busy}.` } };
    const refused = action === "auth" ? null : removable(out, outRoot);
    if (refused) return { status: 400, body: { ok: false, message: refused } };
    busy = action;
    failure = null;
    try {
      const message = await resets[action]();
      return failure ? { status: 500, body: { ok: false, message: failure } } : { status: 200, body: { ok: true, ...(message ? { message } : {}) } };
    } finally { busy = null; }
  }

  // A request to /vibegarden/dev/<action>: { status, body } as JSON
  async function respond({ method, action, header }) {
    if (header(DEV_HEADER) !== token) return { status: 403, body: { ok: false, message: "This page's token is missing: reload it." } };
    if (action === "state" && (method === "GET" || method === "HEAD")) return { status: 200, body: { output: await outputState(out), busy } };
    if (action === "work" && (method === "GET" || method === "HEAD")) return { status: 200, body: work() };
    if (action === "app" && (method === "GET" || method === "HEAD")) return { status: 200, body: await app() };
    if (method !== "POST" || !Object.hasOwn(resets, action)) return { status: 405, body: { ok: false, message: "Not an action." } };
    return act(action);
  }

  return { token, respond };
}

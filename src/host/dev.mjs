// Working on Vibegarden itself: VIBEGARDEN_DEV=1, set by `npm run lab`.
// Off everywhere else, and never in a builder's preview.
//
// A fingerprint of the viewer's code goes into every live page and every
// snapshot. A page drawn from older code (a viewer file was saved, or the
// lab restarted the host after an engine edit) keeps its place and reloads
// itself (src/viewer/live.js). The viewer is read from disk on every page
// request (src/render.mjs), so the reload shows the edit; engine modules
// are imported once, which is why the lab restarts the process for those.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, watch } from "node:fs";

const SRC = new URL("../", import.meta.url);
const VIEWER = new URL("viewer/", SRC);
// Inlined into the page by render.mjs, so they are the viewer's code too
const SHARED = ["render.mjs", "tests/plain.mjs", "tests/rubric.mjs", "prompts.mjs", "notes.mjs"];

export const devMode = (env = process.env) => env.VIBEGARDEN_DEV === "1";

// The Dev panel (src/host/dev-tools.mjs) is a second switch, off by default,
// the lab included: VIBEGARDEN_DEVTOOLS=1, and only while this code runs from
// a checkout of the repository. A published package carries no .git, so an
// installed Vibegarden never offers it, whatever its environment says
const CHECKOUT = new URL("../../.git", import.meta.url);
export const devToolsOn = (env = process.env, checkout = existsSync(CHECKOUT)) => env.VIBEGARDEN_DEVTOOLS === "1" && checkout;

function viewerFingerprint() {
  const hash = createHash("sha256");
  const files = readdirSync(VIEWER, { withFileTypes: true }).filter((d) => d.isFile()).map((d) => d.name).sort();
  for (const name of files) hash.update(`${name}\0`).update(readFileSync(new URL(name, VIEWER)));
  for (const file of SHARED) hash.update(`${file}\0`).update(readFileSync(new URL(file, SRC)));
  return hash.digest("hex").slice(0, 12);
}

// Calls onChange(id) when a save changes the fingerprint. Editors write in
// bursts (a temp file, a rename): one look after they settle
export function watchViewer(onChange, settleMs = 80) {
  let id = viewerFingerprint(), timer = null;
  const watcher = watch(VIEWER, () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      let now;
      try { now = viewerFingerprint(); } catch { return; } // mid-save: the next event looks again
      if (now !== id) { id = now; onChange(id); }
    }, settleMs);
  });
  watcher.on("error", () => {});
  return { get id() { return id; }, close() { clearTimeout(timer); watcher.close(); } };
}

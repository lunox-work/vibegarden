// Reading recorded changes (<out>/pairs/<id>/pair.json) without the rest of
// Vibegarden: the live hosts' status file and the Claude Code hook both use
// it, and the hook runs before every file edit, so this imports node: only
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

// A change's id, as `vibegarden before` makes it: nothing that leaves pairs/
export const CHANGE_ID = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;

// Every change with a before side, newest first. A pair.json that can't be
// read, or a folder that isn't a change's, is skipped: never an error
export async function readPairs(out) {
  const root = join(out, "pairs");
  const ids = (await readdir(root).catch(() => [])).filter((name) => CHANGE_ID.test(name));
  const pairs = [];
  for (const id of ids) {
    try {
      const pair = JSON.parse(await readFile(join(root, id, "pair.json"), "utf8"));
      if (pair?.id === id && pair.before) pairs.push(pair);
    } catch {}
  }
  return pairs.sort((a, b) => String(b.createdAt ?? "").localeCompare(String(a.createdAt ?? "")));
}

// A side being recorded now: `vibegarden before` and `after` write this
// marker while the test runs, for the bubble to say so. Its name fails
// CHANGE_ID, so it is never read as a change
export const RECORDING_FILE = ".recording.json";
const RECORDING_MS = 2 * 60000;
const alive = (pid) => {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (error) { return error.code === "EPERM"; }
};
// { id, name, side } while a recording is under way, else null: a marker
// older than two minutes, or whose process is gone, was left by one that
// was killed
export async function readRecording(out, now = Date.now()) {
  try {
    const mark = JSON.parse(await readFile(join(out, "pairs", RECORDING_FILE), "utf8"));
    const at = Date.parse(mark?.at ?? "");
    if (!Number.isFinite(at) || now - at > RECORDING_MS || now < at - RECORDING_MS || !alive(mark.pid)) return null;
    if (!["before", "after"].includes(mark.side) || typeof mark.name !== "string" || typeof mark.id !== "string") return null;
    return { id: mark.id, name: mark.name, side: mark.side };
  } catch { return null; }
}

// Open: begun, not finished
export const isOpen = (pair) => !!pair.before && !pair.after;

// Last time's way first. The way that last opened each user's pages is kept
// beside the sign-in log, in <out>/signin/ways.json (file 0600, folder 0700),
// never in the app's folder or its .vibegarden. The next pass tries it
// first, ahead of the usual order, and only the order changes: a way is
// judged as it always is, and one that no longer opens every page it is
// asked about is forgotten and the usual order is walked from the start.
//
// The garden walks an order of its own only for a demo login's ways
// (waysOf in src/demo/open.mjs). A real sign-in has none to change: a saved
// one is used whenever there is one, and is itself the copy of the way that
// got in; this browser's waits for the garden's page or the bubble to hand
// it over, and the window for the person.
// Spec: docs/specs/2026-12-18-sign-in-that-holds-design.md (E7)
import { chmod, mkdir, readFile, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { writeWhole } from "./util.mjs";

export const LAST_WAYS = join("signin", "ways.json");
const NAME = /^[a-z][a-z -]{0,30}$/;
export const NO_LAST_WAYS = Object.freeze({ first: async () => null, known: () => null, learn() {}, forget() {}, clear: async () => {}, settled: Promise.resolve() });

// Which ways open a user's pages: each tried in turn until one opens every
// page it is asked about. try(way) gives { good, full }, or null once
// stopped (then so does this). The remembered way alone first: if it opens
// them all, that is the answer (remembered "kept"); if not, it is forgotten
// (remembered "failed") and the usual order is walked from its start, as
// if nothing had been remembered (try caches each way's answer, so asking
// again costs nothing). tally: [{ way, good }] in the order tried
export async function probeWays(all, remembered, tryWay) {
  const walk = async (list) => {
    const tally = [];
    for (const way of list) {
      const got = await tryWay(way);
      if (!got) return null;
      tally.push({ way, good: got.good });
      if (got.full) return { tally, full: true };
    }
    return { tally, full: false };
  };
  const first = all.find((way) => way.name === remembered) ?? null;
  if (first) {
    const got = await walk([first]);
    if (!got) return null;
    if (got.full) return { tally: got.tally, remembered: "kept" };
  }
  const got = await walk(all);
  return got && { tally: got.tally, remembered: first ? "failed" : null };
}

// The file: { <who>: <way> }. first(who) reads it each time (it is small,
// and read once a pass); learn and forget write it whole, only when it
// changes, each in its turn and none waited for: a file that can't be
// written loses the change, and the garden goes on
export function lastWays(file) {
  let queue = Promise.resolve(), latest = {};
  const read = async () => (latest = await kept());
  const kept = () => readFile(file, "utf8").then((text) => {
    const kept = JSON.parse(text), ok = {};
    if (kept && typeof kept === "object" && !Array.isArray(kept)) for (const [who, way] of Object.entries(kept)) if (typeof way === "string" && NAME.test(way)) ok[who] = way;
    return ok;
  }, () => ({}));
  const change = (how) => (queue = queue.then(async () => {
    const was = await read(), next = how({ ...was });
    if (JSON.stringify(next) === JSON.stringify(was)) return;
    await mkdir(dirname(file), { recursive: true, mode: 0o700 });
    await chmod(dirname(file), 0o700).catch(() => {});
    await writeWhole(file, JSON.stringify(next), { mode: 0o600 });
    latest = next;
  }).catch(() => {}));
  return {
    first: async (who) => { await queue; return (await read())[who] ?? null; },
    learn: (who, way) => { if (NAME.test(way ?? "")) change((all) => ({ ...all, [who]: way })); },
    forget: (who) => change((all) => { delete all[who]; return all; }),
    // As last read, for what can't wait
    known: (who) => latest[who] ?? null,
    // Every one forgotten, with the sign-ins (the Dev panel's auth)
    clear: () => (queue = queue.then(() => rm(file, { force: true })).then(() => { latest = {}; }).catch(() => {})),
    get settled() { return queue; },
  };
}

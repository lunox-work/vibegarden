// The before and after of what a coding agent just changed, as files, for its
// chat: what `vibegarden shots` asks for (src/shots.mjs).
//
//   POST /vibegarden/shots   { session }: Claude Code's id for it, or null
//
// Only for a program that can write to the output folder (proves in
// src/shots-files.mjs), never for a page: a request with an Origin is
// refused. Never in a builder's preview. The pictures are those of the kept
// comparison (visual.pictured), drawn once more; a page is opened here only
// where nothing is compared ahead. One that shows a difference only with the
// person's own sign-in is counted and never written.
// Spec: docs/specs/2026-12-30-shots-in-chat-design.md
import { readArchive } from "../archive.mjs";
import { SHOTS_HEADER, proves, sweepShots, writeShots } from "../shots-files.mjs";
import { title } from "../graph.mjs";
import { pageNodes } from "../pages.mjs";

export const SHOTS_MAX = 4 * 1024;
export const MOST = 3;
// How long an ask waits for the comparison
export const SHOTS_MS = 20_000;
const LOOK_MS = 250;

// The change an ask is about: that of the session's last prompt, as the list
// has it with files. Else what isn't committed yet, where an edit through the
// shell stands until the turn ends, else the commit made since the prompt
export function changeOf(changes, prompt) {
  const own = prompt && changes.find((c) => c.id === `prompt:${prompt.id}` && c.recipe);
  if (own) return own;
  const working = changes.find((c) => c.kind === "working" && c.recipe);
  if (working) return working;
  const since = prompt ? Date.parse(prompt.at) : NaN;
  return changes.find((c) => c.kind === "commit" && c.recipe && Date.parse(c.at) >= since) ?? null;
}

export function createShots({ out, garden, visual, waitMs = SHOTS_MS, lookMs = LOOK_MS, archive = readArchive }) {
  const pause = (ms) => new Promise((done) => { setTimeout(done, ms); });
  const within = (work, ms) => Promise.race([work, pause(Math.max(0, ms)).then(() => null)]);
  const promptOf = async (session) => (session ? (await archive(garden.historyDir).catch(() => [])).find((s) => s.session === session)?.prompts?.at(-1) ?? null : null);

  async function shots(session) {
    const until = Date.now() + waitMs, left = () => until - Date.now();
    // The history read now, with the last edit in it: an older list has an
    // older pair
    if (!garden.graph || !await within(garden.historyNow().then((h) => h ?? {}), left())) return { state: "waiting" };
    const prompt = await promptOf(session), list = garden.historySoFar?.();
    const entry = list?.full ? changeOf(list.changes, prompt) : null;
    if (!list?.full) return { state: "waiting" };
    if (!entry) return { state: "nothing" };
    let found = null, opening = null;
    const tried = new Set();
    for (;;) {
      const now = await within(visual.pictured(entry, garden.graph), left());
      if (now) found = now;
      if (!found || found.done || found.pages.length >= MOST) break;
      // Nothing is compared ahead here: the first few are opened as a click does
      if (visual.comparisons?.asOpened && !opening) {
        const next = tried.size < MOST * 2 ? found.need.find((one) => !tried.has(`${one.role} ${one.path}`)) : null;
        if (!next) break;
        tried.add(`${next.role} ${next.path}`);
        opening = visual.compare({ header: visual.token, search: new URLSearchParams({ id: entry.id, ...next }), graph: garden.graph }).catch(() => {}).finally(() => { opening = null; });
      }
      if (left() <= 0) break;
      await pause(Math.min(lookMs, Math.max(1, left())));
    }
    if (!found) return { state: "waiting" };
    const chosen = found.pages.slice(0, MOST), pngs = chosen.length ? await visual.pngsOf(chosen.flatMap((page) => page.sides.filter(Boolean))) : [];
    const labels = new Map(pageNodes(garden.graph).map((n) => [n.path, n.label]));
    const pages = [];
    for (const { sides, path, kind, as, samples } of chosen) {
      const [before, after] = sides.map((side) => (side ? pngs.shift() : null));
      // Its kept page went meanwhile
      if (sides.some((side, i) => side && ![before, after][i])) continue;
      pages.push({ path, label: labels.get(path) ?? title(path), kind, demo: as === "demo", samples, before, after });
    }
    const written = pages.length ? await writeShots(out, entry.id, pages) : [];
    const whole = found.done || (visual.comparisons?.asOpened && !found.need.length);
    return {
      state: written.length ? "ready" : found.own ? "own" : !whole ? "waiting" : found.why ? "shut" : "same",
      pages: written, more: found.pages.length - chosen.length, own: found.own, whole: !!whole, working: entry.kind === "working", ...(found.why ? { why: found.why } : {}),
    };
  }

  // One at a time: each may start a browser
  let turn = Promise.resolve();
  async function respond({ method, header, text }) {
    if (method !== "POST") return { status: 405, body: { ok: false } };
    if (header("origin") || !await proves(out, header(SHOTS_HEADER))) return { status: 403, body: { ok: false } };
    let asked;
    try { asked = JSON.parse(text || "{}"); } catch { return { status: 400, body: { ok: false } }; }
    const session = typeof asked?.session === "string" && /^[\w-]{1,80}$/.test(asked.session) ? asked.session : null;
    // The settings' say, looked at each time: they may have changed since
    if (garden.state?.settings?.shots === false) return { status: 200, body: { ok: true, state: "off" } };
    const mine = turn.then(() => shots(session));
    turn = mine.catch(() => {});
    const body = await mine;
    sweepShots(out).catch(() => {});
    return { status: 200, body: { ok: true, ...body } };
  }
  return { respond };
}

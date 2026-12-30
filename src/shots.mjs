// `vibegarden shots`: run by a coding agent once it has changed a page, as the
// note init leaves asks (src/agent-instruction.mjs). It asks the app's running
// garden for the before and after (src/host/shots.mjs) and prints which files
// to show. It never prints a picture's data, which a terminal shows as text,
// never fails the agent's work (it always exits 0), and starts no garden.
// Spec: docs/specs/2026-12-30-shots-in-chat-design.md
import { existsSync } from "node:fs";
import { join } from "node:path";
import { SHOTS_HEADER, ask } from "./shots-files.mjs";
import { appLocation, outFor } from "./suite-paths.mjs";

// The garden waits 20 s for the comparison, then draws the pictures
const GIVE_UP_MS = 45_000, AGAIN_MS = 1500;
const NONE = "No garden is running, so there is no before and after.";
const SILENT = "The garden didn’t answer, so there is no before and after here.";
const WAITING = "The before and after isn’t ready yet. It will be in the garden.";
const HOW = "Show them to the person: send these files if you have a tool that does, else end your last reply with a link to each, as in [Home, before](/path/to/home-before.png). No need to open them.";

const many = (n) => `${n} page${n === 1 ? "" : "s"}`;
// What the garden answered, in words for the agent
export function wordsFor({ state, pages = [], more = 0, own = 0, whole = true, working = false, why = null }) {
  const signedIn = (n) => `${many(n)} ${n === 1 ? "was" : "were"} opened with the person’s sign-in, so ${n === 1 ? "its" : "their"} pictures stay in the garden.`;
  if (state === "off") return "The app’s settings turn this off, so there is no before and after to show.";
  if (state === "nothing" || state === "same") return "No page looks different.";
  if (state === "own") return signedIn(own);
  if (state === "shut") return `There is no before and after: ${why}`;
  if (state !== "ready" || !pages.length) return WAITING;
  const lines = [`Before and after of ${many(pages.length)}${working ? ", of everything not committed yet" : ""}:`];
  for (const { label, kind, demo, samples, before, after } of pages) {
    const notes = [kind === "new" ? "new page" : kind === "gone" ? "removed page" : null, demo ? "opened with a demo login" : null, samples ? "with sample data" : null].filter(Boolean);
    lines.push(`  ${label}${notes.length ? ` (${notes.join(", ")})` : ""}`, ...[before && `    before: ${before}`, after && `    after:  ${after}`].filter(Boolean));
  }
  if (more) lines.push(`And ${more} more in the garden.`);
  else if (!whole) lines.push("Other pages may follow in the garden.");
  if (own) lines.push(signedIn(own));
  return [...lines, HOW].join("\n");
}

// Where the garden answers: the place the hook kept is asked first. Where one
// has answered before and none does now, once more: a busy machine is slow to
// say which servers it runs
async function gardenOf({ repo, app, dir, find }) {
  find ??= (await import("./garden-address.mjs")).gardenAddress;
  const { turnsIn } = await import("./turn-start.mjs"), kept = join(turnsIn(repo, app), "garden"), ask = () => find({ repo, app, dir, kept });
  const { origin } = await ask();
  if (origin || !existsSync(kept)) return origin;
  await new Promise((done) => { setTimeout(done, AGAIN_MS); });
  return (await ask()).origin;
}

// find: where this app's garden answers; out: the garden's output folder
export async function shotsFor({ dir = process.cwd(), session = process.env.CLAUDE_CODE_SESSION_ID ?? null, find = null, out = null, giveUpMs = GIVE_UP_MS } = {}) {
  let asked = null, origin = null;
  try {
    const { repo, app } = await appLocation(dir);
    origin = await gardenOf({ repo, app, dir, find });
    if (!origin) return NONE;
    // What the shell changed is known to the history only once it is kept
    await import("./turn-end.mjs").then(({ turnSoFar }) => turnSoFar({ dir, app, session })).catch(() => {});
    asked = await ask(out ?? await outFor(dir));
    const answer = await fetch(`${origin}/vibegarden/shots`, { method: "POST", headers: { "content-type": "application/json", [SHOTS_HEADER]: asked.header }, body: JSON.stringify({ session }), signal: AbortSignal.timeout(giveUpMs) });
    // A garden of an older version, or one that keeps its files elsewhere (--out)
    if (!answer.ok) return "The garden that is running can’t give a before and after here.";
    return wordsFor(await answer.json());
  } catch (error) {
    return error?.name === "TimeoutError" ? WAITING : origin ? SILENT : NONE;
  } finally { await asked?.forget(); }
}

export async function shots(argv = []) {
  if (argv.includes("--help") || argv.includes("-h")) { console.log("vibegarden shots\n\nFor your coding agent: the before and after of the pages it just changed, as files it can show you. Needs your dev server running with the garden in it."); return; }
  console.log(await shotsFor());
}

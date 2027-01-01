// One pull request shown: its check started, its app run, its comment written
// or brought up to date, and its check finished.
// Spec: docs/specs/2027-01-01-github-app-design.md
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { launchBrowser } from "../src/browser.mjs";
import { drawPairs } from "../scripts/showcase/pair.mjs";
import { runTake } from "../scripts/showcase/run.mjs";
import { readTaken } from "../scripts/showcase/source.mjs";
import { NAME, checkOf, commentOn } from "./say.mjs";

export const LONGEST = 15 * 60_000;
const LOOKS = 60_000;

// What a run left, as say.mjs words it
export function foundIn(taken) {
  if (taken.seen.length) return { kind: "pages", pages: taken.seen[0].pages, differ: taken.seen[0].differ };
  return taken.failed.length ? { kind: "failed", why: taken.failed[0].why } : { kind: taken.looked ? "same" : "untouched" };
}

// The app run at both versions, always in a container whoever wrote it, and
// its pictures drawn here: { found, pictures: [[name, bytes]] }
export async function look({ repo: full, pull }, { signal, onLine }) {
  const root = await mkdtemp(join(tmpdir(), "vibegarden-app-")), to = join(root, "to"), [owner, repo] = full.split("/");
  try {
    await mkdir(to);
    let taken;
    try {
      await runTake({ source: { owner, repo, pr: pull.number }, pull: { title: pull.title, base: pull.base.ref }, to, work: join(root, "work"), app: null, want: 1 }, { contained: true, signal, onLine });
    } catch (error) {
      if (signal.aborted || /^(?:Docker isn't running|The browser image)/.test(error.message)) throw error;
      return { found: { kind: "failed", why: error.message }, pictures: [] };
    }
    const found = foundIn(taken = await readTaken(to));
    if (found.kind !== "pages") return { found, pictures: [] };
    const browser = await launchBrowser({ installs: false });
    try { return { found, pictures: await Promise.all((await drawPairs(browser, found.pages, to)).map(async (name) => [name, await readFile(join(to, name))])) }; } finally { await browser.close(); }
  } finally { await rm(root, { recursive: true, force: true }); }
}

// ask: GitHub, as the app in this repository. app: its id, by which its own
// comment and check are known. keep(job, name, bytes) → where the picture is
export async function show(ask, job, { app, keep, look: looked = look, longest = LONGEST, looks = LOOKS, onLine = () => {} }) {
  const at = `repos/${job.repo}`, output = (found) => { const { title, summary, conclusion } = checkOf(found); return { status: "completed", conclusion, output: { title, summary } }; };
  // One left unfinished by a run that was cut short is finished now
  const check = (await checksOf(ask, job, app)).find((c) => c.status !== "completed") ?? await ask(`${at}/check-runs`, { method: "POST", body: { name: NAME, head_sha: job.head, status: "in_progress" } });
  const finish = (found) => ask(`${at}/check-runs/${check.id}`, { method: "PATCH", body: output(found) }).then(() => found.kind);
  if (job.private || job.full) return finish({ kind: job.private ? "private" : "full" });
  const now = () => ask(`${at}/pulls/${job.pr}`), gone = (pull) => pull.state !== "open" || pull.head.sha !== job.head, pull = await now();
  if (gone(pull)) return finish({ kind: "newer" });
  const stop = new AbortController(), late = setTimeout(() => stop.abort("late"), longest), watch = setInterval(() => now().then((p) => { if (gone(p)) stop.abort("newer"); }, () => {}), looks);
  let found, pictures = [];
  try { ({ found, pictures } = await looked({ ...job, pull: { number: job.pr, title: pull.title, base: pull.base } }, { signal: stop.signal, onLine })); } catch (error) {
    if (!stop.signal.aborted) { await finish({ kind: "ours" }).catch(() => {}); throw error; }
    found = { kind: stop.signal.reason };
  } finally { clearTimeout(late); clearInterval(watch); }
  if (gone(await now())) return finish({ kind: "newer" });
  const earlier = (await ask.all(`${at}/issues/${job.pr}/comments`)).find((c) => c.performed_via_github_app?.id === app);
  const places = [];
  for (const [name, bytes] of pictures) places.push(await keep(job, name, bytes));
  const body = commentOn(found, job.head, { earlier: !!earlier, pictures: places });
  if (body) await (earlier ? ask(`${at}/issues/comments/${earlier.id}`, { method: "PATCH", body: { body } }) : ask(`${at}/issues/${job.pr}/comments`, { method: "POST", body: { body } }));
  return finish(found);
}
export const checksOf = (ask, job, app) => ask.all(`repos/${job.repo}/commits/${job.head}/check-runs?app_id=${app}`, "check_runs");

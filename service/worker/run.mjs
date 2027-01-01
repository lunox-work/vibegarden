// One pull request opened before and after, on a machine that is made for it
// and deleted after: takes its job from JOB and sends one file back with the
// form in it. It has no key of ours, and nothing else to lose.
// Spec: docs/specs/2027-01-01-github-app-design.md
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { launchBrowser } from "../../src/browser.mjs";
import { drawPairs } from "../../scripts/showcase/pair.mjs";
import { runTake } from "../../scripts/showcase/run.mjs";
import { again, readTaken } from "../../scripts/showcase/source.mjs";

export const LONGEST = 15 * 60_000;
export function foundIn(taken) {
  if (taken.seen.length) return { kind: "pages", pages: taken.seen[0].pages.map(({ path, kind, lines, opened }) => ({ path, kind, opened, lines: lines.map(({ text }) => ({ text })) })), differ: taken.seen[0].differ };
  return taken.failed.length ? { kind: "failed", why: String(taken.failed[0].why) } : { kind: taken.looked ? "same" : "untouched" };
}
// { found, pictures }, as result.mjs takes it
export async function look({ source, pull }, { take = runTake, longest = LONGEST } = {}) {
  const root = await mkdtemp(join(tmpdir(), "vibegarden-app-")), to = join(root, "to"), signal = AbortSignal.timeout(longest);
  try {
    await mkdir(to);
    try { await take({ source, pull, to, work: join(root, "work"), app: null, want: 1 }, { contained: false, signal }); } catch (error) { return { found: signal.aborted ? { kind: "late" } : { kind: "failed", why: error.message }, pictures: [] }; }
    const taken = await readTaken(to), found = foundIn(taken);
    if (found.kind !== "pages") return { found, pictures: [] };
    const browser = await launchBrowser({ installs: false });
    try { return { found, pictures: await Promise.all((await drawPairs(browser, taken.seen[0].pages, to)).map((name) => readFile(join(to, name), "base64"))) }; } finally { await browser.close(); }
  } catch (error) { console.error(error); return { found: { kind: "ours" }, pictures: [] }; } finally { await rm(root, { recursive: true, force: true }); }
}
export async function send({ url, fields }, result) {
  await again(async () => {
    const form = new FormData();
    for (const [name, value] of Object.entries(fields)) form.append(name, value);
    form.append("file", new Blob([JSON.stringify(result)]), "result.json");
    const answer = await fetch(url, { method: "POST", body: form, signal: AbortSignal.timeout(120_000) });
    if (!answer.ok) throw new Error(`The result wasn't taken: ${answer.status} ${(await answer.text()).slice(0, 300)}`);
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { form, ...job } = JSON.parse(process.env.JOB);
  delete process.env.JOB;
  const result = await look(job);
  console.error(`${job.source.owner}/${job.source.repo}#${job.source.pr}: ${result.found.kind}${result.found.why ? `, ${result.found.why}` : ""}`);
  await send(form, result);
  process.exit(0);
}

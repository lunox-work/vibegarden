#!/usr/bin/env node
// The GitHub App, running: asks GitHub once a minute for open pull requests
// where it is installed, and shows each new commit's pages before and after.
// Nothing reaches it from outside, so it needs no address of its own.
//
//   npm run app                 until it is stopped
//   npm run app -- --once       one round, and ends when it is done
//
// Needs Docker, and the app's id and key as service/register.mjs leaves them.
// Spec: docs/specs/2027-01-01-github-app-design.md
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { createGitHub } from "./github.mjs";
import { createKeep } from "./pictures.mjs";
import { TRIES, createMemory, due, keyOf } from "./plan.mjs";
import { checksOf, show } from "./show.mjs";

export const CONFIG = join(homedir(), ".config", "vibegarden-app", "app.json"), EVERY = 60_000;

// One look at every repository, and one pull request after another shown.
// Returns what came of each
export async function round(github, memory, { app, shown = show, now = Date.now, log = () => {}, stopped = () => false, ...more }) {
  const asks = new Map(), open = [], told = [];
  for (const { id, suspended_at: off } of await github.app.all("app/installations")) {
    if (off) continue;
    const ask = github.at(id);
    // One repository that won't answer doesn't keep the others waiting
    for (const repo of await ask.all("installation/repositories", "repositories")) {
      if (repo.archived || !repo.open_issues_count) continue;
      try { open.push(...await ask.all(`repos/${repo.full_name}/pulls?state=open`)); asks.set(repo.full_name, ask); } catch (error) { log(`${repo.full_name}: ${error.message}`); }
    }
  }
  for (const job of due(open, memory, now())) {
    if (stopped()) break;
    const ask = asks.get(job.repo), key = keyOf(job.repo, job.pr), mark = `${key}@${job.head}`;
    if (!ask) continue;
    try {
      // Shown before this was started
      if (!memory.done.has(key)) {
        const last = (await checksOf(ask, job, app)).find((c) => c.status === "completed");
        if (last && last.output?.title !== "Resumes tomorrow") { memory.done.set(key, { head: job.head }); continue; }
      }
      if (!job.full && !job.private) memory.runs.push({ repo: job.repo, at: now() });
      log(`${key} at ${job.head.slice(0, 7)}`);
      const kind = await shown(ask, job, { app, onLine: (line) => log(`  ${line}`), ...more });
      memory.done.set(key, { head: job.head, full: job.full });
      told.push({ key, kind });
      log(`${key}: ${kind}`);
    } catch (error) {
      const tries = (memory.failed.get(mark) ?? 0) + 1;
      memory.failed.set(mark, tries);
      if (tries >= TRIES) memory.done.set(key, { head: job.head });
      told.push({ key, kind: "error" });
      log(`${key}: ${error.message}${tries < TRIES ? ", and is tried once more" : ""}`);
    }
  }
  return told;
}

async function main() {
  const file = process.env.VIBEGARDEN_APP ?? CONFIG, config = await readFile(file, "utf8").then(JSON.parse).catch(() => { throw new Error(`No app is registered: run node service/register.mjs first (it writes ${file})`); });
  const github = createGitHub(config), memory = createMemory(), keep = await createKeep(config.pictures), once = process.argv.includes("--once"), log = (line) => console.log(`${new Date().toISOString().slice(11, 19)}  ${line}`);
  const me = await github.app("app");
  log(`${me.slug}, asking every minute`);
  let stop = false, wake = () => {};
  for (const name of ["SIGINT", "SIGTERM"]) process.once(name, () => { stop = true; wake(); log("stopping when this one is done"); });
  // A commit has to rest before it is shown, so one round alone would show none
  do {
    // Without it every pull request would be told that we couldn't finish
    if (await promisify(execFile)("docker", ["info"]).then(() => true, () => false)) await round(github, memory, { app: me.id, keep, log, stopped: () => stop }).catch((error) => log(error.message));
    else log("Docker isn't running, so nothing is shown until it is");
    if (once && ![...memory.seen.keys()].some((mark) => !memory.done.has(mark.split("@")[0]))) break;
    if (!stop) await new Promise((done) => { wake = done; setTimeout(done, EVERY); });
  } while (!stop);
  process.exit(0);
}
if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch((error) => { console.error(error.message); process.exitCode = 1; });

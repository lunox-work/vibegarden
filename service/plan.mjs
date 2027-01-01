// Which pull requests to show next, from those that are open and what was done
// before. No I/O.
// Spec: docs/specs/2027-01-01-github-app-design.md
export const A_DAY = 30, SETTLES = 30_000, TRIES = 2;
const DAY = 24 * 60 * 60_000;
export const keyOf = (repo, pr) => `${repo}#${pr}`;

// What is known between rounds. GitHub itself says what was shown before this
// started (serve.mjs), so none of it is kept in a file
export const createMemory = () => ({ done: new Map(), runs: [], seen: new Map(), failed: new Map() });
const spent = (memory, repo, now) => memory.runs.filter((run) => run.repo === repo && now - run.at < DAY).length >= A_DAY;

// open: pull requests as GitHub lists them. → [{ repo, pr, head, full }], the
// longest wait first. full: its repository has had its runs of the day, which
// is said once, and it is shown when there is room again
export function due(open, memory, now = Date.now()) {
  const jobs = [], live = new Set();
  for (const pull of open) {
    const repo = pull.base.repo.full_name, head = pull.head.sha, key = keyOf(repo, pull.number), mark = `${key}@${head}`;
    live.add(mark);
    if (pull.draft || pull.user?.type === "Bot") continue;
    if (!memory.seen.has(mark)) memory.seen.set(mark, now);
    const done = memory.done.get(key), full = !pull.base.repo.private && spent(memory, repo, now);
    if (done?.head === head && (!done.full || full)) continue;
    // Several pushes in a row are one run
    if (now - memory.seen.get(mark) < SETTLES) continue;
    jobs.push({ repo, pr: pull.number, head, full, private: !!pull.base.repo.private, since: memory.seen.get(mark) });
  }
  for (const mark of memory.seen.keys()) if (!live.has(mark)) { memory.seen.delete(mark); memory.failed.delete(mark); }
  memory.runs = memory.runs.filter((run) => now - run.at < DAY);
  return jobs.sort((a, b) => a.since - b.since);
}

// One page's history: the commit that created it, and every prompt and commit
// that changed it since, oldest first. The app's history (changes.mjs) follows
// the main line, where a merge is one step; here a merge is the commits in it,
// and a file keeps what it was before it was renamed. Read from git once for
// every page, the first time one is asked for.
// Spec: docs/specs/2026-12-16-page-history-design.md
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { inRepo } from "./app-paths.mjs";
import { changesForGraph, commitEntry, meaningIn, rulesOf } from "./changes.mjs";
import { originOf, whoMade } from "./last-change.mjs";
import { beforeMove, isTaken } from "./routes/packages.mjs";

const exec = promisify(execFile);
const GIT = ["-c", "core.quotePath=false", "--no-optional-locks"];
const MAX_COMMITS = 5000;

// Every commit that isn't a merge, newest first, no parent before its
// children: the files it changed, with their names before and after.
// whole: whether this is all there is, back to the first
async function walk(repo) {
  const [{ stdout }, { stdout: shallow }] = await Promise.all([
    exec("git", [...GIT, "-C", repo, "log", "--date-order", "--no-merges", "--relative", "-M", "--raw", "--numstat", `-n${MAX_COMMITS}`,
      "--format=%x1e%H%x1f%ct%x1f%an%x1f%ae%x1f%B%x1d", "HEAD"], { maxBuffer: 512 * 1024 * 1024 }),
    exec("git", [...GIT, "-C", repo, "rev-parse", "--is-shallow-repository"]),
  ]);
  const commits = [];
  let count = 0;
  for (const record of stdout.split("\x1e")) {
    const end = record.indexOf("\x1d");
    if (end < 0) continue;
    count++;
    const [sha, ct, author, email, body = ""] = record.slice(0, end).split("\x1f");
    const names = [], lines = [];
    for (const line of record.slice(end + 1).split("\n")) {
      const raw = line.match(/^:\d+ \d+ \S+ \S+ ([A-Z])\d*\t([^\t]+)(?:\t(.+))?$/);
      if (raw) { names.push({ status: raw[1], path: raw[3] ?? raw[2], ...(raw[3] ? { was: raw[2] } : {}) }); continue; }
      const counted = line.match(/^(\d+|-)\t(\d+|-)\t/);
      if (counted) lines.push(counted.slice(1).map((n) => (n === "-" ? 0 : Number(n))));
    }
    if (!names.length) continue;
    // git lists the two in the same order
    const files = names.map((file, i) => ({ ...file, added: lines[i]?.[0] ?? 0, removed: lines[i]?.[1] ?? 0 }));
    commits.push({ sha, at: Number(ct) * 1000, subject: body.split("\n")[0].trim(), by: whoMade({ author, email, body }), files });
  }
  return { commits, whole: shallow.trim() === "false" && count < MAX_COMMITS };
}

// repo: the folder git is read in; scan: scanRepository's for it, whose pages'
// files are named from the app's own folder; history: buildChanges'.
// Returns { entries, pages }: the changes the app's history doesn't have by
// id, each as it has its own, and for each page its changes' ids, oldest first,
// and whether the first is the one that created it
export async function buildPageHistories({ repo, scan, history, walked = () => walk(repo) }) {
  const none = { entries: new Map(), pages: new Map() };
  const rules = await rulesOf(scan);
  if (!rules) return none;
  const listed = new Map((history?.changes ?? []).map((c) => [c.id, c]));
  // Outside git there are no changes, and nothing to read
  if (!listed.size) return none;
  const [{ commits, whole }, remote] = await Promise.all([walked(), originOf(repo)]);

  // What prompts made: for each step of the main line, its files by when the
  // first prompt that landed them was typed. A step that is a merge stands for
  // the commits in it
  const prompted = new Map();
  for (const c of listed.values()) for (const sha of c.kind === "prompt" ? c.landed ?? [] : []) {
    const files = prompted.get(sha) ?? prompted.set(sha, new Map()).get(sha);
    for (const f of c.files) files.set(f.path, Math.min(files.get(f.path) ?? Infinity, Date.parse(c.at)));
  }
  const mergeOf = new Map();
  for (const c of listed.values()) for (const sha of c.commits ?? []) mergeOf.set(sha, c);

  const entries = new Map(), order = new Map(), touched = new Map(), added = new Map();
  // A file's name now, for each it had before
  const named = new Map(), now = (path) => named.get(path) ?? path;
  commits.forEach((commit, i) => {
    const { sha, at } = commit, id = `commit:${sha}`, known = listed.get(id), merge = mergeOf.get(sha);
    order.set(id, i);
    for (const f of commit.files) {
      if (f.was && !named.has(f.was)) named.set(f.was, now(f.path));
      // The oldest wins: a file taken out and put back was made the first time
      if (f.status === "A") added.set(now(f.path), commit);
    }
    const byPrompt = prompted.get(sha) ?? (merge && prompted.get(merge.id.slice("commit:".length)));
    const files = known ? commit.files.filter((f) => known.files.some((k) => k.path === f.path || k.path === f.was))
      : commit.files.filter((f) => !(byPrompt?.get(f.path) <= at + 1000));
    if (!files.length) return;
    const shown = files.map(({ path, added: plus, removed }) => ({ path: now(path), added: plus, removed })).filter((f) => isTaken(scan, f.path) || beforeMove(scan, f.path));
    const meaning = meaningIn(scan, shown.map((f) => f.path), rules);
    const paths = Object.keys(meaning.byPage);
    if (!paths.length) return;
    touched.set(id, new Set(paths));
    if (known && paths.every((path) => Object.hasOwn(known.byPage ?? {}, path))) return;
    entries.set(id, known ? { ...known, files: shown, pages: meaning.pages, pagesBehind: meaning.pagesBehind, byPage: { ...meaning.byPage, ...known.byPage } }
      : commitEntry({ sha, at, subject: commit.subject, by: commit.by, files: shown, meaning, remote }));
  });

  const entryOf = (id) => entries.get(id) ?? listed.get(id);
  // Oldest first. Commits of the same second in git's order
  const sorted = [...new Set([...listed.keys(), ...entries.keys()])].map(entryOf)
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || (order.get(b.id) ?? -1) - (order.get(a.id) ?? -1) || (a.id < b.id ? -1 : 1));
  const pages = new Map();
  for (const [path, { own }] of rules.owned.reach) {
    const on = sorted.filter((c) => Object.hasOwn(c.byPage ?? {}, path)
      // A merge says no more than the commits in it
      && !c.commits?.some((sha) => touched.get(`commit:${sha}`)?.has(path)));
    const file = own[0], made = file && added.get(inRepo(scan.app, file));
    // The change that made the page's own file: its commit, or the first
    // prompt that wrote it, landed there or not committed yet
    const makes = (c) => c.byPage[path].files?.includes(file);
    const first = !file ? -1 : made
      ? on.findIndex((c) => c.id === `commit:${made.sha}` || (c.kind === "prompt" && makes(c) && Date.parse(c.at) <= made.at + 1000))
      : on.findIndex((c) => (c.kind === "prompt" || c.kind === "working") && c.uncommitted && makes(c));
    const since = first < 0 ? on : on.slice(first);
    if (since.length) pages.set(path, { file, ids: since.map((c) => c.id), created: first >= 0 && (!made || whole) });
  }
  return { entries, pages };
}

// What the viewer needs of a change: of one page's, its own share
function slim({ shared, parts, commits, byPage, files, ...c }, path = null) {
  if (path === null) return { ...c, files, byPage };
  const on = byPage[path].files ?? [];
  return { ...c, files: files.filter((f) => on.some((file) => f.path === file || f.path.endsWith(`/${file}`))), byPage: { [path]: byPage[path] } };
}

// One page's, oldest first: { file, created, changes }, file its own
export function pageHistoryFor(path, { entries, pages }, listed) {
  const page = pages.get(path);
  if (!page) return { created: false, changes: [] };
  return { file: page.file, created: page.created, changes: changesForGraph({ changes: page.ids.map((id) => slim(entries.get(id) ?? listed.get(id), path)) }) };
}

// The host's: built for the history as it stands, once, whoever asks first
export function createPageHistories({ repo, history, scan }) {
  let of = null, built = null;
  // git's commits, until HEAD moves: a file saved changes the pages, not them
  let head = null, commits = null;
  const walked = async () => {
    const at = (await exec("git", [...GIT, "-C", repo, "rev-parse", "HEAD"])).stdout.trim();
    if (at !== head) [head, commits] = [at, walk(repo)];
    return commits;
  };
  async function read() {
    const held = await history(), now = scan();
    if (!held || !now) return null;
    if (of?.history !== held || of.scan !== now) {
      of = { history: held, scan: now };
      built = buildPageHistories({ repo, scan: now, history: held, walked }).then((all) => ({ ...all, listed: new Map(held.changes.map((c) => [c.id, c])) }));
      // One that failed is read again the next time it is asked for
      built.catch(() => { of = head = null; });
    }
    return built;
  }
  return {
    async page(path) {
      const all = await read().catch(() => null);
      return all ? pageHistoryFor(path, all, all.listed) : { created: false, changes: [] };
    },
    async entry(id) { return (await read().catch(() => null))?.entries.get(id) ?? null; },
    // Every change on one page's history, whole, oldest first
    async changesOf(path) {
      const all = await read().catch(() => null), page = all?.pages.get(path);
      return page ? page.ids.map((id) => all.entries.get(id) ?? all.listed.get(id)).filter(Boolean) : [];
    },
    // Every page's, for a saved file: ids, and the changes its graph lacks
    async all() {
      const all = await read().catch(() => null);
      if (!all?.pages.size) return null;
      return { changes: changesForGraph({ changes: [...all.entries.values()].map((c) => slim(c)) }), pages: Object.fromEntries([...all.pages].sort(([a], [b]) => (a < b ? -1 : 1))) };
    },
  };
}

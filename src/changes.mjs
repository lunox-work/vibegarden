// The app's history as a list of changes, each with its lines added and
// removed, its date, the prompts behind it and a label, built from git and
// Vibegarden's archive alone (src/archive.mjs), so building it again gives
// the same bytes. Design: docs/specs/2026-12-14-changes-design.md
//
// A change is a turn of the coding agent that edited the app, or a
// first-parent step of git that turns don't explain. A step is explained
// when every file it changed holds exactly what the last turn that landed
// it left there; then its turns stand for it. Otherwise the step is the
// change and takes its turns' prompts. A prompt whose turn edited nothing
// joins the change before it in its session (or, before the session's
// first, the one after); one that edited only through the shell joins the
// next unexplained step that changed a file its commands name.
import { execFile } from "node:child_process";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { whoMade } from "./last-change.mjs";
import { pageFiles } from "./last-change.mjs";
import { backendParts, pageParts } from "./behind.mjs";
import { blobHash, readArchive, readBlob, stableJson } from "./archive.mjs";

const exec = promisify(execFile);
const GIT = ["-c", "core.quotePath=false", "--no-optional-locks"];
const MAX_STEPS = 5000;
// A commit's time is in whole seconds
const SKEW_MS = 1000;
const SHORT_WORDS = 4, LABEL_MAX = 80;
export const CHANGES_VERSION = 1;
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// Subjects that say nothing about what changed
export const SAYS_NOTHING = /^(changes|preceding changes|work in progress|approve tool use|code edited in lovable code editor|update plan|save plan in lovable)$/i;

// A change's label from what it changed, when no words say it
export function labelOf({ subject = "", pages = [], parts = [], files = [] }) {
  if (subject && !SAYS_NOTHING.test(subject)) return subject;
  if (pages.length) return `Changed ${pages.slice(0, 3).join(", ")}${pages.length > 3 ? ` and ${pages.length - 3} more` : ""}`;
  if (parts.length) return `Changed ${parts.slice(0, 2).map((p) => `${p.kind} ${p.name}`).join(", ")}`;
  if (files.length) return `Changed ${files[0]}${files.length > 1 ? ` and ${files.length - 1} more` : ""}`;
  return "No files changed";
}

// A prompt's words as a label: its first sentence, a leading "ok," or
// "yes," dropped, cut on a word
const FILLER = /^(ok(ay)?|yes|yeah|yep|sure|great|cool|nice|perfect|alright)\b[\s,.!:;-]*/i;
export function promptLabel(text) {
  let s = String(text ?? "").trim().replace(FILLER, "").trim();
  s = s.split(/\n/)[0].trim();
  const end = s.search(/[.!?](\s|$)/);
  if (end >= 0) s = s.slice(0, end + 1).trim();
  s = s.replace(/[.]$/, "");
  if (s.length > LABEL_MAX) s = `${s.slice(0, LABEL_MAX).replace(/\s+\S*$/, "")}…`;
  return s ? s[0].toUpperCase() + s.slice(1) : "";
}
// A short reply ("continue", "ok to all", "lets start working") names no
// change of its own
const isShort = (text) => promptLabel(text).split(/\s+/).filter(Boolean).length < SHORT_WORDS;

// What a set of changed files means in pages and parts. owned: pageFiles'
// map; parts: backendParts; calls: pageParts
export function whatChanged(files, { owned, parts, calls }) {
  const changed = files instanceof Set ? files : new Set(files);
  const pages = [...owned].filter(([, own]) => own.some((f) => changed.has(f))).map(([path]) => path).sort(byText);
  const ownedFiles = new Set([...owned.values()].flat());
  const shared = [...owned.reached].filter((f) => changed.has(f) && !ownedFiles.has(f)).sort(byText);
  const partsChanged = parts.filter((p) => (p.files ?? p.own ?? []).some((f) => changed.has(f)))
    .map((p) => ({ kind: p.kind, name: p.name })).sort((a, b) => byText(`${a.kind}:${a.name}`, `${b.kind}:${b.name}`));
  const keys = new Set(partsChanged.map((p) => `${p.kind}:${p.name}`));
  const pagesBehind = [...calls].filter(([, used]) => used.some((p) => keys.has(`${p.kind}:${p.name}`))).map(([path]) => path).sort(byText);
  // Each page's share: its own files that changed (what is on the page), and
  // the changed parts it uses (the code behind it)
  const byPage = {};
  for (const path of pages) byPage[path] = { files: owned.get(path).filter((f) => changed.has(f)).sort(byText) };
  for (const path of pagesBehind) {
    const used = calls.get(path).filter((p) => keys.has(`${p.kind}:${p.name}`)).map((p) => ({ kind: p.kind, name: p.name }));
    byPage[path] = { ...byPage[path], parts: [...new Map(used.map((p) => [`${p.kind}:${p.name}`, p])).values()].sort((a, b) => byText(`${a.kind}:${a.name}`, `${b.kind}:${b.name}`)) };
  }
  return { pages, shared, parts: partsChanged, pagesBehind, byPage };
}

// ---- git

// The current branch's first-parent steps that touch the app, oldest
// first: a merge is one step, diffed against its first parent
async function stepsOf(dir) {
  const { stdout } = await exec("git", [...GIT, "-C", dir, "log", "--first-parent", "--diff-merges=first-parent", "--relative", "--numstat", "--no-renames",
    `-n${MAX_STEPS}`, "--format=%x1e%H%x1f%P%x1f%ct%x1f%an%x1f%ae%x1f%B%x1d", "HEAD"], { maxBuffer: 256 * 1024 * 1024 });
  const steps = [];
  for (const record of stdout.split("\x1e")) {
    const end = record.indexOf("\x1d");
    if (end < 0) continue;
    const [sha, parents, ct, author, email, body = ""] = record.slice(0, end).split("\x1f");
    const files = [];
    for (const line of record.slice(end + 1).split("\n")) {
      const m = line.match(/^(\d+|-)\t(\d+|-)\t(.+)$/);
      if (m) files.push({ path: m[3], added: m[1] === "-" ? 0 : Number(m[1]), removed: m[2] === "-" ? 0 : Number(m[2]) });
    }
    if (!files.length) continue;
    files.sort((a, b) => byText(a.path, b.path));
    const subject = body.split("\n")[0].trim();
    // A pull request merged on GitHub says only where it came from; its
    // title is the body's first line
    const title = /^Merge pull request #\d+ from /.test(subject) ? body.split("\n").slice(1).map((l) => l.trim()).find(Boolean) ?? null : null;
    steps.push({ sha, parents: parents.split(" ").filter(Boolean), at: Number(ct) * 1000, subject, ...(title ? { title } : {}), by: whoMade({ author, email, body }), files });
  }
  steps.reverse();
  for (const step of steps) {
    if (step.parents.length > 1) {
      const { stdout: folded } = await exec("git", [...GIT, "-C", dir, "rev-list", "--reverse", `${step.parents[0]}..${step.sha}`]);
      step.commits = folded.split("\n").filter(Boolean);
    }
  }
  return steps;
}

// Each (commit, path) pair's blob hash, or null where the path isn't there
async function blobsAt(dir, prefix, pairs) {
  const out = new Map();
  if (!pairs.length) return out;
  const input = pairs.map(([sha, path]) => `${sha}:${prefix}${path}`).join("\n") + "\n";
  const text = await new Promise((done, fail) => {
    const child = execFile("git", [...GIT, "-C", dir, "cat-file", "--batch-check=%(objectname) %(objecttype)"], { maxBuffer: 64 * 1024 * 1024 }, (error, stdout) => (error ? fail(error) : done(stdout)));
    child.stdin.on("error", () => {});
    child.stdin.end(input);
  });
  text.split("\n").slice(0, pairs.length).forEach((line, i) => {
    const [hash, type] = line.split(" ");
    out.set(pairs[i].join("\0"), type === "blob" ? hash : null);
  });
  return out;
}

// ---- turns

// Lines added and removed by hunks
function lineCounts(hunks) {
  let added = 0, removed = 0;
  for (const h of hunks) for (const l of h.lines) { if (l[0] === "+") added++; else if (l[0] === "-") removed++; }
  return { added, removed };
}

// A content with hunks applied in order, or null when one doesn't fit
function applyHunks(text, hunks) {
  const endsWithNewline = text.endsWith("\n");
  let lines = text.split("\n");
  if (endsWithNewline) lines.pop();
  let shift = 0;
  for (const h of [...hunks].sort((a, b) => a.oldStart - b.oldStart)) {
    const at = Math.max(0, h.oldStart - 1 + shift);
    const old = h.lines.filter((l) => l[0] !== "+" && l[0] !== "\\").map((l) => l.slice(1));
    const now = h.lines.filter((l) => l[0] !== "-" && l[0] !== "\\").map((l) => l.slice(1));
    // A hunk that adds to an empty file starts at 0
    const from = h.oldLines === 0 && h.oldStart === 0 ? 0 : at;
    for (let i = 0; i < old.length; i++) if (lines[from + i] !== old[i]) return null;
    lines.splice(from, old.length, ...now);
    shift += now.length - old.length;
  }
  return lines.join("\n") + (endsWithNewline || !lines.length ? "\n" : "");
}

// Each archived prompt as a turn: the files it touched, where each started
// and ended (blob hashes, null for no file), its lines, its prompt
async function turnsOf(dir, sessions) {
  const turns = [];
  for (const { session, prompts } of sessions) {
    for (let k = 0; k < prompts.length; k++) {
      const p = prompts[k], next = prompts[k + 1];
      const paths = [...new Set([...p.changes.map((c) => c.path), ...Object.keys(p.deltas)])].sort(byText);
      const files = [];
      for (const path of paths) {
        const start = path in p.deltas ? p.deltas[path] : path in p.snapshot ? p.snapshot[path] : undefined;
        const changes = p.changes.filter((c) => c.path === path);
        // The agent's own work: its start with its edits applied. The next
        // prompt's checkpoint also holds what the person changed by hand in
        // between, so it is used only when the edits don't apply
        let text = start === null ? "" : start === undefined ? undefined : await readBlob(dir, start).catch(() => undefined);
        for (const c of changes) {
          if (c.content != null) text = await readBlob(dir, c.content).catch(() => undefined);
          else if (text !== undefined) text = applyHunks(text, c.hunks) ?? undefined;
        }
        const after = next && path in next.snapshot ? next.snapshot[path] : undefined;
        const end = text !== undefined ? blobHash(text) : after;
        const counts = { added: 0, removed: 0 };
        for (const c of changes) {
          const n = c.content != null && !c.hunks.length ? { added: (await readBlob(dir, c.content).catch(() => "")).split("\n").filter((l, i, a) => i < a.length - 1 || l).length, removed: 0 } : lineCounts(c.hunks);
          counts.added += n.added;
          counts.removed += n.removed;
        }
        files.push({ path, start, end, after, ...counts });
      }
      const last = p.changes.at(-1)?.at ?? p.at;
      turns.push({ id: p.id, session, index: k, prompt: p, files, at: Date.parse(last), promptAt: Date.parse(p.at) });
    }
  }
  return turns;
}

// The app files a shell command names
function namedFiles(commands, known) {
  const names = new Set();
  for (const command of commands) {
    for (const token of command.match(/[\w@.\-/[\]]+\.[A-Za-z0-9]+/g) ?? []) {
      const clean = token.replace(/^\.\//, "");
      for (const path of known) if (path === clean || path.endsWith(`/${clean}`)) names.add(path);
    }
  }
  return names;
}

// ---- the build

// app: the app's folder (in git); scan: scanRepository's result for it;
// dir: the archive's folder. Returns { version, changes }, newest first.
// Outside git, no changes
export async function buildChanges({ app, scan, dir }) {
  const empty = { version: CHANGES_VERSION, changes: [] };
  let steps, prefix;
  try {
    prefix = (await exec("git", [...GIT, "-C", app, "rev-parse", "--show-prefix"])).stdout.trim();
    steps = await stepsOf(app);
  } catch {
    return empty;
  }
  const sessions = await readArchive(dir);
  const turns = (await turnsOf(dir, sessions)).sort((a, b) => a.promptAt - b.promptAt || byText(a.id, b.id));
  const editing = turns.filter((t) => t.files.length);

  // Every blob a check needs: each step's files, and each turn's starting
  // files at every step (for its base)
  const pairs = [];
  for (const s of steps) for (const f of s.files) pairs.push([s.sha, f.path]);
  for (const t of editing) for (const f of t.files) for (const s of steps) pairs.push([s.sha, f.path]);
  const blob = await blobsAt(app, prefix, [...new Map(pairs.map((p) => [p.join("\0"), p])).values()]);
  const at = (sha, path) => blob.get(`${sha}\0${path}`) ?? null;

  // Where each turn's files landed: the first step after it that changed the file
  const landing = new Map();
  for (const t of editing) {
    const lands = [];
    for (const f of t.files) {
      const step = steps.find((s) => s.at >= t.promptAt - SKEW_MS && s.files.some((x) => x.path === f.path));
      if (step) lands.push({ path: f.path, step, exact: at(step.sha, f.path) === (f.end ?? null) && f.end !== undefined });
    }
    landing.set(t.id, lands);
  }
  // A step is explained when each of its files holds what the last turn
  // that landed it there left
  const explained = new Map();
  for (const s of steps) {
    const ok = s.files.every((f) => {
      const last = editing.filter((t) => landing.get(t.id).some((l) => l.step === s && l.path === f.path)).at(-1);
      const end = last?.files.find((x) => x.path === f.path)?.end;
      return last && end !== undefined && at(s.sha, f.path) === (end ?? null);
    });
    explained.set(s.sha, ok);
  }

  // Each editing turn is its own change, unless a step it landed in isn't
  // explained: then that step takes it
  const changeOf = new Map(), entries = new Map();
  const stepEntry = (s) => {
    const id = `commit:${s.sha}`;
    if (!entries.has(id)) entries.set(id, { kind: "commit", id, step: s, turns: [], prompts: [] });
    return entries.get(id);
  };
  for (const s of steps) if (!explained.get(s.sha)) stepEntry(s);
  for (const t of editing) {
    const lands = landing.get(t.id);
    const taker = lands.map((l) => l.step).filter((s) => !explained.get(s.sha)).sort((a, b) => a.at - b.at)[0];
    if (taker) {
      const e = stepEntry(taker);
      e.turns.push(t);
      changeOf.set(t.id, e);
    } else {
      const commit = lands.map((l) => l.step).sort((a, b) => b.at - a.at)[0];
      const e = { kind: "turn", id: `turn:${t.id}`, turn: t, commit, turns: [t], prompts: [] };
      entries.set(e.id, e);
      changeOf.set(t.id, e);
    }
  }

  // Prompts to changes
  const allPaths = new Set([...steps.flatMap((s) => s.files.map((f) => f.path)), ...editing.flatMap((t) => t.files.map((f) => f.path))]);
  for (const { session } of sessions) {
    const list = turns.filter((t) => t.session === session).sort((a, b) => a.index - b.index);
    list.forEach((t, i) => {
      let e = changeOf.get(t.id);
      if (!e && t.prompt.shell) {
        const named = namedFiles(t.prompt.commands, allPaths);
        const s = steps.find((x) => x.at >= t.promptAt - SKEW_MS && !explained.get(x.sha) && x.files.some((f) => named.has(f.path)));
        if (s) { e = stepEntry(s); e.named = [...(e.named ?? []), t]; }
      }
      if (!e) {
        for (let j = i - 1; j >= 0 && !e; j--) e = changeOf.get(list[j].id);
        for (let j = i + 1; j < list.length && !e; j++) e = changeOf.get(list[j].id);
      }
      if (e) e.prompts.push(t);
    });
  }

  // Pages and parts, with today's scan
  let rules = null;
  if (scan?.ctx) {
    const owned = await pageFiles(scan.ctx, scan.routes, scan.app ? `${scan.app}/` : "");
    const parts = await backendParts(scan.ctx, owned.reached);
    rules = { owned, parts, calls: await pageParts(scan.ctx, owned, parts) };
  }
  const meaning = (paths) => (rules ? whatChanged(paths, rules) : { pages: [], shared: [], parts: [], pagesBehind: [], byPage: {} });

  // A turn's recipe: a base step holding what it started from, directly or
  // through an earlier turn of its session, and the files that differ
  const recipeOf = (t) => {
    const want = new Map(), overlay = new Map();
    const resolve = (turn, path, hash, depth) => {
      if (steps.some((s) => at(s.sha, path) === hash) || depth > 50) { want.set(path, hash); return true; }
      const earlier = turns.filter((x) => x.session === turn.session && x.index < turn.index).reverse()
        .find((x) => x.files.some((f) => f.path === path && f.end === hash));
      if (!earlier) return false;
      overlay.set(path, hash);
      const f = earlier.files.find((x) => x.path === path);
      return f.start !== undefined && resolve(earlier, path, f.start, depth + 1);
    };
    for (const f of t.files) {
      if (f.start === undefined || f.end === undefined) return { cannot: "Claude Code kept no copy of this file from before the turn" };
      if (!resolve(t, f.path, f.start, 0)) return { cannot: "It started from code no commit holds" };
    }
    const fits = (s) => [...want].every(([path, hash]) => at(s.sha, path) === hash);
    const before = steps.filter((s) => s.at <= t.promptAt + SKEW_MS);
    const base = [...before].reverse().find(fits) ?? [...steps].reverse().find(fits);
    if (!base) return { cannot: "No commit holds what it started from" };
    const files = Object.fromEntries([...overlay, ...t.files.map((f) => [f.path, f.end])].sort(([a], [b]) => byText(a, b)));
    return { base: base.sha, files };
  };

  // Labels: a commit's subject, else its lead prompt, else what it changed
  const leadOf = new Map();
  const lead = (e) => {
    if (leadOf.has(e.id)) return leadOf.get(e.id);
    let text = null;
    const own = e.kind === "turn" ? e.turn : [...e.turns].sort((a, b) => a.promptAt - b.promptAt)[0] ?? e.named?.[0];
    if (own) {
      text = own.prompt.text;
      if (isShort(text)) {
        const list = turns.filter((x) => x.session === own.session && x.index < own.index && changeOf.get(x.id) && changeOf.get(x.id) !== e).reverse();
        const before = list.length ? changeOf.get(list[0].id) : null;
        const inherited = before ? lead(before) : null;
        // Else the latest ask folded into this change before it
        const folded = e.prompts.filter((x) => x.promptAt <= own.promptAt && !isShort(x.prompt.text)).sort((a, b) => b.promptAt - a.promptAt)[0];
        if (inherited) text = inherited;
        else if (folded) text = folded.prompt.text;
      }
    }
    leadOf.set(e.id, text);
    return text;
  };

  const changes = [...entries.values()].map((e) => {
    const prompts = [...new Map(e.prompts.map((t) => [t.id, t])).values()].sort((a, b) => a.promptAt - b.promptAt || byText(a.id, b.id))
      // Every prompt so far is one typed to Claude Code (src/transcripts.mjs)
      .map((t) => ({ id: t.id, at: t.prompt.at, text: t.prompt.text, agent: "claude-code" }));
    if (e.kind === "commit") {
      const s = e.step;
      const added = s.files.reduce((n, f) => n + f.added, 0), removed = s.files.reduce((n, f) => n + f.removed, 0);
      const m = meaning(s.files.map((f) => f.path));
      const words = lead(e);
      const said = s.title ?? s.subject;
      const [label, labelFrom] = said && !SAYS_NOTHING.test(said) ? [said, "subject"]
        : words ? [promptLabel(words), "prompt"] : [labelOf({ ...m, files: s.files.map((f) => f.path) }), "files"];
      return {
        id: e.id, kind: "commit", at: new Date(s.at).toISOString(), label, labelFrom, added, removed, files: s.files, prompts,
        ...(s.commits ? { commits: s.commits } : {}), by: s.by, subject: s.subject, ...m, recipe: { commit: s.sha },
      };
    }
    const t = e.turn;
    const files = t.files.map(({ path, added, removed }) => ({ path, added, removed }));
    const m = meaning(files.map((f) => f.path));
    const words = lead(e);
    const [label, labelFrom] = words ? [promptLabel(words), "prompt"] : [labelOf({ ...m, files: files.map((f) => f.path) }), "files"];
    return {
      id: e.id, kind: "turn", at: new Date(t.at).toISOString(), label, labelFrom,
      added: files.reduce((n, f) => n + f.added, 0), removed: files.reduce((n, f) => n + f.removed, 0), files, prompts,
      ...(e.commit ? { commit: e.commit.sha } : {}), ...m, recipe: recipeOf(t),
    };
  });
  // Newest first; commits made in the same second in git's order
  const order = new Map(steps.map((s, i) => [`commit:${s.sha}`, i]));
  changes.sort((a, b) => byText(b.at, a.at) || (order.get(b.id) ?? -1) - (order.get(a.id) ?? -1) || byText(a.id, b.id));
  return { version: CHANGES_VERSION, changes };
}

// Writes <dir>/changes.json, renamed into place, only when it changed
export async function writeChanges(dir, history) {
  await mkdir(dir, { recursive: true });
  const file = join(dir, "changes.json"), text = stableJson(history);
  if ((await readFile(file, "utf8").catch(() => null)) === text) return false;
  await writeFile(`${file}.${process.pid}.tmp`, text);
  await rename(`${file}.${process.pid}.tmp`, file);
  return true;
}

// The history as the viewer gets it on the graph: no recipes (they are for
// building past states, not for reading), and a prompt cut at PROMPT_SHOWN
// characters, so a pasted log doesn't ride on every snapshot
export const PROMPT_SHOWN = 1200;
export function changesForGraph(history) {
  return (history?.changes ?? []).map(({ recipe, ...c }) => ({
    ...c,
    prompts: c.prompts.map((p) => (p.text.length > PROMPT_SHOWN ? { ...p, text: `${p.text.slice(0, PROMPT_SHOWN).trimEnd()}…` } : p)),
  }));
}

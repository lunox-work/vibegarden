// The app's history as a list, newest first, built from git and
// Vibegarden's archive alone (src/archive.mjs), so building it again gives
// the same bytes. Design: docs/specs/2026-12-14-changes-design.md
//
// Every prompt the person typed to the coding agent is an entry, with the
// files its turn changed (none for a question) and its lines added and
// removed. A turn's files are its own edits; a turn that edited only
// through the shell takes the files its commands name in the next commit
// turns don't explain. A commit is an entry too, for the files in it no
// prompt made: an app built in Lovable, a hand commit, one with no
// transcripts on this machine
import { execFile } from "node:child_process";
import { mkdir, readFile, readdir, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import ts from "typescript";
import { commitUrl, frameFiles, importsReader, layoutsIn, originOf, pageFiles, whoMade } from "./last-change.mjs";
import { backendParts, pageParts } from "./behind.mjs";
import { archiveBlob, readArchive, readBlob, readBlobBytes, stableJson } from "./archive.mjs";
import { resolveImport } from "./routes/imports.mjs";
import { editsShown } from "./change-asked.mjs";
import { inApp, isOutside, shownAs } from "./app-paths.mjs";
import { besideOwner } from "./beside-app.mjs";
import { isNote } from "./change-notes.mjs";
import { beforeMove, isTaken } from "./routes/packages.mjs";
import { byText, listed, writeWhole } from "./util.mjs";
import { readWorking } from "./working-tree.mjs";

const exec = promisify(execFile);
const GIT = ["-c", "core.quotePath=false", "--no-optional-locks"];
const MAX_STEPS = 5000;
// A commit's time is in whole seconds
const SKEW_MS = 1000;
const CHANGES_VERSION = 2;

// Subjects that say nothing about what changed
const SAYS_NOTHING = /^(changes|preceding changes|work in progress|approve tool use|code edited in lovable code editor|update plan|save plan in lovable)$/i;

// A change's label from what it changed, when no words say it
export function labelOf({ subject = "", pages = [], parts = [], files = [] }) {
  if (subject && !SAYS_NOTHING.test(subject)) return subject;
  if (pages.length) return `Changed ${listed(pages)}`;
  if (parts.length) return `Changed ${parts.slice(0, 2).map((p) => `${p.kind} ${p.name}`).join(", ")}`;
  if (files.length) return `Changed ${files[0]}${files.length > 1 ? ` and ${files.length - 1} more` : ""}`;
  return "No files changed";
}

// Files that draw something: components, styles, pictures and the words kept
// in JSON. A helper module many
// pages import (a date format, a data query) changes no page's look by
// being edited, so it counts only for a page that owns it, or where it only
// holds words (owned.words)
export const DRAWS = /\.(?:[cm]?[jt]sx|vue|svelte|astro|mdx|css|scss|sass|less|styl|html|json|md|png|jpe?g|gif|webp|avif|svg|mp4|webm|woff2?)$/;

// A page's own file, by its framework's folders
const PAGE_FILE = /(?:^|\/)app\/(?:.*\/)?page\.[jt]sx?$|(?:^|\/)(?:pages|routes|views|screens)\/(?!api\/)(?:.*\/)?(?!_)[^/]+\.(?:[jt]sx?|vue|svelte|astro)$/;
// What a set of changed files means in pages and parts. owned: pageFiles'
// map; parts: backendParts; calls: pageParts; round: what stands round every
// page (roundPages); over: route path → what its layouts show, where the
// framework goes by their files' names (layoutsOver). A page changed when what it shows did: its own files, or
// a component or style it shares with others (a header in its layout, a
// card), as each page reaches them by its imports
export function whatChanged(files, { owned, parts, calls, round = new Set(), over = new Map(), has = null }) {
  const changed = files instanceof Set ? files : new Set(files);
  const reach = owned.reach ?? new Map([...owned].map(([path, own]) => [path, { own, seen: new Set(own) }]));
  const everywhere = [...round].filter((f) => changed.has(f));
  const onPage = (path) => [...new Set([...[...(reach.get(path)?.seen ?? [])].filter((f) => changed.has(f) && (DRAWS.test(f) || owned.words?.has(f) || owned.get(path)?.includes(f))), ...[...(over.get(path) ?? [])].filter((f) => changed.has(f)), ...everywhere])].sort(byText);
  const pages = [...reach.keys()].filter((path) => onPage(path).length).sort(byText);
  const ownedFiles = new Set([...owned.values()].flat());
  const shared = [...owned.reached].filter((f) => changed.has(f) && !ownedFiles.has(f)).sort(byText);
  const partsChanged = parts.filter((p) => (p.files ?? p.own ?? []).some((f) => changed.has(f)))
    .map((p) => ({ kind: p.kind, name: p.name })).sort((a, b) => byText(`${a.kind}:${a.name}`, `${b.kind}:${b.name}`));
  const keys = new Set(partsChanged.map((p) => `${p.kind}:${p.name}`));
  const pagesBehind = [...calls].filter(([, used]) => used.some((p) => keys.has(`${p.kind}:${p.name}`))).map(([path]) => path).sort(byText);
  // Each page's share: its own files that changed (what is on the page), and
  // the changed parts it uses (the code behind it)
  const byPage = {};
  for (const path of pages) byPage[path] = { files: onPage(path) };
  for (const path of pagesBehind) {
    const used = calls.get(path).filter((p) => keys.has(`${p.kind}:${p.name}`)).map((p) => ({ kind: p.kind, name: p.name }));
    byPage[path] = { ...byPage[path], parts: [...new Map(used.map((p) => [`${p.kind}:${p.name}`, p])).values()].sort((a, b) => byText(`${a.kind}:${a.name}`, `${b.kind}:${b.name}`)) };
  }
  // A page's own file that is there no more: no page of today's says so
  const gone = has ? [...changed].filter((f) => PAGE_FILE.test(f) && !has(f)).sort(byText) : [];
  return { pages, shared, parts: partsChanged, pagesBehind, byPage, ...(gone.length ? { gone } : {}) };
}

// The same of paths from the repository's top, for a scan of the app at its
// place in it: a file outside the app is named by its place there too
export function meaningIn(scan, paths, rules) {
  const { app } = scan, said = whatChanged([...paths].map((path) => (beforeMove(scan, path) ? path : inApp(app, path))), rules), shown = (files) => files.map((file) => shownAs(app, file));
  for (const share of Object.values(said.byPage)) if (share.files) share.files = shown(share.files);
  return { ...said, shared: shown(said.shared) };
}

// What whatChanged goes by, from a scan: each page's files, the backend parts
// and which of them each page calls. Null without one; read once for each
const rulesKept = new WeakMap(), partsKept = new WeakMap();
export function rulesOf(scan) {
  if (!scan?.ctx) return Promise.resolve(null);
  if (!rulesKept.has(scan)) rulesKept.set(scan, readRules(scan));
  return rulesKept.get(scan);
}
// The same without which parts each page calls, the slowest to read: for the
// hook, which asks only where a part changed (src/turn-meaning.mjs)
export function rulesBut(scan) {
  if (!scan?.ctx) return Promise.resolve(null);
  if (!partsKept.has(scan)) partsKept.set(scan, readParts(scan));
  return partsKept.get(scan);
}
async function readRules(scan) {
  const read = await rulesBut(scan);
  return { ...read, calls: await pageParts(scan.ctx, read.owned, read.parts) };
}
async function readParts(scan) {
  const owned = await pageFiles(scan.ctx, scan.routes, scan.app ? `${scan.app}/` : "");
  const parts = await backendParts(scan.ctx, owned.reached), files = new Set(scan.ctx.files);
  return { owned, parts, calls: new Map(), ...(await roundPages(scan.ctx, owned, parts)), over: await layoutsOver(scan.ctx, owned), has: (file) => isOutside(file) || files.has(file) };
}
// What the layouts round each page draw, found by their names (Next.js's
// app/layout.tsx, SvelteKit's +layout.svelte): their files, and the
// components and styles those import, the global stylesheet among them
async function layoutsOver(ctx, owned) {
  const { importsOf } = importsReader(ctx), layouts = [], over = new Map();
  for (const { file, folder } of layoutsIn(ctx)) {
    const seen = new Set([file]), queue = [file];
    while (queue.length) for (const next of await importsOf(queue.shift())) if (!seen.has(next)) { seen.add(next); queue.push(next); }
    layouts.push({ folder, files: [...seen].filter((f) => DRAWS.test(f)) });
  }
  if (layouts.length) for (const [path, { own }] of owned.reach ?? []) {
    const files = new Set(layouts.filter((l) => own.some((f) => f.startsWith(l.folder))).flatMap((l) => l.files));
    if (files.size) over.set(path, files);
  }
  return over;
}
// What is drawn round every page and reached by none: the global stylesheet,
// Tailwind's theme, a header mounted round the router in App.tsx. App.tsx
// itself isn't: a new route is an edit to it, and changes no other page. An
// app whose pages no file is known to make (one with no router) is what its
// entry loads. frame: App.tsx and its like, for the hook that says one was
// edited (src/turn-end.mjs)
const THEME = /^tailwind\.config\.[cm]?[jt]s$/;
async function roundPages(ctx, owned, parts) {
  const { above, round } = await frameFiles(ctx, owned, parts), { importsOf } = importsReader(ctx);
  const seen = new Set(above), queue = [...above];
  while (queue.length) {
    const file = queue.shift(), some = above.has(file) ? await onSomePages(ctx, file) : null;
    for (const next of await importsOf(file)) if (!seen.has(next) && !some?.has(next)) { seen.add(next); queue.push(next); }
  }
  const every = new Set([...(owned.size ? [] : above), ...[...round].filter((f) => seen.has(f)), ...[...ctx.files].filter((f) => THEME.test(f))].filter((f) => DRAWS.test(f) || THEME.test(f)));
  return { round: every, frame: new Set([...above].filter((f) => DRAWS.test(f) && !every.has(f))) };
}
// What a file that names the routes shows only inside one of them, a guard
// round the admin pages (element={<Protected><Admin /></Protected>}): on
// some pages, and which isn't known here
const ROUTE_SHOWS = /^(?:element|component|errorElement|fallback)$/i;
async function onSomePages(ctx, file) {
  const source = await ctx.parse(file), inside = new Set(), outside = new Set(), from = new Map();
  if (!source) return inside;
  for (const node of source.statements) {
    if (!ts.isImportDeclaration(node) || !node.importClause) continue;
    const { name, namedBindings } = node.importClause, at = resolveImport(file, node.moduleSpecifier.text, ctx.has, ctx.aliases ?? []);
    if (!at) continue;
    if (name) from.set(name.text, at);
    if (namedBindings && ts.isNamedImports(namedBindings)) for (const e of namedBindings.elements) from.set(e.name.text, at);
  }
  (function visit(node, within) {
    if (ts.isImportDeclaration(node)) return;
    if ((ts.isJsxAttribute(node) || ts.isPropertyAssignment(node)) && ROUTE_SHOWS.test(node.name.getText(source))) within = true;
    if (ts.isIdentifier(node) && from.has(node.text)) (within ? inside : outside).add(from.get(node.text));
    ts.forEachChild(node, (child) => visit(child, within));
  })(source, false);
  for (const at of outside) inside.delete(at);
  return inside;
}

// A commit's recipe: the commit and its first parent, the version before
// it. No parent on a root commit
const stepRecipe = ({ sha, parent }) => ({ commit: sha, ...(parent ? { parent } : {}) });

// A commit as a change: files, its share of them; meaning, whatChanged's of
// those; commits, the ones a merge brought in
export function commitEntry({ sha, at, subject, title = null, by, commits, files, meaning, remote, parent = null }) {
  const said = title ?? subject;
  const [label, labelFrom] = said && !SAYS_NOTHING.test(said) ? [said, "subject"] : [labelOf({ ...meaning, files: files.map((f) => f.path) }), "files"];
  const url = commitUrl(remote, sha), sum = (k) => files.reduce((n, f) => n + f[k], 0);
  return {
    id: `commit:${sha}`, kind: "commit", at: new Date(at).toISOString(), label, labelFrom,
    added: sum("added"), removed: sum("removed"), files,
    ...(commits ? { commits } : {}), by, subject, ...(url ? { url } : {}),
    ...meaning, recipe: stepRecipe({ sha, parent }),
  };
}

// ---- git

// Every commit HEAD reaches, with its parents and its commit time: one read
// for the whole graph. A shallow clone names parents it doesn't hold; they
// are not in the map
async function graphOf(dir) {
  const { stdout } = await exec("git", [...GIT, "-C", dir, "rev-list", "--parents", "--timestamp", "HEAD"], { maxBuffer: 1024 * 1024 * 1024 });
  const graph = new Map();
  let head = null;
  for (const line of stdout.split("\n")) {
    if (!line) continue;
    const [time, sha, ...parents] = line.split(" ");
    graph.set(sha, { parents, time: Number(time) });
    head ??= sha;
  }
  return { graph, head };
}

// The commits each merge on the first-parent line brought in, itself last:
// what `git rev-list --reverse P1..M` lists, worked out from the graph in
// memory. The line is walked oldest first with everything reachable so far
// in `seen`, so each commit is visited once over the whole history. A merge's
// walk takes the newest commit in hand first, as git does, so the order is
// git's wherever commit dates increase along ancestry; where dates are
// skewed the order may differ, the set never does. A parent the graph
// doesn't hold (a shallow clone) ends a walk there
function foldedOf({ graph, head }) {
  const line = [];
  for (let sha = head; sha && graph.has(sha); sha = graph.get(sha).parents[0]) line.push(sha);
  const seen = new Set(), folded = new Map();
  for (let i = line.length - 1; i >= 0; i--) {
    const sha = line[i], { parents } = graph.get(sha);
    if (parents.length > 1) {
      // Newest first; commits of the same second in the order they were met
      const queue = [], out = [sha];
      const push = (p) => {
        if (seen.has(p) || !graph.has(p)) return;
        seen.add(p);
        const time = graph.get(p).time;
        let at = queue.length;
        while (at > 0 && queue[at - 1].time < time) at--;
        queue.splice(at, 0, { sha: p, time });
      };
      for (const p of parents.slice(1)) push(p);
      while (queue.length) {
        const next = queue.shift();
        out.push(next.sha);
        for (const p of graph.get(next.sha).parents) push(p);
      }
      folded.set(sha, out.reverse());
    }
    seen.add(sha);
  }
  return folded;
}

// What git said last of one commit's line: the same commit over the same
// history (a shallow clone can be deepened) reads the same, and a rebuild
// after a prompt, with no commit since, doesn't ask again
const logs = new Map();
async function lineLog(dir, count, { graph, head }) {
  const key = `${dir}\0${count}`, of = `${head} ${graph.size}`, kept = logs.get(key);
  if (kept?.of === of) return kept.stdout;
  const { stdout } = await exec("git", [...GIT, "-C", dir, "log", "--first-parent", "--diff-merges=first-parent", "--relative", "--numstat", "--no-renames",
    `-n${count}`, "--format=%x1e%H%x1f%P%x1f%ct%x1f%an%x1f%ae%x1f%B%x1d", head ?? "HEAD"], { maxBuffer: 256 * 1024 * 1024 });
  logs.set(key, { of, stdout });
  return stdout;
}

// The current branch's newest `limit` first-parent steps, oldest first, those
// that touch the app: a merge is one step, diffed against its first parent.
// more: the line goes on past them. since: the oldest commit time among the
// steps counted, whether they touch the app or not
async function stepsOf(dir, limit) {
  // One more than asked for, to know whether there are more
  const dag = await graphOf(dir);
  const stdout = await lineLog(dir, limit + 1, dag);
  const records = stdout.split("\x1e").filter((record) => record.includes("\x1d"));
  const more = records.length > limit;
  const steps = [];
  let since = Infinity;
  for (const record of records.slice(0, limit)) {
    const end = record.indexOf("\x1d");
    const [sha, parents, ct, author, email, body = ""] = record.slice(0, end).split("\x1f");
    since = Math.min(since, Number(ct) * 1000);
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
  const folded = foldedOf(dag);
  for (const step of steps) {
    step.parent = step.parents[0] ?? null;
    if (step.parents.length > 1) step.commits = folded.get(step.sha) ?? [step.sha];
  }
  return { steps, more, since, head: dag.head, headAt: dag.head ? dag.graph.get(dag.head).time * 1000 : 0 };
}

// What a commit holds at a path never changes, so it is asked of git once. Let
// go all at once past MAX_HELD
const held = new Map();
const MAX_HELD = 500000;

// Each (commit, path) pair's blob hash, or null where the path isn't there
async function blobsAt(dir, prefix, wanted) {
  const out = new Map(), pairs = [];
  const nameOf = ([sha, path]) => `${sha}:${prefix}${path}`;
  for (const pair of wanted) {
    const kept = held.get(`${dir}\0${nameOf(pair)}`);
    if (kept === undefined) pairs.push(pair);
    else out.set(pair.join("\0"), kept);
  }
  if (!pairs.length) return out;
  if (held.size + pairs.length > MAX_HELD) held.clear();
  const input = pairs.map(nameOf).join("\n") + "\n";
  const text = await new Promise((done, fail) => {
    const child = execFile("git", [...GIT, "-C", dir, "cat-file", "--batch-check=%(objectname) %(objecttype)"], { maxBuffer: 64 * 1024 * 1024 }, (error, stdout) => (error ? fail(error) : done(stdout)));
    child.stdin.on("error", () => {});
    child.stdin.end(input);
  });
  text.split("\n").slice(0, pairs.length).forEach((line, i) => {
    const [hash, type] = line.split(" ");
    const found = type === "blob" ? hash : null;
    out.set(pairs[i].join("\0"), found);
    held.set(`${dir}\0${nameOf(pairs[i])}`, found);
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
// and ended (blob hashes, null for no file), its lines, its prompt. A
// prompt typed before `since` is left out before any of its blobs is read;
// the others keep the place in their session they have without it
async function turnsOf(dir, sessions, since = -Infinity, hooked = new Map()) {
  const turns = [];
  for (const { session, prompts } of sessions) {
    for (let k = 0; k < prompts.length; k++) {
      const p = prompts[k], next = prompts[k + 1];
      if (Date.parse(p.at) < since) continue;
      const turn = hookTurnOf(hooked.get(session), p, next), kept = turn?.files ?? null;
      const paths = [...new Set([...p.changes.map((c) => c.path), ...Object.keys(p.deltas)])].sort(byText);
      const files = [];
      for (const path of paths) {
        // Where Claude Code kept no copy (a session run with -p), the hook's
        // copy as the prompt was sent is the same thing
        const start = path in p.deltas ? p.deltas[path] : path in p.snapshot ? p.snapshot[path] : kept && path in kept ? kept[path].start : undefined;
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
        const end = text !== undefined ? (await archiveBlob(dir, text)).hash : after;
        const counts = { added: 0, removed: 0 };
        for (const c of changes) {
          const n = c.content != null && !c.hunks.length ? { added: (await readBlob(dir, c.content).catch(() => "")).split("\n").filter((l, i, a) => i < a.length - 1 || l).length, removed: 0 } : lineCounts(c.hunks);
          counts.added += n.added;
          counts.removed += n.removed;
        }
        files.push({ path, start, end, after, ...counts });
      }
      // What the shell changed, from the hook's turn: each file its edit
      // tools didn't name, as it stood before and after the turn
      for (const [path, f] of Object.entries(p.shell ? kept ?? {} : {}).sort(([a], [b]) => byText(a, b))) {
        if (paths.includes(path)) continue;
        files.push({ path, start: f.start, end: f.end, after: undefined, ...(await linesBetween(dir, f.start, f.end)), hook: true });
      }
      files.sort((a, b) => byText(a.path, b.path));
      const last = p.changes.at(-1)?.at ?? p.at;
      turns.push({ id: p.id, session, index: k, prompt: p, files, at: Date.parse(last), promptAt: Date.parse(p.at), began: turn?.stood ? { head: turn.head, files: turn.stood } : null });
    }
  }
  return turns;
}

// ---- the hook's turns

// What the Claude Code hook kept of each turn (src/turn-end.mjs keepTurn), by
// session: [{ at, head, files: { path: { start, end } }, stood: { path: hash } }], paths made the app's
// own (prefix: the app's folder in the repository). A file outside it is left out
async function readHookTurns(dir, prefix) {
  const out = new Map();
  for (const name of (await readdir(join(dir, "turns")).catch(() => [])).filter((n) => n.endsWith(".json")).sort(byText)) {
    const data = await readFile(join(dir, "turns", name), "utf8").then(JSON.parse, () => null);
    if (data?.version !== 1 || typeof data.session !== "string" || !Array.isArray(data.turns)) continue;
    const own = (files, ok) => Object.entries(files).filter(([path, f]) => path.startsWith(prefix) && ok(f)).map(([path, f]) => [path.slice(prefix.length), f]);
    const turns = data.turns.filter((t) => Number.isFinite(t?.at) && t.files && typeof t.files === "object").map((t) => ({
      at: t.at, ...(Number.isFinite(t.end) ? { end: t.end } : {}),
      files: Object.fromEntries(own(t.files, (f) => validHash(f?.start) && validHash(f?.end)).map(([path, f]) => [path, { start: f.start, end: f.end }])),
      ...(t.stood && typeof t.stood === "object" && t.head && validHash(t.head) && Object.values(t.stood).every(validHash) ? { head: t.head, stood: Object.fromEntries(own(t.stood, () => true)) } : {}),
    }));
    out.set(data.session, [...(out.get(data.session) ?? []), ...turns].sort((a, b) => a.at - b.at));
  }
  return out;
}
const validHash = (h) => h === null || (typeof h === "string" && /^[0-9a-f]{40}$/.test(h));
// The hook's turn for a prompt: the last prompt of the session sent before
// the turn ended, and not long before it began (the hook notes a prompt as it
// is sent; one sent from the garden, by a notification, began at the Stop before)
const HOOK_SKEW_MS = 5000;
function hookTurnOf(list, p, next) {
  if (!list?.length) return null;
  const at = Date.parse(p.at), until = next ? Date.parse(next.at) : Infinity;
  const ends = (t) => t.end ?? t.at;
  const found = list.filter((t) => at >= t.at - HOOK_SKEW_MS && at <= ends(t) && until > ends(t)).sort((a, b) => Math.abs(a.at - at) - Math.abs(b.at - at))[0];
  return found && Object.keys(found.files).length ? found : null;
}
// Lines added and removed between two kept contents, by line: a line in
// one more often than in the other. A binary file counts none
async function linesBetween(dir, from, to) {
  const read = async (h) => (h === null ? "" : await readBlobBytes(dir, h).then((b) => (b.includes(0) ? null : b.toString("utf8")), () => null));
  const [a, b] = await Promise.all([read(from), read(to)]);
  if (a === null || b === null) return { added: 0, removed: 0 };
  const count = (text) => { const m = new Map(); for (const line of text.split("\n").filter((l, i, all) => i < all.length - 1 || l)) m.set(line, (m.get(line) ?? 0) + 1); return m; };
  const x = count(a), y = count(b);
  let added = 0, removed = 0;
  for (const [line, n] of y) added += Math.max(0, n - (x.get(line) ?? 0));
  for (const [line, n] of x) removed += Math.max(0, n - (y.get(line) ?? 0));
  return { added, removed };
}

// Every way a command may name one of these files: its path, or an end of it
// after a "/". Read once for a build, so each word of each command is one look
function bySuffix(known) {
  const names = new Map();
  for (const path of known) {
    for (let at = 0; at >= 0; at = path.indexOf("/", at) + 1 || -1) {
      const end = path.slice(at);
      (names.get(end) ?? names.set(end, []).get(end)).push(path);
    }
  }
  return names;
}

// The app files a shell command names
function namedFiles(commands, suffixes) {
  const names = new Set();
  for (const command of commands) {
    for (const token of command.match(/[\w@.\-/[\]]+\.[A-Za-z0-9]+/g) ?? []) {
      for (const path of suffixes.get(token.replace(/^\.\//, "")) ?? []) names.add(path);
    }
  }
  return names;
}

// ---- the build

// app: the app's folder (in git); scan: scanRepository's result for it;
// dir: the archive's folder. Returns { version, changes, more, commits },
// newest first. Outside git, no changes.
//
// limit: how many first-parent steps to read, newest first; more says the
// history goes on past them. A limited build is for listing the newest
// changes fast, and where more is true it differs from the full one in two
// known ways. The prompts typed before its oldest step are left out, so one
// of them that the full build lands on a step in the window (work committed
// long after it was typed) leaves that file on the commit's own row until
// the full build replaces the list. And a prompt in the window whose base is
// older than the window may get another recipe than the full build gives:
// callers don't trust the prompt recipes of a limited build
// prompts: whether the person lets their prompts be used (src/allowed.mjs):
// where not, those copied before aren't shown either
export async function buildChanges({ app, scan, dir, limit = MAX_STEPS, prompts = true }) {
  const empty = { version: CHANGES_VERSION, changes: [], more: false };
  const most = Math.max(1, Math.min(MAX_STEPS, Math.floor(Number(limit)) || MAX_STEPS));
  let steps, more, since, prefix, remote, head, headAt, working, person;
  const onBranch = branchOf(app).catch(() => null);
  try {
    prefix = (await exec("git", [...GIT, "-C", app, "rev-parse", "--show-prefix"])).stdout.trim();
    [{ steps, more, since, head, headAt }, remote, working, person] = await Promise.all([stepsOf(app, most), originOf(app), readWorking(dir), personOf(app)]);
  } catch {
    return empty;
  }
  const [sessions, hooked] = await Promise.all([prompts ? readArchive(dir) : [], readHookTurns(dir, prefix)]);
  // With older steps unread, a prompt from before the window has no step of
  // its own here: left in, it would land on the first step in the window
  // that touches its file and take that file off the commit's row
  const turns = (await turnsOf(dir, sessions, more ? since - SKEW_MS : -Infinity, hooked)).sort((a, b) => a.promptAt - b.promptAt || byText(a.id, b.id));
  // What the agent wrote of a change (src/change-notes.mjs) goes with it, and is none of its files
  for (const of of [...steps, ...turns]) { of.notes = of.files.filter((f) => isNote(f.path)); if (of.notes.length) of.files = of.files.filter((f) => !isNote(f.path)); }
  const editing = turns.filter((t) => t.files.length);

  // Every blob a check needs: each step's files, and each turn's starting
  // files, with the rest its checkpoint holds, at every step (for its base)
  const pairs = [];
  for (const s of steps) for (const f of [...s.files, ...s.notes]) pairs.push([s.sha, f.path]);
  for (const t of editing) for (const path of new Set([...t.files.map((f) => f.path), ...Object.keys(t.prompt.snapshot)])) for (const s of steps) pairs.push([s.sha, path]);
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

  // Which files each prompt made: an editing turn its own, landed in the
  // first step after it that changed each; a prompt that edited only
  // through the shell, the files its commands name in the next step turns
  // don't explain, where no turn landed them
  const landed = new Map(steps.map((s) => [s.sha, new Set()]));
  for (const t of editing) for (const l of landing.get(t.id)) landed.get(l.step.sha).add(l.path);
  const allPaths = new Set([...steps.flatMap((s) => s.files.map((f) => f.path)), ...editing.flatMap((t) => t.files.map((f) => f.path))]);
  const byShell = new Map();
  const suffixes = bySuffix(allPaths);
  for (const t of turns) {
    if (t.files.length || !t.prompt.shell) continue;
    const named = namedFiles(t.prompt.commands, suffixes);
    const s = steps.find((x) => x.at >= t.promptAt - SKEW_MS && !explained.get(x.sha) && x.files.some((f) => named.has(f.path) && !landed.get(x.sha).has(f.path)));
    if (!s) continue;
    const files = s.files.filter((f) => named.has(f.path) && !landed.get(s.sha).has(f.path));
    for (const f of files) landed.get(s.sha).add(f.path);
    byShell.set(t.id, { step: s, files });
  }

  // Pages and parts, with today's scan: told by paths from the app's own
  // folder, which in a monorepo is below the one git is read in
  const rules = await rulesOf(scan);
  const meaning = (paths) => (rules ? meaningIn(scan, paths, rules) : { pages: [], shared: [], parts: [], pagesBehind: [], byPage: {} });
  // Of a change's files, those listed: the app's, those of the packages it
  // takes in, and the server's beside it (beside-app.mjs). What the versions
  // are made from (the recipes) stays whole
  const owns = scan?.app ? besideOwner(scan.ctx?.beside ?? [], scan.app) : null;
  const taken = (files) => (owns ? files.filter((f) => isTaken(scan, f.path) || beforeMove(scan, f.path) || owns(f.path)) : files);

  // A turn's recipe: a base step holding what it started from, directly or
  // through an earlier turn of its session, and the overlays on each side.
  // A file the turn left alone but its session had changed since the base,
  // not committed yet, is on both sides: the turn's own files may need it
  const recipeOf = (t) => {
    const recipe = fromCommits(t);
    // Nothing committed, nor an earlier turn of its session, holds what it
    // started from: another session's work, or a hand edit. The hook saw all
    // of it as the prompt was sent
    if (!recipe.cannot || !t.began || t.files.some((f) => f.end === undefined)) return recipe;
    const before = Object.entries(t.began.files).filter(([path]) => !isNote(path)).sort(([a], [b]) => byText(a, b));
    return { base: t.began.head, files: Object.fromEntries([...new Map([...before, ...t.files.map((f) => [f.path, f.end])])].sort(([a], [b]) => byText(a, b))), ...(before.length ? { before: Object.fromEntries(before) } : {}) };
  };
  const fromCommits = (t) => {
    const want = new Map(), overlay = new Map(), loose = new Map();
    const resolve = (turn, path, hash, depth) => {
      if (steps.some((s) => at(s.sha, path) === hash) || depth > 50) { want.set(path, hash); return true; }
      const earlier = turns.filter((x) => x.session === turn.session && x.index < turn.index).reverse()
        .find((x) => x.files.some((f) => f.path === path && f.end === hash));
      if (!earlier) return false;
      if (!overlay.has(path)) overlay.set(path, hash);
      const f = earlier.files.find((x) => x.path === path);
      return f.start !== undefined && resolve(earlier, path, f.start, depth + 1);
    };
    for (const f of t.files) {
      if (f.start === undefined || f.end === undefined) return { cannot: "Claude Code kept no copy of this file from before the turn" };
      if (resolve(t, f.path, f.start, 0)) continue;
      // The hook kept what the shell started from: laid on the side before
      if (f.hook) { loose.set(f.path, f.start); continue; }
      return { cannot: "It started from code no commit holds" };
    }
    const fits = (s) => [...want].every(([path, hash]) => at(s.sha, path) === hash);
    const before = steps.filter((s) => s.at <= t.promptAt + SKEW_MS);
    const base = [...before].reverse().find(fits) ?? [...steps].reverse().find(fits);
    if (!base) return { cannot: "No commit holds what it started from" };
    for (const [path, hash] of Object.entries(t.prompt.snapshot)) {
      if (!t.files.some((f) => f.path === path) && at(base.sha, path) !== hash) overlay.set(path, hash);
    }
    const files = Object.fromEntries([...overlay, ...t.files.map((f) => [f.path, f.end])].sort(([a], [b]) => byText(a, b)));
    const sides = new Map([...overlay, ...loose]);
    return { base: base.sha, files, ...(sides.size ? { before: Object.fromEntries([...sides].sort(([a], [b]) => byText(a, b))) } : {}) };
  };

  // Each change's notes: a prompt's are those its turn wrote. The rest came in
  // with a commit: the commit's own row has them, or, where prompts made all
  // of it, the last prompt that did
  const noted = new Map(), note = (id, found) => { if (found.length) noted.set(id, [...noted.get(id) ?? [], ...found]); };
  for (const t of editing) note(t.id, t.notes.filter((f) => f.end).map((f) => ({ path: f.path, blob: f.end })));
  const written = new Set([...noted.values()].flat().map((n) => `${n.path}\0${n.blob}`));
  for (const s of steps) {
    const found = s.notes.map((f) => ({ path: f.path, blob: at(s.sha, f.path) })).filter((n) => n.blob && !written.has(`${n.path}\0${n.blob}`));
    if (!found.length) continue;
    const whole = s.files.every((f) => landed.get(s.sha).has(f.path));
    const last = whole && turns.filter((t) => byShell.get(t.id)?.step === s || landing.get(t.id)?.some((l) => l.step === s)).at(-1);
    note(last ? last.id : s.sha, found);
  }
  const notesOn = (id) => (noted.has(id) ? { notes: noted.get(id) } : {});

  const sum = (files, k) => files.reduce((n, f) => n + f[k], 0);
  // Every prompt, whether it changed the code or not
  const prompted = turns.map((t) => {
    const shell = byShell.get(t.id);
    const files = taken(shell ? shell.files : t.files).map(({ path, added, removed }) => ({ path, added, removed }));
    const lands = shell ? [] : landing.get(t.id) ?? [];
    const into = shell ? [shell.step] : [...new Set(lands.map((l) => l.step))].sort((a, b) => a.at - b.at);
    const entry = {
      id: `prompt:${t.id}`, kind: "prompt", at: new Date(t.promptAt).toISOString(),
      // Every prompt so far is one typed to Claude Code (src/transcripts.mjs)
      text: t.prompt.text, agent: "claude-code",
      added: sum(files, "added"), removed: sum(files, "removed"), files,
      // Edits pinned on pages, sent with it (src/change-asked.mjs)
      ...(t.prompt.pinned ? { pinned: t.prompt.pinned } : {}),
    };
    if (!files.length) return entry;
    return {
      ...entry, landed: into.map((s) => s.sha),
      ...(!shell && t.files.some((f) => !lands.some((l) => l.path === f.path)) ? { uncommitted: true } : {}),
      ...meaning(files.map((f) => f.path)), ...notesOn(t.id), recipe: shell ? stepRecipe(shell.step) : recipeOf(t),
    };
  });
  // A commit, for what in it no prompt made: an app built in Lovable, a
  // hand commit, a commit with no transcripts on this machine
  const committed = steps.flatMap((s) => {
    const files = taken(s.files.filter((f) => !landed.get(s.sha).has(f.path)));
    if (!files.length) return [];
    return [{ ...commitEntry({ ...s, files, meaning: meaning(files.map((f) => f.path)), remote }), ...notesOn(s.sha) }];
  });
  const unbuilt = new Set(prompted.filter((e) => e.recipe?.cannot).map((e) => e.id.slice("prompt:".length)));
  const changes = [...prompted, ...committed, ...workingRow({ working, head, headAt, editing: editing.filter((t) => !unbuilt.has(t.id)), landing, person, meaning, taken })];
  // Newest first; commits made in the same second in git's order
  const order = new Map(steps.map((s, i) => [`commit:${s.sha}`, i]));
  changes.sort((a, b) => byText(b.at, a.at) || (order.get(b.id) ?? -1) - (order.get(a.id) ?? -1) || byText(a.id, b.id));
  // Every step and its time, newest first, [sha, ms]: one whose files were all prompts' has no row of its own above
  const branch = await branchRow(app, { on: await onBranch, headAt, meaning, taken, blobs: (wanted) => blobsAt(app, prefix, wanted) }).catch(() => null);
  return { version: CHANGES_VERSION, changes, more, ...(branch ? { branch } : {}), commits: steps.map((s) => [s.sha, s.at]).reverse() };
}

// ---- the branch checked out

// A branch of more commits than this is no one piece of work
const BRANCH_MOST = 200, MAINS = ["main", "master"];
// The branch and where it left the main one: { name, of, base, head, n }, or
// null on the main branch, with none checked out, or with fewer than two
// commits of its own. The main one is what origin calls its own, where that is
// still there, else main or master; as origin or upstream has it, whichever
// it is fewest commits ahead of (a fork's may be behind), as a pull request
// would. This copy's own only where neither has one: it may hold commits not
// pushed yet. Nothing is fetched
export async function branchOf(dir) {
  const git = (...args) => exec("git", [...GIT, "-C", dir, ...args], { maxBuffer: 1 << 26 }).then(({ stdout }) => stdout.trim(), () => "");
  // In full: shortened, one with a tag of the same name is "heads/<name>"
  const [name, own] = (await Promise.all([git("symbolic-ref", "-q", "HEAD"), git("symbolic-ref", "-q", "refs/remotes/origin/HEAD")])).map((ref) => ref.replace(/^refs\/(?:heads|remotes\/origin)\//, ""));
  if (!name || name === own || MAINS.includes(name)) return null;
  const at = (of) => [`refs/remotes/origin/${of}`, `refs/remotes/upstream/${of}`, `refs/heads/${of}`];
  const there = new Set((await git("for-each-ref", "--format=%(refname)", ...[...new Set([own, ...MAINS])].filter(Boolean).flatMap(at))).split("\n"));
  const mains = own && there.has(at(own)[0]) ? [own] : MAINS, found = mains.flatMap((of) => at(of).filter((ref) => there.has(ref)).map((ref) => ({ of, ref })));
  const remote = found.filter(({ ref }) => ref.startsWith("refs/remotes/"));
  const ahead = await Promise.all((remote.length ? remote : found).map(async ({ of, ref }) => {
    const base = await git("merge-base", ref, "HEAD");
    return base ? { of, base, n: Number(await git("rev-list", "--count", `${base}..HEAD`)) } : null;
  }));
  const [near] = ahead.filter(Boolean).sort((a, b) => a.n - b.n);
  if (!near || near.n < 2 || near.n > BRANCH_MOST) return null;
  const head = await git("rev-parse", "HEAD");
  return head ? { name, head, ...near } : null;
}
// Whether the main branch moved, for a garden that looks every few seconds
// whether the history reads otherwise: when git last wrote each place it may
// be. No git is started
export async function mainsPrint(gitDir) {
  const common = await readFile(join(gitDir, "commondir"), "utf8").then((path) => resolve(gitDir, path.trim()), () => gitDir);
  const own = await readFile(join(common, "refs/remotes/origin/HEAD"), "utf8").then((text) => /refs\/remotes\/origin\/(.+)/.exec(text)?.[1].trim(), () => null);
  const logs = [...new Set([own, ...MAINS])].filter(Boolean).flatMap((of) => ["remotes/origin", "remotes/upstream", "heads"].map((at) => join(common, "logs/refs", at, of)));
  return (await Promise.all(logs.map((log) => stat(log).then((s) => `${s.mtimeMs}:${s.size}`, () => "")))).join();
}
// The whole of it as one change, from where it left main to its last commit
// (docs/specs/2027-01-01-branch-card-design.md)
async function branchRow(dir, { on, headAt, meaning, taken, blobs }) {
  if (!on) return null;
  const { stdout } = await exec("git", [...GIT, "-C", dir, "diff", "--numstat", "-z", "--no-renames", "--relative", on.base, on.head], { maxBuffer: 1 << 26 });
  const all = stdout.split("\0").map((line) => /^(\d+|-)\t(\d+|-)\t([^]+)$/.exec(line)).filter(Boolean).map(([, added, removed, path]) => ({ path, added: Number(added) || 0, removed: Number(removed) || 0 }));
  const files = taken(all.filter((f) => !isNote(f.path))).sort((a, b) => byText(a.path, b.path));
  if (!files.length) return null;
  // The agent's notes that differ too, as the branch has them now: none that
  // came with main, or that is gone again
  const written = all.filter((f) => isNote(f.path)).map((f) => f.path).sort(byText), held = written.length ? await blobs(written.map((path) => [on.head, path])) : null;
  const notes = written.map((path) => ({ path, blob: held.get(`${on.head}\0${path}`) })).filter((note) => note.blob), sum = (k) => files.reduce((n, f) => n + f[k], 0);
  return {
    id: `branch:${on.name}`, kind: "branch", at: new Date(headAt).toISOString(), label: on.name, labelFrom: "branch", of: on.of, ahead: on.n,
    added: sum("added"), removed: sum("removed"), files, ...meaning(files.map((f) => f.path)), ...(notes.length ? { notes } : {}),
    recipe: { commit: on.head, parent: on.base },
  };
}

// ---- not committed yet

// Who edits the working tree: the person, by git's name for them
async function personOf(dir) {
  const name = await exec("git", [...GIT, "-C", dir, "config", "user.name"]).then(({ stdout }) => stdout.trim(), () => "");
  return name || "You";
}

// The saved working tree (src/working-tree.mjs) as the change "Not committed
// yet": the uncommitted files no prompt explains. A file holding what the
// last uncommitted turn that edited it left is that prompt's. The rest are
// the row's, each before as that turn left it, else as HEAD has it; the
// others are on both sides, as a prompt's are. Nothing where the save is of
// another HEAD (a commit came in since) or every file is a prompt's
function workingRow({ working, head, headAt, editing, landing, person, meaning, taken }) {
  if (!working || !head || working.head !== head) return [];
  if (working.cannot) {
    return [{ id: `working:${head}`, kind: "working", at: workingAt(working, headAt), label: NOT_COMMITTED, labelFrom: "files", by: person,
      added: 0, removed: 0, files: [], uncommitted: true, pages: [], shared: [], parts: [], pagesBehind: [], byPage: {}, recipe: { cannot: working.cannot } }];
  }
  const own = [], before = {}, notes = [];
  for (const [path, hash] of Object.entries(working.files ?? {}).sort(([a], [b]) => byText(a, b))) {
    // A prompt's own note is with the prompt
    if (isNote(path)) { if (hash && !editing.some((t) => t.notes.some((f) => f.path === path && f.end === hash))) notes.push({ path, blob: hash }); continue; }
    // The last turn that edited it and whose edit isn't in a commit yet
    const last = editing.filter((t) => t.files.some((f) => f.path === path) && !landing.get(t.id).some((l) => l.path === path)).at(-1);
    const end = last?.files.find((f) => f.path === path).end;
    if (end !== undefined && end === hash) { before[path] = hash; continue; }
    own.push(path);
    if (end !== undefined) before[path] = end;
  }
  const files = taken(own.map((path) => ({ path, added: working.lines?.[path]?.added ?? 0, removed: working.lines?.[path]?.removed ?? 0 })));
  if (!files.length) return [];
  const said = meaning(files.map((f) => f.path)), sum = (k) => files.reduce((n, f) => n + f[k], 0);
  return [{
    id: `working:${head}`, kind: "working", at: workingAt(working, headAt),
    label: NOT_COMMITTED, labelFrom: "files", by: person,
    added: sum("added"), removed: sum("removed"), files, uncommitted: true, ...said, ...(notes.length ? { notes } : {}),
    recipe: { base: head, files: { ...working.files }, ...(Object.keys(before).length ? { before } : {}) },
  }];
}
export const NOT_COMMITTED = "Not committed yet";
// When the state was first seen, never before the commit it is on
const workingAt = (working, headAt) => new Date(Math.max(Date.parse(working.at) || 0, headAt + 1000)).toISOString();

// Writes <dir>/changes.json, renamed into place, only when it changed
export async function writeChanges(dir, history) {
  await mkdir(dir, { recursive: true });
  const file = join(dir, "changes.json"), text = stableJson(history);
  if ((await readFile(file, "utf8").catch(() => null)) === text) return false;
  await writeWhole(file, text);
  return true;
}

// The history as the viewer gets it on the graph: no recipes and no names of
// notes (they are for building past states, not for reading), and a prompt's words cut at PROMPT_SHOWN
// characters, so a pasted log doesn't ride on every snapshot
export const PROMPT_SHOWN = 1200;
export function changesForGraph(history) {
  return (history?.changes ?? []).map(({ recipe, notes, ...c }) => ({
    ...c,
    ...(c.pinned ? { pinned: editsShown(c.pinned) } : {}),
    ...(c.text?.length > PROMPT_SHOWN ? { text: `${c.text.slice(0, PROMPT_SHOWN).trimEnd()}…` } : {}),
  }));
}

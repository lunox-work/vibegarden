// Comparison lives with the report. Only full runs advance the history, and
// a test's last stable result survives an incomplete or flaky attempt.
import { createHash } from "node:crypto";
import { copyFile, mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";

const ORDER = ["check-changed", "broke", "fixed", "edited", "new", "written", "removed"];
const RETAIN_REMOVED = 10;
const historyFile = (out) => join(out, "history", "history.json");
const blankHistory = () => ({ version: 1, runs: [], tests: {}, pending: [] });
const stable = (node) => !node.flaky && (node.status === "passed" || node.status === "failed");
const testKey = (node) => `${node.role}:${node.test}`;
const requirementKey = (node) => JSON.stringify([node.role, node.page ?? node.path, node.kind]);
const liveClip = /^clips\/[\w.-]+\.(?:webm|vtt)$/i;
const savedClip = /^history\/clips\/[\w.-]+\.(?:webm|vtt)$/i;

function lastStable(entry) {
  for (const version of [...(entry?.versions ?? [])].reverse()) {
    if (version.change === "removed") break;
    if (stable(version)) return version;
  }
  return null;
}

function lastPassed(entry) {
  for (const version of [...(entry?.versions ?? [])].reverse()) {
    if (version.change === "removed") break;
    if (version.status === "passed") return version;
  }
  return null;
}

function lastRecording(entry, run = Infinity) {
  for (const version of [...(entry?.versions ?? [])].reverse()) {
    if (version.change === "removed") break;
    if (version.status === "passed" && version.clip?.video && version.n < run) return version;
  }
  return null;
}

function caption({ text, at, ms, held }) {
  return { text, ...(at === undefined ? {} : { at }), ...(ms === undefined ? {} : { ms }), ...(held === undefined ? {} : { held }) };
}

function versionOf(node, n) {
  const steps = (node.steps ?? []).map(caption), expect = (node.expect ?? []).map(caption);
  const lines = {
    steps: node.script?.steps?.slice() ?? steps.map((entry) => entry.text),
    checks: node.script?.checks?.slice() ?? expect.map((entry) => entry.text),
  };
  return {
    n, lastRun: n, status: node.status, change: null, lines,
    ...(node.script?.fingerprint ? { fingerprint: { ...node.script.fingerprint } } : {}),
    clip: node.clip?.video ? { ...node.clip } : null, steps, expect,
    ...(node.clip?.video ? { recordedRun: n } : {}),
  };
}

function snapshot(version, recorded = false) {
  if (!version) return null;
  const { n, lastRun, recordedRun, status, lines, steps, expect, clip } = version;
  return { n: recorded ? recordedRun ?? n : lastRun ?? n, status, lines, steps, expect, clip };
}

function groupChanged(before, after, group) {
  const oldFingerprint = before.fingerprint?.[group], newFingerprint = after.fingerprint?.[group];
  if (oldFingerprint !== undefined && newFingerprint !== undefined) return oldFingerprint !== newFingerprint;
  return JSON.stringify(before.lines[group]) !== JSON.stringify(after.lines[group]);
}

function classify(before, after, checksChanged) {
  if (!before) return null;
  if (before.status === "passed" && after.status === "failed") return "broke";
  if (after.status === "passed" && before.status === "failed") return checksChanged ? "check-changed" : "fixed";
  if (checksChanged || groupChanged(before, after, "steps")) return "edited";
  return null;
}

function entryFor(node) {
  return { role: node.role, id: node.test, page: node.path ?? node.page, label: node.label, versions: [] };
}

function changeOf(kind, key, entry, n, before, after, nodeId) {
  const { role, id, page, label } = entry;
  return { kind, key, role, id, page, label, ...(nodeId ? { nodeId } : {}), run: n, before: snapshot(before), after: snapshot(after) };
}

function archiveClip(key, version, archives) {
  if (!version?.clip?.video || !liveClip.test(version.clip.video)) return;
  const { clip: source } = version;
  const label = key.replace(/[^\w.-]/g, "-").slice(0, 100);
  const hash = createHash("sha256").update(key).digest("hex").slice(0, 12);
  const stem = `history/clips/${label}-${hash}.${version.recordedRun ?? version.n}`;
  const clip = { video: stem + ".webm", captions: liveClip.test(source.captions) ? stem + ".vtt" : null, poster: null };
  archives.push({ source, clip });
  version.clip = clip;
}

function reuseVersion(before, after) {
  before.lastRun = after.n;
  if (after.fingerprint) before.fingerprint = after.fingerprint;
  if (after.clip) {
    before.clip = after.clip;
    before.steps = after.steps;
    before.expect = after.expect;
    before.recordedRun = after.recordedRun;
  }
}

function compareTest(state, node, n, compared, oldPending, archives, changes) {
  const key = testKey(node);
  const entry = state.tests[key] ?? entryFor(node);
  const present = Object.hasOwn(state.tests, key) && entry.removed === undefined;
  const prior = present ? lastStable(entry) : null;
  const returned = !present && entry.removed !== undefined;
  delete entry.removed;
  Object.assign(entry, { page: node.path ?? node.page, label: node.label });
  state.tests[key] = entry;

  // A no-result attempt records the test's presence without changing its
  // last stable result or its previous recording.
  if (!stable(node)) return;
  const version = versionOf(node, n);
  const checksChanged = prior ? groupChanged(prior, version, "checks") : false;
  // Checks put back as they were when the test last worked undo a mistake;
  // they loosen nothing, so the repair counts as fixed.
  const passedBefore = checksChanged && prior.status === "failed" && version.status === "passed" ? lastPassed(entry) : null;
  const checkRestored = Boolean(passedBefore) && !groupChanged(passedBefore, version, "checks");
  const kind = !compared ? null : present
    ? classify(prior, version, checksChanged && !checkRestored)
    : !returned && oldPending.delete(requirementKey(node)) ? "written" : "new";
  if (kind === "broke" || kind === "check-changed" || checksChanged) archiveClip(key, lastRecording(entry), archives);

  if (!kind && prior) {
    reuseVersion(prior, version);
    return;
  }

  // Only the new version can refer to an overwritten live file.
  if (version.clip) {
    for (const old of entry.versions) if (old.clip?.video === version.clip.video) old.clip = null;
  }
  version.change = kind;
  entry.versions.push(version);
  if (kind) changes.push({ ...changeOf(kind, key, entry, n, prior, version, node.id), ...(checkRestored && kind === "fixed" ? { checkRestored } : {}) });
}

function removeTests(state, seen, n, changes) {
  for (const [key, entry] of Object.entries(state.tests)) {
    if (seen.has(key) || entry.removed !== undefined) continue;
    const before = lastStable(entry);
    entry.removed = n;
    entry.versions.push({ n, change: "removed", status: before?.status ?? "not-run", lines: before?.lines ?? { steps: [], checks: [] }, clip: null });
    changes.push(changeOf("removed", key, entry, n, before, null));
  }
}

function pruneRemoved(state, n) {
  const discard = new Set(), keep = new Set();
  for (const entry of Object.values(state.tests)) {
    for (const version of entry.versions) {
      if (!version.clip) continue;
      if (entry.removed !== undefined && n - entry.removed >= RETAIN_REMOVED) {
        discard.add(version.clip.video);
        discard.add(version.clip.captions);
        version.clip = null;
      } else {
        keep.add(version.clip.video);
        keep.add(version.clip.captions);
      }
    }
  }
  return [...discard].filter((path) => !keep.has(path) && (savedClip.test(path) || liveClip.test(path)));
}

function runAnnotations(state, nodes, changes, n) {
  const worked = {}, last = {};
  const byKey = new Map(changes.map((change) => [change.key, change]));
  for (const node of nodes) {
    const key = testKey(node), entry = state.tests[key];
    if (!entry || entry.removed !== undefined) continue;
    if (node.status === "not-run") {
      const previous = lastStable(entry);
      if (previous) last[key] = { n: previous.lastRun, status: previous.status };
    }
    const change = byKey.get(key);
    if (node.status !== "failed" && change?.kind !== "check-changed") continue;
    const recording = lastRecording(entry, n ?? Infinity);
    if (recording?.clip && savedClip.test(recording.clip.video)) {
      worked[key] = snapshot(recording, true);
      if (change) change.worked = worked[key];
    }
  }
  return { worked, last };
}

function scopeOf(previous, nodes, run) {
  const roles = [...new Set(run.roles ?? nodes.filter((node) => node.notRun !== "session").map((node) => node.role))].sort();
  const missingRoles = (previous?.roles ?? []).filter((role) => !roles.includes(role));
  const full = run.full !== false && missingRoles.length === 0;
  const reason = full ? null : run.reason ?? (missingRoles.length ? "A journey that ran last time couldn't get in." : "Only part of the app ran.");
  return { roles, full, reason, missingRoles };
}

export function advance(history, tests, run) {
  const state = history ?? blankHistory();
  const previous = state.runs.at(-1);
  const nodes = tests.filter((node) => node.status !== "missing" && node.test);
  const { roles, full, reason, missingRoles } = scopeOf(previous, nodes, run);
  const meta = { n: null, full, commit: run.commit ?? null, comparedWith: null };
  if (!full) {
    const changes = [];
    return { history: state, run: { ...meta, reason, missingRoles }, changes, ...runAnnotations(state, nodes, changes, null), archives: [], prune: [] };
  }

  const next = structuredClone(state);
  const n = (previous?.n ?? 0) + 1;
  const changes = [], archives = [], oldPending = new Set(state.pending);
  for (const node of nodes) compareTest(next, node, n, Boolean(previous), oldPending, archives, changes);
  removeTests(next, new Set(nodes.map(testKey)), n, changes);
  const prune = pruneRemoved(next, n);
  const priority = (kind) => ORDER.indexOf(kind);
  changes.sort((a, b) => priority(a.kind) - priority(b.kind) || a.key.localeCompare(b.key));
  next.pending = tests.filter((node) => node.status === "missing").map(requirementKey).sort();
  next.runs.push({ n, at: run.at ?? null, commit: meta.commit, full: true, roles, tests: nodes.length, changed: changes.length });
  return { history: next, run: { ...meta, n, comparedWith: previous?.n ?? null }, changes, ...runAnnotations(next, nodes, changes, n), archives, prune };
}

// A test's steps or checks, as one hash, so an edit the captions hide (a
// locator's match index, a limit) still counts as a change
export function fingerprint(lines) {
  const canonical = (_key, value) => value && typeof value === "object" && !Array.isArray(value)
    ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, value[key]]))
    : value;
  return createHash("sha256").update(JSON.stringify(lines, canonical)).digest("hex");
}

export async function loadHistory(out) {
  let data;
  try { data = await readFile(historyFile(out), "utf8"); }
  catch (error) { if (error.code === "ENOENT") return blankHistory(); throw error; }
  const history = JSON.parse(data);
  if (history?.version !== 1 || !Array.isArray(history.runs) || !history.tests || Array.isArray(history.tests)) throw new Error("Unsupported run history.");
  return history;
}

async function copyRecording(out, from, to) {
  const target = join(out, to);
  try { if ((await stat(target)).isFile()) return true; }
  catch (error) { if (error.code !== "ENOENT") throw error; }
  try { await copyFile(join(out, from), target); return true; }
  catch (error) { if (error.code !== "ENOENT") throw error; return false; }
}

function dropArchive(result, clip) {
  for (const entry of Object.values(result.history.tests)) {
    for (const version of entry.versions) if (version.clip === clip) version.clip = null;
  }
  for (const [key, working] of Object.entries(result.worked)) if (working.clip === clip) delete result.worked[key];
  for (const change of result.changes) {
    if (change.before?.clip === clip) change.before.clip = null;
    if (change.after?.clip === clip) change.after.clip = null;
    if (change.worked?.clip === clip) delete change.worked;
  }
}

// Archive before the staged attempt replaces the live clip. A missing
// recording should not leave a broken replay link in the history.
export async function archiveHistory(out, result) {
  if (!result.archives.length) return result;
  await mkdir(join(out, "history", "clips"), { recursive: true, mode: 0o700 });
  for (const { source, clip } of result.archives) {
    if (!await copyRecording(out, source.video, clip.video)) { dropArchive(result, clip); continue; }
    if (clip.captions && !await copyRecording(out, source.captions, clip.captions)) clip.captions = null;
  }
  return result;
}

function historyText(history) {
  // Each run takes one line. Versions change only when a test changes.
  const { runs, ...rest } = history;
  const records = runs.map((run) => `    ${JSON.stringify(run)}`).join(",\n");
  return `{\n  "runs": [\n${records}\n  ],\n${JSON.stringify(rest, null, 2).slice(2)}\n`;
}

export async function saveHistory(out, result) {
  const warnings = [];
  if (!result.run.full) return { warnings };
  const dir = join(out, "history");
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const staging = await mkdtemp(join(dir, ".write-"));
  try {
    const file = join(staging, "history.json");
    await writeFile(file, historyText(result.history), { mode: 0o600 });
    await rename(file, historyFile(out));
  } finally {
    await rm(staging, { recursive: true, force: true }).catch((error) => warnings.push(error.message));
  }
  for (const path of result.prune) {
    await rm(join(out, path), { force: true }).catch((error) => warnings.push(error.message));
  }
  return { warnings };
}

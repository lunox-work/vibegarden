import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { advance, archiveHistory, loadHistory, saveHistory } from "../src/history.mjs";
import { changesLines } from "../src/coverage.mjs";

const run = { at: "2026-12-06T00:00:00.000Z", commit: "b74d28d", full: true, roles: ["guest"] };
const node = (id, status = "passed", options = {}) => ({
  id: `test:guest:${id}`, test: id, role: "guest", page: "route:guest:home", path: "/", label: id,
  kind: "happy", status,
  steps: [{ text: "Go to /", at: 60, ms: 200 }],
  expect: [{ text: "The text Welcome shows", at: 280, ms: 10, held: status === "passed" }],
  ...options,
});
const missing = (kind) => node(null, "missing", { kind, steps: [], expect: [] });
const record = (id) => ({ video: `clips/guest-${id}.webm`, captions: `clips/guest-${id}.vtt`, poster: null });
const compare = (prior, nodes, patch) => advance(prior?.history ?? null, nodes, { ...run, ...patch });

test("the baseline is silent and an unchanged run adds no version or archive", () => {
  const before = compare(null, [node("welcome", "passed", { clip: record("welcome") })]);
  const saved = structuredClone(before.history);
  const after = compare(before, [node("welcome", "passed", { clip: record("welcome") })]);

  assert.deepEqual(before.history, saved);
  assert.deepEqual(before.run, { n: 1, full: true, commit: run.commit, comparedWith: null });
  assert.deepEqual(after.run, { n: 2, full: true, commit: run.commit, comparedWith: 1 });
  assert.deepEqual(before.changes, []);
  assert.deepEqual(after.changes, []);
  assert.deepEqual(after.archives, []);
  assert.equal(after.history.runs.length, 2);
  assert.equal(after.history.tests["guest:welcome"].versions.length, 1);
});

test("reports every change kind and always leads with changed checks", () => {
  const before = compare(null, [
    node("renamed"), node("break", "passed", { clip: record("break") }),
    node("repair", "failed"), node("loosen", "failed"), node("edit"),
    missing("boundary"), missing("access"),
  ]);
  const after = compare(before, [
    node("new-id"),
    node("written", "passed", { kind: "boundary" }),
    node("also-new", "passed", { kind: "boundary" }),
    node("loosen", "passed", { expect: [{ text: "The text welcome shows" }] }),
    node("edit", "passed", { steps: [{ text: "Go to /new" }] }),
    node("break", "failed", { clip: record("break") }),
    node("repair"),
  ]);
  assert.deepEqual(after.changes.map(({ kind, id }) => [kind, id]), [
    ["check-changed", "loosen"],
    ["broke", "break"],
    ["fixed", "repair"],
    ["edited", "edit"],
    ["new", "also-new"],
    ["new", "new-id"],
    ["written", "written"],
    ["removed", "renamed"],
  ]);
  // The vanished Access placeholder was waived. It cannot produce a test removal.
  assert.equal(after.changes.length, 8);
  const weakened = after.changes[0];
  assert.deepEqual(weakened.before.lines.checks, ["The text Welcome shows"]);
  assert.deepEqual(weakened.after.lines.checks, ["The text welcome shows"]);
  assert.equal(after.changes[1].worked.clip.video, after.archives[0].clip.video);
  assert.match(after.worked["guest:break"].clip.video, /^history\/clips\/.*\.1\.webm$/);
});

test("fingerprints notice an edit even when the written caption is identical", () => {
  const withScript = (status, checks) => node("save", status, { script: { steps: ["Go to /"], checks: ["Save works"], fingerprint: { steps: "same", checks } } });
  const prior = compare(null, [withScript("failed", "checks-before")]);
  const next = compare(prior, [withScript("passed", "checks-after")]);
  assert.deepEqual(next.changes.map((change) => change.kind), ["check-changed"]);
  assert.deepEqual(next.changes[0].before.lines, next.changes[0].after.lines);
});

test("a filtered run or a run missing a previous journey cannot advance history", () => {
  const before = compare(null, [node("welcome"), node("signed-in", "passed", { role: "member" })], { roles: ["guest", "member"] });
  const some = [node("welcome", "failed"), node("signed-in", "not-run", { role: "member", notRun: "session" })];
  for (const patch of [{ full: false, reason: "Selected tests only" }, { roles: ["guest"] }]) {
    const next = compare(before, some, patch);
    assert.strictEqual(next.history, before.history);
    assert.equal(next.run.full, false);
    assert.equal(next.run.n, null);
    assert.equal(next.run.comparedWith, null);
    assert.equal(next.run.reason, patch.reason ?? "A journey that ran last time couldn't get in.");
    assert.deepEqual(next.changes, []);
    assert.deepEqual(next.last["member:signed-in"], { n: 1, status: "passed" });
  }
});

test("flaky and not-run outcomes keep the last stable comparison and recording", () => {
  const clip = record("welcome");
  const before = compare(null, [node("welcome", "passed", { clip })]);
  const flaky = compare(before, [node("welcome", "passed", { flaky: true, clip: record("sample-on-retry") })]);
  const skipped = compare(flaky, [node("welcome", "not-run", { notRun: "writes" })]);
  const broken = compare(skipped, [node("welcome", "failed", { clip })]);
  const stillBroken = compare(broken, [node("welcome", "failed", { clip })]);
  const weakened = compare(stillBroken, [node("welcome", "passed", { clip, expect: [{ text: "Welcome anywhere" }] })]);

  assert.deepEqual(flaky.changes, []);
  assert.deepEqual(skipped.changes, []);
  assert.deepEqual(skipped.last["guest:welcome"], { n: 1, status: "passed" });
  assert.equal(broken.changes[0].kind, "broke");
  assert.deepEqual(broken.archives[0].source, clip);
  assert.deepEqual(stillBroken.changes, []);
  assert.equal(stillBroken.worked["guest:welcome"].clip.video, broken.worked["guest:welcome"].clip.video);
  assert.equal(weakened.changes[0].kind, "check-changed");
  assert.equal(weakened.worked["guest:welcome"].n, 1);
  assert.equal(weakened.worked["guest:welcome"].steps[0].at, 60);
});

test("a check put back as it was when the test last worked is fixed, not check changed", () => {
  const original = [{ text: "The text Welcome shows" }], wrong = [{ text: "The text Goodbye shows" }];
  const first = compare(null, [node("welcome", "passed", { expect: original })]);
  const broke = compare(first, [node("welcome", "failed", { expect: wrong })]);
  const putBack = compare(broke, [node("welcome", "passed", { expect: original })]);
  assert.deepEqual(broke.changes.map(({ kind }) => kind), ["broke"]);
  assert.deepEqual(putBack.changes.map(({ kind, checkRestored }) => [kind, checkRestored]), [["fixed", true]]);
  assert.deepEqual(changesLines({ run: putBack.run, changes: putBack.changes, roles: [{ name: "guest", label: "Visitor" }] }),
    ["Since your last prompt:", "  - Fixed · welcome · / · Visitor · check put back as it was"]);

  // Any other check is still a changed check, and a plain fix carries no note
  const loosened = compare(broke, [node("welcome", "passed", { expect: [{ text: "The text Welcome or Goodbye shows" }] })]);
  assert.equal(loosened.changes[0].kind, "check-changed");
  const repaired = compare(broke, [node("welcome", "passed", { expect: wrong })]);
  assert.deepEqual(repaired.changes.map(({ kind, checkRestored }) => [kind, checkRestored]), [["fixed", undefined]]);
});

test("keeps the clip from just before a successful check edit", () => {
  const clip = record("welcome");
  const before = compare(null, [node("welcome", "passed", { clip })]);
  const next = compare(before, [node("welcome", "passed", { clip, expect: [{ text: "Only the header shows Welcome" }] })]);
  assert.equal(next.changes[0].kind, "edited");
  assert.equal(next.archives[0].source.video, clip.video);
  assert.match(next.history.tests["guest:welcome"].versions[0].clip.video, /^history\/clips\//);
});

async function scratch(t) {
  const out = await mkdtemp(join(tmpdir(), "vibegarden-history-"));
  t.after(() => rm(out, { recursive: true, force: true }));
  return out;
}

test("copies the previous working media before a live overwrite and prunes removed media after ten runs", async (t) => {
  const out = await scratch(t);
  const clip = record("welcome");
  const empty = await loadHistory(out);
  assert.deepEqual(empty.runs, []);
  const before = advance(empty, [node("welcome", "passed", { clip })], run);
  await mkdir(join(out, "clips"));
  await writeFile(join(out, clip.video), "previous working video");
  await writeFile(join(out, clip.captions), "previous working captions");
  await saveHistory(out, before);
  const broken = await archiveHistory(out, compare(before, [node("welcome", "failed", { clip })]));
  await writeFile(join(out, clip.video), "current broken video");
  await saveHistory(out, broken);
  const archived = broken.worked["guest:welcome"].clip;
  assert.equal(await readFile(join(out, archived.video), "utf8"), "previous working video");
  assert.equal(await readFile(join(out, archived.captions), "utf8"), "previous working captions");
  assert.deepEqual(await loadHistory(out), broken.history);

  const unchanged = compare(broken, [node("welcome", "failed", { clip })]);
  await archiveHistory(out, unchanged);
  await saveHistory(out, unchanged);
  assert.equal((await readdir(join(out, "history", "clips"))).length, 2);
  assert.equal((await loadHistory(out)).tests["guest:welcome"].versions.length, 2);
  assert.equal((await readFile(join(out, "history", "history.json"), "utf8")).split("\n").filter((line) => line.startsWith('    {"n"')).length, 3);

  const removed = compare(unchanged, []);
  await saveHistory(out, removed);
  assert.deepEqual(removed.prune, []);
  let recent = removed;
  for (let i = 1; i < 10; i++) recent = compare(recent, []);
  assert.deepEqual(recent.prune, []);
  assert.equal(await readFile(join(out, archived.video), "utf8"), "previous working video");
  const expired = compare(recent, []);
  assert.deepEqual(new Set(expired.prune), new Set([archived.video, archived.captions, clip.video, clip.captions]));
  await saveHistory(out, expired);
  assert.deepEqual(await readdir(join(out, "history", "clips")), []);
  assert.deepEqual(await readdir(join(out, "clips")), []);
  assert.equal((await loadHistory(out)).tests["guest:welcome"].versions.at(-1).change, "removed");
});

test("a missing last clip keeps the result and loses its broken replay reference", async (t) => {
  const out = await scratch(t);
  const clip = record("welcome");
  const before = compare(null, [node("welcome", "passed", { clip })]);
  const broken = await archiveHistory(out, compare(before, [node("welcome", "failed")]));
  assert.equal(broken.changes[0].kind, "broke");
  assert.equal(broken.changes[0].worked, undefined);
  assert.equal(broken.changes[0].before.clip, null);
  assert.equal(broken.worked["guest:welcome"], undefined);
});

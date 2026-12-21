import assert from "node:assert/strict";
import test from "node:test";
import { dayEntries, dayOf } from "../src/change-days.mjs";

const commit = (sha, parent, at, byPage) => ({ id: `commit:${sha}`, kind: "commit", at, files: [{ path: `${sha}.tsx`, added: 1, removed: 0 }], added: 1, removed: 0, byPage, recipe: { commit: sha, parent } });
const noon = (d) => new Date(`${d}T12:00:00`).toISOString();

test("a day's commits are one change from the oldest's parent to the newest", () => {
  const list = [commit("c", "b", noon("2026-04-18"), { "/b": { files: ["c.tsx"] } }), commit("b", "a", noon("2026-04-18"), { "/a": { files: ["b.tsx"] }, "/b": { files: ["b.tsx"] } }), commit("a", "z", noon("2026-04-17"), { "/a": { files: ["a.tsx"] } })];
  const [day, before] = dayEntries(list);
  assert.equal(day.id, "day:2026-04-18");
  assert.deepEqual(day.recipe, { commit: "c", parent: "a" });
  assert.equal(day.count, 2);
  assert.deepEqual(Object.keys(day.byPage).sort(), ["/a", "/b"]);
  assert.deepEqual(day.byPage["/b"].files.sort(), ["b.tsx", "c.tsx"]);
  assert.equal(day.files.length, 2);
  assert.equal(before.id, "commit:a", "a day with one commit is that commit");
});

test("only commits make a day; a prompt turn or a commit with no recipe is left out", () => {
  const turn = { id: "prompt:1", kind: "prompt", at: noon("2026-04-18"), recipe: { base: "a" } };
  assert.deepEqual(dayEntries([turn, { id: "x", kind: "commit", at: noon("2026-04-18") }]), []);
});

test("a day that begins at a root commit has no parent", () => {
  const [day] = dayEntries([commit("b", "a", noon("2026-04-18"), {}), commit("a", null, noon("2026-04-18"), {})]);
  assert.deepEqual(day.recipe, { commit: "b" });
});

test("dayOf is the local day", () => assert.equal(dayOf(noon("2026-04-18")), "2026-04-18"));

test("daysOf: off it is the history itself; on, a multi-commit day is one entry in the newest commit's place and prompts stay", async () => {
  const { daysOf } = await import("../src/change-days.mjs");
  const prompt = { id: "prompt:1", kind: "prompt", at: noon("2026-04-18"), recipe: { base: "a" } };
  const history = { changes: [commit("c", "b", noon("2026-04-18"), {}), prompt, commit("b", "a", noon("2026-04-18"), {}), commit("a", "z", noon("2026-04-17"), {})] };
  delete process.env.VIBEGARDEN_DAYS;
  assert.equal(daysOf(history), history);
  process.env.VIBEGARDEN_DAYS = "1";
  try {
    const on = daysOf(history);
    assert.deepEqual(on.changes.map((c) => c.id), ["day:2026-04-18", "prompt:1", "commit:a"]);
    assert.equal(on.changes[0].url, undefined);
    assert.deepEqual(Object.keys(on.changes[0].members[0]).sort(), ["at", "id", "label"]);
    assert.equal(daysOf({ ...history }).changes[0], on.changes[0], "the same entries for the same list");
  } finally { delete process.env.VIBEGARDEN_DAYS; }
});

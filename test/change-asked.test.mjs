// An edit pinned on a page, kept with its prompt, and the lines a comparison
// has on its part (src/change-asked.mjs)
import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { readArchive, syncArchive } from "../src/archive.mjs";
import { editsOf, editsShown, foundOn, pinnedFor } from "../src/change-asked.mjs";
import { inboxIn, messageOf } from "../src/inbox.mjs";
import { cleanNote } from "../src/notes.mjs";
import { removeFolder } from "./fixtures/folder.mjs";

const page = (...parts) => ({ styles: [], parts: [{ k: "page", p: -1, b: [0, 0, 1280, 900] }, ...parts.map((part) => ({ p: 0, s: 0, ...part }))] });
const edit = (name, box, more = {}) => ({ path: "/pricing", text: "make it 28 px", part: "Heading", at: { tag: "h1", role: "heading", box, name, ...more } });
const line = (before, after = before) => ({ text: "Larger, 18 → 24 px", before, after });
const group = (...lines) => ({ name: "Main", lines });

test("an edit has the lines on its part or in it, and none of what is round it or beside it", () => {
  const title = { k: "text", x: "Pricing", b: [100, 100, 200, 40] }, kept = page(title, { k: "button", x: "Buy", b: [100, 300, 90, 40] });
  const groups = [group(line([[100, 100, 200, 40]]), line([[100, 300, 90, 40]])), group(line([[110, 105, 40, 20]]), line([[0, 0, 1280, 600]]), line([[100, 100, 200, 40], [100, 300, 90, 40]]))];
  assert.deepEqual(foundOn([edit("Pricing", [9, 900, 220, 44])], [kept, kept], groups), [[[0, 0], [1, 0]]], "found by its words, wherever it was as it was pinned");
  assert.deepEqual(foundOn([edit("Buy", [0, 0, 80, 40], { tag: "button", role: "button" }), edit("Pricing", [0, 0, 220, 44])], [kept, kept], groups), [[[0, 1]], [[0, 0], [1, 0]]]);
  assert.deepEqual(foundOn([edit("Pricing", [9, 900, 220, 44])], [kept, kept], null), [[]]);
});

test("a line stands under one edit alone, the one on the smaller part; what is new is on the part as it is now", () => {
  const kept = page({ k: "section", n: "Plans", b: [0, 200, 1280, 500] }, { k: "text", x: "Pro", b: [100, 300, 90, 40] });
  const section = edit("Plans", [0, 0, 1440, 480], { tag: "section", role: "region" }), pro = edit("Pro", [0, 0, 90, 40]);
  assert.deepEqual(foundOn([section, pro], [kept, kept], [group(line([[100, 300, 90, 40]]), line([], [[400, 400, 50, 50]]))]), [[[0, 1]], [[0, 0]]]);
});

test("a part that can't be told is none: two with its words, or its place at another width", () => {
  const two = page({ k: "text", x: "Pro", b: [100, 100, 90, 40] }, { k: "text", x: "Pro", b: [100, 300, 90, 40] }), groups = [group(line([[100, 300, 90, 40]]))];
  assert.deepEqual(foundOn([edit("Pro", [100, 300, 90, 40])], [two, two], groups), [[]]);
  assert.deepEqual(foundOn([edit("Pro", [100, 300, 90, 40], { width: 1440 })], [two, two], groups), [[]]);
  assert.deepEqual(foundOn([edit("Pro", [100, 300, 90, 40], { width: 1280 })], [two, two], groups), [[[0, 0]]], "its place, at the width versions are opened at");
  // Its words may be told by its kind
  const kinds = page({ k: "text", x: "Save", b: [0, 0, 90, 40] }, { k: "button", x: "Save", b: [100, 300, 90, 40] });
  assert.deepEqual(foundOn([edit("Save", [0, 0, 90, 40], { tag: "button", role: "button" })], [kinds, kinds], groups), [[[0, 0]]]);
  // The same words elsewhere: of another size, or there more than once as it was picked
  const one = page({ k: "text", x: "Pro", b: [100, 300, 90, 40] });
  assert.deepEqual(foundOn([edit("Pro", [0, 0, 900, 40])], [one, one], groups), [[]]);
  assert.deepEqual(foundOn([edit("Pro", [0, 0, 90, 40], { several: true })], [one, one], groups), [[]]);
  // One with no words, by its place, and only where a part stands there
  const bare = edit(undefined, [100, 300, 92, 40], { width: 1280 });
  assert.deepEqual(foundOn([bare], [two, two], groups), [[[0, 0]]]);
  assert.deepEqual(foundOn([{ ...bare, at: { ...bare.at, box: [600, 600, 50, 50] } }], [two, two], [group(line([[600, 600, 50, 50]]))]), [[]]);
  assert.deepEqual(foundOn([bare], [null, null], groups), [[]], "a side with no parts kept");
});

test("edits as they are kept: their page, their words and their part; without where it was for the viewer", () => {
  const note = cleanNote({ node: "n1", role: "guest", text: "Make it green", width: 1440, shot: null, part: { box: [1, 2, 30, 40], tag: "button", role: "button", name: "Choose Pro", component: "PlanCard" } });
  const [kept, ...rest] = editsOf([note, { ...note, node: "gone" }], (id) => (id === "n1" ? { path: "/pricing" } : null));
  assert.deepEqual([kept, rest], [{ path: "/pricing", text: "Make it green", part: "PlanCard · Button “Choose Pro”", at: { box: [1, 2, 30, 40], tag: "button", role: "button", name: "Choose Pro", width: 1440 } }, []]);
  assert.deepEqual(editsShown([kept]), [{ path: "/pricing", text: "Make it green", part: "PlanCard · Button “Choose Pro”" }]);
});

test("a prompt has the edits it was sent with: the same session, near in time, the same words", () => {
  const at = Date.parse("2026-12-27T10:00:00Z"), one = { to: "a", at, taken: at + 400, words: "Pricing, Heading: make it 28 px", pinned: [edit("Pricing", [0, 0, 1, 1])] };
  const prompt = { at: "2026-12-27T10:00:02Z", text: "Pricing, Heading: make it 28 px" };
  assert.equal(pinnedFor(prompt, "a", [one]).length, 1);
  assert.equal(pinnedFor(prompt, "b", [one]).length, 0);
  assert.equal(pinnedFor({ ...prompt, at: "2026-12-27T11:00:00Z" }, "a", [one]).length, 0);
  assert.equal(pinnedFor({ ...prompt, text: "make it 28 px" }, "a", [one]).length, 0);
  const two = { ...one, at: at + 1, words: "Home, Link: blue", pinned: [edit("Docs", [0, 0, 1, 1])] };
  assert.deepEqual(pinnedFor({ ...prompt, text: `${one.words}\n\n${two.words}` }, "a", [two, one]).map((e) => e.at.name), ["Pricing", "Docs"], "two sent together, in their order");
});

test("the archive keeps a prompt's edits once what was sent is cleared away", async (t) => {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "vibegarden-asked-")));
  t.after(() => removeFolder(dir));
  const [app, home, out] = ["app", "home", "out"].map((name) => join(dir, name)), inbox = inboxIn(out), changes = join(out, "changes");
  const project = join(home, "projects", app.replace(/[^a-zA-Z0-9]/g, "-"));
  await Promise.all([mkdir(app, { recursive: true }), mkdir(project, { recursive: true }), mkdir(join(inbox, "taken"), { recursive: true })]);
  const at = "2026-12-27T10:00:01.000Z", words = "Pricing, Heading “Pricing”: make it 28 px", pinned = [edit("Pricing", [0, 0, 1, 1])];
  const sent = { type: "user", uuid: "u1", sessionId: "s1", timestamp: at, cwd: app, origin: { kind: "task-notification" }, message: { role: "user", content: `<task-notification>\n${messageOf({ words })}\n</task-notification>` } };
  await writeFile(join(project, "s1.jsonl"), `${JSON.stringify(sent)}\n`);
  await writeFile(join(inbox, "taken", "x.json"), JSON.stringify({ id: "x", at: Date.parse(at) - 900, taken: Date.parse(at) - 200, to: "s1", words, pinned }));
  await syncArchive(app, changes, { home, inbox });
  const kept = async () => (await readArchive(changes)).flatMap((s) => s.prompts).map((p) => [p.text, p.pinned]);
  assert.deepEqual(await kept(), [[words, pinned]]);
  await removeFolder(inbox);
  await writeFile(join(project, "s1.jsonl"), `${JSON.stringify(sent)}\n${JSON.stringify({ type: "user", uuid: "u2", sessionId: "s1", timestamp: "2026-12-27T10:05:00.000Z", cwd: app, message: { role: "user", content: "And the footer" } })}\n`);
  await syncArchive(app, changes, { home, inbox });
  assert.deepEqual(await kept(), [[words, pinned], ["And the footer", undefined]]);
});

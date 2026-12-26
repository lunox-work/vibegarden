import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, symlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { instruction, instructionWrites, withInstruction, withoutInstruction } from "../src/agent-instruction.mjs";
import { buildChanges, changesForGraph } from "../src/changes.mjs";
import { objectsAt } from "../src/change-code.mjs";
import { createNotes, isNote, placeOf, readNote, routeOf, withNotes } from "../src/change-notes.mjs";
import { comparisonVersions } from "../src/change-copy.mjs";
import { loadSettings } from "../src/settings.mjs";
import { suitePaths } from "../src/suite-paths.mjs";
import { saveWorking } from "../src/working-tree.mjs";
import { tempFolder } from "./fixtures/folder.mjs";

const line = (more = {}) => ({ kind: "logic", page: "/checkout", says: "Notes can be 50 letters, was 20", file: "src/Checkout.jsx", code: "maxLength={50}", ...more });
const noteOf = (...lines) => JSON.stringify({ version: 1, lines });
const NOTE = ".vibegarden/changes/2026-12-26-longer-notes.json";

test("a note is read line by line: what isn't whole is left out, and a file that is none has no lines", () => {
  assert.ok(isNote(NOTE) && isNote(`apps/web/${NOTE}`));
  assert.ok(!isNote(".vibegarden/tests.json") && !isNote(".vibegarden/changes/a/b.json"));
  assert.deepEqual(readNote(noteOf(line(), { says: "no kind" }, line({ says: "" }), line({ kind: "other" }), "text", line({ file: "./src/a.js", page: undefined }))), [line(), { ...line({ file: "src/a.js" }), page: null }]);
  for (const text of ["", "{", "[]", "null", '{"lines":{}}', null, "x".repeat(70_000)]) assert.deepEqual(readNote(text), []);
  assert.equal(readNote(noteOf(line({ says: "a\u202eb\nc" })))[0].says, "a b c", "nothing that turns the text round");
});

test("a line counts only where the change holds its code, in what it added or took out", () => {
  const before = "a\nconst most = 20;\nb\nkeep(me)\n", after = "a\nconst most = 50;\nb\nkeep(me)\n", at = (code) => placeOf({ file: "x.js", code }, before, after);
  assert.equal(at("most = 50").code.after.text.includes("const most = 50"), true);
  assert.ok(at("const  most=20;"), "what it took out, spaces aside");
  assert.equal(at("keep(me)"), null, "code that was there and still is");
  assert.equal(at("most = 70"), null, "code that isn't there");
  assert.equal(at(";"), null, "too little to be of any place");
  assert.ok(at("a\nconst most = 50;\nelsewhere()"), "a few lines, by one of them");
  assert.equal(at(""), null);
  assert.deepEqual(placeOf({ file: "logo.png", code: "" }, null, "x"), {}, "a picture has no code to copy");
  assert.equal(placeOf({ file: "x.js", code: "a" }, "a", "a"), null);
});

test("a page is one of the app's: itself, or the route its address is of", () => {
  const routes = ["/", "/products/:id", "/products/new", "/blog/[slug]"];
  assert.deepEqual(["/", "/products/7?tab=1", "/products/new", "/blog/x", "/gone", null].map((p) => routeOf(p, routes)), ["/", "/products/:id", "/products/new", "/blog/[slug]", null, null]);
});

test("beside the code's lines: said once where the code gave both values, in place of a bare “changed”", () => {
  const rule = { kind: "limit", file: "src/Checkout.jsx", name: "Note max length", before: "20", after: "50", pages: [] };
  const bare = { kind: "backend", file: "api/orders.js", name: "/api/orders: changed", before: null, after: null, pages: [] };
  const told = { ...bare, name: "/api/orders: changed, can now answer 401", means: "can now answer 401" };
  const same = { kind: "agent", about: "logic", file: "src/Checkout.jsx", name: "Notes can be 50 letters, was 20" };
  const more = { kind: "agent", about: "logic", file: "api/orders.js", name: "Orders under $5 are refused" }, seen = { ...same, about: "visual", name: "From 20 to 50" };
  assert.deepEqual(withNotes([rule, bare], [same, more, seen]), [rule, more, seen]);
  assert.deepEqual(withNotes([told], [more]), [told, more], "one that says something stays");
  assert.deepEqual(withNotes([rule], []), [rule]);
  // On the very place the code's line shows, it is the same change told again:
  // shown, and not counted
  const shown = { ...rule, before: null, after: null, means: "longer", code: { after: { line: 4, text: "a\nb" } } };
  const on = (from, to) => withNotes([shown], [{ ...more, file: rule.file, at: { before: [from, to], after: [from, to] } }])[1];
  assert.deepEqual(on(4, 5), { ...more, file: rule.file, also: true });
  assert.deepEqual(on(9, 10), { ...more, file: rule.file });
});

async function app(t) {
  const repo = await tempFolder(t, "notes", {}), out = await tempFolder(t, "notes-out", {}), dir = join(out, "changes");
  const git = (...args) => execFileSync("git", ["-C", repo, "-c", "user.name=T", "-c", "user.email=t@example.test", "-c", "commit.gpgsign=false", ...args], { encoding: "utf8" }).trim();
  const write = async (path, text) => { await mkdir(dirname(join(repo, path)), { recursive: true }); await writeFile(join(repo, path), text); };
  const commit = (subject) => { git("add", "."); git("commit", "-qm", subject); return git("rev-parse", "HEAD"); };
  git("init", "-q");
  await write("src/Checkout.jsx", "<input maxLength={20} />\n<p>old</p>\n");
  commit("Start");
  const { notesOf: notes } = createNotes({ repo, out, objects: objectsAt, left: (n) => lost.push(n) }), lost = [];
  const list = async () => (await buildChanges({ app: repo, scan: null, dir })).changes;
  const said = async (entry) => { const { before, after } = await comparisonVersions(repo, entry.recipe); return notes(entry, [before, after], ["/checkout"]); };
  return { repo, out, dir, git, write, commit, list, said, lost };
}

test("a note goes with its change, committed or not, is none of its files, and a line the change doesn't bear out is left out", async (t) => {
  const { repo, dir, write, commit, list, said, lost } = await app(t);
  await write("src/Checkout.jsx", "<input maxLength={50} />\n");
  await write(NOTE, noteOf(line(), line({ kind: "visual", says: "The old text is gone", code: "<p>old</p>" }), line({ says: "Made up", code: "refund(order)" }), line({ says: "Elsewhere", file: "src/Other.jsx" })));
  await saveWorking(repo, dir);
  const names = ["Notes can be 50 letters, was 20", "The old text is gone"];
  const working = (await list())[0];
  assert.equal(working.kind, "working");
  assert.deepEqual(working.files.map((f) => f.path), ["src/Checkout.jsx"]);
  assert.deepEqual((await said(working)).map((l) => [l.kind, l.about, l.name, l.pages]), [["agent", "logic", names[0], ["/checkout"]], ["agent", "visual", names[1], ["/checkout"]]]);
  assert.deepEqual(lost, [2]);
  commit("Longer notes");
  const [done] = await list();
  assert.deepEqual([done.label, done.files.length, done.notes.length], ["Longer notes", 1, 1]);
  assert.deepEqual((await said(done)).map((l) => l.name), names);
  assert.equal("notes" in changesForGraph({ changes: [done] })[0], false, "the viewer isn't given its name");
  // A note that comes in alone is no change of its own
  await write(".vibegarden/changes/later.json", noteOf(line()));
  commit("Only a note");
  assert.equal((await list())[0].label, "Longer notes");
});

test("a key in a note, or in the code it names, is never shown", async (t) => {
  const { write, commit, list, said } = await app(t), key = `sk_live_${"a1B2c3D4".repeat(4)}`;
  await write("src/Checkout.jsx", `const stripe = "${key}";\n`);
  await write(NOTE, noteOf(line({ says: `Pays with ${key}`, code: "const stripe" })));
  commit("Pay");
  const [found] = await said((await list())[0]);
  assert.ok(found && !JSON.stringify(found).includes(key), JSON.stringify(found));
});

test("init's lines for the agent: added once, updated in place, taken out whole, the person's own words kept", async (t) => {
  const mine = "# My rules\n\nKeep it small.\n", first = withInstruction(mine);
  assert.ok(first.startsWith(mine) && first.includes(".vibegarden/changes/"));
  assert.equal(withInstruction(first), null);
  assert.equal(withInstruction(first.replace("in one plain sentence", "somehow")), first);
  assert.equal(withoutInstruction(first), mine);
  assert.equal(withoutInstruction(mine), null);
  assert.ok(instruction("apps/web").includes("`apps/web/.vibegarden/changes/"));
  // The example it gives is a note this reads
  assert.equal(readNote(/```json\n([\s\S]*?)```/.exec(instruction())[1]).length, 2);

  const names = async (files, more = {}) => { const dir = await tempFolder(t, "agent", files); return { dir, writes: await instructionWrites({ dir, shown: (p) => p.slice(dir.length + 1), ...more }) }; };
  const written = ({ dir, writes }) => writes.map((w) => w.path.slice(dir.length + 1));
  assert.deepEqual(written(await names({})), ["AGENTS.md", "CLAUDE.md"]);
  assert.deepEqual(written(await names({}, { preview: true })), ["AGENTS.md"]);
  assert.deepEqual(written(await names({ "CLAUDE.md": "@AGENTS.md\n" })), ["AGENTS.md"]);
  assert.deepEqual(written(await names({ "CLAUDE.md": "# Mine\n" })), ["AGENTS.md", "CLAUDE.md"]);
  assert.deepEqual(written(await names({ ".replit": "", ".bolt/config.json": "{}" }, { preview: true })), ["AGENTS.md", "replit.md", join(".bolt", "prompt")]);
  const off = await names({ "AGENTS.md": first, "CLAUDE.md": first }, { on: false });
  assert.deepEqual(off.writes.map((w) => w.text), [mine, mine]);
  assert.deepEqual((await names({ "AGENTS.md": mine }, { on: false })).writes, []);
  const { dir } = await names({ "AGENTS.md": mine });
  await symlink("AGENTS.md", join(dir, "CLAUDE.md"));
  assert.equal((await instructionWrites({ dir, shown: (p) => p })).length, 1, "one file by two names");
  assert.equal(await readFile(join(dir, "AGENTS.md"), "utf8"), mine, "nothing is written here");
});

test("the setting: “agent” or “deterministic”, and a folder of notes alone hides no settings above it", async (t) => {
  const repo = await tempFolder(t, "notes-settings", { ".vibegarden/tests.json": { settings: { changes: "deterministic" } }, "apps/web/.vibegarden/changes/a.json": "{}", "bad.json": { settings: { changes: "off" } } });
  const paths = await suitePaths(repo, join(repo, "out"), null, "apps/web");
  assert.equal(paths.user, join(repo, ".vibegarden/tests.json"));
  assert.deepEqual(await loadSettings(paths), { settings: { changes: "deterministic" }, problems: [] });
  assert.deepEqual((await loadSettings({ user: join(repo, "bad.json") })).problems, ['bad.json: settings.changes must be "agent" or "deterministic"']);
});

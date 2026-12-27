// What the agent understood it was asked for, held against what the garden
// found itself (src/change-understood.mjs)
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { instruction, withAskedIgnored } from "../src/agent-instruction.mjs";
import { createRules } from "../src/change-code.mjs";
import { amountOf, askedPath, heldInCode, heldOnPage, onlySaid, readAsked, sameValue, understoodShown } from "../src/change-understood.mjs";
import { tempFolder } from "./fixtures/folder.mjs";

const NOTE = ".vibegarden/changes/a.json";
const ask = (more) => ({ note: NOTE, id: "1", kind: "logic", page: "/upload", thing: "Max upload size", who: null, after: null, how: null, stays: false, ...more });
const code = (line, text, value) => ({ file: "src/limits.ts", line, text, mark: [text.indexOf(value), text.indexOf(value) + value.length] });
const rule = (more = {}) => ({ kind: "limit", file: "src/limits.ts", name: "Upload limit", thing: "Upload limit", before: "100 MB", after: "20 MB", code: { before: code(5, "const max = 100;", "100"), after: code(5, "const max = 20;", "20") }, pages: ["/upload"], ...more });
const said = (more = {}) => ({ kind: "agent", about: "logic", file: "src/limits.ts", name: "Files over 20 MB are refused", asks: [[NOTE, "1"]], at: { before: [4, 5], after: [4, 5] }, on: { side: "after", lines: [4, 4] }, copied: "max = 20", ...more });
const states = (...given) => heldInCode(...given).map((a) => (a.is ? `${a.state} ${a.is}` : a.state));

test("the file: each line with what it should be, and nothing of one that says none", () => {
  const lines = readAsked(JSON.stringify({ asked: [
    { id: 1, kind: "logic", page: "/upload", thing: "Max upload size", who: "for people on Free", after: "20 MB" }, { id: "b", kind: "visual", thing: "Title", how: "larger" },
    { id: 3, kind: "logic", thing: "Limit", stays: true }, { id: 4, kind: "logic", thing: "Limit" }, { id: 5, kind: "other", thing: "x", how: "new" }, { kind: "logic", thing: "x", how: "new" }, null,
  ] }));
  assert.deepEqual(lines.map((l) => [l.id, l.who, l.after ?? l.how ?? l.stays]), [["1", "people on Free", "20 MB"], ["b", null, "larger"], ["3", null, true]]);
  for (const text of [null, "", "[]", "{", "{\"asked\":{}}"]) assert.deepEqual(readAsked(text), []);
  assert.equal(askedPath("apps/web/.vibegarden/changes/a.json"), "apps/web/.vibegarden/asked/a.json");
  // The example the agent is given is one this reads
  const [example] = [...instruction("apps/web").matchAll(/```json\n([\s\S]*?)```/g)].map((m) => m[1]);
  assert.equal(readAsked(example).length, 4);
  assert.ok(instruction("apps/web").includes("`apps/web/.vibegarden/asked/`"));
});

test("numbers and quoted words the prompt hasn’t are taken off, and all is kept where there is no prompt", () => {
  const of = (more, words) => { const { after, how, who } = onlySaid(ask(more), words); return after ?? how ?? who; };
  assert.equal(of({ after: "20 MB" }, "limit uploads to 20mb"), "20 MB");
  assert.equal(of({ after: "20 MB" }, "make uploads smaller"), null);
  assert.equal(of({ after: "28 px" }, null), "28 px");
  assert.equal(of({ how: "larger, 28 px" }, "make it bigger"), "larger");
  assert.equal(of({ after: "3 tries" }, "lock it after three tries"), "3 tries");
  assert.equal(of({ after: "1,000" }, "allow 1000 rows"), "1,000");
  assert.equal(of({ after: "“Buy now”" }, "it should say Buy now"), "“Buy now”");
  assert.equal(of({ after: "“Buy now”" }, "a better label"), null);
});

test("values: the same however they are written, otherwise only where the two can be held together", () => {
  for (const [a, b, same] of [["20 MB", "20 mb", true], ["1 day", "24 hours", true], ["20 per category", "20", true], ["required", "optional", false], ["20 MB", "25 MB", false], ["$50", "$75", false],
    ["$50", "5000", null], ["20", "20 MB", null], ["20", "19", null], ["3 to 10", "10", null], ["admins", "members", null], [null, "1", null]]) assert.equal(sameValue(a, b), same, `${a}, ${b}`);
  assert.deepEqual(amountOf("at most 1,500"), { n: 1500, of: null });
});

test("logic is held against the engine’s line on the very code the agent points at", () => {
  assert.deepEqual(states([ask({ after: "20 MB" })], [rule()], [said()]), ["code"]);
  assert.deepEqual(states([ask({ how: "smaller" })], [rule()], [said()]), ["code"]);
  assert.deepEqual(states([ask({ how: "larger" })], [rule()], [said()]), ["agent"], "the other way is no finding");
  const other = rule({ after: "25 MB", code: { after: code(5, "const max = 25;", "25") } });
  assert.deepEqual(states([ask({ after: "20 MB" })], [other], [said({ copied: "max = 25" })]), ["other 25 MB"]);
  const fresh = rule({ before: null });
  assert.deepEqual([states([ask({ how: "new" })], [fresh], [said()]), states([ask({ how: "new, shows how much is left" })], [fresh], [said()])], [["code"], ["agent"]], "half of what was asked for is not it");
  // Not where anything speaks against it
  assert.deepEqual(states([ask({ after: "20 MB" })], [other], [said({ copied: "max = plan.free ?? 20" })]), ["agent"]);
  assert.deepEqual(states([ask({ after: "20 MB", who: "people on Free" })], [other], [said({ copied: "max = 25" })]), ["agent"], "whose limit it is isn’t known");
  assert.deepEqual(states([ask({ after: "20 MB" })], [other, { ...other, name: "Another" }], [said({ copied: "max = 25" })]), ["agent"], "two on the line");
  assert.deepEqual(states([ask({ after: "20 MB", who: "people on Free" })], [rule({ who: "people on Pro" })], [said()]), ["agent"]);
  // Another line of the file, another file, or no line of the agent's
  assert.deepEqual(states([ask({ after: "20 MB" })], [rule({ code: { after: code(9, "const max = 20;", "20") } })], [said()]), ["agent"]);
  assert.deepEqual(states([ask({ after: "20 MB" })], [rule({ file: "src/other.ts" })], [said()]), ["agent"]);
  assert.deepEqual(states([ask({ after: "20 MB" })], [rule()], [said({ asks: [[NOTE, "2"]] })]), ["unknown"]);
  assert.deepEqual(states([ask({ after: "20 MB" })], [rule()], [said({ asks: [["b.json", "1"]] })]), ["unknown"], "another note’s line by the same id");
});

test("the value itself, in the code that was added where the agent points, with the agent speaking of it", () => {
  const five = { name: "Locks after 5 tries", copied: "if (tries >= 5) lock();", gone: "if (tries >= 3) lock();" }, held = (more, its) => { const [a] = heldInCode([ask(more)], [], [said({ ...five, ...its })]); return a.state === "code" ? a.line : a.state; };
  assert.equal(held({ after: "5 tries" }), "if (tries >= 5) lock();");
  assert.equal(held({ after: "5 tries" }, { gone: "if (tries >= 5) warn();" }), "agent", "there before");
  assert.equal(held({ after: "5 tries" }, { name: "Locks after a few tries" }), "agent");
  assert.equal(held({ after: "5 tries" }, { on: { side: "before", lines: [4, 4] } }), "agent", "code that went");
  assert.equal(held({ how: "locked after 5 tries, and an email to the owner" }), "agent", "half of it");
  assert.equal(held({ after: "1" }, { name: "One, 1", copied: "limit(1)", gone: "" }), "agent", "in any code");
  assert.equal(held({ after: "100 MB" }, { name: "Refused over 100 MB", copied: "const MOST = 100 * 1024 * 1024;", gone: "" }), "const MOST = 100 * 1024 * 1024;");
  assert.equal(held({ after: "100 MB" }, { name: "Refused over 100 MB", copied: "const MOST = 100 * 1024;", gone: "" }), "agent", "a hundred of what");
  const range = { name: "Can be set from 3 to 10, and is 5 if not changed", copied: "const MOST = [3, 4, 5, 6, 7, 8, 9, 10];", gone: "" };
  assert.deepEqual([held({ after: "3 to 10" }, range), held({ after: "3 to 10, 5 by default" }, range), held({ after: "5 by default" }, range), held({ after: "5 by default" }, { ...range, copied: "defaultMost = 5" })], [range.copied, "agent", "agent", "defaultMost = 5"], "one line shows one value");
  assert.equal(held({ after: "Not selected" }, { name: "Says so", copied: "<b>\n  Not selected\n</b>", gone: "" }), "Not selected");
  assert.equal(held({ stays: true }), "agent");
});

test("what was to stay: said only where the code has it otherwise, for the same people", () => {
  const free = rule({ who: "people on Free" }), pro = rule({ who: "people on Pro", before: "500 MB", after: "100 MB", code: { after: code(6, "pro: 100", "100") } });
  const asked = [ask({ after: "20 MB", who: "people on Free" }), ask({ id: "2", who: "people on Pro", stays: true })];
  assert.deepEqual(states(asked, [free, pro], [said()]), ["code", "moved 100 MB"]);
  assert.deepEqual(states(asked, [free], [said()]), ["code", "unknown"]);
  assert.deepEqual(states(asked, [free, { ...pro, thing: "Seats" }], [said()]), ["code", "unknown"]);
});

const page = (...parts) => ({ styles: [{ c: "rgb(0, 0, 0)" }, { c: "rgb(255, 255, 255)", g: "rgb(22, 163, 74)" }], parts: [{ k: "page", p: -1, b: [0, 0, 1280, 900] }, ...parts.map((part) => ({ p: 0, s: 0, ...part }))] });
const title = { k: "heading", x: "Upload", b: [100, 100, 200, 40] }, buy = { k: "button", x: "Buy", b: [100, 300, 90, 40] };
const line = (text, before, after = before) => ({ text, before: before ? [before] : [], after: after ? [after] : [] });
const look = (more, lines, { sides = [page(title, buy), page(title, buy)], alike = null } = {}) => heldOnPage([{ ...ask(more), kind: "visual", state: "unknown", found: [] }], sides, [{ name: "Main", lines }], alike)[0];

test("a page’s looks are held against what the browser saw on that part, and only for the difference asked for", () => {
  const larger = line("Title larger, 18 → 24 px", title.b), label = line("“Buy” → “Get it”", buy.b);
  assert.deepEqual([look({ thing: "Title", how: "larger" }, [larger]).state, look({ thing: "Title", how: "larger" }, [larger]).at], ["seen", [0, 0]]);
  assert.equal(look({ thing: "Title", how: "smaller" }, [larger]).state, "unknown");
  assert.equal(look({ thing: "“Buy” button", how: "larger" }, [larger]).state, "unknown", "another part");
  assert.equal(look({ thing: "Title", after: "24 px" }, [larger]).state, "seen");
  const off = look({ thing: "Title", after: "28 px" }, [larger]);
  assert.deepEqual([off.state, off.is, off.not], ["other", "24 px", "28 px"]);
  assert.equal(look({ thing: "“Buy” button", after: "“Get it”" }, [label]).state, "seen");
  assert.deepEqual([look({ thing: "“Buy” button", after: "“Order”", checked: true }, [label]).is, look({ thing: "“Buy” button", after: "“Order”" }, [label]).state], ["“Get it”", "unknown"], "only words known to be the person’s");
  assert.equal(look({ thing: "“New” badge", how: "new" }, [line("“New” added", null, [400, 100, 40, 20])], { sides: [page(title), page(title, { k: "text", x: "New", b: [400, 100, 40, 20] })] }).state, "seen");
  assert.equal(look({ thing: "“Buy” dates", after: "“Get it”" }, [label]).state, "unknown", "something of the part, not the part");
  // All that was asked for, or it isn't said
  assert.equal(look({ thing: "Title", how: "larger, with an icon" }, [larger]).state, "unknown");
  assert.equal(look({ thing: "Title", how: "larger and under the menu" }, [larger]).state, "unknown");
  // Its words elsewhere than on a part that could be told: the one line that is about them
  assert.equal(look({ thing: "“News” section", how: "removed" }, [line("Section “News” removed", null, [0, 0, 9, 9])]).state, "seen");
  assert.equal(look({ thing: "Main headline", after: "“Ship faster”" }, [line("“Welcome” → “Ship faster”", title.b)]).state, "seen");
  // How it was asked for in words nothing here reads
  assert.equal(look({ thing: "Title", how: "friendlier" }, [larger]).state, "unknown");
  assert.equal(look({ thing: "Title", how: "larger" }, [larger], { sides: [page(title, { ...title, b: [100, 500, 200, 40] }), page(title, { ...title, b: [100, 500, 200, 40] })] }).state, "unknown", "two titles");
  assert.equal(look({ thing: "Title", stays: true }, [larger]).state, "unknown");
});

test("a colour that was named is the one the part is drawn in", () => {
  const green = { sides: [page(buy), page({ ...buy, s: 1 })] }, changed = [line("Button “Buy” colour changed", buy.b)];
  assert.equal(look({ thing: "“Buy” button", how: "green" }, changed, green).state, "seen");
  assert.equal(look({ thing: "“Buy” button", how: "blue" }, changed, green).state, "unknown");
  assert.equal(look({ thing: "“Buy” button", how: "another colour" }, changed, green).state, "seen");
});

test("a page that looks the same says so; one asked for on a phone says why it can’t be checked", () => {
  assert.equal(look({ thing: "Title", how: "larger" }, [], { alike: "same" }).state, "same");
  assert.equal(look({ thing: "Title", how: "larger" }, [], { alike: "unsure" }).state, "unknown");
  const shown = understoodShown(look({ thing: "menu", how: "closed on a phone" }, []), (r) => r);
  assert.deepEqual([shown.name, shown.want, shown.phone], ["Menu", "closed on a phone", true]);
  assert.equal(understoodShown(ask({ who: "people on Free", after: "20 MB" }), (r) => r).name, "Max upload size, for people on Free");
});

test("beside a change: read from the app’s folder by the note’s name, and never from what git holds", async (t) => {
  const repo = await tempFolder(t, "understood", {}), git = (...args) => execFileSync("git", ["-C", repo, ...args], { encoding: "utf8" }).trim();
  const write = async (path, text) => { await mkdir(dirname(join(repo, path)), { recursive: true }); await writeFile(join(repo, path), text); };
  git("init", "-q"); git("config", "user.email", "a@example.com"); git("config", "user.name", "A");
  await write("src/Upload.jsx", "export default function Upload() {\n  return <input maxLength={100} name=\"title\" />;\n}\n");
  await write(".vibegarden/.gitignore", withAskedIgnored(null));
  git("add", "-A"); git("commit", "-qm", "one");
  await write("src/Upload.jsx", "export default function Upload() {\n  return <input maxLength={60} name=\"title\" />;\n}\n");
  await write(NOTE, JSON.stringify({ lines: [{ kind: "logic", for: 1, says: "Titles are cut at 60 characters", file: "src/Upload.jsx", code: "maxLength={60}" }] }));
  const asked = { asked: [{ id: 1, kind: "logic", thing: "Title length", after: "60" }, { id: 2, kind: "logic", thing: "Drafts", how: "new" }] };
  await write(askedPath(NOTE), JSON.stringify(asked));
  git("add", "-A"); git("commit", "-qm", "two");
  assert.ok(!git("ls-files").includes("asked/"), "git holds none of it");
  const store = { key: (...parts) => JSON.stringify(parts), rules: () => undefined, setRules: async () => {} };
  const versions = ["HEAD~1", "HEAD"].map((rev) => ({ rev: git("rev-parse", rev), key: rev })), entry = { id: "c", kind: "prompt", text: "Titles: 60 characters at most, and keep drafts", files: [{ path: "src/Upload.jsx" }], notes: [{ path: NOTE, blob: git("rev-parse", `HEAD:${NOTE}`) }] };
  const between = async (notes, given = entry) => { const rules = createRules({ repo, app: null, out: repo, store, scan: () => null, notes: () => notes }), found = await rules.between(given, versions); return [rules.asked(found), found]; };
  const [held, rules] = await between(true);
  assert.deepEqual(held.map((a) => [a.thing, a.after ?? a.how, a.state]), [["Title length", "60", "code"], ["Drafts", "new", "unknown"]]);
  assert.ok(held[0].found.some((r) => r.kind !== "agent") ? rules.some((r) => r.asked?.includes(0)) : held[0].line === "maxLength={60}", JSON.stringify(held[0]));
  assert.ok(!JSON.stringify(rules).includes("copied"));
  assert.deepEqual((await between(false))[0], [], "with the setting off");
  const [unsaid] = (await between(true, { ...entry, text: "Shorter titles" }))[0];
  assert.deepEqual([unsaid.thing, unsaid.after, unsaid.state], ["Title length", null, "agent"], "a value the person never gave is the agent’s own");
});

test("the folder is kept out of git by a line of its own, once", () => {
  assert.equal(withAskedIgnored(null), "asked/\n");
  assert.equal(withAskedIgnored("asked/\n"), null);
  assert.equal(withAskedIgnored("tmp\n/asked\n"), null);
  assert.equal(withAskedIgnored("tmp"), "tmp\nasked/\n");
});

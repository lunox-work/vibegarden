import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, mkdir, writeFile, rm, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readPrompts, projectKey } from "../src/transcripts.mjs";

// A Claude Code home with one project folder for the app, written line by
// line as Claude Code writes its transcripts
async function setup(t) {
  const base = await realpath(await mkdtemp(join(tmpdir(), "vibegarden-transcripts-")));
  t.after(() => rm(base, { recursive: true, force: true }));
  const app = join(base, "my.app"), home = join(base, "claude");
  await mkdir(join(app, "src"), { recursive: true });
  const dir = join(home, "projects", app.replace(/[\\/]/g, "-"));
  await mkdir(dir, { recursive: true });
  const session = async (id, entries, sub = {}) => {
    await writeFile(join(dir, `${id}.jsonl`), entries.map((e) => (typeof e === "string" ? e : JSON.stringify({ sessionId: id, ...e }))).join("\n") + "\n");
    for (const [name, lines] of Object.entries(sub)) {
      const at = join(dir, id, "subagents", "agent");
      await mkdir(at, { recursive: true });
      await writeFile(join(at, `${name}.jsonl`), lines.map((e) => JSON.stringify({ sessionId: id, isSidechain: true, ...e })).join("\n") + "\n");
    }
  };
  return { base, app, home, dir, session };
}

let n = 0;
const human = { kind: "human" };
const prompt = (app, at, content, extra = {}) => ({ type: "user", uuid: `u${++n}`, timestamp: at, cwd: app, gitBranch: "main", origin: human, message: { role: "user", content }, ...extra });
const tool = (at, name, input) => ({ type: "assistant", uuid: `a${++n}`, timestamp: at, message: { role: "assistant", content: [{ type: "tool_use", id: `t${n}`, name, input }] } });
const result = (app, at) => ({ type: "user", uuid: `r${++n}`, timestamp: at, cwd: app, message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "ok" }] } });
// An edit that went through, as Claude Code records its result
const HUNK = { oldStart: 1, oldLines: 1, newStart: 1, newLines: 1, lines: ["-a", "+b"] };
const edited = (app, at, filePath, extra = {}) => ({ type: "user", uuid: `r${++n}`, timestamp: at, cwd: app,
  message: { role: "user", content: [{ type: "tool_result", tool_use_id: `t${n}`, content: "ok" }] },
  toolUseResult: { filePath, structuredPatch: [HUNK], originalFile: null, ...extra } });

test("projectKey spells a folder as Claude Code names its project folder", () => {
  assert.equal(projectKey("/Users/sam/Repos/my-app"), "-Users-sam-Repos-my-app");
  assert.equal(projectKey("/Users/sam/my.app"), projectKey("/Users/sam/my-app"));
});

test("the person's prompts, each with the files its turn edited", async (t) => {
  const { app, home, session } = await setup(t);
  await session("s1", [
    { type: "session-owner" },
    prompt(app, "2026-12-01T10:00:00.000Z", "Make the pricing page friendlier"),
    tool("2026-12-01T10:00:05.000Z", "Edit", { file_path: join(app, "src/Pricing.tsx"), old_string: "a", new_string: "b" }),
    edited(app, "2026-12-01T10:00:06.000Z", join(app, "src/Pricing.tsx")),
    result(app, "2026-12-01T10:00:06.500Z"),
    edited(app, "2026-12-01T10:00:07.000Z", join(app, "src/Plan.tsx"), { type: "create", content: "x\n", structuredPatch: [] }),
    // A failed edit has no result: it changed nothing
    tool("2026-12-01T10:00:08.000Z", "Edit", { file_path: join(app, "src/Failed.tsx"), old_string: "b", new_string: "c" }),
    edited(app, "2026-12-01T10:00:08.500Z", join(app, "src/Pricing.tsx")),
    edited(app, "2026-12-01T10:00:09.000Z", "/somewhere/else/notes.md", { type: "create", content: "x" }),
    "{not json",
    prompt(app, "2026-12-01T11:00:00.000Z", [{ type: "text", text: "What does the footer link to?" }]),
    tool("2026-12-01T11:00:02.000Z", "Bash", { command: "sed -i '' s/a/b/ src/Footer.tsx" }),
    prompt(app, "2026-12-01T12:00:00.000Z", [{ type: "image", source: {} }, { type: "text", text: "<ide_selection>lines 1-3</ide_selection>Match this screenshot<browser_instruction># Claude in Chrome…</browser_instruction>" }]),
    edited(app, "2026-12-01T12:00:03.000Z", join(app, "src/Home.tsx")),
  ]);
  const { prompts, sessions } = await readPrompts(app, { home });
  assert.equal(sessions, 1);
  assert.deepEqual(prompts.map((p) => p.text), ["Make the pricing page friendlier", "What does the footer link to?", "Match this screenshot"]);
  const [first, second, third] = prompts;
  assert.deepEqual(first.edits, ["src/Plan.tsx", "src/Pricing.tsx"]);
  assert.equal(first.at, "2026-12-01T10:00:00.000Z");
  assert.equal(first.session, "s1");
  assert.equal(first.branch, "main");
  assert.equal(first.shell, false);
  assert.equal(first.cwd, "");
  assert.deepEqual(first.changes, [
    { path: "src/Pricing.tsx", at: "2026-12-01T10:00:06.000Z", hunks: [HUNK] },
    { path: "src/Plan.tsx", at: "2026-12-01T10:00:07.000Z", hunks: [], content: "x\n" },
    { path: "src/Pricing.tsx", at: "2026-12-01T10:00:08.500Z", hunks: [HUNK] },
  ]);
  assert.deepEqual(second.edits, []);
  assert.equal(second.shell, true);
  assert.deepEqual(second.commands, ["sed -i '' s/a/b/ src/Footer.tsx"]);
  assert.equal(third.images, 1);
  assert.deepEqual(third.edits, ["src/Home.tsx"]);
});

test("what isn't the person's own prompt is left out", async (t) => {
  const { app, home, session } = await setup(t);
  const older = (at, content) => { const p = prompt(app, at, content); delete p.origin; return p; };
  await session("s1", [
    prompt(app, "2026-12-01T10:00:00.000Z", "Real one"),
    prompt(app, "2026-12-01T10:01:00.000Z", "Caveat: the messages below…", { isMeta: true }),
    prompt(app, "2026-12-01T10:02:00.000Z", "<command-name>/clear</command-name>"),
    prompt(app, "2026-12-01T10:03:00.000Z", "A task finished", { origin: { kind: "task-notification" } }),
    prompt(app, "2026-12-01T10:04:00.000Z", "Inside a subagent", { isSidechain: true }),
    prompt(app, "2026-12-01T10:05:00.000Z", "<ide_selection>only a selection</ide_selection>"),
    older("2026-12-01T10:06:00.000Z", "This session is being continued from a previous conversation…"),
    older("2026-12-01T10:07:00.000Z", "[Request interrupted by user]"),
    older("2026-12-01T10:08:00.000Z", "An older Claude Code has no origin"),
    prompt(app, "2026-12-01T10:09:00.000Z", "Real one", { uuid: "u1-copy" }),
  ]);
  // A resumed session repeats earlier lines with the same uuid
  const first = prompt(app, "2026-12-01T10:00:00.000Z", "Real one");
  await session("s2", [{ ...first, uuid: "dup" }]);
  await session("s3", [{ ...first, uuid: "dup" }]);
  const { prompts } = await readPrompts(app, { home });
  assert.deepEqual(prompts.map((p) => p.text), ["Real one", "Real one", "An older Claude Code has no origin", "Real one"]);
});

test("a subagent's edits belong to the prompt whose turn it ran in", async (t) => {
  const { app, home, session } = await setup(t);
  await session("s1", [
    prompt(app, "2026-12-01T10:00:00.000Z", "First"),
    prompt(app, "2026-12-01T11:00:00.000Z", "Second"),
  ], { helper: [
    prompt(app, "2026-12-01T11:00:01.000Z", "You are a helper"),
    edited(app, "2026-12-01T11:00:02.000Z", join(app, "src/New.tsx"), { type: "create", content: "x" }),
  ] });
  const { prompts } = await readPrompts(app, { home });
  assert.deepEqual(prompts.map((p) => [p.text, p.edits]), [["First", []], ["Second", ["src/New.tsx"]]]);
});

test("each prompt's checkpoints, by its id wherever the line falls", async (t) => {
  const { app, home, session } = await setup(t);
  const p1 = prompt(app, "2026-12-01T10:00:00.000Z", "Add a FAQ"), p2 = prompt(app, "2026-12-01T11:00:00.000Z", "and a contact line");
  const snap = (id, files) => ({ type: "file-history-snapshot", messageId: id, snapshot: { messageId: id, trackedFileBackups: files, timestamp: "x" }, isSnapshotUpdate: false });
  const delta = (id, path, name) => ({ type: "file-history-delta", messageId: "m", snapshotMessageId: id, trackingPath: path, backup: { backupFileName: name, version: 1 } });
  await session("s1", [
    p1, snap(p1.uuid, {}), delta(p1.uuid, "src/About.tsx", "abc@v1"),
    edited(app, "2026-12-01T10:00:05.000Z", join(app, "src/About.tsx")),
    p2, snap(p2.uuid, { "src/About.tsx": { backupFileName: "abc@v2", version: 2 } }),
    edited(app, "2026-12-01T11:00:05.000Z", join(app, "src/Contact.tsx")),
    delta(p2.uuid, "src/Contact.tsx", null),
    delta(p2.uuid, "../elsewhere.md", "zzz@v1"),
  ]);
  const { prompts } = await readPrompts(app, { home });
  assert.deepEqual(prompts.map((p) => [p.snapshot, p.deltas]), [
    [{}, { "src/About.tsx": "abc@v1" }],
    [{ "src/About.tsx": "abc@v2" }, { "src/Contact.tsx": null }],
  ]);
});

test("a turn the garden started has its own checkpoints, though they name the last prompt typed", async (t) => {
  const { app, home, session } = await setup(t);
  const typed = prompt(app, "2026-12-01T10:00:00.000Z", "Hello"), sent = prompt(app, "2026-12-01T10:05:00.000Z", "Make it bigger"), next = prompt(app, "2026-12-01T10:10:00.000Z", "Thanks");
  const snap = (id) => ({ type: "file-history-snapshot", messageId: id, snapshot: { messageId: id, trackedFileBackups: {} } });
  const delta = (id, at, path, name) => ({ type: "file-history-delta", snapshotMessageId: id, timestamp: at, trackingPath: path, backup: { backupFileName: name, version: 1 } });
  await session("s1", [
    typed, snap(typed.uuid), delta(typed.uuid, "2026-12-01T10:00:04.000Z", "src/Home.tsx", "home@v1"),
    sent, delta(typed.uuid, "2026-12-01T10:05:04.000Z", "src/About.tsx", "about@v1"),
    // One with a checkpoint of its own is as Claude Code says, late or not
    next, snap(next.uuid), delta(typed.uuid, "2026-12-01T10:10:04.000Z", "src/Late.tsx", "late@v1"),
  ]);
  const { prompts } = await readPrompts(app, { home });
  assert.deepEqual(prompts.map((p) => p.deltas), [{ "src/Home.tsx": "home@v1", "src/Late.tsx": "late@v1" }, { "src/About.tsx": "about@v1" }, {}]);
});

test("an edit's lines have the tabs the file has, which Claude Code writes as spaces", async (t) => {
  const { app, home, session } = await setup(t);
  const was = "a\n\t\tmax: 8,\n\tb\n  two\n", hunk = { oldStart: 1, oldLines: 4, newStart: 1, newLines: 5, lines: [" a", "-    max: 8,", "+    max: 10,", "+      deep: $&,", "   b", "   two"] };
  const edit = (at, extra) => edited(app, at, join(app, "src/a.ts"), { structuredPatch: [hunk], originalFile: was, oldString: "\t\tmax: 8,", newString: "\t\tmax: 10,\n\t\t\tdeep: $&,", ...extra });
  await session("s1", [prompt(app, "2026-12-01T10:00:00.000Z", "Up to 10"), edit("2026-12-01T10:00:05.000Z"),
    edit("2026-12-01T10:00:06.000Z", { originalFile: null }), edit("2026-12-01T10:00:07.000Z", { newString: "\t\tmax: 12," })]);
  const { prompts: [p] } = await readPrompts(app, { home });
  assert.deepEqual(p.changes.map((c) => c.hunks[0].lines), [[" a", "-\t\tmax: 8,", "+\t\tmax: 10,", "+\t\t\tdeep: $&,", " \tb", "   two"], hunk.lines, hunk.lines], "as written where the file isn’t there, or doesn’t agree");
});

test("only sessions run in the app: not a sibling folder, not a repository inside it", async (t) => {
  const { app, home, base, session } = await setup(t);
  await mkdir(join(app, "lab", "other", ".git"), { recursive: true });
  const inner = join(app, "lab", "other");
  await session("s1", [prompt(app, "2026-12-01T10:00:00.000Z", "In the app")]);
  await session("s2", [prompt(inner, "2026-12-01T10:00:00.000Z", "In a repository inside it")]);
  const sibling = join(base, "my.app-two");
  const dir2 = join(home, "projects", sibling.replace(/[\\/]/g, "-"));
  await mkdir(dir2, { recursive: true });
  await writeFile(join(dir2, "s3.jsonl"), JSON.stringify(prompt(sibling, "2026-12-01T10:00:00.000Z", "Next door")) + "\n");
  // A subfolder of the app gets its own project folder
  const sub = join(app, "src");
  const dir3 = join(home, "projects", sub.replace(/[\\/]/g, "-"));
  await mkdir(dir3, { recursive: true });
  await writeFile(join(dir3, "s4.jsonl"), JSON.stringify(prompt(sub, "2026-12-01T10:30:00.000Z", "From src")) + "\n");
  const { prompts, sessions } = await readPrompts(app, { home });
  assert.deepEqual(prompts.map((p) => p.text), ["In the app", "From src"]);
  assert.equal(sessions, 2);
});

test("no transcripts is an empty list, never an error", async (t) => {
  const { app, base } = await setup(t);
  assert.deepEqual(await readPrompts(app, { home: join(base, "nowhere") }), { sessions: 0, prompts: [], homeOf: new Map(), read: {} });
});

test("a line is whole however the file is read: CRLF, no last newline, longer than a chunk or too long to keep", async (t) => {
  const { app, home, dir } = await setup(t);
  const line = (at, words) => JSON.stringify({ sessionId: "s1", ...prompt(app, at, words) });
  const long = `Long ${"é".repeat(2 * 1024 * 1024)}`;
  await writeFile(join(dir, "s1.jsonl"), [
    line("2026-12-01T10:00:00.000Z", "Ends in CRLF"),
    line("2026-12-01T10:01:00.000Z", long),
    line("2026-12-01T10:02:00.000Z", `Too long ${"x".repeat(9 * 1024 * 1024)}`),
    line("2026-12-01T10:03:00.000Z", "No newline after it"),
  ].join("\r\n"));
  const { prompts } = await readPrompts(app, { home });
  assert.deepEqual(prompts.map((p) => p.text), ["Ends in CRLF", long, "No newline after it"]);
});

test("a session that stands as it was read is not read again, and its prompts still count as seen", async (t) => {
  const { app, home, dir, session } = await setup(t);
  const first = prompt(app, "2026-12-01T10:00:00.000Z", "First");
  await session("s1", [first]);
  const once = await readPrompts(app, { home });
  assert.deepEqual(once.prompts.map((p) => p.text), ["First"]);
  assert.deepEqual((await readPrompts(app, { home, read: once.read })).prompts, []);
  // Resumed in a second file, which repeats the first prompt
  await session("s2", [first, prompt(app, "2026-12-01T11:00:00.000Z", "Second")]);
  const then = await readPrompts(app, { home, read: once.read });
  assert.deepEqual(then.prompts.map((p) => p.text), ["Second"]);
  // Written again, or a subagent's file beside it: read once more
  await session("s1", [first], { a1: [edited(app, "2026-12-01T10:00:05.000Z", join(app, "src/About.tsx"))] });
  const [again] = (await readPrompts(app, { home, read: then.read })).prompts;
  assert.deepEqual([again.text, again.edits], ["First", ["src/About.tsx"]]);
});

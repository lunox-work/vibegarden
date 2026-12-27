import assert from "node:assert/strict";
import { test } from "node:test";
import { execFile } from "node:child_process";
import { appendFile, mkdtemp, mkdir, writeFile, readFile, readdir, rm, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { syncArchive, readArchive, readBlob, blobHash, stableJson } from "../src/archive.mjs";

const exec = promisify(execFile);

// An app in git, and a Claude Code home with one session that edited it:
// a FAQ added to About (its backup before the edit), then a fee question
// (About backed up again at the second prompt), and a note in an ignored
// folder
async function setup(t) {
  const base = await realpath(await mkdtemp(join(tmpdir(), "vibegarden-archive-")));
  t.after(() => rm(base, { recursive: true, force: true }));
  const app = join(base, "app"), home = join(base, "claude"), dir = join(base, "out", "changes");
  await mkdir(join(app, "src"), { recursive: true });
  await exec("git", ["init", "-q", app]);
  await writeFile(join(app, ".gitignore"), "notes/\n");
  const project = join(home, "projects", app.replace(/[\\/]/g, "-"));
  const backups = join(home, "file-history", "s1");
  await mkdir(project, { recursive: true });
  await mkdir(backups, { recursive: true });
  await writeFile(join(backups, "about@v1"), "<About />\n");
  await writeFile(join(backups, "about@v2"), "<About />\n<Faq />\n");
  const hunk = { oldStart: 1, oldLines: 1, newStart: 1, newLines: 2, lines: [" <About />", "+<Faq />"] };
  const line = (o) => JSON.stringify({ sessionId: "s1", cwd: app, ...o });
  const lines = [
    line({ type: "user", uuid: "p1", timestamp: "2026-12-01T10:00:00.000Z", origin: { kind: "human" }, message: { content: "Add a FAQ to About" } }),
    line({ type: "file-history-snapshot", messageId: "p1", snapshot: { trackedFileBackups: {} } }),
    line({ type: "file-history-delta", snapshotMessageId: "p1", trackingPath: "src/About.tsx", backup: { backupFileName: "about@v1" } }),
    line({ type: "user", uuid: "r1", timestamp: "2026-12-01T10:00:05.000Z", message: { content: [{ type: "tool_result" }] }, toolUseResult: { filePath: join(app, "src/About.tsx"), structuredPatch: [hunk] } }),
    line({ type: "user", uuid: "r2", timestamp: "2026-12-01T10:00:06.000Z", message: { content: [{ type: "tool_result" }] }, toolUseResult: { type: "create", filePath: join(app, "notes/todo.md"), content: "x", structuredPatch: [] } }),
    line({ type: "user", uuid: "p2", timestamp: "2026-12-01T10:05:00.000Z", origin: { kind: "human" }, message: { content: "ok, add one about fees" } }),
    line({ type: "file-history-snapshot", messageId: "p2", snapshot: { trackedFileBackups: { "src/About.tsx": { backupFileName: "about@v2" } } } }),
  ];
  await writeFile(join(project, "s1.jsonl"), `${lines.join("\n")}\n`);
  return { app, home, dir, project, backups };
}

test("blobs are named as git names them", async () => {
  const { stdout } = await exec("sh", ["-c", "printf 'hello\\n' | git hash-object --stdin"]);
  assert.equal(blobHash("hello\n"), stdout.trim());
});

test("stable JSON: the same data gives the same bytes, keys in order", () => {
  assert.equal(stableJson({ b: 1, a: { d: [{ z: 1, y: 2 }], c: null } }), stableJson({ a: { c: null, d: [{ y: 2, z: 1 }] }, b: 1 }));
});

test("the archive keeps each prompt, its hunks and its checkpoints as blobs, and outlives Claude Code's copy", async (t) => {
  const { app, home, dir, project, backups } = await setup(t);
  assert.deepEqual(await syncArchive(app, dir, { home }), { sessions: 1, blobs: 2 });
  const [session] = await readArchive(dir);
  assert.equal(session.session, "s1");
  const [p1, p2] = session.prompts;
  assert.equal(p1.text, "Add a FAQ to About");
  assert.deepEqual(p1.edits, ["src/About.tsx"], "a file git ignores is not kept");
  assert.deepEqual(p1.changes.map((c) => c.path), ["src/About.tsx"]);
  assert.deepEqual(p1.deltas, { "src/About.tsx": blobHash("<About />\n") });
  assert.deepEqual(p2.snapshot, { "src/About.tsx": blobHash("<About />\n<Faq />\n") });
  assert.equal(await readBlob(dir, p2.snapshot["src/About.tsx"]), "<About />\n<Faq />\n");

  const before = await readFile(join(dir, "sessions", "s1.json"), "utf8");
  assert.deepEqual(await syncArchive(app, dir, { home }), { sessions: 0, blobs: 0 }, "nothing new, nothing written");

  // Claude Code deletes the transcript and its backups: the copy stays
  await rm(project, { recursive: true });
  await rm(backups, { recursive: true });
  await syncArchive(app, dir, { home });
  assert.equal(await readFile(join(dir, "sessions", "s1.json"), "utf8"), before);
  assert.equal((await readdir(join(dir, "blobs"))).length, 2);
});

test("VIBEGARDEN_PROMPTS=0 copies nothing", async (t) => {
  const { app, home, dir } = await setup(t);
  process.env.VIBEGARDEN_PROMPTS = "0";
  t.after(() => { delete process.env.VIBEGARDEN_PROMPTS; });
  assert.deepEqual(await syncArchive(app, dir, { home }), { sessions: 0, blobs: 0 });
  assert.deepEqual(await readArchive(dir), []);
});

test("sessions from a second Claude home are read, their checkpoints from that home", async (t) => {
  const { app, home, dir } = await setup(t);
  const empty = join(home, "..", "own-claude");
  // The person's own home has nothing for this app; the second has the session
  assert.deepEqual(await syncArchive(app, dir, { home: [empty, home] }), { sessions: 1, blobs: 2 });
  const [p1] = (await readArchive(dir))[0].prompts;
  assert.deepEqual(p1.deltas, { "src/About.tsx": blobHash("<About />\n") }, "the backup came from the session's own home");
});

test("a session copied once is read again when it grows, or when the copy is gone", async (t) => {
  const { app, home, dir, project } = await setup(t);
  await syncArchive(app, dir, { home });
  const file = join(dir, "sessions", "s1.json");
  const before = await readFile(file, "utf8");

  await appendFile(join(project, "s1.jsonl"), `${JSON.stringify({ sessionId: "s1", cwd: app, type: "user", uuid: "p3", timestamp: "2026-12-01T10:09:00.000Z", origin: { kind: "human" }, message: { content: "And a footer" } })}\n`);
  assert.equal((await syncArchive(app, dir, { home })).sessions, 1);
  assert.deepEqual((await readArchive(dir))[0].prompts.map((p) => p.id), ["p1", "p2", "p3"]);

  await rm(join(dir, "sessions"), { recursive: true });
  assert.equal((await syncArchive(app, dir, { home })).sessions, 1);
  assert.equal((await readArchive(dir))[0].prompts.length, 3);
  assert.notEqual(await readFile(file, "utf8"), before);
});

test("a session copied by an older Vibegarden is read again: a checkpoint goes to the turn it is of, and nothing else is lost", async (t) => {
  const { app, home, dir, project } = await setup(t);
  await writeFile(join(home, "file-history", "s1", "home@v1"), "<Home />\n");
  const line = (o) => `${JSON.stringify({ sessionId: "s1", cwd: app, ...o })}\n`;
  await appendFile(join(project, "s1.jsonl"), line({ type: "user", uuid: "p3", timestamp: "2026-12-01T10:09:00.000Z", origin: { kind: "human" }, message: { content: "Sent from the garden" } })
    + line({ type: "file-history-delta", snapshotMessageId: "p2", timestamp: "2026-12-01T10:09:05.000Z", trackingPath: "src/Home.tsx", backup: { backupFileName: "home@v1" } }));
  await syncArchive(app, dir, { home });
  const file = join(dir, "sessions", "s1.json"), right = await readFile(file, "utf8"), old = JSON.parse(right), home1 = { "src/Home.tsx": blobHash("<Home />\n") };
  assert.deepEqual(old.prompts.map((p) => p.deltas), [{ "src/About.tsx": blobHash("<About />\n") }, {}, home1]);
  // As 0.6.16 left it
  old.prompts[1].deltas = home1;
  old.prompts[2].deltas = {};
  old.prompts.unshift({ ...old.prompts[0], id: "p0", at: "2026-12-01T09:00:00.000Z", text: "One Claude Code no longer has" });
  await writeFile(file, stableJson(old));
  const read = JSON.parse(await readFile(join(dir, "read.json"), "utf8"));
  await writeFile(join(dir, "read.json"), stableJson({ ...read, version: 1 }));
  await syncArchive(app, dir, { home });
  const [{ prompts }] = await readArchive(dir);
  assert.deepEqual(prompts.map((p) => [p.id, Object.keys(p.deltas)]), [["p0", ["src/About.tsx"]], ["p1", ["src/About.tsx"]], ["p2", []], ["p3", ["src/Home.tsx"]]]);
});

// The Claude Code hooks: each decision as a plain call, then the script as
// Claude Code runs it, with JSON on stdin
import assert from "node:assert/strict";
import { test } from "node:test";
import { spawn } from "node:child_process";
import { mkdtemp, mkdir, readFile, realpath, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { appSourceFile, BATCH_MS, EDIT_REASON, editDecision, recordingCommand, runHook, STOP_ANSWER, stopAnswer, sourceFiles, startCommand, START_PLACEHOLDER, stopDecision, turnFile } from "../src/hooks.mjs";

const T0 = Date.parse("2026-12-10T03:00:00.000Z");
const iso = (ms) => new Date(ms).toISOString();
const pair = (id, { created = T0 + 1000, before = created + 500, after = null } = {}) => ({
  id, name: id, createdAt: iso(created), before: { status: "passed", complete: true, at: iso(before) }, after: after === null ? null : { status: "passed", complete: true, at: iso(after) },
});
const file = (path, mtimeMs) => ({ path, mtimeMs });
const turn = { startedAt: T0, gated: false };

// ---------- Which files count ------------------------------------------------------------------
test("only the app's own source files are held to recording", () => {
  const app = "/repo/apps/web";
  for (const f of ["/repo/apps/web/src/Pricing.tsx", "/repo/apps/web/src/lib/price.ts", "/repo/apps/web/vite.config.ts", "src/main.jsx"]) assert.ok(appSourceFile(app, f), f);
  for (const f of [
    "/repo/apps/api/src/index.ts", "/repo/README.md", "/repo/apps/web/.vibegarden/tests.generated.json", "/repo/apps/web/.vibegarden/x.ts",
    "/repo/apps/web/src/Pricing.test.tsx", "/repo/apps/web/e2e/pricing.spec.ts", "/repo/apps/web/src/types.d.ts", "/repo/apps/web/node_modules/x/index.js",
    "/repo/apps/web/dist/main.js", "/repo/apps/web/src/routeTree.gen.ts", "/repo/apps/web/playwright.config.ts", "/repo/apps/web/src/data.json", "/repo/apps/web", "", null, undefined,
  ]) assert.equal(appSourceFile(app, f), null, String(f));
  assert.equal(appSourceFile(app, "/repo/apps/web/src/Pricing.tsx"), "src/Pricing.tsx");
});

// ---------- The edit check ---------------------------------------------------------------------
test("edit: the first source edit with no change open is refused once a turn", () => {
  assert.deepEqual(editDecision({ state: turn, pairs: [] }), { deny: EDIT_REASON });
  assert.equal(editDecision({ state: { ...turn, gated: true, gatedAt: T0 }, pairs: [], now: T0 + 5000 }), null, "a second try goes through");
  assert.deepEqual(editDecision({ state: { ...turn, gated: true, gatedAt: T0 }, pairs: [], now: T0 + 200 }), { deny: EDIT_REASON }, "an edit sent in the same batch is refused with the first");
  assert.equal(editDecision({ state: turn, pairs: [pair("open-0001", { created: T0 - 864e5 })] }), null, "a change left open in an earlier turn lets edits pass");
  assert.equal(editDecision({ state: turn, pairs: [pair("done-0001", { after: T0 + 3000 })] }), null, "a change begun this turn lets edits pass");
  assert.deepEqual(editDecision({ state: turn, pairs: [pair("old-0001", { created: T0 - 864e5, after: T0 - 864e5 + 9000 })] }), { deny: EDIT_REASON }, "a finished change from an earlier turn doesn't count");
  assert.match(EDIT_REASON, /npx vibegarden before <test id> --name "<the change in three to five words>"/);
  assert.match(EDIT_REASON, /won't be stopped twice in one turn/);
  assert.match(EDIT_REASON, /with any edits you sent together with it: they were refused too/);
});

// ---------- The stop check ---------------------------------------------------------------------
test("stop: an open change is asked for its after side once the app was edited after its before side", () => {
  const open = pair("popular-badge-0b1c", { before: T0 + 2000 });
  const asked = stopDecision({ state: turn, pairs: [open], files: [file("src/Pricing.tsx", T0 + 5000)] });
  assert.equal(asked.block, "Vibegarden: change popular-badge-0b1c is waiting for its after side. When the app shows the finished change, run `npx vibegarden after`, and end your reply with its Before, After and See it lines.");
  assert.equal(stopDecision({ state: turn, pairs: [open], files: [file("src/Pricing.tsx", T0 + 1000)] }), null, "begun, then a question before any edit: left alone");
  // An open change from an earlier turn, edited in this one
  const older = pair("older-aaaa", { created: T0 - 864e5, before: T0 - 864e5 + 500 });
  assert.match(stopDecision({ state: turn, pairs: [older], files: [file("src/a.ts", T0 + 10)] }).block, /change older-aaaa is waiting/);
  // Several open: the newest, named with --id
  assert.match(stopDecision({ state: turn, pairs: [open, older], files: [file("src/a.ts", T0 + 9000)] }).block, /`npx vibegarden after --id popular-badge-0b1c`/);
});

test("stop: a change finished this turn and edited again is recorded again; untouched, it ends the turn", () => {
  const done = pair("annual-savings-3f9a", { before: T0 + 2000, after: T0 + 8000 });
  assert.equal(stopDecision({ state: turn, pairs: [done], files: [file("src/Pricing.tsx", T0 + 7000)] }), null);
  assert.equal(stopDecision({ state: turn, pairs: [done], files: [file("src/Pricing.tsx", T0 + 9000)] }).block,
    "Vibegarden: the app changed after change annual-savings-3f9a was recorded. Run `npx vibegarden after --again`, and end your reply with its Before, After and See it lines.");
});

test("stop: source files changed and nothing recorded gets the fallback from a copy of the last commit", () => {
  const files = [file("src/Pricing.tsx", T0 + 10), file("src/a.ts", T0 + 20), file("src/b.ts", T0 + 30), file("src/c.ts", T0 + 40), file("src/old.ts", T0 - 10)];
  const { block } = stopDecision({ state: turn, pairs: [], files, start: "npx vite --port {port} --strictPort" });
  assert.match(block, /^Vibegarden: this turn changed 4 of the app's files \(src\/Pricing\.tsx, src\/a\.ts, src\/b\.ts and 1 more\) and no change was recorded\./);
  assert.match(block, /`npx vibegarden before <test id> --at HEAD`/, "a known command isn't spelled out: the bash hook approves this shape");
  assert.ok(recordingCommand("npx vibegarden before pricing.badge --at HEAD"));
  assert.match(block, /where it can't work, say in your reply that the change was not recorded and why/);
  assert.match(stopDecision({ state: turn, pairs: [], files: [file("src/a.ts", T0 + 1)] }).block, /changed 1 of the app's files \(src\/a\.ts\)/);
  assert.ok(stopDecision({ state: turn, pairs: [], files: [file("src/a.ts", T0 + 1)] }).block.includes(`--at HEAD --start "${START_PLACEHOLDER}"`), "an app vibegarden can't start names --start");
  assert.equal(stopDecision({ state: turn, pairs: [], files: [file("src/old.ts", T0 - 10)] }), null, "nothing changed this turn");
  // Only changes from earlier turns, all finished: still nothing recorded this turn
  const old = pair("old-0001", { created: T0 - 864e5, before: T0 - 864e5 + 500, after: T0 - 864e5 + 900 });
  assert.match(stopDecision({ state: turn, pairs: [old], files: [file("src/a.ts", T0 + 1)] }).block, /no change was recorded/);
});

// ---------- The recording commands -------------------------------------------------------------
test("bash: the recording commands are approved in their exact shapes, and nothing else", async () => {
  const pass = [
    "npx vibegarden before pricing.custom.most-popular",
    'npx vibegarden before pricing.custom.most-popular --name "Most popular badge"',
    "npx vibegarden before pricing.badge --name 'Most popular badge'",
    "npx vibegarden before pricing.badge --name Badge",
    "npx vibegarden before pricing.badge --at HEAD",
    "npx vibegarden before pricing.badge --at HEAD~1 --name 'Badge'",
    'npx vibegarden before pricing.badge --name "Badge" --at origin/main 2>&1',
    "npx vibegarden after", "npx vibegarden after --again", "npx vibegarden after --id popular-badge-0b1c",
    "npx vibegarden after --again --id popular-badge-0b1c", "npx vibegarden after --id popular-badge-0b1c --again",
    "npx vibegarden after 2>&1", "  npx vibegarden after  ", "npx  vibegarden  after",
    'npx vibegarden before help.title --name "It\'s 100% done!"',
    "npx vibegarden --help", "npx vibegarden help", "npx vibegarden before --help", "npx vibegarden after -h", "npx vibegarden --help 2>&1",
  ];
  for (const command of pass) assert.ok(recordingCommand(command), command);
  const refuse = [
    "npx vibegarden before a --reset 'rm -rf x'", "npx vibegarden after --reset x", "npx vibegarden before a --at HEAD --start x",
    'npx vibegarden before a --at HEAD --start "sh -c x"', "npx vibegarden before a --at HEAD --install x", "npx vibegarden before a --allow-writes",
    "npx vibegarden before a --url http://localhost:1", "npx vibegarden after --out /tmp/x", "npx vibegarden before a --out /tmp/x",
    "npx vibegarden test", "npx vibegarden", "npx vibegarden init --yes", "npx vibegarden signin",
    "npx vibegarden after; rm -rf x", "npx vibegarden after && x", "npx vibegarden after || x", "npx vibegarden after | x", "npx vibegarden after & x",
    "npx vibegarden after $(x)", "npx vibegarden after `x`", "npx vibegarden after > /etc/x", "npx vibegarden after 2>&1 | tee x",
    'npx vibegarden before a --name "a $HOME"', 'npx vibegarden before a --name "a `x`"', 'npx vibegarden before a --name "a\" --reset x"',
    'npx vibegarden before a --name "a\\"', "npx vibegarden before a --name 'a' --reset x", "npx vibegarden before a --re\"\"set x",
    "npx vibegarden before a --name x --name y", "npx vibegarden before a --at HEAD --at HEAD~1", "npx vibegarden after --again --again",
    "npx vibegarden after\nrm -rf x", "npx vibegarden before a\n", "npx vibegarden before --reset", "npx vibegarden before -x",
    "npx vibegarden before a --at -x", "npx vibegarden after --id ../x", "npx vibegarden after --id A",
    "sudo npx vibegarden after", "FOO=1 npx vibegarden after", "cd .. && npx vibegarden after", "npx -y vibegarden after", "npx vibegarden@latest after",
    "npx vibegarden before a b", "npx vibegarden after extra", "", null, undefined, 42,
    "npx vibegarden --help | head -20", "npx vibegarden init --help", "npx vibegarden test --help", "npx vibegarden --help --reset x", "npx vibegarden before --help --reset x",
  ];
  for (const command of refuse) assert.equal(recordingCommand(command), false, String(command));
  // The hook's answer: allow, or nothing for Claude Code's own prompt to handle
  const approved = await runHook("bash", { tool_name: "Bash", tool_input: { command: "npx vibegarden after" } });
  assert.equal(approved.hookSpecificOutput.hookEventName, "PreToolUse");
  assert.equal(approved.hookSpecificOutput.permissionDecision, "allow");
  assert.equal(await runHook("bash", { tool_name: "Bash", tool_input: { command: "npx vibegarden after; rm -rf x" } }), null);
  assert.equal(await runHook("bash", {}), null);
});

// ---------- Reading the app --------------------------------------------------------------------
async function folder(t, files = {}) {
  const root = await realpath(await mkdtemp(join(tmpdir(), "vibegarden-hooks-")));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const [path, content] of Object.entries(files)) {
    await mkdir(join(root, path, ".."), { recursive: true });
    await writeFile(join(root, path), typeof content === "string" ? content : JSON.stringify(content));
  }
  return root;
}

test("the app's source files and the command that starts a copy of it", async (t) => {
  const app = await folder(t, { "src/App.tsx": "", "src/a.test.ts": "", "node_modules/x/i.js": "", ".vibegarden/tests.generated.json": "{}", "dist/m.js": "", "README.md": "", "vite.config.ts": "" });
  assert.deepEqual((await sourceFiles(app)).map((f) => f.path).sort(), ["src/App.tsx", "vite.config.ts"]);
  assert.equal(await startCommand(app), "npx vite --port {port} --strictPort");
  assert.equal(await startCommand(await folder(t, { "next.config.mjs": "" })), "npx next dev -p {port}");
  assert.equal(await startCommand(await folder(t, { "package.json": "{}" })), START_PLACEHOLDER);
});

test("runHook: a prompt starts a turn, a second edit passes, a new prompt resets the check, stop_hook_active ends it", async (t) => {
  const repo = await folder(t, { ".git/HEAD": "ref: refs/heads/main\n", "src/App.tsx": "", "vite.config.ts": "" });
  const out = await folder(t);
  const env = { CLAUDE_PROJECT_DIR: repo, VIBEGARDEN_HOOK_OUT: out };
  const edit = { session_id: "s-1", tool_name: "Edit", tool_input: { file_path: join(repo, "src/App.tsx") } };
  // The turn starts a minute ahead, so the files written above are always older than it, even on a coarse clock
  let now = Date.now() + 60_000;
  assert.equal(await runHook("prompt", { session_id: "s-1" }, { env, now }), null);
  assert.deepEqual(JSON.parse(await readFile(turnFile(out, "s-1"), "utf8")), { startedAt: now, gated: false, stopped: false });
  const denied = await runHook("edit", edit, { env, now: now + 10 });
  assert.deepEqual(denied, { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: EDIT_REASON } });
  assert.ok(await runHook("edit", { ...edit, tool_input: { file_path: join(repo, "vite.config.ts") } }, { env, now: now + 60 }), "the rest of the same batch is refused too");
  assert.equal(JSON.parse(await readFile(turnFile(out, "s-1"), "utf8")).gatedAt, now + 10, "the batch is timed from the first refusal");
  assert.equal(await runHook("edit", edit, { env, now: now + 10 + 4000 }), null, "not stopped twice in one turn");
  assert.equal(await runHook("edit", { ...edit, tool_input: { file_path: join(repo, ".vibegarden/tests.generated.json") } }, { env }), null, "the suite is never refused");
  // The edit went through: the file is newer than the turn
  await utimes(join(repo, "src/App.tsx"), new Date(now + 1000), new Date(now + 1000));
  const stopped = await runHook("stop", { session_id: "s-1", stop_hook_active: false }, { env, now: now + 2000 });
  // Non-error feedback the agent reads; the conversation continues
  assert.equal(STOP_ANSWER, "context");
  assert.equal(stopped.hookSpecificOutput.hookEventName, "Stop");
  const reason = stopped.hookSpecificOutput.additionalContext;
  assert.match(reason, /this turn changed 1 of the app's files \(src\/App\.tsx\)/);
  assert.match(reason, /`npx vibegarden before <test id> --at HEAD`/);
  assert.equal(await runHook("stop", { session_id: "s-1", stop_hook_active: true }, { env, now: now + 3000 }), null, "sent back once");
  assert.equal(await runHook("stop", { session_id: "s-1", stop_hook_active: false }, { env, now: now + 3000 }), null, "once a turn, even when Claude Code doesn't say it is continuing");
  assert.deepEqual(stopAnswer("x", "block"), { decision: "block", reason: "x" }, "the old form, one constant away");
  // A new turn checks the first edit again
  now += 10000;
  await runHook("prompt", { session_id: "s-1" }, { env, now });
  assert.ok(await runHook("edit", edit, { env, now: now + 10 }));
  // Another session keeps its own turn
  assert.ok(await runHook("edit", { ...edit, session_id: "s-2" }, { env, now: now + 20 }));
  // An odd session id never leaves the turns folder
  assert.ok(!turnFile(out, "../../etc/passwd").includes(".."));
  // An unknown event does nothing
  assert.equal(await runHook("nope", edit, { env }), null);
});

test("runHook with --app reads the app's folder inside the repository", async (t) => {
  const repo = await folder(t, { ".git/HEAD": "ref: refs/heads/main\n", "apps/web/src/App.tsx": "", "apps/api/src/index.ts": "" });
  const out = await folder(t);
  const env = { CLAUDE_PROJECT_DIR: repo, VIBEGARDEN_HOOK_OUT: out };
  await runHook("prompt", { session_id: "m" }, { env, app: "apps/web" });
  assert.equal(await runHook("edit", { session_id: "m", tool_input: { file_path: join(repo, "apps/api/src/index.ts") } }, { env, app: "apps/web" }), null, "another app in the repository");
  assert.ok(await runHook("edit", { session_id: "m", tool_input: { file_path: join(repo, "apps/web/src/App.tsx") } }, { env, app: "apps/web" }));
});

// ---------- The script -------------------------------------------------------------------------
const SCRIPT = fileURLToPath(new URL("../bin/hook.mjs", import.meta.url));
function runScript(args, input, env) {
  return new Promise((done, fail) => {
    const child = spawn(process.execPath, [SCRIPT, ...args], { env: { ...process.env, ...env }, stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "", stderr = "";
    child.stdout.on("data", (c) => (stdout += c));
    child.stderr.on("data", (c) => (stderr += c));
    child.on("error", fail);
    child.on("close", (code) => done({ code, stdout, stderr }));
    child.stdin.end(typeof input === "string" ? input : JSON.stringify(input));
  });
}

test("bin/hook.mjs as Claude Code runs it: one deny, one send-back, one silent allow, one approved command, and an error that blocks nothing", async (t) => {
  const repo = await folder(t, { ".git/HEAD": "ref: refs/heads/main\n", "src/App.tsx": "", "vite.config.ts": "" });
  const out = await folder(t);
  const env = { CLAUDE_PROJECT_DIR: repo, VIBEGARDEN_HOOK_OUT: out };
  assert.deepEqual(await runScript(["prompt"], { session_id: "x", hook_event_name: "UserPromptSubmit", prompt: "add a badge" }, env), { code: 0, stdout: "", stderr: "" });
  const deny = await runScript(["edit"], { session_id: "x", hook_event_name: "PreToolUse", tool_name: "Edit", tool_input: { file_path: join(repo, "src/App.tsx") } }, env);
  assert.equal(deny.code, 0);
  assert.equal(JSON.parse(deny.stdout).hookSpecificOutput.permissionDecision, "deny");
  // A retry comes a reply later, after the batch
  await new Promise((r) => setTimeout(r, BATCH_MS + 100));
  const allow = await runScript(["edit"], { session_id: "x", tool_name: "Edit", tool_input: { file_path: join(repo, "src/App.tsx") } }, env);
  assert.deepEqual(allow, { code: 0, stdout: "", stderr: "" });
  await utimes(join(repo, "src/App.tsx"), new Date(Date.now() + 1000), new Date(Date.now() + 1000));
  const block = await runScript(["stop"], { session_id: "x", hook_event_name: "Stop", stop_hook_active: false }, env);
  assert.equal(block.code, 0);
  assert.equal(typeof JSON.parse(block.stdout).hookSpecificOutput.additionalContext, "string");
  assert.deepEqual(await runScript(["stop"], "this isn't json", env), { code: 0, stdout: "", stderr: "" }, "never in the way by accident");
  const bash = await runScript(["bash"], { session_id: "x", hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: 'npx vibegarden before pricing.badge --name "Badge" 2>&1' } }, env);
  assert.equal(bash.code, 0);
  assert.equal(JSON.parse(bash.stdout).hookSpecificOutput.permissionDecision, "allow");
  assert.deepEqual(await runScript(["bash"], { tool_name: "Bash", tool_input: { command: "npx vibegarden before a --reset x" } }, env), { code: 0, stdout: "", stderr: "" });
  assert.deepEqual(await runScript(["edit"], { session_id: "x", tool_input: { file_path: join(repo, "src/App.tsx") } }, { ...env, CLAUDE_PROJECT_DIR: join(repo, "missing") }), { code: 0, stdout: "", stderr: "" });
});

test("the hook loads no typescript and nothing heavy: node: modules and small local files only", async () => {
  const seen = new Set(), outside = [];
  async function visit(path) {
    if (seen.has(path)) return;
    seen.add(path);
    const text = await readFile(path, "utf8");
    for (const [, spec] of text.matchAll(/^\s*(?:import|export)\s[^;]*?from\s+"([^"]+)"/gm)) {
      if (spec.startsWith("node:")) continue;
      if (!spec.startsWith(".")) { outside.push(`${path}: ${spec}`); continue; }
      await visit(resolve(dirname(path), spec));
    }
  }
  await visit(SCRIPT);
  assert.deepEqual(outside, []);
  const names = [...seen].map((p) => p.slice(p.lastIndexOf("/src/") + 1 || p.lastIndexOf("/bin/") + 1)).sort();
  assert.deepEqual(names, ["bin/hook.mjs", "src/hooks.mjs", "src/pairs.mjs", "src/source-files.mjs", "src/suite-paths.mjs"]);
});

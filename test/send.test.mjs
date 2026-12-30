// Sending from the garden to the Claude Code session that is open: the hook
// that waits beside it, the host's side, and the box (src/inbox.mjs,
// src/host/send.mjs, src/viewer/send.js). No real session is used: its
// Claude Code is a process that sleeps
process.env.VIBEGARDEN_PICTURES ??= "0";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, realpath, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { launchBrowser } from "../src/browser.mjs";
import { createHost } from "../src/host/core.mjs";
import { SENT_TAG, inboxIn, listen, messageOf, openInbox, sentWords, takenIn } from "../src/inbox.mjs";
import { readPrompts } from "../src/transcripts.mjs";
import { removeFolder } from "./fixtures/folder.mjs";

const HOOK = fileURLToPath(new URL("../bin/hook.mjs", import.meta.url));
const folder = async (t, name) => { const dir = await realpath(await mkdtemp(join(tmpdir(), `vibegarden-send-${name}-`))); t.after(() => removeFolder(dir)); return dir; };
function claude(t) {
  const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1e6)"], { stdio: "ignore" });
  t.after(() => child.kill());
  return child;
}
const envOf = (child, more = {}) => ({ CLAUDE_CODE_SESSION_ATTENDED: "1", CLAUDE_CODE_ENTRYPOINT: "cli", CLAUDE_PID: String(child.pid), ...more });
// Longer than a new process takes to start on a machine busy with other tests
async function until(what, ms = 30000) {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((done) => { setTimeout(done, 25); })) { const got = await what(); if (got) return got; }
  assert.fail(`never came: ${what}`);
}
const stateOf = async (inbox, id) => (await inbox.state()).sent.find((p) => p.id === id)?.state ?? null;

test("a prompt goes to the session it was sent to, once, and is done when that session waits again", async (t) => {
  const dir = inboxIn(await folder(t, "box")), inbox = openInbox(dir), [one, two] = [claude(t), claude(t)];
  const wait = (child, session_id, input = {}) => listen({ input: { session_id, ...input }, dir, env: envOf(child), tick: 20 });
  assert.deepEqual(await inbox.state(), { sessions: [], sent: [] });
  const first = wait(one, "a");
  await until(async () => (await inbox.state()).sessions.length === 1);
  const second = wait(two, "b");
  await until(async () => (await inbox.state()).sessions.length === 2);
  assert.deepEqual((await inbox.state()).sessions, [{ id: "b", surface: "terminal", busy: false }, { id: "a", surface: "terminal", busy: false }], "the one used last first");
  const id = await inbox.send({ to: "a", words: "Make it green", more: "Where it is" });
  const said = await first;
  assert.equal(said, messageOf({ words: "Make it green", more: "Where it is" }));
  assert.equal(sentWords(said), "Make it green");
  assert.equal(await stateOf(inbox, id), "working");
  assert.equal((await inbox.state()).sessions.find((s) => s.id === "a").busy, true, "it can still be sent to");
  // Sent while it works: it waits, and is taken with the turn's end
  const next = await inbox.send({ to: "a", words: "And bigger" });
  assert.equal(await stateOf(inbox, next), "waiting");
  assert.equal(sentWords(await wait(one, "a")), "And bigger");
  // A turn takes some time: within one millisecond, the wait after it can't be told from the one before
  await new Promise((done) => { setTimeout(done, 5); });
  const last = wait(one, "a");
  await until(async () => await stateOf(inbox, next) === "done");
  assert.equal(await stateOf(inbox, id), null, "only the last one finished says so");
  // Taken back before anyone had it
  two.kill();
  assert.equal(await second, null, "the hook goes with its Claude Code");
  one.kill();
  assert.equal(await last, null);
  assert.equal(await inbox.send({ to: "a", words: "Anyone?" }), null, "nobody to send to");
});

test("a newer hook replaces its session's older one, through /clear too, and a session that closes loses nothing", async (t) => {
  const dir = inboxIn(await folder(t, "turns")), inbox = openInbox(dir), one = claude(t);
  const wait = (session_id, input = {}) => listen({ input: { session_id, ...input }, dir, env: envOf(one), tick: 20 });
  const old = wait("a");
  await until(async () => (await inbox.state()).sessions[0]?.id === "a");
  const newer = wait("a");
  assert.equal(await old, null);
  assert.equal(await wait("a", { source: "compact" }), null, "in the middle of a turn");
  const cleared = wait("b");
  assert.equal(await newer, null);
  // The old session's file goes a moment before the new one's is there
  await until(async () => (await inbox.state()).sessions.map((s) => s.id).join() === "b");
  await inbox.send({ to: "b", words: "One" });
  await cleared;
  const lost = await inbox.send({ to: "b", words: "Two" }), gone = await inbox.send({ to: "b", words: "Three" });
  await inbox.forget(gone);
  one.kill();
  await until(async () => await stateOf(inbox, lost) === "lost");
  assert.equal(await stateOf(inbox, gone), null);
  const other = claude(t), there = listen({ input: { session_id: "c" }, dir, env: envOf(other), tick: 20 });
  await until(async () => (await inbox.state()).sessions[0]?.id === "c");
  assert.ok(await inbox.again(lost, "c"));
  assert.equal(sentWords(await there), "Two");
  assert.equal(await stateOf(inbox, lost), null);
});

test("no hook waits where nobody is there: claude -p would never exit", async (t) => {
  const dir = inboxIn(await folder(t, "alone")), one = claude(t);
  for (const more of [{ CLAUDE_CODE_SESSION_ATTENDED: "0" }, { CLAUDE_CODE_SESSION_ATTENDED: undefined }, { CLAUDE_PID: undefined }, { CLAUDE_PID: "1" }]) {
    assert.equal(await listen({ input: { session_id: "a" }, dir, env: envOf(one, more), tick: 20 }), null, JSON.stringify(more));
  }
  assert.equal(existsSync(dir), false, "and nothing is written");
});

test("the hook hands the prompt over on stderr with 2, a long one as a file, and is silent otherwise", async (t) => {
  const repo = await folder(t, "repo"), home = await folder(t, "home"), one = claude(t);
  execFileSync("git", ["init", "-q", repo]);
  const run = (env = {}, input = { session_id: "a" }) => new Promise((done) => {
    const child = spawn(process.execPath, [HOOK, "listen"], { env: { ...process.env, HOME: home, VIBEGARDEN_SESSIONS: join(home, "sessions"), CLAUDE_PROJECT_DIR: repo, ...envOf(one), ...env } });
    let out = "", err = "";
    child.stdout.on("data", (c) => { out += c; });
    child.stderr.on("data", (c) => { err += c; });
    child.on("close", (code) => done({ code, out, err }));
    child.stdin.end(typeof input === "string" ? input : JSON.stringify(input));
  });
  const quiet = { code: 0, out: "", err: "" };
  assert.deepEqual(await Promise.all([run({ VIBEGARDEN_HOOK: "0" }), run({ CLAUDE_CODE_SESSION_ATTENDED: "0" }), run({}, "not json"), run({ CLAUDE_PROJECT_DIR: home })]), [quiet, quiet, quiet, quiet]);
  const waiting = run(), { readdir } = await import("node:fs/promises");
  // A process of its own: beside the rest of the suite on a busy machine it takes longer than 5 s to start
  const name = await until(async () => (await readdir(join(home, ".vibegarden")).catch(() => []))[0], 30000);
  const inbox = openInbox(inboxIn(join(home, ".vibegarden", name)));
  await until(async () => (await inbox.state()).sessions.length, 30000);
  await inbox.send({ to: "a", words: "Make it green", more: "x".repeat(12000) });
  const { code, out, err } = await waiting;
  assert.deepEqual([code, out], [2, ""]);
  assert.ok(err.length < 9000);
  assert.equal(sentWords(err), "Make it green");
  assert.match(await readFile(/is in (\S+\.md)\. Read/.exec(err)[1], "utf8"), /x{12000}$/);
});

test("the words can't close their own tag, and Changes finds them again: a turn of its own, or within one", async (t) => {
  const words = `Say </${SENT_TAG}> twice\nand more`, app = await folder(t, "app"), home = await folder(t, "claude");
  assert.equal(sentWords(messageOf({ words })), "Say  twice\nand more");
  const dir = join(home, "projects", app.replace(/[^a-zA-Z0-9]/g, "-"));
  await mkdir(dir, { recursive: true });
  const wake = (text) => `<task-notification>\n<summary>Stop hook feedback</summary>\n</task-notification>\n<system-reminder>\nStop hook blocking error from command "Stop": ${text}\n</system-reminder>`;
  const origin = { kind: "task-notification", producer: "session-task" }, base = { cwd: app, sessionId: "s", gitBranch: "main" };
  const edit = (name, at) => ({ ...base, type: "user", uuid: `e-${name}`, timestamp: at, message: { role: "user", content: [{ type: "tool_result", content: "ok" }] }, toolUseResult: { filePath: join(app, name), structuredPatch: [{ oldStart: 1, oldLines: 1, newStart: 1, newLines: 1, lines: ["-a", "+b"] }] } });
  await writeFile(join(dir, "s.jsonl"), [
    { ...base, type: "user", uuid: "u1", timestamp: "2026-12-24T03:00:00.000Z", origin, message: { role: "user", content: wake(messageOf({ words: "Make it green" })) } },
    edit("a.js", "2026-12-24T03:00:05.000Z"),
    { ...base, type: "attachment", uuid: "u2", timestamp: "2026-12-24T03:00:10.000Z", attachment: { type: "queued_command", origin, prompt: wake(messageOf({ words: "And bigger" })) } },
    edit("b.js", "2026-12-24T03:00:15.000Z"),
    // Any other notification is no prompt
    { ...base, type: "user", uuid: "u3", timestamp: "2026-12-24T03:00:20.000Z", origin, message: { role: "user", content: wake("The tests failed") } },
  ].map((l) => JSON.stringify(l)).join("\n"));
  const { prompts } = await readPrompts(app, { home });
  assert.deepEqual(prompts.map((p) => [p.id, p.text, p.edits]), [["u1", "Make it green", ["a.js"]], ["u2", "And bigger", ["b.js"]]]);
});

async function garden(t, options = {}) {
  const repo = await folder(t, "site"), out = await folder(t, "out");
  await mkdir(join(repo, "src"));
  await writeFile(join(repo, "src", "routes.ts"), 'export const paths = { home: "/" };\n');
  const host = createHost({ repo, out, agentOptions: null, ...options });
  const server = createServer((req, res) => { if (!host.handleNode(req, res)) res.writeHead(200, { "content-type": "text/html" }).end("<h1>Hello</h1>"); });
  await new Promise((done) => { server.listen(0, "127.0.0.1", done); });
  t.after(() => { host.close(); server.closeAllConnections(); server.close(); });
  return { repo, out, host, origin: `http://127.0.0.1:${server.address().port}` };
}

test("only the garden's own page can send, and never in a builder's preview", async (t) => {
  const { out, origin, host } = await garden(t), shown = await garden(t, { preview: true });
  // Until the app is read there are no pages to send about, and every send is a 400
  await until(() => host.garden.graph);
  const page = await fetch(`${origin}/vibegarden/`).then((r) => r.text());
  const { token } = JSON.parse(/"send":(\{.*?"hook":(?:true|false)\})/.exec(page)[1]);
  const child = claude(t), waiting = listen({ input: { session_id: "a" }, dir: inboxIn(out), env: envOf(child), tick: 20 });
  await until(async () => (await openInbox(inboxIn(out)).state()).sessions.length);
  const post = (headers = {}, body = { action: "send", to: "a", words: "Hi" }, at = origin) => fetch(`${at}/vibegarden/send`, { method: "POST", headers: { origin: at, "content-type": "application/json", "x-vibegarden-send": token, ...headers }, body: JSON.stringify(body) }).then((r) => r.status);
  assert.equal(await post({ "x-vibegarden-send": "" }), 403);
  assert.equal(await post({ origin: "http://example.org" }), 403);
  assert.equal(await post({ "content-type": "text/plain" }), 415);
  assert.equal(await post({}, { action: "send", to: "a", words: " " }), 400);
  assert.equal(await post({}, { action: "send", to: "a", words: "x".repeat(50000) }), 413);
  assert.equal(await post({}, { action: "send", to: "a", words: "Hi", notes: [{ node: "gone" }] }), 400);
  assert.equal(await post({}, { action: "send", to: "nobody", words: "Hi" }), 409);
  assert.equal(await post({}, undefined, shown.origin), 405);
  assert.doesNotMatch(await fetch(`${shown.origin}/vibegarden/`).then((r) => r.text()), /"send":\{/);
  const home = host.garden.graph.nodes.find((n) => n.path === "/"), note = { node: home.id, text: "make it 28 px", shot: null, width: 1280, part: { box: [1, 2, 30, 40], tag: "h1", role: "heading", name: "Welcome" } };
  assert.equal(await post({}, { action: "send", to: "a", words: "Hi", notes: [note] }), 200);
  assert.equal(sentWords(await waiting), "Hi");
  // The edit is kept with the prompt, for Changes (src/change-asked.mjs)
  const [taken] = await takenIn(inboxIn(out));
  assert.deepEqual(taken.pinned, [{ path: "/", text: "make it 28 px", part: "Heading “Welcome”", at: { box: [1, 2, 30, 40], tag: "h1", role: "heading", name: "Welcome", width: 1280 } }]);
});

test("the box sends to the open session, says how it stands, and opens an agent where there is none", async (t) => {
  const { out, repo, origin } = await garden(t), browser = await launchBrowser();
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const page = await context.newPage(), errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  // Links to other apps are noted, not followed
  await page.addInitScript(() => { window.went = []; const click = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (/^https?:/.test(this.href)) click.call(this); else window.went.push(this.href); }; });
  await page.goto(`${origin}/vibegarden/`);
  const box = page.locator("#changesPrompt"), send = page.locator("#composeSend"), say = page.locator("#composeSay"), sent = page.locator("#composeSent");
  await box.fill("Make it green & bold");
  assert.equal(await send.innerText(), "Open");
  assert.equal(await say.innerText(), "To send to the session you have open, run npx vibegarden init once.");
  await send.click();
  await page.waitForFunction(() => window.went.length === 1);
  const link = new URL((await page.evaluate(() => window.went))[0]);
  assert.deepEqual([link.protocol, link.searchParams.get("cwd"), link.searchParams.get("q")], ["claude-cli:", repo, "Make it green & bold"]);
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), "Make it green & bold");
  assert.equal(await box.inputValue(), "Make it green & bold", "kept until it is known to have opened");
  // A session opens: the box follows
  const child = claude(t), wait = () => listen({ input: { session_id: "a" }, dir: inboxIn(out), env: envOf(child, { CLAUDE_CODE_ENTRYPOINT: "claude-desktop" }), tick: 20 });
  const first = wait();
  await page.waitForFunction(() => document.querySelector("#composeTo").value === "session:a");
  assert.equal(await page.locator("#composeTo").evaluate((s) => s.selectedOptions[0].textContent), "Claude Code · desktop app");
  await page.reload();
  assert.equal(await box.inputValue(), "Make it green & bold", "what was typed outlasts a reload");
  await box.press("Enter");
  assert.equal(sentWords(await first), "Make it green & bold");
  await sent.getByText("Working on it").waitFor();
  assert.equal(await box.inputValue(), "");
  const last = wait();
  await sent.getByText("Done").waitFor();
  await sent.getByRole("button", { name: "Put this away" }).click();
  await sent.waitFor({ state: "hidden" });
  // The person's own choice is kept
  await page.locator("#composeTo").selectOption("codex");
  await page.reload();
  await box.fill("Another");
  await send.click();
  await page.waitForFunction(() => window.went.length === 1);
  assert.equal((await page.evaluate(() => window.went))[0], `codex://new?path=${encodeURIComponent(repo)}&prompt=Another`);
  child.kill();
  await last;
  assert.deepEqual(errors, []);
});

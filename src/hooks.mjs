// The Claude Code hooks `vibegarden init` writes into .claude/settings.json:
// they hold the coding agent to the note in AGENTS.md, recording every change
// a person will see before and after. bin/hook.mjs runs them; the decisions
// are plain functions of the turn, the recorded changes and the app's files.
//
//   prompt  a turn starts: remember when
//   edit    the first edit of an app source file with no change open is
//           refused once, with the command to run first, and so are the
//           edits sent in the same batch; a second try passes
//   bash    a shell command is about to run: approve the recording commands
//           (`npx vibegarden before …`, `after …`) in their exact shapes, so
//           the person isn't asked each time; stay silent for anything else
//   stop    the turn would end: send the agent back once to record the after
//           side, to record it again, or to record the whole change from a
//           copy of the last commit when it pushed past the edit check
//
// Each check gives way the second time, so the agent is never trapped. The
// hook runs before every file edit, so this imports node: and small local
// files only, never typescript. It writes only under <out>/turns/
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { isOpen, readPairs } from "./pairs.mjs";
import { isSource, SKIP_DIRS } from "./source-files.mjs";
import { appLocation, defaultOut, START_PLACEHOLDER, startCommand } from "./suite-paths.mjs";

export { START_PLACEHOLDER, startCommand };
export const HOOK_EVENTS = ["prompt", "edit", "bash", "stop"];
const TURN_DAYS = 7, WALK_LIMIT = 20000;

// One of the app's own source files, as a "/" path inside the app, or null:
// outside the app, in a hidden folder (.vibegarden, the suite, among them),
// in dependencies or build output, or not code the scan reads
export function appSourceFile(app, file) {
  if (typeof file !== "string" || !file) return null;
  const rel = relative(app, resolve(app, file));
  if (!rel || rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) return null;
  const parts = rel.split(sep);
  if (parts.slice(0, -1).some((part) => part.startsWith(".") || SKIP_DIRS.has(part))) return null;
  const path = parts.join("/");
  return isSource(path) ? path : null;
}

// ---------- The decisions ----------------------------------------------------------------------
// The commands the bash hook approves, whole: `before` with a test id, a
// name and a commit; `after` with --again and a change id; the help of the
// command and of those two; each may end in 2>&1. Nothing else may be in it: no other flag (--reset, --start and
// --install take commands), no second command, no expansion in the name.
// A test id or commit can't start with a dash, so neither can pass as a flag
const NAME = String.raw`(?:"[^"$\x60\\\n]*"|'[^'\n]*'|[A-Za-z0-9._-]+)`;
const TEST_ID = "[A-Za-z0-9][A-Za-z0-9._-]*", COMMIT = "[A-Za-z0-9][A-Za-z0-9~^._/-]*", CHANGE = "[a-z0-9][a-z0-9-]*";
const either = (a, b) => `(?:(?: +${a})?(?: +${b})?|(?: +${b})(?: +${a}))`;
const RECORDING = new RegExp(String.raw`^ *npx +vibegarden +(?:before +${TEST_ID}${either(`--name +${NAME}`, `--at +${COMMIT}`)}|after${either("--again", `--id +${CHANGE}`)}|(?:(?:before|after) +)?(?:--help|-h)|help)(?: +2>&1)? *$`);
export const recordingCommand = (command) => typeof command === "string" && RECORDING.test(command);
const APPROVED = "Vibegarden: a recording command, approved by the hook vibegarden init wrote.";


const time = (iso) => { const t = Date.parse(iso ?? ""); return Number.isFinite(t) ? t : 0; };
const begunSince = (pairs, at) => pairs.some((p) => time(p.createdAt) >= at);

export const EDIT_REASON = "Vibegarden records every change a person will see in this app, before and after. Before this edit, run `npx vibegarden before <test id> --name \"<the change in three to five words>\"`: the test in .vibegarden/tests.generated.json that walks what you are about to change. Write that test first if none does (format: node_modules/vibegarden/skills/vibegarden/tests.md). Then make this edit again, with any edits you sent together with it: they were refused too. If nothing a person sees will change, make them again now: you won't be stopped twice in one turn.";

// Edits that arrive this soon after the refusal came in the same batch, sent
// before the agent read it: refused with it, so a change is never left half
// made. A retry takes the agent a reply, well over this
export const BATCH_MS = 1500;
// state: { startedAt, gated, gatedAt }; pairs: newest first. A refusal, or null to let it through
export function editDecision({ state, pairs, now = Date.now() }) {
  if (state.gated) return now - (state.gatedAt ?? 0) < BATCH_MS ? { deny: EDIT_REASON } : null;
  if (pairs.some(isOpen) || begunSince(pairs, state.startedAt)) return null;
  return { deny: EDIT_REASON };
}

const ending = "end your reply with its Before, After and See it lines.";
// How the stop hook sends the agent back. "context" is Claude Code's
// non-error feedback (hookSpecificOutput.additionalContext: the
// conversation continues); "block" is decision: "block", which works the
// same but is shown to the person as a stop hook problem
export const STOP_ANSWER = "context";
export const stopAnswer = (text, form = STOP_ANSWER) => (form === "block" ? { decision: "block", reason: text } : { hookSpecificOutput: { hookEventName: "Stop", additionalContext: text } });
const listed = (files) => files.slice(0, 3).map((f) => f.path).join(", ") + (files.length > 3 ? ` and ${files.length - 3} more` : "");
// files: the app's source files with their modification times; start: the
// command that runs a copy of the app, for the fallback
export function stopDecision({ state, pairs, files, start = START_PLACEHOLDER }) {
  const changedAfter = (at) => files.filter((f) => f.mtimeMs > at);
  const open = pairs.filter(isOpen);
  if (open.length) {
    // Waiting for its after side, once the app has been edited since its
    // before side; one begun before a question to the person is left alone
    const pair = open[0];
    if (!changedAfter(time(pair.before.at)).length) return null;
    const command = open.length > 1 ? `npx vibegarden after --id ${pair.id}` : "npx vibegarden after";
    return { block: `Vibegarden: change ${pair.id} is waiting for its after side. When the app shows the finished change, run \`${command}\`, and ${ending}` };
  }
  const finished = pairs.find((p) => p.after && time(p.after.at) >= state.startedAt);
  if (finished) {
    if (!changedAfter(time(finished.after.at)).length) return null;
    return { block: `Vibegarden: the app changed after change ${finished.id} was recorded. Run \`npx vibegarden after --again\`, and ${ending}` };
  }
  if (begunSince(pairs, state.startedAt)) return null;
  const changed = changedAfter(state.startedAt);
  if (!changed.length) return null;
  return {
    block: `Vibegarden: this turn changed ${changed.length === 1 ? "1 of the app's files" : `${changed.length} of the app's files`} (${listed(changed)}) and no change was recorded. If a person will see the difference, record it now. Run \`npx vibegarden before <test id> --at HEAD${start === START_PLACEHOLDER ? ` --start "${start}"` : ""}\` for the before side, taken from a copy of the last commit, then \`npx vibegarden after\`, and end your reply with the Before, After and See it lines. Write the test first if none walks it. This works for signed-out tests in a git repository; where it can't work, say in your reply that the change was not recorded and why. If nothing a person sees changed, finish your reply as it was.`,
  };
}

// ---------- Reading the app and the turn -------------------------------------------------------
// The app's source files with their modification times
export async function sourceFiles(app, { limit = WALK_LIMIT } = {}) {
  const found = [];
  let seen = 0;
  async function at(dir) {
    let entries;
    try { entries = await readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      if (seen >= limit) return;
      if (entry.isDirectory()) {
        if (!entry.name.startsWith(".") && !SKIP_DIRS.has(entry.name)) await at(join(dir, entry.name));
        continue;
      }
      if (!entry.isFile()) continue;
      seen++;
      const path = relative(app, join(dir, entry.name)).split(sep).join("/");
      if (!isSource(path)) continue;
      const info = await stat(join(dir, entry.name)).catch(() => null);
      if (info) found.push({ path, mtimeMs: info.mtimeMs });
    }
  }
  await at(app);
  return found;
}

const safeName = (id) => (/^[\w-]{1,128}$/.test(id) ? id : createHash("sha256").update(String(id)).digest("hex").slice(0, 32));
export const turnFile = (out, session) => join(out, "turns", `${safeName(session ?? "session")}.json`);
async function readTurn(file) {
  try {
    const turn = JSON.parse(await readFile(file, "utf8"));
    return Number.isFinite(turn?.startedAt) ? { startedAt: turn.startedAt, gated: turn.gated === true, gatedAt: Number.isFinite(turn.gatedAt) ? turn.gatedAt : 0, stopped: turn.stopped === true } : null;
  } catch { return null; }
}
async function saveTurn(file, turn) {
  await mkdir(join(file, ".."), { recursive: true });
  const temp = `${file}.${process.pid}`;
  await writeFile(temp, JSON.stringify(turn) + "\n");
  await rename(temp, file);
}
async function sweepTurns(out, now) {
  const dir = join(out, "turns");
  for (const name of await readdir(dir).catch(() => [])) {
    const info = await stat(join(dir, name)).catch(() => null);
    if (info && now - info.mtimeMs > TURN_DAYS * 864e5) await rm(join(dir, name), { force: true });
  }
}

// ---------- One hook call ----------------------------------------------------------------------
// input: what Claude Code sends on stdin. Returns what to print on stdout,
// or null for nothing. appArg: the app's folder inside the repository
export async function runHook(event, input = {}, { app: appArg = null, env = process.env, now = Date.now() } = {}) {
  if (!HOOK_EVENTS.includes(event)) return null;
  // Needs no turn and no files: it runs before every shell command
  if (event === "bash") return recordingCommand(input.tool_input?.command) ? { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "allow", permissionDecisionReason: APPROVED } } : null;
  const { repo } = await appLocation(env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd());
  const app = appArg ? resolve(repo, appArg) : repo;
  // Where `npx vibegarden before` writes when run in the app's folder
  const out = env.VIBEGARDEN_HOOK_OUT || defaultOut(app);
  const file = turnFile(out, input.session_id);
  if (event === "prompt") {
    await saveTurn(file, { startedAt: now, gated: false, stopped: false });
    await sweepTurns(out, now);
    return null;
  }
  // No turn on record counts as one that started now
  const state = (await readTurn(file)) ?? { startedAt: now, gated: false, stopped: false };
  if (event === "edit") {
    if (!appSourceFile(app, input.tool_input?.file_path)) return null;
    const decision = editDecision({ state, pairs: await readPairs(out), now });
    if (!decision) return null;
    if (!state.gated) await saveTurn(file, { ...state, gated: true, gatedAt: now });
    return { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: decision.deny } };
  }
  // Sent back once a turn: stop_hook_active says so after a block, and the
  // turn remembers it whichever form the answer took
  if (input.stop_hook_active === true || state.stopped) return null;
  const decision = stopDecision({ state, pairs: await readPairs(out), files: await sourceFiles(app), start: await startCommand(app) });
  if (!decision) return null;
  await saveTurn(file, { ...state, stopped: true });
  return stopAnswer(decision.block);
}

// What a Claude Code turn changed that a person can look at on the tree, in
// one line with a link, for the Stop hook (bin/hook.mjs): the files as they
// stood when the turn began (src/turn-start.mjs) against now, and what they
// mean by the code that decides what Changes lists (src/turn-meaning.mjs). No model is asked and
// nothing is sent to the agent. Null where there is nothing to look at.
// Spec: docs/specs/2026-12-23-change-hook-design.md
import { join } from "node:path";
import { git, matters, readTurn, repoOf, revive, standing, textNow, turnsIn, writeTurn } from "./turn-start.mjs";
import { sessionSince } from "./transcripts.mjs";
import { physicalPath } from "./util.mjs";

const meaning = () => import("./turn-meaning.mjs");
// ---- What the turn changed ----
// The files commits made during the turn hold, and the newest of them. A
// commit from before it (pulled in, or on a branch switched to) isn't its
async function committed(repo, from, to, since) {
  if (!to || from === to) return { paths: [], sha: null };
  const text = await git(repo, ["log", "--no-merges", "--no-renames", "--name-only", "-z", "--format=%x01%H %ct", from ? `${from}..${to}` : to]).catch(() => "");
  const paths = new Set();
  let sha = null;
  for (const part of text.split("\x01").filter(Boolean)) {
    const [head, ...names] = part.split("\0"), [id, at] = head.trim().split(" ");
    // Git keeps whole seconds
    if (Number(at) * 1000 + 999 < since) continue;
    sha ??= id;
    for (const name of names) if (name.trim()) paths.add(name.replace(/^\n/, ""));
  }
  return { paths: [...paths], sha };
}

// Tools that write nothing but what an edit's own result names. Any other
// (the shell, an MCP server's) may have written anything
const NAMED = new Set(["Edit", "MultiEdit", "Write"]);
const WRITES_NOTHING = new Set(["Read", "Grep", "Glob", "LS", "NotebookRead", "WebFetch", "WebSearch", "TodoWrite", "TodoRead", "Task", "Agent", "TaskCreate", "TaskUpdate", "TaskList", "TaskGet", "TaskOutput", "TaskStop", "BashOutput", "KillShell", "AskUserQuestion", "EnterPlanMode", "ExitPlanMode", "Skill", "ToolSearch", "SendMessage", "ListMcpResourcesTool", "ReadMcpResourceTool"]);
const unseen = (tools) => [...tools].some((name) => !NAMED.has(name) && !WRITES_NOTHING.has(name));

// [{ path, before, after }] of a turn, by path in the repository
async function filesChanged(repo, app, was, now, made) {
  const prefix = app ? `${app}/` : "";
  const paths = [...new Set([...Object.keys(was.files), ...Object.keys(now.files), ...made])].filter((path) => path.startsWith(prefix) && matters(path.slice(prefix.length)));
  const fresh = paths.filter((path) => !Object.hasOwn(was.files, path));
  const inGit = was.head && fresh.length ? await (await meaning()).textsAt(repo, was.head, fresh) : new Map();
  const out = [];
  for (const path of paths) {
    const before = Object.hasOwn(was.files, path) ? was.files[path] : inGit.get(path) ?? null;
    const after = Object.hasOwn(now.files, path) ? now.files[path] : await textNow(repo, path);
    if (before === undefined || after === undefined || before === after) continue;
    out.push({ path, before, after });
  }
  return out;
}

// The line, whole. link: where the garden shows it, or null where none runs
export function lineFor({ words, link, command }) {
  return link ? `Vibegarden: ${words}. See it on the tree: ${link}` : `Vibegarden: ${words}. To see it on the tree, run: ${command}`;
}

// ---- The end of a turn ----
// Rules are the last thing read, and the slowest in a large app
const RULES_MS = Number(process.env.VIBEGARDEN_HOOK_MS) || 6000;
const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });
// find: where this app's garden answers (src/garden-address.mjs)
export async function turnEnd({ input, dir, app = null, find }) {
  const began = Date.now(), repo = await repoOf(dir);
  if (!repo || !input.session_id) return null;
  const turns = turnsIn(repo, app), kept = await readTurn(turns, input.session_id);
  if (!kept) return null;
  const was = revive(kept), now = await standing(repo, app);
  // Told once: a second Stop of the turn starts from here
  const working = (input.background_tasks ?? []).some((t) => t?.status === "running" && /agent/i.test(t.type ?? ""));
  await writeTurn(turns, input.session_id, { version: 1, at: Date.now(), ...now, ended: true, working });
  const made = await committed(repo, was.head, now.head, was.at);
  let files = await filesChanged(repo, app, was, now, made.paths);
  if (!files.length) return null;
  const roots = [...new Set([repo, await physicalPath(repo)])];
  const read = () => sessionSince(input.transcript_path, was.at - 1000, roots).catch(() => null);
  let session = input.transcript_path ? await read() : null;
  // The transcript may be a moment behind
  if (session && !unseen(session.tools) && files.some((f) => !session.edited.has(f.path))) { await wait(150); session = await read(); }
  const all = !session || unseen(session.tools);
  if (!all) files = files.filter((f) => session.edited.has(f.path));
  if (!files.length) return null;
  const { alike, meaningOf, wordsFor } = await meaning();
  files = files.filter((f) => !alike(f.before, f.after, f.path));
  if (!files.length) return null;
  const finding = find({ repo, app, kept: join(turns, "garden") }).catch(() => ({ origin: null, command: "npx vibegarden" }));
  const means = await meaningOf({ repo, app, head: was.head, files, dirty: was.files, until: began + RULES_MS }), words = means && wordsFor(means);
  if (!words) return null;
  const { origin, command } = await finding;
  // What names the change in the garden: the person's prompt where an edit
  // tool made it, else the commit it went into, else a page as it is now
  const byTool = session?.prompt && files.some((f) => session.edited.has(f.path)), page = [...means.added, ...means.edited].find((path) => !/[:*]/.test(path)) ?? [...means.added, ...means.edited][0];
  const hash = byTool ? `#change=${session.prompt.slice(0, 8)}` : made.sha ? `#change=${made.sha.slice(0, 8)}` : page ? `#open=${encodeURI(page)}` : "";
  return lineFor({ words, link: origin && `${origin}/vibegarden/${hash}`, command });
}

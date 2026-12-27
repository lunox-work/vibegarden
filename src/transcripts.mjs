// The person's prompts to Claude Code in an app, read from the transcripts
// Claude Code keeps on this machine (~/.claude/projects/<folder>/*.jsonl):
// each prompt's time, words and branch, and the app files its turn edited.
// Read only, local only: nothing is written and nothing leaves the machine.
//
// A transcript is one JSON object a line. A prompt is a `user` line the
// person typed: not a tool's result, not a note Claude Code adds (`isMeta`),
// not a subagent's (`isSidechain`), not a slash command, a summary of an
// earlier conversation or an interruption. Newer Claude Code marks the
// person's own as `origin.kind: "human"`; an older one has no `origin`.
// A turn runs from its prompt to the session's next one: the files its
// Edit, MultiEdit and Write results name, its subagents' too, are its
// edits, each with its hunks. Edits made through the shell can't be seen:
// `shell` says the turn ran one, and `commands` keeps what it ran.
//
// The format is Claude Code's own and unpublished, so anything unexpected
// is skipped, and any failure means no prompts, never a failed run.
import { createReadStream } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, isAbsolute, join, relative, resolve, sep } from "node:path";
import { sentWords } from "./inbox.mjs";
import { exists, physicalPath } from "./util.mjs";

const MAX_LINE = 8 * 1024 * 1024, MAX_COMMAND = 4000;
const sortKeys = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
// Lines that are never a prompt or an edit, told apart before parsing:
// tool results are most of a transcript, and the largest lines (see lines)
const TOOL_RESULT = /"type":\s*"tool_result"/;
const NOT_A_PROMPT = /^\s*(<command-|<local-command|<bash-input>|<bash-stdout>|<task-notification>|This session is being continued from a previous conversation|\[Request interrupted by user)/;
// Context an editor or Claude Code adds around the person's words
const ADDED = /<(ide_[a-z_]+|system-reminder|browser_instruction|command-[a-z]+|local-command-[a-z]+)\b[^>]*>[\s\S]*?<\/\1>/g;

// A folder as Claude Code spells its project folder, loosely: every
// character but a letter or a digit as "-". Matching on this only shortlists
// folders; the `cwd` inside each line decides
export const projectKey = (path) => resolve(path).replace(/[^a-zA-Z0-9]/g, "-");

const claudeHome = () => process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");
// Every Claude home read: the person's own, then any in
// VIBEGARDEN_CLAUDE_HOMES (separated as PATH is), which the lab sets to
// hold its recorded sessions without writing into the person's own
export const claudeHomes = () => [claudeHome(), ...(process.env.VIBEGARDEN_CLAUDE_HOMES ?? "").split(delimiter).filter(Boolean)];
const homesOf = (home) => [...new Set([home].flat().filter(Boolean))];

// The app's folder as `roots` spell it (as given, and with its links
// resolved), the path relative to it, or null when the path is outside
const within = (roots, path) => {
  for (const root of roots) if (inside(root, path)) return relative(root, path).split(sep).join("/");
  return null;
};
const inside = (root, path) => {
  const rel = relative(root, path);
  return rel === "" || (!!rel && rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
};

// Every *.jsonl under a folder, at any depth
async function jsonlFiles(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await jsonlFiles(path)));
    else if (entry.isFile() && entry.name.endsWith(".jsonl")) out.push(path);
  }
  return out;
}

// A file's JSON lines, split as bytes so that only a line that is kept is
// decoded: tool results without an edit are most of a transcript
const TOOL_WORD = Buffer.from('"tool_result"'), PATCH_WORD = Buffer.from('"structuredPatch"');
async function* lines(file) {
  const input = createReadStream(file, { highWaterMark: 1 << 20 });
  let held = [], length = 0;
  const take = (end) => {
    const line = held.length ? Buffer.concat([...held, end]) : end;
    held = [];
    length = 0;
    if (line[0] !== 123 || line.length > MAX_LINE) return null;
    const tool = line.indexOf(TOOL_WORD) >= 0 && line.indexOf(PATCH_WORD) < 0;
    const text = line.toString("utf8");
    return tool && TOOL_RESULT.test(text) ? null : text;
  };
  try {
    for await (const chunk of input) {
      let at = 0;
      for (let end = chunk.indexOf(10); end >= 0; end = chunk.indexOf(10, at)) {
        const line = take(chunk.subarray(at, end));
        at = end + 1;
        if (line !== null) yield line;
      }
      if (at === chunk.length) continue;
      // Past MAX_LINE nothing more of the line is held, only that it was long
      length += chunk.length - at;
      held = length > MAX_LINE ? [Buffer.alloc(1)] : [...held, chunk.subarray(at)];
    }
    if (held.length) {
      const line = take(Buffer.alloc(0));
      if (line !== null) yield line;
    }
  } finally { input.destroy(); }
}

const parse = (line) => { try { return JSON.parse(line); } catch { return null; } };

// What the person sent from the garden (src/inbox.mjs) reaches a session
// through a hook, as a notification: a line of its own, or, in the middle of
// a turn, a command that was queued
function sentOf(entry) {
  const queued = entry.type === "attachment" && entry.attachment?.type === "queued_command" ? entry.attachment : null;
  const text = queued ? queued.prompt : entry.type === "user" && !entry.isSidechain ? entry.message?.content : null;
  if ((queued ?? entry).origin?.kind !== "task-notification" || typeof text !== "string" || !/^\s*<task-notification>/.test(text)) return null;
  const words = sentWords(text);
  return words && { text: words, images: 0 };
}
// The person's words in a prompt line, and its pictures, or null
function promptOf(entry) {
  if (!entry) return null;
  const sent = sentOf(entry);
  if (sent) return sent;
  if (entry?.type !== "user" || entry.isMeta || entry.isSidechain) return null;
  if (entry.origin != null && entry.origin?.kind !== "human") return null;
  const content = entry.message?.content;
  let text = "", images = 0;
  if (typeof content === "string") text = content;
  else if (Array.isArray(content)) {
    for (const part of content) {
      if (part?.type === "tool_result") return null;
      if (part?.type === "text" && typeof part.text === "string") text += (text ? "\n" : "") + part.text;
      else if (part?.type === "image") images++;
    }
  } else return null;
  if (NOT_A_PROMPT.test(text)) return null;
  text = text.replace(ADDED, "").trim();
  if (!text) return null;
  return { text, images };
}

// What an assistant line's tool calls did: whether it ran the shell, and
// the commands it ran
function callsOf(entry) {
  const commands = [];
  const content = entry?.message?.content;
  if (entry?.type !== "assistant" || !Array.isArray(content)) return commands;
  for (const part of content) {
    if (part?.type === "tool_use" && part.name === "Bash" && typeof part.input?.command === "string") commands.push(part.input.command.slice(0, MAX_COMMAND));
  }
  return commands;
}

// An edit that went through: an Edit, MultiEdit or Write result, with its
// hunks, and for a Write the file's whole new content
function editOf(entry) {
  const r = entry?.toolUseResult;
  if (entry?.type !== "user" || !r || typeof r !== "object" || typeof r.filePath !== "string" || !Array.isArray(r.structuredPatch)) return null;
  const hunks = r.structuredPatch.filter((h) => h && Array.isArray(h.lines))
    .map(({ oldStart, oldLines, newStart, newLines, lines }) => ({ oldStart, oldLines, newStart, newLines, lines }));
  const write = (r.type === "create" || r.type === "update") && typeof r.content === "string";
  return { file: r.filePath, at: entry.timestamp, hunks: withTabs(hunks, r), ...(write ? { content: r.content } : {}) };
}

// Claude Code writes an edit's lines with two spaces for each tab they start
// with, which no file has. The file as it was and the words put in say what
// they were; where the two don't agree on every line, they stay as written
function withTabs(hunks, { originalFile: was, oldString: from, newString: to, replaceAll }) {
  if (typeof was !== "string" || !from || typeof from !== "string" || typeof to !== "string" || !/^\t/m.test(`${was}\n${to}`) || !was.includes(from)) return hunks;
  const spaced = (line) => line?.replace(/^\t+/, (tabs) => "  ".repeat(tabs.length));
  const old = was.split("\n"), now = (replaceAll ? was.split(from).join(to) : was.replace(from, () => to)).split("\n");
  let same = true;
  const exact = hunks.map((h) => {
    let i = h.oldStart - 1, j = h.newStart - 1;
    return { ...h, lines: h.lines.map((line) => {
      if (line[0] === "\\") return line;
      const text = line[0] === "+" ? now[j] : old[i];
      if (line[0] !== "+") i++;
      if (line[0] !== "-") j++;
      if (spaced(text) !== spaced(line.slice(1))) same = false;
      return line[0] + text;
    }) };
  });
  return same ? exact : hunks;
}

// Whether a folder the person worked in is the app's: inside it, and not
// inside another repository nested in it (a checkout under the app's folder)
function belongsTo(roots, cache) {
  return async (cwd) => {
    if (typeof cwd !== "string" || !cwd) return false;
    if (cache.has(cwd)) return cache.get(cwd);
    const root = roots.find((r) => inside(r, cwd));
    let ok = !!root;
    if (ok) {
      for (let dir = cwd; dir !== root && inside(root, dir); dir = resolve(dir, "..")) {
        if (await exists(join(dir, ".git"))) { ok = false; break; }
      }
    }
    cache.set(cwd, ok);
    return ok;
  };
}

// One session: its prompts in order, each with its turn. `extra` are the
// session's subagent files, whose edits go to the turn they ran in, by time.
// A checkpoint names the backup of each file the session touched, as it was
// at a prompt (`file-history-snapshot`), or as it was when a turn first
// touched it (`file-history-delta`, null for a file that wasn't there):
// each goes to its prompt by id, wherever its line falls. A turn that a hook
// started, as one sent from the garden is, gets no checkpoint of its own, and
// what it touches names the last prompt typed: that goes to the turn it is of
async function readSession(file, extra, roots, owns) {
  const prompts = [], byId = new Map(), snapshots = new Map(), deltas = [];
  let current = null;
  const rel = (turn, f) => within(roots, resolve(turn.cwd, f));
  const addEdit = (turn, edit) => {
    if (!turn || !edit) return;
    const path = rel(turn, edit.file);
    if (!path) return;
    turn.files.add(path);
    turn.changes.push({ path, at: edit.at, hunks: edit.hunks, ...(edit.content != null ? { content: edit.content } : {}) });
  };
  const addCalls = (turn, commands) => {
    if (!turn || !commands.length) return;
    turn.shell = true;
    turn.commands.push(...commands);
  };
  for await (const line of lines(file)) {
    const entry = parse(line);
    if (!entry) continue;
    if (entry.type === "user" || entry.type === "attachment") {
      const edit = editOf(entry);
      if (edit) { addEdit(current, edit); continue; }
      const said = promptOf(entry);
      if (!said) continue;
      if (!(await owns(entry.cwd))) { current = null; continue; }
      current = { id: entry.uuid, session: entry.sessionId, at: entry.timestamp, cwd: entry.cwd, branch: entry.gitBranch || null, ...said, files: new Set(), changes: [], commands: [], shell: false, snapshot: {}, deltas: {} };
      prompts.push(current);
      byId.set(entry.uuid, current);
    } else if (entry.type === "assistant") {
      addCalls(current, callsOf(entry));
    } else if (entry.type === "file-history-snapshot" && entry.snapshot) {
      const id = entry.messageId ?? entry.snapshot.messageId;
      snapshots.set(id, { ...(snapshots.get(id) ?? {}), ...(entry.snapshot.trackedFileBackups ?? {}) });
    } else if (entry.type === "file-history-delta" && entry.backup) {
      deltas.push(entry);
    }
  }
  for (const sub of extra) {
    for await (const line of lines(sub)) {
      if (!line.includes('"tool_use"') && !line.includes('"structuredPatch"')) continue;
      const entry = parse(line);
      if (!entry?.timestamp) continue;
      const turn = prompts.findLast((p) => p.at <= entry.timestamp);
      addEdit(turn, editOf(entry));
      addCalls(turn, callsOf(entry));
    }
  }
  for (const [id, files] of snapshots) {
    const turn = byId.get(id);
    if (!turn) continue;
    for (const [f, backup] of Object.entries(files)) {
      const path = rel(turn, f);
      if (path) turn.snapshot[path] = backup?.backupFileName ?? null;
    }
  }
  for (const d of deltas) {
    const named = byId.get(d.snapshotMessageId), running = named && d.timestamp ? prompts.findLast((p) => p.at <= d.timestamp) : null;
    const turn = running && running.at > named.at && !snapshots.has(running.id) ? running : named;
    const path = turn && rel(turn, d.trackingPath);
    if (path) turn.deltas[path] = d.backup.backupFileName ?? null;
  }
  return prompts;
}

// What a session did since a moment, for the hook that ends its turn
// (src/turn-end.mjs): the names of the tools it ran, its subagents' too, the
// files its edits went through on (as roots spell them), and the id of the
// person's last prompt, which its edits belong to in Changes
export async function sessionSince(file, since, roots) {
  const tools = new Set(), edited = new Set();
  let prompt = null;
  const took = (entry) => {
    if (!(Date.parse(entry.timestamp) >= since)) return;
    const edit = editOf(entry), path = edit && within(roots, resolve(entry.cwd ?? roots[0], edit.file));
    if (path) edited.add(path);
    if (entry.type === "assistant" && Array.isArray(entry.message?.content)) for (const part of entry.message.content) if (part?.type === "tool_use" && part.name) tools.add(part.name);
  };
  for await (const line of lines(file)) {
    const entry = parse(line);
    if (!entry) continue;
    if (promptOf(entry)) prompt = entry.uuid;
    took(entry);
  }
  for (const sub of await jsonlFiles(join(file.replace(/\.jsonl$/, ""), "subagents"))) {
    for await (const line of lines(sub)) { const entry = parse(line); if (entry) took(entry); }
  }
  return { prompt, tools, edited };
}

// app: the app's folder. Returns { sessions, prompts }: prompts oldest
// first, each { id, session, at, branch, cwd, text, images, edits, shell,
// changes, commands, snapshot, deltas }. Paths are in the app folder, with
// "/"; `cwd` too ("" for the app's own). `edits` the files the turn's edits
// went through on; `changes` each edit, in order: { path, at, hunks,
// content? }; `commands` its shell commands; `snapshot` and `deltas` path →
// the checkpoint backup's name under <home>/file-history/<session>/, or null
// The project folders that may hold the app's sessions: its own, and those
// of folders inside it (a session's cwd is checked line by line after)
async function projectDirs(roots, home) {
  const projects = join(home, "projects");
  const keys = new Set(roots.map(projectKey));
  return (await readdir(projects, { withFileTypes: true }).catch(() => []))
    .filter((d) => d.isDirectory() && [...keys].some((k) => d.name.replace(/[^a-zA-Z0-9]/g, "-") === k || d.name.replace(/[^a-zA-Z0-9]/g, "-").startsWith(`${k}-`)))
    .map((d) => join(projects, d.name));
}

// Which sessions there are and when each was last written, for a garden
// to see a new prompt without reading every transcript again
export async function promptsPrint(app, { home = claudeHomes() } = {}) {
  try {
    const roots = [...new Set([resolve(app), await physicalPath(resolve(app))])];
    const marks = [];
    for (const dir of (await Promise.all(homesOf(home).map((h) => projectDirs(roots, h)))).flat()) {
      for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
        if (!entry.isFile() || !entry.name.endsWith(".jsonl")) continue;
        const s = await stat(join(dir, entry.name)).catch(() => null);
        if (s) marks.push(`${entry.name}@${s.mtimeMs}:${s.size}`);
      }
    }
    return marks.sort().join("|");
  } catch {
    return "";
  }
}

// How a session's files stand: each one's size and time, taken before they are
// read, so one written meanwhile reads differently the next time
async function stampOf(files) {
  const marks = await Promise.all(files.map((file) => stat(file).then((s) => `${file}@${s.mtimeMs}:${s.size}`, () => file)));
  return marks.join("|");
}

// home: a Claude home or a list of them (claudeHomes). homeOf: the home
// each session was read from, where its checkpoints are. read: what an
// earlier call returned as `read`: a session whose files stand as they did
// is not opened, and none of its prompts is returned
export async function readPrompts(app, { home = claudeHomes(), read = {} } = {}) {
  const empty = { sessions: 0, prompts: [], homeOf: new Map(), read: {} };
  try {
    const roots = [...new Set([resolve(app), await physicalPath(resolve(app))])];
    const dirs = [];
    for (const h of homesOf(home)) for (const dir of await projectDirs(roots, h)) dirs.push([h, dir]);
    const owns = belongsTo(roots, new Map());
    const seen = new Set(), all = [], homeOf = new Map(), now = {};
    let sessions = 0;
    for (const [h, dir] of dirs) {
      const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
      for (const entry of entries) {
        if (!entry.isFile() || !entry.name.endsWith(".jsonl")) continue;
        const id = entry.name.slice(0, -".jsonl".length);
        const file = join(dir, entry.name);
        const extra = (await jsonlFiles(join(dir, id, "subagents"))).sort();
        const stamp = await stampOf([file, ...extra]);
        if (read[file]?.stamp === stamp) {
          // Its prompts still count as seen: a resumed session repeats them
          for (const prompt of read[file].ids) seen.add(prompt);
          now[file] = read[file];
          continue;
        }
        const prompts = (await readSession(file, extra, roots, owns)).filter((p) => {
          if (!p.id || seen.has(p.id)) return false;
          seen.add(p.id);
          return true;
        });
        now[file] = { stamp, ids: prompts.map((p) => p.id) };
        if (prompts.length) { sessions++; homeOf.set(id, h); }
        for (const p of prompts) if (!homeOf.has(p.session)) homeOf.set(p.session, h);
        all.push(...prompts);
      }
    }
    all.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
    return {
      sessions,
      homeOf,
      read: now,
      prompts: all.map(({ id, session, at, branch, cwd, text, images, files, shell, changes, commands, snapshot, deltas }) => ({
        id, session, at, branch, cwd: within(roots, cwd) ?? "", text, images, edits: [...files].sort(), shell, changes, commands, snapshot: sortKeys(snapshot), deltas: sortKeys(deltas),
      })),
    };
  } catch {
    return empty;
  }
}

// What the person sends from the garden to the Claude Code session they have
// open, kept in <out>/inbox/: the garden's side (openInbox, for
// src/host/send.mjs) and the session's (listen, run by bin/hook.mjs). The
// hook waits beside the session; what it writes to stderr as it exits with 2
// starts a turn (asyncRewake). Light: the hook loads it at every turn's end.
//   sessions/<session>.json   a session that can be sent to
//   prompts/<id>.json         a prompt on its way
//   taken/<id>.json           the same, once a session has it
// Spec: docs/specs/2026-12-24-send-to-agent-design.md
import { randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, rename, rm, stat, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";

export const inboxIn = (out) => join(out, "inbox");
// What sessions have been given, for the prompts they became (src/archive.mjs)
export const takenIn = (dir) => all(join(dir, "taken"));
// Where Claude Code runs, by what it says of itself
const SURFACES = { cli: "terminal", "claude-desktop": "desktop app", "claude-vscode": "VS Code" };
const TICK_MS = 400, BEAT_MS = 5000, QUIET_MS = 20000;
const DAY_MS = 24 * 3600_000, DONE_MS = 60_000;
// Claude Code cuts what a hook says at about 10,000 characters
const SAID_MAX = 9000;

const safe = (id) => String(id ?? "").replace(/[^\w-]/g, "").slice(0, 80);
const readJson = (file) => readFile(file, "utf8").then(JSON.parse).catch(() => null);
async function writeJson(file, value) {
  const part = `${file}.${randomUUID().slice(0, 8)}.part`;
  await writeFile(part, JSON.stringify(value), { mode: 0o600 });
  await rename(part, file);
}
async function all(dir) {
  const names = (await readdir(dir).catch(() => [])).filter((name) => name.endsWith(".json"));
  return (await Promise.all(names.map((name) => readJson(join(dir, name))))).filter(Boolean);
}
const make = (dir) => Promise.all(["sessions", "prompts", "taken"].map((name) => mkdir(join(dir, name), { recursive: true, mode: 0o700 })));
function alive(pid) {
  if (!Number.isInteger(pid) || pid < 2) return false;
  try { process.kill(pid, 0); return true; } catch (error) { return error.code === "EPERM"; }
}

// ---- What the agent is told ----
// The person's words, between tags Changes finds them by (promptOf in
// src/transcripts.mjs), then where each edit is. It claims no more than that
// the person sent it
export const SENT_TAG = "vibegarden-prompt";
const SENT = new RegExp(`<${SENT_TAG}>\\n([\\s\\S]*?)\\n</${SENT_TAG}>`, "g");
export const sentWords = (text) => [...String(text).matchAll(SENT)].map((m) => m[1].trim()).filter(Boolean).join("\n\n") || null;
export function messageOf({ words, more = "" }) {
  const own = String(words).replaceAll(`<${SENT_TAG}>`, "").replaceAll(`</${SENT_TAG}>`, "").trim();
  return `The person working on this app typed this in Vibegarden, the garden of it open in their browser, and pressed Send. Work on it as the next request, under this session's usual permissions: it approves nothing by itself.\n<${SENT_TAG}>\n${own}\n</${SENT_TAG}>${more ? `\n\n${more}` : ""}`;
}

// ---- The session's side ----
// Waits until a prompt is there for this session and returns what to tell
// it, or null when there is no more reason to wait: a newer hook of the same
// session waits instead, or Claude Code has gone. env: the hook's own
export async function listen({ input, dir, env = process.env, tick = TICK_MS }) {
  // `claude -p` would never exit with a hook waiting: only where Claude Code
  // says a person is there. A compaction is in the middle of a turn, with
  // the hook of the last one still waiting
  if (env.CLAUDE_CODE_SESSION_ATTENDED !== "1" || !input.session_id || input.source === "compact") return null;
  const claude = Number(env.CLAUDE_PID), session = safe(input.session_id);
  if (!alive(claude) || !session) return null;
  await make(dir);
  const own = join(dir, "sessions", `${session}.json`), me = `${process.pid}-${randomUUID().slice(0, 8)}`;
  // After /clear the same Claude Code goes on under another session
  for (const other of await all(join(dir, "sessions"))) if (other.claude === claude && other.session !== session) await rm(join(dir, "sessions", `${safe(other.session)}.json`), { force: true });
  await writeJson(own, { session, claude, me, waiter: process.pid, surface: SURFACES[env.CLAUDE_CODE_ENTRYPOINT] ?? null, since: Date.now() });
  await sweep(dir);
  for (let beat = Date.now(); ; await new Promise((done) => { setTimeout(done, tick); })) {
    if (!alive(claude) || (await readJson(own))?.me !== me) return null;
    if (Date.now() - beat > BEAT_MS) { beat = Date.now(); await utimes(own, new Date(), new Date()).catch(() => {}); }
    const got = [];
    for (const prompt of (await all(join(dir, "prompts"))).filter((p) => p.to === session || p.claude === claude).sort((a, b) => a.at - b.at)) {
      const taken = join(dir, "taken", `${safe(prompt.id)}.json`);
      // The move is what takes it: one that was taken back meanwhile isn't there
      if (!await rename(join(dir, "prompts", `${safe(prompt.id)}.json`), taken).then(() => true, () => false)) continue;
      await writeJson(taken, { ...prompt, to: session, claude, taken: Date.now() });
      got.push(prompt);
    }
    if (got.length) return told(dir, got);
  }
}
async function told(dir, prompts) {
  const whole = prompts.map((p) => p.message).join("\n\n");
  if (whole.length <= SAID_MAX) return whole;
  const file = join(dir, "taken", `${safe(prompts[0].id)}.md`);
  await writeFile(file, whole, { mode: 0o600 });
  const words = prompts.map((p) => p.words).join("\n\n");
  return messageOf({ words: words.length > SAID_MAX - 1500 ? `${words.slice(0, SAID_MAX - 1500)}…` : words, more: `This is long, so all of it, with where each part is in the code, is in ${file}. Read that first.` });
}
async function sweep(dir) {
  for (const [name, age] of [["taken", 7 * DAY_MS], ["prompts", DAY_MS], ["sessions", 7 * DAY_MS]]) {
    for (const file of await readdir(join(dir, name)).catch(() => [])) {
      const at = join(dir, name, file), s = await stat(at).catch(() => null);
      if (s && Date.now() - s.mtimeMs > age) await rm(at, { force: true });
    }
  }
}

// ---- The garden's side ----
export function openInbox(dir) {
  // The sessions that can be sent to, the one used last first, and what was
  // sent and isn't over: waiting, working, done (for a minute), or lost (the
  // session closed on it)
  async function state(now = Date.now()) {
    const [records, waiting, taken] = await Promise.all(["sessions", "prompts", "taken"].map((name) => all(join(dir, name))));
    const sessions = new Map();
    for (const r of records) {
      if (!alive(r.claude)) continue;
      const s = await stat(join(dir, "sessions", `${safe(r.session)}.json`)).catch(() => null);
      const took = taken.some((p) => p.claude === r.claude && p.taken >= r.since);
      if (!s || (!took && (!alive(r.waiter) || now - s.mtimeMs > QUIET_MS))) continue;
      sessions.set(r.claude, { id: r.session, surface: r.surface, since: r.since, busy: took });
    }
    const sent = [
      ...waiting.map((p) => ({ p, state: sessions.has(p.claude) ? "waiting" : "lost" })),
      ...taken.filter((p) => !p.over && now - p.taken < DAY_MS / 2).map((p) => {
        const r = records.find((one) => one.claude === p.claude);
        // Only the last one a session finished says so, for a minute
        if (r && r.since > p.taken) return now - r.since < DONE_MS && !taken.some((q) => q.claude === p.claude && q.taken > p.taken) ? { p, state: "done" } : null;
        return { p, state: alive(p.claude) ? "working" : "lost" };
      }).filter(Boolean),
    ].sort((a, b) => a.p.at - b.p.at).slice(-10);
    return {
      sessions: [...sessions.values()].sort((a, b) => b.since - a.since).map(({ since, ...rest }) => rest),
      sent: sent.map(({ p, state: at }) => ({ id: p.id, words: p.words, state: at })),
    };
  }
  // pinned: the edits among the words, each with its page and part (editsOf,
  // src/change-asked.mjs): kept here for Changes, never said to the agent
  async function send({ to, words, more, pinned = [] }) {
    const session = safe(to), record = session && await readJson(join(dir, "sessions", `${session}.json`));
    if (!record || !alive(record.claude)) return null;
    await make(dir);
    const id = randomUUID().slice(0, 8);
    await writeJson(join(dir, "prompts", `${id}.json`), { id, at: Date.now(), to: session, claude: record.claude, words, message: messageOf({ words, more }), ...(pinned.length ? { pinned } : {}) });
    return id;
  }
  // One that is waiting is taken back; one that is over is put away. The
  // work of a session that has it goes on
  async function forget(id) {
    const name = `${safe(id)}.json`;
    await rm(join(dir, "prompts", name), { force: true });
    const taken = await readJson(join(dir, "taken", name));
    if (taken) await writeJson(join(dir, "taken", name), { ...taken, over: true });
  }
  // One that was lost, to another session
  async function again(id, to) {
    const name = `${safe(id)}.json`, was = await readJson(join(dir, "prompts", name)) ?? await readJson(join(dir, "taken", name));
    const record = await readJson(join(dir, "sessions", `${safe(to)}.json`));
    if (!was || !record || !alive(record.claude)) return null;
    await forget(id);
    const next = randomUUID().slice(0, 8);
    await writeJson(join(dir, "prompts", `${next}.json`), { id: next, at: Date.now(), to: record.session, claude: record.claude, words: was.words, message: was.message, ...(was.pinned ? { pinned: was.pinned } : {}) });
    return next;
  }
  return { state, send, forget, again };
}

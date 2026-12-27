// Sending what the person typed in the garden to the Claude Code session
// they have open (src/inbox.mjs).
//
//   POST /vibegarden/send   { action: "send", to, words, notes, page }
//                           { action: "again", id, to }: one that was lost
//                           { action: "forget", id }: taken back, or put away
//
// The page's token in x-vibegarden-send, a JSON body and the garden's own
// origin, on this machine alone (route in core.mjs). Never in a builder's
// preview. Which sessions there are and how what was sent stands go out on
// the stream as `send`, looked at once a second while a page is open.
// Spec: docs/specs/2026-12-24-send-to-agent-design.md
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { editsOf } from "../change-asked.mjs";
import { inboxIn, openInbox } from "../inbox.mjs";
import { NOTE_LIMIT, cleanNote, notesPrompt, promptContext } from "../notes.mjs";
import { nodeOf, pageById } from "../pages.mjs";

export const SEND_HEADER = "x-vibegarden-send";
export const SEND_MAX = 48 * 1024;
export const WORDS_MAX = 8000;
const LOOK_MS = 1000;

export function createSend({ repo, out, garden, streams, push }) {
  const token = randomBytes(16).toString("hex"), inbox = openInbox(inboxIn(out));
  let last = { sessions: [], sent: [], hook: false }, text = JSON.stringify(last), looking = null;

  // Whether init has set the waiting hook up here
  const hooked = async () => (await Promise.all(["settings.json", "settings.local.json"].map((name) => readFile(join(repo, ".claude", name), "utf8").catch(() => "")))).some((s) => /vibegarden\/bin\/hook\.mjs[^\n]*\blisten\b/.test(s));
  const look = () => (looking ??= (async () => {
    const next = { ...(await inbox.state()), hook: await hooked() }, now = JSON.stringify(next);
    if (now === text) return;
    [last, text] = [next, now];
    push();
  })().catch(() => {}).finally(() => { looking = null; }));
  const timer = setInterval(() => { if (streams.size) look(); }, LOOK_MS);
  timer.unref?.();
  // One under way may have read what stood before
  const fresh = async () => { await looking; await look(); };

  // Where it is, for the agent: each edit with its part and its code, or the
  // page that was open
  function moreOf(notes, page) {
    const app = garden.graph?.source?.app ? `App folder: ${garden.graph.source.app}` : null;
    if (notes.length) return [notesPrompt(promptContext({ ...garden.graph, out }), notes, { at: garden.graph.generatedAt }), app].filter(Boolean).join("\n\n");
    const found = page ? pageById(garden.graph, page)?.page : null;
    if (!found) return app ?? "";
    const files = [...new Set((nodeOf(found).evidence ?? []).filter((e) => e.file).map((e) => e.file))].slice(0, 6);
    return [`They had this page open: ${found.label} (${found.path})${files.length ? `, in ${files.join(", ")}` : ""}`, app].filter(Boolean).join("\n");
  }
  const no = (status, message) => ({ status, body: { ok: false, message } });
  const GONE = "That session has closed. Choose where to send it.";
  async function respond({ method, header, origin, text: body }) {
    if (method !== "POST") return no(405);
    if (header(SEND_HEADER) !== token || header("origin") !== origin) return no(403, "Reload the garden to send.");
    if (!/^application\/json\b/i.test(header("content-type") ?? "")) return no(415);
    if ((body ?? "").length > SEND_MAX) return no(413, "That is too long to send.");
    let asked;
    try { asked = JSON.parse(body); } catch { return no(400); }
    if (asked?.action === "forget") { await inbox.forget(asked.id); await fresh(); return { status: 200, body: { ok: true } }; }
    if (asked?.action === "again") {
      const id = await inbox.again(asked.id, asked.to);
      await fresh();
      return id ? { status: 200, body: { ok: true, id } } : no(409, GONE);
    }
    if (asked?.action !== "send" || !garden.graph) return no(400);
    const words = typeof asked.words === "string" ? asked.words.trim() : "";
    const notes = Array.isArray(asked.notes) ? asked.notes.map(cleanNote) : [];
    if (!words) return no(400, "Type what should change.");
    if (words.length > WORDS_MAX * 2 || notes.length > NOTE_LIMIT) return no(413, "That is too long to send.");
    if (notes.some((note) => !note || !pageById(garden.graph, note.node))) return no(400, "An edit's page isn't in this garden any more. Take it out to send the rest.");
    const id = await inbox.send({ to: asked.to, words, more: moreOf(notes, typeof asked.page === "string" ? asked.page : null), pinned: editsOf(notes, (id) => pageById(garden.graph, id)?.page) });
    await fresh();
    return id ? { status: 200, body: { ok: true, id } } : no(409, GONE);
  }
  return { token, respond, look, get state() { return last; }, close: () => clearInterval(timer) };
}

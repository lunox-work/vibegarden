// The pages the person opens in their own browser, from the bubble on the
// app's pages: an address for a pattern page (/events/:id) that no picture
// has one for. Only the path: the bubble never sends the query or the hash,
// and anything with either is refused. Nothing is said and nothing answers
// with more than whether the path was kept.
//
//   POST /vibegarden/seen   { path }, with the token status.json carries in
//                           x-vibegarden-seen, from the app's own origin
//
// Never in a builder's preview, whose visitors aren't the person at this
// machine. The garden decides what is kept (seenPath in src/garden.mjs).
// Spec: docs/specs/2026-12-14-pictures-and-bubble-design.md
import { randomBytes } from "node:crypto";

export const SEEN_HEADER = "x-vibegarden-seen";
export const SEEN_MAX = 2048;

export function createSeen({ garden }) {
  const token = randomBytes(16).toString("hex");
  // header(name) reads a request header; origin: this server's own
  async function respond({ method, header, origin, text }) {
    if (method !== "POST") return { status: 405, body: { ok: false } };
    if (header(SEEN_HEADER) !== token) return { status: 403, body: { ok: false } };
    const from = header("origin");
    if (from && origin && from !== origin) return { status: 403, body: { ok: false } };
    if (!/^application\/json\b/i.test(header("content-type") ?? "")) return { status: 415, body: { ok: false } };
    if ((text ?? "").length > SEEN_MAX) return { status: 413, body: { ok: false } };
    let body;
    try { body = JSON.parse(text); } catch { return { status: 400, body: { ok: false } }; }
    if (typeof body?.path !== "string") return { status: 400, body: { ok: false } };
    return { status: 200, body: { ok: true, kept: garden.seenPath?.(body.path) === true } };
  }
  return { token, respond };
}

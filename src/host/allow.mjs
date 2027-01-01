// What the person lets the garden use of theirs (src/allowed.mjs), turned on
// and off from Privacy in Changes:
//
//   POST /vibegarden/allow   { prompts?, ownEnv? }, each true or false, with
//                            the page's token in x-vibegarden-allow
//
// Never in a builder's preview, whose visitors aren't the person at this
// machine. Answers once it holds: what runs with the .env files has ended by
// then (again), so off is off.
// Spec: docs/specs/2027-01-01-asked-first-design.md
import { randomBytes } from "node:crypto";
import { ALLOWED } from "../allowed.mjs";

export const ALLOW_HEADER = "x-vibegarden-allow";
export const ALLOW_MAX = 1024;

// again(run): runs run() with every comparison stopped, and has them begin
// again after it. push: says how it stands to every open page
export function createAllow({ garden, again = (run) => run(), push = () => {} }) {
  const token = randomBytes(16).toString("hex");
  // What there is to let it use: an app with no .env file is asked nothing of one
  let there = null, turn = Promise.resolve();
  const look = async () => { there = await garden.allowable(); };
  const state = () => { const { prompts, ownEnv, fixed, answered } = garden.allowed; return { prompts, ownEnv, fixed, answered, there: there ?? { prompts: false, ownEnv: false } }; };
  async function respond({ method, header, origin, text }) {
    if (method !== "POST") return { status: 405, body: { ok: false } };
    if (header(ALLOW_HEADER) !== token) return { status: 403, body: { ok: false } };
    const from = header("origin");
    if (from && origin && from !== origin) return { status: 403, body: { ok: false } };
    if (!/^application\/json\b/i.test(header("content-type") ?? "")) return { status: 415, body: { ok: false } };
    if ((text ?? "").length > ALLOW_MAX) return { status: 413, body: { ok: false } };
    let body;
    try { body = JSON.parse(text); } catch { return { status: 400, body: { ok: false } }; }
    if (!body || typeof body !== "object" || Object.keys(body).some((name) => !Object.hasOwn(ALLOWED, name) || typeof body[name] !== "boolean")) return { status: 400, body: { ok: false } };
    // One answer at a time, each on how the last left it. An empty one is "Not
    // now": kept, so it isn't asked again
    const work = turn.catch(() => {}).then(async () => {
      const env = Object.hasOwn(body, "ownEnv") && body.ownEnv !== garden.allowed.ownEnv, set = () => garden.allow(body);
      await (env ? again(set) : set());
      await look();
    });
    turn = work;
    await work;
    push();
    return { status: 200, body: { ok: true, ...state() } };
  }
  return { token, respond, look, get state() { return state(); } };
}

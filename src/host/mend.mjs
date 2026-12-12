// Mending a fallen branch (src/viewer/ground.js, mend.js): a page the
// garden tried and couldn't open, with a button to fix it.
//
//   POST /vibegarden/mend/signin   { who, path }: a Chrome window on this
//                                  machine, on that page, for the person to
//                                  sign in (openSignin in src/signin.mjs);
//                                  then every page that failed, again
//   POST /vibegarden/mend/retry    { role, paths }: those pages pictured again, first
//
// Every request carries the page's token in x-vibegarden-mend and a JSON
// body: a page on another site can't send either without asking first, so
// it can't open a window here even though the host answers loopback
// requests. One sign-in at a time. Never in a builder's preview, whose
// garden isn't on this machine. The sign-in's progress rides on the
// snapshots as `mend`: { who, path, state: "waiting" | "done" | "failed",
// opens, message }. Spec: docs/specs/2026-12-12-ground-design.md
import { randomBytes } from "node:crypto";
import { openSignin as openSigninWindow } from "../signin.mjs";

export const MEND_HEADER = "x-vibegarden-mend";
const NAME = /^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/;
const NOT_RUNNING = "Your app isn't running. Start your dev server, or pass --url.";
const MAX_BODY = 16 * 1024;

export function createMend({ repo, garden, push = () => {}, openSignin = openSigninWindow } = {}) {
  const token = randomBytes(16).toString("hex");
  let state = null, running = null;
  const set = (next) => { state = next; push(); };

  async function signin({ who, path }) {
    if (typeof who !== "string" || !NAME.test(who) || who === "guest") return { status: 400, body: { ok: false, message: `${who} can't name a sign-in: use lowercase letters, digits and dashes, like member or admin` } };
    if (typeof path !== "string" || !path.startsWith("/") || path.startsWith("//") || path.length > 2048) return { status: 400, body: { ok: false } };
    if (running) return { status: 409, body: { ok: false, message: "A sign-in is already waiting in its Chrome window." } };
    const app = await garden.appAddress?.();
    if (!app) return { status: 409, body: { ok: false, message: NOT_RUNNING } };
    set({ who, path, state: "waiting", opens: null, message: null });
    running = openSignin({ repo, app, who, path })
      .then(async ({ opens }) => {
        set({ who, path, state: "done", opens, message: null });
        await garden.signedIn?.();
      }, (error) => set({ who, path, state: "failed", opens: null, message: String(error?.message ?? error).split("\n")[0] }))
      .finally(() => { running = null; });
    return { status: 202, body: { ok: true } };
  }

  function retry({ role, paths }) {
    if (typeof role !== "string" || !NAME.test(role) || !Array.isArray(paths) || !paths.length || paths.length > 200 || !paths.every((p) => typeof p === "string" && p.startsWith("/"))) return { status: 400, body: { ok: false } };
    const n = garden.retakePages?.(paths.map((p) => `${role} ${p}`)) ?? 0;
    return { status: n ? 200 : 404, body: { ok: n > 0, n } };
  }

  // action: "signin" or "retry"; header(name) reads a request header; text
  // is the body
  async function respond({ method, action, header, text }) {
    if (method !== "POST") return { status: 405, body: { ok: false } };
    if (header(MEND_HEADER) !== token) return { status: 403, body: { ok: false } };
    if (!/^application\/json\b/i.test(header("content-type") ?? "")) return { status: 415, body: { ok: false } };
    if ((text ?? "").length > MAX_BODY) return { status: 413, body: { ok: false } };
    let body;
    try { body = JSON.parse(text); } catch { return { status: 400, body: { ok: false } }; }
    if (!body || typeof body !== "object") return { status: 400, body: { ok: false } };
    if (action === "signin") return signin(body);
    if (action === "retry") return retry(body);
    return { status: 404, body: { ok: false } };
  }

  return {
    token, respond,
    get state() { return state; },
    // For tests and hosts that wait on it
    get running() { return running; },
  };
}

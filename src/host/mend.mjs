// Mending a fallen branch (src/viewer/ground.js, mend.js): a page the
// garden tried and couldn't open, with a button to fix it.
//
//   POST /vibegarden/mend/signin   { who, path }: a Chrome window on this
//                                  machine, on that page, for the person to
//                                  sign in (openSignin in src/signin.mjs);
//                                  then every page that failed, again.
//                                  paths: a few more pages the sign-in may
//                                  be judged by, for a whole journey's
//                                  (the tape, src/viewer/tape.js)
//   POST /vibegarden/mend/retry    { role, paths }: those pages pictured again, first
//                                  { role } alone: that journey's pictures
//                                  started again, as after it stopped with
//                                  none taken
//   POST /vibegarden/mend/demo     { who, on, more }: that journey shown with
//                                  its demo login (src/demo/), or no longer;
//                                  more: a copy of the app for the pages it
//                                  couldn't open without one
//   POST /vibegarden/mend/cancel   {}: the waiting Chrome window closed; the
//                                  sign-in ends with nothing said
//
// Every request carries the page's token in x-vibegarden-mend and a JSON
// body: a page on another site can't send either without asking first, so
// it can't open a window here even though the host answers loopback
// requests. One sign-in at a time. Never in a builder's preview, whose
// garden isn't on this machine. The sign-in's progress rides on the
// snapshots as `mend`: { who, path, state: "waiting" | "done" | "failed",
// opens, is, message }, is the user the app took the person for when that
// isn't who, and whose sign-in it then is. Spec: docs/specs/2026-12-12-ground-design.md
import { randomBytes } from "node:crypto";
import { NO_SIGNIN_LOG } from "../signin-report.mjs";
import { roleUser } from "../journeys.mjs";
import { openSignin as openSigninWindow, someoneElse, SIGNIN_CANCELLED, SIGNIN_CLOSED, SIGNIN_NONE } from "../signin.mjs";

export const MEND_HEADER = "x-vibegarden-mend";
const NAME = /^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/;
const NOT_RUNNING = "Your app isn't running. Start your dev server, or pass --url.";
const MAX_BODY = 16 * 1024;
// What a failed sign-in may say to a person: its own sentences and an
// install's. Anything else (a browser's own error) is said as "Couldn’t
// open the sign-in window." by the page
const said = (error) => {
  const line = String(error?.message ?? error).split("\n")[0];
  return [SIGNIN_NONE, SIGNIN_CLOSED, NOT_RUNNING].includes(line) || /^Couldn't install /.test(line) ? line : null;
};

export function createMend({ repo, garden, push = () => {}, openSignin = openSigninWindow, log = NO_SIGNIN_LOG } = {}) {
  const token = randomBytes(16).toString("hex");
  // starting: a sign-in between its press and its window, while the app's
  // address is looked for, so a second press then is refused too
  let state = null, running = null, stop = null, starting = false;
  const set = (next) => { state = next; push(); };
  // A garden grown again from nothing (the Dev panel's reset)
  // starts with nothing said about a sign-in that was over before it
  garden.subscribe?.((s) => { if (!s.graph && state && state.state !== "waiting") set(null); });

  const pageOfApp = (path) => typeof path === "string" && path.startsWith("/") && !path.startsWith("//") && path.length <= 2048;
  async function signin({ who, path, paths = [] }) {
    if (typeof who !== "string" || !NAME.test(who) || who === "guest") return { status: 400, body: { ok: false, message: `${who} can't name a sign-in: use lowercase letters, digits and dashes, like member or admin` } };
    if (!pageOfApp(path) || !Array.isArray(paths) || paths.length > 8 || !paths.every(pageOfApp)) return { status: 400, body: { ok: false } };
    if (running || starting) return { status: 409, body: { ok: false, message: "A sign-in is already waiting in its Chrome window." } };
    starting = true;
    let app;
    try { app = await garden.appAddress?.(); } finally { starting = false; }
    if (!app) return { status: 409, body: { ok: false, message: NOT_RUNNING } };
    set({ who, path, state: "waiting", opens: null, message: null });
    stop = new AbortController();
    const { signal } = stop, tried = [], attempt = log.begin(who, "window", `waiting for a person to sign in, from ${path}`, tried);
    const why = () => (tried.length ? tried.slice(-1 - paths.length).map((t) => `${t.path}: ${t.why}`).join("; ") : null);
    const isOther = (held) => someoneElse(held, app, garden.state?.scan?.roles ?? [], who);
    running = openSignin({ repo, isOther, app, base: garden.graph?.base ?? "", who, path, also: paths, settings: garden.state?.settings ?? null, kept: garden.keptFrom?.() ?? [], signal, onTry: (t) => tried.push(t) })
      .then(async ({ opens, is = null }) => {
        if (is) attempt.done("no", `is a ${roleUser(garden.graph?.roles?.find((r) => r.name === is) ?? { name: is })}'s`, "kept for that user instead");
        else if (opens === false) attempt.done("no", "signed in, but it doesn't get in", why());
        else attempt.done("in", "got in", tried.length ? `opened ${tried.at(-1).path}` : null);
        set({ who, path, state: "done", opens, ...(is ? { is } : {}), message: null });
        await garden.signedIn?.();
      }, (error) => {
        if (signal.aborted || error?.message === SIGNIN_CANCELLED) attempt.done("off", "cancelled");
        else attempt.done("no", error?.message === SIGNIN_CLOSED ? "closed before a sign-in" : error?.message === SIGNIN_NONE ? "no sign-in in five minutes" : "couldn't open", error?.message === SIGNIN_CLOSED || error?.message === SIGNIN_NONE ? null : String(error?.message ?? error).split("\n")[0]);
        set(signal.aborted || error?.message === SIGNIN_CANCELLED ? null : { who, path, state: "failed", opens: null, message: said(error) });
      })
      .finally(() => { running = null; stop = null; });
    return { status: 202, body: { ok: true } };
  }

  // Cancel: the window closes and the line under its button clears. Answered
  // once the sign-in has ended
  async function cancel() {
    if (!running || state?.state !== "waiting") return { status: 409, body: { ok: false } };
    stop?.abort();
    await running;
    return { status: 200, body: { ok: true } };
  }

  // With no paths, the journey's own pictures start again: one that stopped
  // before any was taken has no page to name
  function retry({ role, paths }) {
    if (typeof role !== "string" || !NAME.test(role)) return { status: 400, body: { ok: false } };
    if (paths === undefined) {
      const ok = garden.retryJourney?.(role) === true;
      return { status: ok ? 200 : 404, body: { ok } };
    }
    if (!Array.isArray(paths) || !paths.length || paths.length > 200 || !paths.every((p) => typeof p === "string" && p.startsWith("/"))) return { status: 400, body: { ok: false } };
    const n = garden.retakePages?.(paths.map((p) => `${role} ${p}`)) ?? 0;
    return { status: n ? 200 : 404, body: { ok: n > 0, n } };
  }

  // Only a demo login that opened a page is turned on (demoOf)
  async function demo({ who, on, more = false }) {
    if (typeof who !== "string" || !NAME.test(who) || who === "guest" || typeof on !== "boolean" || typeof more !== "boolean") return { status: 400, body: { ok: false } };
    return await garden.useDemo?.(who, on, { more }) ? { status: 200, body: { ok: true } } : { status: 409, body: { ok: false } };
  }

  // action: "signin", "demo", "cancel" or "retry"; header(name) reads a request header; text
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
    if (action === "demo") return demo(body);
    if (action === "retry") return retry(body);
    if (action === "cancel") return cancel();
    return { status: 404, body: { ok: false } };
  }

  return {
    token, respond,
    // The sign-ins are being reset: one under way is cancelled first
    async forget() { if (running) { stop?.abort(); await running; } if (state) set(null); },
    get state() { return state; },
    // For tests and hosts that wait on it
    get running() { return running; },
  };
}

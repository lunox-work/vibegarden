// This browser's sign-in, with no click. The garden's page and the app's
// pages are one origin, so the page can hand over what the app keeps for
// its session there, and the garden pictures the signed-in pages without
// asking the person to sign in a second time.
//
//   POST /vibegarden/signin/take   { storage, seen, use, again }: storage
//                                  is the origin's localStorage, seen the
//                                  names of the cookies a script can read;
//                                  the cookies themselves come in the
//                                  request (HttpOnly ones too). use: the
//                                  person asked for it (the tape's "Use
//                                  this browser's sign-in", the sign-in
//                                  sheet), so it is tried though taking is
//                                  off, and one that gets in turns taking
//                                  back on. again: one refused before is
//                                  tried once more. who: another signed-in
//                                  user than the first (Admin), with use,
//                                  or once it holds a copy already; left
//                                  out, the first signed-in user
//   POST /vibegarden/signin/drop   { who }: "Don't use it": the copy goes,
//                                  and no other is taken for this app
//
// The host decides what it is judged by (borrowAim in src/pictures.mjs):
// the first signed-in user by pages a visitor is stopped at, another by its
// own pages. It is handed over by the garden's page (src/viewer/borrow.js)
// and by the bubble on the app's own pages (src/viewer/bubble.js), which
// reads the token from status.json. Only one that gets in counts: a browser holding the copy
// must open one of those pages (opensWith in src/signin.mjs), with every
// renewal dropped, since the session is the person's browser's to renew.
// One that doesn't is thrown away, and its print remembered so the same is
// not tried twice. Nothing of it is ever sent back to a page.
//
// Every request carries the page's token and a JSON body, from the garden's
// own origin, on loopback (createHost's route): a page on another site can
// send none of those without asking first. Never in a builder's preview,
// and not at all with VIBEGARDEN_BORROW=0.
// Spec: docs/specs/2026-12-13-sign-in-tape-design.md
import { randomBytes } from "node:crypto";
import { optionalImport } from "../optional.mjs";
import { roleUser } from "../journeys.mjs";
import { NO_SIGNIN_LOG } from "../signin-report.mjs";
import { borrowOff, borrowedState, dropBorrowed, opensWith, saveBorrowed, savedPrint, setBorrowOff, signinPrint, whose } from "../signin.mjs";

export const TAKE_HEADER = "x-vibegarden-take";
export const TAKE_MAX = 1024 * 1024;
const NAME = /^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/;
const MAX_KEYS = 500;

async function opensInBrowser(state, hrefs, settings, more) {
  const { chromium } = await optionalImport("playwright");
  return opensWith(chromium, state, hrefs, { renewals: false, settings, ...more });
}
// What a browser handed over, by name alone
const heldIn = (state) => {
  const names = [...state.cookies.map((c) => c.name), ...state.origins.flatMap((o) => o.localStorage.map((e) => e.name))];
  return `it holds ${names.slice(0, 4).join(", ")}${names.length > 4 ? ` and ${names.length - 4} more` : ""}`;
};

// log: each try and how it came out (src/signin-report.mjs)
export function createTake({ repo, garden, opens = opensInBrowser, log = NO_SIGNIN_LOG } = {}) {
  const token = randomBytes(16).toString("hex");
  // The prints that didn't get in for a user, newest last, each with the
  // one it was instead ({ is }), and the check under way
  let refused = new Map(), forgotten = 0;
  let checking = null;
  const refuse = (judged, more = {}) => { refused.set(judged, more); if (refused.size > 20) refused.delete(refused.keys().next().value); };
  const no = (extra = {}) => ({ status: 200, body: { ok: true, took: false, ...extra } });

  async function take({ storage = {}, seen = [], use = false, again = false, who = null }, { cookie = "" }) {
    if (who !== null && (typeof who !== "string" || !NAME.test(who))) return { status: 400, body: { ok: false } };
    if (!storage || typeof storage !== "object" || Array.isArray(storage) || !Array.isArray(seen)) return { status: 400, body: { ok: false } };
    const entries = Object.entries(storage);
    if (entries.length > MAX_KEYS || !entries.every(([, v]) => typeof v === "string") || seen.length > MAX_KEYS || !seen.every((n) => typeof n === "string")) return { status: 400, body: { ok: false } };
    // Another user than the first: asked for by name, or already a copy
    const roles = garden.graph?.roles ?? [], first = roles.find((r) => r.kind !== "context" && r.name !== "guest")?.name;
    const asked = who ?? first, wanted = roles.find((r) => r.name === asked)?.signin !== "ok";
    if (use !== true && await borrowOff(repo)) { if (asked && wanted) log.say(asked, "browser", "off", "turned off", "someone chose not to use this browser's sign-in"); return no({ off: true }); }
    if (who && who !== first && use !== true && !roles.find((r) => r.name === who)?.borrowed) return no();
    const aim = garden.borrowAim?.(who);
    const app = aim && await garden.appAddress?.();
    if (!app) { if (asked && wanted) log.say(asked, "browser", "off", aim ? "the app isn't answering" : "no page to judge it by", aim ? null : "no page has stopped a visitor at a sign-in yet"); return no(); }
    const state = borrowedState({ app, cookie, seen, storage });
    if (!state.cookies.length && !state.origins.length) { if (wanted) log.say(aim.who, "browser", "no", "none here", "this browser keeps nothing for the app"); return no(); }
    const print = signinPrint(state, app);
    // The copy the garden already holds: nothing to do while it gets in
    const role = garden.graph?.roles?.find((r) => r.name === aim.who);
    if (role?.borrowed && role.signin === "ok" && print === await savedPrint(repo, aim.who, app)) return { status: 200, body: { ok: true, took: true, who: aim.who, same: true } };
    // Refused once by these pages: judged again only by others, as the
    // garden finds more pages a visitor is stopped at
    const judged = `${print} ${aim.paths.join(" ")}`;
    if (again !== true && refused.has(judged)) return no({ who: aim.who, ...refused.get(judged) });
    if (checking) return { status: 409, body: { ok: false, busy: true } };
    const hrefs = aim.paths.map((p) => new URL(p, app).href);
    const began = forgotten, tried = [], attempt = log.begin(aim.who, "browser", `opening ${aim.paths.join(", ")}`);
    checking = (async () => {
      const opened = await opens(state, hrefs, garden.state?.settings ?? {}, { kept: aim.kept ?? [], onTry: (t) => tried.push(t) }).catch((error) => { tried.push({ path: "the browser", why: String(error?.message ?? error).split("\n")[0] }); return false; });
      // Forgotten while it was judged: it isn't kept after all
      if (began !== forgotten) { attempt.done("off", "forgotten", "the sign-ins were reset while it was tried"); return no(); }
      if (!opened) {
        attempt.done("no", "didn't get in", [...tried.map((t) => `${t.path}: ${t.why}`), heldIn(state)].join("; "));
        refuse(judged);
        return no({ who: aim.who });
      }
      // Whose it is, where the app says: kept for that user, not for the
      // one it was asked for
      const people = garden.state?.scan?.roles ?? [], is = await whose(state, app, people), holder = is && people.some((r) => r.name === aim.who && r.fields) && roles.find((r) => r.name === is);
      if (began !== forgotten) { attempt.done("off", "forgotten", "the sign-ins were reset while it was tried"); return no(); }
      const keeper = holder && holder.name !== aim.who ? holder.name : aim.who;
      if (keeper !== aim.who) {
        attempt.done("no", `is a ${roleUser(holder)}'s`, "kept for that user instead");
        // Not judged again for this user: offered every few seconds, it
        // would have that one's pages taken again each time
        refuse(judged, { is: keeper });
        if (holder.signin === "ok" && !holder.borrowed) return no({ who: aim.who, is: keeper });
        log.say(keeper, "browser", "in", "got in", `the app says this browser's sign-in is a ${roleUser(holder)}'s`);
      } else attempt.done("in", "got in", [tried.length ? `opened ${tried.at(-1).path}` : null, is ? "the app says it is theirs" : null].filter(Boolean).join("; ") || null);
      await saveBorrowed(repo, keeper, state);
      if (use === true) await setBorrowOff(repo, false);
      await garden.signedIn?.();
      return { status: 200, body: { ok: true, took: true, who: keeper, ...(keeper !== aim.who ? { is: keeper } : {}) } };
    })().finally(() => { checking = null; });
    return checking;
  }

  async function drop({ who }) {
    if (typeof who !== "string" || !NAME.test(who)) return { status: 400, body: { ok: false } };
    const gone = await dropBorrowed(repo, who);
    if (!gone) return { status: 404, body: { ok: false } };
    await setBorrowOff(repo, true);
    await garden.signedIn?.();
    return { status: 200, body: { ok: true } };
  }

  // action: "take" or "drop"; header(name) reads a request header; origin
  // is the address the request came to; text is the body
  async function respond({ method, action, header, origin, text }) {
    if (method !== "POST") return { status: 405, body: { ok: false } };
    if (header(TAKE_HEADER) !== token) return { status: 403, body: { ok: false } };
    // From the garden's own page: a browser names the page's origin on a POST
    const from = header("origin");
    if (from && origin && from !== origin) return { status: 403, body: { ok: false } };
    if (!/^application\/json\b/i.test(header("content-type") ?? "")) return { status: 415, body: { ok: false } };
    if ((text ?? "").length > TAKE_MAX) return { status: 413, body: { ok: false } };
    let body;
    try { body = JSON.parse(text); } catch { return { status: 400, body: { ok: false } }; }
    if (!body || typeof body !== "object") return { status: 400, body: { ok: false } };
    if (action === "take") return take(body, { cookie: header("cookie") ?? "" });
    if (action === "drop") return drop(body);
    return { status: 404, body: { ok: false } };
  }

  return {
    token, respond,
    // The sign-ins were reset: one being judged isn't kept, and one refused
    // before is judged afresh
    forget() { forgotten++; refused = new Map(); },
    // For tests and hosts that wait on it
    get checking() { return checking; },
  };
}

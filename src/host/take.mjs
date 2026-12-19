// This browser's sign-in, with no click. The garden's page and the app's
// pages are one origin, so the page can hand over what the app keeps for
// its session there, and the garden pictures the signed-in pages without
// asking the person to sign in a second time.
//
//   POST /vibegarden/signin/take   { storage, seen, indexedDB, use, again,
//                                  ended }:
//                                  storage is the origin's localStorage,
//                                  indexedDB its sign-in library's own
//                                  databases (Firebase's), seen the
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
//                                  out, the first signed-in user. ended:
//                                  this browser held a sign-in when it last
//                                  offered and holds none now; a copy taken
//                                  from it goes (the person signed out)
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
// The copy holds no refresh token (borrowedState, src/no-refresh.mjs): it
// can only run out. The person's page hands over a newer one whenever their
// session changes, and before the copy is due where a page is open; the
// newest is kept (an older one offered after it is the same as kept), and
// one already due is said to have run out, with no browser opened.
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
import { looksLikeSession, sessionNamed } from "../signin-words.mjs";
import { borrowOff, borrowedState, browserIs, dropBorrowed, opensWith, saveBorrowed, savedPrint, savedState, setBorrowOff, setBrowserIs, signinPrint, whose } from "../signin.mjs";
import { DUE_MS, copyEnds, sameSession } from "../no-refresh.mjs";

export const TAKE_HEADER = "x-vibegarden-take";
export const TAKE_MAX = 1024 * 1024;
const NAME = /^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/;
const MAX_KEYS = 500;

// more.browser gives the garden's kept browser, where it has one: the check
// opens its own context in it and saves a launch (3 s warm, half a minute
// cold). One that can't be had gives way to a browser launched for the check
async function opensInBrowser(state, hrefs, settings, { browser = null, ...more } = {}) {
  const { chromium } = await optionalImport("playwright");
  const kept = await Promise.resolve().then(() => (typeof browser === "function" ? browser() : browser)).catch(() => null);
  return opensWith(chromium, state, hrefs, { renewals: false, settings, ...more, browser: kept ?? null });
}
// What the log says of a state with nothing that looks like a session
export const NOTHING_LIKE = "nothing this browser keeps for the app looks like a sign-in";
export const SIGNED_OUT = "this browser held the sign-in its copy was made of, and holds none now";
export const RAN_OUT_HERE = "this browser's own session is due to be renewed: the app renews it when one of its pages is open here";
// A check that didn't end in time: said, with Try again, and not held
// against the sign-in
export const TAKE_LATE = "That took too long. Try again.";
export const OPENS_MS = 20_000;
// The check is stopped this long before the answer is due, so it has
// closed what it opened by then
const stopBefore = (ms) => Math.min(2000, Math.max(50, Math.round(ms / 10)));
// What a browser handed over, by name alone
const heldIn = (state) => {
  const names = [...state.cookies.map((c) => c.name), ...state.origins.flatMap((o) => [...o.localStorage.map((e) => e.name), ...(o.indexedDB ?? []).map((d) => d.name)])];
  return `it holds ${names.slice(0, 4).join(", ")}${names.length > 4 ? ` and ${names.length - 4} more` : ""}`;
};

// The sign-in library's databases a page handed over (readSessionDbs in
// src/signin-words.mjs), as Playwright's storageState keeps them: a few, by
// a database's name that looks like a session's, or null for anything else
const MAX_DBS = 4, MAX_STORES = 20, MAX_RECORDS = 200;
const keyPathOk = (k) => k === null || typeof k === "string" || (Array.isArray(k) && k.length <= 8 && k.every((x) => typeof x === "string"));
function databasesOf(dbs) {
  if (dbs === undefined) return [];
  if (!Array.isArray(dbs) || dbs.length > MAX_DBS) return null;
  const ok = dbs.every((d) => d && typeof d.name === "string" && sessionNamed(d.name) && Number.isInteger(d.version) && d.version >= 1 && Array.isArray(d.stores) && d.stores.length <= MAX_STORES
    && d.stores.every((s) => s && typeof s.name === "string" && typeof s.autoIncrement === "boolean" && keyPathOk(s.keyPath ?? null)
      && Array.isArray(s.indexes) && s.indexes.every((x) => x && typeof x.name === "string" && keyPathOk(x.keyPath) && x.keyPath !== null)
      && Array.isArray(s.records) && s.records.length <= MAX_RECORDS && s.records.every((r) => r && typeof r === "object" && "value" in r && ((s.keyPath ?? null) !== null || ["string", "number"].includes(typeof r.key)))));
  if (!ok) return null;
  return dbs.map((d) => ({ name: d.name, version: d.version, stores: d.stores.map((s) => ({ name: s.name, autoIncrement: s.autoIncrement, keyPath: s.keyPath ?? null, records: s.records.map((r) => ((s.keyPath ?? null) === null ? { key: r.key, value: r.value } : { value: r.value })), indexes: s.indexes.map((x) => ({ name: x.name, keyPath: x.keyPath, multiEntry: !!x.multiEntry, unique: !!x.unique })) })) }));
}

// log: each try and how it came out (src/signin-report.mjs). opensMs: how
// long a check may take. It is told to stop a little before that (signal),
// and at opensMs the answer goes all the same: took: false with retry and
// TAKE_LATE, never remembered as a refusal. While a check that ran out is
// still ending, every other offer is busy (409), so checks never pile up
// on an app that is slow to answer
export function createTake({ repo, garden, opens = opensInBrowser, opensMs = OPENS_MS, log = NO_SIGNIN_LOG } = {}) {
  const token = randomBytes(16).toString("hex");
  // The prints that didn't get in for a user, newest last, each with the
  // one it was instead ({ is }), and the check under way
  let refused = new Map(), forgotten = 0;
  let checking = null;
  const refuse = (judged, more = {}) => { refused.set(judged, more); if (refused.size > 20) refused.delete(refused.keys().next().value); };
  const no = (extra = {}) => ({ status: 200, body: { ok: true, took: false, ...extra } });
  // No who: nothing was found out about anyone's sign-in
  const late = () => no({ retry: true, reason: TAKE_LATE });

  async function take({ storage = {}, seen = [], indexedDB: dbs, use = false, again = false, who = null, ended = false }, { cookie = "" }) {
    if (who !== null && (typeof who !== "string" || !NAME.test(who))) return { status: 400, body: { ok: false } };
    if (!storage || typeof storage !== "object" || Array.isArray(storage) || !Array.isArray(seen)) return { status: 400, body: { ok: false } };
    const entries = Object.entries(storage);
    if (entries.length > MAX_KEYS || !entries.every(([, v]) => typeof v === "string") || seen.length > MAX_KEYS || !seen.every((n) => typeof n === "string")) return { status: 400, body: { ok: false } };
    const indexedDB = databasesOf(dbs);
    if (!indexedDB) return { status: 400, body: { ok: false } };
    // Another user than the first: asked for by name, or already a copy
    const roles = garden.graph?.roles ?? [], first = roles.find((r) => r.kind !== "context" && r.name !== "guest")?.name;
    const asked = who ?? first, wanted = roles.find((r) => r.name === asked)?.signin !== "ok";
    // This browser held a sign-in a moment ago and holds none now (ended,
    // which its page says only then): the person signed out, or let it
    // end. The copy taken from it goes with it, and its pages are pending
    // again, until a sign-in is handed over or made
    if (ended === true && roles.find((r) => r.name === asked)?.borrowed) {
      const at = await garden.appAddress?.().catch(() => null);
      const now = at ? borrowedState({ app: at, cookie, seen, storage, indexedDB }) : null;
      if (now && !looksLikeSession(now) && await dropBorrowed(repo, asked)) {
        log.say(asked, "browser", "no", "signed out", SIGNED_OUT);
        await garden.signedIn?.();
        return no({ who: asked, signedOut: true });
      }
    }
    if (use !== true && await borrowOff(repo)) { if (asked && wanted) log.say(asked, "browser", "off", "turned off", "someone chose not to use this browser's sign-in"); return no({ off: true }); }
    if (who && who !== first && use !== true && !roles.find((r) => r.name === who)?.borrowed) return no();
    // The person said this browser's sign-in is another user's: not the
    // first's with no click, until they say so on its own tape
    const said = use !== true && asked === first ? await browserIs(repo) : null;
    if (said && said !== first) { if (wanted) log.say(first, "browser", "off", "someone else's", `the person said this browser's sign-in is a ${roleUser({ name: said })}'s`); return no(); }
    const aim = garden.borrowAim?.(who);
    const app = aim && await garden.appAddress?.();
    if (!app) { if (asked && wanted) log.say(asked, "browser", "off", aim ? "the app isn't answering" : "no page to judge it by", aim ? null : "no page has stopped a visitor at a sign-in yet"); return no(); }
    const state = borrowedState({ app, cookie, seen, storage, indexedDB });
    if (!state.cookies.length && !state.origins.length) { if (wanted) log.say(aim.who, "browser", "no", "none here", "this browser keeps nothing for the app"); return no(); }
    // Nothing a sign-in could be made of (looksLikeSession): no browser is
    // opened for it. A saving, not the safeguard, which is what it opens
    if (!looksLikeSession(state)) { if (wanted) log.say(aim.who, "browser", "no", "none here", NOTHING_LIKE); return no(); }
    const print = signinPrint(state, app);
    // The copy the garden already holds: nothing to do while it gets in
    const role = garden.graph?.roles?.find((r) => r.name === aim.who);
    if (role?.borrowed && role.signin === "ok" && print === await savedPrint(repo, aim.who, app)) return { status: 200, body: { ok: true, took: true, who: aim.who, same: true } };
    // The copy the garden holds runs longer than this one (a newer one came
    // from another tab first): it stays, the newest
    const ends = copyEnds(state);
    if (role?.borrowed && role.signin === "ok" && ends !== null) {
      const kept = await savedState(repo, aim.who), held = copyEnds(kept);
      if (held !== null && held > ends) return { status: 200, body: { ok: true, took: true, who: aim.who, same: true } };
      // The same person's same session, renewed by their browser: the copy
      // that got in, with a later end. Kept in its place at once, with no
      // check, so the copy never stands due while a newer one waits for one
      if (held !== null && ends > held && sameSession(state, kept) && !checking) {
        await saveBorrowed(repo, aim.who, state);
        await garden.signedIn?.();
        return { status: 200, body: { ok: true, took: true, who: aim.who, renewed: true } };
      }
    }
    // Refused once by these pages: judged again only by others, as the
    // garden finds more pages a visitor is stopped at
    const judged = `${print} ${aim.paths.join(" ")}`;
    if (again !== true && refused.has(judged)) return no({ who: aim.who, ...refused.get(judged) });
    // This browser's own session is due too: a copy of it, holding no
    // refresh token, would be out for the app already. Said once, with no
    // browser opened; the app renews it when one of its pages opens here
    if (ends !== null && ends - DUE_MS <= Date.now()) {
      if (wanted) log.say(aim.who, "browser", "no", "ran out", RAN_OUT_HERE);
      refuse(judged, { ranOut: true });
      return no({ who: aim.who, ranOut: true });
    }
    if (checking) return { status: 409, body: { ok: false, busy: true } };
    const hrefs = aim.paths.map((p) => new URL(p, app).href);
    const began = forgotten, tried = [], attempt = log.begin(aim.who, "browser", `opening ${aim.paths.join(", ")}`, tried);
    const stopping = new AbortController();
    let due = null;
    const stop = setTimeout(() => stopping.abort(), Math.max(0, opensMs - stopBefore(opensMs)));
    const work = (async () => {
      const opened = await opens(state, hrefs, garden.state?.settings ?? {}, { kept: aim.kept ?? [], seen: aim.seen ?? {}, onTry: (t) => tried.push(t), browser: () => garden.browser?.(), signal: stopping.signal }).catch((error) => { tried.push({ path: "the browser", why: String(error?.message ?? error).split("\n")[0] }); return false; });
      // Forgotten while it was judged: it isn't kept after all
      if (began !== forgotten) { attempt.done("off", "forgotten", "the sign-ins were reset while it was tried"); return no(); }
      // Stopped before it had an answer: nothing is known of this sign-in,
      // so nothing is kept or held against it
      if (stopping.signal.aborted) { attempt.done("off", "took too long", [...tried.map((t) => `${t.path}: ${t.why ?? "opened"}`), `stopped after ${Math.round(opensMs / 1000)} s`].join("; ")); return late(); }
      // It answered in time: what is left (whose it is, saving it) is not
      // cut short
      clearTimeout(stop);
      clearTimeout(due);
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
      if (use === true) {
        await setBorrowOff(repo, false);
        // Pressed on a journey's own tape: the person says whose it is. The
        // first user's copy of this same sign-in was never theirs
        await setBrowserIs(repo, keeper === first ? null : keeper);
        if (keeper !== first && first && roles.find((r) => r.name === first)?.borrowed && await savedPrint(repo, first, app) === print) await dropBorrowed(repo, first);
      }
      await garden.signedIn?.();
      return { status: 200, body: { ok: true, took: true, who: keeper, ...(keeper !== aim.who ? { is: keeper } : {}) } };
    })();
    // Busy until it has really ended, however long ago it was answered
    const mine = work.catch(() => {}).finally(() => { clearTimeout(stop); if (checking === mine) checking = null; });
    checking = mine;
    return Promise.race([work, new Promise((done) => { due = setTimeout(() => done(late()), opensMs); })]).finally(() => clearTimeout(due));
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

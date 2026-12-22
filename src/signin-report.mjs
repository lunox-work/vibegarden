// How the garden got in as each of the app's users, and what it tried, for
// the Dev panel's lunox tab, and in a file. The log hears each try where it
// is made: this browser's sign-in handed over (src/host/take.mjs), the
// sign-in window (src/host/mend.mjs), and a saved sign-in and a demo login
// as the pictures used them (followSaved). A garden with an output folder
// always has one, and writes each finished try to <out>/signin/log.jsonl
// (signinFile); a caller with none gets NO_SIGNIN_LOG, which keeps nothing.
// signinReport puts the ring beside what the graph and the pictures say.
//
// Nothing of a sign-in itself is ever in it: names of cookies and keys,
// paths and times, never a value, an email, a query or a page's text.
// Specs: docs/specs/2026-12-17-lunox-tab-design.md,
// docs/specs/2026-12-18-sign-in-that-holds-design.md (B)
import { appendFile, chmod, mkdir, readFile, rm, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { needsSignin, pictureKey, sketchKey, stoppedAtSignin, visitorSaw } from "./pictures.mjs";
import { roleUser } from "./journeys.mjs";
import { pagesOf as pagesIn } from "./pages.mjs";
import { reasonFor } from "./signin-reasons.mjs";
import { DOOR_PAGE, SIGNIN_PATH } from "./signin-words.mjs";
import { writeWhole } from "./util.mjs";

const MOST = 120;
export const WAYS = { saved: "saved sign-in", dev: "dev sign-in", browser: "this browser's sign-in", window: "sign-in window", demo: "demo login" };
export const NO_SIGNIN_LOG = Object.freeze({ begin: () => ({ done() {} }), say() {}, note() {}, clear() {}, view: () => null });
export const SIGNIN_LOG = join("signin", "log.jsonl");

// The file a garden's log is written to, one finished try a line:
// { at, ms, who, way, state, outcome, why, reason, pages: [{ path, why }],
// n, app }. reason: a name from the fixed list (src/signin-reasons.mjs).
// way: saved, dev (a dev sign-in the person set), browser, window, or the
// demo login's own (answers, server, inside, hook, soft, declared, fuller,
// copy; demo for one that opened none). n: how many times this user's way has given this answer in a row;
// the same answer again is written once more only when n doubles. app:
// what the app is built on, as names (appNames), asked for once, when the
// first line is written, never on the way to it. At most bytes, then the
// older half is dropped. File 0600, its folder 0700. Every write waits its
// turn and none is waited for: a file that can't be written loses the line,
// and the garden goes on
export function signinFile(file, { app = null, most = 1024 * 1024 } = {}) {
  let queue = Promise.resolve(), size = null, names = null, last = new Map();
  const ready = async () => {
    if (size !== null) return;
    await mkdir(dirname(file), { recursive: true, mode: 0o700 });
    await chmod(dirname(file), 0o700).catch(() => {});
    await chmod(file, 0o600).catch(() => {});
    size = (await stat(file).catch(() => null))?.size ?? 0;
  };
  const halve = async () => {
    const text = await readFile(file, "utf8"), from = text.indexOf("\n", Math.floor(text.length / 2)) + 1, kept = from > 0 ? text.slice(from) : "";
    await writeWhole(file, kept, { mode: 0o600 });
    size = Buffer.byteLength(kept);
  };
  const put = async (row) => {
    const key = `${row.who}\0${row.way}`, answer = JSON.stringify([row.state, row.outcome, row.why]), was = last.get(key);
    if (was?.answer === answer) { was.n++; if (was.n & (was.n - 1)) return; } else last.set(key, { answer, n: 1 });
    const n = last.get(key).n;
    try { names ??= (await app?.()) ?? null; } catch { names = null; }
    const line = `${JSON.stringify({ ...row, n, app: names })}\n`;
    for (let i = 0; ; i++) {
      try {
        await ready();
        await appendFile(file, line, { mode: 0o600 });
        break;
      } catch (error) {
        // Its folder removed under it (the Dev panel's all): made again once
        if (error?.code !== "ENOENT" || i) throw error;
        size = null;
      }
    }
    size += Buffer.byteLength(line);
    if (size > most) await halve();
  };
  const then = (work) => (queue = queue.then(work).catch(() => {}));
  return {
    write: (row) => then(() => put(row)),
    // Gone, with what it counted: the next line starts it again
    clear: () => then(async () => { last = new Map(); names = null; size = null; await rm(file, { force: true }); }),
    get settled() { return queue; },
  };
}

// The names the file's lines carry of the app (readAppProfile's lines),
// or null while there are none to read
export function appNames(profile) {
  const of = (id) => profile?.lines?.find((l) => l.id === id)?.value ?? null;
  return profile?.lines ? { framework: of("framework"), renders: of("rendered"), library: of("signin"), checked: of("checks"), database: of("database") } : null;
}

const MOST_PAGES = 8;
// What goes into the file of a try: its pages by path alone, no query
const rowOf = (t, pages = []) => ({
  at: new Date(t.at).toISOString(), ms: Math.max(0, (t.end ?? t.at) - t.at), who: t.who, way: t.way, state: t.state, outcome: t.outcome, why: t.why, reason: t.reason ?? reasonFor(t),
  pages: pages.slice(-MOST_PAGES).map((p) => ({ path: String(p.path ?? "").split(/[?#]/)[0], why: p.why ?? null })),
});

// A try: whose, which way, how it came out. state: "in" (it got in), "no"
// (it didn't), "off" (nothing was tried), null while it is under way. The same
// answer again is the same line, counted: an offer is made again on every
// page a visitor is stopped at. file: where each finished try is written
// as well (signinFile), with the pages it was judged by (begin's pages,
// filled in as it goes). note(): a line for the file alone, which the ring
// and so the lunox tab never show
export function createSigninLog({ max = MOST, now = Date.now, file = null, app = null } = {}) {
  let tries = [], ids = 0;
  const kept = file ? signinFile(file, { app }) : null;
  const begin = (who, way, why = null, pages = []) => {
    const entry = { id: ++ids, who, way, state: null, outcome: "under way", why, at: now(), end: null, n: 1 };
    tries.push(entry);
    if (tries.length > max) tries.splice(0, tries.length - max);
    return {
      done(state, outcome, why = null) {
        if (entry.end !== null) return;
        Object.assign(entry, { state, outcome, why, reason: reasonFor({ state, outcome, why }), end: now() });
        kept?.write(rowOf(entry, pages));
        const before = tries.findLast((t) => t !== entry && t.who === who && t.way === way && t.end !== null);
        if (before && before.state === state && before.outcome === outcome && before.why === why) {
          Object.assign(before, { n: before.n + 1, at: entry.at, end: entry.end, reason: entry.reason });
          tries = tries.filter((t) => t !== entry && t !== before).concat(before);
        }
      },
    };
  };
  return {
    begin,
    say: (who, way, state, outcome, why = null, pages = []) => begin(who, way, null, pages).done(state, outcome, why),
    note: (who, way, state, outcome, why = null, pages = []) => { const at = now(); kept?.write(rowOf({ who, way, state, outcome, why, at, end: at }, pages)); },
    // The ring, and the file with it; resolves once that is gone
    clear() { tries = tries.filter((t) => t.end === null); return kept?.clear(); },
    view: () => ({ now: now(), tries: tries.map((t) => ({ ...t })) }),
    settled: () => kept?.settled,
  };
}

// The pages of who's that say whether its sign-in gets in
const stoppedOf = (pictures, who) => [...pictures.values()].filter((p) => p.role === who && p.status !== "sketch" && stoppedAtSignin(p));
const whereTo = (p) => (p.status === "gate" ? `${p.path} asks to sign in` : `${p.path} was sent to ${p.landed}`);

// A saved sign-in, said each time the pictures show another answer for it.
// Called with each snapshot of the garden; clear() once they were reset.
// And a demo login, into the file alone (note: the lunox tab says it from
// the graph), once its pictures are taken (busy() false) and each time
// they say something else: a line for each way that opened pages, with
// those pages, or one (way demo) for the pages it opened none of
export function followSaved(log, { busy = () => false } = {}) {
  const said = new Map(), demos = new Map();
  const follow = (graph, pictures) => {
    for (const role of graph?.roles ?? []) {
      if (role.kind === "context" || role.name === "guest") continue;
      if (role.demo && ["ready", "stuck", "copy", "none"].includes(role.demo.state) && !busy()) sayDemo(role, pictures);
      // Already said: nothing to look through (pictures only grow until a reset clears this)
      if (!role.signin || said.get(role.name) === role.signin) continue;
      const mine = role.signin === "none" || role.signin === "visitor" ? [] : [...pictures.values()].filter((p) => p.role === role.name && p.status !== "sketch");
      // Saved, and nothing opened with it yet: nothing to say. A copy that
      // ran out (due) says so with its pages still to be taken again
      const answer = role.signin === "none" || role.signin === "visitor" ? role.signin : mine.length || role.due ? role.signin : null;
      if (!answer || said.get(role.name) === answer) continue;
      const before = said.get(role.name);
      said.set(role.name, answer);
      // No page asks a sign-in of it yet (likeVisitorOf in src/pictures.mjs)
      if (answer === "visitor") { log.say(role.name, "saved", "off", "nothing behind a check", "no page of this app asks for a sign-in yet: the same as Visitor"); continue; }
      if (answer === "none") { log.say(role.name, "saved", "no", before && before !== "visitor" ? "forgotten" : "none saved"); continue; }
      const way = role.borrowed ? "browser" : role.dev ? "dev" : "saved", stopped = stoppedOf(pictures, role.name);
      if (answer === "ok") log.say(role.name, way, "in", "got in", `opened ${(mine.find((p) => p.status === "captured" && pictures.get(pictureKey("guest", p.path))?.status !== "captured") ?? mine.find((p) => p.status === "captured"))?.path ?? "a page"}`, mine.map((p) => ({ path: p.path, why: p.status === "captured" ? null : p.status })));
      else {
        // The app asked to renew the copy's session, which is the person's
        // browser's to do: it ran out, wherever its pages went
        // Or the copy, which holds no refresh token, was due (expired)
        const renewed = mine.some((p) => p.renewal), expired = !renewed && (!!role.due || mine.some((p) => p.expired)), waited = mine.filter((p) => p.status === "captured" && p.waiting);
        const after = stopped[0] ? `; ${whereTo(stopped[0])}` : waited[0] ? `; ${waited[0].path} was still loading` : "";
        const why = renewed ? `the app asked to renew its session${after}` : expired ? `its session ran out${after}` : stopped[0] ? whereTo(stopped[0]) : waited[0] ? `${waited[0].path} was still loading` : null;
        log.say(role.name, way, "no", stopped.some((p) => p.opened) || renewed || expired ? "ran out" : "didn't get in", why, [...stopped.map((p) => ({ path: p.path, why: whereTo(p).slice(p.path.length + 1) })), ...waited.map((p) => ({ path: p.path, why: "was still loading" }))]);
      }
    }
  };
  const sayDemo = (role, pictures) => {
    const { state, opened, of } = role.demo, answer = `${state} ${opened} ${of}`;
    if (demos.get(role.name) === answer) return;
    demos.set(role.name, answer);
    // Counted over the pages role.demo counts (demoOf in src/pictures.mjs):
    // those a visitor can't open, never the sign-in page. Every sketch of
    // the journey made it "opened 19 of 2"
    const made = [...pictures.values()].filter((p) => p.role === role.name && p.status === "sketch" && !DOOR_PAGE.test(p.path) && !visitorSaw(pictures, p.path)), by = new Map();
    for (const p of made.filter((p) => p.screenshot)) { const way = p.copy ? "copy" : p.way ?? "demo"; by.set(way, [...(by.get(way) ?? []), p]); }
    for (const [way, pages] of by) log.note(role.name, way, "demo", `opened ${pages.length} of ${of} pages`, null, pages.map((p) => ({ path: p.path, why: null })));
    const not = made.filter((p) => !p.screenshot);
    if (!by.size) log.note(role.name, "demo", "no", state === "none" ? NOTHING_TO_TRY : state === "copy" ? "the app's server kept it out: needs a private copy of the app" : `opened none of ${of} pages`, role.demo.why ?? null, not.map((p) => ({ path: p.path, why: p.reason ?? null })));
  };
  follow.clear = () => { said.clear(); demos.clear(); };
  return follow;
}

// A demo login with no page to try it on (role.demo "none")
export const NOTHING_TO_TRY = "nothing to try it on";
// The ways a demo login opens a page (waysOf in src/demo/open.mjs), said
const OPENED_BY = { samples: "answering what the page asks, with sample rows", "samples inside": "moving on from Home, with sample rows", answers: "answering what the page asks", server: "the app's own server answering for them", inside: "moving on from Home", hook: "its sign-in hook answered", soft: "filling in what was missing", declared: "only what its types declare", fuller: "filling in everything", copy: "a private copy of the app" };
const openedBy = (opened) => {
  const by = new Map();
  for (const p of opened) { const way = p.copy ? "copy" : p.way; if (way) by.set(way, (by.get(way) ?? 0) + 1); }
  return [...by].sort((a, b) => b[1] - a[1]).map(([way, n]) => `${n} by ${OPENED_BY[way] ?? way}`).join(", ");
};
const article = (name) => `${/^[aeiou]/i.test(name) ? "an" : "a"} ${name}`;

// Each of the app's users: { who, name, kind, how, state, pages, sees,
// bare, missing, tried }. state: "in", "demo" (a demo login opens pages,
// used or offered), "no", or null for one with no sign-in to have. sees is what the person building the app has in
// front of them for that user; bare, the pages that show nothing, and why;
// missing, those that may be short of data. plan: whether the app's server
// can answer for a demo login (src/stand-in-plan.mjs)
export function signinReport({ graph, pictures = new Map(), log = null, plan = null, sketching = true, usable = {} }) {
  if (!graph) return [];
  const tries = log?.tries ?? [], pagesOf = (who) => pagesIn(graph, who);
  return graph.roles.map((role) => {
    const who = role.name, pages = pagesOf(who), opened = pages.filter((p) => p.status === "observed"), sketched = role.signin === "demo" ? opened : pages.filter((p) => p.sketch), name = roleUser(role), all = pages.length;
    const user = { who, name, kind: role.kind ?? "account", pages: { all, opened: role.signin === "demo" ? 0 : opened.length, demo: sketched.length }, sees: "", bare: [], missing: [], tried: [] };
    if (user.kind === "context") return { ...user, name: `${name} · ${who}`, how: "the same person in front of their own record", state: null, sees: "Bare branches: nobody is ever shown as this one." };
    const sketches = new Map(pages.map((p) => [p.path, pictures.get(sketchKey(who, p.path))])), got = role.signin === "ok", shown = (p) => p.status === "observed" || p.sketch;
    const why = (p) => {
      const real = role.signin === "demo" ? null : pictures.get(pictureKey(who, p.path)), sketch = sketches.get(p.path);
      if (SIGNIN_PATH.test(p.path) && (real?.landed || /^Went to/.test(sketch?.reason ?? ""))) return "the sign-in page: a signed-in person is sent on";
      if (real?.status === "captured" && (real.renewal || real.expired)) return "its sign-in ran out";
      if (real?.status === "captured" && real.waiting) return "was still loading";
      if (real && real.status !== "captured") return real.status === "gate" ? "asks to sign in" : real.status === "redirected" ? `sent to ${real.landed}` : real.reason ?? "didn't open";
      if (sketch?.reason) return sketch.reason === "Sign-in gate" ? "asks to sign in" : sketch.reason.replace(/^Went to (.+) instead$/, "sent to $1");
      return p.path.includes(":") ? "no address to open it at yet" : "not opened yet";
    };
    user.bare = pages.filter((p) => !shown(p)).map((p) => ({ path: p.path, why: why(p) }));
    user.missing = pages.filter(shown).map((p) => ({ path: p.path, requests: (p.status === "observed" && role.signin !== "demo" ? pictures.get(pictureKey(who, p.path)) : sketches.get(p.path))?.dropped ?? [] })).filter((m) => m.requests.length);
    if (who === "guest") return { ...user, how: "needs no sign-in", state: null, sees: `${opened.length} of ${all} pages as they are.` };
    // No page asks a sign-in of it yet: Visitor's pages are its own for now
    if (role.signin === "visitor") return { ...user, how: "needs no sign-in yet: no page stops a visitor", state: null, tried: tries.filter((t) => t.who === who), sees: `${all} bare branches, with a line over the tree: no page of this app asks for a sign-in yet, so Visitor's pages are the ones to see.` };
    user.tried = tries.filter((t) => t.who === who);
    const demo = role.demo ?? null, used = role.signin === "demo", server = plan && (plan.server ? `the app's server can answer too, through ${plan.how}` : plan.why);
    if (needsSignin(role) || used) {
      const made = [...sketches.values()].filter(Boolean), drew = made.filter((s) => s.screenshot), failed = made.filter((s) => !s.screenshot);
      user.tried.push({ who, way: "demo", n: 1, at: null, end: null,
        ...(!sketching ? { state: "off", outcome: "turned off", why: null }
          : !demo ? { state: null, outcome: "waiting for the app and its pictures", why: server }
          : demo.state === "trying" ? { state: null, outcome: made.length ? `trying: opened ${drew.length} of ${made.length} pages so far` : "waiting for the app and its pictures", why: server }
          : demo.state === "making" ? { state: null, outcome: "a private copy of the app is running to make it", why: server }
          : demo.state === "copy" ? { state: "no", outcome: "the app's server kept it out: needs a private copy of the app", why: server }
          : demo.state === "none" ? { state: "no", outcome: NOTHING_TO_TRY, why: demo.why ?? null }
          : demo.state === "stuck" ? { state: "no", outcome: `opened none of ${made.length} pages`, why: [failed[0] ? `${failed[0].path}: ${failed[0].reason}` : demo.why, server].filter(Boolean).join("; ") }
          : { state: "demo", outcome: `${used ? "in use: " : ""}opened ${drew.length} of ${made.length} pages`, why: [openedBy(drew), server].filter(Boolean).join("; ") || null }) });
    }
    if (usable[who] === false) user.tried.push({ who, way: "saved", n: 1, at: null, end: null, state: "no", outcome: "can't be used in the live frame", why: "it is kept in IndexedDB alone" });
    const kept = role.borrowed ? WAYS.browser : role.dev ? WAYS.dev : WAYS.saved;
    const ready = demo?.state === "ready", as = `${article(name)}, made up, ${demo?.appData ? "over the data the app is running on" : demo?.samples ? "with sample data and none of anyone's" : "with none of anyone's data"}`;
    user.state = got ? "in" : ready ? "demo" : "no";
    user.how = got ? kept : used ? "demo login" : ready ? "demo login, offered" : role.signin === "out" ? `${kept}, no longer gets in` : "nothing got in";
    const asked = demo?.state === "copy" ? "Sign in, or Make a demo login, which runs a private copy of the app" : demo?.state === "making" || demo?.state === "trying" ? "Sign in, while a demo login is being made" : "Only Sign in, until someone does";
    user.sees = got ? `${opened.length} of ${all} pages as they are, signed in.`
      : used ? `${sketched.length} of ${all} pages as ${as}${user.bare.length ? `, and ${user.bare.length} bare` : ""}. A line over the tree says so, with Sign in and Stop using it.`
      : ready ? `A padlock, with Sign in and Use a demo login: ${sketched.length} of ${all} pages as ${as}.`
      : `${all} bare branches and a padlock. ${asked}.`;
    return user;
  });
}

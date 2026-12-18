// How the garden got in as each of the app's users, and what it tried, for
// the Dev panel's lunox tab. The log hears each try where it is made: this
// browser's sign-in handed over (src/host/take.mjs), the sign-in window
// (src/host/mend.mjs), and a saved sign-in as the pictures used it
// (followSaved). Everywhere else those get NO_SIGNIN_LOG, which keeps
// nothing. signinReport puts it beside what the graph and the pictures say.
//
// Nothing of a sign-in itself is ever in it: names of cookies and keys,
// paths and times, never a value, an email or a query.
// Spec: docs/specs/2026-12-17-lunox-tab-design.md
import { needsSignin, pictureKey, sketchKey, stoppedAtSignin } from "./pictures.mjs";
import { roleUser } from "./journeys.mjs";
import { pagesOf as pagesIn } from "./pages.mjs";
import { SIGNIN_PATH } from "./signin-words.mjs";

const MOST = 120;
export const WAYS = { saved: "saved sign-in", browser: "this browser's sign-in", window: "sign-in window", demo: "demo login" };
export const NO_SIGNIN_LOG = Object.freeze({ begin: () => ({ done() {} }), say() {}, clear() {}, view: () => null });

// A try: whose, which way, how it came out. state: "in" (it got in), "no"
// (it didn't), "off" (nothing was tried), null while it is under way. The same
// answer again is the same line, counted: an offer is made again on every
// page a visitor is stopped at
export function createSigninLog({ max = MOST, now = Date.now } = {}) {
  let tries = [], ids = 0;
  const begin = (who, way, why = null) => {
    const entry = { id: ++ids, who, way, state: null, outcome: "under way", why, at: now(), end: null, n: 1 };
    tries.push(entry);
    if (tries.length > max) tries.splice(0, tries.length - max);
    return {
      done(state, outcome, why = null) {
        if (entry.end !== null) return;
        Object.assign(entry, { state, outcome, why, end: now() });
        const before = tries.findLast((t) => t !== entry && t.who === who && t.way === way && t.end !== null);
        if (before && before.state === state && before.outcome === outcome && before.why === why) {
          Object.assign(before, { n: before.n + 1, at: entry.at, end: entry.end });
          tries = tries.filter((t) => t !== entry && t !== before).concat(before);
        }
      },
    };
  };
  return {
    begin,
    say: (who, way, state, outcome, why = null) => begin(who, way).done(state, outcome, why),
    clear() { tries = tries.filter((t) => t.end === null); },
    view: () => ({ now: now(), tries: tries.map((t) => ({ ...t })) }),
  };
}

// The pages of who's that say whether its sign-in gets in
const stoppedOf = (pictures, who) => [...pictures.values()].filter((p) => p.role === who && p.status !== "sketch" && stoppedAtSignin(p));
const whereTo = (p) => (p.status === "gate" ? `${p.path} asks to sign in` : `${p.path} was sent to ${p.landed}`);

// A saved sign-in, said each time the pictures show another answer for it.
// Called with each snapshot of the garden; clear() once they were reset
export function followSaved(log) {
  const said = new Map();
  const follow = (graph, pictures) => {
    for (const role of graph?.roles ?? []) {
      if (role.kind === "context" || role.name === "guest" || !role.signin) continue;
      const mine = role.signin === "none" ? [] : [...pictures.values()].filter((p) => p.role === role.name && p.status !== "sketch");
      // Saved, and nothing opened with it yet: nothing to say
      const answer = role.signin === "none" ? "none" : mine.length ? role.signin : null;
      if (!answer || said.get(role.name) === answer) continue;
      const before = said.get(role.name);
      said.set(role.name, answer);
      if (answer === "none") { log.say(role.name, "saved", "no", before ? "forgotten" : "none saved"); continue; }
      const way = role.borrowed ? "browser" : "saved", stopped = stoppedOf(pictures, role.name);
      if (answer === "ok") log.say(role.name, way, "in", "got in", `opened ${(mine.find((p) => p.status === "captured" && pictures.get(pictureKey("guest", p.path))?.status !== "captured") ?? mine.find((p) => p.status === "captured"))?.path ?? "a page"}`);
      else log.say(role.name, way, "no", stopped.some((p) => p.opened) ? "ran out" : "didn't get in", stopped[0] ? whereTo(stopped[0]) : null);
    }
  };
  follow.clear = () => said.clear();
  return follow;
}

const list = (items, n = 3) => `${items.slice(0, n).join(", ")}${items.length > n ? ` and ${items.length - n} more` : ""}`;
// The ways a demo login opens a page (waysOf in src/demo/open.mjs), said
const OPENED_BY = { answers: "answering what the page asks", server: "the app's own server answering for them", inside: "moving on from Home", hook: "its sign-in hook answered", soft: "filling in what was missing", declared: "only what its types declare", fuller: "filling in everything", copy: "a private copy of the app" };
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
      if (real && real.status !== "captured") return real.status === "gate" ? "asks to sign in" : real.status === "redirected" ? `sent to ${real.landed}` : real.reason ?? "didn't open";
      if (sketch?.reason) return sketch.reason === "Sign-in gate" ? "asks to sign in" : sketch.reason.replace(/^Went to (.+) instead$/, "sent to $1");
      return p.path.includes(":") ? "no address to open it at yet" : "not opened yet";
    };
    user.bare = pages.filter((p) => !shown(p)).map((p) => ({ path: p.path, why: why(p) }));
    user.missing = pages.filter(shown).map((p) => ({ path: p.path, requests: (p.status === "observed" && role.signin !== "demo" ? pictures.get(pictureKey(who, p.path)) : sketches.get(p.path))?.dropped ?? [] })).filter((m) => m.requests.length);
    if (who === "guest") return { ...user, how: "needs no sign-in", state: null, sees: `${opened.length} of ${all} pages as they are.` };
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
          : demo.state === "stuck" ? { state: "no", outcome: `opened none of ${made.length} pages`, why: [failed[0] && `${failed[0].path}: ${failed[0].reason}`, server].filter(Boolean).join("; ") }
          : { state: "demo", outcome: `${used ? "in use: " : ""}opened ${drew.length} of ${made.length} pages`, why: [openedBy(drew), server].filter(Boolean).join("; ") || null }) });
    }
    if (usable[who] === false) user.tried.push({ who, way: "saved", n: 1, at: null, end: null, state: "no", outcome: "can't be used in the live frame", why: "it is kept in IndexedDB alone" });
    const kept = role.borrowed ? WAYS.browser : WAYS.saved;
    const ready = demo?.state === "ready", as = `${article(name)}, made up, ${demo?.appData ? "over the data the app is running on" : "with none of anyone's data"}`;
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

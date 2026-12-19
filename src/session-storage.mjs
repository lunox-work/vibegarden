// A sign-in kept only in sessionStorage (an app's own token, sent as a
// Bearer token, kept for the tab alone). Playwright's storageState has no
// place for it, so a copy carries it beside the origin's localStorage, in
// that origin's own entry: { origin, localStorage, sessionStorage: [{ name,
// value }] }, which Playwright passes over. Every browser that uses the copy
// puts it in place with a script that runs before the app's own, once for
// each tab, so what the app does with it in that tab stands after (the
// pictures, the check, the sign-in window's check, an earlier version from
// Changes; the live frame has its own, src/frame-seed.js).
// Spec: docs/specs/2026-12-18-sign-in-that-holds-design.md (F6)

// Beside what was put in place, in the tab's own sessionStorage, so a page
// opened again in the same tab finds the app's own values and keeps them
export const SESSION_MARK = "__vibegarden_session";
// What the person's browser hands over of it, at most (a quarter of what
// the host takes in one request, TAKE_MAX, as the library's databases have
// half): MAX_SESSION_KEYS keys whose names or values look like a session's,
// each value MAX_SESSION_VALUE characters at most. The viewer's scripts keep
// the same numbers (borrowSession in src/viewer/borrow.js, the bubble's)
export const MAX_SESSION_KEYS = 50, MAX_SESSION_VALUE = 65536, MAX_SESSION = 256 * 1024;

const entryOk = (e) => e && typeof e.name === "string" && typeof e.value === "string";
// The sessionStorage a state keeps, by origin: [{ origin, entries }]. at:
// the app's entry put at another origin (a version of the app on a port of
// its own), the others left out
export function sessionSeeds(state, { app = null, at = null } = {}) {
  const origins = (state?.origins ?? []).filter((o) => Array.isArray(o.sessionStorage) && o.sessionStorage.some(entryOk));
  const seeds = origins.map((o) => ({ origin: o.origin, entries: o.sessionStorage.filter(entryOk).map(({ name, value }) => ({ name, value })) }));
  if (!at) return seeds;
  const wanted = app ? new URL(app).origin : null, mine = seeds.find((s) => !wanted || s.origin === wanted) ?? null;
  return mine ? [{ origin: new URL(at).origin, entries: mine.entries }] : [];
}

// Runs in the page, before the app's own scripts (addInitScript): the
// entries for this page's origin, put in place once for the tab
export function putSessionStorage({ seeds, mark }) {
  try {
    const mine = seeds.find((s) => s.origin === location.origin);
    if (!mine || sessionStorage.getItem(mark) !== null) return;
    for (const { name, value } of mine.entries) sessionStorage.setItem(name, value);
    sessionStorage.setItem(mark, "1");
  } catch { /* a page with no storage (a sandboxed frame) */ }
}

// Every page of the context gets the state's sessionStorage before the
// app's scripts run. Nothing where the state keeps none
export async function holdSessionStorage(context, state, where = {}) {
  const seeds = sessionSeeds(state, where);
  if (!seeds.length) return false;
  await context.addInitScript(putSessionStorage, { seeds, mark: SESSION_MARK });
  return true;
}

// What a page holds in sessionStorage for its origin, read from the page
// (the sign-in window's): every key but the garden's own, as storageState
// keeps localStorage. Runs in the page
export function readSessionStorage(mark) {
  const out = [];
  try {
    for (let i = 0; i < sessionStorage.length; i++) {
      const name = sessionStorage.key(i), value = sessionStorage.getItem(name);
      if (name && name !== mark && !name.startsWith("vibegarden") && typeof value === "string") out.push({ name, value });
    }
  } catch { /* none here */ }
  return out;
}

// A state with the sessionStorage of its origin's entry set to entries,
// made where it has none; the state given is never changed
export function withSessionStorage(state, origin, entries) {
  if (!entries?.length) return state;
  const origins = [...(state?.origins ?? [])], at = origins.findIndex((o) => o.origin === origin);
  if (at >= 0) origins[at] = { ...origins[at], sessionStorage: entries };
  else origins.push({ origin, localStorage: [], sessionStorage: entries });
  return { ...state, origins };
}

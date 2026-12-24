// A copy of the person's sign-in holds no refresh token. What their browser
// hands over (src/host/take.mjs) is theirs to renew: a copy that held their
// refresh token could be renewed by the app's own server, which rotates the
// token from under them, and Supabase then refuses theirs. So the token is
// taken out of the copy before it is saved or handed to any browser, and
// the copy keeps the access token, its end and the user: it can only run
// out, and the person's own page hands over a newer one (src/viewer/borrow.js,
// the bubble).
//
// Where it is:
//   - localStorage, sessionStorage and IndexedDB values that are JSON: every refresh_token,
//     refreshToken and provider_refresh_token in it is made empty, the key
//     kept, since Supabase's client throws away a session without one
//     (Supabase's sb-<ref>-auth-token, Firebase's stsTokenManager)
//   - cookies: the same in a cookie whose value is that JSON, as is, URI
//     encoded or base64- prefixed, and Supabase's split across .0, .1, …
//     (put back together, emptied, and split again as Supabase splits it)
//   - a key or cookie whose whole job is a refresh token, by its name: gone
// An opaque session cookie (Auth.js's or Better Auth's session token) is
// the session itself, not a refresh token: it is kept as it is.
// Spec: docs/specs/2026-12-18-sign-in-that-holds-design.md, F2
import { createHash } from "node:crypto";

// A name made for a refresh token alone: refresh_token, refreshToken,
// sb-refresh-token, __refresh_abc, jwt-refresh
export const REFRESH_NAME = /refresh[-_.]?tok(?:en)?|(?:^|[-_.])refresh(?:$|[-_.])/i;
// A key inside a session's JSON that holds one
const REFRESH_KEY = /^(?:provider_)?refresh_?token$/i;
// Supabase's cookies (@supabase/ssr), whole or split: sb-<ref>-auth-token.0
const SUPABASE_COOKIE = /^(sb-.+-auth-token)(?:\.(\d+))?$/;
// The longest a Supabase cookie's value is before @supabase/ssr splits it
const CHUNK = 3180;

// Every refresh token in a JSON value made empty, to a few levels deep.
// Returns the value, changed in place, and whether anything was
const emptied = (value, depth = 0) => {
  if (!value || typeof value !== "object" || depth > 6) return false;
  let changed = false;
  for (const [key, v] of Object.entries(value)) {
    if (REFRESH_KEY.test(key) && typeof v === "string" && v) { value[key] = ""; changed = true; }
    else if (v && typeof v === "object") changed = emptied(v, depth + 1) || changed;
  }
  return changed;
};

// A value as JSON, and how to write it back as it was written: as is, URI
// encoded, or base64url behind "base64-" (@supabase/ssr's own). null for
// anything that isn't a JSON object or array
function readValue(text) {
  if (typeof text !== "string" || !text) return null;
  const tries = [];
  if (text.startsWith("base64-")) tries.push(["base64", () => Buffer.from(text.slice(7), "base64url").toString("utf8")]);
  else {
    tries.push(["plain", () => text]);
    if (/%[0-9a-f]{2}/i.test(text)) tries.push(["uri", () => decodeURIComponent(text)]);
  }
  for (const [how, decode] of tries) {
    try { const json = JSON.parse(decode()); if (json && typeof json === "object") return { json, how }; } catch { /* not this way */ }
  }
  return null;
}
const writeValue = (json, how) => {
  const text = JSON.stringify(json);
  return how === "base64" ? `base64-${Buffer.from(text, "utf8").toString("base64url")}` : how === "uri" ? encodeURIComponent(text) : text;
};
// The refresh token of a value out of it, or null where it held none.
// An older Supabase cookie is an array: [access, refresh, provider token,
// provider refresh token, factors]
function valueWithout(text, { supabase = false } = {}) {
  const read = readValue(text);
  if (!read) return null;
  const { json, how } = read;
  let changed = false;
  if (supabase && Array.isArray(json) && typeof json[0] === "string" && typeof json[1] === "string") {
    if (json[1]) { json[1] = ""; changed = true; }
    if (typeof json[3] === "string" && json[3]) { json[3] = ""; changed = true; }
  } else changed = emptied(json);
  return changed ? writeValue(json, how) : null;
}

// @supabase/ssr's split: the value whole under its name where it fits,
// else in pieces of at most CHUNK characters named .0, .1, …, never through
// a %xx in the middle
function split(name, value) {
  if (value.length <= CHUNK) return [{ name, value }];
  const parts = [];
  for (let rest = value; rest.length;) {
    let cut = Math.min(CHUNK, rest.length);
    const escape = rest.lastIndexOf("%", cut - 1);
    if (cut < rest.length && escape > cut - 3) cut = escape;
    parts.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  return parts.map((value, i) => ({ name: `${name}.${i}`, value }));
}

// The state (as Playwright's storageState keeps it) without a refresh token
// anywhere, and the names of what was changed or taken out: { state,
// dropped }. The state given is never changed
export function withoutRefresh(state) {
  const dropped = [];
  const cookies = [];
  const pieces = new Map();
  for (const cookie of state?.cookies ?? []) {
    const supabase = SUPABASE_COOKIE.exec(cookie.name);
    if (supabase) { const key = `${supabase[1]} ${cookie.domain ?? ""} ${cookie.path ?? "/"}`; if (!pieces.has(key)) pieces.set(key, { name: supabase[1], at: cookies.length, parts: [] }); pieces.get(key).parts.push(cookie); cookies.push(null); continue; }
    if (REFRESH_NAME.test(cookie.name)) { dropped.push(cookie.name); continue; }
    const value = valueWithout(cookie.value);
    if (value !== null) dropped.push(cookie.name);
    cookies.push(value !== null ? { ...cookie, value } : cookie);
  }
  // Supabase's: put together in order (the whole one, else .0, .1, …),
  // emptied, and split again with the first piece's attributes
  // (last first, so each stands where its first piece stood)
  for (const { name, at, parts } of [...pieces.values()].sort((a, b) => b.at - a.at)) {
    const whole = parts.find((c) => c.name === name);
    const ordered = whole ? [whole] : parts.filter((c) => c.name !== name).sort((a, b) => Number(SUPABASE_COOKIE.exec(a.name)[2]) - Number(SUPABASE_COOKIE.exec(b.name)[2]));
    const value = valueWithout(ordered.map((c) => c.value).join(""), { supabase: true });
    if (value === null) { cookies.splice(at, 1, ...parts); continue; }
    dropped.push(name);
    cookies.splice(at, 1, ...split(name, value).map((c) => ({ ...ordered[0], ...c })));
  }
  // A store's keys (localStorage, and sessionStorage a copy carries beside it)
  const stored = (list) => list.flatMap((e) => {
    const value = valueWithout(e.value, { supabase: /^sb-.+-auth-token$/.test(e.name) });
    if (value !== null) { dropped.push(e.name); return [{ ...e, value }]; }
    // A key whose whole job is a refresh token, holding a plain string
    if (REFRESH_NAME.test(e.name) && !readValue(e.value)) { dropped.push(e.name); return []; }
    return [e];
  });
  const origins = (state?.origins ?? []).map((o) => ({
    ...o,
    localStorage: stored(o.localStorage ?? []),
    ...(o.sessionStorage ? { sessionStorage: stored(o.sessionStorage) } : {}),
    ...(o.indexedDB ? { indexedDB: o.indexedDB.map((d) => ({ ...d, stores: (d.stores ?? []).map((s) => ({ ...s, records: (s.records ?? []).map((r) => {
      if (!r?.value || typeof r.value !== "object") return r;
      const value = structuredClone(r.value);
      if (!emptied(value)) return r;
      dropped.push(d.name);
      return { ...r, value };
    }) })) })) } : {}),
  }));
  return { state: { ...state, cookies: cookies.filter(Boolean), origins }, dropped: [...new Set(dropped)] };
}

// When the copy's access token runs out, in ms since 1970: the earliest
// end a session in it says it has (Supabase's expires_at, Firebase's
// stsTokenManager.expirationTime, beside an access token), or null where
// none says
export function copyEnds(state) {
  const ends = [];
  const look = (v, depth = 0) => {
    if (!v || typeof v !== "object" || depth > 6) return;
    const token = typeof v.access_token === "string" || typeof v.accessToken === "string";
    const end = v.expires_at ?? v.expirationTime ?? v.expiresAt;
    if (token && typeof end === "number" && end > 0) ends.push(end < 1e12 ? end * 1000 : end);
    for (const x of Object.values(v)) if (x && typeof x === "object") look(x, depth + 1);
  };
  const lookText = (text, supabase = false) => {
    const read = readValue(text);
    if (!read) return;
    if (supabase && Array.isArray(read.json) && typeof read.json[0] === "string") { const exp = jwtEnd(read.json[0]); if (exp) ends.push(exp); return; }
    look(read.json);
  };
  const pieces = new Map();
  for (const c of state?.cookies ?? []) {
    const supabase = SUPABASE_COOKIE.exec(c.name);
    // Clerk's session: a JWT of a minute, made anew by its script in the
    // person's tab. Due at its end, not 90 s before it (DUE_MS would make
    // every copy of it due the moment it is taken): pushed later by DUE_MS,
    // which due and ranOutAt take off again
    // A session a server keeps behind a cookie it can't be read through (Auth.js's
    // encrypted JWT, Better Auth's signed token): the cookie's own end, which
    // is the session's, as its library sets it (maxAge) and renews it
    if (!supabase && SERVER_SESSION.test(c.name)) { if (c.expires > 0) ends.push(c.expires * 1000); continue; }
    if (!supabase && CLERK_SESSION.test(c.name)) { const exp = jwtEnd(c.value); if (exp) ends.push(exp + DUE_MS); continue; }
    if (!supabase) { lookText(c.value); continue; }
    if (!pieces.has(supabase[1])) pieces.set(supabase[1], []);
    pieces.get(supabase[1]).push(c);
  }
  for (const [name, parts] of pieces) {
    const whole = parts.find((c) => c.name === name);
    lookText(whole ? whole.value : parts.filter((c) => c.name !== name).sort((a, b) => Number(SUPABASE_COOKIE.exec(a.name)[2]) - Number(SUPABASE_COOKIE.exec(b.name)[2])).map((c) => c.value).join(""), true);
  }
  for (const o of state?.origins ?? []) {
    for (const e of [...(o.localStorage ?? []), ...(o.sessionStorage ?? [])]) lookText(e.value, /^sb-.+-auth-token$/.test(e.name));
    for (const d of o.indexedDB ?? []) for (const s of d.stores ?? []) for (const r of s.records ?? []) look(r?.value);
  }
  return ends.length ? Math.min(...ends) : null;
}
// Who each access token in a state was given to, and in which session:
// [{ sub, sid }] from its claims (sub or user_id; Supabase's session_id)
function holders(state) {
  const out = [];
  const claims = (t) => { try { return JSON.parse(Buffer.from(String(t).split(".")[1], "base64url").toString()); } catch { return null; } };
  const add = (t) => { const c = claims(t); const sub = c?.sub ?? c?.user_id; if (typeof sub === "string" && sub) out.push({ sub, sid: typeof c.session_id === "string" ? c.session_id : null }); };
  const look = (v, depth = 0) => {
    if (!v || typeof v !== "object" || depth > 6) return;
    if (Array.isArray(v) && typeof v[0] === "string" && /^ey/.test(v[0])) add(v[0]);
    for (const key of ["access_token", "accessToken"]) if (typeof v[key] === "string") add(v[key]);
    for (const x of Object.values(v)) if (x && typeof x === "object") look(x, depth + 1);
  };
  const pieces = new Map();
  for (const c of state?.cookies ?? []) {
    const supabase = SUPABASE_COOKIE.exec(c.name);
    if (!supabase) { look(readValue(c.value)?.json); continue; }
    if (!pieces.has(supabase[1])) pieces.set(supabase[1], []);
    pieces.get(supabase[1]).push(c);
  }
  for (const [name, parts] of pieces) {
    const whole = parts.find((c) => c.name === name);
    look(readValue(whole ? whole.value : parts.filter((c) => c.name !== name).sort((a, b) => Number(SUPABASE_COOKIE.exec(a.name)[2]) - Number(SUPABASE_COOKIE.exec(b.name)[2])).map((c) => c.value).join(""))?.json);
  }
  for (const o of state?.origins ?? []) {
    for (const e of [...(o.localStorage ?? []), ...(o.sessionStorage ?? [])]) look(readValue(e.value)?.json);
    for (const d of o.indexedDB ?? []) for (const st of d.stores ?? []) for (const r of st.records ?? []) look(r?.value);
  }
  return out;
}
// Whether two states hold the same person's same session: an access token
// in each given to the same user, in the same session where both say one.
// A renewal of a copy that got in is that copy still, and needs no check
export function sameSession(a, b) {
  const mine = holders(a), theirs = holders(b);
  return mine.some((x) => theirs.some((y) => x.sub === y.sub && (!x.sid || !y.sid || x.sid === y.sid)));
}
// The users a state's access tokens were given to, or null where none says
export function peopleIn(state) {
  const subs = [...new Set(holders(state).map((h) => h.sub))].sort();
  return subs.length ? subs.join(" ") : null;
}
// Whose sign-in a state is, as a print: those users, else the one the app
// named as it was saved (account, withAccount in src/signin.mjs), else Better
// Auth's session cookie, the same for as long as the session lasts. Null
// where it can't be told
export function accountIn(state) {
  const whose = peopleIn(state) ?? state?.account ?? (state?.cookies ?? []).find((c) => /better-auth\.session_token$/.test(c.name))?.value;
  return whose ? createHash("sha256").update(whose).digest("hex").slice(0, 16) : null;
}
// Auth.js's (v4 and v5, chunked, __Secure- and __Host- prefixed) and Better Auth's
const SERVER_SESSION = /^(?:__(?:Secure|Host)-)?(?:authjs|next-auth)\.session-token(?:\.\d+)?$|^(?:__(?:Secure|Host)-)?better-auth\.session_token$/;
const CLERK_SESSION = /^__session(?:_[\w-]+)?$/;
// A JWT's exp, in ms, or null
function jwtEnd(token) {
  try { const exp = JSON.parse(Buffer.from(String(token).split(".")[1], "base64url").toString()).exp; return typeof exp === "number" ? exp * 1000 : null; } catch { return null; }
}
// How long before its end a sign-in library takes a session as due and asks
// to renew it (Supabase's client: 90 s). A copy with no refresh token is
// out for the app from then on
export const DUE_MS = 90_000;
// How long after it falls due a copy no newer one came for is said to have
// run out: the person's open page renews its session within a library's
// tick (Supabase's: 30 s) of that and hands it over, so a copy renewed on
// time is never said to have run out on the way. Never past its end
export const DUE_SAID_MS = 45_000;
export const ranOutAt = (ends) => (ends === null ? null : Math.min(ends, ends - DUE_MS + DUE_SAID_MS));

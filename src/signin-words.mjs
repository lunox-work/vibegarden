// What a sign-in looks like from outside: its address, its host, and a page
// that asks for one in place of what it holds. One list, for the garden's
// pictures (pictures.mjs, screen.mjs), a sign-in's own check (signin.mjs)
// and the history's earlier versions (change-capture.mjs)

// A part of an address named for signing in: /login, /sign-in, /en/auth/x.
// Never a longer word (/login-help, /authors)
export const SIGNIN_PATH = /(?:^|\/)(?:log-?in|sign-?in|auth|sso|masuk)(?:\/|\.\w+$|$)/i;
// A host that only signs people in: accounts.google.com, x.auth0.com
export const SIGNIN_HOST = /(?:^|[.-])(?:accounts?|auth0?|login|signin|sso|clerk|oauth|okta|amazoncognito)(?:[.-]|$)/i;

// A part of an address named for signing up: /register, /sign-up, /join.
// With SIGNIN_PATH, the pages that offer a sign-in as what they are
export const SIGNUP_PATH = /(?:^|\/)(?:sign-?up|register|registration|join|create-account|daftar)(?:\/|\.\w+$|$)/i;

// A sign-in page by its own address, one more version of it too:
// /sign-in, /sign-in-2, /login-v2, /signin/basic. Never a longer word
// (/login-help)
const SIGNIN_NAME = "(?:log-?in|sign-?in)(?:[-_]?(?:v?\\d+|alt|basic|simple|classic|cover|split|modern|minimal|page|form))?";
export const SIGNIN_PAGE = new RegExp(`(?:^|\\/)${SIGNIN_NAME}(?:\\/|\\.\\w+$|$)`, "i");
// A page that is itself a way in, by its own address: a sign-in page, a
// sign-up, a forgotten or reset password, a one-time code, a second factor,
// a magic link, an email to verify. What it shows is the page itself: it
// never asks a visitor to sign in, and no sign-in is ever judged by it.
// Spec: docs/specs/2026-12-20-no-false-signin-design.md
export const DOOR_PAGE = new RegExp(`(?:^|\\/)(?:${SIGNIN_NAME}|auth|sso|masuk|sign-?up|register|registration|create-account|daftar|forgot(?:-?password)?|reset-?password|otp|2fa|mfa|two-factor|magic-link|verify-(?:email|otp|code)|(?:auth-?|oauth-?)?callback)(?:\\/|\\.\\w+$|$)`, "i");

// A provider sign-in offered in a page's text: a gate where the page says
// little else, and content anywhere else (a sign-in page's own buttons, a
// long page with one in its footer)
export const SIGN_IN_GATE = /continue with (?:google|github|apple|microsoft)|sign in with (?:your )?(?:google|github|apple|microsoft)(?: account)?/i;
// One that only says to sign in. A full page may say it too (over its
// comments), so it counts only where the page says little else
export const SIGN_IN_ASKED = /\b(?:log|sign)(?:ged|ed)?[ -]?in (?:first )?to (?:continue|view|see|access|use|open)\b|\b(?:must|need to|have to) (?:be (?:logged|signed)[ -]?in|(?:log|sign) in)\b|\b(?:you['’]re|you are) not (?:logged|signed) in\b|\b(?:masuk|login) (?:dulu |terlebih dahulu )?untuk (?:melanjutkan|melihat|mengakses)\b/i;
const SAYS_LITTLE = 240;
// text: all the page shows; own: the same without its header, footer and
// menus; path: where it stands, since a sign-in page asking for a sign-in
// is the page itself, and so is a sign-up page offering a provider
// A page named for an error (/401, /unauthorized, /errors/forbidden): it
// says the same to everyone, signed in or not (F6)
export const ERROR_PAGE = /(?:^|\/)(?:40[13]|error|unauthori[sz]ed|forbidden|denied|access-denied|not-?authori[sz]ed|no-?access)(?:\/|$)/i;
export const asksForSignin = ({ text = "", own = text, path = "/" }) => !SIGNIN_PATH.test(path) && !SIGNIN_PAGE.test(path) && own.length <= SAYS_LITTLE && ((!SIGNUP_PATH.test(path) && SIGN_IN_GATE.test(text)) || SIGN_IN_ASKED.test(own));

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);
// The address a browser ended at, when that is another site than the app's
// own (a hosted sign-in page): its host and path, else null
export function elsewhere(url, base) {
  try {
    const u = new URL(url), b = new URL(base);
    if (u.host === b.host || (LOOPBACK.has(u.hostname) && LOOPBACK.has(b.hostname) && u.port === b.port)) return null;
    return /^https?:$/.test(u.protocol) ? { host: u.hostname, at: u.host + u.pathname, signin: SIGNIN_HOST.test(u.hostname) || SIGNIN_PATH.test(u.pathname) || /\/(?:oauth2?|authorize|openid-connect)(?:\/|$)/i.test(u.pathname) } : null;
  } catch { return null; }
}
// Where Better Auth and Auth.js say who is signed in
export const SESSION_PATHS = ["/api/auth/get-session", "/api/auth/session"];

// What looks like a session: a name made for one, or a token in its value. A database of a
// storage library an app keeps its token in (localForage, Ionic's)
// is named for the library, so those names count too (a database is only kept
// when it holds records).
// A PKCE verifier, an OAuth state or nonce is written before a sign-in is
// done, so it isn't one. Names as servers give them too (PHPSESSID,
// connect.sid), and a value holding a JWT anywhere or a token under a key
// named for one, camelCase or escaped (a store kept whole: Zustand's
// persist, Redux Persist), with a string of some length in it: a store
// emptied at sign-out ("token": null) holds none. The viewer's scripts can't import, so
// src/viewer/borrow.js and src/viewer/bubble.js keep copies of these three,
// which a unit check holds to these (test/signin-words.test.mjs)
export const SESSION_NAME = /auth|session|token|sign|login|user|account|cred|jwt|sb-|supabase|firebase|clerk|sessid|logged[-_]?in|cookiefallback|bearer|localforage|ionicstorage|ngforage|(?:^|[^a-z])(?:sid|sess)(?:[^a-z]|$)/i;
export const NOT_SESSION = /verifier|nonce|(?:^|[-_.])state$/i;
export const SESSION_VALUE = /(?:^|[^\w-])ey[\w-]{8,}\.[\w-]{8,}\.|\\?"(?:(?:access|refresh|id|auth|session|bearer)_?)?(?:token|jwt)\\?"\s*:\s*\\?"[^"\\]{16,}/i;
export const sessionNamed = (name, value = "") => !NOT_SESSION.test(name) && (SESSION_NAME.test(name) || SESSION_VALUE.test(value));
// Whether a saved state (cookies and each origin's localStorage and
// IndexedDB, as Playwright keeps it, and its sessionStorage, which a copy
// carries beside them: src/session-storage.mjs) holds anything a sign-in
// could be: an HttpOnly cookie, which a page's own script can't read, a
// cookie or key that sessionNamed, or a database so named with something in
// it. Kept wide on purpose: a state that passes is still judged
// by what it opens (opensWith in src/signin.mjs)
export const looksLikeSession = (state) => (state?.cookies ?? []).some((c) => c.httpOnly || sessionNamed(c.name, c.value))
  || (state?.origins ?? []).some((o) => [...(o.localStorage ?? []), ...(o.sessionStorage ?? [])].some((e) => sessionNamed(e.name, e.value)) || (o.indexedDB ?? []).some((d) => sessionNamed(d.name ?? "") && (d.stores ?? []).some((s) => s.records?.length)));

// A sign-in library's own database in the browser's IndexedDB (Firebase's
// firebaseLocalStorageDb): one whose name looks like a session's, as
// Playwright's storageState keeps it ({ name, version, stores: [{ name,
// keyPath, autoIncrement, indexes, records: [{ key?, value }] }] }). Runs in
// a page (page.evaluate), so it holds everything it needs: the patterns come
// as [source, flags]. Only plain values are read; a database over max
// characters, or past the fourth, is left out. The viewer's scripts keep
// copies (borrowDbs in src/viewer/borrow.js, the bubble's handOver)
export async function readSessionDbs({ name: [ns, nf], not: [xs, xf], max = 256 * 1024 } = {}) {
  const NAMED = new RegExp(ns, nf), NOT = new RegExp(xs, xf), out = [];
  const asked = (r) => new Promise((done) => { r.onsuccess = () => done(r.result); r.onerror = () => done(null); });
  let all = [];
  try { all = (await indexedDB.databases()) ?? []; } catch { return out; }
  for (const { name } of all) {
    if (out.length >= 4 || !name || NOT.test(name) || !NAMED.test(name)) continue;
    const db = await new Promise((done) => { try { const o = indexedDB.open(name); o.onupgradeneeded = () => o.transaction.abort(); o.onsuccess = () => done(o.result); o.onerror = () => done(null); o.onblocked = () => done(null); } catch { done(null); } });
    if (!db) continue;
    try {
      const stores = [];
      for (const store of [...db.objectStoreNames].slice(0, 20)) {
        const s = db.transaction(store, "readonly").objectStore(store);
        const [values, keys] = await Promise.all([asked(s.getAll(null, 200)), asked(s.getAllKeys(null, 200))]);
        const plain = (v) => { try { return JSON.stringify(JSON.parse(JSON.stringify(v))) === JSON.stringify(v); } catch { return false; } };
        const records = (values ?? []).map((value, i) => (s.keyPath === null ? { key: keys?.[i], value } : { value })).filter((r) => plain(r.value) && (s.keyPath !== null || ["string", "number"].includes(typeof r.key)));
        const indexes = [...s.indexNames].map((n) => { const x = s.index(n); return { name: n, keyPath: x.keyPath, multiEntry: x.multiEntry, unique: x.unique }; });
        stores.push({ name: store, autoIncrement: s.autoIncrement, keyPath: s.keyPath, records, indexes });
      }
      const found = { name, version: db.version, stores };
      if (JSON.stringify(found).length <= max && stores.some((s) => s.records.length)) out.push(found);
    } catch { /* closed under it */ } finally { db.close(); }
  }
  return out;
}
// Its patterns, for readSessionDbs in a page
export const SESSION_DB_WORDS = { name: [SESSION_NAME.source, SESSION_NAME.flags], not: [NOT_SESSION.source, NOT_SESSION.flags] };

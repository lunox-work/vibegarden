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
export const asksForSignin = ({ text = "", own = text, path = "/" }) => !SIGNIN_PATH.test(path) && own.length <= SAYS_LITTLE && ((!SIGNUP_PATH.test(path) && SIGN_IN_GATE.test(text)) || SIGN_IN_ASKED.test(own));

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

// What counts as a page asking for a sign-in in place of what it holds: a
// provider's button is a gate only on a short page that isn't the app's own
// sign-in or sign-up page
import assert from "node:assert/strict";
import { test } from "node:test";
import { DOOR_PAGE, SIGNIN_PAGE, SIGNUP_PATH, asksForSignin } from "../src/signin-words.mjs";
import { STOPPED, asksSignin, stoppedOn } from "../src/screen.mjs";

const PROVIDER = "Continue with Google";

test("a sign-in or sign-up page that offers a provider is the page itself, not a gate", () => {
  for (const path of ["/login", "/sign-in", "/en/auth/callback", "/register", "/signup", "/sign-up", "/join", "/en/register"]) {
    assert.ok(!asksForSignin({ text: `Welcome ${PROVIDER} or Sign in with GitHub Email Password`, path }), path);
  }
  assert.ok(!asksForSignin({ text: `Create your account ${PROVIDER}`, own: `Create your account ${PROVIDER}`, path: "/register" }));
});

test("a long page with a provider line in its footer is not a gate", () => {
  const policy = "We keep what you give us for as long as your account is open. ".repeat(12);
  // The footer is outside the page's own text, and inside it
  assert.ok(!asksForSignin({ text: `Privacy ${policy} ${PROVIDER}`, own: `Privacy ${policy}`, path: "/privacy" }));
  assert.ok(!asksForSignin({ text: `Privacy ${policy} ${PROVIDER}`, path: "/privacy" }));
  assert.ok(!asksForSignin({ text: `${policy} Sign in with your Microsoft account`, path: "/terms" }));
});

test("a short page that only offers a provider is a gate, wherever the offer stands on it", () => {
  assert.ok(asksForSignin({ text: `Welcome back ${PROVIDER}`, path: "/dashboard" }));
  assert.ok(asksForSignin({ text: "Sign in with GitHub", own: "Sign in with GitHub", path: "/dashboard" }));
  assert.ok(asksForSignin({ text: "Acme Sign in with your Apple account", own: "", path: "/settings/billing" }), "offered in a dialog over an empty page");
  assert.ok(asksForSignin({ text: PROVIDER, path: "/" }), "Home may be the gate");
  assert.ok(asksForSignin({ text: PROVIDER, path: "/invite" }));
});

test("a page that only says to sign in is a gate as before, a sign-up page too; never the sign-in page", () => {
  assert.ok(asksForSignin({ text: "Please log in to continue", path: "/settings" }));
  assert.ok(asksForSignin({ text: "You must be signed in", path: "/register/done" }));
  assert.ok(!asksForSignin({ text: "Log in to continue Email Password", path: "/login" }));
  assert.ok(!asksForSignin({ text: `${"An article. ".repeat(40)} Log in to view comments`, path: "/blog/a" }));
});

// Spec: docs/specs/2026-12-20-no-false-signin-design.md
test("a page that is itself a way in, another version of a sign-in page too, never asks a visitor to sign in", () => {
  for (const path of ["/sign-in", "/sign-in-2", "/login-v2", "/signin/basic", "/en/login_2", "/auth/callback"]) assert.ok(SIGNIN_PAGE.test(path) || DOOR_PAGE.test(path), path);
  for (const path of ["/sign-in-2", "/sign-up", "/forgot-password", "/reset-password", "/otp", "/two-factor", "/verify-email"]) assert.ok(DOOR_PAGE.test(path), path);
  for (const path of ["/login-help", "/authors", "/settings/password", "/settings/account", "/tasks", "/", "/signing-in-today"]) assert.ok(!DOOR_PAGE.test(path), path);
  // Its own form, at /sign-in-2: the page itself, with no gate, no ask, no stop
  const form = { passwords: 1, text: "Sign in Email Password Forgot password? Sign in", prompted: false };
  assert.ok(!asksForSignin({ text: "Please log in to continue", path: "/sign-in-2" }));
  assert.ok(!asksSignin(form, "/sign-in-2"));
  assert.equal(stoppedOn({ gate: false }, form, "/sign-in-2"), null);
  assert.equal(stoppedOn({ gate: false }, form, "/tasks"), STOPPED.signin, "elsewhere, a sign-in form in a page's place still stops it");
});

test("an address named for signing up: its own word, never a longer one", () => {
  for (const path of ["/register", "/sign-up", "/signup", "/join", "/app/create-account", "/register.html"]) assert.ok(SIGNUP_PATH.test(path), path);
  for (const path of ["/registered-users", "/joiners", "/signups", "/", "/pricing"]) assert.ok(!SIGNUP_PATH.test(path), path);
});

// What looks like a session, said once for the host (take.mjs) and copied
// into the viewer's scripts, which can't import: the copies are the same
test("the viewer's copies of what looks like a session are the host's own", async () => {
  const { readFile } = await import("node:fs/promises");
  const words = await import("../src/signin-words.mjs");
  for (const file of ["../src/viewer/borrow.js", "../src/viewer/bubble.js"]) {
    const text = await readFile(new URL(file, import.meta.url), "utf8");
    for (const name of ["SESSION_NAME", "NOT_SESSION", "SESSION_VALUE"]) {
      const found = text.match(new RegExp(`const ${name} = /(.+)/([a-z]*);`));
      assert.ok(found, `${file} has ${name}`);
      assert.deepEqual([found[1], found[2]], [words[name].source, words[name].flags], `${name} in ${file}`);
    }
  }
});

test("a saved state looks like a sign-in by an HttpOnly cookie, a name made for one, or a token's shape, and nothing else does", async () => {
  const { looksLikeSession } = await import("../src/signin-words.mjs");
  const state = (cookies = [], storage = {}) => ({ cookies: cookies.map(([name, value, httpOnly = false]) => ({ name, value, httpOnly })), origins: [{ origin: "http://localhost:5173", localStorage: Object.entries(storage).map(([name, value]) => ({ name, value })) }] });
  assert.equal(looksLikeSession({ cookies: [], origins: [] }), false, "nothing");
  assert.equal(looksLikeSession(state([], { "cache:list": "[1,2]", "ui-theme": "dark", "recent": "{\"q\":\"x\"}", "lang": "en" })), false, "another app's cache");
  assert.equal(looksLikeSession(state([["theme", "dark"]], { lang: "en" })), false, "a visitor's own: cookies its script reads, settings");
  assert.equal(looksLikeSession(state([], { "pkce-code-verifier": "abc", "oauth.state": "x" })), false, "a sign-in begun, not done");
  // A secret under names that say nothing of a session, as Appwrite's client keeps it, or a cookie that says "logged in"
  assert.equal(looksLikeSession(state([], { cookieFallback: JSON.stringify({ a_session_65f2c1d0a4: "0f3a9c1be47d58a26e0c9b7d41a3f85e" }) })), true, "Appwrite's cookieFallback");
  assert.equal(looksLikeSession(state([["wordpress_logged_in_5d41402abc", "admin|1767225600|abcdef"]])), true, "a cookie named for being logged in");
  assert.equal(looksLikeSession({ cookies: [], origins: [{ origin: "http://localhost:5173", localStorage: [], indexedDB: [{ name: "localforage", version: 2, stores: [{ name: "keyvaluepairs", autoIncrement: false, keyPath: null, indexes: [], records: [{ key: "authToken", value: "0f3a9c1be47d58a26e0c9b7d41a3f85e" }] }] }] }] }), true, "a token in localForage's database");
  assert.equal(looksLikeSession({ cookies: [], origins: [{ origin: "http://localhost:5173", localStorage: [], indexedDB: [{ name: "localforage", version: 2, stores: [{ name: "keyvaluepairs", autoIncrement: false, keyPath: null, indexes: [], records: [] }] }] }] }), false, "an empty one");
  assert.equal(looksLikeSession(state([], { bearer: "0f3a9c1be47d58a26e0c9b7d41a3f85e" })), true, "a key named bearer");
  assert.equal(looksLikeSession(state([["sid", "abc", true]])), true, "an HttpOnly cookie");
  assert.equal(looksLikeSession(state([], { "sb-app-auth-token": "{}" })), true, "a key named for one");
  assert.equal(looksLikeSession(state([["x", "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig"]])), true, "a token's shape");
  assert.equal(looksLikeSession(state([], { data: "{\"access_token\":\"a1b2c3d4e5f6a7b8c9\"}" })), true);
});

// The ways most sites keep a session (the sign-in matrix's, test/signin-matrix.mjs):
// each looks like one, and what a visitor or a cache holds still doesn't
test("a session under a name a server gives it, or in a store kept whole, looks like one; one emptied at sign-out doesn't", async () => {
  const { looksLikeSession, sessionNamed } = await import("../src/signin-words.mjs");
  const { KINDS, heldState } = await import("./fixtures/signin-matrix.mjs");
  for (const kind of Object.keys(KINDS)) assert.ok(looksLikeSession(heldState(kind)), kind);
  for (const name of ["PHPSESSID", "connect.sid", "app_sess", "sid", "JSESSIONID", "laravel_session", "_myapp_session"]) assert.ok(sessionNamed(name, "a1b2c3"), name);
  for (const name of ["sidebar-collapsed", "assessment-draft", "consider", "theme", "lang", "cache:list"]) assert.ok(!sessionNamed(name, "dark"), name);
  const token = "c0ffee".repeat(6);
  assert.ok(sessionNamed("app-storage", JSON.stringify({ state: { user: { id: 1 }, accessToken: token }, version: 0 })), "Zustand's persist: a camelCase key");
  assert.ok(sessionNamed("persist:root", JSON.stringify({ auth: JSON.stringify({ token }), _persist: "{}" })), "Redux Persist: escaped inside a string");
  assert.ok(sessionNamed("app-storage", JSON.stringify({ state: { jwt: `x.eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig` } })), "a JWT anywhere in it");
  assert.ok(!sessionNamed("app-storage", JSON.stringify({ state: { user: null, accessToken: null }, version: 0 })), "emptied at sign-out");
  assert.ok(!sessionNamed("app-storage", JSON.stringify({ state: { tokens: 3, cartTotal: 12 } })), "a count is no token");
});

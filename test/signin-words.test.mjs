// What counts as a page asking for a sign-in in place of what it holds: a
// provider's button is a gate only on a short page that isn't the app's own
// sign-in or sign-up page
import assert from "node:assert/strict";
import { test } from "node:test";
import { SIGNUP_PATH, asksForSignin } from "../src/signin-words.mjs";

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

test("an address named for signing up: its own word, never a longer one", () => {
  for (const path of ["/register", "/sign-up", "/signup", "/join", "/app/create-account", "/register.html"]) assert.ok(SIGNUP_PATH.test(path), path);
  for (const path of ["/registered-users", "/joiners", "/signups", "/", "/pricing"]) assert.ok(!SIGNUP_PATH.test(path), path);
});

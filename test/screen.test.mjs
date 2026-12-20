// One rule for "stopped at a sign-in" (stoppedOn in src/screen.mjs), for
// the pictures, a sign-in's own check and the versions of a page before and
// after a change: each kind of screen, judged from what a browser read of it
import assert from "node:assert/strict";
import { test } from "node:test";
import { STOPPED, screenOf, stoppedOn } from "../src/screen.mjs";
import { asksForSignin } from "../src/signin-words.mjs";

// A screen as the browser reads it: its words, its own part (main), its
// password fields and titles, and the gate snapshot() works out from them
function shown(path, words, { main = words, passwords = 0, titles = [], heading = "" } = {}) {
  const s = { text: words, heading, path, gate: asksForSignin({ text: words, own: main, path }) };
  return { s, screen: screenOf(s, { main, passwords, titles, drawn: true, hollow: false }) };
}
const judge = (path, words, more) => { const { s, screen } = shown(path, words, more); return stoppedOn(s, screen, path); };

test("a page of a few fixed words asking to log in, with no password field and no provider's button, stops anyone", () => {
  assert.equal(judge("/reports", "Not here Please log in with the right account to see this page. Back to Home"), STOPPED.signin);
  assert.equal(judge("/reports", "Sign in to continue"), STOPPED.signin);
});

test("a page asking to sign in to do what it is for stops a visitor, whatever that is; one asking it for a comment, or another account, doesn't", () => {
  assert.equal(judge("/watchlist", "Your own workspace Sign in to personalise your view Sign in or create account"), STOPPED.signin);
  assert.equal(judge("/watchlist", "Sign in to save your watchlist and keep your settings wherever you are."), STOPPED.signin);
  assert.equal(judge("/posts/1", "A short post Three lines of it. Sign in to leave a comment"), null);
  assert.equal(judge("/home", "Home Two orders on their way Sign in to another account"), null);
});

test("a sign-in form or a provider's button in the page's place stops it; at a door of its own it is the page", () => {
  assert.equal(judge("/settings", "Log in Email Password Log in", { passwords: 1 }), STOPPED.signin, "a sign-in form");
  assert.equal(judge("/billing", "Continue with Google"), STOPPED.signin, "a provider's button, and little else");
  assert.equal(judge("/login", "Log in Email Password Log in", { passwords: 1 }), null, "the sign-in page itself");
  assert.equal(judge("/join", "Make an account Continue with Google Or with an email address."), null, "a sign-up page offering a provider");
});

test("the app saying no, or the account held up, stops it with its own reason", () => {
  assert.equal(judge("/admin", "Access denied. This area is only for admins."), STOPPED.refused);
  assert.equal(judge("/home", "Your account is under review. We will email you."), STOPPED.held);
});

test("a page that says more, or signs a person out, is the page", () => {
  assert.equal(judge("/", "Home Welcome back. Your orders Your messages"), null);
  assert.equal(judge("/profile", "Profile Change password Current password New password Log out", { passwords: 2 }), null, "a signed-in user's settings");
  const long = "Our story. ".repeat(60);
  assert.equal(judge("/about", `${long} Please log in to comment.`, { main: `${long} Please log in to comment.` }), null, "a long page with a line about comments");
  assert.equal(judge("/dashboard", "Please sign in again Log out"), null, "a page with a way out is a signed-in user's");
});

test("a page named for an error, opened at its own address, is the page: it says the same to everyone", () => {
  assert.equal(judge("/401", "Unauthorized Access Please log in with the appropriate credentials to access this resource. Go Back Back to Home"), null, "/401 opened at its own address");
  assert.equal(judge("/403", "Access Forbidden You don't have necessary permission to view this resource."), null, "/403 opened at its own address");
  const { s, screen } = shown("/errors/401", "Unauthorized Please log in to continue");
  assert.equal(stoppedOn(s, screen, "/errors/:error"), null, "a route with a parameter, opened at an error's address");
  assert.equal(judge("/unauthorized", "Log in Email Password Log in", { passwords: 1 }), STOPPED.signin, "a sign-in form there still stops it");
  // A visitor sent from a page to one that asks: stopped at the page it came from
  const sent = shown("/401", "Unauthorized Please log in to continue");
  assert.equal(stoppedOn(sent.s, sent.screen, "/dashboard"), STOPPED.signin);
});

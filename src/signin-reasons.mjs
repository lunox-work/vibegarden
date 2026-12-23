// Why a try at getting in came out as it did, as a short name a program
// can read, from a fixed list with a line of plain words for each. Every
// finished row of the sign-in log carries one (src/signin-report.mjs), and
// so does every try and user in the corpus's record (test/corpus/). A try
// whose words match none of the list is "other", its words kept beside it:
// the corpus's report lists those first, as the list's next entries.
// Spec: docs/specs/2026-12-18-sign-in-that-holds-design.md, E1
export const REASONS = Object.freeze({
  in: "got in, and showed something a visitor isn't shown",
  renewed: "got in after the app renewed its own session",
  demo: "a demo login opened pages: sketches, not a sign-in",
  "still-trying": "a demo login was still being tried, or its private copy made, when the garden settled",
  "nothing-to-try": "a demo login had no page to try it on: none of the user's pages had an address yet, or those left were past the page limit",
  "no-clone": "the app's code couldn't be fetched",
  "no-install": "the app's packages didn't install",
  "no-start": "the app's dev server didn't start",
  "timed-out": "ran out of time before it had an answer",
  "nothing-behind-a-check": "no page stops a visitor, so there is nothing to get into",
  "needs-dev-server": "only the garden inside the app's dev server could answer",
  "no-init": "vibegarden init couldn't put the garden inside the app's dev server",
  "needs-copy": "the app's server kept it out: it needs a private copy of the app",
  "secret-unknown": "the app's server checks a session signed with a secret the garden doesn't know",
  "session-not-in-db": "the app's server looks the session up in a database that doesn't hold it",
  "refused-by-server": "the app said this user may not open it, or that the account is on hold",
  "sign-in-page": "sent to a sign-in page, or asked to sign in",
  "sent-away": "sent to another page",
  "same-as-visitor": "showed what a visitor is shown",
  blank: "showed a blank page, or was still loading",
  "not-found": "showed the app's not-found page",
  "app-error": "the page didn't load, or showed an error",
  "no-session-here": "this browser keeps nothing for the app that looks like a sign-in",
  "none-saved": "no sign-in is saved for this user",
  "no-page": "no page has stopped a visitor yet, so there is nothing to judge it by",
  "no-sign-in": "nobody signed in",
  "no-form": "no sign-in form took the made-up person",
  "no-stand-in": "no stand-in for the app's sign-in service",
  "someone-else": "it is another user's sign-in",
  "ran-out": "the sign-in ran out",
  "signed-out": "the person signed out",
  "control-got-in": "a control got in: a state with no sign-in was taken as one",
  off: "nothing was tried: turned off, cancelled or reset",
  other: "none of these: its own words are kept",
});
export const REASON_NAMES = Object.freeze(Object.keys(REASONS));
export const isReason = (name) => Object.hasOwn(REASONS, name);
export const reasonWords = (name) => REASONS[name] ?? REASONS.other;

// What the words of a page that didn't open say, first match wins. Paths
// are left in the words: /login is a sign-in page, /dashboard isn't
const SIGNIN_AT = /sent to [^\s;,]*\/(?:log-?in|sign-?in|auth|account\/log-?in|session)\b/i;
const BY_WORDS = [
  [/session ran out|asked to renew its session|sign-in ran out/i, "ran-out"],
  [/signed out/i, "signed-out"],
  [/isn't part of the app's dev server/i, "needs-dev-server"],
  [/needs a private copy of the app|kept it out/i, "needs-copy"],
  [/\bsecret\b/i, "secret-unknown"],
  [/session[^;]*(?:database|\brows?\b)|(?:database|\brows?\b)[^;]*session/i, "session-not-in-db"],
  [/shows what a visitor is shown|same screen as a visitor/i, "same-as-visitor"],
  [/may not open it|account is on hold|same screen on every page|said this user|said this account/i, "refused-by-server"],
  [/asks? to sign in|asked to sign in|sign-in gate|sign-in form/i, "sign-in-page"],
  [SIGNIN_AT, "sign-in-page"],
  [/went to [^\s;,]*\/(?:log-?in|sign-?in|auth)\b/i, "sign-in-page"],
  // A dev sign-in's door that set no cookie and no storage
  [/left nothing for the app/i, "no-session-here"],
  [/blank|still loading|was loading/i, "blank"],
  [/not.?found|\b404\b/i, "not-found"],
  [/didn't answer in time|took too long|timed? ?out|ran out of time/i, "timed-out"],
  [/sent to |went to /i, "sent-away"],
  [/didn't load|error|HTTP 5\d\d|answered 5\d\d|crash/i, "app-error"],
  [/no sign-in form/i, "no-form"],
];
export function reasonFromWords(words) {
  const text = String(words ?? "");
  if (!text.trim()) return null;
  return BY_WORDS.find(([re]) => re.test(text))?.[1] ?? null;
}

// A demo login's outcome while the garden is still at it (signinReport)
const STILL_TRYING = /^trying\b|^waiting for the app and its pictures$|^a private copy of the app is running/;
// The reason of one finished try: { state, outcome, why, way } as the
// sign-in log has it (state "in", "no", "off", "demo"). Always a name on
// the list; "other" where nothing matched
export function reasonFor({ state = null, outcome = "", why = null } = {}) {
  const said = String(outcome ?? "");
  if (/^renewed\b/.test(said)) return "renewed";
  if (state === "in" || said === "got in") return "in";
  if (state === "demo") return "demo";
  if (said === "took too long" || said === "ran out of time") return "timed-out";
  if (said === "ran out") return "ran-out";
  if (said === "signed out") return "signed-out";
  if (said === "none here") return "no-session-here";
  if (said === "forgotten" && /never held a sign-in/.test(why ?? "")) return "no-session-here";
  if (said === "none saved") return "none-saved";
  if (said === "no page to judge it by") return "no-page";
  if (said === "nothing behind a check") return "nothing-behind-a-check";
  if (said === "nothing to try it on") return "nothing-to-try";
  if (/^is an? .+'s$/.test(said) || said === "someone else's") return "someone-else";
  if (state === "off" || ["turned off", "cancelled", "forgotten"].includes(said)) return "off";
  if (/^closed before a sign-in$|^no sign-in in /.test(said)) return "no-sign-in";
  if (said === "the app isn't answering") return "app-error";
  if (reasonFromWords(said) === "needs-copy") return "needs-copy";
  // A demo login the garden was still at (signinReport's "trying: opened 2
  // of 5 pages so far", a private copy being made, nothing heard yet), where
  // why names nothing that held it back
  return reasonFromWords(why) ?? (STILL_TRYING.test(said) ? "still-trying" : reasonFromWords(said) ?? "other");
}

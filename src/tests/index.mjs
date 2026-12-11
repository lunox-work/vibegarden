// Tests are the leaves on a page's branch: e2e-style cases (the happy
// path, boundaries, bad input, failures, access, recovery) that the agent
// writes from the page's code and the user can add to or override.
// Behaviors are what a page does, seen or not (autosave, retries), proven
// by the tests that link to them and listed in the page's Details.
//
//   rubric.mjs    kinds, page types and which kinds each type requires
//   validate.mjs  checks one test, behavior or the suite's settings from a file
//   load.mjs      reads and merges the generated and user files
//   run.mjs       runs tests in a browser
//
// File format: skills/vibegarden/tests.md
export { KINDS, PAGE_TYPES, RESULT_ORDER, requiredKinds } from "./rubric.mjs";
export { validateTest, validateBehavior, validateSettings } from "./validate.mjs";
export { loadTests } from "./load.mjs";
export { writesAllowed, notRunReason, stepText, expectText, readMatcher, runTests } from "./run.mjs";

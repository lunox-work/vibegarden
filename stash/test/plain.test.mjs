import assert from "node:assert/strict";
import { test } from "node:test";
import { plainStepError, plainCheck, plainExpect, plainTimeLimit, plainBlockedWrite, publicFailure, plainTest, shownTest, tidyTestName, roleLabel, roleState, roleUser, NOT_RUN, NOT_RUN_FIX, patternThing } from "../src/tests/plain.mjs";
import { KINDS, PAGE_TYPES, pendingSentence } from "../src/tests/rubric.mjs";

// Errors as Playwright words them: the first line, then the call log
const pw = (first, ...log) => new Error([first, "Call log:", ...log.map((l) => `  - ${l}`)].join("\n"));
const save = { click: { role: "button", name: "Save" } };

test("a step that threw reads as a plain sentence naming its target", () => {
  assert.equal(plainStepError(save, pw("locator.click: Timeout 10000ms exceeded.", "waiting for getByRole('button', { name: 'Save' })")), "Couldn't find the “Save” button after 10 s");
  assert.equal(plainStepError({ fill: { label: "Email" }, value: "a" }, pw("locator.fill: Timeout 2500ms exceeded.")), "Couldn't find the “Email” field after 2.5 s");
  assert.equal(plainStepError({ select: { label: "Plan" }, value: "Pro" }, pw("locator.selectOption: Timeout 10000ms exceeded.")), "Couldn't find the “Plan” field after 10 s");
  assert.equal(plainStepError({ press: "Enter", on: { placeholder: "Search" } }, pw("locator.press: Timeout 10000ms exceeded.")), "Couldn't find the field marked “Search” after 10 s");
  assert.equal(plainStepError({ wait: { text: "Saved" } }, pw("locator.waitFor: Timeout 10000ms exceeded.")), "Couldn't find the text “Saved” after 10 s");
  assert.equal(plainStepError(save, pw("locator.click: Timeout 10000ms exceeded.", "element is not enabled", "retrying click action")), "The “Save” button was there but greyed out");
  assert.equal(plainStepError(save, pw("locator.click: Timeout 10000ms exceeded.", "element is not visible", "retrying click action")), "The “Save” button is on the page but hidden");
  assert.equal(plainStepError({ goto: "/items" }, pw("page.goto: net::ERR_CONNECTION_REFUSED at http://localhost:5173/items")), "The app wasn't running at http://localhost:5173/items");
  assert.equal(plainStepError({ goto: "/items" }, pw("page.goto: net::ERR_EMPTY_RESPONSE"), { baseUrl: "http://localhost:5173" }), "The app wasn't running at http://localhost:5173/items");
  assert.equal(plainStepError({ goto: "/items" }, pw("page.goto: Timeout 10000ms exceeded.")), "/items took longer than 10 s to load");
  assert.equal(plainStepError(save, new Error("locator.click: Target page, context or browser has been closed\nCall log:")), "Something went wrong: locator.click: Target page, context or browser has been closed");
  assert.equal(plainTimeLimit(60000), "The test took longer than 60 s and was stopped");
});

test("an expectation that did not hold reads as a plain sentence", () => {
  const saved = { text: "Saved" };
  assert.equal(plainCheck({ visible: saved }, "Nothing matched"), "Didn't see the text “Saved”");
  assert.equal(plainCheck({ visible: saved }, "Matched but not visible"), "The text “Saved” is on the page but hidden");
  assert.equal(plainCheck({ url: "/items/:id" }, "URL was /items/new"), "Ended up on /items/new instead of /items/:id");
  assert.equal(plainCheck({ hidden: { role: "dialog" } }, "Still visible"), "The dialog never went away");
  assert.equal(plainCheck({ count: { role: "listitem" }, min: 2 }, "1 matched"), "Found 1 list item, expected at least 2");
  assert.equal(plainCheck({ count: { role: "searchbox" }, equals: 1 }, "2 matched"), "Found 2 search boxes, expected exactly 1");
  assert.equal(plainCheck({ count: { role: "link", name: "Open" }, equals: 3 }, "5 matched"), "Found 5 “Open” links, expected exactly 3");
  assert.equal(plainCheck({ count: { text: "Row" }, min: 1, max: 2 }, "0 matched"), "Found 0 places showing “Row”, expected between 1 and 2");
  assert.equal(plainCheck({ enabled: { role: "button", name: "Pay" } }, "Disabled"), "The “Pay” button was there but greyed out");
  assert.equal(plainCheck({ disabled: { role: "button", name: "Pay" } }, "Enabled"), "The “Pay” button could still be used");
  assert.equal(plainExpect({ url: "/pricing" }), "Ends up on /pricing");
  assert.equal(plainExpect({ visible: saved }), "The text “Saved” shows");
  assert.equal(plainExpect({ hidden: { role: "dialog" } }), "The dialog isn't shown");
  assert.equal(plainExpect({ disabled: { role: "button", name: "Send later" } }), "The “Send later” button is greyed out");
  assert.equal(plainExpect({ count: { role: "row" }, min: 2 }), "Shows at least 2 rows");
  assert.equal(plainExpect({ count: { text: "Most popular" }, equals: 1 }), "Shows exactly 1 place showing “Most popular”");
  assert.equal(plainExpect({ count: { label: "Email" }, max: 1 }), "Shows at most 1 “Email” field");
  assert.equal(plainExpect({ count: { role: "link", name: "Open" }, min: 1 }), "Shows at least 1 “Open” link");
  assert.equal(plainExpect({ count: { role: "link" }, min: 0, max: 1 }), "Shows between 0 and 1 links");
  assert.equal(plainCheck({ visible: saved }, "locator.isVisible: Frame was detached\nmore"), "Something went wrong: locator.isVisible: Frame was detached");
});

test("a test that tried to save data without being marked says what it tried", () => {
  assert.equal(plainBlockedWrite(["POST /api/articles"]), "Tried to save data (POST /api/articles), but this test isn't marked as saving data");
  assert.equal(plainBlockedWrite(["POST /api/articles", "PUT /api/drafts/1", "DELETE /api/x"]), "Tried to save data (POST /api/articles and 2 more), but this test isn't marked as saving data");
  const saw = plainBlockedWrite(["POST /api/articles"]);
  assert.equal(publicFailure({ saw, raw: "blocked write: POST /api/articles" }), saw, "shown as is, not as “Something went wrong.”");
});

test("journeys are named by who is using the app, and a test that didn't run says why", () => {
  assert.equal(roleLabel({ name: "guest" }), "Visitor");
  assert.equal(roleLabel({ name: "member" }), "Member · Signed in");
  assert.equal(roleLabel({ name: "admin" }), "Admin · Signed in");
  assert.equal(roleLabel({ name: "owner", kind: "context" }), "Member · Owner");
  assert.equal(roleLabel({ name: "collaborator" }), "Member · Collaborator");
  assert.equal(roleLabel({ name: "member", label: "Team admin" }), "Member · Team admin");
  assert.equal(roleLabel({ name: "newcomer", user: "New account" }), "New account · Signed in");
  assert.equal(roleLabel({ name: "editor", kind: "context", user: "Admin" }), "Admin · Editor");
  // Who and state apart, for the viewer's two dropdowns
  assert.deepEqual(["guest", "member", "owner"].map((name) => [roleUser({ name }), roleState({ name })]), [["Visitor", "Signed out"], ["Member", "Signed in"], ["Member", "Owner"]]);
  assert.equal(NOT_RUN["no-url"](), "Didn't run: the app wasn't running");
  assert.equal(NOT_RUN.session(), "Didn't run: no saved sign-in for this journey");
  assert.equal(NOT_RUN.writes(), "Didn't run: it saves data, and saving was off");
  assert.equal(NOT_RUN.pattern(patternThing("/dashboard/projects/:id")), "Didn't run: needs a real project to open");
  assert.equal(patternThing("/runs/:run"), "run");
  assert.deepEqual(Object.keys(NOT_RUN_FIX).sort(), Object.keys(NOT_RUN).sort(), "every reason says how to let the test run");
});

test("every kind on every page type has a pending sentence", () => {
  for (const kind of KINDS) for (const type of PAGE_TYPES) {
    const s = pendingSentence({ kind, type });
    assert.match(s, /^No one has tried .+ yet$/, `${kind} on ${type}`);
    assert.doesNotMatch(s, /undefined/);
  }
  assert.equal(pendingSentence({ kind: "recovery", type: "form" }), "No one has tried getting back on track after a failed save yet");
  assert.equal(pendingSentence({ kind: "access", type: "detail", outsider: true }), "No one has tried opening this page without being allowed in yet");
});

test("a test reads as one plain sentence: what a person does, then what they see", () => {
  const pages = { "/pricing": "Pricing", "/dashboard": "Dashboard" };
  const pageName = (p) => pages[p] ?? p;
  const t = (path, steps, expect) => ({ label: "a_test_name", path, steps: steps.map((text) => ({ text })), expect: expect.map((text) => ({ text })) });
  // The step that opens its own page and the check that it stayed there go without saying
  assert.equal(plainTest(t("/pricing", ["Go to /pricing", "Click Annual"], ["Ends up on /pricing", "The text “$5/mo” shows"]), { pageName }), "When a visitor clicks “Annual”, they see “$5/mo”");
  // Who, typing (a masked value is never repeated) and where they end up, by page name
  assert.equal(plainTest(t("/login", ["Go to /login", "Fill Email with “sam@x.io”", "Fill Password with “••••”", "Click Sign in"], ["Ends up on /dashboard"]), { who: "Member", pageName }),
    "When a member types “sam@x.io” into “Email”, fills in “Password” and clicks “Sign in”, they end up on Dashboard");
  assert.equal(plainTest(t("/pricing", ["Go to /pricing"], ["The “Pro” button shows", "The dialog isn't shown", "Shows at least 2 rows"]), { pageName }), "When a visitor opens Pricing, they see the “Pro” button and 2 more things");
  assert.equal(plainTest(t("/new", ["Go to /new", "Fill Title with 300 × “a”", "Click Save"], ["The “Save” button is greyed out"]), { who: "Admin" }), "When an admin types a very long text into “Title” and clicks “Save”, they see the “Save” button greyed out");
  assert.equal(plainTest(t("/pricing", ["Go to /pricing", "Click Yearly"], ["The text “$120” shows", "The text “$390” shows"]), { pageName }), "When a visitor clicks “Yearly”, they see “$120” and “$390”");
  // A request made to fail sets the scene
  assert.equal(plainTest(t("/p", ["Go to /p", "Make POST /api/save fail with 500", "Click Save"], ["The “Retry” button can be used"])), "When a visitor clicks “Save” while the app can’t reach its server, they can use the “Retry” button");
  // Nothing recorded: the name, tidied
  assert.equal(plainTest({ label: "renders_pricingTable", path: "/p", steps: [], expect: [] }), "Renders pricing table");
  assert.equal(tidyTestName("should show the plans"), "Show the plans");
  assert.equal(tidyTestName("Long title is rejected"), "Long title is rejected");
});

test("a test is named from its graph: the journey's user, the pages' names, and its title while it is unwritten", () => {
  const steps = [{ text: "Go to /login" }, { text: "Click Sign in" }], expect = [{ text: "Ends up on /dashboard" }];
  const graph = {
    roles: [{ name: "guest" }, { name: "member" }, { name: "staff", user: "Admin" }],
    nodes: [{ type: "page", role: "member", path: "/dashboard", label: "Dashboard" }, { type: "page", role: "guest", path: "/dashboard", label: "Sign in wall" }],
  };
  const t = (role, extra) => ({ type: "test", role, path: "/login", label: "signs_in", status: "passed", steps, expect, ...extra });
  assert.equal(shownTest(graph, t("member")), "When a member clicks “Sign in”, they end up on Dashboard");
  assert.equal(shownTest(graph, t("guest")), "When a visitor clicks “Sign in”, they end up on Sign in wall", "a page is named as its own journey names it");
  assert.equal(shownTest(graph, t("staff")), "When an admin clicks “Sign in”, they end up on /dashboard");
  assert.equal(shownTest(graph, t("member", { status: "missing", label: "Wrong password is refused" })), "Wrong password is refused");
  assert.equal(shownTest({}, t("owner")), "When a member clicks “Sign in”, they end up on /dashboard", "a graph with no roles still names who");
});

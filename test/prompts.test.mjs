import assert from "node:assert/strict";
import { test } from "node:test";
import { promptContext, brokenPrompt, pendingPrompt, behaviorPrompt, pendingListPrompt, headlinePrompt, noTestsPrompt, noTestsRequest, ASK } from "../src/prompts.mjs";
import { sampleGraph } from "./fixtures/sample-graph.mjs";

// The sample graph as the CLI writes it, with its output folder
const graph = { ...sampleGraph(), out: "/home/me/.vibegarden/sample-app" };
const c = promptContext(graph);
const node = (role, label) => graph.nodes.find((n) => n.role === role && n.label === label);
const pending = graph.nodes.filter((n) => n.type === "test" && (n.status === "missing" || n.status === "not-run"));
const broken = graph.nodes.filter((n) => n.type === "test" && n.status === "failed");

test("a broken test's prompt names the page, the test, what was seen, the screenshot, and asks to fix the app", () => {
  const testNode = node("member", "Archiving moves it to the archive");
  assert.equal(brokenPrompt(c, testNode), `Broken test on Project (/dashboard/projects/:id) · Member · Signed in
Test: Archiving moves it to the archive (id dashboard-projects-id.happy.2)
Steps:
1. Go to /dashboard/projects/:id
2. Click Save
What we checked:
✓ Ends up on /dashboard/projects/:id
✗ The text “Saved” shows
What we saw: Didn't see the text “Saved”
Raw error: Nothing matched
Screenshot: /home/me/.vibegarden/sample-app/shots/dashboard-projects-id.happy.2-2.png

${ASK.broken}`);
  const recorded = { ...testNode, clip: { video: "clips/member-archive.webm" } };
  assert.match(brokenPrompt(c, recorded), /\nClip: \/home\/me\/\.vibegarden\/sample-app\/clips\/member-archive\.webm\n/);
});

test("a pending test's prompt says which kind is missing and why, and asks for it to be written", () => {
  assert.equal(pendingPrompt(c, node("member", "Getting back on track after a failed save")), `Pending test on Sign up (/signup) · Member · Signed in
Missing: a recovery test for this form page
Why it's pending: No one has tried getting back on track after a failed save yet
In the test file: "page": "/signup", "kind": "recovery", "role": "member"

${ASK.pending}`);
  // One that was written but didn't run says how to let it run
  const timeout = pendingPrompt(c, node("member", "Timeout offers a retry"));
  assert.match(timeout, /^Pending test on Project \(\/dashboard\/projects\/:id\) · Member · Signed in\nTest: Timeout offers a retry \(id dashboard-projects-id\.failure\.5\)/);
  assert.match(timeout, /Why it's pending: Didn't run: needs a real project to open\nTo let it run: Replace the :param/);
  assert.ok(timeout.endsWith(ASK.notRun));
});

test("an untested behavior's prompt names it and how to link a test", () => {
  const poll = graph.nodes.find((n) => n.role === "member" && n.behavior === "project.poll");
  assert.equal(behaviorPrompt(c, poll), `Behaviour no test has shown yet on Project (/dashboard/projects/:id) · Member · Signed in
What it does: Polls run status every 10 s (id project.poll)
When: A run is in progress
You won't see this happen on screen.
Where it is in the code: src/dashboard/projects/id/use-poll.ts:14
Link the new test to it with "behaviors": ["project.poll"].

${ASK.behavior}`);
});

test("a behavior with a broken test asks for a fix, not a new test", () => {
  const b = graph.nodes.find((n) => n.type === "behavior" && n.status === "failed");
  const text = behaviorPrompt(c, b);
  assert.match(text, /^Behaviour with a broken test on /);
  assert.ok(text.includes(`Tests that show it: ${b.tests.join(", ")}`));
  assert.ok(!text.includes("Link the new test"));
  assert.ok(text.endsWith(ASK.behaviorBroken));
});

test("the pending list groups by page, and the headline puts broken tests first", () => {
  const list = pendingListPrompt(c, pending);
  assert.match(list, new RegExp(`^${pending.length} pending tests\n`));
  assert.match(list, /\nSign up \(\/signup\) · Member · Signed in:\n- "A 254-character email is accepted" \(id signup\.boundary\.1\): Didn't run: .*\n- recovery: No one has tried getting back on track after a failed save yet\n/);
  assert.ok(list.endsWith(ASK.pendingList));
  const head = headlinePrompt(c, { broken, pending });
  assert.match(head, new RegExp(`^${broken.length} broken · ${pending.length} pending\n\nBroken 1 of ${broken.length}, on `));
  assert.ok(head.indexOf("Broken 1 of") < head.indexOf("Pending:"), "broken before pending");
  assert.match(head, /Screenshot: \/home\/me\/\.vibegarden\/sample-app\/shots\//);
  assert.ok(head.endsWith(ASK.headline));
});

test("a page with no tests asks for a happy, an unhappy and a boundary test, briefly", () => {
  const pricing = graph.nodes.find((n) => n.id === "p:member:/pricing");
  const page = { ...pricing, evidence: [{ kind: "source", file: "src/pages/Pricing.tsx", line: 12 }] };
  const text = noTestsPrompt(c, page);
  assert.equal(text, `No tests yet on Pricing (/pricing) · Member · Signed in
Page type: static
Where it is in the code: src/pages/Pricing.tsx:12
In the test file: "page": "/pricing", "role": "member"

${ASK.noTests} ${ASK.testFormat}`);
  assert.ok(text.length < 800, "short enough to cost little");
  // Ask an agent sends only the ask: the dev host adds the page, journey and code
  assert.equal(noTestsRequest(page), `${ASK.noTests} ${ASK.testFormat}\nIn the test file: "page": "/pricing", "role": "member"`);
  // A page this journey is kept out of needs only the access test
  const kept = graph.nodes.find((n) => n.id === "p:guest:/dashboard/billing");
  assert.deepEqual(kept.required, ["access"]);
  assert.match(noTestsRequest(kept), new RegExp(`^${ASK.noTestsAccess.replace(/[()]/g, "\\$&")} `));
});


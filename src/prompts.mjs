// "Copy for your agent": the words a person hands their coding agent for each
// finding. One module, so the viewer, the CLI and the skill say the same
// thing. Each prompt names the page and path, the test and its id, its steps,
// what was checked and seen (in plain words and raw), and the absolute paths
// of its screenshot and clip, then ends with one instruction.
//
// The viewer inlines this file (see src/render.mjs), so it imports nothing
// but plain.mjs, which is inlined beside it, and touches no Node API.
// Spec: docs/specs/2026-12-06-recorded-leaves-and-history-design.md
import { NOT_RUN_FIX, roleLabel } from "./tests/plain.mjs";

export const ASK = {
  broken: "Fix the app so this test works. Don't change what the test checks unless the test is wrong; if it is, say why.",
  pending: "Write this test in the test file and run vibegarden again.",
  notRun: "Make this test run, then run vibegarden again.",
  behavior: "Write a test that shows this happening.",
  behaviorBroken: "Fix the app so the tests that show this work. Don't change what they check unless a test is wrong; if it is, say why.",
  pendingList: "Write these tests in the test file, the ones on the most-used pages first, and run vibegarden again.",
  headline: "Go through these, broken ones first.",
  checkChanged: "This test passed after its check changed. Show what the check was, what it is now, and whether the app is actually fixed.",
  edited: "Explain why this test changed and whether its old version would still pass.",
  fixed: "Verify that the app works with the original check.",
  noTests: "Write three short tests for this page in .vibegarden/tests.generated.json: a happy path (\"kind\": \"happy\"), an unhappy path (\"invalid\" or \"failure\") and a boundary case (\"boundary\"). Skip any that don't fit this page.",
  noTestsAccess: "Write a short test for this page in .vibegarden/tests.generated.json that shows this journey is kept out (\"kind\": \"access\").",
  testFormat: "The format is in node_modules/vibegarden/skills/vibegarden/tests.md. Then run npx vibegarden test.",
};

// What every prompt needs from the graph: who each journey is, which page a
// node hangs on, and where the output folder is
export function promptContext(graph) {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const roles = new Map(graph.roles.map((r) => [r.name, r]));
  const out = String(graph.out ?? "").replace(/\/+$/, "");
  return {
    who: (name) => { const r = roles.get(name); return r?.label ?? roleLabel(r ?? { name }); },
    pageOf: (n) => (n.type === "page" ? n : byId.get(n.page) ?? null),
    file: (rel) => (!rel ? null : /^\//.test(rel) || !out ? rel : `${out}/${rel}`),
    many: graph.roles.length > 1,
    node: (id) => byId.get(id),
  };
}

const where = (c, n) => {
  const page = c.pageOf(n);
  return `${page?.label ?? n.path} (${page?.path ?? n.path})${c.many ? ` · ${c.who(n.role)}` : ""}`;
};
const shotOf = (n) => n.steps?.map((s) => s.screenshot).filter(Boolean).at(-1) ?? null;
const mark = (held) => (held === true ? "✓" : held === false ? "✗" : "–");

// The body every test prompt shares: what it does and what came of it
function testBody(c, n) {
  const lines = [`Test: ${n.label}${n.test ? ` (id ${n.test})` : ""}`];
  if (n.steps?.length) lines.push("Steps:", ...n.steps.map((s, i) => `${i + 1}. ${s.text}${n.broken?.step === i + 1 ? "  ← stopped here" : ""}`));
  if (n.expect?.length) lines.push("What we checked:", ...n.expect.map((e) => `${mark(e.held)} ${e.text}`));
  if (n.broken) {
    lines.push(`What we saw: ${n.broken.saw}`);
    if (n.broken.raw && n.broken.raw !== n.broken.saw) lines.push(`Raw error: ${n.broken.raw}`);
  }
  const shot = c.file(shotOf(n));
  if (shot) lines.push(`Screenshot: ${shot}`);
  const clip = c.file(n.clip?.video);
  if (clip) lines.push(`Clip: ${clip}`);
  return lines;
}

export function brokenPrompt(c, n) {
  return [`Broken test on ${where(c, n)}`, ...testBody(c, n), "", ASK.broken].join("\n");
}

const CHANGE_TEXT = {
  "check-changed": "Check changed", broke: "Broke", fixed: "Fixed", edited: "Edited",
  new: "New", written: "Written", removed: "Removed",
};

function changeDetails(c, change) {
  const lines = [];
  for (const [key, label] of [["steps", "Steps"], ["checks", "What we checked"]]) {
    const before = change.before?.lines?.[key] ?? [], after = change.after?.lines?.[key] ?? [];
    if (before.length === after.length && before.every((line, i) => line === after[i])) continue;
    lines.push(`${label} before:`, ...before.map((line) => `- ${line}`), `${label} now:`, ...after.map((line) => `+ ${line}`));
  }
  if (change.kind === "check-changed" && !lines.includes("What we checked before:")) {
    lines.push("The check has the same wording. Review its settings in the test file.");
  }
  const worked = c.file(change.worked?.clip?.video);
  if (worked) lines.push(`Last time it worked: ${worked}`);
  return lines;
}

export function changedPrompt(c, n, change = n.change) {
  if (!change || change.kind === "broke") return brokenPrompt(c, n);
  const ask = { "check-changed": ASK.checkChanged, edited: ASK.edited, fixed: ASK.fixed }[change.kind] ?? ASK.headline;
  return [`${CHANGE_TEXT[change.kind]} on ${where(c, n)}`, ...testBody(c, n), ...changeDetails(c, change), "", ask].join("\n");
}

// A test never written, or written and not run: which, and why
export function pendingPrompt(c, n) {
  const page = c.pageOf(n);
  const lines = [`Pending test on ${where(c, n)}`];
  if (n.status === "not-run") {
    lines.push(...testBody(c, n), `Why it's pending: ${n.reason}`);
    const fix = NOT_RUN_FIX[n.notRun];
    if (fix) lines.push(`To let it run: ${fix}`);
    return [...lines, "", ASK.notRun].join("\n");
  }
  lines.push(`Missing: a ${n.kind} test for this ${page?.pageType ?? "static"} page`, `Why it's pending: ${n.reason}`, `In the test file: "page": "${n.path}", "kind": "${n.kind}", "role": "${n.role}"`);
  return [...lines, "", ASK.pending].join("\n");
}

// A behavior no test shows yet
export function behaviorPrompt(c, b) {
  const broken = b.status === "failed";
  const lines = [`${broken ? "Behaviour with a broken test" : "Behaviour no test has shown yet"} on ${where(c, b)}`, `What it does: ${b.title} (id ${b.behavior})`, `When: ${b.trigger}`, b.unseen ? "You won't see this happen on screen." : "You'll see this on screen."];
  if (b.evidence?.[0]?.file) lines.push(`Where it is in the code: ${b.evidence[0].file}:${b.evidence[0].line}`);
  if (broken) lines.push(`Tests that show it: ${b.tests.join(", ")}`);
  else lines.push(`Link the new test to it with "behaviors": ["${b.behavior}"].`);
  return [...lines, "", broken ? ASK.behaviorBroken : ASK.behavior].join("\n");
}

// Pending tests grouped by page, never-written ones first in each
function pendingLines(c, tests) {
  const byPage = new Map();
  for (const n of tests) { const k = `${n.role} ${n.page}`; if (!byPage.has(k)) byPage.set(k, []); byPage.get(k).push(n); }
  const lines = [];
  for (const group of byPage.values()) {
    lines.push(`${where(c, group[0])}:`);
    for (const n of group) lines.push(n.status === "missing" ? `- ${n.kind}: ${n.reason}` : `- "${n.label}"${n.test ? ` (id ${n.test})` : ""}: ${n.reason}${NOT_RUN_FIX[n.notRun] ? `. ${NOT_RUN_FIX[n.notRun]}` : ""}`);
  }
  return lines;
}
export function pendingListPrompt(c, tests) {
  return [`${tests.length} pending test${tests.length === 1 ? "" : "s"}`, ...pendingLines(c, tests), "", ASK.pendingList].join("\n");
}

// Everything the headline counts, as one prompt
export function headlinePrompt(c, { broken = [], pending = [], changes = [] }) {
  const lines = [];
  if (changes.length) {
    lines.push("Since your last prompt:");
    for (const kind of Object.keys(CHANGE_TEXT)) {
      for (const change of changes.filter((entry) => entry.kind === kind)) {
        const node = c.node(change.nodeId);
        lines.push("", node && ["check-changed", "edited", "fixed"].includes(kind)
          ? changedPrompt(c, node, change)
          : `${CHANGE_TEXT[kind]} · ${change.label} (${change.page} · ${c.who(change.role)})`);
      }
    }
    lines.push("");
  }
  lines.push(`${broken.length} broken · ${pending.length} pending`);
  broken.forEach((n, i) => lines.push("", `Broken ${i + 1} of ${broken.length}, on ${where(c, n)}`, ...testBody(c, n)));
  if (broken.length) lines.push("", `For each broken test: ${ASK.broken}`);
  if (pending.length) lines.push("", "Pending:", ...pendingLines(c, pending), "", `For the pending tests: ${ASK.pendingList}`);
  return [...lines, "", ASK.headline].join("\n");
}

// A page with no tests at all: a few basic ones, kept short so asking costs
// little. A page this journey is kept out of needs only the access test
function noTestsAsk(page) {
  return [page.required?.includes("happy") ? ASK.noTests : ASK.noTestsAccess, ASK.testFormat].join(" ");
}
const testFileLine = (page) => `In the test file: "page": "${page.path}", "role": "${page.role}"`;
// What Ask an agent sends: the dev host adds the page, journey and code
export function noTestsRequest(page) {
  return [noTestsAsk(page), testFileLine(page)].join("\n");
}
export function noTestsPrompt(c, page) {
  const code = page.evidence?.find((e) => e.file);
  const lines = [`No tests yet on ${where(c, page)}`, `Page type: ${page.pageType ?? "static"}`];
  if (code) lines.push(`Where it is in the code: ${code.file}:${code.line ?? 1}`);
  return [...lines, testFileLine(page), "", noTestsAsk(page)].join("\n");
}

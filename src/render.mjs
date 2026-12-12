// Renders the graph into one offline HTML file: the page shell from
// src/viewer/index.html, with the stylesheet, the graph as JSON and the
// viewer script inlined. The viewer is written as ordered parts sharing one
// scope (see src/viewer/core.js); they are joined here in PARTS order
import { readFileSync } from "node:fs";
import { KINDS, RESULT_ORDER } from "./tests/rubric.mjs";

const PARTS = [
  "core.js", // shared state, constants, helpers
  "theme.js", // day and night: the canvas palette, the blend, the toggle
  "model.js", // pages into a tree: parents, girth, placement, roots
  "geometry.js", // curves and tapered stems
  "sections.js", // a page as its stretch of wood: ownership, hit testing, collars, highlights
  "camera.js", // world and screen, fitting, flying
  "traffic.js", // traffic aggregates and their overlay
  "draw-tree.js", // the frame loop: ground, shadow, roots, wood, links, selection
  "leaves.js", // one leaf per test: layout, folding, buttons, drawing
  "reshape.js", // moving one tree into another when the filter changes
  "points.js", // page points and their labels
  "when.js", // a page's last change, from git, in words that stay current
  "behind.js", // the code behind a page (its backend), as a vein inside its wood
  "peek.js", // a small picture of what a click opens, beside a hovered page or leaf
  "motion.js", // view-transition morph and sliding highlights
  "prompts.js", // Copy for your agent: prompts, clipboard, the fallback box
  "history.js", // change words and the previous recording
  "evidence.js", // a change's before and after, opened by its address
  "replay.js", // the replay: steps, frames, verdicts, play
  "compare.js", // Side by side: a change's two pictures of one step, and Show what changed
  "notes.js", // Point and ask: parts of a page picture, notes on them, the request
  "tube.js", // the card in a replay: the open page on a tube map, its ways in and out
  "agent-actions.js", // requests from a live page or leaf
  "details.js", // the Details panel
  "cross-section.js", // the open page end-on at the foot of Details: its tests and behaviours
  "panels.js", // panels, the free area, tree and replay modes
  "selection.js", // choosing a node, switching journeys
  "outline.js", // the Sitemap panel outline and its filter
  "search.js", // search and its results
  "headline.js", // the summary footer and its result lists
  "live.js", // a live page: snapshots from the event stream, applyGraph
  "dev.js", // working on Vibegarden (VIBEGARDEN_DEVTOOLS=1): reset, timings, log, inspect
  "input.js", // pointer, wheel, buttons and keys
  "main.js", // start
];

// Modules the CLI and the viewer share, inlined in their own scope so their
// helpers never meet the viewer's; only these names come out
const SHARED = ["tests/plain.mjs", "prompts.mjs", "notes.mjs"];
const SHARED_NAMES = ["roleLabel", "roleUser", "shownTest", "roleState", "NOT_RUN_NEXT", "MISSING_NEXT", "journeyOrder", "publicFailure", "promptContext", "brokenPrompt", "pendingPrompt", "behaviorPrompt", "changedPrompt", "pendingListPrompt", "noTestsPrompt", "noTestsRequest", "NOTE_LIMIT", "NOTE_TEXT", "cleanElements", "cleanNote", "partLabel", "codePlace", "notesPrompt"];
function sharedScript() {
  const code = SHARED.map((f) => readFileSync(new URL(`./${f}`, import.meta.url), "utf8").replace(/^import .*$/gm, "").replace(/^export /gm, "")).join("\n");
  return `const { ${SHARED_NAMES.join(", ")} } = (() => {\n${code}\nreturn { ${SHARED_NAMES.join(", ")} };\n})();`;
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const asset = (name) => readFileSync(new URL(`./viewer/${name}`, import.meta.url), "utf8");
// An inline script must never close its own tag
const inline = (code) => code.replace(/<\/(script)/gi, "<\\/$1");

// Tests reach the viewer's geometry through this; it is never in a real report
const TEST_HOOKS = "window.vibegardenTest = { get model() { return model; }, get cam() { return cam; }, get selected() { return selected; }, get reshaping() { return !!reshapeFx; }, get evidence() { return evidence; }, openEvidence, sectionAt, toScreen, fitView, applyGraph, receive, setRole };";

// live: { events: "/vibegarden/events" } in a page served by a host; a
// saved file has none
function viewerScript(testHooks, live, traffic) {
  const shared = `const KINDS = ${JSON.stringify(KINDS)};\nconst RESULTS = ${JSON.stringify(RESULT_ORDER)};\nconst LIVE = ${JSON.stringify(live ?? null)};\nconst TRAFFIC = ${JSON.stringify(traffic ?? null)};\n${sharedScript()}\n`;
  return `(() => {\n"use strict";\n${shared}\n${PARTS.map(asset).join("\n")}\n${testHooks ? TEST_HOOKS : ""}\n})();`;
}

export function renderHtml(graph, { testHooks = false, live = null, traffic = null } = {}) {
  const slots = {
    name: esc(graph.name),
    base: live?.media ? `<base href="${esc(live.media)}">` : "",
    style: asset("viewer.css"),
    data: JSON.stringify(graph).replace(/</g, "\\u003c"),
    script: inline(viewerScript(testHooks, live, traffic)),
  };
  // One pass over the shell only, so nothing inlined is ever read as a slot
  return asset("index.html").replace(/\{\{(\w+)\}\}/g, (_, key) => slots[key]).trimEnd();
}

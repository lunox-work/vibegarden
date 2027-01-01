// Renders the graph into one offline HTML file: the page shell from
// src/viewer/index.html, with the stylesheet, the graph as JSON and the
// viewer script inlined. The viewer is written as ordered parts sharing one
// scope (see src/viewer/core.js); they are joined here in PARTS order
import { readFileSync } from "node:fs";
import { fontCss } from "./font.mjs";

const PARTS = [
  "core.js", // shared state, constants, helpers
  "address.js", // where the viewer is, in its address: Back, Forward and a copied address
  "theme.js", // day and night: the canvas palette, the blend, the toggle
  "model.js", // pages into a tree: parents, girth, placement, roots
  "geometry.js", // curves and tapered stems
  "sections.js", // a page as its stretch of wood: ownership, hit testing, collars, highlights
  "camera.js", // world and screen, fitting, flying
  "traffic.js", // traffic aggregates and their overlay
  "draw-tree.js", // the frame loop: ground, shadow, roots, wood, selection
  "finds.js", // what a search finds, eased in and out on every tree as the person types
  "leaves.js", // a page with a picture in leaf: layout, growth, drawing
  "ground.js", // pages fallen to the ground, and saplings by the trunk
  "routes.js", // veins down the wood of the pages a person can click to, with their stops
  "sway.js", // gravity's partner: the tree at rest sways a little and its leaves flutter
  "fir.js", // the tree as a fir while Christmas is on: where its pages stand, and its needles
  "plum.js", // the tree as a plum in flower while Chinese New Year is on: its blossom and its wood
  "new-year.js", // Chinese New Year: its dates, red pockets, gold ingots and petals
  "festive.js", // the seasons and their switches; Christmas: a star, lights and snow, what the people wear, presents
  "reshape.js", "season-move.js", // moving one tree into another when a live garden changes
  "garden.js", // one tree with a person round it for each view: the ring, the lawn, the two views
  "people.js", // the people round the tree: drawn, walking, locked and unlocked, and their planks
  "app-tag.js", // the favicon on the trunk and the app information it opens
  "turf.js", // what things are called: helper pages on the grass, stuck pages, your whole app lit from the trunk, and their card
  "welcome.js", // the first visit: your whole app's card opens out of the trunk, then goes back to it
  "nursery.js", // a stone of the bed opened: turned to the front, its saplings grown where they stand
  "fence.js", // the open stone's plot: a cell of earth for each tree, stepping stones between, a fence round it
  "borrow.js", // this browser's own sign-in, handed over with no click, and the line that says so
  "sheet.js", // signing in without leaving the garden: the app's sign-in in a frame over it
  "tape.js", // tape round a journey that needs a sign-in, and its one button
  "points.js", // page points and their labels
  "when.js", // a page's last change, from git, in words that stay current
  "behind.js", // the code behind a page (its backend), as a vein inside its wood
  "peek.js", // a small picture of the page a click opens, beside its hovered wood
  "motion.js", // view-transition morph and sliding highlights
  "copy.js", // the copy button, the clipboard, the fallback box
  "page.js", // an open page: its picture at each screen size
  "whole-change.js", // a change's card clicked: every page of it before and after, in the tree's place
  "visual.js", // the two historical HTML views opened from Changes
  "compare.js", // those two views side by side, under a divider, or turning one into the other
  "said.js", // what changed, in lines: over those two views with its marks, and in a change's card
  "rule-views.js", // a rule from the code, before and after: tags on the pages, two cards, its code
  "notes.js", // Point and ask: parts of a page picture, notes on them, the request
  "frame.js", // the live app in a frame over an open page's picture
  "agent-actions.js", // requests from a live page
  "mend.js", // the card of a page on the ground: Sign in, Try again, Ask an agent
  "pending.js", // why a page is pending, and what to do next
  "panels.js", // panels, the free area, the tree and an open page
  "selection.js", // choosing a page, switching journeys
  "search.js", // search and its results
  "ready.js", // what has come in: pages pictured, and the list of changes, merged and never emptied
  "gaps.js", // what stands between two changes of the list, and one of them asked for
  "logic.js", // the replayable examples below a prompt or commit
  "allow.js", // Privacy: what the garden may use of the person's own, under the head of Changes
  "changes.js", // the app's history down the left of the tree: changes, their prompts and pages
  "send.js", // the box under Changes: what is typed and the edits pinned on pages, sent to the person's agent
  "page-history.js", // an open page's timeline, down its left
  "shell.js", // the bar over the column: the app's name and its menu, the timeline as a panel of its own, the column folded away
  "room.js", // in a builder's preview: one left panel at a time, and the tip that makes room
  "latest.js", // the last change, as a message under the Changes button while the list is closed
  "headline.js", // the footer line
  "live.js", // a live page: snapshots from the event stream, applyGraph
  "time.js", // the time machine: a day in Changes puts the garden at the end of that day
  "dev.js", // working on Vibegarden (VIBEGARDEN_DEVTOOLS=1): timings and resets
  "input.js", // pointer, wheel, buttons and keys
  "main.js", // start
];

// Modules the CLI and the viewer share, inlined in their own scope so their
// helpers never meet the viewer's; only these names come out
const SHARED = ["journeys.mjs", "pages.mjs", "notes.mjs"];
const SHARED_NAMES = ["pageNodes", "everyView", "pagesOf", "pageIn", "pageById", "viewId", "nodeOf", "linkViews", "copyOf", "roleLabel", "roleUser", "roleState", "journeyOrder", "promptContext", "NOTE_LIMIT", "NOTE_TEXT", "cleanElements", "cleanNote", "partLabel", "partName", "codePlace", "notesPrompt"];
function sharedScript() {
  const code = SHARED.map((f) => readFileSync(new URL(`./${f}`, import.meta.url), "utf8").replace(/^import .*$/gm, "").replace(/^export /gm, "")).join("\n");
  return `const { ${SHARED_NAMES.join(", ")} } = (() => {\n${code}\nreturn { ${SHARED_NAMES.join(", ")} };\n})();`;
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const asset = (name) => readFileSync(new URL(`./viewer/${name}`, import.meta.url), "utf8");
// Vibegarden's own tab icon: a drawing, with a small picture for browsers that take no drawing
const tabIcon = () => `<link rel="icon" href="data:image/png;base64,${readFileSync(new URL("./viewer/favicon.png", import.meta.url)).toString("base64")}" sizes="32x32" type="image/png"><link rel="icon" href="data:image/svg+xml,${encodeURIComponent(asset("favicon.svg").trim())}" sizes="any" type="image/svg+xml">`;
// An inline script must never close its own tag
const inline = (code) => code.replace(/<\/(script)/gi, "<\\/$1");

// Tests reach the viewer's geometry through this; it is never in a real report
const TEST_HOOKS = "window.vibegardenTest = { openChanged: (id, path) => { const c = changeById(id), to = path ?? chipOrder(c).find((p) => changedPageState(c, p) === \"open\"); openChangedPage(changedNode(c, to) ?? removedPage(c, to), c); }, get model() { return model; }, get cam() { return cam; }, get role() { return role; }, get selected() { return selected; }, get reshaping() { return !!reshapeFx; }, moveFrame: (t) => reshapeFx && blendFrame(reshapeFx, reshapeFx.t0 + reshapeFx.dur * t), bez, radAt, set ago(v) { timeView = v ? { ...timeView, ago: v } : null; }, get free() { return free; }, leafGrowth: (id) => leafState.get(id)?.g ?? 0, leafOutline: (id) => leafState.get(id)?.o ?? 0, leafLead: (id) => !!leafState.get(id)?.lead, nodeAt, nodeOnScreen, routeAt, chainOf, toScreen, fitView, restView, applyGraph, receive, setRole, get garden() { return garden; }, get bedOpen() { return bedOpen; }, get bedMoving() { return !!bedFx; }, get bedA() { return bedA; }, openBed, closeBed, bedHit, onGrown, nurseryGroups, trunkHit, fallenHit, turf, sap, get turfLetters() { const g = turf.at; return g ? Array.from({ length: 21 }, (_, i) => { const p = bedAt(g.c + g.half * (i / 10 - 1), (g.top + g.r) / 2); return toScreen(p.x, p.y); }) : []; }, get lensA() { return lensA; }, ringAt, personAt, enterTree, choosePerson, findOf, taped, borrowOffer, borrowIdle, get sheet() { return sheet; }, groundBusy: (path) => model.ground.some((f) => groundBusy(f) && offUnder(f).some((n) => n.page.path === path)) };";

// live: { events: "/vibegarden/events" } in a page served by a host; a
// saved file has none
function viewerScript(testHooks, live, traffic) {
  const shared = `const LIVE = ${JSON.stringify(live ?? null)};\nconst TRAFFIC = ${JSON.stringify(traffic ?? null)};\nconst CHRISTMAS = ${JSON.stringify(process.env.VIBEGARDEN_CHRISTMAS ?? null)}, NEW_YEAR = ${JSON.stringify(process.env.VIBEGARDEN_LUNAR_NEW_YEAR ?? null)};\n${sharedScript()}\n`;
  return `(() => {\n"use strict";\n${shared}\n${PARTS.map(asset).join("\n")}\n${testHooks ? TEST_HOOKS : ""}\n})();`;
}

export function renderHtml(graph, { testHooks = false, live = null, traffic = null } = {}) {
  const slots = {
    name: esc(graph.title ?? graph.name),
    icon: tabIcon(),
    base: live?.media ? `<base href="${esc(live.media)}">` : "",
    style: fontCss() + asset("viewer.css"),
    data: JSON.stringify(graph).replace(/</g, "\\u003c"),
    script: inline(viewerScript(testHooks, live, traffic)),
  };
  // One pass over the shell only, so nothing inlined is ever read as a slot
  return asset("index.html").replace(/\{\{(\w+)\}\}/g, (_, key) => slots[key]).trimEnd();
}

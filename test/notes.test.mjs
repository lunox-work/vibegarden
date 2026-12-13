// Point and ask without a browser: parts and notes cleaned the same way in
// the viewer and the host, the words a part is shown with, code paths made
// relative, and the one request built from notes, here and by the host
import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, mkdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { cleanElements, cleanNote, cleanPart, codePlace, notesPrompt, partLabel, partName, PART_CAP, promptContext } from "../src/notes.mjs";
import { codePath, tidyElements } from "../src/elements.mjs";

import { createAgentActions } from "../src/agents/actions.mjs";
import { sampleGraph } from "./fixtures/sample-graph.mjs";

const button = { box: [69, 273, 98, 21], tag: "button", role: "button", name: "Choose Team", file: "src/components/PlanCard.tsx", line: 8, component: "PlanCard" };

test("a part is cleaned or refused whole, and a map with one bad part is no map", () => {
  assert.deepEqual(cleanPart(button), button);
  assert.deepEqual(cleanPart({ ...button, box: [1.4, 2.6, 3, 4] }).box, [1, 3, 3, 4]);
  for (const bad of [null, {}, { ...button, box: [0, 0, 0, 10] }, { ...button, box: [0, 0, 5] }, { ...button, box: [-1, 0, 5, 5] }, { ...button, box: ["a", 0, 5, 5] }]) assert.equal(cleanPart(bad), null);
  // A path that climbs out, an absolute one or a script is dropped, with its line
  for (const file of ["../secret.ts", "/etc/passwd", "src/../../x.ts", "javascript:alert(1)", "C:\\x.ts"]) {
    const part = cleanPart({ ...button, file });
    assert.equal(part.file, undefined, file);
    assert.equal(part.line, undefined, file);
  }
  assert.equal(cleanPart({ ...button, line: 0 }).line, undefined);
  assert.equal(cleanPart({ ...button, component: "x<y" }).component, undefined);
  assert.equal(cleanPart({ ...button, tag: "<img>" }).tag, "div");
  assert.equal(cleanPart({ ...button, name: "a".repeat(300) }).name.length, 80);

  const map = { viewport: [1280, 800], from: "react", more: 3, items: [{ box: [0, 0, 1280, 400], tag: "main" }, { ...button, parent: 0 }, { ...button, parent: 7 }] };
  const clean = cleanElements(map);
  assert.deepEqual(clean.viewport, [1280, 800]);
  assert.equal(clean.from, "react");
  assert.equal(clean.more, 3);
  assert.equal(clean.items[1].parent, 0);
  assert.equal(clean.items[2].parent, undefined, "a parent must come before its part");
  assert.equal(cleanElements({ ...map, items: [...map.items, { box: [] }] }), null);
  assert.equal(cleanElements({ ...map, viewport: [0, 800] }), null);
  assert.equal(cleanElements({ ...map, from: "magic" }).from, null);
  assert.equal(cleanElements({ ...map, items: Array.from({ length: PART_CAP + 10 }, () => button) }).items.length, PART_CAP);
});

test("a part is shown as its kind and name, with its component and where it is in the code", () => {
  assert.equal(partName(button), "Button “Choose Team”");
  assert.equal(partLabel(button), "PlanCard · Button “Choose Team”");
  assert.equal(partLabel(button, " › "), "PlanCard › Button “Choose Team”");
  assert.equal(partLabel({ box: [0, 0, 5, 5], tag: "article", name: "Team" }), "Section “Team”");
  assert.equal(partLabel({ box: [0, 0, 5, 5], tag: "div" }), "Part");
  assert.equal(partLabel({ box: [0, 0, 5, 5], tag: "div", role: "tablist" }), "Tabs");
  assert.equal(partName({ box: [0, 0, 5, 5], tag: "p", name: "x".repeat(60) }), `Text “${"x".repeat(47)}…”`);
  assert.equal(codePlace(button), "In the code: src/components/PlanCard.tsx, line 8");
  assert.equal(codePlace({ ...button, line: undefined }), "In the code: src/components/PlanCard.tsx");
  assert.equal(codePlace({ box: [0, 0, 5, 5], tag: "div" }), "Not tied to a line of code");
});

// A shadcn Button in a navbar: its <button> is the whole Button component
const shared = { box: [900, 12, 96, 36], tag: "button", role: "button", name: "Dashboard", file: "src/components/ui/button.tsx", line: 46, component: "Button", use: { file: "src/components/Navbar.tsx", line: 20, component: "Navbar" } };

test("a part that is a whole component is named by the component that uses it, and placed there first", () => {
  assert.equal(partLabel(shared), "Navbar · Button “Dashboard”");
  assert.equal(partLabel(shared, " › "), "Navbar › Button “Dashboard”");
  // Without a user, a component named as the part's kind isn't repeated
  assert.equal(partLabel({ ...shared, use: undefined }), "Button “Dashboard”");
  assert.equal(partLabel({ ...shared, use: { file: "src/App.tsx" } }), "Button “Dashboard”");
  assert.equal(partLabel({ ...shared, use: undefined, name: undefined }), "Button");
  assert.equal(partLabel({ ...shared, use: undefined, component: "button" }), "Button “Dashboard”");
  assert.equal(codePlace(shared), "In the code: src/components/Navbar.tsx, line 20, then src/components/ui/button.tsx, line 46");
  assert.equal(codePlace({ ...shared, file: undefined, line: undefined }), "In the code: src/components/Navbar.tsx, line 20", "a library's own component, used in the app");
  assert.equal(codePlace({ ...shared, use: { file: "src/components/Navbar.tsx" } }), "In the code: src/components/Navbar.tsx, then src/components/ui/button.tsx, line 46");
  // Cleaned like the part's own place
  assert.deepEqual(cleanPart(shared), shared);
  assert.equal(cleanPart({ ...shared, use: { file: "../x.tsx", line: 3, component: "Navbar" } }).use, undefined);
  assert.equal(cleanPart({ ...shared, use: { line: 3, component: "Navbar" } }).use, undefined);
  assert.equal(cleanPart({ ...shared, use: "src/App.tsx" }).use, undefined);
  assert.deepEqual(cleanPart({ ...shared, use: { file: "src/App.tsx", line: 0, component: "x<y" } }).use, { file: "src/App.tsx" });
});

test("a part's place of use is kept only in the app's own code, and only when it differs from where it's made", async (t) => {
  const repo = await realpath(await mkdtemp(join(tmpdir(), "vibegarden-use-")));
  t.after(() => rm(repo, { recursive: true, force: true }));
  const at = (file) => join(repo, file);
  const map = tidyElements({ viewport: [100, 100], items: [
    { box: [0, 0, 10, 10], tag: "button", file: at("src/components/ui/button.tsx"), line: 46, component: "Button", use: { file: at("src/components/Navbar.tsx"), line: 20, component: "Navbar" } },
    { box: [0, 0, 10, 10], tag: "button", file: at("src/Card.tsx"), line: 4, component: "Card", use: { file: at("node_modules/ui/Menu.tsx"), line: 9, component: "Menu" } },
    { box: [0, 0, 10, 10], tag: "section", file: at("node_modules/sonner/dist/index.mjs"), line: 1, component: "Toaster", use: { file: at("src/App.tsx"), line: 12, component: "App" } },
    { box: [0, 0, 10, 10], tag: "button", file: at("src/Hero.tsx"), line: 4, component: "Hero", use: { file: at("src/Hero.tsx"), line: 4 } },
  ] }, repo);
  assert.deepEqual(map.items.map((p) => p.use), [{ file: "src/components/Navbar.tsx", line: 20, component: "Navbar" }, undefined, { file: "src/App.tsx", line: 12, component: "App" }, undefined]);
  assert.equal(codePlace(map.items[2]), "In the code: src/App.tsx, line 12");
});

test("code paths are made relative to the repository, and a library's are dropped", async (t) => {
  const repo = await realpath(await mkdtemp(join(tmpdir(), "vibegarden-paths-")));
  t.after(() => rm(repo, { recursive: true, force: true }));
  await mkdir(join(repo, "web", "src"), { recursive: true });
  await writeFile(join(repo, "web", "src", "App.tsx"), "");
  assert.equal(codePath(join(repo, "web", "src", "App.tsx"), repo), "web/src/App.tsx");
  assert.equal(codePath(pathToFileURL(join(repo, "web", "src", "App.tsx")).href, repo), "web/src/App.tsx");
  assert.equal(codePath(`/@fs${join(repo, "web", "src", "App.tsx")}?t=1`, repo), "web/src/App.tsx");
  // From the dev server's root: the app folder, then the repository
  assert.equal(codePath("/src/App.tsx", [repo, join(repo, "web")]), "web/src/App.tsx");
  assert.equal(codePath("/src/App.tsx", repo), null);
  assert.equal(codePath("src/pages/Index.tsx", repo), "src/pages/Index.tsx");
  assert.equal(codePath(join(repo, "node_modules", "ui", "Button.tsx"), repo), null);
  assert.equal(codePath("/elsewhere/Card.tsx", repo), null);
  const map = tidyElements({ viewport: [100, 100], items: [
    { box: [0, 0, 10, 10], tag: "button", file: join(repo, "web", "src", "App.tsx"), line: 3, component: "App" },
    { box: [0, 0, 10, 10], tag: "button", file: "/elsewhere/Card.tsx", line: 9, component: "Card", url: "http://x/y", col: 2 },
  ] }, repo);
  assert.deepEqual(map.items, [
    { box: [0, 0, 10, 10], tag: "button", file: "web/src/App.tsx", line: 3, component: "App" },
    { box: [0, 0, 10, 10], tag: "button", component: "Card" },
  ]);
});

// The member's Pricing and Sign up pages with one note each
function noted() {
  const graph = { ...sampleGraph(), out: "/home/me/.vibegarden/sample-app", generatedAt: "2026-12-08T09:00:00.000Z" };
  const notes = [
    { node: "p:member:/pricing", size: "desktop", part: button, text: "Make it say\n Start free trial ", shot: "shots/member-pricing.png" },
    { node: "p:guest:/signup", size: "phone", part: { box: [10, 20, 30, 40], tag: "input", role: "textbox", name: "Email" }, text: "Explain the format", shot: null },
    { node: "p:member:/pricing", size: "desktop", part: shared, text: "Call it Home", shot: "shots/member-pricing.png" },
  ];
  return { graph, notes };
}
const REQUEST = `Make these changes to the app. Each note points at one part of a page, picked on a picture taken on 8 Dec. The code may have moved since: check each place before editing.

1. Pricing (/pricing) · Member · Signed in, desktop
   The part: PlanCard › Button “Choose Team”
   In the code: src/components/PlanCard.tsx, line 8
   Picture: /home/me/.vibegarden/sample-app/shots/member-pricing.png (the part is at 69, 273, 98 × 21)
   Change: Make it say Start free trial

2. Sign up (/signup) · Visitor, phone
   The part: Text box “Email”
   Not tied to a line of code
   Change: Explain the format

3. Pricing (/pricing) · Member · Signed in, desktop
   The part: Navbar › Button “Dashboard”
   In the code: src/components/Navbar.tsx, line 20, then src/components/ui/button.tsx, line 46
   The first place changes this part alone. The second is Button itself: a change there changes every place that uses it.
   Picture: /home/me/.vibegarden/sample-app/shots/member-pricing.png (the part is at 900, 12, 96 × 36)
   Change: Call it Home`;

test("notes make one request: each page, its part, where it is in the code and on the picture, and the change", () => {
  const { graph, notes } = noted();
  assert.equal(notesPrompt(promptContext(graph), notes.map(cleanNote), { at: graph.generatedAt }), REQUEST);
  assert.match(notesPrompt(promptContext(graph), notes.map(cleanNote)), /picture taken earlier\./);
  assert.equal(cleanNote({ ...notes[0], text: "  " }), null, "a note says what should change");
  assert.equal(cleanNote({ ...notes[0], shot: "../../etc/passwd" }).shot, null);
  assert.equal(cleanNote({ ...notes[0], size: "watch" }).size, "desktop");
});

test("a note picked on the live page says so, names no picture, and keeps when it was picked", () => {
  const { graph, notes } = noted();
  const c = promptContext(graph);
  const live = { ...notes[0], shot: null, live: "2026-12-12T10:30:00.000Z" };
  assert.equal(cleanNote(live).live, "2026-12-12T10:30:00.000Z");
  assert.equal(cleanNote({ ...live, live: "soon" }).live, undefined, "a time that isn't one is dropped");
  assert.equal("live" in cleanNote(notes[0]), false);
  const alone = notesPrompt(c, [cleanNote(live), cleanNote({ ...live, live: "2026-12-11T08:00:00.000Z" })], { at: graph.generatedAt });
  assert.match(alone, /^Make these changes to the app\. Each note points at one part of a page, picked on the live page on 12 Dec\. The code may have moved since/);
  assert.doesNotMatch(alone, /Picture:/);
  const mixed = notesPrompt(c, [cleanNote(notes[0]), cleanNote(live)], { at: graph.generatedAt });
  assert.match(mixed, /picked on a picture taken on 8 Dec or on the live page\./);
  assert.equal(mixed.match(/Picture:/g).length, 1, "only the picture's note names it");
  assert.match(notesPrompt(c, [cleanNote(notes[0]), cleanNote(live)]), /picked on a picture taken earlier or on the live page\./);
});

test("the host builds the same request from notes, names pictures only for a local agent, and refuses notes it can't place", async () => {
  const { graph, notes } = noted();
  const garden = { graph, state: {} };
  const actions = createAgentActions({ garden, repo: "/repo", out: "/home/me/.vibegarden/sample-app", run: async () => ({ summary: "ok" }) });
  const origin = "http://localhost:5173";
  const local = await actions.execute({ action: "prepare", provider: "claude", notes }, origin);
  assert.ok(local.prompt.startsWith(REQUEST), local.prompt);
  assert.match(local.prompt, /Keep the work in development for review\.$/);
  const hosted = await actions.execute({ action: "prepare", provider: "lovable", target: "https://lovable.dev/projects/abc-123", notes }, origin);
  assert.doesNotMatch(hosted.prompt, /Picture:/, "a hosted agent can't open a file on this computer");
  assert.match(hosted.prompt, /In the code: src\/components\/PlanCard\.tsx, line 8/);
  assert.match((await actions.execute({ action: "prepare", provider: "claude", notes: [{ ...notes[0], node: "p:member:/nowhere" }] }, origin)).error, /isn't in this garden/);
  assert.match((await actions.execute({ action: "prepare", provider: "claude", notes: [] }, origin)).error, /between 1 and 12/);
  assert.match((await actions.execute({ action: "prepare", provider: "claude", notes: Array(13).fill(notes[0]) }, origin)).error, /between 1 and 12/);
  assert.match((await actions.execute({ action: "prepare", provider: "claude", notes: [{ ...notes[0], text: "" }] }, origin)).error, /isn't in this garden|Pin it again/);
  // A reviewed notes request starts like any other
  const started = await actions.execute({ action: "start", id: local.id }, origin);
  assert.equal(started.status, "running");
  actions.close();
});

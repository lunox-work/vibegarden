// The live garden's own pictures. The tree is drawn from the code first, at
// once; then, while the app's dev server answers, a browser in the
// background opens each page once and saves its picture, and every picture
// goes into the tree as it arrives (garden.mjs publishes a snapshot each).
// Every journey is pictured at once, each in its own browser context, and
// its branches too, a tab a page, so every tree comes into leaf all over
// rather than one page after another.
//
// Only looking: each page is opened, waited on and pictured at desktop
// (tablet and phone are the live frame's). Nothing is clicked, and the writes guard
// (guard.mjs) drops anything that would save. Visitor pages, plus the pages of each
// account journey with a saved sign-in (vibegarden signin). A pattern page
// (/projects/:id) is opened at the first address a pictured page links to.
//
// A page is pictured when it has no picture yet, or when its code, or the
// code behind it, changed after its picture was taken (lastChange, behind).
// What each page showed is kept in the output folder's pictures.json, so a
// restarted dev server shows the pictures at once and retakes only stale
// ones.
//
// Honest: a page counts as opened only when the browser saw it. A sign-in
// gate, the app's not-found screen or an HTTP error never does, nor a page
// that moved the browser elsewhere: the browser couldn't get in there.
//
// Each picture keeps the routes its page links to. A page is reachable when
// a person could click their way to it: the page the browser lands on from
// Home, and every pictured page a reachable page links to (reachOf). Links
// are seen, never followed: the browser doesn't click.
// Spec: docs/specs/2026-12-12-tree-marks-design.md
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { contextOptions, launchBrowser } from "./browser.mjs";
import { DEV_ERROR, failureOf, notFoundProbe, snapshot, watchAnswers, watchQuiet } from "./screen.mjs";
import { routeResolver } from "./graph.mjs";
import { recordElements } from "./elements.mjs";
import { dropRenewals, guardWrites } from "./guard.mjs";
import { stateAt } from "./signin.mjs";
import { SESSION_PATHS, SIGNIN_PATH, elsewhere } from "./signin-words.mjs";
import { standInModule } from "./stand-in.mjs";
import { STAND_IN_COOKIE } from "./stand-in-server.mjs";
import { standInWrap } from "./stand-in-wrap.mjs";
import { LOCAL_HOSTS, firstLine, hasFile, shortHash, timeOf } from "./util.mjs";
import { NO_LOG } from "./work-log.mjs";

export const PICTURES_FILE = "pictures.json";
export const PICTURES_STAGE = (done, total) => `Taking pictures of the pages… ${done} of ${total}`;
// A big app is pictured in parts: at most this many pages a journey a pass,
// the rest on the next change or restart
const MAX_PICTURES = 60;
// Pages open at once across a pass, every journey's tabs together: every
// tree, and every branch of it, grows at once, and the dev server is never
// asked for more than this
const PAGES_AT_ONCE = 4;
// The most requests the guard dropped that a picture names
const MAX_DROPPED = 8;
export const pictureKey = (role, path) => `${role} ${path}`;
// An app that checks its session once it has rendered sends a visitor to
// sign in a moment after the page went quiet: a page is watched this long
// from its load before its picture, the wait ending when it moves. A
// target with wait: false (no code of its can redirect: redirectFree in
// last-change.mjs) isn't
export const REDIRECT_WAIT_MS = 800;
// A sketch (src/stand-in.mjs) is kept under a key of its own, beside the
// journey's real picture of the page, which it never takes the place of:
// what the browser really saw there (stopped at sign-in) is what says
// whether the journey's sign-in gets in (signinOf)
export const sketchKey = (role, path) => `sketch ${role} ${path}`;
export const isSketch = (p) => p?.status === "sketch";
export const keyOf = (p) => (isSketch(p) ? sketchKey(p.role, p.path) : pictureKey(p.role, p.path));
// Pictures are JPEG at a quality that reads as PNG did, at a fraction of
// its size; older PNG pictures still show
const JPEG_QUALITY = 80;
// A picture's parts (for Edit page) are a file beside it, fetched when a
// page's point mode opens, so the live snapshots never carry them
export const partsFileOf = (shot) => shot.replace(/\.(?:png|jpe?g)$/i, "") + ".parts.json";
const shotsOf = (p) => [...new Set(Object.values(p?.profiles ?? {}).concat(p?.screenshot ?? [], Object.values(p?.parts ?? {})))].filter(Boolean);

// What pictures.json holds, without entries whose picture file is gone
export async function readPictures(out) {
  const data = await readFile(join(out, PICTURES_FILE), "utf8").then(JSON.parse, () => null);
  const pictures = new Map();
  if (data?.version !== 1 || !Array.isArray(data.pages)) return pictures;
  for (const p of data.pages) {
    if (!p?.role || !p.path || !p.at) continue;
    if (p.status === "captured" && !(p.screenshot && (await hasFile(join(out, p.screenshot))))) continue;
    if (isSketch(p) && p.screenshot && !(await hasFile(join(out, p.screenshot)))) continue;
    // Parts kept inside pictures.json before they had files of their own
    // move out to them, so no snapshot carries them; pictures.json drops
    // them at its next write
    if (p.elements && typeof p.elements === "object") await moveParts(out, p);
    pictures.set(keyOf(p), p);
  }
  return pictures;
}
async function moveParts(out, p) {
  const parts = { ...(p.parts ?? {}) }, left = {};
  for (const [size, map] of Object.entries(p.elements)) {
    const shot = p.profiles?.[size] ?? (size === "desktop" ? p.screenshot : null);
    if (!map || !shot || !/^shots\/live-[\w.-]+\.(?:png|jpe?g)$/i.test(shot)) { left[size] = map; continue; }
    // One that can't be written stays inside, as it was
    try { await writeFile(join(out, partsFileOf(shot)), JSON.stringify(map)); parts[size] = partsFileOf(shot); } catch { left[size] = map; }
  }
  if (Object.keys(left).length === Object.keys(p.elements).length) return false;
  if (Object.keys(left).length) p.elements = left; else delete p.elements;
  p.parts = parts;
  return true;
}

// The graph with each picture's parts read back in from their files, for a
// saved file (index.html, flow.json), which has no host to fetch them
// from: a copy, so a live garden's own graph stays without them
export async function withParts(graph, out) {
  if (!graph || !out) return graph;
  const copy = structuredClone(graph);
  for (const page of copy.nodes ?? []) {
    for (const ev of page.evidence ?? []) {
      if (!ev.parts) continue;
      const elements = { ...(ev.elements ?? {}) };
      for (const [size, file] of Object.entries(ev.parts)) {
        if (!/^shots\/[\w.-]+\.parts\.json$/.test(file)) continue;
        const map = await readFile(join(out, file), "utf8").then(JSON.parse, () => null);
        if (map) elements[size] = map;
      }
      delete ev.parts;
      if (Object.keys(elements).length) ev.elements = elements;
    }
  }
  return copy;
}

export async function writePictures(out, pictures) {
  await mkdir(out, { recursive: true });
  const file = join(out, PICTURES_FILE), tmp = `${file}.${process.pid}.tmp`;
  const pages = [...pictures.values()].sort((a, b) => a.role.localeCompare(b.role) || a.path.localeCompare(b.path));
  // Written after each picture, so kept small: no indentation
  await writeFile(tmp, `${JSON.stringify({ version: 1, pages })}\n`);
  await rename(tmp, file);
}

const changedAt = (page) => Math.max(timeOf(page.lastChange?.at), timeOf(page.behind?.at));

// A picture that failed for what may pass (the browser couldn't load the
// page, or the app answered HTTP 5xx: a dev server restarting, Vite
// optimising its dependencies on a first visit) is tried again by itself,
// a pass at a time, up to RETRY_TRIES in all; the page falls to the ground
// only after that, for the person's Try again
export const RETRY_TRIES = 3;
export const retryable = (p) => p?.status === "failed" && p.retry === true && (p.tries ?? 1) < RETRY_TRIES;

// The pages to picture now: per journey, in tree order, each with the
// address to open (null for a pattern page no picture has an address for);
// at most max a journey, since the journeys are pictured side by side
// again: keys (pictureKey) wanted whatever their picture, as the pages that
// failed are after a change to the code, which may have fixed them
// sessionAt: when each journey's sign-in was saved (ms), so a page stopped
// at sign-in before it is wanted again
// shared: route path → the newest change to the code the page shows but
// doesn't own (readChanges' shared): a picture older than it is wanted
// again, after the pages wanted for their own code
// addresses: route path → an address for a pattern page, from the person's
// own browsing (the bubble), used when no picture has one
// guesses: route path → addresses in the code (addressesInCode), tried
// last, each once a journey (tried: pictureKey → the addresses tried); a
// target from one carries guess: true
export function wantedPictures(graph, pictures, { roles = ["guest"], max = MAX_PICTURES, again = null, sessionAt = {}, shared = null, addresses = null, guesses = null, tried = null } = {}) {
  if (!graph) return [];
  const all = [];
  // An address for a pattern page: where a picture of it was taken, its
  // own journey's first, then any journey's; then the person's own
  // browsing; then where one failed, which may be a record since removed
  const capturedUrl = new Map(), anyUrl = new Map();
  for (const p of pictures.values()) {
    if (!p?.url) continue;
    if (p.status === "captured" && !capturedUrl.has(p.path)) capturedUrl.set(p.path, p.url);
    if (!anyUrl.has(p.path)) anyUrl.set(p.path, p.url);
  }
  const pathOf = (url) => (url ? new URL(url).pathname : null);
  for (const role of roles) {
    const targets = [], later = [];
    for (const page of graph.nodes) {
      if (page.type !== "page" || page.role !== role) continue;
      const picture = pictures.get(pictureKey(role, page.path));
      const seen = timeOf(picture?.at);
      // A picture kept before links were, pictured again once for them
      const linksKept = picture?.status !== "captured" || Array.isArray(picture.links);
      const signedInSince = role !== "guest" && stoppedAtSignin(picture) && (sessionAt[role] ?? 0) > seen;
      const own = !seen || seen < changedAt(page) || !linksKept || retryable(picture) || signedInSince || again?.has(pictureKey(role, page.path));
      const forShared = !own && seen < timeOf(shared?.get(page.path)?.at);
      if (!own && !forShared) continue;
      const url = !page.path.includes(":") ? page.path
        : pathOf(picture?.status === "captured" ? picture.url : null) ?? pathOf(capturedUrl.get(page.path)) ?? addresses?.get(page.path)
          ?? pathOf(picture?.url ?? page.evidence?.find((e) => e.kind === "browser" && e.url)?.url ?? anyUrl.get(page.path)) ?? null;
      const guess = url ? null : guesses?.get(page.path)?.find((g) => !tried?.get(pictureKey(role, page.path))?.has(g)) ?? null;
      (own ? targets : later).push({ role, path: page.path, url: url ?? guess, label: page.label, ...(guess ? { guess: true } : {}) });
    }
    all.push(...[...targets, ...later].slice(0, max));
  }
  return all;
}

// The pages to sketch now: each page of an account journey that needs a
// sign-in (needsSignin), with no sketch yet or one older than its code, at
// most max a journey. A pattern page is opened at the address a picture of
// it in any journey was taken at, else at the first a sketch links to.
// by: how sketches are made now (src/stand-in-plan.mjs): one made another
// way is made again.
// Never a state of a user (Owner), which isn't pictured
export function wantedSketches(graph, pictures, { max = MAX_PICTURES, by = null } = {}) {
  if (!graph) return [];
  const all = [];
  for (const role of graph.roles ?? []) {
    if (role.kind === "context" || role.name === "guest" || !needsSignin(role)) continue;
    const targets = [];
    for (const page of graph.nodes) {
      if (page.type !== "page" || page.role !== role.name || page.status === "observed") continue;
      const sketch = pictures.get(sketchKey(role.name, page.path));
      if (sketch && timeOf(sketch.at) >= changedAt(page) && (!by || sketch.by === by)) continue;
      const known = sketch?.url ?? [...pictures.values()].find((p) => p.path === page.path && p.url && (p.status === "captured" || isSketch(p)))?.url ?? null;
      targets.push({ role: role.name, path: page.path, url: page.path.includes(":") ? (known ? new URL(known).pathname : null) : page.path, label: page.label, sketch: true });
    }
    // The pages a visitor can't open first (stopped at sign-in, or not on
    // Visitor's tree at all): what a sketch is for. Then the rest, in tree
    // order
    const visitorSaw = (path) => pictures.get(pictureKey("guest", path))?.status === "captured";
    const first = (t) => Number(visitorSaw(t.path));
    all.push(...targets.sort((a, b) => first(a) - first(b)).slice(0, max));
  }
  return all;
}

// The pictures onto a fresh graph: each page's status and picture, then the
// links between pictured pages as edges, and how each page is reached
export function applyPictures(graph, pictures, { saved = null, borrowed = null } = {}) {
  if (!graph) return graph;
  if (!pictures?.size) { signinOf(graph, pictures, saved, borrowed); sketchesOf(graph, pictures); return graph; }
  const named = [];
  for (const page of graph.nodes) {
    if (page.type !== "page") continue;
    const p = pictures.get(pictureKey(page.role, page.path));
    if (!p) continue;
    const source = page.evidence.filter((e) => e.kind !== "browser");
    if (p.status === "captured") {
      // parts: the files its parts are in, per size; elements, parts an
      // older pictures.json kept inside that couldn't move out
      const { url, screenshot, summary, profiles, outcomes, parts, elements, at } = p;
      Object.assign(page, { status: "observed", reason: null, evidence: [...source, { kind: "browser", url, screenshot, summary, ...(profiles ? { profiles } : {}), ...(outcomes ? { outcomes } : {}), ...(parts ? { parts } : {}), ...(elements ? { elements } : {}), at, live: true }] });
      // Named by its heading; a pattern page keeps the
      // name its path gives, since one record's title would name them all
      if (p.heading && page.path !== "/" && !page.path.includes(":")) named.push([page, p.heading]);
    } else if (p.status === "gate") Object.assign(page, { status: "blocked", reason: "Sign-in gate", evidence: source });
    else if (p.status === "redirected") Object.assign(page, { status: "blocked", reason: `Went to ${p.landed} instead`, evidence: source });
    else Object.assign(page, { status: "source-only", reason: p.reason ?? null, evidence: source });
  }
  // A heading another page of the journey already carries tells them apart
  // from nothing: those keep their names
  for (const [page, heading] of named) {
    const key = heading.trim().toLowerCase();
    const shared = graph.nodes.some((n) => n !== page && n.type === "page" && n.role === page.role && n.label.trim().toLowerCase() === key)
      || named.some(([other, h]) => other !== page && other.role === page.role && h.trim().toLowerCase() === key);
    if (!shared) page.label = heading;
  }
  if (!graph.baseUrl) {
    const url = [...pictures.values()].find((p) => p.status === "captured" && p.url)?.url;
    if (url) graph.baseUrl = new URL(url).origin;
  }
  reachOf(graph, pictures);
  signinOf(graph, pictures, saved, borrowed);
  brokenOf(graph, pictures);
  sketchesOf(graph, pictures);
  return graph;
}

// Each pending page of a journey that needs a sign-in, with its sketch:
// page.sketch, { screenshot, at, heading }, with the address it was made at
// (url) where the path is a pattern. The page keeps its status and
// reason: a sketch is a guess, never what the browser saw. A journey whose
// sign-in gets in shows no sketch: its pages are pictured for real
export function sketchesOf(graph, pictures) {
  const waiting = new Set((graph.roles ?? []).filter(needsSignin).map((r) => r.name));
  for (const page of graph.nodes) {
    if (page.type !== "page") continue;
    const s = waiting.has(page.role) && page.status !== "observed" ? pictures?.get(sketchKey(page.role, page.path)) : null;
    if (s?.screenshot) page.sketch = { screenshot: s.screenshot, at: s.at, heading: s.heading ?? null, ...(page.path.includes(":") && s.url ? { url: s.url } : {}) };
    else delete page.sketch;
  }
}

// What a picture kept of a page stopped at sign-in: a gate, or sent to one
export const stoppedAtSignin = (p) => p?.status === "gate" || (p?.status === "redirected" && (!!p.signin || SIGNIN_PATH.test(p.landed ?? "")));

// Whether each signed-in user's journey has a sign-in that gets in, as
// role.signin: "none", no sign-in is saved for it; "out", a saved one no
// longer gets in (a page it opened before is stopped at sign-in now, or it
// was stopped somewhere and opened nothing a visitor couldn't); else "ok".
// The viewer strings tape round a journey that needs one, and no page of
// it falls for want of it (brokenOf). Visitor has no sign-in to have, and a
// state of a user (Owner) isn't pictured, so neither says. saved: the names
// with a saved sign-in; left out, a journey with any picture had one.
// borrowed: those whose sign-in is a copy of the person's own browser's
// (role.borrowed, which the viewer says once, with a way out).
// Spec: docs/specs/2026-12-13-sign-in-tape-design.md
export function signinOf(graph, pictures, saved = null, borrowed = null) {
  // A sketch says nothing about a sign-in: it was taken without one
  const all = [...(pictures?.values() ?? [])].filter((p) => !isSketch(p));
  const visitors = new Set(graph.nodes.filter((n) => n.type === "page" && n.role === "guest").map((n) => n.path));
  for (const role of graph.roles ?? []) {
    if (role.kind === "context" || role.name === "guest") continue;
    const mine = all.filter((p) => p.role === role.name);
    if (!(saved ? saved.has(role.name) : mine.length > 0)) { role.signin = "none"; continue; }
    if (borrowed?.has(role.name)) role.borrowed = true;
    const stopped = mine.filter(stoppedAtSignin);
    // A page a visitor's browser was kept out of, or that no visitor has
    const gotIn = mine.some((p) => p.status === "captured" && (!visitors.has(p.path) || (pictures.has(pictureKey("guest", p.path)) && pictures.get(pictureKey("guest", p.path)).status !== "captured")));
    role.signin = stopped.length && (stopped.some((p) => p.opened) || !gotIn) ? "out" : "ok";
  }
}
// A journey that needs a sign-in before the garden can look at its pages
export const needsSignin = (role) => role?.signin === "none" || role?.signin === "out";

// The journey this browser's own sign-in would go to, and the pages it is
// judged by. With no who: the first signed-in user in the journeys' order,
// when it has no sign-in, already holds a copy of the browser's, or its own
// ran out (one the person made in a window of its own is theirs while it
// gets in, and other accounts ask). Its pages are those a visitor is
// stopped at, nearest Home first, a few, never the sign-in page itself,
// which a signed-in browser is sent away from; with none there is nothing
// to tell a signed-in browser from a visitor's, so null. With who, another
// signed-in user (Admin), asked for on its tape: its own pages that were
// stopped at sign-in, then its area's (pages not on the first user's
// tree), then the rest of its own. Never a pattern page, which has no
// address to open. Spec: docs/specs/2026-12-14-fewer-clicks-design.md
export function borrowAim(graph, pictures, who = null) {
  const accounts = (graph?.roles ?? []).filter((r) => r.kind !== "context" && r.name !== "guest");
  const first = accounts[0], role = who ? accounts.find((r) => r.name === who) : first;
  if (!role || !(role.signin === "none" || role.signin === "out" || role.borrowed)) return null;
  const deep = (path) => path.split("/").filter(Boolean).length;
  const byDepth = (a, b) => deep(a) - deep(b) || (a < b ? -1 : 1);
  const open = (path) => !/[:*[]/.test(path) && !SIGNIN_PATH.test(path);
  const all = [...(pictures?.values() ?? [])];
  let paths;
  if (role === first) paths = all.filter((p) => p.role === "guest" && stoppedAtSignin(p) && open(p.path)).map((p) => p.path).sort(byDepth);
  else {
    const pagesOf = (name) => (graph.nodes ?? []).filter((n) => n.type === "page" && n.role === name).map((n) => n.path);
    const firsts = new Set(pagesOf(first.name)), own = pagesOf(role.name).filter(open).sort(byDepth);
    const stopped = all.filter((p) => p.role === role.name && stoppedAtSignin(p) && open(p.path)).map((p) => p.path).sort(byDepth);
    paths = [...new Set([...stopped, ...own.filter((p) => !firsts.has(p)), ...own])];
  }
  return paths.length ? { who: role.name, paths: paths.slice(0, 4) } : null;
}

// Each page the garden tried and couldn't open: broken, { why, reason },
// falls to the ground with a way to mend it (src/viewer/ground.js); every other
// page null. why: "signin" (a gate, or sent to sign in) or "failed" (an
// error, not found, no picture). A redirect anywhere but a sign-in is the
// app working as built (/home to /, a signed-in /login to /), not a break:
// it stays pending on the tree, its Note saying where it went. So is a
// visitor sent to sign in: never broken on Visitor's tree. Nor is a page of
// a journey that needs a sign-in (signinOf): that is the journey's trouble,
// said once, round its whole tree. A signed-in user's page stopped at
// sign-in is broken only when the sign-in gets into the rest. A Visitor
// page that a signed-in journey opened isn't broken: a visitor can't see
// it, and someone can. Spec: docs/specs/2026-12-12-ground-design.md
export function brokenOf(graph, pictures) {
  const opened = new Set(graph.nodes.filter((n) => n.type === "page" && n.role !== "guest" && n.status === "observed").map((n) => n.path));
  const waiting = new Set((graph.roles ?? []).filter(needsSignin).map((r) => r.name));
  for (const page of graph.nodes) {
    if (page.type !== "page") continue;
    const p = pictures?.get(pictureKey(page.role, page.path));
    let broken = null;
    if (stoppedAtSignin(p)) broken = page.role === "guest" || waiting.has(page.role) ? null : { why: "signin", reason: page.reason };
    // One that will be tried again by itself stays pending on the tree
    else if (p?.status === "failed" && !retryable(p)) broken = { why: "failed", reason: page.reason };
    if (broken && page.role === "guest" && opened.has(page.path)) broken = null;
    page.broken = broken;
  }
}

// The page a route sits under on the tree: the page with the longest path
// holding its own, else Home (the viewer's model.js hangs pages the same way)
function pathParent(page, byPath, root) {
  const segs = page.path.split("/").filter(Boolean);
  for (let i = segs.length - 1; i >= 1; i--) {
    const host = byPath.get("/" + segs.slice(0, i).join("/"));
    if (host && host !== page) return host;
  }
  return page === root ? null : root;
}

// Links between pictured pages as the graph's edges, and each page's reach:
// null, or { from }, a reachable page that links to it (null for the start).
// The start is where the browser landed opening Home. A page is reachable
// when it is pictured and the start, or a reachable page links to it; its
// from is its tree parent when that links to it, else the linking page
// fewest links from the start, then by path
export function reachOf(graph, pictures) {
  graph.edges = (graph.edges ?? []).filter((e) => e.action !== "link");
  for (const role of new Set(graph.nodes.filter((n) => n.type === "page").map((n) => n.role))) {
    const pages = graph.nodes.filter((n) => n.type === "page" && n.role === role);
    const byPath = new Map(pages.map((p) => [p.path, p]));
    const resolve = routeResolver(pages.map((p) => ({ path: p.path })));
    const shot = (p) => pictures.get(pictureKey(role, p.path));
    const pictured = (p) => p.status === "observed" && shot(p)?.status === "captured";
    const out = new Map();
    for (const page of pages) {
      if (!pictured(page)) continue;
      const to = [...new Set((shot(page).links ?? []).map((path) => byPath.get(resolve(path))).filter((p) => p && p !== page))];
      out.set(page.id, to);
      for (const t of to) graph.edges.push({ from: page.id, to: t.id, role, status: "observed", action: "link" });
    }
    const root = byPath.get("/") ?? [...pages].sort((a, b) => a.path.length - b.path.length || a.path.localeCompare(b.path))[0];
    for (const page of pages) page.reach = null;
    if (!root) continue;
    const landed = shot(root)?.status === "redirected" ? byPath.get(resolve(shot(root).landed)) : root;
    if (!landed || !pictured(landed)) continue;
    // Breadth first, so each page's depth is its fewest links from the start
    const depth = new Map([[landed.id, 0]]), order = [landed];
    for (let i = 0; i < order.length; i++) {
      const page = order[i];
      for (const t of [...(out.get(page.id) ?? [])].sort((a, b) => a.path.localeCompare(b.path))) {
        if (depth.has(t.id) || !pictured(t)) continue;
        depth.set(t.id, depth.get(page.id) + 1);
        order.push(t);
      }
    }
    landed.reach = { from: null };
    for (const page of order.slice(1)) {
      const linkers = order.filter((p) => out.get(p.id)?.includes(page));
      const parent = pathParent(page, byPath, root);
      const from = linkers.includes(parent) ? parent : linkers.sort((a, b) => depth.get(a.id) - depth.get(b.id) || a.path.localeCompare(b.path))[0];
      page.reach = { from: from.id };
    }
  }
  return graph;
}

// Opens each target at desktop size and calls onPicture(entry) as each one
// is done; tablet and phone are the live frame's (src/viewer/frame.js).
// Every journey is pictured at once, each in its own browser context, and
// within a journey its branches too, each page in a tab of that context:
// up to pagesAtOnce pages open together across the whole pass, so the dev
// server is never asked for more. Stops between pages once stopped() says
// so. onTaking({ role, path, tab }) says which page a tab opens next, and
// { role, path: null, tab } once that tab is done. onProgress(done, total,
// "pages") counts the pages with an address across every journey (a pattern
// page joins when a link gives it one). Returns the entries
// A URL's path as a route is matched: no trailing slash
const pathOf = (url) => { try { return new URL(url).pathname.replace(/\/+$/, "") || "/"; } catch { return url; } };
// Whether a page moves to another path before `until` (ms), history moves
// too; false at once when the time has passed
async function movesBefore(page, until) {
  const left = until - Date.now();
  if (left <= 0) return false;
  const from = pathOf(page.url());
  return page.waitForURL((u) => (u.pathname.replace(/\/+$/, "") || "/") !== from, { timeout: left, waitUntil: "commit" }).then(() => true, () => false);
}

// A target with sketch: true is sketched (src/stand-in.mjs): opened in a
// context of its own for its journey, with no sign-in, the app's sign-in
// hook answered by standIn's module; its entry is { status: "sketch" },
// with a screenshot only when the page opened at its own address.
// journeys: every journey's name, for the role the stand-in gives
// log: where each page says what it is doing (src/work-log.mjs)
export async function takePictures({ baseUrl, targets, out, root = null, settings = {}, sessions = {}, borrowed = [], routes = [], standIn = null, journeys = [], onPicture = () => {}, onProgress = () => {}, onTaking = () => {}, stopped = () => false, launch = launchBrowser, pagesAtOnce = PAGES_AT_ONCE, log = NO_LOG }) {
  // The hook alone, as a caller with no plan gives it
  if (standIn?.url) standIn = { hook: standIn };
  if (!standIn) targets = targets.filter((t) => !t.sketch);
  if (!targets.length) return [];
  await mkdir(join(out, "shots"), { recursive: true });
  const routeFor = routeResolver(routes.length ? routes : targets.map((t) => ({ path: t.path })));
  const watch = { blocked: [], uncovered: new Set() };
  // A function of the app's server that a page being sketched calls as it
  // opens: let through where all it saves is undone
  const functions = (request) => new URL(request.url()).origin === new URL(baseUrl).origin && request.method() === "POST" && (!!request.headers()["next-action"] || /^\/(?:_server(?:Fn)?|_actions)\b/.test(new URL(request.url()).pathname));
  const guard = (context, sketching) => guardWrites(context, { reads: settings.reads ?? [], writeHosts: settings.writeHosts ?? [] }, { ...watch, harmless: sketching && standIn?.undone ? functions : null });
  const stamp = Date.now().toString(36);
  const fileFor = (role, path, size, sketch = false) => `shots/${sketch ? "sketch" : "live"}-${role}-${shortHash(path)}-${stamp}-${size}.jpg`.replace(/[^a-z0-9_./-]/gi, "-");
  const browser = await launch({ installs: false });
  const done = [];
  let count = 0, total = targets.filter((t) => t.url).length, tabs = 0;
  onProgress(0, total, "pages");
  // A slot for each page open at once, shared by every journey: a page
  // waits for one, first come first served
  const most = Math.max(1, pagesAtOnce), waiting = [];
  let free = most;
  const slot = () => (free > 0 ? (free--, Promise.resolve()) : new Promise((resolve) => waiting.push(resolve)));
  const freeSlot = () => { const next = waiting.shift(); if (next) next(); else free++; };

  // One page in one tab: what it showed, and the addresses its links give
  // the pattern pages still waiting for one
  async function picture(role, target, { page, answered, quiet }, notFound, found, row) {
    // Gone quiet, saying what kept it when it didn't
    const settle = async () => { row.phase("going quiet", "wait"); await quiet.settle(); row.note(quiet.waited); };
    const opening = async (url) => {
      row.phase("opening", "app");
      quiet.begin();
      await page.goto(url, { waitUntil: "domcontentloaded", timeout: 15000 });
      row.note(quiet.loaded());
    };
    const reading = async () => { row.phase("reading the screen"); return snapshot(page); };
    const probed = async () => { row.phase("the not-found screen, looked at once", "wait"); return notFound; };
    const at = new Date().toISOString();
    // The address it was opened at, kept on a failure too: a pattern page
    // has it only from a link, and is tried again at it
    const opened = { url: new URL(target.url, baseUrl).href };
    if (target.sketch) return sketch(role, target, { page, answered, settle, opening, reading, probed }, found, row, at, opened);
    // Sent elsewhere: to sign in when a password field or a gate stands
    // where it landed
    const redirected = async (s) => {
      const away = elsewhere(s.url, baseUrl);
      const signin = away?.signin || s.gate || await page.locator("input[type=password]:visible").count().then((n) => n > 0, () => false);
      return { role, path: target.path, status: "redirected", landed: away?.at ?? s.path, ...(signin ? { signin: true } : {}), at };
    };
    let shot = null, parts = null;
    try {
      await opening(opened.url);
      const loadedAt = Date.now();
      await settle();
      // Still here a moment after it loaded? A session checked after the
      // first render may send it on yet
      if (target.wait !== false) {
        row.phase("watching for a redirect", "wait", `its code may send the browser on: watched ${REDIRECT_WAIT_MS / 1000} s from its load`);
        if (await movesBefore(page, loadedAt + REDIRECT_WAIT_MS)) { row.note("it moved"); await settle(); }
      }
      const s = await reading();
      if (elsewhere(s.url, baseUrl)) return await redirected(s);
      const failed = failureOf(s, answered.get(s.path), await probed());
      if (failed) return { role, path: target.path, status: "failed", reason: failed, ...opened, ...(/^Answered HTTP 5/.test(failed) || failed === DEV_ERROR ? { retry: true } : {}), at };
      if (s.gate) return { role, path: target.path, status: "gate", at };
      if (routeFor(s.path) !== target.path) return await redirected(s);
      shot = fileFor(role, target.path, "desktop");
      row.phase("taking the picture");
      await page.screenshot({ path: join(out, shot), type: "jpeg", quality: JPEG_QUALITY, animations: "disabled" });
      if (!(await hasFile(join(out, shot)))) throw new Error("The screenshot wasn't saved");
      row.phase("its parts, for Edit page");
      const elements = await recordElements(page, root);
      parts = elements ? partsFileOf(shot) : null;
      if (parts) await writeFile(join(out, parts), JSON.stringify(elements));
      const entry = {
        role, path: target.path, status: "captured", at, url: s.url, screenshot: shot, heading: s.heading || null, summary: s.text.slice(0, 180),
        profiles: { desktop: shot }, outcomes: { desktop: { status: "captured" } }, ...(parts ? { parts: { desktop: parts } } : {}),
      };
      // The routes it links to
      row.phase("its links");
      const hrefs = await page.locator("a[href]").evaluateAll((els) => els.map((a) => a.href)).catch(() => []);
      const links = new Set();
      for (const href of hrefs) {
        let u;
        try { u = new URL(href); } catch { continue; }
        if (u.origin !== new URL(baseUrl).origin) continue;
        const path = u.pathname.replace(/\/+$/, "") || "/", route = routeFor(path);
        if (route !== target.path) links.add(route);
        found(route, path);
      }
      entry.links = [...links].sort();
      // It left while its picture was taken: what it showed was the
      // moment before, so it counts as sent where it went
      if (routeFor(pathOf(page.url())) !== target.path || elsewhere(page.url(), baseUrl)) {
        await settle();
        const later = await reading();
        if (routeFor(later.path) !== target.path || elsewhere(later.url, baseUrl)) {
          await Promise.all([shot, parts].filter(Boolean).map((f) => unlink(join(out, f)).catch(() => {})));
          return later.gate ? { role, path: target.path, status: "gate", at } : await redirected(later);
        }
      }
      return entry;
    } catch (error) {
      // A page that didn't load (a timeout, a refused connection, a tab
      // closed under it) may load next time
      return { role, path: target.path, status: "failed", reason: firstLine(error), ...opened, retry: true, at };
    }
  }

  // One page sketched: a picture only when it opened at its own address
  // with nothing wrong, else the try alone, so it isn't tried again until
  // its code changes. No parts and no links are kept: a sketch is no
  // evidence of where a person can click. Its links still give a pattern
  // page of the same sketches an address
  async function sketch(role, target, { page, answered, settle, opening, reading, probed }, found, row, at, opened) {
    const by = standIn.by ? { by: standIn.by } : {}, none = (reason) => ({ role, path: target.path, status: "sketch", reason, ...opened, ...by, at });
    try {
      await opening(opened.url);
      await settle();
      const s = await reading(), away = elsewhere(s.url, baseUrl);
      if (away) return none(`Went to ${away.at} instead`);
      const failed = failureOf(s, answered.get(s.path), await probed());
      if (failed) return none(failed);
      if (s.gate) return none("Sign-in gate");
      if (routeFor(s.path) !== target.path) return none(`Went to ${s.path} instead`);
      const shot = fileFor(role, target.path, "desktop", true);
      row.phase("taking the picture");
      await page.screenshot({ path: join(out, shot), type: "jpeg", quality: JPEG_QUALITY, animations: "disabled" });
      if (!(await hasFile(join(out, shot)))) throw new Error("The screenshot wasn't saved");
      const hrefs = await page.locator("a[href]").evaluateAll((els) => els.map((a) => a.href)).catch(() => []);
      for (const href of hrefs) {
        let u;
        try { u = new URL(href); } catch { continue; }
        if (u.origin === new URL(baseUrl).origin) { const path = u.pathname.replace(/\/+$/, "") || "/"; found(routeFor(path), path); }
      }
      return { role, path: target.path, status: "sketch", at, url: s.url, screenshot: shot, heading: s.heading || null, summary: s.text.slice(0, 180), ...by };
    } catch (error) {
      return none(firstLine(error));
    }
  }

  // Someone made up, signed in, for a whole context: the app's hook, its
  // sign-in library in the browser, what either asks over the network, and,
  // where the dev server can tell the garden's requests apart, its server
  async function standFor(context, role) {
    const { hook = null, server = null, own = {}, people = {} } = standIn, fields = people[role] ?? people.member ?? {}, who = { who: role, fields };
    const { supabaseAnswer, session } = standInWrap({ as: () => who }), local = (url) => LOCAL_HOSTS.has(url.hostname);
    await context.addInitScript(`globalThis[Symbol.for("vibegarden.stand-in")] = (${standInWrap})({ as: () => (${JSON.stringify(who)}), own: ${JSON.stringify(own)} });`);
    if (server) await context.addCookies([{ name: STAND_IN_COOKIE, value: server.cookie({ as: who }), url: new URL(baseUrl).origin, httpOnly: true, sameSite: "Lax" }]);
    // Who is signed in, asked of the app's session endpoint
    await context.route((url) => local(url) && SESSION_PATHS.includes(url.pathname), async (route) => {
      if (route.request().method() !== "GET") return route.fallback();
      // The app's own answer where its server gave one for this person
      const said = server ? await route.fetch().then((r) => r.json(), () => null).catch(() => null) : null;
      return route.fulfill({ json: said?.user ? said : session(who) });
    });
    await context.route((url) => /\/(?:auth|rest)\/v1\//.test(url.pathname), async (route) => {
      const request = route.request(), headers = request.headers();
      const answer = supabaseAnswer(who, { url: request.url(), method: request.method(), body: request.postData(), accept: headers.accept ?? "" });
      if (answer && request.method() !== "OPTIONS") return route.fulfill({ status: answer.status, json: answer.body, headers: { "access-control-allow-origin": "*", "access-control-expose-headers": "*" } });
      return route.fallback(headers.apikey ? { headers: { ...headers, authorization: `Bearer ${headers.apikey}` } } : undefined);
    });
    if (!hook) return;
    const body = standInModule(hook, role, journeys, fields);
    await context.route((url) => url.pathname === hook.url && !url.search.includes("vibegarden-real"), (route) => route.fulfill({ status: 200, contentType: "text/javascript", body }));
  }

  // One journey: its own context, its sign-in, and a tab for each of its
  // pages open at once. Its sketches, if any, are a journey of their own
  // here: a context with no sign-in and the stand-in in it
  async function journey(group) {
    const [role, sketching] = group.startsWith("sketch ") ? [group.slice(7), true] : [group, false];
    const storageState = sketching ? null : sessions[role] ?? null;
    // The saved sign-in as this journey began with it, so a renewal is
    // only written over that one, never over one saved meanwhile
    const savedText = typeof storageState === "string" && !borrowed.includes(role) ? await readFile(storageState, "utf8").catch(() => null) : null;
    const context = await browser.newContext({ ...(storageState ? { storageState: await savedAt(storageState, baseUrl) } : {}), ...contextOptions(settings) });
    const idle = [], workers = new Set();
    let failure = null, allIn = true;
    const tab = async () => idle.pop() ?? (async () => { const page = await context.newPage(); return { page, answered: watchAnswers(page, baseUrl), quiet: watchQuiet(page) }; })();
    try {
      await guard(context, sketching);
      // A copy of the person's own sign-in: theirs to renew, never ours
      if (storageState && borrowed.includes(role)) await dropRenewals(context);
      // The hook's file, at any stamp Vite adds (?t=, ?v=), is answered by
      // the stand-in; the stand-in's own import of it isn't
      if (sketching) {
        await standFor(context, role);
      }
      const mine = targets.filter((t) => t.role === role && !!t.sketch === sketching);
      // A pattern page waits for an address a pictured page links to: the
      // first one a link gives
      const pending = new Map(mine.filter((t) => !t.url).map((t) => [t.path, t]));
      const queue = mine.filter((t) => t.url);
      if (!queue.length) return;
      // What the app's not-found screen looks like, once a journey, looked
      // at beside its first pages: a page waits for it only once it has
      // loaded and needs it
      const notFound = (async () => {
        await slot();
        const row = log.row(`${role} · the app's not-found screen`);
        try {
          row.phase("a new tab");
          const first = await tab();
          const probe = await notFoundProbe(first.page, baseUrl, first.quiet, row);
          idle.push(first);
          row.done(probe ? "it has one" : "it has none of its own");
          return probe;
        } finally { row.done(); freeSlot(); }
      })().catch(() => null);
      const found = (route, path) => {
        const waiting = pending.get(route);
        if (!waiting) return;
        pending.delete(route);
        queue.push({ ...waiting, url: path });
        total++;
        fill();
      };
      // A worker takes the journey's next page until there are none; as
      // many as may be open at once, started as pages come in. A worker
      // takes its first page before it waits on anything, so each one
      // started takes one off the queue
      const worker = async (id) => {
        while (queue.length && !stopped()) {
          const target = queue.shift(), queued = performance.now();
          await slot();
          let t = null, row = null;
          try {
            if (stopped()) break;
            // Said once it has its slot, before its tab is ready: a tab
            // still opening never lets a quicker page's end come first
            // A sketch brings no leaves, so its page never shows them coming
            if (!sketching) onTaking({ role, path: target.path, tab: id });
            const held = performance.now() - queued;
            row = log.row(`${role} ${target.path}${sketching ? " · sketch" : ""}`, { detail: held > 50 ? `waited ${(held / 1000).toFixed(2)} s for one of the ${most} tabs open at once` : null });
            row.phase("a new tab");
            t = await tab();
            const before = watch.blocked.length;
            const entry = await picture(role, target, t, notFound, found, row);
            // What the guard dropped of this page's: it may have been a read,
            // and the picture short of what it would have shown
            const dropped = [...new Set(watch.blocked.slice(before).filter((b) => b.page === t.page && !/^\/(?:__nextjs|_next\/|@vite|__vite)/.test(b.path)).map((b) => `${b.method} ${b.host ?? ""}${b.path}`))];
            if (dropped.length && (entry.status === "captured" || isSketch(entry))) entry.dropped = dropped.slice(0, MAX_DROPPED);
            if (entry.status !== "captured") allIn = false;
            done.push(entry);
            row.phase("onto the tree");
            onPicture(entry);
            const told = entry.reason ?? (entry.landed ? `sent to ${entry.landed}` : entry.status === "gate" ? "stopped at a sign-in" : null);
            row.done(told ?? undefined, entry.status === "failed" || (entry.status === "sketch" && entry.reason) ? "warn" : null);
            onProgress(++count, total, "pages");
          } finally {
            if (t) idle.push(t);
            row?.done();
            freeSlot();
          }
        }
      };
      function fill() {
        while (workers.size < most && queue.length && !stopped()) {
          const id = ++tabs;
          const run = worker(id).catch((error) => { failure ??= error; }).finally(() => { workers.delete(run); onTaking({ role, path: null, tab: id }); });
          workers.add(run);
        }
      }
      fill();
      while (workers.size) await Promise.race(workers);
      await notFound;
      if (failure) throw failure;
      // A sign-in the person made in a window of its own, renewed by the
      // app while its pages were pictured: saved as renewed, since a
      // refresh token is often good once. Only when every page got in, so
      // a signed-out state is never kept in place of a good one
      if (savedText && allIn && !stopped()) await keepRenewed(storageState, context, savedText, baseUrl);
    } finally {
      await context.close().catch(() => {});
    }
  }

  try {
    // A journey that fails leaves the others to finish, then stops the pass
    const failures = [];
    await Promise.all([...new Set(targets.map((t) => (t.sketch ? `sketch ${t.role}` : t.role)))].map((group) => journey(group).catch((error) => failures.push(error))));
    if (failures.length) throw failures[0];
  } finally {
    const closing = log.row("closing the browser");
    closing.phase("closing the browser");
    await browser.close().catch(() => {});
    closing.done();
  }
  return done;
}

// A saved sign-in, a file or the state itself, for the address the app is
// opened at. A file that can't be read is the browser's to refuse
async function savedAt(saved, baseUrl) {
  if (typeof saved !== "string") return stateAt(saved, baseUrl);
  try { return stateAt(JSON.parse(await readFile(saved, "utf8")), baseUrl); } catch { return saved; }
}

// The state a context holds now, written over the saved file it began with
// (savedText) when it differs (0600, whole, under a temporary name). Only
// a renewal: the file is still the one the pass began with, and every
// cookie and stored key it held is still there with a value (a sign-out
// takes them away; a renewal changes them)
async function keepRenewed(file, context, savedText, baseUrl) {
  try {
    const now = await context.storageState({ indexedDB: true });
    const before = await readFile(file, "utf8");
    if (before !== savedText) return;
    const was = stateAt(JSON.parse(before), baseUrl);
    const has = (list, name) => list?.some((e) => e.name === name && e.value);
    if (!(was.cookies ?? []).every((c) => has(now.cookies, c.name))) return;
    for (const o of was.origins ?? []) if (!(o.localStorage ?? []).every((e) => has(now.origins?.find((x) => x.origin === o.origin)?.localStorage, e.name))) return;
    const text = JSON.stringify(now, null, 2);
    if (JSON.stringify(was) === JSON.stringify(now)) return;
    const tmp = `${file}.${process.pid}.tmp`;
    await writeFile(tmp, text, { mode: 0o600 });
    await rename(tmp, file);
  } catch { /* kept as it was */ }
}

// The files an entry no longer needs once another replaced it
export async function dropShots(out, before, after) {
  const keep = new Set(shotsOf(after));
  for (const shot of shotsOf(before)) if (!keep.has(shot) && /^shots\/(?:live|sketch)-/.test(shot)) await unlink(join(out, shot)).catch(() => {});
}

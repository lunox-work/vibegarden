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
import { mkdir, readFile, readdir, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { contextOptions, launchBrowser } from "./browser.mjs";
import { DEV_ERROR, NOT_FOUND_SHOWN, OTHER_DOOR, SESSION_WAIT_MS, STOPPED, asksSignin, errorPageItself, failureOf, look, notFoundProbe, shownAnywhere, snapshot, stillWaiting, stoppedOn, watchAnswers, watchQuiet } from "./screen.mjs";
import { routeResolver } from "./graph.mjs";
import { recordElements } from "./elements.mjs";
import { dropRenewals, guardOf, guardWrites } from "./guard.mjs";
import { isDemo } from "./demo/account.mjs";
import { moveInside, openDemo, orderOf, refusalsTo, rememberedOf, serverFunction, waysOf } from "./demo/open.mjs";
import { NO_LAST_WAYS, probeWays } from "./signin-ways.mjs";
import { roleLabel } from "./journeys.mjs";
import { everyView, linkViews, pageNodes, pagesOf } from "./pages.mjs";
import { stateAt } from "./signin.mjs";
import { DUE_MS, copyEnds } from "./no-refresh.mjs";
import { holdSessionStorage } from "./session-storage.mjs";
const DUE_WAIT_MS = 30_000;
import { DOOR_PAGE, ERROR_PAGE, SIGNIN_PATH, elsewhere } from "./signin-words.mjs";
import { sameUnderLocale } from "./locale.mjs";
import { firstLine, hasFile, shortHash, timeOf, writeWhole } from "./util.mjs";
import { NO_LOG } from "./work-log.mjs";
import { appPath, goSlashed, inPage, pageHref } from "./app-base.mjs";
import { notAPage } from "./routes/paths.mjs";

export const PICTURES_FILE = "pictures.json";
// user: the journey's user (Member), where one journey is pictured by itself
export const PICTURES_STAGE = (done, total, user = null) => `Taking pictures of ${user ? `${user}’s` : "the"} pages… ${done} of ${total}`;
// A big app is pictured in parts: at most this many pages a journey a pass,
// the rest on the next change or restart
const MAX_PICTURES = 60;
// Pages open at once across a pass, every journey's tabs together: every
// tree, and every branch of it, grows at once, and the dev server is never
// asked for more than this
const PAGES_AT_ONCE = 4;
// The most requests kept from saving that a picture names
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
const partsFileOf = (shot) => shot.replace(/\.(?:png|jpe?g)$/i, "") + ".parts.json";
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
  const copy = linkViews(structuredClone(graph));
  for (const page of everyView(copy)) {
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

// One write of a file at a time in this process, in the order asked for, so
// the last one asked for is the one left
const picturesWriting = new Map();
export function writePictures(out, pictures) {
  const file = join(out, PICTURES_FILE);
  const pages = [...pictures.values()].sort((a, b) => a.role.localeCompare(b.role) || a.path.localeCompare(b.path));
  // Written after each picture, so kept small: no indentation
  const text = `${JSON.stringify({ version: 1, pages })}\n`;
  const write = (picturesWriting.get(file) ?? Promise.resolve()).catch(() => {}).then(async () => {
    await mkdir(out, { recursive: true });
    await writeWhole(file, text);
  });
  picturesWriting.set(file, write);
  write.catch(() => {}).finally(() => { if (picturesWriting.get(file) === write) picturesWriting.delete(file); });
  return write;
}

const changedAt = (page) => Math.max(timeOf(page.lastChange?.at), timeOf(page.behind?.at));

// A picture that failed for what may pass (the browser couldn't load the
// page, or the app answered HTTP 5xx: a dev server restarting, Vite
// optimising its dependencies on a first visit) is tried again by itself,
// a pass at a time, up to RETRY_TRIES in all; the page falls to the ground
// only after that, for the person's Try again
export const RETRY_TRIES = 3;
export const retryable = (p) => p?.status === "failed" && p.retry === true && (p.tries ?? 1) < RETRY_TRIES;
// A page or a sketch that got no answer at all: the browser couldn't reach
// the app (it had stopped, or was restarting). Nothing was tried on the page,
// so it says nothing of the page or of a demo login, is never counted as a
// try, and is wanted again. Read off the browser's own words, so one kept by
// an earlier run is known too
const NO_ANSWER = /\bnet::ERR_(?:CONNECTION_\w+|EMPTY_RESPONSE|SOCKET_NOT_CONNECTED|ADDRESS_UNREACHABLE|NETWORK_CHANGED|INTERNET_DISCONNECTED)\b|\bNS_ERROR_(?:CONNECTION_REFUSED|NET_RESET|NET_INTERRUPT)\b|\bECONNREFUSED\b|\bECONNRESET\b|Could not connect to (?:the )?server/;
export const noAnswer = (p) => (p?.status === "failed" || isSketch(p)) && !p.screenshot && NO_ANSWER.test(p.reason ?? "");

// The pages to picture now: per journey, Home first (every way to a page
// starts there), then the most recently changed, each with the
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
// taken: pictureKeys a pass since the last change took already, wanted
// after the rest, so an app with more pages than a pass takes is pictured
// whole pass by pass
export function wantedPictures(graph, pictures, { roles = ["guest"], max = MAX_PICTURES, again = null, sessionAt = {}, shared = null, addresses = null, guesses = null, tried = null, taken = null } = {}) {
  if (!graph) return [];
  const all = [];
  // An address for a pattern page: where a picture of it was taken, its
  // own journey's first, then any journey's; then the person's own
  // browsing; then where one failed, which may be a record since removed
  const capturedUrl = new Map(), anyUrl = new Map();
  for (const p of pictures.values()) {
    if (!p?.url) continue;
    if (p.status === "captured" && !capturedUrl.has(p.path)) capturedUrl.set(p.path, p.url);
    // Never a made-up record's: no real browser is sent to it
    if (!p.samples && !isDemo(p.url) && !anyUrl.has(p.path)) anyUrl.set(p.path, p.url);
  }
  // An address read back to the app's own path, under its base (F8)
  const pathOf = (url) => (url ? appPath(url, graph.base) : null);
  for (const role of roles) {
    const targets = [], later = [];
    const soonness = (page) => (page.path === "/" ? Infinity : changedAt(page));
    // A page the browser saw sent away from is looked at again, as any
    // other: what it saw then may have changed
    for (const page of pageNodes(graph).map((n) => n.views[role]).filter((v) => v && (!v.not || v.not.by === "browser")).sort((a, b) => (soonness(a) === soonness(b) ? 0 : soonness(b) - soonness(a)))) {
      const picture = pictures.get(pictureKey(role, page.path));
      const seen = timeOf(picture?.at);
      // A picture kept before links were, pictured again once for them
      const linksKept = picture?.status !== "captured" || Array.isArray(picture.links);
      const signedInSince = role !== "guest" && notInWith(picture) && (sessionAt[role] ?? 0) > seen;
      const own = !seen || seen < changedAt(page) || !linksKept || retryable(picture) || signedInSince || again?.has(pictureKey(role, page.path));
      const forShared = !own && seen < timeOf(shared?.get(page.path)?.at);
      if (!own && !forShared) continue;
      const url = !page.path.includes(":") ? page.path
        : pathOf(picture?.status === "captured" ? picture.url : null) ?? pathOf(capturedUrl.get(page.path)) ?? addresses?.get(page.path)
          ?? pathOf(picture?.url ?? page.evidence?.find((e) => e.kind === "browser" && e.url)?.url ?? anyUrl.get(page.path)) ?? null;
      const guess = url ? null : guesses?.get(page.path)?.find((g) => !tried?.get(pictureKey(role, page.path))?.has(g)) ?? null;
      (own ? targets : later).push({ role, path: page.path, url: url ?? guess, label: page.label, ...(guess ? { guess: true } : {}) });
    }
    const fresh = (t) => Number(!!taken?.has(pictureKey(t.role, t.path)));
    all.push(...[...targets.sort((a, b) => fresh(a) - fresh(b)), ...later].slice(0, max));
  }
  return all;
}

// The pages to sketch now: each page of an account journey that needs a
// sign-in (needsSignin), with no sketch yet or one older than its code, at
// most max a journey. A pattern page is opened at the address a picture of
// it in any journey was taken at, else at the first a sketch links to.
// by: what they are made with now (src/stand-in-plan.mjs): one made before
// the app's server could be answered for, or otherwise, is made again.
// Never a state of a user (Owner), which isn't pictured. A sketch that got
// no answer from the app (noAnswer) counts as none
export function wantedSketches(graph, pictures, { max = MAX_PICTURES, by = null } = {}) {
  if (!graph) return [];
  const all = [];
  for (const role of graph.roles ?? []) {
    if (role.kind === "context" || role.name === "guest" || !(needsSignin(role) || role.signin === "demo")) continue;
    // Pictured from the app's copy: wantedCopies
    if (role.demo?.copy && role.demo.state === "ready") continue;
    // One no demo login gets into (role.demo "stuck") is asked nothing new:
    // a page that comes to have an address is left, and only a page whose
    // code changed since it was tried is tried again. A sign-in ends it
    const stuck = role.demo?.state === "stuck";
    all.push(...sketchTargets(graph, pictures, role, (page, sketch) => {
      // Never answered (the app had stopped): not tried yet
      if (noAnswer(sketch)) sketch = null;
      if (stuck && !sketch) return false;
      return !(sketch?.copy && sketch.screenshot) && (page.status !== "observed" || role.signin === "demo") && !(sketch && timeOf(sketch.at) >= changedAt(page) && (!by || sketch.by === by));
    }).slice(0, max));
  }
  return all;
}
// The same, of the journeys the person asked a demo login for (demos) where
// only a copy of the app opens them (src/demo/copy.mjs): every page, each
// again once its code changes. more: those asked for where the browser's
// answers open some pages and only the copy the rest: the rest alone. rows:
// the copy has sample rows now, so one pictured before it had (neither samples
// nor bare) is taken again, once
export function wantedCopies(graph, pictures, demos, { more = new Set(), max = MAX_PICTURES, rows = false } = {}) {
  const older = (sketch) => rows && !!sketch?.screenshot && !sketch.samples && !sketch.bare;
  const stale = (page, sketch) => !!sketch?.copy && !!sketch.screenshot && (timeOf(sketch.at) < changedAt(page) || older(sketch));
  return (graph?.roles ?? []).filter((r) => demos.has(r.name)).flatMap((role) => {
    const whole = role.demo?.state === "making" || (role.demo?.copy && role.demo.state === "ready");
    if (!whole && !(role.demo?.state === "ready" && more.has(role.name))) return [];
    return sketchTargets(graph, pictures, role, (page, sketch) => whole ? !sketch?.copy || timeOf(sketch.at) < changedAt(page) || older(sketch) : stale(page, sketch) || (!!sketch && serverKept(sketch))).slice(0, max);
  });
}
function sketchTargets(graph, pictures, role, wants) {
  const targets = [];
  for (const page of pagesOf(graph, role.name)) {
    const sketch = pictures.get(sketchKey(role.name, page.path));
    if (!wants(page, sketch)) continue;
    const known = knownUrl(pictures, page.path, sketch);
    targets.push({ role: role.name, path: page.path, url: page.path.includes(":") ? (known ? appPath(known, graph.base) : null) : page.path, label: page.label, sketch: true });
  }
  // The pages a visitor can't open first (stopped at sign-in, or not on
  // Visitor's tree at all): what a sketch is for. Then the rest, in tree
  // order. One with no address yet last: it can't be opened, so it never
  // takes the place of one that can (max, and the garden's pictureLimit)
  for (const t of targets) t.kept = !visitorSaw(pictures, t.path) && !DOOR_PAGE.test(t.path);
  return targets.sort((a, b) => Number(!!b.url) - Number(!!a.url) || Number(b.kept) - Number(a.kept));
}

// The pictures onto a fresh graph: each page's status and picture, then the
// links between pictured pages as edges, and how each page is reached
// demos: the journeys the person chose a demo login for; copies: whether a
// copy of the app may be run for one; more: those they asked one for;
// stopped: those whose demo login they stopped using; inside: the garden
// inside the app's dev server could try where this one couldn't; limit:
// the pages a journey sketches at most; settled: Visitor's pictures are
// done; halted: the journeys whose lane stopped, with why (demoOf);
// likeVisitor: once Visitor's pictures are done, the users that come only
// from a name in the code (likeVisitorOf)
export function applyPictures(graph, pictures, { saved = null, borrowed = null, due = null, demos = null, copies = false, more = null, stopped = null, inside = false, likeVisitor = null, limit = null, settled = false, halted = null } = {}) {
  if (!graph) return graph;
  signinOf(graph, pictures, saved, borrowed, due);
  likeVisitorOf(graph, pictures, likeVisitor);
  demoOf(graph, pictures, demos, copies, more, stopped, inside, { limit, settled, halted });
  if (!pictures?.size) { sketchesOf(graph, pictures); return graph; }
  for (const page of everyView(graph)) {
    const p = shownAs(graph, pictures, page);
    if (!p) continue;
    // A journey's view holds its picture alone; where the code has the page
    // is the page's own (src/pages.mjs)
    if (Object.hasOwn(page, "evidence")) delete page.evidence;
    // A signed-in user's page still waiting when its picture was taken, or
    // taken once the app asked to renew the session: what the browser saw
    // was a wait, or the app making up its mind, not the page
    if (p.status === "captured" && p.role !== "guest" && (p.waiting || p.renewal || p.expired)) { Object.assign(page, { status: "source-only", reason: p.renewal || p.expired ? "Its sign-in ran out" : "Was still loading" }); continue; }
    if (p.status === "captured" || isSketch(p)) {
      if (!p.screenshot) { Object.assign(page, { status: p.away || p.landed ? "blocked" : "source-only", reason: p.reason ?? null }); continue; }
      // parts: the files its parts are in, per size; elements, parts an
      // older pictures.json kept inside that couldn't move out
      const { url, screenshot, summary, profiles, outcomes, parts, elements, at } = p;
      Object.assign(page, { status: "observed", reason: null, evidence: [{ kind: "browser", url, screenshot, summary, ...(profiles ? { profiles } : {}), ...(outcomes ? { outcomes } : {}), ...(parts ? { parts } : {}), ...(elements ? { elements } : {}), at, live: true, ...(isSketch(p) ? { demo: true, ...(p.way === "server" ? { appData: true } : {}), ...(p.samples ? { samples: true } : {}) } : {}) }] });
      // The heading the picture showed is kept beside the page's name
      // (page.heading), which stays the one the code gave it: a name never
      // changes under the person as pictures come in, and a long heading or
      // an empty list's message names no page. anywhere: an address that
      // doesn't exist showed the same heading (shownAnywhere in screen.mjs),
      // so it says nothing of this page
      if (p.heading && !p.anywhere) page.heading = p.heading;
    } else if (p.status === "gate") Object.assign(page, { status: "blocked", reason: "Sign-in gate" });
    else if (p.status === "redirected") Object.assign(page, { status: "blocked", reason: `Went to ${p.landed} instead` });
    else Object.assign(page, { status: "source-only", reason: p.reason ?? null });
  }
  if (!graph.baseUrl) {
    const url = [...pictures.values()].find((p) => p.status === "captured" && p.url)?.url;
    if (url) graph.baseUrl = new URL(url).origin;
  }
  theirsOf(graph, pictures);
  reachOf(graph, pictures);
  brokenOf(graph, pictures);
  sketchesOf(graph, pictures);
  return graph;
}

// What a page is drawn from: its journey's real picture, or, in a journey
// shown with its demo login, what that opened
const shownAs = (graph, pictures, page) => {
  const demo = graph.roles?.find((r) => r.name === page.role)?.signin === "demo";
  return pictures?.get((demo ? sketchKey : pictureKey)(page.role, page.path)) ?? null;
};

// A page that came up broken or empty in a copy of the app with sample rows
// (src/demo/database.mjs): one of them may be why, so it is opened again in
// a copy with its lists empty
export const brokeOnRows = (p) => !!p?.copy && !p.bare && !p.screenshot && (p.reason === DEV_ERROR || /^(?:Answered HTTP 5|Showed an error of its own|Showed a blank page)/.test(p.reason ?? ""));

// How each signed-in user's demo login is doing, as role.demo, while the
// journey has no sign-in of its own that gets in: { state, opened, of, why }.
// "ready": it opened a page a visitor can't, so it may be offered; "stuck":
// it was tried on them and opened none, and why says where it was sent;
// "trying": not known yet; "copy": the app's server kept it out, and it can
// be tried on a copy of the app once the person asks (src/demo/copy.mjs);
// "making": they asked, and that is under way; "none": once Visitor's
// pictures are done, there is no page it could be tried on, and why says
// so: no page of theirs has an address to open yet, or every one left is
// past the journey's page limit. It is worked out again on every build, so
// a page that comes to have an address is tried. A ready one may have pages
// it couldn't open that a copy might: more, how many, and opening, once the
// person has asked for one. appData: the app's own server answered for some,
// so what its database holds may show in them; samples: some have sample
// rows in their lists. A ready one is on: role.signin
// is then "demo", and the pages are drawn from what it opened. The person
// chose it (demos), or it is on by default (auto), unless they stopped
// using it (stopped). demos left out: no demo login here (no browser, or
// turned off).
// Spec: docs/specs/2026-12-17-demo-login-design.md
const DEMO_STATE = "Demo login", DIDNT_MOVE = "Didn’t move to this page";
// A page the demo login couldn't open in the garden's browser and a copy of
// the app might, whose server would take it: not one this user was sent
// from to another page of the app, which is the app's own no
const serverKept = (p) => !p.screenshot && !p.copy && !(p.landed && !SIGNIN_PATH.test(p.landed)) && p.reason !== DIDNT_MOVE;

// The address a page is opened at for a sketch: where its sketch was made,
// else where any journey's picture or sketch of it was
const knownUrl = (pictures, path, sketch = null) => sketch?.url ?? [...pictures.values()].find((p) => p.path === path && p.url && (p.status === "captured" || isSketch(p)))?.url ?? null;
export const NO_ADDRESS = "no page of theirs has an address to open yet", PAST_LIMIT = "the pages left are past the journey's page limit", ALL_VISITORS = "a visitor opens every page of theirs";

// inside: a stuck one is marked init, where the garden inside the app's
// dev server (vibegarden init) could try what this garden can't. limit:
// how many pages a journey sketches at most (pictureLimit in
// src/garden.mjs), so one past it is never tried; settled: Visitor's
// pictures are done, so no address is still to come from them. halted:
// journey → why, those whose lane stopped (after a few failures, or too
// long), whose pages nothing tries again until the person asks: neither a
// demo login nor its copy will run there, so it is "stuck", never "trying"
// or "making"
// The pages of a journey shown with a demo login that are another user's:
// it was let in and sent on from them (a dietitian from /patient/plan to
// /dietitian), not to sign in or to finish signing up, and another signed-in
// user opened them. No sign-in as this one would. (role, path) → whether
function anothersIn(pictures) {
  const by = new Map();
  for (const p of pictures?.values() ?? []) if (p.role !== "guest" && (p.status === "captured" || (isSketch(p) && p.screenshot))) by.set(p.path, (by.get(p.path) ?? new Set()).add(p.role));
  return (role, path) => {
    const p = pictures?.get(sketchKey(role, path));
    return !!p?.landed && !p.screenshot && !SIGNIN_PATH.test(p.landed) && !STEP.test(p.landed) && [...by.get(path) ?? []].some((r) => r !== role);
  };
}
export function demoOf(graph, pictures, demos = null, copies = false, asked = null, stopped = null, inside = false, { limit = null, settled = false, halted = null } = {}) {
  const anothers = anothersIn(pictures);
  for (const role of graph.roles ?? []) {
    delete role.demo;
    delete role.ranOut;
    if (!demos) continue;
    if (role.kind === "context" || role.name === "guest" || !needsSignin(role)) continue;
    // The pages it is judged by: those a visitor can't open. One a visitor's
    // browser couldn't load and will try again (retryable) is not known to
    // be one yet: a demo login that opened it may have opened what anyone
    // can, so it waits for Visitor's next try and says nothing meanwhile
    const pages = pagesOf(graph, role.name).filter((n) => !DOOR_PAGE.test(n.path) && !visitorSaw(pictures, n.path) && !retryable(pictures?.get(pictureKey("guest", n.path))));
    // A sketch the app never answered (noAnswer: it had stopped) is no try
    const triedAt = (n) => { const p = pictures?.get(sketchKey(role.name, n.path)); return p && !noAnswer(p) ? p : null; };
    const tried = pages.map(triedAt).filter(Boolean), opened = tried.filter((p) => p.screenshot).length;
    // A page past the journey's page limit is never tried: the sketches it
    // has hold every place (capped in src/garden.mjs)
    const had = new Set([...(pictures?.values() ?? [])].filter((p) => isSketch(p) && p.role === role.name).map((p) => p.path));
    const room = (n) => limit == null || had.has(n.path) || had.size < limit;
    // Every page with an address of its own tried, and none opened
    const left = pages.some((n) => !n.path.includes(":") && !triedAt(n) && room(n));
    // Nothing tried, and nothing it could be: no page left with an address,
    // or with room, and none waiting for Visitor's next try
    const addressed = (n) => !n.path.includes(":") || !!(pictures && knownUrl(pictures, n.path, pictures.get(sketchKey(role.name, n.path))));
    const untried = pages.filter((n) => !triedAt(n) && addressed(n));
    const none = settled && !tried.length && !untried.some(room) && !pagesOf(graph, role.name).some((n) => retryable(pictures?.get(pictureKey("guest", n.path))));
    const copied = tried.some((p) => p.copy), can = copies && !copied;
    const state = opened ? "ready" : none ? "none" : halted?.has(role.name) ? "stuck" : !tried.length || left ? "trying" : !can ? "stuck" : demos.has(role.name) ? "making" : "copy";
    // Where most were sent, said once; else why its lane stopped
    const sent = tried.map((p) => p.reason).filter(Boolean), often = [...new Set(sent)].sort((a, b) => sent.filter((x) => x === b).length - sent.filter((x) => x === a).length || (a < b ? -1 : 1))[0] ?? halted?.get(role.name) ?? undefined;
    // Opened from a copy alone; or here, with some left that a copy may open
    const here = tried.some((p) => p.screenshot && !p.copy), more = state === "ready" && here && copies && !left ? tried.filter(serverKept).length : 0;
    const auto = state === "ready" && !demos.has(role.name) && !stopped?.has(role.name);
    role.demo = { state, opened, of: pages.filter((n) => !anothers(role.name, n.path)).length, ...(tried.some((p) => p.screenshot && p.way === "server") ? { appData: true } : {}), ...(tried.some((p) => p.screenshot && p.samples) ? { samples: true } : {}), ...(copied && !here ? { copy: true } : {}), ...(more ? { more, ...(asked?.has(role.name) && demos.has(role.name) ? { opening: true } : {}) } : {}), ...(state === "stuck" && often ? { why: often } : {}), ...(state === "none" ? { why: !pages.length ? ALL_VISITORS : untried.length ? PAST_LIMIT : NO_ADDRESS } : {}), ...(state === "stuck" && inside ? { init: true } : {}), ...(auto ? { auto } : {}) };
    // A sign-in that ran out (the garden never renews one) is stood in for
    // the same way, and said: ranOut. A fresh one takes its place
    if (state === "ready" && (demos.has(role.name) || auto)) Object.assign(role, { signin: "demo", state: DEMO_STATE, label: roleLabel({ ...role, label: DEMO_STATE }), ...(role.signin === "out" ? { ranOut: true } : {}) });
  }
}

// Each pending page of a journey that needs a sign-in, with its sketch:
// page.sketch, { screenshot, at, heading }, with the address it was made at
// (url) where the path is a pattern. The page keeps its status and
// reason: a sketch is a guess, never what the browser saw. A journey whose
// sign-in gets in shows no sketch: its pages are pictured for real
function sketchesOf(graph, pictures) {
  const waiting = new Set((graph.roles ?? []).filter(needsSignin).map((r) => r.name));
  for (const page of everyView(graph)) {
    const s = waiting.has(page.role) && page.status !== "observed" ? pictures?.get(sketchKey(page.role, page.path)) : null;
    if (s?.screenshot) page.sketch = { screenshot: s.screenshot, at: s.at, heading: s.heading ?? null, ...(s.way === "server" ? { appData: true } : {}), ...(s.samples ? { samples: true } : {}), ...(page.path.includes(":") && s.url ? { url: s.url } : {}) };
    else delete page.sketch;
  }
}

// What a picture kept of a page stopped at sign-in: a gate, or sent to one
// A visitor shown the app's not-found page at a page the code declares: a
// guard that draws it in place of the page (`if (!user) return <NotFound />`)
// keeps it for those signed in. Like sentHome, a reason to look and no
// proof: a sign-in judged by it must show the page itself, not that screen
// again (opensWith in src/signin.mjs). Whether the code declares the page
// is the caller's to say; a pattern page and a way in never
export const shownNotFound = (p) => p?.role === "guest" && p.status === "failed" && p.reason === NOT_FOUND_SHOWN && !!p.screen && !/[:*[]/.test(p.path ?? "") && !DOOR_PAGE.test(p.path ?? "") && !ERROR_PAGE.test(p.path ?? "");
export const stoppedAtSignin = (p) => p?.status === "gate" || (p?.status === "redirected" && (!!p.signin || SIGNIN_PATH.test(p.landed ?? "")));
// A visitor sent home: a page that sent them up to Home or to a page above
// it (/dashboard to /, /app/settings to /app), where nothing asks them to
// sign in. `if (!user) router.push("/")` is how many apps keep a page for
// those signed in. It is not proof of a gate (a page may send everyone up),
// so it is only a reason to look: a sign-in judged by it must open the page
// itself and show something the visitor, sent up, was not shown
// (opensWith in src/signin.mjs). Never from a way in, nor one sent to
// another place than above it (/old to /new)
export const sentHome = (p) => {
  if (p?.role !== "guest" || p.status !== "redirected" || !p.landed || stoppedAtSignin(p) || DOOR_PAGE.test(p.path ?? "") || ERROR_PAGE.test(p.path ?? "")) return false;
  const up = (p.path ?? "").replace(/\/+$/, "");
  return up !== "" && up.startsWith(`${p.landed.replace(/\/+$/, "")}/`) && up !== p.landed;
};
// A signed-in user's picture that says its sign-in didn't get in there:
// stopped at sign-in, only a wait, or taken after the app asked to renew
// the session (renewal) or once a copy with no refresh token was due
// (expired). Taken again once a newer sign-in is saved
export const notInWith = (p) => stoppedAtSignin(p) || (p?.status === "captured" && (!!p.waiting || !!p.renewal || !!p.expired));

// Whether each signed-in user's journey has a sign-in that gets in, as
// role.signin: "none", no sign-in is saved for it; "out", a saved one no
// longer gets in (a page it opened before is stopped at sign-in now, or it
// was stopped somewhere and opened nothing a visitor couldn't); else "ok".
// The viewer strings tape round a journey that needs one, and no page of
// it falls for want of it (brokenOf). Visitor has no sign-in to have, and a
// state of a user (Owner) isn't pictured, so neither says. saved: the names
// with a saved sign-in; left out, a journey with any picture had one.
// borrowed: those whose sign-in is a copy of the person's own browser's
// (role.borrowed, which the viewer says once, with a way out). due: those
// of them whose copy ran out (ranOutAt in src/no-refresh.mjs): out from
// then on, role.due, whatever was pictured before or is being taken again
// (F7). Pictures that were taken while it held stay as they are.
// Spec: docs/specs/2026-12-13-sign-in-tape-design.md
export function signinOf(graph, pictures, saved = null, borrowed = null, due = null) {
  // A sketch says nothing about a sign-in: it was taken without one
  const all = [...(pictures?.values() ?? [])].filter((p) => !isSketch(p));
  const visitors = new Set(pagesOf(graph, "guest").map((n) => n.path));
  for (const role of graph.roles ?? []) {
    if (role.kind === "context" || role.name === "guest") continue;
    const mine = all.filter((p) => p.role === role.name);
    if (!(saved ? saved.has(role.name) : mine.length > 0)) { role.signin = "none"; continue; }
    if (borrowed?.has(role.name)) role.borrowed = true;
    if (role.borrowed && due?.has(role.name)) { Object.assign(role, { signin: "out", due: true }); continue; }
    const stopped = mine.filter(stoppedAtSignin);
    // A page a visitor's browser was kept out of, or that no visitor has,
    // that showed more than a wait (a spinner says nothing of who is in)
    const gotIn = mine.some((p) => p.status === "captured" && !p.waiting && (!visitors.has(p.path) || (pictures.has(pictureKey("guest", p.path)) && pictures.get(pictureKey("guest", p.path)).status !== "captured")));
    // Stopped, or only ever shown a wait: it doesn't get in. Nor does one
    // whose app asked to renew the session, which its browser drops: what it
    // showed meanwhile is the app still making up its mind (renewal); nor
    // one taken once its copy was due (expired)
    const waited = !gotIn && mine.some((p) => p.status === "captured" && p.waiting);
    role.signin = (stopped.length && (stopped.some((p) => p.opened) || !gotIn)) || waited || mine.some((p) => p.renewal || p.expired) ? "out" : "ok";
  }
}
// The users no page asks a sign-in of yet, as role.signin "visitor": each of
// loose, the signed-in users with no sign-in that come only from a name in
// the code (a sign-in library, a sign-in page among the routes, an area),
// given once Visitor's pictures are done. Only while no visitor was stopped
// at a sign-in or asked for one anywhere, and Visitor's pictures of every
// page of the journey with an address of its own are final: an area's
// account (/admin), whose pages a visitor never opens, stays as it is. Its
// pages stay as the code has them: nothing is drawn as opened by it. A page
// that stops a visitor later brings its sign-in back, at the next build.
// Spec: docs/specs/2026-12-20-no-false-signin-design.md
export const LIKE_VISITOR = "Same as Visitor";
export function likeVisitorOf(graph, pictures, loose = null) {
  if (!loose?.size) return;
  for (const role of graph.roles ?? []) {
    if (role.kind === "context" || role.name === "guest" || !loose.has(role.name) || role.signin !== "none") continue;
    if (!noneAsked(pictures, pagesOf(graph, role.name).map((n) => n.path))) continue;
    Object.assign(role, { signin: "visitor", state: LIKE_VISITOR, label: roleLabel({ ...role, label: LIKE_VISITOR }) });
  }
}
// Whether Visitor's pictures say no page asks for a sign-in: some were
// taken, none was stopped at one or asked for one, and each of paths with
// an address of its own, a way in aside, has one that is final
export function noneAsked(pictures, paths) {
  const visitors = [...(pictures?.values() ?? [])].filter((p) => p.role === "guest" && !isSketch(p));
  if (!visitors.length || visitors.some((p) => stoppedAtSignin(p) || visitorAsked(p) || sentHome(p) || (shownNotFound(p) && paths.includes(p.path)))) return false;
  const final = (path) => { const p = pictures.get(pictureKey("guest", path)); return !!p && !retryable(p) && !noAnswer(p); };
  return paths.every((path) => /[:*[]/.test(path) || DOOR_PAGE.test(path) || final(path));
}
// A journey that needs a sign-in before the garden can look at its pages
// The user who runs things, for an app whose pages say there is one and
// whose addresses name none: a demo login opened pages as a signed-in user,
// and was turned away from others, not to sign in or to finish signing up.
// boss: what the code calls them (bossOf in src/demo/account.mjs). Once
// pictured they stay while those pages do. Returns a journey's name or null
export function bossWanted(graph, pictures, boss = null) {
  const accounts = (graph.roles ?? []).filter((r) => r.kind === "account" && r.name !== "guest").map((r) => r.name);
  if (!accounts.length || accounts.includes("admin") || (boss && accounts.includes(boss))) return null;
  const all = [...pictures.values()].filter((p) => isSketch(p) && accounts.includes(p.role)), opened = new Set([...all.filter((p) => p.screenshot), ...[...pictures.values()].filter((p) => accounts.includes(p.role) && p.status === "captured")].map((p) => p.path));
  // Not known until each user the code tells apart has been to it: it may
  // be another's (a recruiter's, where a client is turned away)
  const everyone = (path) => everyView(graph).every((n) => n.path !== path || !accounts.includes(n.role) || pictures.has(sketchKey(n.role, path)) || pictures.has(pictureKey(n.role, path)));
  const door = (path) => SIGNIN_PATH.test(path) || OTHER_DOOR.test(path);
  // Turned away from it, or shown nothing at all, as a page hidden from
  // them may be; and no other user opened it
  const shut = (p) => (p.away || p.empty) && !door(p.path) && !(p.landed && (door(p.landed) || STEP.test(p.landed))) && !opened.has(p.path) && !visitorSaw(pictures, p.path) && everyone(p.path) && pageNodes(graph).some((n) => n.path === p.path);
  if (!opened.size || !all.some(shut)) return null;
  return boss ?? [...pictures.values()].find((p) => isSketch(p) && !accounts.includes(p.role))?.role ?? null;
}
export const needsSignin = (role) => role?.signin === "none" || role?.signin === "out";

// Whether a visitor's browser opened a page and saw more there than a way
// to sign in
export const visitorSaw = (pictures, path) => { const p = pictures?.get(pictureKey("guest", path)); return p?.status === "captured" && !visitorAsked(p) && !p.waiting; };
// A visitor's picture that asked for a sign-in in the page's place (asks),
// at an address that isn't itself a way in (DOOR_PAGE): a picture taken
// before /sign-in-2 was known for a sign-in page still says asks, and is
// the page itself. Spec: docs/specs/2026-12-20-no-false-signin-design.md
export const visitorAsked = (p) => p?.role === "guest" && !!p.asks && !DOOR_PAGE.test(p.path ?? "");
// The pages that showed a visitor the same sign-in form as the page just
// pictured, at addresses of their own: the app's door, which stands in front
// of them all. Keys of the pictures (pictureKey), none while there is one
export function doors(pictures, entry) {
  // A sign-in page showing its own form is the page itself (visitorAsked)
  if (!visitorAsked(entry)) return [];
  const same = [...pictures.values()].filter((p) => visitorAsked(p) && p.screen === entry.screen).map((p) => p.path);
  // Home may be where the app's sign-in is: it stays a page a visitor saw
  return same.length > 1 ? same.filter((path) => path !== "/").map((path) => pictureKey("guest", path)) : [];
}
// The pages a visitor was stopped at
// A visitor's pictures stopped or sent on before the screen they were
// shown was kept, which a sign-in is judged by (borrowAim): taken again
// once, when the garden next grows. Keys of the pictures
export const keyless = (pictures) => [...pictures].filter(([, p]) => p.role === "guest" && ["gate", "redirected"].includes(p.status) && !p.screen).map(([key]) => key);
export const keptFrom = (pictures) => [...(pictures?.values() ?? [])].filter((p) => p.role === "guest" && stoppedAtSignin(p) && !/[:*[]/.test(p.path) && !DOOR_PAGE.test(p.path)).map((p) => p.path).sort();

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
// address to open. seen: the screen a visitor was shown at each of them,
// where the pictures kept it ({ [path]: key }): one a sign-in shows too
// opened nothing (opensWith in src/signin.mjs).
// A visitor sent to a page that itself asks to sign in (/dashboard to
// /401, which says "please log in") was stopped too, though the words
// where it landed only said so by the wider rule (stoppedOn): it is one of
// the pages, and kept. A page named for an error (/401, /unauthorized)
// asks everyone, signed in or not, so it judges nothing a sign-in holds:
// it comes last, after every page a visitor was stopped at or sent from.
// Spec: docs/specs/2026-12-14-fewer-clicks-design.md,
// docs/specs/2026-12-18-sign-in-that-holds-design.md (F6)
export { ERROR_PAGE };
export function borrowAim(graph, pictures, who = null) {
  const accounts = (graph?.roles ?? []).filter((r) => r.kind !== "context" && r.name !== "guest");
  const first = accounts[0], role = who ? accounts.find((r) => r.name === who) : first;
  if (!role || !(needsSignin(role) || role.signin === "demo" || role.borrowed)) return null;
  const deep = (path) => path.split("/").filter(Boolean).length;
  const byDepth = (a, b) => deep(a) - deep(b) || (a < b ? -1 : 1);
  // A file that is no page (a service worker's script) judges nothing,
  // even from pictures kept before the scan knew it (F8)
  const open = (path) => !/[:*[]/.test(path) && !DOOR_PAGE.test(path) && !notAPage(path);
  const all = [...(pictures?.values() ?? [])];
  // Sent to a page whose own picture asks a visitor to sign in
  const sentToStop = (p) => p.role === "guest" && p.status === "redirected" && !!p.landed && !stoppedAtSignin(p) && open(p.path) && stoppedAtSignin(pictures?.get(pictureKey("guest", p.landed)));
  const sent = all.filter(sentToStop).map((p) => p.path);
  // Pages a visitor was sent home from judge a sign-in after those a visitor
  // was stopped at (a way to tell a signed-in browser, never proof of one)
  const home = all.filter((p) => sentHome(p) && open(p.path)).map((p) => p.path);
  // The same where the app draws its not-found page in a declared page's
  // place: the visitor's screen is kept, so a sign-in that shows that again
  // opened nothing
  const declared = new Set(pageNodes(graph).filter((n) => n.evidence?.some((e) => e.kind === "source")).map((n) => n.path));
  const hidden = all.filter((p) => shownNotFound(p) && open(p.path) && declared.has(p.path)).map((p) => p.path);
  let paths;
  if (role === first) {
    paths = [...all.filter((p) => p.role === "guest" && stoppedAtSignin(p) && open(p.path)).map((p) => p.path), ...sent].sort((a, b) => ERROR_PAGE.test(a) - ERROR_PAGE.test(b) || byDepth(a, b));
    if (!paths.length) paths = [...new Set([...home, ...hidden])].sort(byDepth);
  }
  else {
    const pathsOf = (name) => pagesOf(graph, name).map((n) => n.path);
    const firsts = new Set(pathsOf(first.name)), own = pathsOf(role.name).filter(open).sort(byDepth);
    const stopped = all.filter((p) => p.role === role.name && stoppedAtSignin(p) && open(p.path)).map((p) => p.path).sort(byDepth);
    paths = [...new Set([...stopped, ...own.filter((p) => !firsts.has(p)), ...own])];
  }
  // A signed-in user may be sent on from any of them to another page a
  // visitor is kept out of: that says as much (opensWith in src/signin.mjs)
  if (!paths.length) return null;
  // Five, for a sign-in that shows the same on each (SAME_EVERYWHERE)
  const judged = paths.slice(0, 5), seen = {};
  for (const path of judged) { const screen = pictures?.get(pictureKey("guest", path))?.screen; if (screen) seen[path] = screen; }
  // base: where the app's pages are (src/app-base.mjs), for the check to
  // open them there
  return { who: role.name, paths: judged, kept: [...new Set([...keptFrom(pictures), ...sent])].filter((p) => !notAPage(p)).sort(), seen, ...(judged.some((p) => hidden.includes(p)) ? { notFound: judged.filter((p) => hidden.includes(p)) } : {}), ...(graph.base ? { base: graph.base } : {}) };
}

// A page someone else's: a signed-in account whose sign-in gets in was sent
// from it to a page that isn't a sign-in, and another journey opened it. A
// sign-in page is a door, never anyone's: a signed-in user sent on from
// /login keeps it, pending, saying where it went.
// Its view says so (not, by the browser), so its tree has no such page; a
// page nobody opened stays pending everywhere, a gap.
// Spec: docs/specs/2026-12-18-one-node-per-page-design.md
function theirsOf(graph, pictures) {
  const waiting = new Set((graph.roles ?? []).filter((r) => r.kind === "context" || needsSignin(r) || r.signin === "demo").map((r) => r.name));
  for (const node of pageNodes(graph)) {
    const opened = Object.entries(node.views).filter(([, v]) => v.status === "observed").map(([role]) => role);
    for (const [role, view] of Object.entries(node.views)) {
      if (role === "guest" || waiting.has(role) || view.not || SIGNIN_PATH.test(node.path) || !opened.some((r) => r !== role)) continue;
      const p = pictures?.get(pictureKey(role, node.path));
      if (p?.status !== "redirected" || stoppedAtSignin(p) || !p.landed || p.landed === node.path) continue;
      view.not = { by: "browser", landed: p.landed, for: opened.filter((r) => r !== role) };
    }
  }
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
// sign-in is broken only when the sign-in gets into the rest, and never
// where it is itself a way in (/auth/callback). A Visitor
// page that a signed-in journey opened isn't broken: a visitor can't see
// it, and someone can. Spec: docs/specs/2026-12-12-ground-design.md
export function brokenOf(graph, pictures) {
  const anothers = anothersIn(pictures), demoed = new Set((graph.roles ?? []).filter((r) => r.signin === "demo").map((r) => r.name));
  const opened = new Set(everyView(graph).filter((n) => n.role !== "guest" && n.status === "observed").map((n) => n.path));
  const waiting = new Set((graph.roles ?? []).filter((r) => needsSignin(r) || r.signin === "demo").map((r) => r.name));
  for (const page of everyView(graph)) {
    const p = pictures?.get(pictureKey(page.role, page.path));
    let broken = null;
    if (stoppedAtSignin(p)) broken = page.role === "guest" || waiting.has(page.role) || DOOR_PAGE.test(page.path) ? null : { why: "signin", reason: page.reason };
    // One that will be tried again by itself stays pending on the tree
    else if (p?.status === "failed" && !retryable(p)) broken = { why: "failed", reason: page.reason };
    if (broken && page.role === "guest" && opened.has(page.path)) broken = null;
    page.broken = broken;
    // A way in (/auth/callback, /reset-password) that sends a signed-in user
    // on, or back to sign in, is no page of theirs a sign-in would open: the
    // viewer never counts it as one that needs a sign-in (walledOff). Nor is
    // another user's page a demo login was sent on from
    if (page.role !== "guest" && page.status !== "observed" && (DOOR_PAGE.test(page.path) || (demoed.has(page.role) && anothers(page.role, page.path)))) page.door = true; else delete page.door;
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
  for (const role of new Set(everyView(graph).map((n) => n.role))) {
    const pages = pagesOf(graph, role);
    const byPath = new Map(pages.map((p) => [p.path, p]));
    const resolve = routeResolver(pages.map((p) => ({ path: p.path })));
    const shot = (p) => shownAs(graph, pictures, p);
    const pictured = (p) => p.status === "observed" && (shot(p)?.status === "captured" || isSketch(shot(p)));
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
    const landed = shot(root)?.status === "redirected" || (isSketch(shot(root)) && !shot(root).screenshot && shot(root).landed) ? byPath.get(resolve(shot(root).landed)) : root;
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

// ---- A page opened as the demo login ----
// A step the app puts before its pages for one who is signed in, such as
// setting up or choosing a plan: not a page they were refused
const STEP = /(?:^|\/)(?:set-?up|welcome|intro|getting-started|start|(?:complete|finish|create|choose|select|pick|new|add)-[\w-]+|plans?|pricing|subscribe|subscription|billing|upgrade|payment|checkout|pending|waiting|approval|suspended|expired|paused)(?:[-/]|$)/i;
// The pages a demo login is judged by: a few a visitor is kept out of, in
// different parts of the app first
const PROBES = 3;
function probesOf(targets) {
  const kept = targets.filter((t) => t.kept && t.url), parts = new Set(), out = [];
  for (const t of kept) { const part = t.path.split("/")[1]; if (!parts.has(part)) { parts.add(part); out.push(t); } }
  return [...new Set([...out, ...kept])].slice(0, PROBES);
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
const delay = (ms) => new Promise((end) => setTimeout(end, ms));
// Whether a page moves to another path before `until` (ms), history moves
// too (a hash router's among them); false at once when the time has passed.
// base: where the app's pages are (src/app-base.mjs)
async function movesBefore(page, until, base = "") {
  const left = until - Date.now();
  if (left <= 0) return false;
  const from = appPath(page.url(), base);
  return page.waitForURL((u) => appPath(u.href, base) !== from, { timeout: left, waitUntil: "commit" }).then(() => true, () => false);
}

// A target with sketch: true is opened as its journey's demo login
// (src/demo/): in a context of its own, with no sign-in; its entry is
// { status: "sketch" }, with a screenshot only when the page opened at its
// own address. demo: what its code says of the app (readDemo). ways: role →
// the ways that open its pages, best first, kept from one pass to the next.
// lastWay: the way that opened each one's last time, kept in the output
// folder (src/signin-ways.mjs): tried first, and learned or forgotten.
// journeys: every journey's name, for the role the demo login has.
// log: where each page says what it is doing (src/work-log.mjs).
// browser: a browser to use, or a function giving one, left open after the
// pass (its contexts are the pass's own, and always closed); without one
// the pass launches its own and closes it.
// signal: an AbortSignal. Once it aborts no new page is taken, the pass's
// contexts are closed under the pages still open, whose results are
// dropped, and the pass resolves with the entries it had.
// base: where the app serves its pages (src/app-base.mjs, the scan's):
// each is opened under it, and where a browser ended is read back to the
// app's own path
export async function takePictures({ baseUrl, base = "", targets, out, root = null, settings = {}, sessions = {}, borrowed = [], routes = [], redirects = [], locales = [], demo = null, apart = false, ways = new Map(), lastWay = NO_LAST_WAYS, journeys = [], onPicture = () => {}, onProgress = () => {}, onTaking = () => {}, stopped = () => false, launch = launchBrowser, browser: given = null, signal = null, pagesAtOnce = PAGES_AT_ONCE, log = NO_LOG }) {
  if (!demo) targets = targets.filter((t) => !t.sketch);
  if (!targets.length || signal?.aborted) return [];
  const aborted = () => !!signal?.aborted, halted = () => aborted() || stopped();
  await mkdir(join(out, "shots"), { recursive: true });
  const resolveRoute = routeResolver(routes.length ? routes : targets.map((t) => ({ path: t.path })), locales);
  // A link to an address that only leads to another page leads to that page
  const leads = new Map(redirects.filter((r) => r.to).map((r) => [r.path, r.to.split(/[?#]/)[0]]));
  const routeFor = (path) => { for (let i = 0; i < 5 && leads.has(path); i++) path = leads.get(path); return resolveRoute(path); };
  // Landed where it was asked for, or there with a language put in front or
  // taken off (/dashboard at /en/dashboard): the page itself (src/locale.mjs)
  const itself = (path, target) => routeFor(path) === target.path || (!!target.url && sameUnderLocale(path, appPath(pageHref(target.url, baseUrl, base), base), locales));
  const watch = { blocked: [], uncovered: new Set() };
  // way: a demo login's. A function of the app's server that its page calls
  // as it opens goes through where all it saves there is undone
  const guard = (context, way = null) => guardWrites(context, guardOf(settings), { ...watch, harmless: way?.server && demo.server.undone ? (request) => serverFunction(request, baseUrl) : null });
  // What was kept from saving of a tab's page since \`from\`: it may have been
  // a read, and the picture short of what it would have shown
  const droppedOf = (page, from) => [...new Set(watch.blocked.slice(from).filter((b) => b.page === page && !/^\/(?:__nextjs|_next\/|@vite|__vite)/.test(b.path)).map((b) => `${b.method} ${b.host ?? ""}${b.path}`))].slice(0, MAX_DROPPED);
  const waited = (since) => { const held = performance.now() - since; return held > 50 ? `waited ${(held / 1000).toFixed(2)} s for one of the ${most} tabs open at once` : null; };
  // Opening a page and waiting for it to go quiet, said in its row
  const stepsOf = (page, quiet, row) => ({
    settle: async () => { row.phase("going quiet", "wait"); await quiet.settle(); row.note(quiet.waited); },
    opening: async (url) => { row.phase("opening", "app"); await goSlashed(url, (href) => { quiet.begin(); return page.goto(href, { waitUntil: "domcontentloaded", timeout: 15000 }); }); row.note(quiet.loaded()); },
    reading: () => { row.phase("reading the screen"); return snapshot(page, base); },
    probed: (notFound) => { row.phase("the not-found screen, looked at once", "wait"); return notFound; },
  });
  const told = (entry) => entry.reason ?? (entry.landed ? `sent to ${entry.landed}` : entry.status === "gate" ? "stopped at a sign-in" : null);
  const stamp = Date.now().toString(36);
  // way: a demo login's. Two may open the same page, one of them with sample
  // rows, so each has a file of its own
  const fileFor = (role, path, size, way = null) => `shots/${way ? "sketch" : "live"}-${role}-${shortHash(way ? `${path} ${way}` : path)}-${stamp}-${size}.jpg`.replace(/[^a-z0-9_./-]/gi, "-");
  const browser = given ? (typeof given === "function" ? await given() : given) : await launch({ installs: false });
  // Every context the pass makes, until it closes: closed under their pages
  // when the signal aborts, and whatever is left at the end
  // Closed once each: a second close() of one still closing comes back
  // before it has gone
  const contexts = new Map();
  const shut = (context) => {
    if (!contexts.has(context)) return Promise.resolve();
    if (!contexts.get(context)) contexts.set(context, context.close().catch(() => {}));
    return contexts.get(context);
  };
  const newContext = async (options) => {
    const context = await browser.newContext(options);
    contexts.set(context, null);
    context.on("close", () => contexts.delete(context));
    if (aborted()) await shut(context);
    return context;
  };
  const closeContexts = () => Promise.all([...contexts.keys()].map(shut));
  // A call into a context closed under it may never end (a tab asked for
  // as its context closes): each wait on the browser ends with the signal
  let giveUp = null;
  const ended = signal ? new Promise((_, reject) => { giveUp = reject; }) : null;
  ended?.catch(() => {});
  const live = (work) => (ended ? Promise.race([work, ended]) : work);
  const onAbort = () => { closeContexts(); giveUp(new Error("The pictures were stopped")); };
  signal?.addEventListener("abort", onAbort, { once: true });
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
    const { settle, opening, reading, probed } = stepsOf(page, quiet, row);
    const at = new Date().toISOString();
    // The address it was opened at, kept on a failure too: a pattern page
    // has it only from a link, and is tried again at it
    const opened = { url: pageHref(target.url, baseUrl, base) };
    // Sent elsewhere: to sign in when a password field or a gate stands
    // where it landed. Stopped or sent on, the screen it was shown is kept
    // (screen: its key): a sign-in that shows the same opened nothing a
    // visitor couldn't (opensWith in src/signin.mjs)
    const redirected = async (s) => {
      const away = elsewhere(s.url, baseUrl);
      // Sent to a page named for an error that asks to sign in (/401): that
      // page is the same for everyone, but being sent there says this one
      // stopped a visitor (F6)
      const signin = away?.signin || s.gate || await page.locator("input[type=password]:visible").count().then((n) => n > 0, () => false)
        || (!away && errorPageItself(s, s.path) && stoppedOn(s, await look(page, s), target.path) === STOPPED.signin);
      return { role, path: target.path, status: "redirected", landed: away?.at ?? s.path, ...(signin ? { signin: true } : {}), screen: s.key, at };
    };
    const gate = (s) => ({ role, path: target.path, status: "gate", screen: s.key, at });
    let shot = null, parts = null;
    try {
      await opening(opened.url);
      const loadedAt = Date.now();
      await settle();
      // Still here a moment after it loaded? A session checked after the
      // first render may send it on yet
      if (target.wait !== false) {
        row.phase("watching for a redirect", "wait", `its code may send the browser on: watched ${REDIRECT_WAIT_MS / 1000} s from its load`);
        if (await movesBefore(page, loadedAt + REDIRECT_WAIT_MS, base)) { row.note("it moved"); await settle(); }
      }
      // A signed-in user's page still waiting: a while longer, to see the
      // page or where the app sends it. A visitor's too while it says only
      // that it is loading (a spinner while the app checks the session,
      // then sent to sign in): else it is no page a visitor was stopped
      // at, and a sign-in has nothing to be judged by there (F6)
      {
        const waits = async () => { const now = await snapshot(page, base).catch(() => null); if (!now || elsewhere(now.url, baseUrl)) return false; const screen = await look(page, now); return role === "guest" ? screen.waiting : stillWaiting(screen); };
        if (await waits()) {
          row.phase("waiting for the page", "wait", `still waiting when it went quiet: watched ${SESSION_WAIT_MS / 1000} s more`);
          for (const end = Date.now() + SESSION_WAIT_MS; Date.now() < end && await waits();) await delay(400);
          await settle();
        }
      }
      const s = await reading();
      if (elsewhere(s.url, baseUrl)) return await redirected(s);
      const failed = failureOf(s, answered.get(s.path), await probed(notFound));
      if (failed) return { role, path: target.path, status: "failed", reason: failed, ...(role === "guest" && failed === NOT_FOUND_SHOWN ? { screen: s.key } : {}), ...opened, ...(/^Answered HTTP 5/.test(failed) || failed === DEV_ERROR ? { retry: true } : {}), at };
      if (s.gate && !errorPageItself(s, target.path)) return gate(s);
      if (!itself(s.path, target)) return await redirected(s);
      shot = fileFor(role, target.path, "desktop");
      row.phase("taking the picture");
      await page.screenshot({ path: join(out, shot), type: "jpeg", quality: JPEG_QUALITY, animations: "disabled" });
      if (!(await hasFile(join(out, shot)))) throw new Error("The screenshot wasn't saved");
      row.phase("its parts, for Edit page");
      const elements = await recordElements(page, root);
      parts = elements ? partsFileOf(shot) : null;
      if (parts) await writeFile(join(out, parts), JSON.stringify(elements));
      const entry = {
        role, path: target.path, status: "captured", at, url: s.url, screenshot: shot, heading: s.heading || null, ...(shownAnywhere(s, await notFound) ? { anywhere: true } : {}), summary: s.text.slice(0, 180),
        profiles: { desktop: shot }, outcomes: { desktop: { status: "captured" } }, ...(parts ? { parts: { desktop: parts } } : {}),
      };
      // What stands in the page's place, read for every journey alike
      // (stoppedOn in src/screen.mjs). A sign-in form a visitor is shown is
      // the app's door, and keeps its picture (asks)
      const screen = await look(page, s), stopped = stoppedOn(s, screen, target.path);
      if (role === "guest" && asksSignin(screen, target.path)) Object.assign(entry, { asks: true, screen: s.key });
      // "Sign in to see your orders", in the page's place: stopped there,
      // a visitor at Home aside, which may be where the app's sign-in is
      else if (stopped === STOPPED.signin && !(role === "guest" && target.path === "/")) { await dropShots(out, entry, null); return gate(s); }
      // Still waiting, with no words on it or with an error of its own when
      // its time was up: nothing a visitor has (a spinner is drawn, and says
      // nothing; an app whose backend is down says only that)
      // A signed-in user's too: a sign-in that shows only that got in nowhere
      else if (stillWaiting(screen)) entry.waiting = true;
      row.phase("its links");
      entry.links = await linksOf(page, target, found);
      // It left while its picture was taken: what it showed was the
      // moment before, so it counts as sent where it went
      if (!itself(appPath(page.url(), base), target) || elsewhere(page.url(), baseUrl)) {
        await settle();
        const later = await reading();
        if (!itself(later.path, target) || elsewhere(later.url, baseUrl)) {
          await Promise.all([shot, parts].filter(Boolean).map((f) => unlink(join(out, f)).catch(() => {})));
          return later.gate ? gate(later) : await redirected(later);
        }
      }
      return entry;
    } catch (error) {
      // A page that didn't load (a timeout, a refused connection, a tab
      // closed under it) may load next time
      return { role, path: target.path, status: "failed", reason: firstLine(error), ...opened, retry: true, at };
    }
  }

  // The routes a page links to; each address it gives a pattern page is
  // handed to found
  async function linksOf(page, target, found) {
    const hrefs = await page.locator("a[href]").evaluateAll((els) => els.map((a) => a.href)).catch(() => []);
    const links = new Set();
    for (const href of hrefs) {
      let u;
      try { u = new URL(href); } catch { continue; }
      if (u.origin !== new URL(baseUrl).origin) continue;
      const path = appPath(u.href, base), route = routeFor(path);
      if (route !== target.path) links.add(route);
      found(route, path);
    }
    return [...links].sort();
  }

  // What the app may say to a user who isn't one of those it names
  const noes = new Map();
  const refusals = (role) => {
    if (!noes.has(role)) noes.set(role, refusalsTo(role, journeys, demo));
    return noes.get(role);
  };

  // One page opened as the demo login, in one way: { entry, score }. Score 2
  // is the page at its own address; 1 the page with nothing on it yet (a wait
  // that didn't end), kept only when no way does better; 0 not the page
  async function sketch(role, target, t, way, notFound, found, row) {
    const { page, answered, quiet } = t, { settle, opening, reading, probed } = stepsOf(page, quiet, row), at = new Date().toISOString(), opened = { url: pageHref(target.url, baseUrl, base) };
    const none = (reason, more = {}) => ({ score: 0, entry: { role, path: target.path, status: "sketch", reason, ...more, ...opened, at } });
    const sentTo = (s) => ({ ...none(`Went to ${s.path} instead`, { landed: s.path, away: true }), away: true });
    const there = async () => { const s = await reading(), away = elsewhere(s.url, baseUrl); if (away) s.path = away.at; return { s, sent: !!away || !itself(s.path, target) }; };
    try {
      // Into the app at its own start, then on to the page without leaving
      // it, as a person's click would: for an app whose guards look before
      // the person's profile has come
      const inside = way.inside && target.path !== "/";
      await opening(inside ? pageHref("/", baseUrl, base) : opened.url);
      const loadedAt = Date.now();
      await settle();
      if (inside) {
        const before = await reading();
        if (before.path !== appPath(opened.url, base)) {
          await moveInside(page, inPage(opened.url));
          await settle();
          const after = await reading();
          // An app that doesn't move by its address still shows its start
          if (after.key === before.key) return none(DIDNT_MOVE);
        }
      }
      // Still here a moment after? A check that ends late may send it on yet
      if (target.wait !== false) { row.phase("watching for a redirect", "wait"); if (await movesBefore(page, loadedAt + REDIRECT_WAIT_MS, base)) await settle(); }
      let { s, sent } = await there();
      const failed = failureOf(s, answered.get(s.path), await probed(notFound));
      // retry: it may pass (as a picture's), so it never takes the place of
      // what an earlier try saw there
      if (failed) return none(failed, /^Answered HTTP 5/.test(failed) || failed === DEV_ERROR ? { retry: true } : {});
      if (s.gate && !errorPageItself(s, target.path)) return none("Sign-in gate");
      if (sent) return sentTo(s);
      const no = refusals(role);
      let screen = await look(page, s, no);
      // One more wait for a page still getting what it shows
      if (screen.blank || screen.waiting) { await settle(); await delay(600); await settle(); ({ s, sent } = await there()); if (sent) return sentTo(s); screen = await look(page, s, no); }
      const stopped = stoppedOn(s, screen, target.path);
      if (stopped === STOPPED.signin) return none("Sign-in gate");
      if (stopped === STOPPED.refused) return { ...none("Said this user may not open it", { away: true }), away: true, refused: true };
      if (stopped === STOPPED.held) return none("Said this account is on hold");
      if (screen.blank) return none("Showed a blank page", { empty: true });
      if (screen.broke) return none("Showed an error of its own");
      // Its loading screen is no picture of the page
      if (screen.loader) return none("Was still loading");
      const shot = fileFor(role, target.path, "desktop", way.name);
      row.phase("taking the picture");
      await page.screenshot({ path: join(out, shot), type: "jpeg", quality: JPEG_QUALITY, animations: "disabled" });
      if (!(await hasFile(join(out, shot)))) throw new Error("The screenshot wasn't saved");
      const elements = await recordElements(page, root), parts = elements ? partsFileOf(shot) : null;
      if (parts) await writeFile(join(out, parts), JSON.stringify(elements));
      const entry = {
        role, path: target.path, status: "sketch", at, way: way.name, url: s.url, screenshot: shot, heading: s.heading || null, ...(shownAnywhere(s, await notFound) ? { anywhere: true } : {}), summary: s.text.slice(0, 180),
        profiles: { desktop: shot }, outcomes: { desktop: { status: "captured" } }, ...(parts ? { parts: { desktop: parts } } : {}), links: await linksOf(page, target, found),
      };
      // It left while its picture was taken: the moment before, not the page
      const later = await there();
      if (later.sent) { await dropShots(out, entry, null); return none(`Went to ${later.s.path} instead`, { landed: later.s.path }); }
      return { score: screen.waiting || screen.cracked ? 1 : 2, entry, said: screen.main.length < 400 ? screen.main : null };
    } catch (error) {
      // Its server takes the sign-in and then doesn't know the person, so
      // it and its sign-in page send the browser back and forth
      if (/ERR_TOO_MANY_REDIRECTS/.test(error.message)) return none("Was sent back and forth between pages");
      // It didn't load (a timeout, a refused connection): it may next time
      return none(firstLine(error), { retry: true });
    }
  }

  // One journey's demo login: each way has a context of its own, made when
  // first needed. A few pages a visitor is kept out of say which ways open
  // this app's pages; then every page is tried in those ways, the best
  // first, until one opens it. Spec: docs/specs/2026-12-17-demo-login-design.md
  async function demoJourney(role) {
    const mine = targets.filter((t) => t.role === role && t.sketch), opened = new Map(), tried = new Map();
    // The tabs whose page now open was given sample rows
    const sampled = new WeakSet();
    const pending = new Map(mine.filter((t) => !t.url).map((t) => [t.path, t]));
    const queue = mine.filter((t) => t.url);
    if (!queue.length) return;
    const contextOf = (way) => {
      if (!opened.has(way.name)) opened.set(way.name, (async () => {
        const context = await newContext(contextOptions(settings)), idle = [];
        await live(guard(context, way));
        const answering = await live(openDemo(context, demo, role, way, { baseUrl, journeys, settings, apart, onDrop: (entry) => watch.blocked.push(entry), onSample: (page) => sampled.add(page) }));
        const tab = async () => idle.pop() ?? (async () => { const page = await live(context.newPage()); return { page, answered: watchAnswers(page, baseUrl, base), quiet: watchQuiet(page, { ready: true }) }; })();
        const notFound = (async () => { await slot(); const row = log.row(`${role} · demo login (${way.name}) · the app's not-found screen`); try { const t = await tab(); const probe = await live(notFoundProbe(t.page, baseUrl, t.quiet, row, base)); idle.push(t); return probe; } finally { row.done(); freeSlot(); } })().catch(() => null);
        return { tab, idle, notFound, close: async () => { await notFound; answering.close(); await shut(context); } };
      })());
      return opened.get(way.name);
    };
    const found = (route, path) => {
      const waiting = pending.get(route);
      if (!waiting) return;
      pending.delete(route);
      queue.push({ ...waiting, url: path });
      total++;
    };
    // What each address showed, where that is short enough to be a message:
    // the same words at two of them are a screen that stands in front of the
    // app ("Waiting for approval", "This area is for managers"), in whatever
    // language, not those pages. Home may show what another page does, and
    // so may an address under another, or two the code gives one component
    const said = new Map(), drawnBy = new Map(routes.map((r) => [r.path, r.component ?? null]));
    const alike = (a, b) => a !== b && !(drawnBy.get(a) && drawnBy.get(a) === drawnBy.get(b)) && a !== "/" && b !== "/" && !a.startsWith(`${b}/`) && !b.startsWith(`${a}/`);
    const wall = (text) => { const at = [...(said.get(text) ?? [])]; return at.some((a) => at.some((b) => alike(a, b))); };
    const wallAt = (r, path) => {
      if (!r.said || r.score !== 2 || /coming soon|under construction|not implemented/i.test(r.said)) return false;
      said.set(r.said, (said.get(r.said) ?? new Set()).add(path));
      return wall(r.said);
    };
    const walled = (r) => ({ score: 0, entry: { role, path: r.entry.path, status: "sketch", reason: "Showed the same screen as other pages", url: new URL(r.entry.url, baseUrl).href, at: r.entry.at } });
    const inWay = (way, target) => {
      const key = `${way.name} ${target.path}`;
      if (!tried.has(key)) tried.set(key, (async () => {
        const c = await live(contextOf(way)), since = performance.now();
        await slot();
        const row = log.row(`${role} ${target.path} · demo login (${way.name})`, { detail: waited(since) });
        let t = null;
        try {
          row.phase("a new tab");
          t = await c.tab();
          sampled.delete(t.page);
          const from = watch.blocked.length, r = await live(sketch(role, target, t, way, c.notFound, found, row)), dropped = r.entry.screenshot ? droppedOf(t.page, from) : [];
          if (dropped.length) r.entry.dropped = dropped;
          if (sampled.has(t.page) || (demo.sampled && r.entry.screenshot)) r.entry.samples = true;
          row.done(r.entry.reason ?? undefined, r.score ? null : "warn");
          return r;
        } finally { if (t) c.idle.push(t); row.done(); freeSlot(); }
      })());
      return tried.get(key);
    };
    try {
      const all = waysOf(demo);
      let order = ways.get(role)?.map((name) => all.find((w) => w.name === name)).filter(Boolean) ?? null, works = !!order?.length;
      if (!works) {
        const probes = probesOf(queue), theirs = new Set(mine.filter((t) => t.kept).map((t) => t.path));
        // Sent on to another of the app's signed-in pages, or told this one
        // is for someone else: signed in, and no other way changes that
        const told = (r) => r.refused || (r.away && theirs.has(routeFor(r.entry.landed)) && !OTHER_DOOR.test(r.entry.landed) && !STEP.test(r.entry.landed));
        // The way that opened them last time first (src/signin-ways.mjs)
        const remembered = probes.length ? rememberedOf(await lastWay.first(role).catch(() => null), all) : null;
        const probed = await probeWays(probes.length ? all : [], remembered, async (way) => {
          if (halted()) return null;
          const got = await Promise.all(probes.map((t) => inWay(way, t)));
          for (const [i, r] of got.entries()) wallAt(r, probes[i].path);
          const good = got.filter((r) => r.score === 2 && !(r.said && wall(r.said))).length, knows = got.filter(told).length;
          return { good: good + knows / 10, full: good === probes.length || (good + knows === probes.length && (way.inside || good)) };
        });
        if (!probed) return;
        if (probed.remembered === "failed") lastWay.forget(role);
        order = orderOf(probed.tally, all);
        works = order.length > 0;
        if (works) { ways.set(role, order.map((w) => w.name)); lastWay.learn(role, order[0].name); }
        else order = all.slice(0, 1);
      }
      const one = async () => {
        while (queue.length && !halted()) {
          const target = queue.shift();
          let best = null;
          // A page a visitor is kept out of is tried in every way, once one
          // is known to open any
          for (const way of target.kept && works ? [...order, ...all.filter((w) => !order.includes(w))] : order) {
            if (halted()) return;
            // A page this user was turned away from isn't theirs. Going to it
            // from inside may still open it, where the app's check is early;
            // the other ways are for one that came up broken or empty
            if (best && !order.includes(way) && (way.fuller || (best.away && (!way.inside || way.declared)))) continue;
            let r = await inWay(way, target);
            if (wallAt(r, target.path)) r = walled(r);
            if (!best || r.score > best.score) best = r;
            // Signed in and sent on from the sign-in page: a way that shows it
            // is one the app took for a visitor
            if (best.score === 2 || (best.refused && order.includes(way)) || (best.away && SIGNIN_PATH.test(target.path) && !SIGNIN_PATH.test(best.entry.landed))) break;
          }
          // Stopped under it: what it got says nothing of the page
          if (aborted() || !best) return;
          done.push(best.entry);
          onPicture(best.entry);
          onProgress(++count, total, "pages");
        }
      };
      // A page opened may give a pattern page its address: looked for again
      // once the others are done
      while (queue.length && !halted()) await Promise.all(Array.from({ length: most }, one));
      // Pages pictured before their screen was seen at others too
      for (const r of await Promise.all([...tried.values()])) {
        const i = done.indexOf(r.entry);
        if (i < 0 || r.score !== 2 || !r.said || !wall(r.said)) continue;
        done[i] = walled(r).entry;
        onPicture(done[i]);
      }
      // A way's picture that another way bettered is no page's
      const kept = new Set(done.map((e) => e.screenshot));
      for (const r of await Promise.all([...tried.values()])) if (r.entry.screenshot && !kept.has(r.entry.screenshot)) await dropShots(out, r.entry, null);
    } finally {
      for (const c of opened.values()) await live(c).then((x) => x.close(), () => {});
    }
  }

  // One journey: its own context, its sign-in, and a tab for each of its
  // pages open at once. Its demo login's pages, if any, are a journey of
  // their own (demoJourney)
  async function journey(group) {
    if (group.startsWith("sketch ")) return demoJourney(group.slice(7));
    const role = group, storageState = sessions[role] ?? null;
    // The saved sign-in as this journey began with it, so a renewal is
    // only written over that one, never over one saved meanwhile
    const savedText = typeof storageState === "string" && !borrowed.includes(role) ? await readFile(storageState, "utf8").catch(() => null) : null;
    let held = storageState ? await savedAt(storageState, baseUrl) : null;
    // A copy of the person's own holds no refresh token (src/no-refresh.mjs):
    // a page taken once it was due is no page got into, whatever it showed,
    // as one taken after a renewal was dropped (expired)
    let ends = storageState && borrowed.includes(role) && typeof held === "object" ? copyEnds(held) : null;
    // Due and not yet ended: the person's open page renews its session just
    // after it is due (a sign-in library renews only within that margin)
    // and hands it over, so a newer copy is waited for, half a minute at
    // most and never past its end
    if (ends !== null && Date.now() >= ends - DUE_MS && Date.now() < ends && typeof storageState === "string") {
      const until = Math.min(ends, Date.now() + DUE_WAIT_MS);
      while (Date.now() < until && !halted()) {
        await new Promise((done) => setTimeout(done, 1000));
        const newer = await savedAt(storageState, baseUrl);
        const newerEnds = typeof newer === "object" ? copyEnds(newer) : null;
        if (newerEnds !== null && newerEnds > ends) { held = newer; ends = newerEnds; break; }
      }
    }
    // One that falls due while its pages are taken: the person's page
    // renews it just after, so a newer copy is waited for as above, from
    // when it fell due and never past its end. A page taken before its end
    // with a copy since renewed is the user's own page, as it showed
    let renewed = false;
    const renewedSince = async () => {
      if (renewed) return true;
      if (typeof storageState !== "string" || Date.now() >= ends) return false;
      for (const until = Math.min(ends, ends - DUE_MS + DUE_WAIT_MS); ;) {
        const newer = await savedAt(storageState, baseUrl);
        const newerEnds = typeof newer === "object" ? copyEnds(newer) : null;
        if (newerEnds !== null && newerEnds > ends) return (renewed = true);
        if (Date.now() >= until || halted()) return false;
        await new Promise((done) => setTimeout(done, 1000));
      }
    };
    const context = await newContext({ ...(held ? { storageState: held } : {}), ...contextOptions(settings) });
    const idle = [], workers = new Set(), renewals = [];
    let failure = null, allIn = true;
    const tab = async () => idle.pop() ?? (async () => { const page = await live(context.newPage()); return { page, answered: watchAnswers(page, baseUrl, base), quiet: watchQuiet(page) }; })();
    try {
      // Its sessionStorage, which Playwright's state has no place for, put
      // in place before the app's scripts in each of its tabs
      if (held && typeof held === "object") await live(holdSessionStorage(context, held));
      await live(guard(context));
      // A copy of the person's own sign-in: theirs to renew, never ours
      // renewals: those it dropped, so a page taken after one says so
      // (renewal): the copy's session ran out, and the app asked to renew it
      if (storageState && borrowed.includes(role)) await live(dropRenewals(context, { dropped: renewals }));
      const mine = targets.filter((t) => t.role === role && !t.sketch);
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
          const probe = await live(notFoundProbe(first.page, baseUrl, first.quiet, row, base));
          idle.push(first);
          row.done(probe && !probe.unworded ? "it has one" : "it has none of its own");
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
        while (queue.length && !halted()) {
          const target = queue.shift(), since = performance.now();
          await slot();
          let t = null, row = null;
          try {
            if (halted()) break;
            // Said once it has its slot, before its tab is ready: a tab
            // still opening never lets a quicker page's end come first
            onTaking({ role, path: target.path, tab: id });
            row = log.row(`${role} ${target.path}`, { detail: waited(since) });
            row.phase("a new tab");
            t = await tab();
            const from = watch.blocked.length, entry = await live(picture(role, target, t, notFound, found, row)).catch((error) => { if (aborted()) return null; throw error; }), dropped = entry?.status === "captured" ? droppedOf(t.page, from) : [];
            // Stopped under it: its context was closed, so what it got says
            // nothing of the page, and a picture it just took isn't kept
            if (aborted()) { allIn = false; const shot = fileFor(role, target.path, "desktop"); await dropShots(out, { screenshot: shot, parts: { desktop: partsFileOf(shot) } }, null); break; }
            if (dropped.length) entry.dropped = dropped;
            if (renewals.length) entry.renewal = true;
            else if (ends !== null && Date.now() >= ends - DUE_MS && !(await renewedSince())) entry.expired = true;
            if (entry.status !== "captured") allIn = false;
            done.push(entry);
            row.phase("onto the tree");
            onPicture(entry);
            row.done(told(entry) ?? undefined, entry.status === "failed" ? "warn" : null);
            onProgress(++count, total, "pages");
          } finally {
            if (t) idle.push(t);
            row?.done();
            freeSlot();
          }
        }
      };
      function fill() {
        while (workers.size < most && queue.length && !halted()) {
          const id = ++tabs;
          const run = worker(id).catch((error) => { failure ??= error; }).finally(() => { workers.delete(run); onTaking({ role, path: null, tab: id }); });
          workers.add(run);
        }
      }
      fill();
      while (workers.size) await Promise.race(workers);
      await notFound;
      if (failure && !aborted()) throw failure;
      // A sign-in the person made in a window of its own, renewed by the
      // app while its pages were pictured: saved as renewed, since a
      // refresh token is often good once. Only when every page got in, so
      // a signed-out state is never kept in place of a good one
      if (savedText && allIn && !halted()) await live(keepRenewed(storageState, context, savedText, baseUrl));
    } finally {
      await shut(context);
    }
  }

  try {
    // A journey that fails leaves the others to finish, then stops the pass
    const failures = [];
    await Promise.all([...new Set(targets.map((t) => (t.sketch ? `sketch ${t.role}` : t.role)))].map((group) => journey(group).catch((error) => failures.push(error))));
    // One stopped by the signal fails as its contexts close: not a failure
    if (failures.length && !aborted()) throw failures[0];
  } finally {
    signal?.removeEventListener("abort", onAbort);
    await closeContexts();
    // A browser handed in is its owner's to close
    if (!given) {
      const closing = log.row("closing the browser");
      closing.phase("closing the browser");
      await browser.close().catch(() => {});
      closing.done();
    }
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
// takes them away; a renewal changes them). Its sessionStorage, which the
// context's state can't hold, is kept as it was saved
async function keepRenewed(file, context, savedText, baseUrl) {
  try {
    const now = await context.storageState({ indexedDB: true });
    const before = await readFile(file, "utf8");
    if (before !== savedText) return;
    const was = stateAt(JSON.parse(before), baseUrl);
    const has = (list, name) => list?.some((e) => e.name === name && e.value);
    if (!(was.cookies ?? []).every((c) => has(now.cookies, c.name))) return;
    for (const o of was.origins ?? []) if (!(o.localStorage ?? []).every((e) => has(now.origins?.find((x) => x.origin === o.origin)?.localStorage, e.name))) return;
    for (const o of was.origins ?? []) {
      if (!o.sessionStorage?.length) continue;
      const at = now.origins?.find((x) => x.origin === o.origin);
      if (at) at.sessionStorage = o.sessionStorage;
      else (now.origins ??= []).push({ origin: o.origin, localStorage: [], sessionStorage: o.sessionStorage });
    }
    const text = JSON.stringify(now, null, 2);
    if (JSON.stringify(was) === JSON.stringify(now)) return;
    await writeWhole(file, text, { mode: 0o600 });
  } catch { /* kept as it was */ }
}

// The files an entry no longer needs once another replaced it
// The files of these users' pictures and sketches that no picture names: a
// page in flight when its journey was stopped leaves one with no entry
export async function dropStrayShots(out, roles, pictures) {
  const kept = new Set([...pictures.values()].flatMap(shotsOf)), names = roles.map((role) => String(role).replace(/[^a-z0-9_./-]/gi, "-"));
  for (const file of await readdir(join(out, "shots")).catch(() => [])) {
    if (!kept.has(`shots/${file}`) && names.some((name) => file.startsWith(`live-${name}-`) || file.startsWith(`sketch-${name}-`))) await unlink(join(out, "shots", file)).catch(() => {});
  }
}
export async function dropShots(out, before, after) {
  const keep = new Set(shotsOf(after));
  for (const shot of shotsOf(before)) if (!keep.has(shot) && /^shots\/(?:live|sketch)-/.test(shot)) await unlink(join(out, shot)).catch(() => {});
}

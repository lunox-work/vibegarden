// The live garden's own pictures. The tree is drawn from the code first, at
// once; then, while the app's dev server answers, a browser in the
// background opens each page once and saves its picture, and every picture
// goes into the tree as it arrives (garden.mjs publishes a snapshot each).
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
import { failureOf, notFoundProbe, snapshot, watchAnswers } from "./screen.mjs";
import { routeResolver } from "./graph.mjs";
import { recordElements } from "./elements.mjs";
import { guardWrites } from "./guard.mjs";
import { firstLine, hasFile, shortHash, timeOf } from "./util.mjs";

export const PICTURES_FILE = "pictures.json";
export const PICTURES_STAGE = (done, total) => `Taking pictures of the pages… ${done} of ${total}`;
// A big app is pictured in parts: the rest on the next change or restart
const MAX_PICTURES = 60;
export const pictureKey = (role, path) => `${role} ${path}`;
const shotsOf = (p) => [...new Set(Object.values(p?.profiles ?? {}).concat(p?.screenshot ?? []))].filter(Boolean);

// What pictures.json holds, without entries whose picture file is gone
export async function readPictures(out) {
  const data = await readFile(join(out, PICTURES_FILE), "utf8").then(JSON.parse, () => null);
  const pictures = new Map();
  if (data?.version !== 1 || !Array.isArray(data.pages)) return pictures;
  for (const p of data.pages) {
    if (!p?.role || !p.path || !p.at) continue;
    if (p.status === "captured" && !(p.screenshot && (await hasFile(join(out, p.screenshot))))) continue;
    pictures.set(pictureKey(p.role, p.path), p);
  }
  return pictures;
}

export async function writePictures(out, pictures) {
  await mkdir(out, { recursive: true });
  const file = join(out, PICTURES_FILE), tmp = `${file}.${process.pid}.tmp`;
  const pages = [...pictures.values()].sort((a, b) => a.role.localeCompare(b.role) || a.path.localeCompare(b.path));
  await writeFile(tmp, `${JSON.stringify({ version: 1, pages }, null, 2)}\n`);
  await rename(tmp, file);
}

const changedAt = (page) => Math.max(timeOf(page.lastChange?.at), timeOf(page.behind?.at));

// The pages to picture now: per journey, in tree order, each with the
// address to open (null for a pattern page no picture has an address for)
export function wantedPictures(graph, pictures, { roles = ["guest"], max = MAX_PICTURES } = {}) {
  if (!graph) return [];
  const targets = [];
  for (const role of roles) {
    for (const page of graph.nodes) {
      if (page.type !== "page" || page.role !== role) continue;
      const picture = pictures.get(pictureKey(role, page.path));
      const seen = timeOf(picture?.at);
      // A picture kept before links were, pictured again once for them
      const linksKept = picture?.status !== "captured" || Array.isArray(picture.links);
      if (seen && seen >= changedAt(page) && linksKept) continue;
      const known = picture?.url ?? page.evidence?.find((e) => e.kind === "browser" && e.url)?.url ?? null;
      targets.push({ role, path: page.path, url: page.path.includes(":") ? (known ? new URL(known).pathname : null) : page.path, label: page.label });
    }
  }
  return targets.slice(0, max);
}

// The pictures onto a fresh graph: each page's status and picture, then the
// links between pictured pages as edges, and how each page is reached
export function applyPictures(graph, pictures) {
  if (!graph || !pictures?.size) return graph;
  const named = [];
  for (const page of graph.nodes) {
    if (page.type !== "page") continue;
    const p = pictures.get(pictureKey(page.role, page.path));
    if (!p) continue;
    const source = page.evidence.filter((e) => e.kind !== "browser");
    if (p.status === "captured") {
      const { url, screenshot, summary, profiles, outcomes, elements, at } = p;
      Object.assign(page, { status: "observed", reason: null, evidence: [...source, { kind: "browser", url, screenshot, summary, ...(profiles ? { profiles } : {}), ...(outcomes ? { outcomes } : {}), ...(elements ? { elements } : {}), at, live: true }] });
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
  brokenOf(graph, pictures);
  return graph;
}

// A sign-in page's address, for a redirect kept before the browser looked
// for a password field where it landed
const SIGNIN_PATH = /(?:^|\/)(?:log-?in|sign-?in|auth)(?:\/|$)/i;

// Each page the garden tried and couldn't open: broken, { why, reason },
// falls to the ground with a way to mend it (src/viewer/ground.js); every other
// page null. why: "signin" (a gate, or sent to sign in), "away" (sent
// elsewhere) or "failed" (an error, not found, no picture). A Visitor page
// that a signed-in journey opened isn't broken: a visitor can't see it, and
// someone can. Spec: docs/specs/2026-12-12-ground-design.md
export function brokenOf(graph, pictures) {
  const opened = new Set(graph.nodes.filter((n) => n.type === "page" && n.role !== "guest" && n.status === "observed").map((n) => n.path));
  for (const page of graph.nodes) {
    if (page.type !== "page") continue;
    const p = pictures?.get(pictureKey(page.role, page.path));
    let broken = null;
    if (p?.status === "gate") broken = { why: "signin", reason: page.reason };
    else if (p?.status === "redirected") broken = { why: p.signin || SIGNIN_PATH.test(p.landed ?? "") ? "signin" : "away", reason: page.reason };
    else if (p?.status === "failed") broken = { why: "failed", reason: page.reason };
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
// Stops between pages once stopped() says so. onTaking({ role, path }) says
// which page it opens next. onProgress(done, total,
// "pages") counts the pages with an address (a pattern page joins when a
// link gives it one). Returns the entries
export async function takePictures({ baseUrl, targets, out, root = null, settings = {}, sessions = {}, routes = [], onPicture = () => {}, onProgress = () => {}, onTaking = () => {}, stopped = () => false, launch = launchBrowser }) {
  if (!targets.length) return [];
  await mkdir(join(out, "shots"), { recursive: true });
  const routeFor = routeResolver(routes.length ? routes : targets.map((t) => ({ path: t.path })));
  const watch = { blocked: [], uncovered: new Set() };
  const guard = (context) => guardWrites(context, { reads: settings.reads ?? [], writeHosts: settings.writeHosts ?? [] }, watch);
  const stamp = Date.now().toString(36);
  const fileFor = (role, path, size) => `shots/live-${role}-${shortHash(path)}-${stamp}-${size}.png`.replace(/[^a-z0-9_./-]/gi, "-");
  const browser = await launch({ installs: false });
  const done = [];
  let count = 0, total = targets.filter((t) => t.url).length;
  onProgress(0, total, "pages");
  try {
    for (const role of [...new Set(targets.map((t) => t.role))]) {
      const storageState = sessions[role] ?? null;
      const context = await browser.newContext({ ...(storageState ? { storageState } : {}), ...contextOptions(settings) });
      try {
        await guard(context);
        const page = await context.newPage();
        const answered = watchAnswers(page, baseUrl);
        const notFound = await notFoundProbe(page, baseUrl);
        const mine = targets.filter((t) => t.role === role);
        // A pattern page waits for an address a pictured page links to
        const pending = new Map(mine.filter((t) => !t.url).map((t) => [t.path, t]));
        const queue = mine.filter((t) => t.url);
        while (queue.length && !stopped()) {
          const target = queue.shift();
          onTaking({ role, path: target.path });
          const at = new Date().toISOString();
          let entry;
          try {
            await page.goto(new URL(target.url, baseUrl).href, { waitUntil: "domcontentloaded", timeout: 15000 });
            await page.waitForLoadState("networkidle", { timeout: 2000 }).catch(() => {});
            const s = await snapshot(page);
            const failed = failureOf(s, answered.get(s.path), notFound);
            if (failed) entry = { role, path: target.path, status: "failed", reason: failed, at };
            else if (s.gate) entry = { role, path: target.path, status: "gate", at };
            // Sent elsewhere: to sign in when a password field or a gate
            // stands where it landed
            else if (routeFor(s.path) !== target.path) {
              const signin = s.gate || await page.locator("input[type=password]:visible").count().then((n) => n > 0, () => false);
              entry = { role, path: target.path, status: "redirected", landed: s.path, ...(signin ? { signin: true } : {}), at };
            }
            else {
              const shot = fileFor(role, target.path, "desktop");
              await page.screenshot({ path: join(out, shot), animations: "disabled" });
              if (!(await hasFile(join(out, shot)))) throw new Error("The screenshot wasn't saved");
              const elements = await recordElements(page, root);
              entry = {
                role, path: target.path, status: "captured", at, url: s.url, screenshot: shot, heading: s.heading || null, summary: s.text.slice(0, 180),
                profiles: { desktop: shot }, outcomes: { desktop: { status: "captured" } }, ...(elements ? { elements: { desktop: elements } } : {}),
              };
              // The routes it links to; a pattern page waiting for an
              // address gets the first one a link gives
              const hrefs = await page.locator("a[href]").evaluateAll((els) => els.map((a) => a.href)).catch(() => []);
              const routes = new Set();
              for (const href of hrefs) {
                let u;
                try { u = new URL(href); } catch { continue; }
                if (u.origin !== new URL(baseUrl).origin) continue;
                const path = u.pathname.replace(/\/+$/, "") || "/", route = routeFor(path);
                if (route !== target.path) routes.add(route);
                const waiting = pending.get(route);
                if (waiting) { pending.delete(waiting.path); queue.push({ ...waiting, url: path }); total++; }
              }
              entry.links = [...routes].sort();
            }
          } catch (error) {
            entry = { role, path: target.path, status: "failed", reason: firstLine(error), at };
          }
          done.push(entry);
          onPicture(entry);
          onProgress(++count, total, "pages");
        }
      } finally {
        await context.close().catch(() => {});
      }
    }
  } finally {
    await browser.close().catch(() => {});
  }
  return done;
}

// The files an entry no longer needs once another replaced it
export async function dropShots(out, before, after) {
  const keep = new Set(shotsOf(after));
  for (const shot of shotsOf(before)) if (!keep.has(shot) && /^shots\/live-/.test(shot)) await unlink(join(out, shot)).catch(() => {});
}

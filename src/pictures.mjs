// The live garden's own pictures. The tree is drawn from the code first, at
// once; then, while the app's dev server answers, a browser in the
// background opens each page once and saves its picture, and every picture
// goes into the tree as it arrives (garden.mjs publishes a snapshot each).
//
// Only looking: each page is opened, waited on and pictured at desktop,
// then at tablet and phone. Nothing is clicked, and the tests' writes guard
// drops anything that would save. Visitor pages, plus the pages of each
// account journey with a saved sign-in (vibegarden signin). A pattern page
// (/projects/:id) is opened at the first address a pictured page links to.
//
// A page is pictured when it has no picture yet, or when its code, or the
// code behind it, changed after its picture was taken (lastChange, behind).
// What each page showed is kept in the output folder's pictures.json, so a
// restarted dev server shows the pictures at once and retakes only stale
// ones. A later CLI run's own picture of a page wins until the page changes.
//
// Honest like the crawl: a page counts as opened only when the browser saw
// it. A sign-in gate, the app's not-found screen or an HTTP error never
// does; a page that moved the browser elsewhere is a redirect, as in a run.
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, stat, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { contextOptions, launchBrowser } from "./browser.mjs";
import { failureOf, notFoundProbe, snapshot, watchAnswers } from "./explore.mjs";
import { routeResolver } from "./graph.mjs";
import { PROFILES, captureOne } from "./profiles.mjs";
import { recordElements } from "./elements.mjs";
import { guardWrites } from "./tests/run.mjs";
import { firstLine } from "./util.mjs";

export const PICTURES_FILE = "pictures.json";
export const PICTURES_STAGE = (done, total) => `Taking pictures of the pages… ${done} of ${total}`;
export const SIZES_STAGE = (done, total) => `Taking pictures at tablet and phone sizes… ${done} of ${total}`;
// A big app is pictured in parts: the rest on the next change or restart
export const MAX_PICTURES = 60;
const hash = (value) => createHash("sha1").update(value).digest("hex").slice(0, 10);
const exists = (path) => stat(path).then((s) => s.isFile() && s.size > 0, () => false);
const time = (iso) => { const t = Date.parse(iso ?? ""); return Number.isNaN(t) ? 0 : t; };
export const pictureKey = (role, path) => `${role} ${path}`;
const shotsOf = (p) => [...new Set(Object.values(p?.profiles ?? {}).concat(p?.screenshot ?? []))].filter(Boolean);

// What pictures.json holds, without entries whose picture file is gone
export async function readPictures(out) {
  const data = await readFile(join(out, PICTURES_FILE), "utf8").then(JSON.parse, () => null);
  const pictures = new Map();
  if (data?.version !== 1 || !Array.isArray(data.pages)) return pictures;
  for (const p of data.pages) {
    if (!p?.role || !p.path || !p.at) continue;
    if (p.status === "captured" && !(p.screenshot && (await exists(join(out, p.screenshot))))) continue;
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

// When a page's current picture, or the browser's last word on it, is from
export function seenAt(page, picture, lastRunAt = null) {
  const ran = page.status !== "source-only" || page.evidence?.some((e) => e.kind === "browser");
  return Math.max(time(picture?.at), ran ? time(lastRunAt) : 0);
}
const changedAt = (page) => Math.max(time(page.lastChange?.at), time(page.behind?.at));

// The pages to picture now: per journey, in tree order, each with the
// address to open (null for a pattern page no picture has an address for)
export function wantedPictures(graph, pictures, { roles = ["guest"], max = MAX_PICTURES } = {}) {
  if (!graph) return [];
  const lastRunAt = graph.lastRun?.at ?? null;
  const targets = [];
  for (const role of roles) {
    for (const page of graph.nodes) {
      if (page.type !== "page" || page.role !== role) continue;
      const picture = pictures.get(pictureKey(role, page.path));
      const seen = seenAt(page, picture, lastRunAt);
      if (seen && seen >= changedAt(page)) continue;
      const known = picture?.url ?? page.evidence?.find((e) => e.kind === "browser" && e.url)?.url ?? null;
      targets.push({ role, path: page.path, url: page.path.includes(":") ? (known ? new URL(known).pathname : null) : page.path, label: page.label });
    }
  }
  return targets.slice(0, max);
}

// The pictures onto a fresh graph. A picture newer than the last CLI run's
// view of its page replaces it; an older one leaves the run's in place
export function applyPictures(graph, pictures) {
  if (!graph || !pictures?.size) return graph;
  const named = [];
  for (const page of graph.nodes) {
    if (page.type !== "page") continue;
    const p = pictures.get(pictureKey(page.role, page.path));
    if (!p) continue;
    if (seenAt(page, null, graph.lastRun?.at) >= time(p.at)) continue;
    const source = page.evidence.filter((e) => e.kind !== "browser");
    if (p.status === "captured") {
      const { url, screenshot, summary, profiles, outcomes, elements, at } = p;
      Object.assign(page, { status: "observed", reason: null, evidence: [...source, { kind: "browser", url, screenshot, summary, ...(profiles ? { profiles } : {}), ...(outcomes ? { outcomes } : {}), ...(elements ? { elements } : {}), at, live: true }] });
      // Named by its heading, as a run names it; a pattern page keeps the
      // name its path gives, since one record's title would name them all
      if (p.heading && page.path !== "/" && !page.path.includes(":")) named.push([page, p.heading]);
    } else if (p.status === "gate") Object.assign(page, { status: "blocked", reason: "Sign-in gate", evidence: source });
    else if (p.status === "redirected") Object.assign(page, { status: "observed", reason: `Redirects to ${p.landed}`, evidence: source });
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
  return graph;
}

// Opens each target and calls onPicture(entry) as each one is done: first
// every page at desktop, then each captured one at tablet and phone. Stops
// between pages once stopped() says so. onProgress(done, total, phase)
// counts the pages with an address (a pattern page joins when a link gives
// it one), then "sizes". Returns the entries
export async function takePictures({ baseUrl, targets, out, root = null, settings = {}, sessions = {}, routes = [], onPicture = () => {}, onProgress = () => {}, stopped = () => false, launch = launchBrowser }) {
  if (!targets.length) return [];
  await mkdir(join(out, "shots"), { recursive: true });
  const routeFor = routeResolver(routes.length ? routes : targets.map((t) => ({ path: t.path })));
  const watch = { blocked: [], uncovered: new Set() };
  const guard = (context) => guardWrites(context, { reads: settings.reads ?? [], writeHosts: settings.writeHosts ?? [] }, watch);
  const stamp = Date.now().toString(36);
  const fileFor = (role, path, size) => `shots/live-${role}-${hash(path)}-${stamp}-${size}.png`.replace(/[^a-z0-9_./-]/gi, "-");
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
          const at = new Date().toISOString();
          let entry;
          try {
            await page.goto(new URL(target.url, baseUrl).href, { waitUntil: "domcontentloaded", timeout: 15000 });
            await page.waitForLoadState("networkidle", { timeout: 2000 }).catch(() => {});
            const s = await snapshot(page);
            const failed = failureOf(s, answered.get(s.path), notFound);
            if (failed) entry = { role, path: target.path, status: "failed", reason: failed, at };
            else if (s.gate) entry = { role, path: target.path, status: "gate", at };
            else if (routeFor(s.path) !== target.path) entry = { role, path: target.path, status: "redirected", landed: s.path, at };
            else {
              const shot = fileFor(role, target.path, "desktop");
              await page.screenshot({ path: join(out, shot), animations: "disabled" });
              if (!(await exists(join(out, shot)))) throw new Error("The screenshot wasn't saved");
              const elements = await recordElements(page, root);
              entry = {
                role, path: target.path, status: "captured", at, url: s.url, screenshot: shot, heading: s.heading || null, summary: s.text.slice(0, 180),
                profiles: { desktop: shot }, outcomes: { desktop: { status: "captured" } }, ...(elements ? { elements: { desktop: elements } } : {}),
              };
              if (pending.size) {
                const links = await page.locator("a[href]").evaluateAll((els) => els.map((a) => a.href)).catch(() => []);
                for (const href of links) {
                  let u;
                  try { u = new URL(href); } catch { continue; }
                  if (u.origin !== new URL(baseUrl).origin) continue;
                  const path = u.pathname.replace(/\/+$/, "") || "/";
                  const waiting = pending.get(routeFor(path));
                  if (waiting) { pending.delete(waiting.path); queue.push({ ...waiting, url: path }); total++; }
                }
              }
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
    // Tablet and phone, one page at a time, each entry updated once both are in
    const sized = done.filter((e) => e.status === "captured");
    let sizedCount = 0;
    if (sized.length) onProgress(0, sized.length, "sizes");
    for (const entry of sized) {
      if (stopped()) break;
      const node = { path: new URL(entry.url).pathname.replace(/\/+$/, "") || "/", label: entry.heading };
      for (const profile of PROFILES.slice(1)) {
        const result = await captureOne(browser, { node, evidence: { url: entry.url } }, profile, {
          out, root, role: entry.role, storageState: sessions[entry.role] ?? null, settings, watch, shotName: (p) => fileFor(entry.role, entry.path, p.name),
        });
        if (result.screenshot) entry.profiles[profile.name] = result.screenshot;
        if (result.elements) (entry.elements ??= {})[profile.name] = result.elements;
        entry.outcomes[profile.name] = result.screenshot ? { status: "captured" } : { status: result.status, reason: result.reason };
      }
      onPicture(entry);
      onProgress(++sizedCount, sized.length, "sizes");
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

// Walks one journey of a running local app in a browser: follows same-origin
// links, clicks controls that only change local UI (tabs, toggles, menus,
// never anything that saves, sends or signs out), then visits the source
// routes no link reached. Records pages, interface states, the transitions
// between them and a screenshot of each. Bounded by maxPages and maxStates
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { contextOptions, launchBrowser } from "./browser.mjs";
import { firstLine } from "./util.mjs";
import { guardWrites, blockedText } from "./tests/run.mjs";
import { recordElements } from "./elements.mjs";

const SAFE_BUTTON = /^(?:menu|open|close|show|hide|expand|collapse|filter|sort|tab|preview|back|next|previous|settings|sidebar|account|more|view|details|all|drafts|published|ideas|trending|monitoring)$/i;
const UNSAFE = /save|delete|remove|publish|send|submit|create|update|sign.?out|log.?out|google|pay|checkout|archive|reset|run|start/i;
// A page whose text offers only a provider sign-in is a gate, not content
const SIGN_IN_GATE = /continue with (?:google|github|apple|microsoft)|sign in with (?:your )?(?:google|github|apple|microsoft)(?: account)?/i;
const NOT_FOUND = /\b404\b|not found|could ?n[o']t (?:be )?find|does ?n[o']t exist|no such page/i;
const hash = (value) => createHash("sha1").update(value).digest("hex").slice(0, 12);
const compact = (s) => s.replace(/\s+/g, " ").trim();

function normalizedPath(url, base) {
  const u = new URL(url, base);
  if (u.origin !== new URL(base).origin) return null;
  return u.pathname.replace(/\/+$/, "") || "/";
}

export async function snapshot(page) {
  const url = page.url();
  const text = compact((await page.locator("body").innerText({ timeout: 5000 }).catch(() => "")).slice(0, 1200));
  const heading = compact(await page.locator("h1,h2,[role=heading]").first().innerText({ timeout: 250 }).catch(() => ""));
  const dialog = compact(await page.locator("[role=dialog]:visible").first().innerText({ timeout: 250 }).catch(() => ""));
  const selected = await page.locator('[role="tab"][aria-selected="true"]').allTextContents().catch(() => []);
  const gate = SIGN_IN_GATE.test(text);
  return { url, path: new URL(url).pathname.replace(/\/+$/, "") || "/", heading, text, dialog, selected: selected.map(compact), gate, key: hash([heading, dialog, selected.join("|"), text.slice(0, 500)].join("|")) };
}

// The last HTTP status each address answered with. A server's error page
// renders, but the page it stands in for was never opened
export function watchAnswers(page, baseUrl) {
  const answered = new Map();
  page.on("response", (response) => {
    const request = response.request();
    try { if (!request.isNavigationRequest() || request.frame() !== page.mainFrame()) return; } catch { return; }
    const path = normalizedPath(response.url(), baseUrl);
    if (path) answered.set(path, response.status());
  });
  return answered;
}

// Single-page apps answer every address with 200 and draw their own
// not-found screen. An address nobody declared shows what that screen
// looks like; a route showing the same screen was not opened either.
// Routes named for the not-found page itself keep it
export async function notFoundProbe(page, baseUrl) {
  try {
    await page.goto(new URL(`/__vibegarden-no-such-page-${Date.now().toString(36)}`, baseUrl).href, { waitUntil: "domcontentloaded", timeout: 15000 });
    await page.waitForLoadState("networkidle", { timeout: 2000 }).catch(() => {});
    const probe = await snapshot(page);
    return NOT_FOUND.test(`${probe.heading} ${probe.text.slice(0, 300)}`) ? probe : null;
  } catch { return null; /* no probe: only HTTP errors count */ }
}

// Why a screen doesn't count as its page opened, or null when it does
export function failureOf(s, status, notFound) {
  if (status >= 400) return `Answered HTTP ${status}`;
  // Same screen, or the same not-found heading when a dev overlay or
  // badge changes the rest of the text
  const same = notFound && (s.key === notFound.key || (notFound.heading && s.heading === notFound.heading && NOT_FOUND.test(`${s.heading} ${s.text.slice(0, 300)}`)));
  if (same && !/(?:^|\/)(?:404|not-?found)(?:\/|$)/i.test(s.path)) return "Showed the app's not-found page";
  return null;
}

// Arriving at an address is a page, whatever tab it opens on; a control that
// changes the screen without leaving the address makes an interface state
function nodeFromSnap(s, role, shot, arrived) {
  return { id: s.gate ? `${role}:auth-gate:${s.key}` : `${role}:${s.path}:${s.key}`, role, type: s.gate || !arrived ? "state" : "page", path: s.gate ? "/" : s.path, label: s.gate ? "Sign in" : (s.dialog ? s.dialog.slice(0, 70) : (s.heading || s.path)), status: "observed", evidence: [{ kind: "browser", url: s.url, screenshot: shot, summary: s.text.slice(0, 180) }], gate: s.gate };
}

export async function exploreRole({ baseUrl, root = null, role, storageState, startPaths = [], verifyText = null, out, routes, maxPages = 30, maxStates = 80, settings = {}, watch = { blocked: [], uncovered: new Set() } }) {
  const log = (...values) => { if (process.env.VIBEGARDEN_DEBUG === "1") console.error("[vibegarden]", ...values); };
  const browser = await launchBrowser();
  // Pinned like the tests' browser, but on real time: no clock is installed
  const context = await browser.newContext({ ...(storageState ? { storageState } : {}), ...contextOptions(settings) });
  // Behind the tests' guard: a click that would save is dropped and counted
  const blocked = [];
  await guardWrites(context, { reads: settings.reads ?? [], writeHosts: settings.writeHosts ?? [] }, { blocked, uncovered: watch.uncovered });
  const page = await context.newPage();
  const nodes = new Map();
  const edges = [];
  const attempted = new Map();
  const errors = [];
  const queued = [...new Set(["/", ...startPaths])];
  const seenPaths = new Set();
  let verified = false;
  const shotDir = join(out, "shots");
  await mkdir(shotDir, { recursive: true });
  let capped = false;
  const answered = watchAnswers(page, baseUrl);
  const notFound = await notFoundProbe(page, baseUrl);
  const httpError = (s) => failureOf(s, answered.get(s.path), notFound);
  async function capture(s, arrived) {
    const name = `${role}-${nodes.size + 1}-${s.key}.png`.replace(/[^a-z0-9_.-]/gi, "-");
    const shot = `shots/${name}`;
    // Named only once it is saved: a failed screenshot is no picture
    const saved = await page.screenshot({ path: join(out, shot), animations: "disabled" }).then(() => true, () => false);
    const n = nodeFromSnap(s, role, saved ? shot : null, arrived);
    if (nodes.has(n.id)) return n;
    // The parts of the picture, in the same state, for Point and ask. Only
    // the picture the node keeps gets them
    const elements = saved ? await recordElements(page, root) : null;
    if (elements) n.evidence[0].elements = { desktop: elements };
    nodes.set(n.id, n);
    return n;
  }
  try {
    log("explore", role, baseUrl);
    while (queued.length && seenPaths.size < maxPages && nodes.size < maxStates) {
      const path = queued.shift();
      log("visit", path, "queued", queued.length);
      if (seenPaths.has(path)) continue;
      seenPaths.add(path);
      try {
        await page.goto(new URL(path, baseUrl).href, { waitUntil: "domcontentloaded", timeout: 15000 });
        await page.waitForLoadState("networkidle", { timeout: 2000 }).catch(() => {});
        const start = await snapshot(page);
        const failed = httpError(start);
        if (failed) { attempted.set(path, { error: failed }); continue; }
        if (verifyText && startPaths.includes(path) && start.text.toLowerCase().includes(verifyText.toLowerCase())) verified = true;
        attempted.set(path, { gate: start.gate, actualPath: start.path, key: start.key });
        const from = await capture(start, true);
        log("captured", path, start.key, "gate", start.gate);
        if (start.gate && role !== "guest") { errors.push(`${role}: ${path} reached the sign-in gate`); continue; }
        const links = await page.locator("a[href]").evaluateAll((els) => els.map((a, index) => ({ index, href: a.href, name: (a.getAttribute("aria-label") || a.textContent || "").trim().slice(0, 90) })));
        for (const link of links.slice(0, 30)) {
          log("link", link.name, link.href);
          const target = normalizedPath(link.href, baseUrl);
          if (target && !seenPaths.has(target) && !queued.includes(target)) queued.push(target);
          if (!target || target === start.path) continue;
          try {
            await page.goto(new URL(path, baseUrl).href, { waitUntil: "domcontentloaded", timeout: 12000 });
            await page.locator("a[href]").nth(link.index).click({ timeout: 2500 });
            await page.waitForLoadState("networkidle", { timeout: 1500 }).catch(() => {});
            const after = await snapshot(page);
            if (httpError(after)) throw new Error(httpError(after));
            const to = await capture(after, after.path !== start.path);
            log("clicked link", link.name, after.path);
            edges.push({ from: from.id, to: to.id, role, action: link.name || "Open link", status: "observed", evidence: [{ kind: "browser-action", url: start.url, screenshot: to.evidence[0].screenshot }] });
          } catch {
            edges.push({ from: from.id, targetPath: target, role, action: link.name || "Open link", status: "source-only", evidence: [{ kind: "browser-control", url: start.url, screenshot: from.evidence[0].screenshot }] });
          }
        }
        await page.goto(new URL(path, baseUrl).href, { waitUntil: "domcontentloaded", timeout: 12000 });
        const controls = await page.locator('button,[role="tab"]').evaluateAll((els) => els.map((el, i) => ({ index: i, name: (el.getAttribute("aria-label") || el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 90), role: el.getAttribute("role"), expanded: el.getAttribute("aria-expanded") })));
        for (const control of controls.slice(0, 30)) {
          log("control", control.name);
          if (nodes.size >= maxStates) { capped = true; break; }
          if (UNSAFE.test(control.name) || !(control.role === "tab" || control.expanded !== null || SAFE_BUTTON.test(control.name))) continue;
          try {
            await page.goto(new URL(path, baseUrl).href, { waitUntil: "domcontentloaded", timeout: 12000 });
            await page.waitForLoadState("networkidle", { timeout: 1500 }).catch(() => {});
            const before = await snapshot(page);
            await page.locator('button,[role="tab"]').nth(control.index).click({ timeout: 2500 });
            await page.waitForTimeout(150);
            const after = await snapshot(page);
            if (httpError(after)) continue;
            if (before.key !== after.key || before.path !== after.path) {
              const to = await capture(after, after.path !== before.path);
              edges.push({ from: from.id, to: to.id, role, action: control.name || "Open control", status: "observed", evidence: [{ kind: "browser-action", url: before.url, screenshot: to.evidence[0].screenshot }] });
              if (!seenPaths.has(after.path) && !queued.includes(after.path)) queued.push(after.path);
            }
          } catch { /* a changed or disabled control is not evidence */ }
        }
      } catch (error) {
        log("visit error", path, firstLine(error));
        attempted.set(path, { error: firstLine(error) });
        errors.push(`${role}: ${path}: ${firstLine(error)}`);
      }
    }
    if (queued.length || seenPaths.size >= maxPages || nodes.size >= maxStates) capped = true;
    for (const route of routes) {
      if (route.path.includes(":")) continue;
      if (!seenPaths.has(route.path) && !queued.includes(route.path)) queued.push(route.path);
    }
    // Direct visits cover source routes not reachable through links. They are
    // attempted after the bounded crawl and do not manufacture transitions.
    const direct = queued.filter((p) => !seenPaths.has(p));
    const room = Math.max(0, maxPages - seenPaths.size);
    if (direct.length > room) capped = true;
    for (const path of direct.slice(0, room)) {
      log("direct", path);
      try {
        await page.goto(new URL(path, baseUrl).href, { waitUntil: "domcontentloaded", timeout: 12000 });
        await page.waitForLoadState("networkidle", { timeout: 1500 }).catch(() => {});
        const snap = await snapshot(page);
        const failed = httpError(snap);
        if (failed) { attempted.set(path, { error: failed }); continue; }
        if (verifyText && startPaths.includes(path) && snap.text.toLowerCase().includes(verifyText.toLowerCase())) verified = true;
        attempted.set(path, { gate: snap.gate, actualPath: snap.path, key: snap.key });
        if (!snap.gate || role === "guest") await capture(snap, true);
      } catch (error) { attempted.set(path, { error: firstLine(error) }); }
    }
  } finally {
    for (const b of blocked) log("dropped a save", blockedText(b));
    watch.blocked.push(...blocked);
    log("closing browser");
    await browser.close();
  }
  return { role, nodes: [...nodes.values()], edges, attempted: Object.fromEntries(attempted), errors, capped, verified };
}

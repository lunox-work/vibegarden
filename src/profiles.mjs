// Every page a journey opened, at three screen sizes. The crawl's own
// screenshot is the desktop one; tablet and phone open the same concrete
// address again in a fresh context each, on one browser, a few at a time.
// These are responsive Chromium views: the viewport changes, at scale 1,
// with no touch or mobile emulation, so a layout's own breakpoints decide
// what shows. Each slot ends with an outcome, and an image is named only
// once its file exists
import { createHash } from "node:crypto";
import { mkdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { contextOptions, launchBrowser } from "./browser.mjs";
import { firstLine } from "./util.mjs";
import { routeResolver } from "./graph.mjs";
import { guardWrites } from "./tests/run.mjs";
import { recordElements } from "./elements.mjs";

export const PROFILES = [
  { name: "desktop", viewport: { width: 1280, height: 800 } },
  { name: "tablet", viewport: { width: 768, height: 1024 } },
  { name: "phone", viewport: { width: 390, height: 844 } },
];
const READY_MS = 5000;
const hash = (value) => createHash("sha1").update(value).digest("hex").slice(0, 10);
const exists = (path) => stat(path).then((s) => s.size > 0, () => false);
const pathOf = (url) => new URL(url).pathname.replace(/\/+$/, "") || "/";

// The pages to capture: one per journey and route, at the first concrete
// address the crawl opened for it (/items/1 for /items/:id), so two runs
// from the same data pick the same one. Interface states and sign-in gates
// stay out: a tab or a dialog belongs to a test's replay
export function captureTargets(run, routes = []) {
  const routeFor = routeResolver(routes);
  const seen = new Set(), targets = [];
  for (const node of run.nodes) {
    const shot = node.evidence?.find((e) => e.kind === "browser");
    const route = routeFor(node.path);
    if (node.type !== "page" || node.gate || !shot?.url || seen.has(route)) continue;
    seen.add(route);
    targets.push({ node, evidence: shot });
  }
  return targets;
}

// One page at one size: open it, wait for the load, the fonts and the
// heading the crawl saw, then save the picture. The live garden's own
// pictures (pictures.mjs) name their files themselves
export async function captureOne(browser, { node, evidence }, profile, { out, root, role, storageState, settings, watch, shotName = null }) {
  const context = await browser.newContext({ ...(storageState ? { storageState } : {}), ...contextOptions(settings), viewport: profile.viewport, deviceScaleFactor: 1, isMobile: false, hasTouch: false });
  try {
    // Opening a page can save too (an analytics beacon, a visit counter)
    await guardWrites(context, { reads: settings.reads ?? [], writeHosts: settings.writeHosts ?? [] }, watch);
    const page = await context.newPage();
    await page.goto(evidence.url, { waitUntil: "domcontentloaded", timeout: 15000 });
    await page.waitForLoadState("networkidle", { timeout: 2000 }).catch(() => {});
    const landed = pathOf(page.url());
    if (landed !== node.path) return { status: "redirected", reason: `Went to ${landed} instead` };
    const missing = [];
    const fonts = await page.evaluate(() => Promise.race([document.fonts.ready.then(() => true), new Promise((r) => setTimeout(() => r(false), 3000))])).catch(() => false);
    if (!fonts) missing.push("the fonts didn't finish loading");
    if (node.label && node.label !== node.path) {
      // Visible ones only: a phone's hidden menu often repeats the heading
      const heading = page.getByRole("heading", { name: node.label, exact: true }).or(page.getByText(node.label, { exact: true })).filter({ visible: true }).first();
      if (!(await heading.waitFor({ state: "visible", timeout: READY_MS }).then(() => true, () => false))) missing.push(`“${node.label}” didn't show within ${READY_MS / 1000} s`);
    }
    if (missing.length) return { status: "timeout", reason: missing.join("; ") };
    const shot = shotName?.(profile) ?? `shots/${role}-${hash(node.path)}-${profile.name}.png`.replace(/[^a-z0-9_./-]/gi, "-");
    await page.screenshot({ path: join(out, shot), animations: "disabled" });
    if (!(await exists(join(out, shot)))) return { status: "failed", reason: "The screenshot wasn't saved" };
    return { status: "captured", screenshot: shot, elements: await recordElements(page, root) };
  } catch (error) {
    return { status: "failed", reason: firstLine(error) };
  } finally {
    await context.close().catch(() => {});
  }
}

// Adds `profiles` (name → screenshot) and `outcomes` (name → { status,
// reason }) to each captured page's browser evidence, and returns what the
// run captured for the report
export async function captureProfiles({ runs, routes = [], configured = [], out, root = null, settings = {}, concurrency = 3, say = () => {}, watch = { blocked: [], uncovered: new Set() } }) {
  const jobs = [];
  for (const run of runs) {
    const storageState = configured.find((r) => r.name === run.role)?.storageState;
    for (const target of captureTargets(run, routes)) {
      const desktop = target.evidence.screenshot && (await exists(join(out, target.evidence.screenshot)));
      target.evidence.profiles = desktop ? { desktop: target.evidence.screenshot } : {};
      target.evidence.outcomes = { desktop: desktop ? { status: "captured" } : { status: "failed", reason: "The crawl's screenshot wasn't saved" } };
      for (const profile of PROFILES.slice(1)) jobs.push({ target, profile, role: run.role, storageState });
    }
  }
  const summary = { profiles: PROFILES.map((p) => ({ name: p.name, viewport: p.viewport, deviceScaleFactor: 1, touch: false, mobile: false })), browser: null, slots: 0, captured: 0 };
  if (!jobs.length) return summary;
  await mkdir(join(out, "shots"), { recursive: true });
  say(`Opening pages at tablet and phone sizes (${jobs.length / 2})…`);
  const browser = await launchBrowser();
  summary.browser = `${browser.browserType().name()} ${browser.version()}`;
  try {
    let next = 0;
    const worker = async () => {
      while (next < jobs.length) {
        const { target, profile, role, storageState } = jobs[next++];
        const result = await captureOne(browser, target, profile, { out, root, role, storageState, settings, watch });
        if (result.screenshot) target.evidence.profiles[profile.name] = result.screenshot;
        if (result.elements) (target.evidence.elements ??= {})[profile.name] = result.elements;
        target.evidence.outcomes[profile.name] = result.screenshot ? { status: "captured" } : { status: result.status, reason: result.reason };
      }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, jobs.length) }, worker));
  } finally {
    await browser.close();
  }
  // In profile order, whichever finished first, so two runs write the same
  const ordered = (map) => Object.fromEntries(PROFILES.filter((p) => map[p.name]).map((p) => [p.name, map[p.name]]));
  for (const run of runs) for (const { evidence } of captureTargets(run, routes)) {
    evidence.profiles = ordered(evidence.profiles);
    evidence.outcomes = ordered(evidence.outcomes);
    if (evidence.elements) evidence.elements = ordered(evidence.elements);
    summary.slots += PROFILES.length;
    summary.captured += Object.keys(evidence.profiles ?? {}).length;
  }
  return summary;
}

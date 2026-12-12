// A page at one screen size. The garden's pictures (pictures.mjs) take the
// desktop one themselves; tablet and phone open the same concrete address
// again in a fresh context each. These are responsive Chromium views: the
// viewport changes, at scale 1, with no touch or mobile emulation, so a
// layout's own breakpoints decide what shows. Each size ends with an
// outcome, and an image is named only once its file exists
import { join } from "node:path";
import { contextOptions } from "./browser.mjs";
import { firstLine, hasFile, shortHash } from "./util.mjs";
import { guardWrites } from "./guard.mjs";
import { recordElements } from "./elements.mjs";

export const PROFILES = [
  { name: "desktop", viewport: { width: 1280, height: 800 } },
  { name: "tablet", viewport: { width: 768, height: 1024 } },
  { name: "phone", viewport: { width: 390, height: 844 } },
];
const READY_MS = 5000;
const pathOf = (url) => new URL(url).pathname.replace(/\/+$/, "") || "/";

// One page at one size: open it, wait for the load, the fonts and the
// heading the desktop picture saw, then save the picture. The garden's
// pictures name their files themselves (shotName)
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
    const shot = shotName?.(profile) ?? `shots/${role}-${shortHash(node.path)}-${profile.name}.png`.replace(/[^a-z0-9_./-]/gi, "-");
    await page.screenshot({ path: join(out, shot), animations: "disabled" });
    if (!(await hasFile(join(out, shot)))) return { status: "failed", reason: "The screenshot wasn't saved" };
    return { status: "captured", screenshot: shot, elements: await recordElements(page, root) };
  } catch (error) {
    return { status: "failed", reason: firstLine(error) };
  } finally {
    await context.close().catch(() => {});
  }
}

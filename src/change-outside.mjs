// What a historical page asks of other sites. Ads and trackers never load:
// opening an old page is nobody's visit, and an ad is another one each time.
// A picture, font, style or script is fetched once and given to every page
// that asks, so a slow site holds up one page rather than all of them.
import { createKept } from "./change-shot.mjs";
import { LOCAL_HOSTS } from "./util.mjs";

const TRACKERS = /(?:^|\.)(?:doubleclick\.net|googlesyndication\.com|googleadservices\.com|adtrafficquality\.google|googletagmanager\.com|googletagservices\.com|google-analytics\.com|analytics\.google\.com|connect\.facebook\.net|hotjar\.com|clarity\.ms|segment\.(?:com|io)|mixpanel\.com|amplitude\.com|fullstory\.com|posthog\.com|plausible\.io|bat\.bing\.com|snap\.licdn\.com|analytics\.tiktok\.com)$/i;
export const isTracker = (url) => TRACKERS.test(url.hostname);

const SHARED = new Set(["image", "font", "stylesheet", "script"]);
const LONGEST = 8000, AGAIN = 60_000;

// outside(route): answers it, or false for one that goes its own way
export function createOutside() {
  const kept = createKept(async (key, route, taking) => {
    taking();
    try {
      const response = await route.fetch({ timeout: LONGEST });
      const { "content-encoding": _, "content-length": __, "set-cookie": ___, ...headers } = response.headers();
      return { status: response.status(), headers, body: await response.body() };
    } catch (error) {
      // The page that asked was closed: that says nothing of the site
      if (/closed|disposed/i.test(String(error?.message))) throw error;
      return { failed: Date.now(), body: Buffer.alloc(1) };
    }
  }, { size: ({ body }) => body.length, good: ({ failed, status }) => (failed ? Date.now() - failed < AGAIN : status < 400) });
  return async (route) => {
    const request = route.request(), url = new URL(request.url());
    if (!/^https?:$/.test(url.protocol) || LOCAL_HOSTS.has(url.hostname)) return false;
    if (isTracker(url)) { await route.abort("blockedbyclient"); return true; }
    const sent = request.headers();
    if (request.method() !== "GET" || !SHARED.has(request.resourceType()) || sent.authorization || sent.range) return false;
    const key = `${request.resourceType()} ${url.href}`;
    let found = null;
    // One that waited on a page since closed asks for itself
    for (let mine = false; !found && !mine;) found = await kept(key, route, () => { mine = true; }).catch(() => null);
    if (!found || found.failed) { await route.abort("failed").catch(() => {}); return true; }
    // Allowed to the page that asked, whose port is another each time
    const headers = { ...found.headers, ...(found.headers["access-control-allow-origin"] && sent.origin ? { "access-control-allow-origin": sent.origin } : {}) };
    await route.fulfill({ status: found.status, headers, body: found.body }).catch(() => {});
    return true;
  };
}

// One browser for the whole corpus run, and for each app a view of it that
// reaches this machine alone: every request to another host is answered by
// a stand-in here where one is named for it (a hosted Supabase project), or
// else dropped and its host noted (sent.elsewhere). A garden given the view
// closes only the contexts it made, never the browser.
import { launchBrowser } from "../../src/browser.mjs";
import { LOCAL_HOSTS } from "../../src/util.mjs";

const local = (url) => { try { const u = new URL(url); return !/^https?:$/.test(u.protocol) || LOCAL_HOSTS.has(u.hostname) || u.hostname.endsWith(".localhost"); } catch { return true; } };
// A hosted Supabase project's address, answered by the stand-in
export const SUPABASE_HOST = /^[a-z0-9]{20}\.supabase\.co$/;
// The address a single-page app is given for its Supabase project: one a
// page's own Content-Security-Policy lets it reach, which no request from
// the corpus's browser ever leaves this machine for (fenced answers it)
export const MADE_UP_SUPABASE = "https://corpusstandin0000000.supabase.co";

export function sharedBrowser() {
  let going = null;
  return {
    get: () => (going ??= launchBrowser({ installs: false })),
    async close() { const b = await going?.catch(() => null); await b?.close().catch(() => {}); },
  };
}

// elsewhere: a Set the hosts are added to. standIn(url): the local address
// that answers for a request to another host, or null; the request's path
// goes after it, after any path of its own
export async function fenced(context, { elsewhere, standIn = () => null }) {
  await context.route((url) => !local(url.href), async (route) => {
    const request = route.request(), url = new URL(request.url()), to = standIn(url);
    if (!to) { elsewhere.add(url.hostname); return route.abort("blockedbyclient"); }
    try {
      const headers = { ...request.headers() };
      delete headers.host;
      // The stand-in's address, and any path it gives (Firebase's emulator
      // answers each host under a path of its own), then the request's
      const response = await fetch(`${String(to).replace(/\/$/, "")}${url.pathname}${url.search}`, { method: request.method(), headers, body: ["GET", "HEAD"].includes(request.method()) ? undefined : request.postDataBuffer() ?? undefined, redirect: "manual" });
      const body = Buffer.from(await response.arrayBuffer());
      const back = Object.fromEntries([...response.headers].filter(([k]) => !/^(?:content-encoding|content-length|transfer-encoding|connection)$/i.test(k)));
      return route.fulfill({ status: response.status, headers: back, body });
    } catch { return route.abort("connectionrefused").catch(() => {}); }
  });
  return context;
}

// A view of the shared browser for one app: { launch, elsewhere }. launch is
// what createGarden takes: each call gives the same view
export function viewFor(shared, { standIn = () => null } = {}) {
  const elsewhere = new Set(), mine = new Set();
  let view = null;
  const make = async () => {
    const browser = await shared.get();
    const newContext = async (options) => { const c = await fenced(await browser.newContext(options), { elsewhere, standIn }); mine.add(c); c.on("close", () => mine.delete(c)); return c; };
    return new Proxy(browser, {
      get(target, key) {
        if (key === "newContext") return newContext;
        if (key === "newPage") return async (options) => (await newContext(options)).newPage();
        if (key === "close") return async () => { await Promise.all([...mine].map((c) => c.close().catch(() => {}))); };
        if (key === "contexts") return () => [...mine];
        const value = Reflect.get(target, key);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
  };
  return { launch: () => (view ??= make()), elsewhere, close: async () => { await Promise.all([...mine].map((c) => c.close().catch(() => {}))); } };
}

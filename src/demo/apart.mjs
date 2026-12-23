// A demo login kept apart from the app's own server: its made-up cookies are
// in the page alone, where the app's code reads them, and never in the
// browser's store, so no request can carry one. Taking them off each request
// can't be relied on: the browser puts its store's cookies back on every one
// it sends (Playwright's fallback ignores a changed Cookie header, and its
// fetch adds the store's where there is none).
//
// Used where a server the garden doesn't answer for could pass them on to its
// backend, or draw a page over its data for them: any builder's preview, and
// an app whose pages are drawn in the browser alone (apart in openDemo).
// What a page's own code sets goes no further either (a role read off the
// made-up profile and kept in a cookie, a token under a name of the app's).
//
// pageCookies is sent to the page as it is, so it uses nothing from outside
// it. cookies: { name, value } each, there when the app first looks. What the
// page sets or clears lasts for its tab, as a cookie would: a page that sets
// one and loads itself again finds it
export function pageCookies({ origin, cookies }) {
  if (location.origin !== origin) return;
  const KEY = "vibegarden:cookies", { getItem, setItem } = Storage.prototype, { parse, stringify } = JSON;
  const real = Object.getOwnPropertyDescriptor(Document.prototype, "cookie");
  let written = new Map();
  try { written = new Map(parse(getItem.call(sessionStorage, KEY) ?? "[]")); } catch { /* another's */ }
  const split = (text) => { const at = text.indexOf("="); return at < 0 ? ["", text.trim()] : [text.slice(0, at).trim(), text.slice(at + 1).trim()]; };
  const all = () => {
    const held = new Map(real.get.call(document).split("; ").filter(Boolean).map(split));
    for (const { name, value } of cookies) held.set(name, value);
    for (const [name, value] of written) { if (value === null) held.delete(name); else held.set(name, value); }
    return held;
  };
  const write = (name, value) => { written.set(name, value); try { setItem.call(sessionStorage, KEY, stringify([...written])); } catch { /* full */ } };
  Object.defineProperty(Document.prototype, "cookie", {
    configurable: true, enumerable: true,
    get() { return [...all()].map(([name, value]) => (name ? `${name}=${value}` : value)).join("; "); },
    set(text) {
      const [pair, ...rest] = String(text).split(";"), [name, value] = split(pair), said = new Map(rest.map(split).map(([k, v]) => (k ? [k.toLowerCase(), v] : [v.toLowerCase(), ""])));
      const gone = said.has("max-age") ? Number(said.get("max-age")) <= 0 : Date.parse(said.get("expires") ?? "") <= Date.now();
      write(name, gone ? null : value);
    },
  });
  if (typeof CookieStore !== "function") return;
  const named = (asked) => (typeof asked === "object" && asked ? asked.name : asked), list = (name) => [...all()].filter(([n]) => name === undefined || n === name).map(([n, value]) => ({ name: n, value }));
  Object.assign(CookieStore.prototype, {
    async get(asked) { return list(named(asked))[0] ?? null; },
    async getAll(asked) { return list(named(asked)); },
    async set(asked, value) { const one = typeof asked === "object" ? asked : { name: asked, value }; write(one.name, one.expires && Number(one.expires) <= Date.now() ? null : String(one.value)); },
    async delete(asked) { write(named(asked), null); },
  });
}

// Whether something on its way to a server holds the made-up token, or one of
// the made-up cookies whole. mark: the token's last part
export function tellsOf(mark, cookies) {
  const long = cookies.map((c) => c.value).filter((v) => v.length > 20);
  return (said) => { const text = typeof said === "string" ? said : Buffer.from(said ?? "").toString("latin1"); return text.includes(mark) || long.some((v) => text.includes(v) || text.includes(encodeURIComponent(v))); };
}

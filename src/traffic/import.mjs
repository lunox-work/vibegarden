import { routeMatcher } from "../routes/paths.mjs";

const metrics = new Set(["pageViews", "requests", "sessions", "visitors"]);
const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const object = (x) => x && typeof x === "object" && !Array.isArray(x);
const word = (x, limit = 120) => typeof x === "string" && x.trim() && x.length <= limit && !/[\x00-\x1f\x7f]/.test(x);
const integer = (x) => Number.isSafeInteger(x) && x >= 0;

function timestamp(value) {
  if (typeof value !== "string") return NaN;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return NaN;
  const date = value.slice(0, 10);
  const midnight = new Date(`${date}T00:00:00Z`);
  if (!Number.isFinite(+midnight) || midnight.toISOString().slice(0, 10) !== date) return NaN;
  return Date.parse(value);
}

function manifestOf(input) {
  if (!object(input) || input.version !== 1 || !object(input.manifest)) throw new Error("Expected a version 1 traffic file with a manifest.");
  const { provider, domain, from, to, timezone, kind, metric, sample } = input.manifest;
  if (!word(provider) || !word(domain, 253) || !/^[\w.-]+$/.test(domain)) throw new Error("The traffic manifest needs a provider and application domain.");
  if (!word(timezone)) throw new Error("The traffic manifest needs a time zone.");
  try { new Intl.DateTimeFormat("en", { timeZone: timezone }); } catch { throw new Error("The traffic manifest needs a valid time zone."); }
  const start = timestamp(from), end = timestamp(to);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end) throw new Error("The traffic manifest needs a valid, increasing window with explicit time offsets.");
  if (!["events", "aggregates"].includes(kind)) throw new Error("The traffic manifest kind must be events or aggregates.");
  if (!metrics.has(metric) || (kind === "events" && metric !== "pageViews")) throw new Error("This traffic measure isn't supported for the selected data kind.");
  if (sample !== undefined && !word(sample, 240)) throw new Error("The sample label must be short text.");
  return { provider: provider.trim(), domain: new URL(`https://${domain}`).hostname, from, to, timezone, kind, metric, ...(sample ? { sample } : {}) };
}

function pathOf(value, domain) {
  if (!word(value, 4000) || (!value.startsWith("/") && !/^https?:\/\//i.test(value)) || value.includes("\\")) throw new Error("Expected a path starting with / or an HTTP page URL.");
  const url = new URL(value, `https://${domain}`);
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("Expected an HTTP page URL.");
  if (url.hostname !== domain) return null;
  // Normalise the case of escapes and unescape characters that cannot
  // change where a route segment begins or ends.
  return url.pathname.replace(/%[a-f\d]{2}/gi, (escape) => {
    const char = String.fromCharCode(parseInt(escape.slice(1), 16));
    return /[A-Za-z\d._~-]/.test(char) ? char : escape.toUpperCase();
  }).replace(/\/+$/, "") || "/";
}

function collect(manifest, routes) {
  const exact = new Map(), patterns = [];
  for (const route of new Set(routes)) {
    if (route.split("/").some((part) => part.startsWith(":"))) patterns.push([route, routeMatcher(route)]);
    else {
      const path = pathOf(route, manifest.domain);
      exact.set(path, exact.has(path) ? null : route);
    }
  }
  const totals = { pages: new Map(), sources: new Map(), transitions: new Map(), sameRoute: new Map() };
  const excluded = { unmatched: 0, ambiguous: 0, otherDomain: 0, outsideWindow: 0, duplicates: 0, ambiguousOrder: 0 };
  function match(path) {
    if (path === null) { excluded.otherDomain++; return null; }
    if (exact.has(path)) {
      const route = exact.get(path);
      if (!route) excluded.ambiguous++;
      return route;
    }
    const candidates = patterns.filter(([, matcher]) => matcher.test(path));
    if (candidates.length === 1) return candidates[0][0];
    excluded[candidates.length ? "ambiguous" : "unmatched"]++;
    return null;
  }
  function add(kind, fields, count = 1, combined = true) {
    const set = totals[kind], key = JSON.stringify(fields);
    if (!combined && set.has(key)) throw new Error("Sessions and visitors cannot be added across rows that map to the same route. Supply one measured total per route.");
    const sum = (set.get(key)?.count ?? 0) + count;
    if (!integer(sum)) throw new Error("A traffic total exceeds the supported range.");
    set.set(key, { ...fields, count: sum });
  }
  function result() {
    const ordered = (set) => [...set.entries()].sort(([a], [b]) => compare(a, b)).map(([, value]) => value);
    return { version: 1, manifest, ...Object.fromEntries(Object.entries(totals).map(([kind, set]) => [kind, ordered(set)])), excluded };
  }
  return { match, add, result, excluded };
}

function events(input, manifest, counts) {
  const start = timestamp(manifest.from), end = timestamp(manifest.to), sessions = new Map(), ids = new Map();
  for (const row of input) {
    if (!object(row) || !word(row.sessionId, 512) || (row.eventId !== undefined && !word(row.eventId, 512))
      || (row.sequence !== undefined && !integer(row.sequence)) || (row.source !== undefined && !word(row.source))
      || (row.entry !== undefined && typeof row.entry !== "boolean")) throw new Error("Each event needs a session ID and valid optional event fields.");
    const time = timestamp(row.timestamp);
    if (!Number.isFinite(time)) throw new Error("Each event needs a timestamp with an explicit time offset.");
    if (time < start || time >= end) { counts.excluded.outsideWindow++; continue; }
    const path = pathOf(row.path, manifest.domain);
    const event = { time, path, sequence: row.sequence, entry: row.entry === true, source: row.source?.trim() };
    if (row.eventId) {
      const key = JSON.stringify([row.sessionId, event]);
      if (ids.has(row.eventId)) {
        if (ids.get(row.eventId) !== key) throw new Error("An event ID identifies conflicting rows.");
        counts.excluded.duplicates++;
        continue;
      }
      ids.set(row.eventId, key);
    }
    event.route = counts.match(path);
    if (event.route) counts.add("pages", { path: event.route });
    const session = sessions.get(row.sessionId) ?? [];
    session.push(event);
    sessions.set(row.sessionId, session);
  }
  for (const session of sessions.values()) {
    session.sort((a, b) => a.time - b.time || (a.sequence ?? 0) - (b.sequence ?? 0));
    let previous = null;
    // An ambiguous group is still page-view evidence. It also breaks the
    // chain so there is no invented transition across it.
    for (let i = 0; i < session.length;) {
      let end = i + 1;
      while (end < session.length && session[end].time === session[i].time) end++;
      const group = session.slice(i, end);
      const ordered = group.length === 1 || (group.every((e) => e.sequence !== undefined) && new Set(group.map((e) => e.sequence)).size === group.length);
      if (!ordered) {
        counts.excluded.ambiguousOrder += group.length;
        previous = null;
      }
      for (const event of group) {
        if (event.route && event.entry && event.source) counts.add("sources", { source: event.source, path: event.route });
        if (!ordered) continue;
        if (event.route && previous?.route) {
          if (event.route !== previous.route) counts.add("transitions", { from: previous.route, to: event.route });
          else if (previous.path !== event.path) counts.add("sameRoute", { path: event.route });
        }
        previous = event;
      }
      i = end;
    }
  }
}

function aggregates(input, manifest, counts) {
  const additive = manifest.metric === "pageViews" || manifest.metric === "requests";
  const match = (value) => counts.match(pathOf(value, manifest.domain));
  for (const row of input) {
    if (!object(row) || !integer(row.count)) throw new Error("Each aggregate row needs a non-negative whole count.");
    if (row.type === "page") {
      const path = match(row.path);
      if (path) counts.add("pages", { path }, row.count, additive);
    } else if (row.type === "source") {
      if (!word(row.source)) throw new Error("Each source row needs a source label.");
      const path = row.path === undefined ? null : match(row.path);
      if (path || row.path === undefined) counts.add("sources", { source: row.source.trim(), path }, row.count, additive);
    } else if (row.type === "transition") {
      const start = pathOf(row.from, manifest.domain), end = pathOf(row.to, manifest.domain);
      const from = counts.match(start), to = counts.match(end);
      if (!from || !to) continue;
      if (from === to && start !== end) counts.add("sameRoute", { path: from }, row.count, additive);
      else counts.add("transitions", { from, to }, row.count, additive);
    } else throw new Error("Aggregate row type must be page, source or transition.");
  }
}

export function summarizeTraffic(input, routes) {
  const manifest = manifestOf(input);
  const rows = manifest.kind === "events" ? input.events : input.rows;
  if (!Array.isArray(rows) || rows.length > 250000) throw new Error("Supply a list of at most 250,000 traffic rows.");
  const counts = collect(manifest, routes);
  if (manifest.kind === "events") events(rows, manifest, counts);
  else aggregates(rows, manifest, counts);
  return counts.result();
}

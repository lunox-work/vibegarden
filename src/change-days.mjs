// A day as one change: the app as the day's first commit found it and as its
// last commit left it, so a comparison opens 2 versions a day instead of 2 a
// commit. An experiment (docs/runs/2026-12-21-day-grain.md): the bench's
// --by day, and the garden's list and comparisons when VIBEGARDEN_DAYS=1
// (daysOf below). Off, nothing here is read.

// The local day of a time, "2026-12-04"
export const dayOf = (at) => new Date(at).toLocaleDateString("en-CA");

// Day entries from the history's commit changes (newest first, as the list
// has them): each is the newest commit of its day with the oldest's parent as
// its parent, so both versions come from comparisonVersions as for a commit,
// and the pages and files of every commit of the day. A day with one commit
// is that commit. A day that begins at a commit with no parent has none
export function dayEntries(changes) {
  const days = new Map();
  for (const c of changes) {
    if (c.kind !== "commit" || !c.recipe?.commit) continue;
    const day = dayOf(c.at);
    if (!days.has(day)) days.set(day, []);
    days.get(day).push(c);
  }
  return [...days].map(([day, list]) => {
    const newest = list[0], oldest = list[list.length - 1];
    if (list.length === 1) return { ...newest, day, commits: undefined, count: 1 };
    const byPage = {};
    for (const c of list) for (const [path, share] of Object.entries(c.byPage ?? {})) {
      const into = byPage[path] ??= { files: [] };
      into.files = [...new Set([...(into.files ?? []), ...(share.files ?? [])])];
      if (share.parts) into.parts = [...new Map([...(into.parts ?? []), ...share.parts].map((p) => [`${p.kind}:${p.name}`, p])).values()];
    }
    const files = [...new Map(list.flatMap((c) => c.files ?? []).map((f) => [f.path, f])).values()];
    const union = (key) => [...new Set(list.flatMap((c) => c[key] ?? []))].sort();
    const parts = [...new Map(list.flatMap((c) => c.parts ?? []).map((p) => [`${p.kind}:${p.name}`, p])).values()];
    const { url, commits, ...rest } = newest;
    return {
      ...rest, pages: union("pages"), shared: union("shared"), pagesBehind: union("pagesBehind"), parts, subject: `${day}: ${list.length} commits`, id: `day:${day}`, day, count: list.length, label: `${day}: ${list.length} commits`, labelFrom: "day",
      files, byPage, added: list.reduce((n, c) => n + (c.added ?? 0), 0), removed: list.reduce((n, c) => n + (c.removed ?? 0), 0),
      members: list, recipe: { commit: newest.recipe.commit, ...(oldest.recipe.parent ? { parent: oldest.recipe.parent } : {}) },
    };
  });
}

// A history as the list and the comparisons have it with days on: each day
// of more than one commit is one entry, at its newest commit's place, and
// every other change (a day's only commit, a prompt) is as it was. Off (the
// default) it is the history itself. Worked out once for each list of changes
export const DAYS_ON = () => process.env.VIBEGARDEN_DAYS === "1";
const dayed = new WeakMap();
export function daysOf(history) {
  if (!history?.changes || !DAYS_ON()) return history;
  if (dayed.has(history.changes)) return { ...history, changes: dayed.get(history.changes) };
  // Its commits kept as their ids, labels and times: the list carries a day, not its commits twice
  const slim = (e) => ({ ...e, members: e.members.map(({ id, label, at }) => ({ id, label, at })) });
  const day = new Map(dayEntries(history.changes).filter((e) => e.count > 1).map((e) => [e.day, slim(e)]));
  const inside = (c) => c.kind === "commit" && c.recipe?.commit && day.has(dayOf(c.at));
  const seen = new Set(), changes = [];
  for (const c of history.changes) {
    if (!inside(c)) { changes.push(c); continue; }
    const d = dayOf(c.at);
    if (!seen.has(d)) { seen.add(d); changes.push(day.get(d)); }
  }
  dayed.set(history.changes, changes);
  return { ...history, changes };
}

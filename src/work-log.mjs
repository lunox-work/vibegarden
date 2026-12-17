// What the background work did and where its time went, for the Dev panel
// (src/viewer/dev.js, only with VIBEGARDEN_DEVTOOLS=1): the pages of a
// picture pass (pictures.mjs), the versions and pages of the before and
// after index (change-html.mjs), the runs of the behaviour examples
// (behavior-history.mjs). Everywhere else the work gets NO_LOG, which keeps
// nothing, so it says what it does without asking whether anyone listens.
//
// A log holds rows, newest last. A row is one piece of work: its phases, one
// after another, and the rows under it, which may overlap. A phase's kind
// says whose time it was:
//   app    the app, or a version of it, starting or answering
//   wait   held on purpose: for quiet, for a redirect, for a turn
//   work   Vibegarden's own: a picture, a frozen page, a comparison
//   rows   the rows under it have the time, so it is in no total
// Times are milliseconds from the log's t0 (performance.now)

const ROWS = 60, UNDER = 120;
// A change in a few words: its commit's, or its prompt's
export const changeName = (entry) => (entry?.label ?? entry?.text ?? "").replace(/\s+/g, " ").trim().slice(0, 80) || null;
const round = (ms) => Math.round(ms * 10) / 10;

export const NO_ROW = Object.freeze({ phase() {}, note() {}, say() {}, done() {}, discard() {}, row: () => NO_ROW, ran: false, deep: false });
export const NO_LOG = Object.freeze({ row: () => NO_ROW, say() {}, count() {}, clear() {}, view: () => null });

// max: how many rows are kept; the oldest finished go first, counted
export function createWorkLog({ max = ROWS, t0 = performance.now(), at = Date.now() } = {}) {
  const root = { rows: [], dropped: 0 }, totals = new Map(), counts = new Map();
  let ids = 0, status = null;
  const now = () => round(performance.now() - t0);

  function add(parent, most, label, { detail = null } = {}) {
    const r = { id: ++ids, label, detail, state: null, start: now(), end: null, phases: [], rows: [], dropped: 0 };
    parent.rows.push(r);
    while (parent.rows.length > most) {
      const i = parent.rows.findIndex((x) => x.end !== null);
      if (i < 0) break;
      parent.rows.splice(i, 1);
      parent.dropped++;
    }
    const current = () => { const p = r.phases.at(-1); return p?.end === null ? p : null; };
    function endPhase() {
      const p = current();
      if (!p) return;
      p.end = now();
      if (p.kind === "rows") return;
      const t = totals.get(p.name) ?? totals.set(p.name, { name: p.name, kind: p.kind, ms: 0, n: 0 }).get(p.name);
      t.ms += p.end - p.start;
      t.n++;
    }
    const handle = {
      // The next phase, ending the one before
      phase(name, kind = "work", note = null) { if (r.end === null) { endPhase(); r.phases.push({ name, kind, start: now(), end: null, note }); } },
      // Why the phase under way takes its time
      note(text) { const p = current(); if (p && text) p.note = text; },
      say(text) { r.detail = text; },
      row: (name, opts) => add(r, UNDER, name, opts).handle,
      // state: "warn" for what didn't come out; rows left open under it stopped with it
      done(text = r.detail, state = null) {
        if (r.end !== null) return;
        endPhase();
        for (const child of r.rows) child.close();
        Object.assign(r, { end: now(), detail: text, state });
      },
      // Nothing worth a row after all
      discard() { r.end ??= now(); const i = parent.rows.indexOf(r); if (i >= 0) parent.rows.splice(i, 1); },
      // Whether anything was done under it
      get ran() { return r.rows.length > 0; },
      // And under what is under it
      get deep() { return r.rows.some((x) => x.rows.length > 0); },
    };
    Object.defineProperty(r, "close", { value: () => handle.done(r.detail ?? "stopped", r.state) });
    return { handle };
  }
  const viewOf = (r) => ({
    id: r.id, label: r.label, start: r.start, end: r.end,
    ...(r.detail ? { detail: r.detail } : {}), ...(r.state ? { state: r.state } : {}), ...(r.dropped ? { dropped: r.dropped } : {}),
    ...(r.phases.length ? { phases: r.phases.map(({ note, ...p }) => (note ? { ...p, note } : p)) } : {}),
    ...(r.rows.length ? { rows: r.rows.map(viewOf) } : {}),
  });
  return {
    row: (label, opts) => add(root, max, label, opts).handle,
    // What the work as a whole is doing, or why it isn't
    say(text) { status = text; },
    count(name, n = 1) { counts.set(name, (counts.get(name) ?? 0) + n); },
    // What was saved is gone: what is under way stays
    clear() { root.rows = root.rows.filter((r) => r.end === null); root.dropped = 0; totals.clear(); counts.clear(); },
    view: () => ({
      at, now: now(), status, dropped: root.dropped, counts: Object.fromEntries(counts),
      totals: [...totals.values()].map((t) => ({ ...t, ms: round(t.ms) })).sort((a, b) => b.ms - a.ms), rows: root.rows.map(viewOf),
    }),
  };
}

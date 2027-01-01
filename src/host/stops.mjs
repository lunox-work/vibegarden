// The five changes the garden shows, and the order they are built in
// (docs/specs/2026-12-23-five-stops-design.md): the newest is compared beside
// the pictures of the tree, then, once both are done, each of the others in
// turn: its before and after, and once it is known to stay, its tree with its
// pictures, in the copy of the app the comparison left running, beside the
// comparison of the next. No tree is drawn for a pick that gives its place away.
// Which five is src/change-stops.mjs; how a version is built is the garden's
// (versionAhead) and how a change is compared the visual history's (prefetch).
// One a person clicks goes next. Once the five are fixed a person can have any
// change between them built too (add), one at a time in the order asked for
// (docs/specs/2026-12-30-build-between-design.md). Nothing else is built until
// it is opened. What the code of those between says of their logic is read
// without building any (docs/specs/2027-01-01-logic-for-all-design.md).
import { createHash } from "node:crypto";
import { mkdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { fixedStops, gapsOf, pickStops, stopCommit } from "../change-stops.mjs";
import { writeWhole } from "../util.mjs";
import { addressesIn, journeysAhead, journeysIn } from "../visual-history.mjs";

// What was picked, in the output folder: { version, of, base, fixed, since, added, alike, weights }.
// fixed: the five, once every one of them was made ready, never picked again.
// since: when the newest of them was made. added: those a person asked for
// between them, in the order asked for
export const STOPS_FILE = "stops.json";
// How long the second waits for the tree's pictures before going on, and how
// often it looks (a pass that ends says so by itself, one put off may not)
const REST_MS = 10 * 60_000, LOOK_MS = 1000;
const NOT_BUILT = "This version couldn’t be built.";
// How often a stop whose comparison came late or failed is compared again
const TRIES_AGAIN = 2;
// How many lines of its logic the list has of one change
const LOGIC_LINES = 40;
// How often one whose code couldn't be read is read again
const READ_TRIES = 3;

// behaves(row): whether a change's behaviour examples may still come out
// otherwise. push(): the list says something else now
export function createStops({ garden, visual, out, behaves = () => false, push: say = () => {}, restMs = REST_MS, lookMs = LOOK_MS }) {
  const file = join(out, STOPS_FILE);
  let held = null, alike = new Set(), weights = new Map(), closed = false, known = false;
  // The stops, newest first: { id, entry, commit, look: to be compared, tree:
  // its version is made, busy, ready, why }, and the rows the viewer lists
  let stops = [], rows = [], entries = [], full = false;
  // What stands between the changes listed and could be asked for, once the five
  // are fixed: { older, newer, ids }
  let gaps = [];
  // The branch checked out, as one change (docs/specs/2027-01-01-branch-card-design.md):
  // built as a stop is, and none: it has no tree, is never fixed and never gives
  // its place away. row: as the viewer lists it. Or null
  let branch = null;
  const every = () => (branch ? [...stops, branch] : stops);
  const added = () => held?.added ?? [];
  const holds = (entry) => JSON.stringify([entry?.recipe ?? null, entry?.notes ?? null]);
  const findGaps = () => {
    gaps = full && held?.fixed ? gapsOf(entries, stops.map((stop) => stop.id), alike) : [];
    const ids = new Set(gaps.flatMap((gap) => gap.ids));
    inGaps = new Map(entries.filter((entry) => ids.has(entry.id)).map((entry) => [entry.id, { entry, of: holds(entry) }]));
  };
  // What the code says of each change in a gap: id → { of, lines }, none where
  // nothing was found or it couldn't be read. of: what the change held then, as
  // a prompt gains edits and uncommitted work changes with every save
  const logic = new Map();
  // Each of them as it is now: id → { entry, of }, with the gaps (findGaps)
  let inGaps = new Map(), logicRun = null;
  const isRead = (id) => { const kept = logic.get(id); return !!kept && kept.of === inGaps.get(id)?.of && (!!kept.lines || kept.tries >= READ_TRIES); };
  const linesOf = (id) => (isRead(id) ? logic.get(id).lines ?? [] : []);
  const unread = () => [...inGaps.keys()].filter((id) => !isRead(id));
  // One after the other, the newest first, and not while a stop is built or
  // waits its turn: it takes the same processor
  function readLogic() {
    if (!visual.logicOf || closed || logicRun || !unread().length) return;
    logicRun = (async () => {
      const ends = new Set(gaps.map((gap) => gap.ids.at(-1)));
      for (const id of unread()) {
        while (!closed && every().some((stop) => stop.busy || open(stop))) await new Promise((go) => setTimeout(go, Math.min(lookMs, 200)));
        const now = inGaps.get(id);
        if (closed) return;
        // Built meanwhile, or started again from nothing
        if (!now) continue;
        const lines = await Promise.resolve(visual.logicOf(now.entry)).catch(() => null), before = logic.get(id);
        if (!inGaps.has(id)) continue;
        logic.set(id, { of: now.of, lines, tries: (before?.of === now.of ? before.tries : 0) + 1 });
        // A gap is told once it is whole
        if (ends.has(id)) push();
      }
      push();
    })().catch(() => {}).finally(() => {
      logicRun = null;
      // Those that came in meanwhile, and those that couldn't be read
      readLogic();
    });
  }
  // The gaps as the list has them: a change whose logic changed stands in the
  // open, as a card, and what is left on either side of it is a gap of its own.
  // Once all of a gap is read, so that cards don't come in one by one under the
  // person's eyes. after: what stands right before a card, the older of the two
  function parted() {
    const parts = [], cards = [];
    for (const gap of gaps) {
      if (!gap.ids.some((id) => linesOf(id).length) || !gap.ids.every(isRead)) { parts.push(gap); continue; }
      let { newer } = gap, ids = [];
      const end = (older) => { if (ids.length) parts.push({ older, newer, ids }); newer = older; ids = []; };
      for (const [i, id] of gap.ids.entries()) {
        if (!linesOf(id).length) { ids.push(id); continue; }
        end(id);
        cards.push({ id, after: gap.ids.slice(i + 1).find((one) => linesOf(one).length) ?? gap.older });
      }
      end(gap.older);
    }
    return { parts, cards };
  }
  // One of them as the list says it, with nothing of how it is compared
  let views = new Map();
  const rowOf = (found) => { const { id, kind, at, text, label, agent, by } = views.get(found) ?? inGaps.get(found).entry; return { id, kind, at, text, label, agent, by }; };
  const linesSaid = (lines) => (lines?.length ? { lines: lines.slice(0, LOGIC_LINES), ...(lines.length > LOGIC_LINES ? { linesLeft: lines.length - LOGIC_LINES } : {}) } : {});
  const cardOf = ({ id, after }) => ({ ...rowOf(id), after, ...linesSaid(linesOf(id)) });
  // One a person asked for keeps the lines it had as a card: its comparison
  // reads them again, and until that is in they are all there is to say of it
  const withLines = (row) => { const kept = added().includes(row.id) && logic.get(row.id); return kept && kept.of === holds(stops.find((stop) => stop.id === row.id)?.entry) ? { ...row, ...linesSaid(kept.lines) } : row; };
  let seen = null, picked = null, wanted = null, working = null, overtake = null, timer = null, restSince = null, saving = Promise.resolve();
  // The tree being drawn, or the last that was
  let drawing = Promise.resolve();
  // Said once for each thing it says
  let said = null;
  const push = () => { const { key } = list(); if (key !== said) { said = key; say(); } };
  const loaded = readFile(file, "utf8").then(JSON.parse).then((kept) => {
    if (kept?.version !== 1 || !Array.isArray(kept.base)) return;
    held = { of: Number(kept.of) || 0, base: kept.base, ...(Array.isArray(kept.fixed) && kept.fixed.length ? { fixed: kept.fixed, since: kept.since ?? null, ...(Array.isArray(kept.added) && kept.added.length ? { added: kept.added } : {}) } : {}) };
    alike = new Set(kept.alike ?? []);
    weights = new Map(Object.entries(kept.weights ?? {}));
  }).catch(() => {}).then(() => { known = true; if (closed || !garden.graph) return; due(); said = null; push(); });

  function save() {
    const text = JSON.stringify({ version: 1, ...held, alike: [...alike], weights: Object.fromEntries(weights) });
    saving = saving.then(async () => { await mkdir(out, { recursive: true }); await writeWhole(file, text); }).catch(() => {});
  }
  // The five as the history in hand has them. Before the whole of it is read,
  // the newest alone
  function pick() {
    picked = garden.changes?.key ?? null;
    const h = garden.historySoFar?.() ?? null, listed = new Set((h?.changes ?? []).map((c) => c.id));
    // Commits made since the whole was read. A prompt's recipe waits for it
    // logic: the behaviour examples a change's code is of, which the garden's rows alone say
    views = new Map([...(garden.changesList?.() ?? []), ...(garden.changes?.list ?? [])].map((row) => [row.id, row]));
    entries = [...(h?.fresh ?? []).filter((c) => c.kind === "commit" && !listed.has(c.id)), ...(h?.changes ?? [])]
      .map((c) => (views.get(c.id)?.logic?.length ? { ...c, logic: views.get(c.id).logic } : c));
    full = !!h?.full;
    // The five stay once they are fixed, and every change made since is listed
    // with them. None of them left in the history: picked afresh
    let ids = full && held?.fixed ? fixedStops(entries, held.fixed, alike, held.since, added()) : null;
    if (full && held?.fixed && !ids) { held = null; save(); }
    if (!ids) {
      let { ids: picks, near: _, slight, ...now } = pickStops(entries, { held: full ? held : null, alike, weight: (id) => weights.get(id) });
      ids = full ? picks : picks.slice(0, 1);
      if (full && slight.some((id) => !weights.has(id))) weigh(slight);
      else if (full && JSON.stringify(now) !== JSON.stringify(held)) { held = now; save(); }
    }
    const had = new Map(stops.map((stop) => [stop.id, stop])), commits = garden.changes?.commits ?? [];
    stops = ids.map((id) => {
      const entry = entries.find((c) => c.id === id), stop = had.get(id) ?? { id, look: true, tree: false, busy: false, ready: false, why: null };
      return Object.assign(stop, { entry, commit: stopCommit(entry, commits) });
    });
    // The one that was the newest has a tree to be made now
    for (const stop of stops) if (treeWanted(stop)) stop.ready = false;
    rows = ids.map((id) => views.get(id) ?? stops.find((stop) => stop.id === id).entry);
    findGaps();
    const own = h?.branch ?? null, was = branch?.id === own?.id ? branch : null;
    branch = own && Object.assign(was ?? { id: own.id, look: true, tree: true, busy: false, ready: false, why: null }, { entry: own, commit: own.recipe.commit, row: garden.changes?.branch ?? own });
    visual.plan?.(every().map((stop) => stop.id));
  }
  // How much of what is drawn these changes' code changed, where it isn't read yet
  async function read(ids) {
    const unread = ids.filter((id) => !weights.has(id));
    if (!unread.length) return;
    const found = await Promise.resolve(visual.drawn?.(unread.map((id) => entries.find((c) => c.id === id)))).catch(() => null);
    for (const [i, id] of unread.entries()) weights.set(id, found?.[i] ?? 0);
  }
  // That of the picks between and those close by, all at once as soon as the
  // history is whole: one that changed next to nothing is never opened then.
  // Those stops wait for it (weighing)
  let weighing = null;
  function weigh(ids) {
    weighing ??= read(ids).then(() => { weighing = null; if (closed || !known) return; save(); pick(); push(); work(); });
  }
  // What a stop was looked at with: another says it is to be looked at again
  let lookers = { who: null, found: [] };
  const heldBy = ({ entry }) => JSON.stringify([entry.recipe, entry.notes]);
  const printOf = ({ entry }) => JSON.stringify([lookers.who, entry.recipe, entry.pages, lookers.found.filter((path) => entry.pages?.includes(path))]);
  // Called on every snapshot of the garden. Looked at again when the history,
  // the journeys or whether Visitor's pictures are in says something else: what
  // was looked at before is not opened again
  function due() {
    // What was picked last is read first: a moment, once
    if (closed || !known) return;
    // Started again from nothing: the stops wait for the next tree
    if (!garden.graph) { seen = null; restSince = null; return; }
    if (garden.picturesOff) visual.onlyAsOpened?.();
    restSince = inLeaf() ? null : restSince ?? Date.now();
    // Who looks, and whether what is read of a change can be trusted: all are looked at
    // again. The list alone: those that aren't made yet, or read differently now
    const who = JSON.stringify([!!garden.historySoFar?.()?.full, !!garden.firstLeafed, !!garden.picturesOff, journeysIn(garden.graph), garden.comparedAhead?.() ?? []]);
    // A page at a pattern can be compared once the browser has an address for it
    const found = addressesIn(garden.graph);
    lookers = { who, found };
    const key = JSON.stringify([garden.changes?.key ?? null, who, found]);
    if (key !== seen) {
      const first = seen === null, was = branch;
      seen = key;
      pick();
      // Another commit of it, or another branch: what is compared of the one
      // before is for nothing, and the newest doesn't wait for it
      if (was?.busy && (branch !== was || was.held !== heldBy(was))) overtake?.();
      // Another commit of it: looked at again, and not ready till then
      if (branch && branch.held !== heldBy(branch)) Object.assign(branch, { held: heldBy(branch), look: true, ready: false, compared: false, tries: 0 });
      for (const stop of every()) {
        const print = printOf(stop);
        // One that was the newest and now waits for its tree alone was compared: not again
        if ((!stop.ready && !stop.compared) || print !== stop.print) stop.look = true;
        stop.print = print;
      }
      if (garden.picturesOff && stops.length) { visual.warmUp?.(stops.map((stop) => stop.id)); readRules(); }
      if (first) said = list().key;
    }
    push();
    work();
    readLogic();
  }
  // Nothing is compared there, so their rules are read by themselves
  const readRules = () => { Promise.resolve(visual.readRules?.(every().map((stop) => stop.entry))).catch(() => {}); };
  const treeWanted = (stop) => stops.indexOf(stop) > 0 && !stop.tree && !!garden.versionAhead && !!stop.commit;
  const open = (stop) => !stop.busy && (stop.look || treeWanted(stop));
  // The tree's pictures are in, every journey's, or have kept the rest long enough
  const inLeaf = () => garden.picturesOff || (garden.leafed && !(garden.lanesPending ?? garden.picturing));
  function rested() {
    if (inLeaf()) return true;
    restSince ??= Date.now();
    return Date.now() - restSince > restMs;
  }
  // What the newest came to so far may be nothing because the journey that can
  // open its pages isn't in yet: still building until one shows something, or
  // every journey is, and it has been looked at with their addresses
  const SHOWS = ["ready", "rule", "new", "gone"];
  function waits(stop) {
    if (stop !== stops[0] || garden.picturesOff) return false;
    if (!stop.look && !stop.busy && (inLeaf() || (restSince && Date.now() - restSince > restMs))) return false;
    const { pages = {}, rules = {} } = visual.comparisons ?? {};
    return !rules[stop.id]?.length && !Object.values(pages[stop.id] ?? {}).some((at) => Object.values(at).some((state) => SHOWS.includes(state)));
  }
  // Whether what was compared of it ahead came late or failed
  const missed = (stop) => ["late", "failed"].includes(visual.comparisons?.prefetch?.[stop.id]?.state);
  // Not one that is going round again
  const first = (stop) => open(stop) && !stop.tries;
  function next() {
    const asked = stops.find((stop) => stop.id === wanted && open(stop));
    if (asked) return asked;
    const [newest, ...rest] = stops, turn = (stop) => added().indexOf(stop.id);
    // Those asked for after the garden's own, in the order they were asked for
    // and the branch before them all
    const others = [...(branch ? [branch] : []), ...rest.sort((a, b) => turn(a) - turn(b))];
    if (newest?.busy || branch?.busy) return null;
    if (newest && open(newest) && (first(newest) || !others.some(first))) return newest;
    if (!others.some(open)) return null;
    if (weighing) return null;
    if (rested()) return others.find(first) ?? others.find(open);
    clearTimeout(timer);
    timer = setTimeout(work, lookMs);
    timer.unref?.();
    return null;
  }
  // One at a time, but for one a person clicked, which goes before the one under way
  function work() {
    working ??= (async () => {
      for (let stop = next(); stop && !closed; stop = next()) {
        const turn = { lost: false }, over = new Promise((go) => { overtake = () => { turn.lost = true; go(); }; });
        await Promise.race([build(stop, turn, over), over]);
      }
    })().catch(() => {}).finally(() => { working = null; });
    return working;
  }
  // turn.lost: another was clicked since, and goes first (over settles then)
  async function build(stop, turn, over) {
    stop.busy = true;
    const began = stop.held;
    let drawn = null;
    try {
      // A person who clicked it waits for its tree
      if (stop.id === wanted) await tree(stop);
      if (await passes(stop, () => visual.still?.(stop.entry))) return;
      const looked = await look(stop, turn, over);
      if (closed || looked === "overtaken") return;
      // The branch has another commit by now: looked at again
      if (stop.held !== began) return;
      if (looked) stop.compared = true;
      // Its comparison came late or failed: it goes round again, after those
      // not tried yet, twice at most. Until then it is still being built
      if (looked && missed(stop) && (stop.tries ?? 0) < TRIES_AGAIN) {
        stop.tries = (stop.tries ?? 0) + 1;
        Object.assign(stop, { look: true, ready: false });
        return;
      }
      if (looked && await passes(stop, () => visual.alike?.(stop.entry))) return;
      // Its tree beside the comparison of the next, and no further ahead than
      // that: one tree at a time
      if (treeWanted(stop)) await drawing;
      if (closed || !every().includes(stop)) return;
      const draws = treeWanted(stop);
      drawn = tree(stop).then(() => {
        if (closed || !every().includes(stop)) return;
        // The newest, looked at before the pictures were in, may have a page left.
        // A history that can't be read has nothing more to say of it
        if (looked || full || garden.changes?.failed) stop.ready = true;
        push();
      });
      if (draws) drawing = drawn;
    } finally {
      const end = () => {
        stop.busy = false;
        if (closed) return;
        // The newest is said to be ready only now, where it shows nothing (waits)
        push();
        if (every().some(open)) Promise.resolve(working).then(work);
        else if (stops.length && stops.every((one) => one.ready && !one.busy)) {
          fix();
          push();
          if (!garden.picturesOff) visual.tidy?.();
        }
      };
      if (drawn) drawn.then(end, end); else end();
    }
  }
  // Every stop is made ready, of a history read whole: these are the five
  // from the past, for good. What is made after them is added, and none leaves
  function fix() {
    if (!full || !held || held.fixed || closed) return;
    held = { ...held, fixed: stops.map((stop) => stop.id), since: stops[0]?.entry?.at ?? null };
    save();
    findGaps();
    readLogic();
  }
  async function tree(stop) {
    if (closed || !stops.includes(stop) || !treeWanted(stop)) return;
    const why = await Promise.resolve(garden.versionAhead(stop.commit, { want: stop.id === wanted, serve: visual.serve })).catch(() => NOT_BUILT);
    [stop.tree, stop.why] = [true, why ?? null];
  }
  // One that comes to nothing a person sees gives its place to a neighbour not
  // tried yet: whether it did. A prompt keeps its place, as the person's own words
  async function passes(stop, nothing) {
    // One of the five, once fixed, keeps its place whatever it shows, and so
    // does one a person asked for
    if (stop === branch || held?.fixed?.includes(stop.id) || added().includes(stop.id)) return false;
    if (stop.entry.kind === "prompt" || alike.has(stop.id) || !stops.includes(stop) || behaves(rows.find((c) => c.id === stop.id)) || !await nothing() || closed) return false;
    // Which neighbour is likeliest to show something, read from their code.
    // One made since the five has none: it is left out
    if (!held?.fixed) {
      const { near } = pickStops(entries, { held: full ? held : null, alike: new Set([...alike, stop.id]) });
      await read(near);
    }
    if (closed || !stops.includes(stop)) return false;
    alike.add(stop.id);
    save();
    pick();
    push();
    if (!stops.includes(stop)) return true;
    // Before the whole history is read there may be no neighbour to take it: it
    // waits for that (due), and is looked at then where there is none after all
    if (!full) stop.look = false;
    return !full;
  }
  // Compared in every journey: whether all of them have looked
  async function look(stop, turn, over) {
    // Asked for now, it would push out the comparison of the one that goes first
    if (turn.lost || !every().includes(stop)) return "overtaken";
    if (!stop.look) return true;
    stop.look = false;
    if (garden.picturesOff || !visual.prefetch || !garden.graph) return true;
    const run = visual.prefetch({ graph: garden.graph, changes: branch ? [branch.entry, ...entries] : entries, ids: [stop.id], role: "guest", roles: journeysAhead(garden.graph), full, early: !garden.firstLeafed });
    const how = await Promise.race([visual.looked ? visual.looked(stop.id) : Promise.resolve(run).then(() => true, () => true), over.then(() => "overtaken")]);
    if (how === "overtaken") stop.look = true;
    return how;
  }
  // A person clicked it, by its commit: it goes next
  function want(commit) {
    const stop = stops.find((one) => one.commit === commit);
    // One that couldn't be built may be by now: tried again
    const again = !!stop?.why && !stop.busy;
    if (!stop || (!again && (stop.ready || wanted === stop.id))) return;
    wanted = stop.id;
    if (again) Object.assign(stop, { why: null, tree: false, ready: false });
    if (stop.busy) return;
    overtake?.();
    work();
  }
  // A person asked for some between those listed: they are listed from now on,
  // and built after what is under way, in the order given. false: one of them
  // stands in no gap
  function add(...asked) {
    if (garden.changes?.key !== picked) due();
    const listed = new Set(stops.map((stop) => stop.id)), between = new Set(gaps.flatMap((gap) => gap.ids)), ids = [...new Set(asked)].filter((id) => !listed.has(id));
    if (!asked.length || !ids.every((id) => between.has(id))) return false;
    if (!ids.length) return true;
    if (closed || !known) return false;
    held = { ...held, added: [...added().filter((one) => !ids.includes(one)), ...ids] };
    save();
    pick();
    for (const stop of stops) if (ids.includes(stop.id)) stop.print = printOf(stop);
    if (garden.picturesOff) readRules();
    push();
    work();
    return true;
  }
  // The changes in one gap, newest first, as a line says each: null where the
  // list has no such gap now
  function between(older, newer) {
    return parted().parts.find((one) => one.older === older && one.newer === newer)?.ids.map(rowOf) ?? null;
  }
  // What the viewer lists: the garden's own channel, cut to the stops.
  // state: "building" until its tree and its before and after are made. why:
  // its version couldn't be built
  function list() {
    // A page loaded between the history's end and the next snapshot has them too
    if ((garden.changes?.key ?? null) !== picked) due();
    const { key = null, reading = false, more = false, failed = null } = garden.changes ?? {};
    const { parts, cards } = parted();
    const said = {
      list: rows.map(withLines), stops: stops.map((stop) => ({ id: stop.id, commit: stop.commit, state: stop.ready && !waits(stop) ? "ready" : "building", ...(stop.why ? { why: stop.why } : {}), ...(added().includes(stop.id) ? { added: true } : {}) })),
      // Nothing is said of the changes before what was picked last is read
      // How many could be asked for in each gap: which ones is read as it is opened. One alone is there already
      ...(parts.length ? { gaps: parts.map(({ older, newer, ids }) => ({ older, newer, n: ids.length, ...(ids.length === 1 ? { rows: ids.map(rowOf) } : {}) })) } : {}),
      // Those of them whose logic changed, as their code says
      ...(cards.length ? { logic: cards.map(cardOf) } : {}),
      ...(branch ? { branch: { row: branch.row, state: branch.ready && !branch.look ? "ready" : "building" } } : {}),
      reading: !!reading || (!failed && !!garden.changes && (!known || (!full && !!more))), failed,
    };
    return { key: createHash("sha1").update(JSON.stringify([key, said])).digest("hex").slice(0, 16), ...said };
  }
  return {
    due, want, add, between, list,
    get ids() { return stops.map((stop) => stop.id); },
    get building() { return every().some((stop) => stop.busy); },
    get done() { return stops.length > 0 && stops.every((stop) => stop.ready); },
    // What was made is gone (the Dev panel): picked and built again. run: what
    // clears it, with nothing picked or built meanwhile
    async clear(run = async () => {}) {
      await loaded;
      known = false;
      overtake?.();
      const forget = () => { [held, alike, weights, stops, rows, gaps, seen, picked, wanted, restSince] = [null, new Set(), new Map(), [], [], [], null, null, null, null]; };
      logic.clear();
      inGaps = new Map();
      branch = null;
      forget();
      await logicRun;
      logic.clear();
      try { return await run(); } finally {
        await saving;
        forget();
        await rm(file, { force: true });
        known = true;
      }
    },
    close() { closed = true; clearTimeout(timer); overtake?.(); return Promise.all([loaded, saving, logicRun]); },
  };
}

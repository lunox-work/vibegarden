// An edit pinned on a part of a page and sent from the garden, held beside
// what a browser saw change on that part: the edits as they are kept with
// their prompt (editsOf, prompt's own record in src/inbox.mjs; pinnedFor finds
// that record for an archived prompt), and which of a comparison's lines are on
// the part (foundOn). The words of an edit are never read: they are shown as
// typed. Nothing found is only that, never "not done". Pure.
// Spec: docs/specs/2026-12-26-change-lines-design.md, step 2A
import { partLabel } from "./notes.mjs";

const said = (text) => String(text ?? "").toLowerCase().replace(/\s+/g, " ").replace(/[\s:*…]+$/, "").trim();

// notes: cleanNote's; pageOf(id): its page in the garden
export function editsOf(notes, pageOf) {
  return notes.flatMap((note) => {
    const path = pageOf(note.node)?.path;
    if (!path) return [];
    const { box, tag, role, name } = note.part;
    return [{ path, text: note.text, part: partLabel(note.part), at: { box, tag, ...(role ? { role } : {}), ...(name ? { name } : {}), ...(note.width ? { width: note.width } : {}), ...(note.several ? { several: true } : {}) } }];
  });
}
// As the viewer has them: where a part was is for the host
export const editsShown = (edits) => edits.map(({ path, text, part }) => ({ path, text, part }));

// ---- The prompt they were sent with ----
// A session has a prompt from the garden the moment its hook takes it, so its
// record is of the same session, close in time and with the same words. Two
// sent together are one prompt, with the edits of both
const NEAR_MS = 10 * 60_000;
export function pinnedFor(prompt, session, records) {
  const text = said(prompt.text), at = Date.parse(prompt.at);
  const holds = (words) => { const own = said(words); return !!own && (text.includes(own) || (/…\s*$/.test(prompt.text) && text.length > 200 && own.startsWith(text))); };
  return records.filter((r) => r.to === session && r.pinned?.length && Math.abs(r.taken - at) < NEAR_MS && holds(r.words)).sort((a, b) => a.at - b.at).flatMap((r) => r.pinned);
}

// ---- What was found on the part ----
const area = ([, , w, h]) => w * h;
const shared = (a, b) => Math.max(0, Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]));
const same = (a, b) => { const both = shared(a, b); return both > 0.6 * (area(a) + area(b) - both); };
const within = (a, b, most) => Math.max(a, b) <= most * Math.min(a, b);
const sized = (a, b) => within(a[2], b[2], 4) && within(a[3], b[3], 2.5);
const KINDS = [["button", /^button$/, /^(?:button|tab|switch|menuitem)$/], ["link", /^a$/, /^link$/], ["field", /^(?:input|select|textarea)$/, /^(?:textbox|searchbox|combobox|checkbox|radio|slider)$/]];
const kindOf = ({ tag, role }) => KINDS.find(([, tags, roles]) => (role ? roles.test(role) : tags.test(tag)))?.[0] ?? null;

// The part an edit is on in one version's parts (change-elements.mjs): the one
// with its words, of its kind where several have them, and by its place alone
// only where that was measured at the width versions are opened at. Two that
// could be it are none, and so is one of quite another size: the same words
// elsewhere. several: its words were on the page more than once as it was
// picked, so they alone say nothing
export function partAt(at, kept) {
  const parts = kept?.parts?.slice(1) ?? [], wide = kept?.parts?.[0]?.b[2], placed = !!at.width && at.width === wide;
  const name = said(at.name), kind = kindOf(at);
  let found = name ? parts.filter((p) => said(p.x) === name || said(p.n) === name || said(p.l) === name) : [];
  if (found.length > 1 && kind) found = found.filter((p) => p.k === kind);
  if (found.length === 1 && !at.several && sized(found[0].b, at.box)) return found[0].b;
  if (!placed) return null;
  if (found.length) { const there = found.filter((p) => same(p.b, at.box)); return there.length === 1 ? there[0].b : null; }
  // One with words that nothing has is gone, or reworded: its place says which
  return parts.some((p) => same(p.b, at.box)) ? at.box : null;
}
// On the part: the part itself, or something in it. What is round it is not
const on = (box, part) => !!part && (same(box, part) || shared(box, part) >= 0.8 * area(box));

// edits: those of this page; sides: both versions' parts; groups: the lines
// that differ (change-match.mjs). Returns, for each edit, its lines as
// [group, line]: a line stands under the first edit whose part it is on, the
// smallest part first
export const foundOn = (edits, [before, after], groups) => foundAt(edits.map(({ at }) => [partAt(at, before), partAt(at, after)]), groups);
// The same for parts already found: [its box before, its box after] of each, null where it isn't there
export function foundAt(places, groups) {
  const out = places.map(() => []);
  const order = places.map((_, i) => i).sort((a, b) => Math.min(...places[a].map((p) => (p ? area(p) : Infinity))) - Math.min(...places[b].map((p) => (p ? area(p) : Infinity))));
  for (const [g, group] of (groups ?? []).entries()) for (const [l, line] of group.lines.entries()) {
    const i = order.find((n) => {
      const [was, now] = places[n];
      // Several places are one line where the same was done to each: all of them on it
      return line.before.length ? line.before.every((box) => on(box, was)) : line.after.length > 0 && line.after.every((box) => on(box, now));
    });
    if (i !== undefined) out[i].push([g, l]);
  }
  return out;
}

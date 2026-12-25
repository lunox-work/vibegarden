// What changed between two pages, said part by part: the parts of each
// (change-elements.mjs) are paired, what differs in a pair or has no
// counterpart becomes a line, and the lines stand under the container a
// person would point at. The pictures of both have the last word: a part that
// looks the same at its own place on both says nothing, and one that differs
// there with no line for it is looked into further (change-reasons.mjs).
// No browser or files. The same two pages give the same lines: ties go to
// the first in page order.
// Spec: docs/specs/2026-12-16-named-changes-design.md
import { reasonsAt } from "./change-reasons.mjs";
import { byText, capital } from "./util.mjs";

const CONTAINERS = new Set(["header", "nav", "footer", "main", "aside", "section", "article", "form", "dialog", "item", "table", "box"]);
// Named for what it is, whatever stands in it: the same on every page
const FRAME = new Set(["header", "nav", "footer", "aside"]);
// Pointed at even with no heading or label of its own: "Form"
const PLAIN = new Set([...FRAME, "main", "form", "dialog", "table"]);
const NOUN = { page: "Page", header: "Header", nav: "Menu", footer: "Footer", main: "Main part", aside: "Sidebar", section: "Section", article: "Article", form: "Form", dialog: "Window", item: "Item", table: "Table", row: "Row", box: "Box", heading: "Title", button: "Button", link: "Link", field: "Field", picture: "Picture", text: "Text" };
const PLURAL = { box: "boxes", picture: "pictures", dialog: "windows", nav: "menus" };
const WORDED = new Set(["heading", "button", "link", "field", "text"]);
// What a whole page can change in at once: said of the page where it is so
// many parts, in so many containers
const SWEEPING = /^(?:colour changed|font changed|corners (?:rounder|squarer)|shadow (?:added|removed|changed))$/, SWEPT = { parts: 12, containers: 4 };
const MANY = 4, STYLES = 3, MARKS = 40, GROUPS = 40, BLOCK = 8;
// As far across as what the viewer shows larger (CLOSE, viewer/said.js)
const SMALL = 40;
const cut = (words, most = 40) => (words.length > most ? `${words.slice(0, most - 1).trimEnd()}…` : words);
const quoted = (words, most) => `“${cut(words, most)}”`;
// Two long ones from just before where they part, so the difference is read
function fromTo(from, to) {
  const a = from.split(" "), b = to.split(" ");
  let n = 0;
  while (n < Math.min(a.length, b.length) - 1 && a[n] === b[n]) n++;
  const skip = Math.max(from.length, to.length) > 40 && a.slice(0, n).join(" ").length > 15 ? Math.max(0, n - 2) : 0;
  return [a, b].map((words) => quoted(`${skip ? "…" : ""}${words.slice(skip).join(" ")}`, 60)).join(" → ");
}
const plural = (kind, n) => `${n} ${PLURAL[kind] ?? `${NOUN[kind].toLowerCase()}s`}`;

// The parts as a tree: each with its children, what is in it, and its words
function treeOf({ styles, parts }) {
  const all = parts.map((part, at) => ({ ...part, at, style: styles[part.s], children: [], size: 1, words: part.x ?? "" }));
  for (const part of all) if (part.p >= 0) all[part.p].children.push(part);
  for (let at = all.length - 1; at > 0; at--) all[all[at].p].size += all[at].size;
  const wordsIn = (part) => (part.all ??= [part.x ?? "", ...part.children.map(wordsIn)].filter(Boolean).join(" ").slice(0, 2000));
  for (const part of all) { part.all = wordsIn(part); part.bag = null; }
  return all;
}
const bagOf = (part) => (part.bag ??= new Set((part.all || part.n || "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)));
function shared(a, b) {
  const [x, y] = [bagOf(a), bagOf(b)];
  if (!x.size && !y.size) return 1;
  let both = 0;
  for (const word of x) if (y.has(word)) both++;
  return both / (x.size + y.size - both);
}

// ---- Which part is which ----
// How unlike two parts of one kind are: their words, then their shape
function unlike(a, b) {
  const shape = Math.abs(Math.log((a.b[2] + 8) / (b.b[2] + 8))) + Math.abs(Math.log((a.b[3] + 8) / (b.b[3] + 8)));
  const look = ["z", "w", "c", "g", "r"].filter((key) => a.style[key] !== b.style[key]).length;
  const alike = shared(a, b);
  // One that says something and one that says nothing of it
  const mute = (a.k === "link" || a.k === "button") && !a.x !== !b.x && !alike;
  return 2 * (1 - alike) + shape + look / 5 + (a.i === b.i ? 0 : 0.5) + (mute ? 2 : 0);
}
const TOO_UNLIKE = 3.6;
function pair(before, after) {
  const join = (a, b) => { a.with = b; b.with = a; };
  // One of each, told by a key both give, the first with the first
  function byKey(as, bs, key, once = false) {
    const found = new Map(), count = new Map();
    for (const a of as) { const k = !a.with && key(a); if (k) (found.get(k) ?? found.set(k, []).get(k)).push(a); }
    for (const b of bs) { const k = !b.with && key(b); if (k) count.set(k, (count.get(k) ?? 0) + 1); }
    for (const b of bs) {
      const k = !b.with && key(b), list = k && found.get(k);
      if (!list?.length || (once && (list.length > 1 || count.get(k) > 1))) continue;
      join(list.shift(), b);
    }
  }
  const sameWords = (part) => (part.all ? `${part.k} ${part.all}` : part.i || part.n ? `${part.k} ${part.n ?? ""} ${part.i ?? ""}` : null);
  function children(a, b) {
    const as = a.children, bs = b.children;
    byKey(as, bs, (part) => part.id && `${part.k} ${part.id}`, true);
    byKey(as, bs, sameWords);
    // The same words, now a link or no longer one
    byKey(as, bs, (part) => ["text", "link", "button", "heading"].includes(part.k) && part.x);
    // Where each stands: after which of those that are told already. Two with
    // no word in common are one only where they stand in the same place
    for (const [list, key] of [[as, (x) => x.with.at], [bs, (x) => x.at]]) { let last = -1; for (const x of list) { x.after = last; if (x.with) last = key(x); } }
    const left = as.filter((x) => !x.with), right = bs.filter((x) => !x.with);
    const scores = [];
    // A list of hundreds is paired near where each one stood
    for (const [i, x] of left.entries()) for (const [j, y] of right.entries()) {
      if (x.k !== y.k || (left.length * right.length > 40_000 && Math.abs(i - j) > 50)) continue;
      if (x.after !== y.after && x.all && y.all && !shared(x, y)) continue;
      const score = unlike(x, y) + Math.abs(i / left.length - j / right.length) / 10;
      if (score < TOO_UNLIKE) scores.push([Math.round(score * 1e6), i, j]);
    }
    for (const [, i, j] of scores.sort((p, q) => p[0] - q[0] || p[1] - q[1] || p[2] - q[2])) if (!left[i].with && !right[j].with) join(left[i], right[j]);
    for (const x of as) if (x.with && !x.done) { x.done = true; children(x, x.with); }
  }
  join(before[0], after[0]);
  children(before[0], after[0]);
  // One that went into another part, or out of one: told by what it says,
  // where nothing else says the same
  const telling = (part) => (part.id ? `${part.k} ${part.id}` : part.all.length > 2 || part.i ? sameWords(part) : null);
  const near = new Map();
  const again = () => { for (const x of before) if (x.with && !x.done) { x.done = true; children(x, x.with); } };
  byKey(before, after, telling, true);
  again();
  // A layout put round what was there, or taken from round it, parts the same
  // things: a box that became a landmark, and what has too few words to be
  // told by them, are told by where they stand
  byPlace(before, after, (a, b) => a.k !== b.k && CONTAINERS.has(a.k) && CONTAINERS.has(b.k) && a.all && a.all === b.all && overlap(a.b, b.b) > 0.7);
  again();
  byPlace(before, after, (a, b) => a.k === b.k && a.k !== "page" && !CONTAINERS.has(a.k) && sameWords(a) === sameWords(b) && Math.abs(a.b[2] - b.b[2]) <= 2 && Math.abs(a.b[3] - b.b[3]) <= 2 && strayed(a, b) <= NEAR);
  again();
  // How far one stands from where the other did, or from where that would be
  // had it gone along with what is matched nearest to it
  function strayed(a, b) {
    if (!near.has(a)) near.set(a, before.reduce((best, x) => (x.with && !holder(x) && (!best || apart(a.b, x.b) < apart(a.b, best.b)) ? x : best), null));
    const by = near.get(a), [dx, dy] = by ? [by.with.b[0] - by.b[0], by.with.b[1] - by.b[1]] : [0, 0];
    return Math.min(apart(a.b, b.b), apart([a.b[0] + dx, a.b[1] + dy, a.b[2], a.b[3]], b.b));
  }
  // The nearest first. Only what stands in the same part, whatever unmatched
  // frames are between: what is in a part that came or went whole is its own
  function byPlace(as, bs, same) {
    const free = (all) => all.filter((x) => !x.with && x.p >= 0 && framed(all, x)), left = free(as), right = free(bs), found = [];
    for (const a of left) for (const b of right) if (same(a, b) && home(as, a).with === home(bs, b)) found.push([strayed(a, b), a, b]);
    for (const [, a, b] of found.sort((p, q) => p[0] - q[0] || p[1].at - q[1].at || p[2].at - q[2].at)) if (!a.with && !b.with) join(a, b);
  }
}
const NEAR = 48;
const anyPaired = (part) => part.children.some((child) => child.with || anyPaired(child));
const home = (all, part) => { let at = all[part.p]; while (!at.with) at = all[at.p]; return at; };
const framed = (all, part) => { for (let at = all[part.p]; !at.with; at = all[at.p]) if (!anyPaired(at)) return false; return true; };
const apart = (p, q) => Math.max(Math.abs(p[0] + p[2] / 2 - q[0] - q[2] / 2), Math.abs(p[1] + p[3] / 2 - q[1] - q[3] / 2));
function overlap(p, q) {
  const w = Math.min(p[0] + p[2], q[0] + q[2]) - Math.max(p[0], q[0]), h = Math.min(p[1] + p[3], q[1] + q[3]) - Math.max(p[1], q[1]), both = Math.max(0, w) * Math.max(0, h);
  return both / (p[2] * p[3] + q[2] * q[3] - both);
}

// ---- The pictures ----
const CLEAR = { channel: 48, pixels: 4 }, FAINT = { channel: 8, pixels: 4 };
const within = (n) => Math.abs(n - Math.round(n)) <= 0.06;
const differs = (a, p, b, q, channel) => Math.abs(a[p] - b[q]) > channel || Math.abs(a[p + 1] - b[q + 1]) > channel || Math.abs(a[p + 2] - b[q + 2]) > channel;
// A page in small squares, and which of them a box is over
function squaresOf({ width, height }) {
  const across = Math.ceil(width / BLOCK), down = Math.ceil(height / BLOCK);
  return { across, down, each([x, y, w, h], visit) {
    for (let j = Math.max(0, Math.floor(y / BLOCK)); j < Math.min(down, Math.ceil((y + h) / BLOCK)); j++) for (let i = Math.max(0, Math.floor(x / BLOCK)); i < Math.min(across, Math.ceil((x + w) / BLOCK)); i++) visit(j * across + i);
  } };
}
// A box that only holds others is seen between them, the rest where it is
const holder = (part) => part.children.length > 0 && !WORDED.has(part.k) && part.k !== "picture";
// How many parts are over each square
function coverOf(all, squares) {
  const n = new Uint16Array(squares.across * squares.down);
  for (const part of all) if (part.p >= 0 && !holder(part)) squares.each(part.b, (k) => { n[k]++; });
  return n;
}
// Whether what stands at two places looks the same: null where they can't be
// laid on each other (another size, or a fraction of a pixel apart). alone:
// only where nothing else is over it, told from how many parts are
function alikeAt(pixels, p, q, alone = null) {
  if (!pixels || Math.abs(p[2] - q[2]) > 0.6 || Math.abs(p[3] - q[3]) > 0.6 || !within(q[0] - p[0]) || !within(q[1] - p[1])) return null;
  const { a, b, width, height } = pixels, dx = Math.round(q[0] - p[0]), dy = Math.round(q[1] - p[1]), x0 = Math.max(0, Math.floor(p[0]), -dx), y0 = Math.max(0, Math.floor(p[1]), -dy);
  const x1 = Math.min(width, Math.ceil(p[0] + p[2]), width - dx), y1 = Math.min(height, Math.ceil(p[1] + p[3]), height - dy), across = Math.ceil(width / BLOCK);
  const shared = (x, y) => alone[0][Math.floor(y / BLOCK) * across + Math.floor(x / BLOCK)] > 1 || alone[1][Math.floor((y + dy) / BLOCK) * across + Math.floor((x + dx) / BLOCK)] > 1;
  let n = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    if (differs(a, (y * width + x) * 4, b, ((y + dy) * width + x + dx) * 4, FAINT.channel) && !(alone && shared(x, y)) && ++n > FAINT.pixels) return false;
  }
  return true;
}

// ---- What differs in a pair ----
const wider = (a, b, by = 0.5) => (Math.abs(a - b) < by ? 0 : b > a ? 1 : -1);
const px = (n) => String(Math.round(n * 10) / 10);
const shadowSaid = (s, t) => (!s.h ? "shadow added" : !t.h ? "shadow removed" : "shadow changed");
const grown = ([x, y, w, h], by = 6) => [x - by, y - by, w + 2 * by, h + 2 * by];
// As phrases, each what is said after the part's name
// fonts: whether both pages were drawn in their own
function phrasesOf(a, b, pixels, cover, fonts = true) {
  const said = [], s = a.style, t = b.style, worded = WORDED.has(a.k) && (a.x || b.x);
  // A small one's squares are its neighbours' too
  const large = a.k === "picture" && Math.min(a.b[2], a.b[3]) > 48, alike = alikeAt(pixels, a.b, b.b, large ? cover : null);
  // An item or a box may have words of its own too
  const words = (worded || (a.x && b.x)) && a.k !== "picture" && (a.x ?? "") !== (b.x ?? "");
  if (a.k === "picture") {
    const size = wider(a.b[2], b.b[2], 2) || wider(a.b[3], b.b[3], 2), by = wider(a.b[2], b.b[2], 2) ? 2 : 3;
    if (size) said.push(`${size > 0 ? "larger" : "smaller"}, ${Math.round(a.b[by])} → ${Math.round(b.b[by])} px ${by === 2 ? "wide" : "high"}`);
    // A drawing takes its colour from the words round it
    else if (!a.i && !b.i && s.c !== t.c && alike === false) said.push("colour changed");
    else if (a.i && a.i === b.i) return { said };
    else if (alike === false || (alike === null && a.i !== b.i)) said.push("changed");
    return { said };
  }
  if (a.k === "page") return { said: alike === true || s.g === t.g ? [] : ["background colour changed"] };
  // Looks the same where it stands: whatever its styles say, nobody sees it
  if (!words && alike === true) {
    // But for its shadow, which falls outside it
    if (s.h !== t.h && alikeAt(pixels, grown(a.b), grown(b.b)) === false) said.push(shadowSaid(s, t));
    return { said };
  }
  if (a.k !== b.k) for (const kind of ["link", "button"]) {
    if (b.k === kind) said.push(`now a ${kind}`);
    else if (a.k === kind && b.k !== "button" && b.k !== "link") said.push(`no longer a ${kind}`);
  }
  if (worded) {
    if (wider(s.z, t.z)) said.push(`${t.z > s.z ? "larger" : "smaller"}, ${px(s.z)} → ${px(t.z)} px`);
    if (wider(s.w, t.w, 50)) said.push(t.w > s.w ? "bolder" : "lighter");
    // A page whose fonts didn't load is drawn in another, whatever the change did
    if (s.f !== t.f && alike === false && fonts) said.push("font changed");
    if (s.u !== t.u) said.push(t.u ? s.u ? "underline changed" : "underlined" : "underline removed");
  }
  const drawn = (x) => /url\(/.test(x.i), background = s.g !== t.g || s.i !== t.i, boxed = (x) => x.g || x.i || x.h || x.b.some(Boolean);
  if ((worded && s.c !== t.c) || (background && (s.g || s.i) && (t.g || t.i) && !(drawn(s) && drawn(t))) || (s.bc !== t.bc && s.b.join() === t.b.join())) said.push("colour changed");
  if (s.i !== t.i && drawn(s) && drawn(t)) said.push("background picture changed");
  if (background && !(s.g || s.i)) said.push("background added");
  if (background && !(t.g || t.i)) said.push("background removed");
  if (s.b.join() !== t.b.join()) said.push(!s.b.some(Boolean) ? "border added" : !t.b.some(Boolean) ? "border removed" : "border changed");
  if (wider(s.r, t.r, 1) && boxed(s) && boxed(t)) said.push(t.r > s.r ? "corners rounder" : "corners squarer");
  if (s.h !== t.h) said.push(shadowSaid(s, t));
  if (wider(s.o, t.o, 0.05)) said.push(t.o > s.o ? "stronger" : "fainter");
  const inside = (x) => x.d.reduce((sum, n) => sum + n, 0);
  if (boxed(s) && boxed(t) && wider(inside(s), inside(t), 2)) said.push(inside(t) > inside(s) ? "more space inside" : "less space inside");
  // Another style altogether: each part of it is no news
  if (said.length > STYLES) said.splice(0, said.length, ...said.filter((one) => / a (?:link|button)$/.test(one)), "restyled");
  return { said, words: words ? [a.x ?? "", b.x ?? ""] : null };
}

// The parts that kept their order, as many as can: the rest moved
function moved(list) {
  const at = list.map((part) => part.with.p === list[0].with.p ? part.with.at : -1), best = [];
  for (let i = 0; i < at.length; i++) {
    best[i] = { n: 1, from: -1 };
    for (let j = Math.max(0, i - 400); j < i; j++) if (at[j] < at[i] && best[j].n + 1 > best[i].n) best[i] = { n: best[j].n + 1, from: j };
  }
  let i = best.reduce((top, one, k) => (one.n > best[top].n ? k : top), 0);
  const kept = new Set();
  for (; i >= 0 && best[i]; i = best[i].from) kept.add(i);
  return list.filter((_, k) => !kept.has(k));
}
// Those of a part's children that stand elsewhere in it, and how far: none
// where it is another size itself, or where the last ones moved after some
// that stayed, which is room between two
function strays(list, parent, pixels) {
  const same = (p, q) => Math.abs(p - q) <= 0.6, from = parent.with.b, to = parent.b;
  // A page is as long as what is in it
  if (!same(from[2], to[2]) || (parent.p >= 0 && !same(from[3], to[3]))) return [];
  const by = list.map(({ b, with: a }) => [0, 1].map((n) => (b[n] - to[n]) - (a.b[n] - from[n])));
  const stayed = ([x, y]) => same(x, 0) && same(y, 0), found = [];
  for (let i = 0, end; i < list.length; i = end) {
    for (end = i + 1; end < list.length && same(by[end][0], by[i][0]) && same(by[end][1], by[i][1]);) end++;
    if (stayed(by[i]) || (i > 0 && (end === list.length || !stayed(by[i - 1]))) || (end < list.length && !stayed(by[end]))) continue;
    const [x, y] = by[i].map(Math.round), far = [Math.abs(x) >= 2 && `${Math.abs(x)} px ${x > 0 ? "right" : "left"}`, Math.abs(y) >= 2 && `${Math.abs(y)} px ${y > 0 ? "down" : "up"}`].filter(Boolean);
    if (!far.length) continue;
    for (const part of list.slice(i, end)) {
      const { b, with: a } = part;
      // Another size may only be set from the middle or the far side, and one
      // that shows nothing at either place was seen by nobody to move
      if (!same(a.b[2], b[2]) || !same(a.b[3], b[3]) || (pixels && alikeAt(pixels, a.b, a.b) && alikeAt(pixels, b, b))) continue;
      found.push({ part, said: `moved ${far.join(" and ")}` });
    }
  }
  return found;
}
const beside = (p, q) => Math.min(p[1] + p[3], q[1] + q[3]) - Math.max(p[1], q[1]) > Math.min(p[3], q[3]) / 2;

// ---- The whole ----
// before, after: parts as partsIn gives them. pixels: { a, b, width, height }
// of both pictures, or null. areas: where the pictures differ. A side with
// nofonts was drawn without its fonts (change-capture.mjs). Returns
// [{ name, before, after, lines: [{ text, before: [box], after: [box] }] }]
export function changesBetween(before, after, { pixels = null, areas = [] } = {}) {
  const A = treeOf(before), B = treeOf(after);
  pair(A, B);
  const up = (all, part) => (part.p < 0 ? null : all[part.p]);
  const headingIn = (all, part) => (part.head ??= [all.slice(part.at + 1, part.at + part.size).find((x) => x.k === "heading" && x.x)?.x])[0];
  // One a person would point at. One with a single thing in it is that
  // thing's frame, and one with no name would be called "Box"
  const holds = (b) => b.p < 0 || (b.with && CONTAINERS.has(b.k) && Math.max(b.size, b.with.size) > 2 && (PLAIN.has(b.k) || !!(headingIn(B, b) ?? headingIn(A, b.with) ?? b.n)));
  // The container of a part, as the part after the change
  function containerOf(all, part) {
    let at = part;
    while (at.p >= 0 && !(at.with && holds(all === A ? at.with : at))) at = up(all, at);
    return all === A ? at.with : at;
  }
  const around = (all, part) => containerOf(all, part.with && holds(all === A ? part.with : part) ? part : up(all, part) ?? part);
  const groups = new Map();
  // was, now: the part on either side
  function say(container, line) { (groups.get(container) ?? groups.set(container, []).get(container)).push(line); }

  // Added and removed, each once for all that is in it
  const gone = (all) => all.filter((part) => !part.with && up(all, part)?.with);
  // Whether a frame can be seen at all: one in the colour it stands on can't
  const under = (all, part) => { for (let at = up(all, part); at; at = up(all, at)) if (at.style.g) return at.style.g; return ""; };
  const shows = (all, { style, ...part }) => !!(style.i || style.h || style.b.some(Boolean) || (style.g && style.g !== under(all, part)));
  for (const [all, kind] of [[A, "removed"], [B, "added"]]) for (const part of gone(all)) {
    // One with no look of its own says nothing once all in it is elsewhere
    const frame = anyPaired(part);
    const seen = frame ? frameSeen(all, part) : part;
    if (seen) say(containerOf(all, up(all, part)), { part: seen, how: kind, frame, was: kind === "removed" ? seen : null, now: kind === "added" ? seen : null });
    // What is new in a frame put round what was there
    if (frame) for (const inner of deep(part)) say(containerOf(all, up(all, part)), { part: inner, how: kind, was: kind === "removed" ? inner : null, now: kind === "added" ? inner : null });
  }
  // The outermost of the frames put round the same things that can be seen
  function frameSeen(all, part) {
    if (shows(all, part)) return part;
    for (const child of part.children) { const seen = !child.with && anyPaired(child) && frameSeen(all, child); if (seen) return seen; }
    return null;
  }
  function deep(part) { return part.children.flatMap((child) => (child.with ? [] : anyPaired(child) ? deep(child) : [child])); }

  // A sidebar, whatever it is made of: down one edge of the page, and less
  // than half of it. Its width is its own; other boxes are as wide as their room
  function column([page], { k, b: [x, , w, h] }) {
    const across = page.b[2], left = x <= 1, right = x + w >= across - 1;
    return CONTAINERS.has(k) && left !== right && w < across / 2 && h >= Math.min(page.b[3], across / 2) * 0.8;
  }
  function inColumn(part) { for (let at = up(B, part); at; at = up(B, at)) if (at.with && column(B, at) && column(A, at.with)) return true; return false; }
  // What differs in those that are there on both sides
  const stands = (all, part) => { let at = up(all, part); while (at && !at.with) at = up(all, at); return at; };
  const inOrder = new Map(), squares = pixels && squaresOf(pixels), cover = pixels && [coverOf(A, squares), coverOf(B, squares)];
  for (const b of B) {
    const a = b.with;
    if (!a) continue;
    const { said, words = null } = phrasesOf(a, b, pixels, cover, !before.nofonts && !after.nofonts);
    if (column(B, b) && column(A, a) && wider(a.b[2], b.b[2], 4) && !inColumn(b)) said.unshift(`${b.b[2] > a.b[2] ? "wider" : "narrower"}, ${Math.round(a.b[2])} → ${Math.round(b.b[2])} px`);
    if (said.length || words) say(around(B, b), { part: b, how: "changed", said, words, was: a, now: b });
    if (b.p < 0) continue;
    if (stands(A, a)?.with !== stands(B, b)) say(around(B, up(B, b)), { part: b, how: "moved", said: ["moved"], was: a, now: b });
    else if (B[b.p].with && A[a.p].with === B[b.p]) (inOrder.get(b.p) ?? inOrder.set(b.p, []).get(b.p)).push(b);
  }
  for (const list of inOrder.values()) for (const b of moved(list)) {
    const a = b.with, next = list[list.indexOf(b) + 1] ?? list[list.indexOf(b) - 1];
    const sooner = list.filter((x) => x.at < b.at).length < list.filter((x) => x.with.at < a.at).length, row = next && beside(b.b, next.b);
    say(around(B, b.p >= 0 ? B[b.p] : b), { part: b, how: "moved", said: [`moved ${row ? (sooner ? "left" : "right") : sooner ? "up" : "down"}`], was: a, now: b });
  }
  // Whether something else in the container may have moved what is in it
  const pushed = (container) => groups.get(container)?.some((line) => line.how !== "changed" || line.words || line.said.some((s) => /px|space/.test(s)));
  // Moved in a part that stayed as it was, with those beside it staying too:
  // how far. Said once the room between others is, which it would hide
  const strayed = new Map();
  for (const list of inOrder.values()) {
    const container = around(B, B[list[0].p]);
    if (pushed(container)) continue;
    const found = strays(list, B[list[0].p], pixels);
    if (found.length) strayed.set(list, { container, found });
  }
  // More room between two that stood together: only where nothing else in
  // the container moved them apart
  for (const list of inOrder.values()) {
    const container = around(B, B[list[0].p]);
    if (strayed.has(list) || pushed(container)) continue;
    for (let i = 1; i < list.length; i++) {
      const [p, b] = [list[i - 1], list[i]];
      if (p.at + p.size !== b.at || p.with.at + p.with.size !== b.with.at) continue;
      const row = beside(p.b, b.b);
      if (row !== beside(p.with.b, b.with.b)) continue;
      const gap = (x, y) => (row ? y[0] - x[0] - x[2] : y[1] - x[1] - x[3]), was = gap(p.with.b, b.with.b), now = gap(p.b, b.b);
      if (Math.min(was, now) < -1 || !wider(was, now, 3)) continue;
      say(container, { part: b, how: "space", said: [`${now > was ? "more" : "less"} space ${row ? "beside" : "above"}`], was: b.with, now: b });
    }
  }
  for (const { container, found } of strayed.values()) for (const { part, said } of found) say(container, { part, how: "space", said: [said], was: part.with, now: part });

  // Said of the page where it is the whole page's
  const sweeping = new Map();
  for (const [container, lines] of groups) for (const line of lines) if (line.how === "changed") for (const one of line.said) if (SWEEPING.test(one)) {
    const swept = sweeping.get(one) ?? sweeping.set(one, { parts: [], containers: new Set() }).get(one);
    swept.parts.push(line);
    swept.containers.add(container);
  }
  for (const [one, { parts, containers }] of sweeping) {
    if (parts.length < SWEPT.parts || containers.size < SWEPT.containers) continue;
    for (const line of parts) line.said = line.said.filter((x) => x !== one);
    say(B[0], { part: B[0], how: "swept", said: [one], was: null, now: null, boxes: parts.slice(0, MARKS).map(({ was, now }) => ({ was: was.b, now: now.b })) });
  }
  const left = (line) => line.how !== "changed" || line.said.length || line.words;
  // Told of all the same, so it isn't said to look different for no reason
  const told = new Set([...groups.values()].flat().map((line) => line.now).filter(Boolean));
  for (const [container, lines] of groups) { const kept = lines.filter(left); if (kept.length) groups.set(container, kept); else groups.delete(container); }

  // Most of what was there gave way to something else: said so, and what is
  // in it isn't listed
  const redesigned = new Set();
  // How many in a part have no counterpart, from how many before each have none
  const sums = [A, B].map((all) => { const n = [0]; for (const part of all) n.push(n.at(-1) + (part.with ? 0 : 1)); return n; });
  const lost = (side, part) => sums[side][part.at + part.size] - sums[side][part.at + 1];
  // Outermost first, but the one in it that all of that is in, if there is one
  for (const b of B) {
    const a = b.with;
    if (!a || !holds(b) || a.size < 5 || inside(B, b, redesigned)) continue;
    const went = lost(0, a), came = lost(1, b);
    if (went <= (a.size - 1) / 2 || (came < went / 2 && (came <= 2 || came <= (b.size - 1) / 2))) continue;
    if (!B.slice(b.at + 1, b.at + b.size).some((x) => x.with && holds(x) && x.with.size >= 5 && lost(0, x.with) === went && lost(1, x) === came)) redesigned.add(b);
  }
  function inside(all, part, set) { for (let at = up(all, part); at; at = up(all, at)) if (set.has(at)) return at; return null; }
  for (const [container] of [...groups]) if (!redesigned.has(container) && inside(B, container, redesigned)) groups.delete(container);
  for (const container of redesigned) groups.set(container, [{ part: container, how: "redesigned", said: ["redesigned"], was: container.with, now: container }]);

  // What differs with nothing said of it
  for (const container of redesigned) told.add(container);
  const fonts = !before.nofonts && !after.nofonts, explain = (box, was, part) => reasonsAt({ A, B, pixels, fonts, styles: [before.styles, after.styles], phrases: (a, b, look = true) => phrasesOf(a, b, look ? pixels : null, null, fonts).said }, box, was, part);
  // Nothing twice of one part: what is said of it already is the reason. One
  // seen only at places too small to see is marked there, each of them, and
  // not all over the part: the viewer shows such a place larger
  const small = ([, , w, h]) => Math.max(w, h) <= SMALL;
  const because = (reasons, place) => {
    for (const { part, ...line } of reasons) {
      const lines = [...groups.values()].flat(), same = lines.find((x) => x.part === part && x.how === "because" && x.said.join() === line.said.join());
      if (same) { if (same.places && small(place.was) && small(place.now)) same.boxes.push(place); else if (same.places) { delete same.boxes; delete same.places; } continue; }
      if (lines.some((x) => x.now === part)) continue;
      const tiny = !line.boxes && small(place.was) && small(place.now) && !small(part.b);
      say(part.p < 0 ? part : around(B, part), { part, how: "because", ...line, ...(tiny ? { boxes: [place], places: true } : {}) });
    }
  };
  for (const { part, boxes } of unsaid(A, B, told, pixels, areas)) for (const { was, now } of boxes) because(explain(now, was, part), { was, now });
  // The pictures differ and no part said why
  if (!groups.size) for (const area of boxesOf(areas)) because(explain(area, area, null), { was: area, now: area });

  const nameOf = (container) => {
    if (container.p < 0 || container.k === "main") return NOUN.page;
    if (FRAME.has(container.k) && container.k !== "nav") return NOUN[container.k];
    const name = headingIn(B, container) ?? headingIn(A, container.with) ?? container.n;
    if (container.k === "nav") return name ? `${NOUN.nav} ${quoted(name, 30)}` : NOUN.nav;
    return cut(name ?? NOUN[container.k]);
  };
  const placed = [...groups].map(([container, lines]) => ({ container, name: nameOf(container), before: container.with.b, after: container.b, lines: linesOf(container, lines) })).filter((g) => g.lines.length);
  placed.sort((p, q) => p.after[1] - q.after[1] || p.after[0] - q.after[0] || p.container.at - q.container.at);
  const found = placed.slice(0, GROUPS).map(({ container: _, ...group }) => group);
  return found;
}
const boxesOf = (areas) => areas.slice(0, MARKS).map(({ x, y, w, h }) => [x, y, w, h]);

// The lines of one container, in page order, those that say the same as one
function linesOf(container, said) {
  const alone = (kind) => said.filter(({ part }) => part.k === kind && part !== container).length < 2 && count(container, kind) < 2;
  const titled = (part) => { for (const child of part.children) { const words = child.k === "heading" ? child.x : titled(child); if (words) return words; } return ""; };
  const labelled = (part) => (PLAIN.has(part.k) && !["form", "dialog", "table"].includes(part.k) ? "" : part.x || titled(part) || part.n || (CONTAINERS.has(part.k) || part.k === "row" ? part.all : ""));
  // Button "Save", "Trial", Title: as few words as tell it from the others
  function called(part, always = false) {
    const words = labelled(part), noun = part.k === "picture" && Math.max(part.b[2], part.b[3]) <= 40 ? "Icon" : NOUN[part.k];
    if (part.k === "text" && words) return quoted(words);
    return words && (always || !alone(part.k)) ? `${noun} ${quoted(words)}` : noun;
  }
  const rows = said.map((line) => {
    const { part, how } = line, box = line.now?.b ?? line.was?.b ?? line.boxes[0];
    if (how === "added" || how === "removed") return { ...line, box, same: `${how} ${part.k}`, text: `${called(part, !line.frame)} ${how}`, many: (n) => `${plural(part.k, n)} ${how}` };
    const rest = line.said.join("; ");
    if (how === "swept") return { ...line, box, same: rest, text: `${capital(rest)} all over` };
    const own = part === container, apart = /^(?:moved|changed)/.test(rest) ? " " : ": ";
    if (line.words) {
      const [from, to] = line.words, noun = NOUN[part.k].toLowerCase(), change = !from ? `${quoted(to)} added to a ${noun}` : !to ? `${quoted(from)} removed from a ${noun}` : fromTo(from, to);
      return { ...line, box, same: null, text: `${change}${rest ? `; ${rest}` : ""}` };
    }
    return { ...line, box, same: rest, text: own ? capital(rest) : `${called(part)}${called(part).endsWith("”") || /^(?:more|less|what|shape|painted|drawn|part of|now on|words|“)/.test(rest) ? apart : " "}${rest}`, many: (n) => `${called(part, true)} and ${n - 1} more${apart}${rest}` };
  }).sort((p, q) => p.box[1] - q.box[1] || p.box[0] - q.box[0] || byText(p.text, q.text));
  const lines = new Map();
  for (const [i, row] of rows.entries()) { const key = row.same ?? `#${i}`; (lines.get(key) ?? lines.set(key, []).get(key)).push(row); }
  return [...lines.values()].flatMap((alike) => {
    const least = ["added", "removed"].includes(alike[0].how) ? MANY : 2;
    return alike.length >= least && alike[0].many ? [{ text: alike[0].many(alike.length), rows: alike }] : alike.map((row) => ({ text: row.text, rows: [row] }));
  }).map(({ text, rows }) => {
    const marks = (side) => rows.flatMap((row) => row.boxes ? row.boxes.map((b) => b[side]) : row[side]?.b ? [row[side].b] : []).slice(0, MARKS);
    return { text, before: marks("was"), after: marks("now") };
  });
}
const count = (container, kind) => { let n = 0; const visit = (part) => { for (const child of part.children) { if (child.k === kind) n++; visit(child); } }; visit(container); return n; };

// Where a part that is on both sides looks different at its own place, and
// no line is about it: painted by something that is no part (a shape drawn
// before a box). Each small square of the page is the innermost part's there,
// and is looked at only where nothing that moved, changed, came or went is
// over it on either side
function unsaid(A, B, told, pixels, areas) {
  if (!pixels || told.has(B[0])) return [];
  const { a, b, width, height } = pixels, { across, down, each: eachSquare } = squaresOf(pixels), found = new Map();
  // How far it stands from where it stood, in whole pixels, or null
  const shifts = new Map();
  const shift = (part) => {
    if (shifts.has(part)) return shifts.get(part);
    let by = null;
    if (part.with && !told.has(part) && (part.p <= 0 || !under(part))) {
      const [p, q] = [part.with.b, part.b], dx = p[0] - q[0], dy = p[1] - q[1];
      if (Math.abs(p[2] - q[2]) <= 0.6 && Math.abs(p[3] - q[3]) <= 0.6 && within(dx) && within(dy)) by = [Math.round(dx), Math.round(dy)];
    }
    shifts.set(part, by);
    return by;
  };
  const under = (part) => { for (let at = B[part.p]; at; at = B[at.p]) if (told.has(at)) return true; return false; };
  // What lies over each square: 0 nothing, -1 something told of or of another
  // size, else how far all that is there stands from where it stood
  const codes = new Map(), codeOf = (by) => { const key = by.join(); return codes.get(key) ?? codes.set(key, codes.size + 1).get(key); };
  const over = (all) => {
    const squares = new Int32Array(across * down);
    for (const part of all) {
      const now = all === A ? part.with : part, plain = now && !told.has(now);
      // A box that only holds others may have grown with them
      if (part.p < 0 || (plain && holder(part))) continue;
      const by = plain ? shift(now) : null, code = by ? codeOf(by) : -1;
      eachSquare(part.b, (k) => { squares[k] = squares[k] && squares[k] !== code ? -1 : code; });
    }
    return squares;
  };
  // What is drawn on the page itself, where no part is: each place apart
  const bare = new Map();
  const before = over(A), after = over(B), owner = new Int32Array(across * down).fill(-1);
  for (const [n, part] of B.entries()) eachSquare(part.b, (k) => { owner[k] = n; });
  const clear = (squares, x, y, code) => {
    let all = true;
    eachSquare([x, y, BLOCK, BLOCK], (k) => { if (squares[k] && squares[k] !== code) all = false; });
    return all;
  };
  for (let j = 1; j < down - 1; j++) for (let i = 1; i < across - 1; i++) {
    const k = j * across + i, n = owner[k];
    // A square on an edge belongs to two
    if (n < 0 || [k - 1, k + 1, k - across, k + across].some((m) => owner[m] !== n)) continue;
    const part = B[n], by = shift(part), [x0, y0] = [i * BLOCK, j * BLOCK];
    if (!by || !clear(after, x0, y0, codeOf(by)) || !clear(before, x0 + by[0], y0 + by[1], codeOf(by))) continue;
    let differ = 0;
    for (let y = y0; y < Math.min(height, y0 + BLOCK); y++) for (let x = x0; x < Math.min(width, x0 + BLOCK); x++) {
      if (y + by[1] < 0 || y + by[1] >= height || x + by[0] < 0 || x + by[0] >= width) continue;
      if (differs(a, ((y + by[1]) * width + x + by[0]) * 4, b, (y * width + x) * 4, CLEAR.channel)) differ++;
    }
    if (differ <= CLEAR.pixels) continue;
    const at = n ? part : areas.find(({ x, y, w, h }) => x < x0 + BLOCK && x0 < x + w && y < y0 + BLOCK && y0 < y + h), all = n ? found : bare;
    if (!at) continue;
    const box = all.get(at) ?? all.set(at, [i, j, i, j]).get(at);
    box[0] = Math.min(box[0], i); box[2] = Math.max(box[2], i); box[3] = j;
  }
  return [...found, ...[...bare.values()].map((box) => [B[0], box])].map(([part, [x0, y0, x1, y1]]) => {
    const now = [x0 * BLOCK, y0 * BLOCK, (x1 - x0 + 1) * BLOCK, (y1 - y0 + 1) * BLOCK], [dx, dy] = shift(part);
    return { part, boxes: [{ was: [now[0] + dx, now[1] + dy, now[2], now[3]], now }] };
  });
}

// A container's first lines as one, for the card of the change
const LINES = 2;
export function inOneLine({ lines }) {
  const said = lines.slice(0, LINES).map(({ text }) => (/^\p{Lu}\p{Ll}/u.test(text) ? text[0].toLowerCase() + text.slice(1) : text));
  return `${said.join("; ")}${lines.length > LINES ? `; ${lines.length - LINES} more` : ""}`;
}

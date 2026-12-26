// What changed between two pages, said part by part: the parts of each
// (change-elements.mjs) are paired, what differs in a pair or has no
// counterpart becomes a line, and the lines stand under the container a
// person would point at. The pictures of both have the last word: a part that
// looks the same at its own place on both says nothing, and one that differs
// there with no line for it is looked into further (change-reasons.mjs).
// No browser or files. The same two pages give the same lines: ties go to
// the first in page order.
// Spec: docs/specs/2026-12-16-named-changes-design.md
import { wholePixels } from "./change-shot.mjs";
import { fullOf, lined, rare, reasonsAt, runs } from "./change-reasons.mjs";
import { byText, capital } from "./util.mjs";
// A link or a badge set in a line is a mark in its words: … (change-elements.mjs)
const unmarked = (words = "") => words.replace(/…/g, " ").replace(/\s+/g, " ").trim();

const CONTAINERS = new Set(["header", "nav", "footer", "main", "aside", "section", "article", "form", "dialog", "item", "table", "box"]);
// Named for what it is, whatever stands in it: the same on every page
const FRAME = new Set(["header", "nav", "footer", "aside"]);
// Pointed at even with no heading or label of its own: "Form"
const PLAIN = new Set([...FRAME, "main", "form", "dialog", "table"]);
const NOUN = { dot: "Dot", page: "Page", header: "Header", nav: "Menu", footer: "Footer", main: "Main part", aside: "Sidebar", section: "Section", article: "Article", form: "Form", dialog: "Window", item: "Item", table: "Table", row: "Row", box: "Box", icon: "Icon", heading: "Title", button: "Button", link: "Link", field: "Field", picture: "Picture", text: "Text" };
const PLURAL = { box: "boxes", picture: "pictures", dialog: "windows", nav: "menus" };
const WORDED = new Set(["heading", "button", "link", "field", "text"]);
// What a whole page can change in at once: said of the page where it is so
// many parts, in so many containers
const SWEEPING = /^(?:colour changed|border colour changed|font changed|corners (?:rounder|squarer)|shadow (?:added|removed|changed))$/, SWEPT = { parts: 12, containers: 4 };
const MANY = 4, STYLES = 3, MARKS = 40, GROUPS = 40, BLOCK = 8;
// As far across as what the viewer shows larger (CLOSE, viewer/said.js)
const SMALL = 40;
const cut = (words, most = 40) => (words.length > most ? `${words.slice(0, most - 1).trimEnd()}…` : words);
const quoted = (words, most) => `“${cut(words, most)}”`;
// Two long ones from just before where they part, so the difference is read
function fromTo(from, to) {
  const a = from.split(" "), b = to.split(" "), edits = Math.max(from.length, to.length) > 60 ? editsOf(from, to) : null;
  if (edits?.length > 1) return `${edits.slice(0, 2).map((one) => one.map((words) => quoted(words, 60)).join(" → ")).join(" and ")}${edits.length > 2 ? `, and ${edits.length - 2} more in it` : ""}`;
  let n = 0;
  while (n < Math.min(a.length, b.length) - 1 && a[n] === b[n]) n++;
  const skip = Math.max(from.length, to.length) > 40 && a.slice(0, n).join(" ").length > 15 ? Math.max(0, n - 2) : 0;
  return [a, b].map((words) => quoted(`${skip ? "…" : ""}${words.slice(skip).join(" ")}`, 60)).join(" → ");
}
// Two edits far apart in one paragraph, each with a word or two round it
function editsOf(from, to) {
  const a = from.split(" "), b = to.split(" "), out = [];
  for (let i = 0, j = 0; i < a.length || j < b.length;) {
    if (a[i] === b[j]) { i++; j++; continue; }
    let best = null;
    // On from where three words are the same again
    for (let sum = 1; sum <= 24 && !best; sum++) for (let p = 0; p <= sum; p++) { const [x, y] = [i + p, j + sum - p]; if (x <= a.length && y <= b.length && [0, 1, 2].every((n) => a[x + n] === b[y + n])) { best = [x, y]; break; } }
    if (!best) return null;
    const round = (all, at, end) => `${at > 1 ? "…" : ""}${all.slice(Math.max(0, at - 1), end + 1).join(" ")}${end + 1 < all.length ? "…" : ""}`;
    out.push([round(a, i, best[0]), round(b, j, best[1])]);
    [i, j] = best;
  }
  return out;
}
// The round mark before a status
const dotted = (part) => part.k === "box" && part.size < 2 && !part.all && Math.max(part.b[2], part.b[3]) <= 16 && Math.abs(part.b[2] - part.b[3]) <= 1 && part.b[2] > 2 && part.style.r >= part.b[2] / 2;
const plural = (kind, n) => `${n} ${PLURAL[kind] ?? `${NOUN[kind].toLowerCase()}s`}`;

// The parts as a tree: each with its children, what is in it, and its words
const EMPTY = /^(?:undefined|null|NaN|\[object Object\])$/;
function treeOf({ styles, parts }) {
  const all = parts.map((part, at) => ({ ...part, at, style: styles[part.s], children: [], size: 1, words: part.x ?? "" }));
  // What code wrote where it had no words is no name
  for (const part of all) { if (EMPTY.test(part.n ?? "")) delete part.n; if (part.p >= 0) all[part.p].children.push(part); }
  for (let at = all.length - 1; at > 0; at--) all[all[at].p].size += all[at].size;
  const wordsIn = (part) => (part.all ??= [part.x ?? "", ...part.children.map(wordsIn)].filter(Boolean).join(" ").slice(0, 2000));
  for (const part of all) { part.all = wordsIn(part); part.bag = null; }
  // One with nothing but a picture in it is called as that is
  for (const part of all) if (["item", "link", "button"].includes(part.k) && !part.all && !part.n && part.size <= 4) { const names = new Set(all.slice(part.at + 1, part.at + part.size).map((x) => x.n).filter(Boolean)); if (names.size === 1) [part.n] = names; }
  // A header, foot or aside with a title, set in the page's text, is a box there: no bar of the page's
  for (const part of all) if (["header", "footer", "aside"].includes(part.k) && part.b[3] < 400 && all.slice(part.at + 1, part.at + part.size).some((x) => x.k === "heading" && x.x)) for (let at = all[part.p]; at; at = all[at.p]) if (["main", "article", "section", "form", "dialog"].includes(at.k)) part.set = true;
  const pressed = all.filter((part) => ["button", "link"].includes(part.k) && part.x);
  for (const part of all) {
    // An icon or a line in something to press is told by the words of that
    if (["picture", "box"].includes(part.k) && !part.n && !part.all && part.size < 2) for (let at = all[part.p], n = 0; at && n < 3; at = all[at.p], n++) if (["button", "link"].includes(at.k) || (at.k === "item" && at.size <= 8 && at.all && at.all.length <= 40)) { const words = at.x || at.n || at.all; if (words) part.owner = { k: at.k, x: words }; break; }
    // The line under the tab that is open is that tab's
    if (part.k === "box" && !part.owner && !part.all && !part.n && part.size < 2 && part.b[3] <= 4 && part.b[2] >= 16) { const its = pressed.find(({ b }) => Math.abs(b[0] - part.b[0]) <= 2 && Math.abs(b[2] - part.b[2]) <= 4 && Math.abs(b[1] + b[3] - part.b[1]) <= 6); if (its) part.owner = { k: its.k, x: its.x }; }
    // Else by the card it stands in, a small one, where that has words: never a number
    if (part.k === "picture" && !part.owner && !part.n && small40(part) && part.p > 0) for (let at = all[part.p], n = 0; at && at.p >= 0 && n < 5 && at.size <= 14; at = all[at.p], n++) if (boxed(at.style) && at.all) {
      const words = all.slice(at.at + 1, at.at + at.size).find((x) => ["heading", "text", "link"].includes(x.k) && /\p{L}{2}/u.test(x.x ?? "") && x.x.length <= 40);
      if (words) part.card = { at: at.at, x: words.x };
      break;
    }
    // A switch nobody labelled is told by the words it stands beside, where it is the only one there
    if (part.k === "field" && !part.l && !part.n && !part.x && part.p >= 0) { const its = all[part.p].children, first = its.find((x) => ["text", "heading"].includes(x.k) && x.x); if (first && its.filter((x) => x.k === "field").length === 1 && part.b[1] < first.b[1] + all[part.p].b[3] && ["ticked", "on"].includes(part.q?.[0])) part.l = first.x; }
  }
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
// Two colours nobody can tell apart are one, however each was written
const numbersIn = (colour) => (colour.match(/[\d.]+/g) ?? []).map(Number);
function sameTint(p, q) {
  if (p === q) return true;
  if (!/^rgba?\(/.test(p ?? "") || !/^rgba?\(/.test(q ?? "")) return false;
  const [x, y] = [numbersIn(p), numbersIn(q)];
  return x.length % 4 === y.length % 4 && x.length === y.length && x.every((n, k) => Math.abs(n - y[k]) <= (x.length % 4 === 0 && k % 4 === 3 ? 0.03 : 2));
}
const small40 = ({ k, b }) => k === "picture" && Math.max(b[2], b[3]) <= SMALL;
const same = (s, t, key) => (["c", "g", "bc"].includes(key) ? sameTint(s[key], t[key]) : s[key] === t[key]);
// How unlike two parts of one kind are: their words, then their shape
function unlike(a, b) {
  const shape = Math.abs(Math.log((a.b[2] + 8) / (b.b[2] + 8))) + Math.abs(Math.log((a.b[3] + 8) / (b.b[3] + 8)));
  const look = ["z", "w", "c", "g", "r"].filter((key) => !same(a.style, b.style, key)).length;
  const alike = shared(a, b);
  // One that says something and one that says nothing of it
  const mute = (a.k === "link" || a.k === "button") && !a.x !== !b.x && !alike;
  return 2 * (1 - alike) + shape + look / 5 + (a.i === b.i ? 0 : 0.5) + (mute ? 2 : 0);
}
const TOO_UNLIKE = 3.6;
function pair(before, after) {
  const join = (a, b) => { a.with = b; b.with = a; };
  const tables = new Map();
  // One of each, told by a key both give, the first with the first
  // What can be seen first: under it may lie another of the same
  function byKey(as, bs, key, once = false) { if ([as, bs].some((all) => all.some((x) => x.v))) keyed(as, bs, (part) => !part.v && key(part), once); keyed(as, bs, key, once); }
  function keyed(as, bs, key, once) {
    const found = new Map(), count = new Map();
    for (const a of as) { const k = !a.with && !a.lone && key(a); if (k) (found.get(k) ?? found.set(k, []).get(k)).push(a); }
    for (const b of bs) { const k = !b.with && !b.lone && key(b); if (k) count.set(k, (count.get(k) ?? 0) + 1); }
    for (const b of bs) {
      const k = !b.with && !b.lone && key(b), list = k && found.get(k);
      if (!list?.length || (once && (list.length > 1 || count.get(k) > 1))) continue;
      join(list.shift(), b);
    }
  }
  // The column on the other side: of a table that has as many, the same one
  const maps = new Map(), columnIn = (other, row, c) => {
    const twin = row.with, [rowA, rowB] = other === before ? [twin, row] : [row, twin], [a, b] = [tableOf(before, rowA), tableOf(after, rowB)];
    if (!a || !b) return row.cells === twin.cells ? c : null;
    if (!maps.has(b)) maps.set(b, columnsOf(before, a, after, b));
    const pair = maps.get(b)?.pairs.find((one) => one[other === before ? 1 : 0] === c);
    return maps.get(b) ? pair?.[other === before ? 0 : 1] ?? null : row.cells === twin.cells ? c : null;
  };
  // The words over a field, or its own label's
  const labels = new Map(), labelOf = (all, field) => {
    if (!labels.has(field)) labels.set(field, field.l || all[field.p].children.find((x) => x !== field && ["text", "heading"].includes(x.k) && x.x && Math.abs(x.b[0] - field.b[0]) <= 24 && field.b[1] - x.b[1] - x.b[3] >= -2 && field.b[1] - x.b[1] - x.b[3] <= 16)?.x || null);
    return labels.get(field)?.replace(/[\s*:]+$/, "").toLowerCase() ?? null;
  };
  const sameWords = (part) => (part.all ? `${part.k} ${part.all}` : part.i || part.n ? `${part.k} ${part.n ?? ""} ${part.i ?? ""}` : null);
  // Something put round it on one side: the one in there that says the same
  // and looks the same is it, not what was put round
  const alike = (x, y) => x.k === y.k && x.all === y.all && ["g", "i", "bc", "h", "r"].every((key) => same(x.style, y.style, key)) && x.style.b.join() === y.style.b.join();
  function wrapped(as, bs, all, join) {
    for (const x of as) {
      if (x.with || !CONTAINERS.has(x.k) || x.all.length < 3 || bs.some((y) => !y.with && alike(x, y))) continue;
      for (const y of bs) {
        if (y.with || y.size < 2 || !y.all.includes(x.all)) continue;
        const its = all.slice(y.at + 1, y.at + y.size).filter((z) => !z.with && alike(x, z));
        if (its.length === 1) { join(x, its[0]); break; }
      }
    }
  }
  // Of several that say the same, the one beside what is matched already
  function follow(as, bs, key) {
    const at = new Map(as.map((x, i) => [x, i]));
    for (const by of [1, -1]) for (let n = 0; n < bs.length; n++) {
      const j = by > 0 ? n : bs.length - 1 - n, b = bs[j], next = bs[j - by]?.with, a = next && at.has(next) ? as[at.get(next) + by] : null;
      if (a && !b.with && !a.with && key(b) && key(a) === key(b)) join(a, b);
    }
  }
  // A row's cells, each column with the one it was (columnsOf)
  function children(a, b) {
    if (a.k === "table" && b.k === "table") tables.set(a, columnsOf(before, a, after, b));
    const by = a.k === "row" && b.k === "row" && tables.get(tableOf(before, a));
    if (!by || tableOf(after, b) !== tableOf(before, a).with || [...a.children, ...b.children].some((x) => x.c === undefined)) return among(a.children, b.children);
    for (const [n, m] of by.pairs) among(a.children.filter((x) => x.c === n), b.children.filter((x) => x.c === m));
    for (const [row, gone] of [[a, by.gone], [b, by.came]]) for (const x of row.children) if (gone.has(x.c)) x.lone = true;
  }
  function among(as, bs) {
    // A field numbered by a library (input-6) is told by its label
    byKey(as, bs, (part) => part.id && !(part.k === "field" && /[-_]\d+$/.test(part.id)) && `${part.k} ${part.id}`, true);
    wrapped(as, bs, after, join);
    wrapped(bs, as, before, (y, x) => join(x, y));
    const fields = [as, bs].map((list) => list.filter((x) => x.k === "field"));
    if (fields[0].length && fields[1].length) {
      const label = (x) => labelOf(fields[0].includes(x) ? before : after, x);
      keyed(fields[0], fields[1], (x) => label(x) && `field ${label(x)}`, true);
    }
    byKey(as, bs, sameWords, true);
    follow(as, bs, sameWords);
    byKey(as, bs, sameWords);
    // An icon to press, by its drawing
    const pressed = (part) => { const its = ["button", "link"].includes(part.k) && !part.all && !part.n && part.children.length === 1 && part.children[0]; return its && its.k === "picture" && its.d ? `${part.k} ${its.d}` : null; };
    byKey(as, bs, pressed, true);
    follow(as, bs, pressed);
    byKey(as, bs, pressed);
    // The same words, now a link or no longer one
    byKey(as, bs, (part) => ["text", "link", "button", "heading", "item"].includes(part.k) && part.x);
    // Where each stands: after which of those that are told already. Two with
    // no word in common are one only where they stand in the same place
    for (const [list, key] of [[as, (x) => x.with.at], [bs, (x) => x.at]]) { let last = -1; for (const x of list) { x.after = last; if (x.with) last = key(x); } }
    const left = as.filter((x) => !x.with), right = bs.filter((x) => !x.with);
    const scores = [];
    // Of a table that shows other rows, one isn't the one that stood there
    const rows = [left, right].every((list) => list.filter((x) => x.k === "row").length >= OTHERS), first = (x) => x.children.find((y) => y.x && /\p{L}|\d/u.test(y.x))?.x;
    // Nor of cards: other words, under another title, beside another picture
    const cards = [left, right].every((list) => list.filter(titledCard).length >= OTHERS), drawing = (x) => x.children.filter((y) => y.k === "picture").map((y) => y.i || y.d || "").join();
    // Nor is a note in the place of a list ("Nothing yet") any one line of it
    const texts = [left, right].map((list) => list.filter((x) => x.k === "text").length), sparse = Math.min(...texts) <= 3 && Math.max(...texts) >= 2 * Math.min(...texts) + 2;
    // Each by where it is among those of its kind. As many with no words on
    // both sides are told by their order, whatever their shape is now
    const ranked = (list) => { const n = new Map(), mute = new Map(); for (const x of list) { x.rank = n.get(x.k) ?? 0; n.set(x.k, x.rank + 1); if (!x.all && !x.i && !x.n) mute.set(x.k, (mute.get(x.k) ?? 0) + 1); } return [n, mute]; };
    const [[nl, ml], [nr, mr]] = [ranked(left), ranked(right)];
    // A list of hundreds is paired near where each one stood
    for (const [i, x] of left.entries()) for (const [j, y] of right.entries()) {
      if (x.k !== y.k || (left.length * right.length > 40_000 && Math.abs(i - j) > 50)) continue;
      if (x.after !== y.after && x.all && y.all && !shared(x, y)) continue;
      // A field under other words, as another of the form's, is another field
      if (x.k === "field" && fields[0].indexOf(x) !== fields[1].indexOf(y)) { const [p, q] = [labelOf(before, x), labelOf(after, y)]; if (p && q && !p.split(/\s+/).some((word) => q.split(/\s+/).includes(word))) continue; }
      // An icon to press is no wide button with words
      if (otherPress(x, y)) continue;
      if (sparse && x.k === "text" && x.all && y.all && !shared(x, y)) continue;
      if (rows && x.k === "row" && shared(x, y) < 0.34 && first(x) !== first(y)) continue;
      if (cards && titledCard(x) && titledCard(y) && shared(x, y) < 0.2 && drawing(x) !== drawing(y)) continue;
      // "No projects yet" in the place of the rows is none of them
      if (x.k === "row" && x.children.length !== y.children.length && !shared(x, y)) continue;
      const mute = !x.all && !y.all && ml.get(x.k) === mr.get(x.k) && nl.get(x.k) === ml.get(x.k) && nr.get(x.k) === mr.get(x.k);
      const score = (mute ? Math.min(3, Math.abs(x.rank - y.rank)) : unlike(x, y)) + Math.abs(x.rank / nl.get(x.k) - y.rank / nr.get(x.k)) / 10 + (x.after === y.after ? 0 : 0.2) + (!x.v === !y.v ? 0 : 0.3);
      if (score < TOO_UNLIKE) scores.push([Math.round(score * 1e6), i, j]);
    }
    for (const [, i, j] of scores.sort((p, q) => p[0] - q[0] || p[1] - q[1] || p[2] - q[2])) if (!left[i].with && !right[j].with) join(left[i], right[j]);
    // The only button (title) of a part with no counterpart on either side, as
    // manieth of as many: called otherwise now, wherever it stands
    for (const kind of ["button", "heading"]) {
      const [x, y] = [as, bs].map((list) => { const all = list.filter((z) => z.k === kind), free = all.filter((z) => !z.with); return free.length === 1 && free[0].x ? { part: free[0], n: all.indexOf(free[0]), of: all.length } : null; });
      if (x && y && x.n === y.n && x.of === y.of) join(x.part, y.part);
    }
    // What is in a row that came or went whole is its own, whatever says the same elsewhere
    if (rows) for (const [list, all] of [[left, before], [right, after]]) for (const x of list) if (!x.with && x.k === "row") for (const y of all.slice(x.at + 1, x.at + x.size)) y.lone = true;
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
  // The words of a cell that has a badge or a picture beside them now
  byKey(before, after, (part) => (part.k === "text" && unmarked(part.x).length > 2 ? unmarked(part.x) : null), true);
  trailing();
  unframed(before, after, join);
  unframed(after, before, (b, a) => join(a, b));
  trailing();
  again();
  // A layout put round what was there, or taken from round it, parts the same
  // things: a box that became a landmark, and what has too few words to be
  // told by them, are told by where they stand
  byPlace(before, after, (a, b) => a.k !== b.k && CONTAINERS.has(a.k) && CONTAINERS.has(b.k) && a.all && a.all === b.all && overlap(a.b, b.b) > 0.7);
  again();
  // The same drawing, set in a box of its own now or no longer
  const drawn = (all, d) => all.filter((x) => !x.with && x.k === "picture" && x.d === d).length;
  byPlace(before, after, (a, b) => a.k === "picture" && b.k === "picture" && !!a.d && a.d === b.d && !otherPress(before[a.p], after[b.p]) && (strayed(a, b) <= 2 * NEAR || (drawn(before, a.d) === 1 && drawn(after, b.d) === 1)), true);
  byPlace(before, after, (a, b) => a.k === b.k && a.k !== "page" && !CONTAINERS.has(a.k) && sameWords(a) === sameWords(b) && Math.abs(a.b[2] - b.b[2]) <= 2 && Math.abs(a.b[3] - b.b[3]) <= 2 && strayed(a, b) <= NEAR);
  again();
  // How far one stands from where the other did, or from where that would be
  // had it gone along with what is matched nearest to it
  function strayed(a, b) {
    if (!near.has(a)) near.set(a, before.reduce((best, x) => (x.with && !holder(x) && (!best || apart(a.b, x.b) < apart(a.b, best.b)) ? x : best), null));
    const by = near.get(a), [dx, dy] = by ? [by.with.b[0] - by.b[0], by.with.b[1] - by.b[1]] : [0, 0];
    return Math.min(apart(a.b, b.b), apart([a.b[0] + dx, a.b[1] + dy, a.b[2], a.b[3]], b.b));
  }
  // The same e-mail under five names, each in a card of its own now: what comes
  // right after the same thing and says the same is the same, and so is the one
  // line between two that are
  function trailing() {
    const leaves = (all) => all.filter((x) => x.p >= 0 && !CONTAINERS.has(x.k) && x.k !== "row" && !x.v), [as, bs] = [leaves(before), leaves(after)], place = new Map(as.map((x, i) => [x, i]));
    for (const [j, b] of bs.entries()) {
      const last = j && bs[j - 1].with, a = last && place.has(last) ? as[place.get(last) + 1] : null;
      if (b.with || b.lone || !a || a.with || a.lone || a.k !== b.k || !a.all) continue;
      const next = bs[j + 1], then = as[place.get(a) + 1], held = next && then && (next.with === then || (!next.with && !then.with && next.all && next.all === then.all));
      if (a.all === b.all || (b.k === "text" && held && shared(a, b))) join(a, b);
    }
  }
  // Words that were a part with a look, and are in a box at its place now:
  // <td>Open</td>, <td><span>Open</span></td>, <td><a>Open</a></td>
  function unframed(as, bs, join) {
    for (const f of bs) {
      if (f.with || f.p < 0 || !bs[f.p].with || !CONTAINERS.has(f.k)) continue;
      // In a cell that says something else now, by its column
      if (bs[f.p].k === "row" && f.c !== undefined && f.all) {
        const was = bs[f.p].with.children.filter((x) => x.c === columnIn(as, bs[f.p], f.c)), its = bs[f.p].children.filter((x) => x.c === f.c), inner = f.children.filter((x) => x.x);
        if (was.length === 1 && its.length === 1 && !was[0].with && was[0].k === "text" && inner.length === 1 && inner[0].k === "text" && !inner[0].with) { join(was[0], inner[0]); continue; }
      }
      // What says the same in there, and the one line of words left on either side
      const round = bs[f.p].with, loose = (all, x) => all.slice(x.at + 1, x.at + x.size).filter((y) => !y.with && !CONTAINERS.has(y.k)), theirs = loose(as, round), ours = loose(bs, f);
      if (bs[f.p].k !== "row" && ours.length > 1) {
        keyed(theirs, ours, sameWords, true);
        const [p, q] = [theirs, ours].map((list) => list.filter((y) => !y.with && y.k === "text"));
        if (p.length === 1 && q.length === 1 && shared(p[0], q[0])) join(p[0], q[0]);
      }
      const had = bs[f.p].with.children.filter((x) => !x.with && x.k === "text" && (Math.abs(x.b[0] - f.b[0]) <= 3 || bs[f.p].with.children.indexOf(x) === bs[f.p].children.indexOf(f))).sort((p, q) => Math.abs(p.b[1] - f.b[1]) - Math.abs(q.b[1] - f.b[1]));
      for (const a of had) { const inner = bs.slice(f.at + 1, f.at + f.size).find((x) => !x.with && ["text", "link", "button"].includes(x.k) && unmarked(x.x) === unmarked(a.x)); if (inner) { join(a, inner); break; } }
    }
  }
  // The nearest first. Only what stands in the same part, whatever unmatched
  // frames are between: what is in a part that came or went whole is its own
  function byPlace(as, bs, same, any = false) {
    const room = (all, x) => { let at = home(all, x); while (any && at.p >= 0 && !CONTAINERS.has(at.k)) at = home(all, at); return at; };
    const free = (all) => all.filter((x) => !x.with && !x.lone && x.p >= 0 && (any || framed(all, x))), left = free(as), right = free(bs), found = [];
    for (const a of left) for (const b of right) if (same(a, b) && room(as, a).with === room(bs, b)) found.push([strayed(a, b), a, b]);
    for (const [, a, b] of found.sort((p, q) => p[0] - q[0] || p[1].at - q[1].at || p[2].at - q[2].at)) if (!a.with && !b.with) join(a, b);
  }
}
// Icons that went with the words beside them, and weren't redrawn: of two that
// changed places, each is the one drawn as it is, beside what it stood beside
function withWords(before, after) {
  const beside = (all, x, by) => { const its = all[x.p].children; return its[its.indexOf(x) + by]; };
  for (const parent of after) {
    const its = parent.children.filter((x) => x.k === "picture" && x.d && x.with?.d && x.d !== x.with.d && x.with.p === parent.with?.at);
    for (const x of its) {
      const y = x.d !== x.with.d && its.find((one) => one !== x && one.with.d === x.d && one.with.d !== one.d && [1, -1].some((by) => beside(after, x, by)?.with && beside(after, x, by).with === beside(before, one.with, by)));
      if (!y) continue;
      const [p, q] = [x.with, y.with];
      x.with = q; q.with = x; y.with = p; p.with = y;
    }
  }
}
const OTHERS = 3;
const titledCard = (x) => CONTAINERS.has(x.k) && x.children.length > 1 && !x.id && (x.children.some((y) => y.k === "heading") || !!cardTitle(x));
// Cards in the place of as many others, and the rest of the part still there
const othersOnly = (a, b) => { const [went, came] = [a, b].map((x) => x.children.filter((y) => !y.with)); return went.length >= OTHERS && went.length === came.length && [...went, ...came].every(titledCard) && b.children.length > came.length; };
// An icon to press, and a wide button with words
const otherPress = (x, y) => x?.k === "button" && y?.k === "button" && !x.x !== !y.x && Math.max(x.b[2], y.b[2]) > 4 * Math.min(x.b[2], y.b[2]);
const tableOf = (all, part) => { let at = part; while (at && at.k !== "table") at = all[at.p]; return at ?? null; };
// Which column of a table is which, by the words over each: pairs, those that
// went and those that came. null where the first row says too little
function columnsOf(before, a, after, b) {
  const rowsIn = (all, table) => all.slice(table.at + 1, table.at + table.size).filter((x) => x.k === "row" && tableOf(all, x) === table);
  const [as, bs] = [rowsIn(before, a), rowsIn(after, b)], heads = [as, bs].map((rows) => rows[0] && Array.from({ length: rows[0].cells ?? 0 }, (_, n) => rows[0].children.filter((x) => x.c === n).map((x) => x.all || x.n || "").join(" ").trim()));
  if (heads.some((head) => !head || head.filter(Boolean).length < 2 || [...new Set(head.filter(Boolean))].length < head.filter(Boolean).length) || [as, bs].some((rows) => rows.length < 2)) return null;
  const [from, to] = heads, low = (list) => list.map((words) => words.toLowerCase()), only = [from, to].every((list) => new Set(low(list).filter(Boolean)).size === list.filter(Boolean).length), pairs = from.map((words, n) => [n, words ? (only ? low(to).indexOf(words.toLowerCase()) : to.indexOf(words)) : -1]).filter(([, m]) => m >= 0), left = (n, m) => [from.map((_, i) => i).filter((i) => !pairs.some(([p]) => p === i) && !from[i] === n), to.map((_, i) => i).filter((i) => !pairs.some(([, q]) => q === i) && !to[i] === m)];
  // Those with no words over them (a box to tick, a menu), in their order
  const [mute, muted] = left(true, true);
  const partner = (n) => (n < 0 ? -1 : pairs.find(([p]) => p === n)?.[1]);
  if (mute.length === muted.length) mute.forEach((n, i) => pairs.push([n, muted[i]]));
  // Else each beside the one it stood beside. A heading out of view, in a
  // table that scrolls, may have words nobody could read
  else {
    const out = (rows, n) => { const its = rows[0].children.filter((x) => x.c === n); return its.length > 0 && its.every((x) => x.v === 2); };
    const free = (m) => m >= 0 && m < to.length && !pairs.some(([, q]) => q === m);
    for (let n = 0; n < from.length; n++) {
      if (partner(n) !== undefined || partner(n - 1) === undefined) continue;
      const m = partner(n - 1) + 1;
      if (free(m) && ((!from[n] && !to[m]) || (!from[n] && out(as, n)) || (!to[m] && out(bs, m)))) pairs.push([n, m]);
    }
  }
  // Called otherwise now: in the same place, and as many of it say the same
  const says = (row, n) => row.children.filter((x) => x.c === n).map((x) => x.all).join(" "), [went, came] = left(false, false);
  const alike = (x, y) => x === y || (Math.min(x.length, y.length) >= 4 && (x.includes(y) || y.includes(x)));
  for (const n of went) for (const m of came) {
    if (pairs.some(([p, q]) => p === n || q === m || p < n !== q < m)) continue;
    const body = as.slice(1).filter((row) => says(row, n)), found = [...new Set(bs.slice(1).map((row) => says(row, m)))].filter(Boolean);
    const stayed = body.length > 0 && body.filter((row) => found.some((x) => alike(says(row, n), x))).length >= body.length / 2;
    // Beside another that went or came, only by what stands in it
    if (partner(n - 1) !== m - 1) { if (stayed) pairs.push([n, m]); continue; }
    const [p, q] = [from[n], to[m]].map((words) => new Set(words.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)));
    if ([...p].every((word) => q.has(word)) || [...q].every((word) => p.has(word)) || (!body.length && went.length === 1) || stayed) pairs.push([n, m]);
  }
  const rest = (count, k) => new Set(Array.from({ length: count }, (_, i) => i).filter((i) => !pairs.some((one) => one[k] === i)));
  return { pairs: pairs.sort((p, q) => p[0] - q[0]), gone: rest(from.length, 0), came: rest(to.length, 1), from, to };
}
const NEAR = 48, FAR = 96, EDGE = 16, SECTION = 240, TOLD = 8;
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
// A place on the page itself no larger than this, drawn otherwise, is no news beside other lines
const PATCH = 128 * 128;
// "5,359", "$24 K", "$ 9.99/per month": a figure is no title, however large
const FIGURE = /^[^\p{L}\d]*\d[\d.,\s]*(?:%|\p{L}{1,2})?\s*(?:$|\/\s*\p{L})/u;
// The words a card with no heading begins with, where they read as its title
function cardTitle(part) {
  // Two things are a title and what it is of only where the other is no words: a chart, a table
  const body = part.children[1]?.k === "box" && part.children[1].children.length === 1 ? part.children[1].children[0] : part.children[1];
  const pictured = part.children.length === 2 && ["picture", "table"].includes(body.k) && body.b[3] >= 60;
  if (part.k !== "box" || !boxed(part.style) || (part.children.length < 3 && !pictured) || part.b[3] < 60 || part.b[2] < 120) return undefined;
  // The first of a list whose rows after it have a box each is a row as they are
  const begins = (x) => x.children.slice(0, 3).map((y) => y.k).join();
  if (part.children[0].k === "picture" && part.children.some((x) => x.k === "box" && x.children.length > 2 && begins(x) === begins(part))) return undefined;
  const [first, second, third] = part.children, bar = first.k === "box" && first.children.length === 1 && first.b[3] < 60 && first.b[2] > part.b[2] * 0.8, title = bar ? first.children[0] : first.k === "picture" ? second : first;
  // The words over a field are the field's
  if ((title === first ? second : third)?.k === "field") return undefined;
  return title.k === "text" && title.x && title.x.length <= 40 && /\p{L}/u.test(title.x) && !title.children.length ? title : undefined;
}
const firstHeading = (part) => { for (const child of part.children) { const found = child.k === "heading" && child.x ? child : firstHeading(child); if (found) return found; } return null; };
// A box that only holds others is seen between them, the rest where it is
const holder = (part) => part.children.length > 0 && !WORDED.has(part.k) && part.k !== "picture";
// How many parts are over each square
function coverOf(all, squares) {
  const n = new Uint16Array(squares.across * squares.down);
  for (const part of all) if (part.p >= 0 && part.v !== 2 && (!holder(part) || (!part.with && (part.style.g || part.style.i)))) squares.each(part.b, (k) => { n[k]++; });
  return n;
}
// Whether what stands at two places looks the same: null where they can't be
// laid on each other (another size, or a fraction of a pixel apart). alone:
// only where nothing else is over it, told from how many parts are
function alikeAt(pixels, p, q, alone = null, channel = FAINT.channel) {
  if (!pixels || Math.abs(p[2] - q[2]) > 0.6 || Math.abs(p[3] - q[3]) > 0.6 || !within(q[0] - p[0]) || !within(q[1] - p[1])) return null;
  const { a, b, width, height } = pixels, dx = Math.round(q[0] - p[0]), dy = Math.round(q[1] - p[1]), x0 = Math.max(0, Math.floor(p[0]), -dx), y0 = Math.max(0, Math.floor(p[1]), -dy);
  const x1 = Math.min(width, Math.ceil(p[0] + p[2]), width - dx), y1 = Math.min(height, Math.ceil(p[1] + p[3]), height - dy), across = Math.ceil(width / BLOCK);
  const shared = (x, y) => alone[0][Math.floor(y / BLOCK) * across + Math.floor(x / BLOCK)] > 1 || alone[1][Math.floor((y + dy) / BLOCK) * across + Math.floor((x + dx) / BLOCK)] > 1;
  let n = 0;
  if (x1 <= x0) return true;
  const { words: s, bytes: whole } = wholePixels(a), { words: t, bytes: other } = wholePixels(b);
  for (let y = y0; y < y1; y++) {
    const i = y * width, j = (y + dy) * width + dx;
    if (whole.compare(other, (j + x0) * 4, (j + x1) * 4, (i + x0) * 4, (i + x1) * 4) === 0) continue;
    for (let x = x0; x < x1; x++) if (s[i + x] !== t[j + x] && differs(a, (i + x) * 4, b, (j + x) * 4, channel) && !(alone && shared(x, y)) && ++n > FAINT.pixels) return false;
  }
  return true;
}

// ---- What differs in a pair ----
// Where the bullet of an item is, left of it
const bulletOf = ([x, y, , h]) => [Math.max(0, x - 40), y, Math.min(x, 40), h];
// What a box round something looks like
const LOOK = ["g", "i", "b", "bc", "h", "r"];
const boxed = (x) => !!(x.g || x.i || x.h || x.b.some(Boolean));
const wider = (a, b, by = 0.5) => (Math.abs(a - b) < by ? 0 : b > a ? 1 : -1);
const px = (n) => String(Math.round(n * 10) / 10);
const shadowSaid = (s, t) => (!s.h ? "shadow added" : !t.h ? "shadow removed" : "shadow changed");
const grown = ([x, y, w, h], by = 6) => [x - by, y - by, w + 2 * by, h + 2 * by];
const shadowed = (pixels, a, b) => alikeAt(pixels, grown(a.b, 16), grown(b.b, 16)) === false;
// As phrases, each what is said after the part's name
// fonts: whether both pages were drawn in their own
function phrasesOf(a, b, pixels, cover, fonts = true) {
  // An item or a box may have words of its own too
  const said = [], s = a.style, t = b.style, worded = (WORDED.has(a.k) && (a.x || b.x)) || (a.x && b.x && a.k !== "picture" && a.k !== "page");
  // A small one's squares are its neighbours' too
  const blended = numbersIn(s.c).length !== numbersIn(t.c).length && alikeAt(pixels, a.b, b.b, null, 24) === true, inked = blended || same(s, t, "c");
  const large = a.k === "picture" && Math.min(a.b[2], a.b[3]) > 48, went = Math.round(a.b[0] - b.b[0]) || Math.round(a.b[1] - b.b[1]);
  // A drawing's edges are smoothed otherwise at another place
  let alike = alikeAt(pixels, a.b, b.b, large ? cover : null, a.k === "picture" && !a.i && went ? CLEAR.channel : FAINT.channel);
  // The lightest grey for white is seen where there is much of it
  if (alike === true && !same(s, t, "g") && a.b[2] * a.b[3] >= 4000 && alikeAt(pixels, a.b, b.b, null, 2) === false) alike = false;
  const words = (worded || (a.x && b.x)) && a.k !== "picture" && (a.x ?? "") !== (b.x ?? "") && unmarked(a.x) !== unmarked(b.x) && fullOf(a) !== fullOf(b) && !([s, t].every((x) => x.m?.caps === "uppercase") && fullOf(a).toLowerCase() === fullOf(b).toLowerCase());
  if (a.k === "picture") {
    // One the box it scrolls in cuts is as large as it is whole
    const room = (x) => (x.w || x.i ? [0, 0] : [x.style.d[1] + x.style.d[3] + x.style.b[1] + x.style.b[3], x.style.d[0] + x.style.d[2] + x.style.b[0] + x.style.b[2]]);
    const full = [a, b].map((x) => { const [w, h] = x.w ?? [x.b[2], x.b[3]], [dw, dh] = room(x); return [0, 0, Math.max(0, w - dw), Math.max(0, h - dh)]; }), most = Math.max(full[0][2], full[0][3]), size = Math.max(Math.abs(full[0][2] - full[1][2]), Math.abs(full[0][3] - full[1][3])) <= most / 100 || (a.bg && b.bg) || (a.d && a.d === b.d && !s.g !== !t.g) ? 0 : wider(full[0][2], full[1][2], 2) || wider(full[0][3], full[1][3], 2), by = wider(full[0][2], full[1][2], 2) ? 2 : 3;
    if (size) said.push(`${size > 0 ? "larger" : "smaller"}, ${Math.round(full[0][by])} → ${Math.round(full[1][by])} px ${by === 2 ? "wide" : "high"}`);
    const another = a.i || b.i ? a.i !== b.i : !!a.d && !!b.d && a.d !== b.d;
    // A drawing takes its colour from the words round it
    const tinted = !a.i && !b.i && !same(s, t, "c") && (alike === false || (size && !another));
    if (tinted) said.push("colour changed");
    // The same drawing in another place's colours is told by what is seen
    if (size ? another : (alike === false && (another || (!tinted && !(a.i && a.i === b.i) && !(a.d && a.d === b.d)))) || (alike === null && another)) said.unshift("changed");
    // A tile put behind it
    if (alike !== true && !a.i && !b.i && !s.g !== !t.g) said.push(t.g ? "background added" : "background removed");
    // What is drawn round it, or how much of it shows
    if (alike !== true || s.h !== t.h) {
      if (s.h !== t.h && shadowed(pixels, a, b)) said.push(shadowSaid(s, t));
      if (alike !== true && s.b.join() !== t.b.join()) said.push(!s.b.some(Boolean) ? "border added" : !t.b.some(Boolean) ? "border removed" : "border changed");
      else if (alike === false && s.b.some(Boolean) && !same(s, t, "bc")) said.push("border changed");
      // One that is another size too: by how round it is for its size
      const round = (x) => Math.min(1, (2 * x.style.r) / Math.max(1, Math.min(x.b[2], x.b[3])));
      if ((alike === false && wider(s.r, t.r, 1)) || (size && Math.abs(round(a) - round(b)) > 0.2)) said.push(round(b) > round(a) ? "corners rounder" : "corners squarer");
      if (alike === false && wider(s.o, t.o, 0.05)) said.push(t.o > s.o ? "stronger" : "fainter");
      const over = ({ filter, turn, shape } = {}) => ({ filter, turn, shape });
      if (alike !== true) said.push(...rare(over(s.m), over(t.m)));
    }
    // Rounder corners or less of it are why it looks different
    if (said.length > 1 && !another && !size) { const at = said.indexOf("changed"); if (at >= 0) said.splice(at, 1); }
    return { said: said.slice(0, STYLES) };
  }
  if (a.k === "page") {
    const g = (x) => x.g || "rgb(255, 255, 255)", picture = (x) => /url\(/.test(x.i);
    return { said: alike === true || (sameTint(g(s), g(t)) && s.i === t.i) ? [] : [s.i !== t.i && (picture(s) || picture(t)) ? `background picture ${!picture(s) ? "added" : !picture(t) ? "removed" : "changed"}` : "background colour changed"] };
  }
  // Set to something else: ticked, chosen, on
  const turned = a.q && b.q && String(a.q) !== String(b.q);
  if (turned) said.push(b.q[0] === "at" ? `set to ${b.q[1]}, was ${a.q[1]}` : b.q[0] === "on" ? `now ${b.q[1] ? "on" : "off"}` : `${b.q[1] ? "now" : "no longer"} ${b.q[0]}`);
  // An item's bullet is drawn beside it, not in it
  const bullets = b.k === "item" && (s.m?.mark ?? "") !== (t.m?.mark ?? "") && (!pixels || alikeAt(pixels, bulletOf(a.b), bulletOf(b.b)) === false) ? rare({ mark: s.m?.mark ?? "" }, { mark: t.m?.mark ?? "" }) : [];
  // Looks the same where it stands: whatever its styles say, nobody sees it
  if (!words && alike === true) {
    // But for its shadow, which falls outside it
    if (s.h !== t.h && shadowed(pixels, a, b)) said.push(shadowSaid(s, t));
    return { said: [...said, ...bullets] };
  }
  if (a.k !== b.k) for (const kind of ["link", "button"]) {
    if (b.k === kind) said.push(`now a ${kind}`);
    else if (a.k === kind && b.k !== "button" && b.k !== "link") said.push(`no longer a ${kind}`);
  }
  if (worded) {
    if (wider(s.z, t.z)) said.push(`${t.z > s.z ? "larger" : "smaller"}, ${px(s.z)} → ${px(t.z)} px`);
    if (wider(s.w, t.w, 50)) said.push(t.w > s.w ? "bolder" : "lighter");
    // A page whose fonts didn't load is drawn in another, whatever the change did
    if (s.f !== t.f && alike !== true && fonts) said.push("font changed");
    if (s.u !== t.u) said.push(lined(s.u, t.u));
  }
  const drawn = (x) => /url\(/.test(x.i), background = !same(s, t, "g") || s.i !== t.i, picture = background && drawn(s) !== drawn(t);
  if (picture) said.push(`background picture ${drawn(t) ? "added" : "removed"}`);
  if ((worded && !inked) || (background && !picture && (s.g || s.i) && (t.g || t.i) && !(drawn(s) && drawn(t)))) said.push("colour changed");
  else if (!same(s, t, "bc") && s.b.join() === t.b.join()) said.push("border colour changed");
  if (s.i !== t.i && drawn(s) && drawn(t)) said.push("background picture changed");
  if (background && !picture && !(s.g || s.i)) said.push("background added");
  if (background && !picture && !(t.g || t.i)) said.push("background removed");
  if (s.b.join() !== t.b.join() || (s.bk ?? "") !== (t.bk ?? "")) said.push(!s.b.some(Boolean) ? "border added" : !t.b.some(Boolean) ? "border removed" : "border changed");
  if (wider(s.r, t.r, 1) && boxed(s) && boxed(t)) said.push(t.r > s.r ? "corners rounder" : "corners squarer");
  if (s.h !== t.h) said.push(shadowSaid(s, t));
  if (wider(s.o, t.o, 0.05)) said.push(t.o > s.o ? "stronger" : "fainter");
  const inside = (x) => x.d.reduce((sum, n) => sum + n, 0);
  const all = (x) => inside(x) + x.b.reduce((sum, n) => sum + n, 0);
  // A border where some of the room was takes nothing from it
  if (boxed(s) && boxed(t) && wider(inside(s), inside(t), 2) && wider(all(s), all(t), 2) === wider(inside(s), inside(t), 2)) said.push(inside(t) > inside(s) ? "more space inside" : "less space inside");
  // The rarer of its styles, and words set apart in its line, beside what is said
  const set = (s.m?.align ?? "") !== (t.m?.align ?? "") && !(b.k === "button" && a.k !== "button");
  if (worded && !said.length && !words && alike !== true && set) said.push(...rare({ align: s.m?.align }, { align: t.m?.align }));
  else if (worded && (said.length || words) && alike !== true) {
    const resized = said.some((one) => /^(?:larger|smaller)/.test(one)), cased = words && a.x?.toLowerCase() === b.x?.toLowerCase(), less = (m = {}) => Object.fromEntries(Object.entries(m).filter(([key]) => key !== "lines" && !(key === "align" && !set) && !(key === "letters" && resized) && !(key === "caps" && cased)));
    const lineSaid = said.some((one) => one.startsWith("underline")), more = [...rare(less(s.m), less(t.m)), ...runs(a, b)].filter((one) => !(lineSaid && one === "underline changed"));
    said.push(...more.slice(0, Math.max(0, STYLES - said.length)));
  }
  if (!said.some((one) => one.startsWith("bullets"))) said.push(...bullets);
  // How a switch looks once it is on is no news of its own
  if (turned) said.splice(1);
  for (const [i, one] of [...said].entries()) if (said.indexOf(one) !== i) said.splice(said.lastIndexOf(one), 1);
  // Another style altogether: each part of it is no news
  // but the two a person sees first are what it looks like now
  if (said.length > STYLES) {
    const FIRST = [/^background/, /^border (?:added|removed)/, /^(?:larger|smaller)/, /^colour/, /^corners/, /^shadow/, /^(?:bolder|lighter)/], rank = (one) => { const n = FIRST.findIndex((x) => x.test(one)); return n < 0 ? FIRST.length : n; };
    const kinds = said.filter((one) => / a (?:link|button)$/.test(one)), seen = said.filter((one) => !kinds.includes(one)).sort((p, q) => rank(p) - rank(q)).slice(0, 2);
    said.splice(0, said.length, ...kinds, `restyled: ${seen.join(", ")} and more`);
  }
  return { said, words: words ? [fullOf(a), fullOf(b)] : null };
}

// The parts that kept their order, as many as can: the rest moved
// Of a title and what changed places with it, the title is the one that stayed
function moved(list) {
  const at = list.map((part) => part.with.p === list[0].with.p ? part.with.at : -1), best = [], titles = list.filter((part) => part.k === "heading").length === 1;
  // Of as many either way, one that is still the second or the last of them
  // stayed: where two changed places, what stands between them moved nowhere
  const rank = new Map([...list.keys()].sort((p, q) => at[p] - at[q]).map((i, n) => [list[i], n]));
  // and of the rest, the one that is the least far from its place
  const worth = (part, i) => (titles && part.k === "heading" ? 4.5 : 1) + (1e-4 * (list.length - Math.abs(rank.get(part) - i))) / list.length;
  for (let i = 0; i < at.length; i++) {
    best[i] = { n: worth(list[i], i), from: -1 };
    for (let j = Math.max(0, i - 400); j < i; j++) if (at[j] < at[i] && best[j].n + worth(list[i], i) > best[i].n) best[i] = { n: best[j].n + worth(list[i], i), from: j };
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
  // What stands as far from the page's foot as before, on a longer page, hangs from it
  if (parent.p < 0 && !same(from[3], to[3])) for (const [i, one] of by.entries()) if (Math.abs(one[1] - to[3] + from[3]) <= 1) one[1] = 0;
  // What stands in the middle and is larger now moved nowhere
  const middle = [];
  for (const n of [0, 1]) {
    const ends = (side) => { const of = list.map((x) => side(x).b); return [Math.min(...of.map((b) => b[n])) - side(parent).b[n], Math.max(...of.map((b) => b[n] + b[n + 2])) - side(parent).b[n]]; };
    const [p, q] = [ends((x) => x.with), ends((x) => x)], [first, last] = [q[0] - p[0], q[1] - p[1]];
    if (Math.abs(first) >= 2 && Math.abs(first + last) <= 2) for (const [i, one] of by.entries()) if (Math.abs(one[n]) >= 1 && Math.abs(one[n]) <= Math.abs(first) + 1) { one[n] = 0; middle.push(list[i]); }
    // One that grew by as much on either side did too, with what stands over and under it
    for (const [i, { b, with: a }] of list.entries()) {
      const grew = b[n + 2] - a.b[n + 2], up = by[i][n];
      if (Math.abs(grew) < 4 || Math.abs(up + grew / 2) > 1) continue;
      for (const [j, one] of by.entries()) if (Math.abs(one[n] - (j <= i ? up : -up)) <= 1) { one[n] = 0; middle.push(list[j]); }
    }
  }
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
  found.middle = middle;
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
  withWords(A, B);
  const up = (all, part) => (part.p < 0 ? null : all[part.p]);
  // Its own title: that of the first of several things in it, each with one, isn't
  // A card's title is often only its first words
  const titleIn = (all, part) => headed(all, part) ?? cardTitle(part);
  const headed = (all, part) => all.slice(part.at + 1, part.at + part.size).find((x) => x.k === "heading" && x.x && /\p{L}/u.test(x.x) && !FIGURE.test(x.x));
  function ownTitle(all, part) {
    const title = headed(all, part), lead = cardTitle(part);
    if (!title || (lead && lead.style.z > title.style.z)) return lead?.x;
    // The headline of the first of several sections, where another has words nearly as large
    const first = part.children.find((x) => title.at > x.at && title.at < x.at + x.size);
    if (first && first.b[3] >= SECTION && all.slice(first.at + first.size, part.at + part.size).some((x) => ["heading", "text"].includes(x.k) && x.style.z >= title.style.z * 0.8 && /\p{L}{3}/u.test(x.x ?? ""))) return null;
    const like = (x) => x && x.style.z === title.style.z && x.style.w === title.style.w;
    // One with no box of its own beside others that have one: made of the same things
    const kinds = (list) => list.filter((x) => !CONTAINERS.has(x.k)).map((x) => x.k).join();
    for (let at = title; at && at !== part; at = all[at.p]) if (all[at.p].children.some((x) => x !== at && CONTAINERS.has(x.k) && like(titleIn(all, x)) && (at !== title || kinds(x.children) === kinds(all[at.p].children)))) return null;
    return title?.x;
  }
  const headingIn = (all, part) => (part.head ??= [ownTitle(all, part)])[0];
  // What it is called after the change, or was where it has no title now
  const titleOf = (b) => headingIn(B, b) ?? (titleIn(B, b) ? undefined : headingIn(A, b.with));
  // One a person would point at. One with a single thing in it is that
  // thing's frame, and one with no name would be called "Box"
  // The foot of an article or a card is no foot of the page
  const parted = (part) => { if (!["header", "footer"].includes(part.k)) return false; for (let at = up(B, part); at; at = up(B, at)) if (["article", "section", "item", "form", "dialog", "aside", "nav"].includes(at.k)) return !B.slice(at.at + 1, at.at + at.size).some((x) => x.k === "main"); return false; };
  const holds = (b) => b.p < 0 || (b.with && CONTAINERS.has(b.k) && Math.max(b.size, b.with.size) > 2 && ((PLAIN.has(b.k) && !parted(b)) || !!(titleOf(b) ?? b.n) || (column(B, b) && column(A, b.with))));
  // The container of a part, as the part after the change
  function containerOf(all, part) {
    let at = part;
    while (at.p >= 0 && !(at.with && holds(all === A ? at.with : at))) at = up(all, at);
    return all === A ? at.with : at;
  }
  const around = (all, part) => containerOf(all, part.with && holds(all === A ? part.with : part) ? part : up(all, part) ?? part);
  const groups = new Map(), dressed = new Map();
  // A part as it looks with the box round it that has taken on its look
  const asDressed = (part) => { if (!dressed.has(part)) return part; const by = dressed.get(part) ?? { b: part.b, style: { ...part.style, g: "", i: "", b: [0, 0, 0, 0], h: "", r: 0, d: part.with.style.d } }; const { g, i, b, bc, bk, r, h, d } = by.style; return { ...part, b: by.b, style: { ...part.style, g, i, b, bc, bk, r, h, d } }; };
  // was, now: the part on either side
  function say(container, line) {
    // Something lies over it on one side: it neither came, went nor changed
    if (line.was?.v || line.now?.v) return;
    (groups.get(container) ?? groups.set(container, []).get(container)).push(line);
  }

  // Added and removed, each once for all that is in it
  // A line between two of a list, where the one after it scrolled out of view, went with it
  const scrolled = (all, part) => { if (part.all || part.n || part.i || part.size > 1) return false; const list = up(all, part).children, next = list[list.indexOf(part) + 1]; return next?.with?.v === 2 || (next?.v === 2 && !!next.with); };
  const gone = (all) => all.filter((part) => !part.with && !(part.p >= 0 && scrolled(all, part)) && up(all, part)?.with && !up(all, part).with.v && !unseen(all, part));
  // One only the code tells apart: what stands there looks the same on the
  // other side, laid where the part round it or the one before it went
  function unseen(all, part) {
    if (!pixels) return false;
    // One more of the same, beside those that were there: a field, a face
    const its = up(all, part), like = (x) => x.children.filter((y) => y.k === part.k && !y.v).length;
    if (!part.children.length && ["field", "picture", "button", "box"].includes(part.k) && like(its) > like(its.with) && its.children.length > its.with.children.length) return false;
    const near = [up(all, part), up(all, part)?.children.filter((x) => x.with && x.at < part.at).at(-1), part.children.find((x) => x.with)].filter(Boolean);
    return near.some(({ b, with: { b: a } }) => { const [dx, dy] = [a[0] - b[0], a[1] - b[1]], there = [part.b[0] + dx, part.b[1] + dy, part.b[2], part.b[3]]; return alikeAt(pixels, ...(all === A ? [part.b, there] : [there, part.b])) === true; });
  }
  // Its look is a frame's round it now, or was: <td>Open</td>, <td><span>Open</span></td>
  function reframed(a, b) {
    const frame = (all, x) => { const at = up(all, x); return at && !at.with && at.children.length === 1 ? at : null; }, p = frame(A, a), q = frame(B, b);
    return !!pixels && a.x === b.x && ((q && alikeAt(pixels, a.b, q.b) === true) || (p && alikeAt(pixels, p.b, b.b) === true));
  }
  // Whether a frame can be seen at all: one in the colour it stands on can't
  const under = (all, part) => { for (let at = up(all, part); at; at = up(all, at)) if (at.style.g) return at.style.g; return ""; };
  const shows = (all, { style, ...part }) => !!(style.i || style.h || style.b.some(Boolean) || (style.g && style.g !== under(all, part)));
  for (const [all, kind] of [[A, "removed"], [B, "added"]]) for (const part of gone(all)) {
    // One with no look of its own says nothing once all in it is elsewhere
    const frame = anyPaired(part);
    let seen = frame ? frameSeen(all, part) : part;
    // What dims the page behind a window is no news beside the window
    if (!frame && whole(all, part)) { if (part.children.length === 1) seen = part.children[0]; else if (!part.all && all.some((x) => x !== part && !x.with && up(all, x)?.with && x.all)) continue; }
    if (seen && frame) {
      // The look its words had themselves is on the box round them now
      const inner = within1(part), other = inner?.with, took = inner && boxed(other.style) && (LOOK.every((one) => same(seen.style, other.style, one) || String(seen.style[one] ?? "") === String(other.style[one] ?? "")) ? "same" : !boxed(inner.style) ? "other" : "");
      if (took === "same") dressed.set(other, null);
      else if (took) dressed.set(inner, seen);
      if (took === "same" && !boxed(inner.style)) { dressed.delete(other); dressed.set(inner, seen); }
      if (!took) say(containerOf(all, up(all, part)), { part: seen, how: kind, frame, ...frameSaid(all, seen, kind), was: kind === "removed" ? seen : null, now: kind === "added" ? seen : null });
    }
    // Words that were in the line already, a link now
    const linked = !frame && (part.k === "link" || part.k === "button") && part.x && up(all, part).with;
    if (linked && up(all, part).x?.includes("…") && !(linked.x ?? "").includes("…") && (linked.x ?? "").includes(part.x)) { say(containerOf(all, up(all, part)), { part, how: kind, text: `${quoted(part.x)} ${kind === "added" ? "now" : "no longer"} a ${part.k}`, was: kind === "removed" ? part : linked, now: kind === "added" ? part : linked }); continue; }
    if (seen && !frame) say(containerOf(all, up(all, part)), { part: seen, how: kind, frame, was: kind === "removed" ? seen : null, now: kind === "added" ? seen : null });
    // What is new in a frame put round what was there
    if (frame) for (const inner of deep(part)) say(containerOf(all, up(all, part)), { part: inner, how: kind, was: kind === "removed" ? inner : null, now: kind === "added" ? inner : null });
  }
  // As large as the window, or the page
  function whole(all, { k, b: [x, y, w, h] }) { return ["box", "dialog"].includes(k) && x <= 1 && y <= 1 && w >= all[0].b[2] - 20 && h >= Math.min(all[0].b[3], 780); }
  // The one part a frame was put round, or null
  function within1(part) { const its = part.children.length === 1 || part.children.filter((x) => x.with || anyPaired(x)).length === 1 ? part.children.find((x) => x.with || anyPaired(x)) : null; return !its ? null : its.with ? its : within1(its); }
  // What was put round things that were there: a line, a border, a ground
  function frameSaid(all, part, how) {
    const { g, i, h, b } = part.style, sides = b.map((n, k) => (n ? k : -1)).filter((k) => k >= 0), its = all.slice(part.at + 1, part.at + part.size), only = within1(part)?.k, title = headingIn(all, part), words = (title ?? (its.find((x) => /\p{L}{3}/u.test(x.x ?? "")) ?? its.find((x) => x.x))?.x ?? "").trim();
    if (column(all, part)) return { text: `${NOUN.aside} ${how}` };
    // Told by what it is round, where that has a name of its own kind
    const what = !title && ["table", "form", "nav", "footer", "header"].includes(only) ? `the ${NOUN[only].toLowerCase()}` : quoted(words);
    const [noun, where] = !g && !i && !h && sides.length ? (sides.length === 1 ? ["Line", ["above", "to the right of", "under", "to the left of"][sides[0]]] : ["Border", "round"]) : !sides.length && !h ? ["Background", "behind"] : ["Box", "round"];
    if (!words) return { text: `${noun} ${how}`, same: `${how} ${noun}`, many: (n) => `${noun === "Box" ? "Boxes" : `${noun}s`} ${how}, in ${n} places` };
    return { text: `${noun} ${how} ${where} ${what}`, same: `${how} ${noun} ${where}`, many: (n) => `${noun} ${how} ${where} ${what} and ${n - 1} more` };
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
  // It starts where the page does: a tall card further down at the edge is a card
  function column([page], { k, b: [x, y, w, h] }) {
    const across = page.b[2], left = x <= EDGE, right = x + w >= across - EDGE;
    return CONTAINERS.has(k) && (y <= 240 || h >= page.b[3] * 0.7) && left !== right && w < across / 2 && h >= Math.min(page.b[3], across / 2) * 0.8;
  }
  function inColumn(part) { for (let at = up(B, part); at; at = up(B, at)) if (at.with && column(B, at) && column(A, at.with)) return true; return false; }
  // What differs in those that are there on both sides
  const stands = (all, part) => { let at = up(all, part); while (at && !at.with) at = up(all, at); return at; };
  const cameFrom = (a, container) => { const at = containerOf(A, up(A, a)); return at === container || stands(A, a)?.with === container ? null : at; };
  // Whether it is the first of its kind in what it stands in, the last, both or neither
  const ends = (all, part) => { const its = up(all, part).children.filter((x) => x.k === part.k); return (its[0] === part ? 1 : 0) + (its.at(-1) === part ? 2 : 0); };
  // The line under all but the last is no news of the one that was last
  function lastLine(a, b, said) {
    const border = said.findIndex((one) => /^border (?:added|removed|changed)$/.test(one));
    if (border < 0 || b.p < 0 || ends(A, a) === ends(B, b) || [a, b].every((x) => x.style.b.every(Boolean))) return said;
    const like = [...up(B, b).children, ...up(A, a).children].filter((x) => x !== b && x !== a && x.k === b.k);
    if ([a, b].every((me) => ends(me === a ? A : B, me) || like.some((x) => x.style.b.join() === me.style.b.join()))) said.splice(border, 1);
    return said;
  }
  const inOrder = new Map(), squares = pixels && squaresOf(pixels), cover = pixels && [coverOf(A, squares), coverOf(B, squares)];
  for (const b of B) {
    const a = b.with;
    if (!a) continue;
    if (a.v || b.v || reframed(a, b)) continue;
    const { said, words = null } = phrasesOf(asDressed(a), asDressed(b), pixels, cover, !before.nofonts && !after.nofonts);
    lastLine(a, b, said);
    if (column(B, b) && column(A, a) && wider(a.b[2], b.b[2], 4) && !inColumn(b)) said.unshift(`${b.b[2] > a.b[2] ? "wider" : "narrower"}, ${Math.round(a.b[2])} → ${Math.round(b.b[2])} px`);
    if (said.length || words) say(around(B, b), { part: b, how: "changed", said, words, was: a, now: b });
    if (b.p < 0) continue;
    if (stands(A, a)?.with !== stands(B, b)) say(around(B, up(B, b)), { part: b, how: "moved", said: ["moved"], was: a, now: b, from: cameFrom(a, around(B, up(B, b))) });
    else if (B[b.p].with && A[a.p].with === B[b.p]) (inOrder.get(b.p) ?? inOrder.set(b.p, []).get(b.p)).push(b);
  }
  for (const list of inOrder.values()) for (const b of moved(list)) {
    const a = b.with, next = list[list.indexOf(b) + 1] ?? list[list.indexOf(b) - 1];
    const sooner = list.filter((x) => x.at < b.at).length < list.filter((x) => x.with.at < a.at).length, by = b.b[0] - a.b[0], level = Math.abs(b.b[1] - a.b[1]) < Math.min(a.b[3], b.b[3]) / 2 && Math.abs(by) > 1, row = level || (Math.abs(by) > 1 && next && beside(b.b, next.b) && beside(a.b, next.with.b));
    say(around(B, b.p >= 0 ? B[b.p] : b), { part: b, how: "moved", said: [`moved ${row ? ((level ? by < 0 : sooner) ? "left" : "right") : sooner ? "up" : "down"}`], was: a, now: b });
  }
  // Whether something else in the container may have moved what is in it
  const pushed = (container) => groups.get(container)?.some((line) => line.how !== "changed" || (line.words && [2, 3].some((n) => Math.abs(line.now.b[n] - line.was.b[n]) >= 1)) || line.said.some((s) => /px|space|in a row/.test(s)));
  // As many things alike beside each other in a row, now another number
  const rowed = new Set();
  for (const [p, whole] of inOrder) for (const of of new Set(whole.map((x) => x.k))) {
    const kind = of, ofIt = (parent) => parent.children.filter((x) => x.k === of);
    if ([B[p], B[p].with].some((x) => ofIt(x).some((y) => y.v))) continue;
    // Those as wide as each other, one after another
    const runsIn = (parent) => ofIt(parent).reduce((all, x) => { const last = all.at(-1); if (last && Math.abs(last[0].b[2] - x.b[2]) <= 1.5) last.push(x); else all.push([x]); return all; }, []);
    const olds = runsIn(B[p].with);
    for (const news of runsIn(B[p])) {
      const first = news.find((x) => whole.includes(x)), old = first && olds.find((run) => run.includes(first.with)), list = old ? news.filter((x) => whole.includes(x) && old.includes(x.with)) : [];
      if (list.length < 2 || moved(list).length) continue;
      // What is as wide only now, and stood under them, is no part of the row
      const its = news.filter((x) => !x.with || list.includes(x));
      const inRow = (run) => run.filter((x) => beside(x.b, run[0].b)).length, [was, now] = [inRow(old), inRow(its)], alike = Math.abs(old[0].b[2] - news[0].b[2]) <= 1.5;
      if (now === was || (now === its.length && was === old.length) || (list.length < 3 && (alike || Math.min(now, was) > 1)) || !list.some((x) => boxed(x.style) || ["picture", "field"].includes(x.k) || x.children.length)) continue;
      // Things each as wide as their own words fill a line and go on in the next: no number of them is meant
      const flows = (parent, run) => ofIt(parent).filter((x) => beside(x.b, run[0].b) && Math.abs(x.b[2] - run[0].b[2]) > 1.5).length > 0;
      if (flows(B[p], its) && flows(B[p].with, old)) continue;
      // A row that wasn't full says nothing of how many there is room for
      if (alike && (was < now ? was === old.length : now === its.length)) continue;
      // One more or one less of them, and as many as there were otherwise
      if (now - was === its.length - old.length) continue;
      for (const x of list) rowed.add(x);
      say(around(B, B[p]), { part: B[p], how: "rowed", said: [now === 1 ? `${plural(kind, 2).slice(2)} now one below another, was ${was} in a row` : was === 1 ? `${plural(kind, 2).slice(2)} now ${now} in a row, was one below another` : `${plural(kind, 2).slice(2)} now ${now} in a row, was ${was}`], was: B[p].with, now: B[p] });
    }
  }
  const by1 = (b, n) => b.b[n] - b.with.b[n];
  const toFoot = (all, part) => Math.abs(part.b[1] + part.b[3] - all[0].b[3]) <= 2;
  const tallAsPage = (b) => !!b.with && Math.abs(by1(b, 3) - by1(B[0], 3)) < 2 && (Math.abs(b.b[3] - B[0].b[3]) < 2 * EDGE + 2 || (toFoot(B, b) && toFoot(A, b.with)));
  const seenSame = (u, dx, dy) => !!pixels && alikeAt(pixels, [u[0] - dx, u[1] - dy, u[2], u[3]], u) === true;
  // Moved in a part that stayed as it was, with those beside it staying too:
  // how far. Said once the room between others is, which it would hide
  const strayed = new Map(), centred = new Set(B.filter((b) => b.bg && b.with?.bg));
  // In the same order in the code, and the other way round on the screen: a
  // picture that stood at the right of its words and is at their left now
  for (const list of inOrder.values()) {
    if (list.length < 2 || list.length > 40 || list.some((x) => x.k === "row" || rowed.has(x)) || moved(list).length) continue;
    // With one more or less before them, all after it stand a place further on
    if (list.length > 3 && [B[list[0].p], A[list[0].with.p]].some((parent) => parent.children.some((x) => !x.with && x.k === list[0].k))) continue;
    const flips = new Map(list.map((x) => [x, []]));
    // How one stands to another: 1 before it, -1 after it, in a row or one above the other
    const stands = (p, q) => { const n = beside(p, q) ? 0 : 1, [first, last] = p[n] < q[n] ? [p, q] : [q, p]; return Math.min(p[2], p[3], q[2], q[3]) >= 1 && first[n] + first[n + 2] <= last[n] + 2 ? [n, first === p ? 1 : -1] : null; };
    for (const [i, x] of list.entries()) for (const y of list.slice(i + 1)) {
      const was = stands(x.with.b, y.with.b), now = stands(x.b, y.b);
      if (was && now && was[0] === now[0] && was[1] !== now[1]) { flips.get(x).push([y, now[0], now[1] > 0]); flips.get(y).push([x, now[0], now[1] < 0]); }
    }
    // The one that changed places with the most; of two, not the words
    const weight = (x) => (x.k === "heading" ? 0 : x.k === "text" ? 1 : 2), over = (x) => x.b[2] * x.b[3], movers = [];
    for (;;) {
      const [first] = [...flips].filter(([, its]) => its.length).sort(([p, x], [q, y]) => y.length - x.length || weight(q) - weight(p) || over(p) - over(q) || p.at - q.at);
      if (!first) break;
      const [part, its] = first, [, n, before] = its[0];
      movers.push({ part, said: `moved ${n === 0 ? (before ? "left" : "right") : before ? "up" : "down"}` });
      flips.delete(part);
      for (const [x, other] of flips) flips.set(x, other.filter(([y]) => y !== part));
    }
    if (!movers.length) continue;
    for (const x of list) centred.add(x);
    for (const { part, said } of movers) say(around(B, B[part.p]), { part, how: "moved", said: [said], was: part.with, now: part });
  }
  for (const list of inOrder.values()) {
    const container = around(B, B[list[0].p]);
    if (pushed(container) || list.some((x) => rowed.has(x))) continue;
    const found = strays(list, B[list[0].p], pixels);
    for (const part of found.middle ?? []) centred.add(part);
    if (found.length) strayed.set(list, { container, found });
  }
  // More room between two that stood together: only where nothing else in
  // the container moved them apart
  for (const list of inOrder.values()) {
    const container = around(B, B[list[0].p]);
    if (strayed.has(list)) continue;
    // Beside something that came, went or grew, only the room between two
    // that stand alone one above the other is theirs
    const only = pushed(container), those = [...B[list[0].p].children, ...B[list[0].p].with.children];
    for (let i = 1; i < list.length; i++) {
      const [p, b] = [list[i - 1], list[i]];
      if ([p, b].some((x) => rowed.has(x) || centred.has(x)) || (p.k !== p.with.k && b.k === "text")) continue;
      if (only && (beside(p.b, b.b) || those.some((x) => (x.with ? B[x.at] === x && x !== p && x !== b && [p, b].some((y) => beside(x.b, y.b) || beside(x.with.b, y.with.b)) : [p, b].some((y) => beside(x.b, B[x.at] === x ? y.b : y.with.b)))))) continue;
      if (p.at + p.size !== b.at || p.with.at + p.with.size !== b.with.at) continue;
      const row = beside(p.b, b.b);
      if (row !== beside(p.with.b, b.with.b)) continue;
      const gap = (x, y) => (row ? y[0] - x[0] - x[2] : y[1] - x[1] - x[3]), was = gap(p.with.b, b.with.b), now = gap(p.b, b.b);
      if (Math.min(was, now) < -1 || !wider(was, now, 3)) continue;
      // A look of its own makes one as large as that
      if ([p, b].some((x) => boxed(x.style) !== boxed(x.with.style) || (!x.children.length && !x.x && x.k === "box" && [2, 3].some((n) => Math.abs(x.b[n] - x.with.b[n]) >= 1)))) continue;
      // Its box is another and what is seen of the two isn't
      const round = [Math.min(p.b[0], b.b[0]), Math.min(p.b[1], b.b[1])], u = [...round, Math.max(p.b[0] + p.b[2], b.b[0] + b.b[2]) - round[0], Math.max(p.b[1] + p.b[3], b.b[1] + b.b[3]) - round[1]];
      if (seenSame(u, p.b[0] - p.with.b[0], p.b[1] - p.with.b[1])) continue;
      // In a part that stayed as large, one that went far went elsewhere in it.
      // One at the foot of what is as tall as its page is where the page ends
      const P = B[b.p], foot = !row && tallAsPage(P) && Math.abs(now - was - by1(P, 3)) <= 2 && Math.abs(by1(P, 3)) >= 1;
      if (foot) continue;
      // One that stands at its foot on both sides, and stood still while what is over it grew
      // Beside one that grew, each in the middle of the other
      const level = (x, y) => Math.abs(x[1] + x[3] / 2 - y[1] - y[3] / 2) <= 1.5;
      if (!row && B[b.p].children.some((x) => x !== b && x.with && beside(x.b, b.b) && Math.abs(by1(x, 3)) >= 1 && Math.abs(by1(b, 3)) < 1 && level(x.b, b.b) && level(x.with.b, b.with.b))) continue;
      const footed = (x, all) => x.p >= 0 && Math.abs(x.b[1] + x.b[3] - all[x.p].b[1] - all[x.p].b[3]) <= 2;
      if (!row && Math.abs(by1(b, 1)) <= 1 && Math.abs(by1(p, 1)) <= 1 && Math.abs(by1(p, 3)) >= 1 && footed(b, B) && footed(b.with, A)) continue;
      const n = row ? 0 : 1, by = (b.b[n] - P.b[n]) - (b.with.b[n] - P.with.b[n]), went = Math.abs(by) >= FAR && Math.abs(by - now + was) <= 1 && Math.abs(P.b[n + 2] - P.with.b[n + 2]) < 1;
      say(container, { part: b, how: "space", said: [went ? `moved ${Math.round(Math.abs(by))} px ${row ? (by > 0 ? "right" : "left") : by > 0 ? "down" : "up"}` : `${now > was ? "more" : "less"} space ${row ? "beside" : "above"}`], was: b.with, now: b });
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
  // On a page of few parts, where nearly all that could did
  const could = { "border colour changed": (x) => x.style.b.some(Boolean) && x.with.style.b.some(Boolean), "corners rounder": (x) => boxed(x.style) && (x.style.r || x.with.style.r), "corners squarer": (x) => boxed(x.style) && (x.style.r || x.with.style.r) };
  const nearly = (one, n) => could[one] && n >= 5 && n >= 0.7 * B.filter((x) => x.with && x.p >= 0 && !x.v && could[one](x)).length;
  const across = ([one, { parts, containers }]) => (parts.length >= SWEPT.parts && containers.size >= SWEPT.containers) || (containers.size >= 3 && new Set(parts.map(({ now }) => now.p)).size >= 3 && nearly(one, parts.length));
  for (const [one, { parts }] of [...sweeping].filter(across)) {
    // Of all in other colours, the borders are no news of their own
    if (one === "colour changed") for (const line of sweeping.get("border colour changed")?.parts ?? []) line.said = line.said.filter((x) => x !== "border colour changed");
    if (one === "border colour changed" && sweeping.has("colour changed") && across(["colour changed", sweeping.get("colour changed")])) continue;
    for (const line of parts) line.said = line.said.filter((x) => x !== one);
    say(B[0], { part: B[0], how: "swept", said: [one], was: null, now: null, boxes: parts.slice(0, MARKS).map(({ was, now }) => ({ was: was.b, now: now.b })) });
  }
  const allOver = [...sweeping].some(([one, { parts }]) => one === "colour changed" && parts.length && !parts.some((line) => line.said.includes(one)));
  const left = (line) => line.how !== "changed" || line.said.length || line.words;
  // Told of all the same, so it isn't said to look different for no reason
  const told = new Set([...groups.values()].flat().filter((line) => line.how !== "rowed").map((line) => line.now).filter(Boolean));
  for (const b of [...rowed, ...centred]) told.add(b);
  for (const [container, lines] of groups) { const kept = lines.filter(left); if (kept.length) groups.set(container, kept); else groups.delete(container); }

  // Most of what was there gave way to something else: said so, and what is
  // in it isn't listed
  const redesigned = new Set();
  // How many in a part have no counterpart, from how many before each have none
  const sums = [A, B].map((all) => { const n = [0]; for (const part of all) n.push(n.at(-1) + (part.with ? 0 : 1)); return n; });
  const lost = (side, part) => sums[side][part.at + part.size] - sums[side][part.at + 1];
  const telling = (b) => [...groups].reduce((n, [container, lines]) => n + (container === b || inside(B, container, new Set([b])) ? lines.length : 0), 0);
  // Outermost first, but the one in it that all of that is in, if there is one
  for (const b of B) {
    const a = b.with;
    if (!a || !holds(b) || a.size < 5 || (b.k === "table" && a.k === "table" && columnsOf(A, a, B, b)?.pairs.length > 1) || othersOnly(a, b) || inside(B, b, redesigned)) continue;
    const went = lost(0, a), came = lost(1, b), its = [[A, a], [B, b]].map(([all, x]) => all.slice(x.at + 1, x.at + x.size).filter((y) => !y.with && y.x).length), few = its[0] < its[1] ? [A, a] : [B, b];
    // A few words where a list was ("Nothing yet"), or the other way round
    if (Math.min(...its) <= 3 && Math.max(...its) >= 2 * Math.min(...its) + 2 && few[0].slice(few[1].at + 1, few[1].at + few[1].size).every((y) => y.with || (y.k !== "field" && y.k !== "table")) && few[0].slice(few[1].at + 1, few[1].at + few[1].size).some((y) => !y.with && y.k === "text")) continue;
    if (went <= (a.size - 1) / 2 || (came < went / 2 && (came <= 2 || came <= (b.size - 1) / 2))) continue;
    // What takes few lines to tell is told
    if (telling(b) <= TOLD) continue;
    if (!B.slice(b.at + 1, b.at + b.size).some((x) => x.with && holds(x) && x.with.size >= 5 && lost(0, x.with) === went && lost(1, x) === came)) redesigned.add(b);
  }
  function inside(all, part, set) { for (let at = up(all, part); at; at = up(all, at)) if (set.has(at)) return at; return null; }
  // What was chosen, ticked or turned on in it may be why, and is said still
  const set = new Map([...redesigned].map((container) => [container, []]));
  for (const [container, lines] of [...groups]) {
    const at = redesigned.has(container) ? container : inside(B, container, redesigned);
    if (!at) continue;
    for (const line of lines) if (line.how === "changed" && line.now.q && String(line.now.q) !== String(line.was.q)) set.get(at).push(line);
    if (at !== container) groups.delete(container);
  }
  for (const container of redesigned) {
    // Its title is told of still, and a table that is none now by what it was
    const [from, to] = [headingIn(A, container.with), headingIn(B, container)], titled = from && to && from !== to ? [{ part: container, how: "changed", said: [], words: [from, to], was: container.with, now: container }] : [];
    const table = container.k !== "table" && count(container.with, "table") > 0 && !count(container, "table");
    groups.set(container, [...set.get(container), ...titled, { part: container, how: "redesigned", said: [table ? "table redesigned" : "redesigned"], was: container.with, now: container }]);
  }

  instead();
  tabled();
  columns();
  // The knob of a switch turned on went where it goes
  const turned = (part) => { for (let at = part && up(B, part); at; at = up(B, at)) if (at.k === "field") return at.with && String(at.q) !== String(at.with.q); return false; };
  drop((line) => line.now && turned(line.now));
  if (pixels && !before.nofonts && !after.nofonts) sizes();

  // A button or a field as wide as what it is in now, or no longer: seen
  // whatever else changed, and not told by its own width where that changed too
  for (const b of B) {
    const a = b.with;
    if (!a || !["button", "field"].includes(b.k) || b.v || a.v || b.p < 0 || !up(B, b).with || (b.k === "button" && !boxed(b.style))) continue;
    const fills = (all, part) => { const box = up(all, part), [, right, , left] = box.style.d, room = box.b[2] - right - left; return room >= 100 && !box.children.some((x) => x !== part && beside(x.b, part.b)) ? part.b[2] / room : null; };
    const [was, now] = [fills(A, a), fills(B, b)], said = now !== null && was !== null && now >= 0.98 && was < 0.8 ? "now full width" : now !== null && was !== null && was >= 0.98 && now < 0.8 ? "no longer full width" : null;
    if (!said || inside(B, b, redesigned) || redesigned.has(b)) continue;
    const line = [...groups.values()].flat().find((x) => x.now === b && x.how !== "because" && x.said);
    if (line) line.said = [...line.said.filter((one) => !/^(?:wider|narrower), /.test(one)), said];
    else say(around(B, b), { part: b, how: "changed", said: [said], was: a, now: b });
  }
  // An icon that stood over its title and is beside it now, or the other way
  // round: said of the icon, and not again of where the title or itself went
  const flipped = new Set();
  for (const b of B) {
    const a = b.with;
    if (!a || b.k !== "picture" || b.v || a.v || Math.max(b.b[2], b.b[3], a.b[2], a.b[3]) > 96 || b.p < 0) continue;
    const near = (all, part) => { const its = up(all, part).children, at = its.indexOf(part); return its.slice(at + 1).find((x) => x.x && ["heading", "text"].includes(x.k)); };
    const now = near(B, b), was = near(A, a);
    if (!now || !was || (now.with !== was && now.k !== was.k)) continue;
    const over = (icon, words) => icon.b[1] + icon.b[3] <= words.b[1] + 2, by = (icon, words) => beside(icon.b, words.b) || (words.b[1] >= icon.b[1] - 4 && words.b[1] + 4 < icon.b[1] + icon.b[3] && icon.b[0] + icon.b[2] <= words.b[0] + 2);
    const said = over(a, was) && by(b, now) ? "now beside its title, was above it" : by(a, was) && over(b, now) ? "now above its title, was beside it" : null;
    // Only pushed down, it stands beside or above it as it did
    if (Math.abs(now.b[0] - b.b[0] - was.b[0] + a.b[0]) <= 4) continue;
    if (!said || redesigned.has(b) || inside(B, b, redesigned)) continue;
    const line = [...groups.values()].flat().find((x) => x.now === b && x.how === "changed" && x.said);
    flipped.add(now).add(b);
    if (line) line.said.push(said); else say(around(B, b), { part: b, how: "changed", said: [said], was: a, now: b });
  }
  if (flipped.size) drop((line) => ["space", "moved"].includes(line.how) && flipped.has(line.now));
  // The first and the last of a stack are round outside: corners that are the
  // place's, and not of the thing that stands there now
  for (const [name, lines] of [...groups]) { const kept = lines.filter((line) => {
    const a = line.was, b = line.now;
    if (line.how !== "changed" || !a || !b || b.p < 0 || a.p < 0 || !line.said.some((one) => /^corners /.test(one)) || up(B, b).with !== up(A, a)) return true;
    const was = up(A, a).children, now = up(B, b).children, i = was.indexOf(a), j = now.indexOf(b), more = now.length - was.length;
    // The place it came to had these before, and the one it left has its old ones still
    const placed = (by) => i !== j - by && was[j - by]?.k === b.k && was[j - by].style.r === b.style.r && now[i + by]?.k === a.k && now[i + by].style.r === a.style.r;
    if (!placed(0) && !placed(more)) return true;
    line.said = line.said.filter((one) => !/^corners /.test(one));
    return line.said.length > 0;
  }); if (kept.length) groups.set(name, kept); else groups.delete(name); }
  // The buttons at the end of a form, a dialog or a card that went to its other side
  const sides = new Set();
  for (const b of B) {
    const a = b.with, P = b.p > 0 && up(B, b), Q = P?.with;
    if (!a || !Q || sides.has(b) || !["button", "link"].includes(b.k) || b.v || a.v || Q !== up(A, a) || Q.b[2] < 300 || Math.abs(P.b[2] - Q.b[2]) > 2 || inside(B, b, redesigned) || redesigned.has(P) || P.k === "row") continue;
    const row = (part, x) => part.children.filter((y) => beside(y.b, x.b) || y === x), [was, now] = [row(Q, a), row(P, b)];
    // Words that stood before them and went were of the row it was
    if (now.length !== was.filter((x) => x.with || x.k !== "text").length || now.some((x) => !["button", "link"].includes(x.k) || !was.includes(x.with))) continue;
    const at = (part, its) => { const l = Math.min(...its.map((x) => x.b[0])) - part.b[0], r = part.b[0] + part.b[2] - Math.max(...its.map((x) => x.b[0] + x.b[2])), wide = part.b[2]; return Math.abs(l - r) <= 8 && l > wide / 10 ? "in the middle" : l <= 40 && r > wide / 4 ? "at the left" : r <= 40 && l > wide / 4 ? "at the right" : null; };
    const [from, to] = [at(Q, was), at(P, now)];
    for (const x of now) sides.add(x);
    if (!from || !to || from === to) { for (const x of now) if (x !== b) sides.delete(x); continue; }
    drop((line) => ["space", "moved"].includes(line.how) && now.includes(line.now));
    for (const x of now) {
      const line = [...groups.values()].flat().find((y) => y.now === x && y.how === "changed" && y.said);
      if (line) line.said.push(`now ${to}, was ${from}`); else say(around(B, x), { part: x, how: "changed", said: [`now ${to}, was ${from}`], was: x.with, now: x });
    }
  }
  // A picture stretched to the height of a card that other things made taller
  drop((line) => {
    const b = line.part, P = line.now && b.k === "picture" && up(B, b);
    if (!P?.with || line.how !== "changed" || line.words || line.said.length !== 1 || !/ px high$/.test(line.said[0])) return false;
    return Math.abs(P.b[3] - b.b[3]) <= 4 && Math.abs(P.with.b[3] - b.with.b[3]) <= 4 && lost(0, P.with) + lost(1, P) > 0;
  });

  // The frame of a field, in pieces round its label, and the drawn tick of one:
  // they came, went and changed size with it
  const fielded = [...groups.values()].flat().filter((line) => line.part.k === "field"), PIECE = /^(?:(?:wider|narrower|taller|shorter|larger|smaller), |moved|(?:more|less) space)/;
  if (fielded.length) drop((line) => {
    const { part, how } = line, [x, y, w, h] = part.b, whole = ["added", "removed"].includes(how);
    if (!["box", "picture"].includes(part.k) || (part.children.length && (part.all || part.size > 4)) || part.x || part.n || line.words || (!whole && !line.said?.every((one) => PIECE.test(one)))) return false;
    // Pieces without words are told apart by their order alone: those of any field, where one came or went
    // What stands at the end of a field in its frame (an eye, a cross) is part of it too
    if (whole && part.k === "box") { const all = how === "removed" ? A : B, f = fielded.map((one) => one.part).find((one) => one.p === part.p && one.b[1] >= y - 2 && one.b[1] + one.b[3] <= y + h + 2 && one.b[0] >= x - 2 && one.b[0] + one.b[2] <= x + w + 2); if (f && fielded.some((one) => one.how === how && one.part === f) && up(all, part)) return true; }
    const near = whole ? (fielded.some((one) => one.how === how) ? up(how === "removed" ? A : B, part).children.filter((one) => one.k === "field") : []) : fielded.filter((one) => !["added", "removed"].includes(one.how)).map((one) => one.part);
    return near.some(({ b }) => x >= b[0] - 28 && x + w <= b[0] + b[2] + 28 && y >= b[1] - 12 && y + h <= b[1] + b[3] + 12);
  });

  if (fielded.length) drop(({ part, how }) => part.k === "button" && !part.x && !part.n && ["added", "removed"].includes(how) && fielded.some(({ part: f, how: other }) => other === how && f.p === part.p && beside(f.b, part.b) && [part.b[0] - f.b[0] - f.b[2], f.b[0] - part.b[0] - part.b[2]].some((room) => room >= -48 && room <= 16)));
  // The track of a switch that was turned, drawn beside the field nobody sees
  const switched = B.filter((x) => x.k === "field" && x.with && x.q && String(x.q) !== String(x.with.q));
  if (switched.length) drop(({ part, how, words }) => how === "changed" && !words && part.k === "box" && !part.all && part.b[2] <= 80 && part.b[3] <= 48 && switched.some((f) => f.p === part.p && beside(f.b, part.b) && f.b[0] + f.b[2] >= part.b[0] - 8 && f.b[0] <= part.b[0] + part.b[2] + 8));

  // What differs with nothing said of it
  for (const container of redesigned) told.add(container);
  const fonts = !before.nofonts && !after.nofonts, explain = (box, was, part, still = false) => reasonsAt({ A, B, pixels, fonts, told, still, styles: [before.styles, after.styles], phrases: (a, b, look = true) => lastLine(a, b, phrasesOf(asDressed(a), asDressed(b), look ? pixels : null, null, fonts).said) }, box, was, part);
  // Nothing twice of one part: what is said of it already is the reason. One
  // seen only at places too small to see is marked there, each of them, and
  // not all over the part: the viewer shows such a place larger
  const small = ([, , w, h]) => Math.max(w, h) <= SMALL;
  const because = (reasons, place) => {
    for (const { part, ...line } of reasons) {
      // The words of a link in it did that, and are said
      if (part.x?.includes("…") && part.with && fullOf(part) !== fullOf(part.with)) { line.said = line.said.filter((one) => !/^(?:words (?:drawn|break)|part of it|now on \d+ line)/.test(one)); if (!line.said.length) continue; }
      // An icon that came or went beside its words is said
      if (part.with && [part, part.with].some((x) => x.children.some((y) => !y.with))) { line.said = line.said.filter((one) => !/^words (?:drawn|in it moved)|^part of it/.test(one)); if (!line.said.length && !line.words) continue; }
      // Of all in other colours, one more is no news
      if (allOver && !line.words) { line.said = line.said.filter((one) => !/^(?:“.*” )?colour changed$/.test(one)); if (!line.said.length) continue; }
      const lines = [...groups.values()].flat(), same = lines.find((x) => x.part === part && x.how === "because" && x.said.join() === line.said.join());
      if (same) { if (same.places && small(place.was) && small(place.now)) same.boxes.push(place); else if (same.places) { delete same.boxes; delete same.places; } continue; }
      if (lines.some((x) => x.now === part)) continue;
      // Beside real changes, a speck no one would look for is none
      const spot = lines.length && line.said.length === 1 && !line.words && /^(?:shape (?:added|removed)|drawn otherwise|painted shape [^:]*), (\d+) × (\d+) px$/.exec(line.said[0]);
      if (spot && (Math.min(+spot[1], +spot[2]) <= 5 || spot[1] * spot[2] <= 150)) continue;
      const tiny = !line.boxes && small(place.was) && small(place.now) && !small(part.b);
      say(part.p < 0 ? part : around(B, part), { part, how: "because", ...line, ...(tiny ? { boxes: [place], places: true } : {}) });
    }
  };
  for (const { part, boxes, still } of unsaid(A, B, told, pixels, areas, groups)) for (const { was, now } of boxes) because(explain(now, was, part, still), { was, now });
  // The pictures differ and no part said why
  if (!groups.size) for (const area of boxesOf(areas)) because(explain(area, area, null), { was: area, now: area });

  // What went on in a table: a column that came, went or moved, other rows,
  // the same rows in another order
  function tabled() {
    for (const b of B) {
      const a = b.with;
      if (b.k !== "table" || !a || a.k !== "table") { if (a && b.children.length >= OTHERS) replaced(b); continue; }
      const by = columnsOf(A, a, B, b), container = around(B, b), inTable = (line) => [[B, line.now, b], [A, line.was, a]].every(([all, x, table]) => !x || tableOf(all, x) === table);
      const rowOf = (line) => { const [all, x] = line.now ? [B, line.now] : [A, line.was]; return x && all[x.p]?.k === "row" ? x : null; };
      if (by && (by.gone.size || by.came.size || moved(by.pairs.map(([n, m]) => ({ at: m, p: 0, with: { at: n, p: 0 } })).sort((p, q) => p.at - q.at)).length)) {
        const cells = (all, table, n) => all.slice(table.at + 1, table.at + table.size).filter((x) => x.c === n && all[x.p].k === "row" && tableOf(all, x) === table);
        drop((line) => { const x = rowOf(line); return x && inTable(line) && ((line.how === "added" && by.came.has(x.c)) || (line.how === "removed" && by.gone.has(x.c)) || ["moved", "space"].includes(line.how)); });
        const inside = (its) => { const kind = its.flatMap((x) => [x.k, ...x.children.map((y) => y.k)]).find((k) => ["button", "field", "link", "picture"].includes(k)); return kind ? `column of ${plural(kind, 2).slice(2)}` : "column"; };
        const tell = (n, m, how) => {
          const [was, now] = [n === null ? [] : cells(A, a, n), m === null ? [] : cells(B, b, m)], words = m === null ? by.from[n] : by.to[m];
          if (![...was, ...now].some((x) => !x.v)) return;
          say(container, { part: now[0] ?? was[0], how: "column", said: [`${words ? `column ${quoted(words, 30)}` : inside(now.length ? now : was)} ${how}`], was: null, now: null, boxes: Array.from({ length: Math.min(MARKS, Math.max(was.length, now.length)) }, (_, i) => ({ was: was[i]?.b, now: now[i]?.b })) });
        };
        for (const m of by.came) tell(null, m, "added");
        for (const n of by.gone) tell(n, null, "removed");
        const order = by.pairs.map(([n, m]) => ({ at: m, p: 0, with: { at: n, p: 0 } })).sort((p, q) => p.at - q.at);
        for (const one of moved(order)) tell(one.with.at, one.at, `moved ${order.filter((x) => x.at < one.at).length < order.filter((x) => x.with.at < one.with.at).length ? "left" : "right"}`);
      }
      // Most of a column's words written otherwise: once, by the first of them
      if (by) for (const [, m] of by.pairs) {
        const bodies = B.slice(b.at + 1, b.at + b.size).filter((x) => x.k === "row" && x.with && tableOf(B, x) === b).slice(1), cell = (part) => { for (let at = part; at && at !== b; at = up(B, at)) if (B[at.p]?.k === "row") return at; return null; };
        const lines = [...groups.values()].flat().filter((line) => { const at = line.now && line.words && inTable(line) && cell(line.now); return at && at.c === m && bodies.includes(B[at.p]); });
        if (lines.length < 3 || lines.length < bodies.length / 2 || new Set(lines.map((line) => line.words.join("\n"))).size === 1) continue;
        drop((line) => lines.includes(line) && line !== lines[0]);
        lines[0].rest = lines.length - 1; lines[0].column = by.to[m]; lines[0].boxes = lines.slice(0, MARKS).map(({ was, now }) => ({ was: was.b, now: now.b }));
      }
      // Its rows are closer together or further apart: of the rows, not of each cell
      const both = B.slice(b.at + 1, b.at + b.size).filter((x) => x.k === "row" && x.with && tableOf(B, x) === b), spaced = /^(?:more|less) space inside$/, cells = new Set();
      for (const line of [...groups.values()].flat()) if (line.now && line.said?.some((one) => spaced.test(one)) && inTable(line)) for (let at = line.now; at && at !== b; at = up(B, at)) if (at.k === "row") { cells.add(at); break; }
      const by3 = (x) => x.b[3] - x.with.b[3], most = both.map(by3).sort((p, q) => p - q)[both.length >> 1] ?? 0, alike = both.filter((x) => Math.abs(by3(x) - most) <= 1);
      const tall = Math.abs(most) >= 4 && alike.length >= both.length * 0.6 ? alike : both.filter((x) => cells.has(x) && Math.abs(by3(x)) >= 2);
      if (tall.length >= 3 && tall.length >= both.length / 2) {
        for (const [key, lines] of [...groups]) { for (const line of lines) if (line.now && line.said && inTable(line)) line.said = line.said.filter((one) => !spaced.test(one)); const kept = lines.filter(left); if (kept.length) groups.set(key, kept); else groups.delete(key); }
        const [x] = tall, by = x.b[3] - x.with.b[3];
        for (const row of tall) for (const cell of [row, ...row.children]) centred.add(cell);
        say(container, { part: b, how: "rows", said: [], text: `Rows ${by > 0 ? "taller" : "shorter"}, ${Math.round(x.with.b[3])} → ${Math.round(x.b[3])} px`, was: a, now: b, boxes: tall.slice(0, MARKS).map((y) => ({ was: y.with.b, now: y.b })) });
      }
      const rows = [...groups.values()].flat().filter((line) => line.part?.k === "row" && inTable(line)), of = (how) => rows.filter((line) => line.how === how), [came, went, turned] = [of("added"), of("removed"), of("moved")];
      const others = Math.min(came.length, went.length);
      if (others >= OTHERS) {
        const gone = new Set([...came.slice(0, others), ...went.slice(0, others), ...turned]);
        drop((line) => gone.has(line));
        say(container, { part: b, how: "rows", said: [], text: `${others} rows replaced by others`, was: a, now: b, boxes: Array.from({ length: Math.min(others, MARKS) }, (_, i) => ({ was: went[i].part.b, now: came[i].part.b })) });
      } else if (turned.length >= OTHERS) {
        drop((line) => turned.includes(line));
        say(container, { part: b, how: "rows", said: [], text: "Rows in another order", was: a, now: b, boxes: turned.slice(0, MARKS).map(({ part }) => ({ was: part.with.b, now: part.b })) });
      }
    }
  }
  // One thing where another of another kind was, as large: a face, now initials
  function instead() {
    const lines = [...groups.values()].flat().filter((line) => !line.text && !line.frame && line.part.size < 4), of = (how) => lines.filter((line) => line.how === how);
    for (const gone of of("removed")) {
      const P = up(A, gone.part)?.with, at = (all, { b, p }) => [b[0] - all[p].b[0], b[1] - all[p].b[1], b[2], b[3]];
      if (!P || !["picture", "button", "link", "field"].includes(gone.part.k)) continue;
      const came = of("added").find(({ part, over }) => !over && B[part.p] === P && part.k !== gone.part.k && ["picture", "button", "link", "field", "text", "box"].includes(part.k) && overlap(at(A, gone.part), at(B, part)) > 0.8);
      if (!came) continue;
      came.over = true;
      drop((line) => line === gone || line === came);
      say(containerOf(B, P), { part: came.part, how: "instead", said: [], other: gone.part, was: gone.part, now: came.part });
    }
  }
  // As many cards of one kind came in a part as went from it
  function replaced(b) {
    const lines = [...groups.values()].flat();
    for (const kind of new Set(b.children.filter((x) => !x.with && titledCard(x)).map((x) => x.k))) {
      const [came, went] = [["added", b], ["removed", b.with]].map(([how, parent]) => lines.filter((line) => line.how === how && line.part?.k === kind && parent.children.includes(line.part) && titledCard(line.part))), others = Math.min(came.length, went.length);
      if (others < OTHERS) continue;
      const gone = new Set([...came.slice(0, others), ...went.slice(0, others)]);
      drop((line) => gone.has(line));
      say(around(B, b), { part: b, how: "rows", said: [], text: `${plural(kind, others)} replaced by others`, was: b.with, now: b, boxes: Array.from({ length: Math.min(others, MARKS) }, (_, i) => ({ was: went[i].part.b, now: came[i].part.b })) });
    }
  }
  // A column of a table that came or went: a cell of each of its rows
  function columns() {
    for (const container of [...groups.keys()]) for (const [how, all] of [["added", B], ["removed", A]]) {
      const lines = groups.get(container), cells = lines.filter((line) => line.how === how && !line.text && up(all, line.part)?.k === "row" && up(all, line.part).with), by = new Map(), first = cells[0];
      for (const line of cells) { const row = up(all, line.part); (by.get(row) ?? by.set(row, []).get(row)).push(line); }
      const per = Math.max(0, ...[...by.values()].map((x) => x.length));
      if (cells.length < 2 || per > 3 || by.size < 2) continue;
      const nth = ({ part }) => up(all, part).children.indexOf(part), table = up(all, up(all, first.part)), rows = all.filter((x) => x.k === "row" && x.with && up(all, x) === table), least = how === "added" ? per : -per;
      const more = (x) => { const [p, q] = all === A ? [x, x.with] : [x.with, x]; return p.cells && q.cells ? q.cells - p.cells : q.children.length - p.children.length; };
      // Over buttons and boxes to tick the first row often has no words
      if (!rows.every((x) => more(x) === least || (x === rows[0] && !by.has(x) && !more(x))) || by.size < rows.length * 0.6 || cells.filter((line) => nth(line) === nth(first)).length < by.size * 0.6) continue;
      const rest = lines.filter((line) => !cells.includes(line) && !(line.how === "moved" && up(B, line.part)?.k === "row")), KINDS = ["button", "field", "link", "picture"];
      const news = Array.from({ length: per }, (_, n) => {
        const line = [...by.values()].map((x) => x[n]).find(Boolean), head = by.get(rows[0])?.[n]?.part, inside = [...by].filter(([row]) => row !== rows[0]).map(([, x]) => x[n]?.part).find(Boolean), kind = inside && [inside.k, ...inside.children.map((x) => x.k)].find((k) => KINDS.includes(k));
        const called = head?.x ? `column ${quoted(head.x, 30)}` : kind ? `column of ${plural(kind, 2).slice(2)}` : "column";
        return { part: line.part, how: "column", said: [`${called} ${how}`], was: how === "removed" ? line.part : null, now: how === "added" ? line.part : null };
      });
      groups.set(container, [...rest, ...news]);
    }
  }
  // What measures or stands otherwise with nothing beside, round or in it
  // that made it so: said of the outermost, whatever else changed on the page
  function sizes() {
    const over = (box) => alikeAt(pixels, grown(box, 2), grown(box, 2)) === false;
    const by = (b, n) => b.b[n] - b.with.b[n], done = new Set(), first = new Map([...inOrder].flatMap(([p, list]) => list.map((b) => [b, { p, list }])));
    // Whether what is in one may have made it another size
    const memo = new Map(), stirred = (b) => {
      if (memo.has(b)) return memo.get(b);
      const a = b.with, s = a?.style, t = b.style, its = !a || (a.x ?? "") !== (b.x ?? "") || s.z !== t.z || s.w !== t.w || s.f !== t.f || s.b.join() !== t.b.join() || s.m?.caps !== t.m?.caps || s.m?.letters !== t.m?.letters || a.children.some((x) => !x.with) || (["button", "link"].includes(b.k) && b.children.some((x) => x.with && Math.abs(by(x, 2)) >= 1)) || b.children.some((x) => !x.with || x.with.p !== a.at || stirred(x));
      memo.set(b, its);
      return its;
    };
    const plain = (b) => ["text", "heading", "link"].includes(b.k) && !boxed(b.style) && !boxed(b.with.style);
    const visible = (b) => (boxed(b.style) || boxed(b.with.style) || ["picture", "field", "button"].includes(b.k) || (plain(b) ? Math.abs(by(b, 3)) >= 4 || Math.abs(by(b, 0)) >= 4 : b.children.some((x) => x.with && (Math.abs(by(x, 0)) >= 1 || Math.abs(by(x, 2)) >= 1 || Math.abs(by(x, 3)) >= 1) && visible(x))));
    const inDone = (b) => { for (let at = up(B, b); at; at = up(B, at)) if ((done.has(at) && at.k !== "main") || redesigned.has(at)) return true; return false; };
    const mine = (b) => [...groups.values()].flat().find((line) => line.part === b && line.how !== "because");
    // One that changed inside and measures otherwise for it
    const stirs = (x) => stirred(x) && (Math.abs(by(x, 2)) >= 1 || Math.abs(by(x, 3)) >= 1);
    const all = (part) => { const its = [part.with.children, part.children]; return its[0].length === its[1].length && its[1].every((x) => x.with?.p === part.with.at) && !(inOrder.get(part.at) && moved(inOrder.get(part.at)).length); };
    const found = [], grew = [], lines = [...groups.values()].flat();
    for (const b of B) {
      const a = b.with, at = first.get(b);
      if (!a || !at || b.v || a.v || a.w || b.w || boxed(a.style) !== boxed(b.style) || rowed.has(b) || centred.has(b) || redesigned.has(b) || inDone(b) || !over(b.b) && !over(a.b)) continue;
      const P = B[at.p], line = mine(b), dw = by(b, 2), dh = by(b, 3), dx = by(b, 0) - by(P, 0);
      const spacedOnly = line?.said?.length && line.said.every((one) => /space/.test(one));
      if (line && ((line.how !== "changed" && !(line.how === "space" && spacedOnly)) || line.words || line.said.some((one) => (spacedOnly ? /px/ : /px|space|restyled/).test(one)))) continue;
      // All as wide as it was are another width now, and it is yet another
      const peers = at.list.filter((x) => x !== b && Math.abs(x.with.b[2] - a.b[2]) <= 1.5), odd = peers.length > 0 && peers.every((x) => Math.abs(by(x, 2) - by(peers[0], 2)) <= 1.5) && Math.abs(dw - by(peers[0], 2)) >= 8 && !peers.some((x) => beside(x.b, b.b));
      const same = Math.abs(by(P, 2)) < 1, side = at.list.filter((x) => x !== b && (beside(x.b, b.b) || beside(x.with.b, a.b)));
      // What came, went or changed beside it takes room from it, or gives it
      const crowd = side.some((x) => stirs(x) || (done.has(x) && Math.sign(by(x, 2)) !== Math.sign(dw))) || (P.k === "row" && stirred(up(B, P) ?? P)) || [[A, P.with, a], [B, P, b]].some(([, parent, me]) => parent.children.some((x) => !x.with && beside(x.b, me.b)));
      // More room between them is why each has less
      const spaced = lines.some((x) => x.how === "space" && x.part.p === b.p && /beside/.test(x.said[0]));
      const shifts = same && !crowd && all(P) && Math.abs(dw) < 1 && Math.abs(dx) >= 4 && !side.some((x) => done.has(x) && Math.abs(by(x, 2)) >= 1) && !mine(P)?.said.some((one) => /space inside/.test(one));
      const tell = (said, seen = false) => {
        if (!seen && !visible(b)) return;
        // What is as tall as its page, as a sidebar is, is no taller for it
        if (/^(?:taller|shorter)/.test(said[0]) && tallAsPage(b)) return;
        done.add(b);
        told.add(b);
        if (/^(?:taller|shorter)/.test(said[0])) grew.push({ b, dh });
        if (line) line.said.push(...said.slice(0, 1)); else found.push({ b, P, dx, said });
      };
      if (plain(b)) {
        // A cell is as tall as its row, whatever is in it
        const inner = b.style.d.reduce((sum, n) => sum + n, 0) - a.style.d.reduce((sum, n) => sum + n, 0);
        const high = b.style.d[0] + b.style.d[2] - a.style.d[0] - a.style.d[2];
        if (P.k === "row") { if (Math.abs(inner) >= 4 && Math.abs(high) >= 2 && Math.abs(dh - high) <= 2 && Math.abs(dw) <= 8 && !line) tell([`${inner > 0 ? "more" : "less"} space inside`], true); continue; }
        if (Math.abs(dh) >= 4 && !stirred(b) && !line) {
          const each = (x) => x.style.m?.lines || x.style.z * 1.2, high = (x) => x.b[3] - x.style.d[0] - x.style.d[2] - x.style.b[0] - x.style.b[2], [n, m] = [a, b].map((x) => Math.max(1, Math.round(high(x) / each(x))));
          if (n !== m) tell([`now on ${m} ${m === 1 ? "line" : "lines"}, was on ${n}`]);
          else if (a.style.m?.lines !== b.style.m?.lines) tell([each(b) > each(a) ? "lines further apart" : "lines closer together"]);
        } else if (shifts && !stirred(b) && !spacedOnly) tell([`moved ${Math.abs(Math.round(dx))} px ${dx > 0 ? "right" : "left"}`]);
        continue;
      }
      // Room round what is in it, where it has no look of its own to say so
      const room = (x) => x.style.d.reduce((sum, n) => sum + n, 0), roomier = room(b) - room(a);
      if (Math.abs(roomier) >= 4 && !boxed(b.style) && CONTAINERS.has(b.k) && same && b.children.some((x) => x.with && (Math.abs(by(x, 2)) >= 2 || Math.abs(by(x, 0) - by(b, 0)) >= 2 || Math.abs(by(x, 1) - by(b, 1)) >= 2))) { tell([`${roomier > 0 ? "more" : "less"} space inside`], !stirred(b) || b.children.some((x) => x.with && Math.abs(by(x, 1) - by(b, 1)) >= 2)); continue; }
      // The same where something in it that is no part holds that room: all in it stands further in
      const inset = (x, n) => Math.min(...b.children.filter((y) => y.with).map((y) => (x === b ? y : y.with).b[n] - x.b[n])), further = [0, 1].map((n) => inset(b, n) - inset(a, n));
      if (same && !line && boxed(b.style) && !stirred(b) && Math.abs(dw) < 1 && Math.min(...further.map(Math.abs)) >= 4 && further.every(Number.isFinite) && Math.sign(further[0]) === Math.sign(further[1]) && Math.abs(dh - 2 * further[1]) <= 2) { tell([`${further[0] > 0 ? "more" : "less"} space inside`]); continue; }
      const filled = b.children.some((x) => x.with && !stirred(x) && Math.abs(by(x, 2) - dw) < 1);
      const padded = line ? b.style.d[1] + b.style.d[3] - a.style.d[1] - a.style.d[3] : 0;
      if (Math.abs(dw) >= 4 && (same || odd) && !crowd && !spaced && (!spacedOnly || Math.abs(dw - padded) >= 4) && (!stirred(b) || (CONTAINERS.has(b.k) && filled))) {
        const tall = !b.children.length && !b.x && Math.abs(dh) >= 4 ? `; ${dh > 0 ? "taller" : "shorter"}, ${Math.round(a.b[3])} → ${Math.round(b.b[3])} px` : "";
        tell([`${dw > 0 ? "wider" : "narrower"}, ${Math.round(a.b[2])} → ${Math.round(b.b[2])} px${tall}`]);
      } else if (spacedOnly) continue;
      else if (Math.abs(dh) >= 4 && (Math.abs(dw) < 1 || (!b.x && b.k !== "picture")) && !stirred(b) && !crowd && !b.children.some((x) => Math.abs(by(x, 3)) >= 1) && (b.children.length < 2 || [0, dh / 2, dh].some((n) => b.children.every((x) => Math.abs(by(x, 1) - by(b, 1) - n) <= 1))) && !side.some((x) => x.children.some((y) => y.with && Math.abs(by(y, 3)) >= 1))) tell([`${dh > 0 ? "taller" : "shorter"}, ${Math.round(a.b[3])} → ${Math.round(b.b[3])} px`]);
      else if (shifts && Math.abs(dh) < 1 && !line) tell([`moved ${Math.abs(Math.round(dx))} px ${dx > 0 ? "right" : "left"}`]);
    }
    drop((line) => line.how === "space" && grew.some(({ b, dh }) => line.part.p === b.at || (/^moved \d+ px (?:down|up)$/.test(line.said[0]) && Math.abs(line.part.b[1] - line.part.with.b[1] - dh) <= 1 && line.part.b[1] >= b.b[1] + b.b[3] - 1)));
    settle(found, by, done);
    for (const { b, P, dx, said } of found) {
      const others = found.filter((x) => x.P === P), alike = others.filter((x) => x.said.join() === said.join()), goes = /^moved/.test(said[0]);
      // Two that changed places: the one that went further
      if (goes && others.some((x) => x.b !== b && /^moved/.test(x.said[0]) && Math.sign(x.dx) !== Math.sign(dx) && Math.abs(x.dx) > Math.abs(dx))) continue;
      // Several alike are one line, of what they stand in
      say(alike.length > 1 ? around(B, P) : around(B, b), { part: b, how: "because", said, was: b.with, now: b });
      // What it pushed on is no news
      for (const [container, lines] of groups) { const kept = lines.filter((x) => x.how !== "space" || x.part === b || x.part.p !== b.p || (!/^moved/.test(x.said[0]) && !beside(x.part.b, b.b))); if (kept.length) groups.set(container, kept); else groups.delete(container); }
    }
  }

  function drop(test) { for (const [container, lines] of groups) { const kept = lines.filter((line) => !test(line)); if (kept.length) groups.set(container, kept); else groups.delete(container); } }
  // One thing made many narrower or wider: a sidebar, the room round the
  // page, a box's padding. Said of that one, and not of each
  function settle(found, by, done) {
    const sized = (line) => /^(?:wider|narrower)/.test(line.said?.[0] ?? ""), all = () => [...groups.values()].flat(), above = (b, test) => { for (let at = up(B, b); at?.p >= 0; at = up(B, at)) if (at.with && test(at)) return true; return false; };
    const panel = all().some((line) => ["added", "removed"].includes(line.how) && column(line.how === "added" ? B : A, line.part));
    const side = all().find((line) => line.how === "changed" && sized(line) && column(B, line.part)), cause = new Set();
    // A table with a column more is wider for that
    for (let i = found.length - 1; i >= 0; i--) if (sized(found[i]) && groups.get(found[i].b)?.some((line) => line.how === "column")) { cause.add(found[i].b); found.splice(i, 1); }
    // Its own padding is what the rest gave way to
    const padded = new Map(all().filter((line) => line.now?.with && line.said?.some((x) => /space inside$/.test(x))).map(({ now }) => [now, now.style.d[1] + now.style.d[3] - now.with.style.d[1] - now.with.style.d[3]]));
    for (let i = found.length - 1; i >= 0; i--) {
      const { b } = found[i];
      if (sized(found[i]) && ((side && Math.sign(by(b, 2)) !== Math.sign(by(side.part, 2))) || above(b, (at) => padded.has(at) && Math.abs(padded.get(at) + by(b, 2)) <= 2))) { cause.add(b); found.splice(i, 1); }
    }
    for (const P of new Set(found.filter(sized).map((x) => x.P))) {
      const its = found.filter((x) => x.P === P && sized(x)), shares = its.map(({ b }) => b.b[2] / b.with.b[2]);
      if (new Set(its.map((x) => x.said[0])).size < 2 || its.length < 3 || Math.max(...shares) - Math.min(...shares) > 0.04) continue;
      const across = (boxes) => Math.max(...boxes.map((b) => b[0] + b[2])) - Math.min(...boxes.map((b) => b[0])), [was, now] = [across(its.map(({ b }) => b.with.b)), across(its.map(({ b }) => b.b))];
      for (const x of its) { found.splice(found.indexOf(x), 1); cause.add(x.b); }
      if (all().some((line) => line.how === "rowed" && line.part === P)) continue;
      say(around(B, P), { part: P, how: "because", said: [], text: `Content ${now > was ? "wider" : "narrower"}, ${Math.round(was)} → ${Math.round(now)} px`, was: P.with, now: P, boxes: its.slice(0, MARKS).map(({ b }) => ({ was: b.with.b, now: b.b })) });
    }
    // A picture as wide as what it is in, and the room beside what is set to the far side
    for (const line of all()) if (line.how === "changed" && line.part.k === "picture" && / px wide$/.test(line.said[0] ?? "") && above(line.part, (at) => ((done.has(at) || cause.has(at)) && Math.abs(by(at, 2) - by(line.part, 2)) <= 2) || (padded.has(at) && Math.abs(padded.get(at) + by(line.part, 2)) <= 2))) line.said.shift();
    drop((line) => (line.how === "changed" && !line.said.length && !line.words) || (line.how === "space" && /beside$/.test(line.said[0]) && (side || panel || cause.size || done.size) && line.part.p >= 0 && Math.abs(by(B[line.part.p], 2)) >= 4));
  }
  // Boxes laid out otherwise are wider or narrower for it: words in them wrap
  // on other lines and pictures fill them, which is no news of its own
  function relaid() {
    if (!rowed.size) return;
    const over = (part) => { for (let at = part; at?.p >= 0; at = up(B, at)) if (rowed.has(at) && Math.abs(at.b[2] - at.with.b[2]) >= 8) return at; return null; };
    const WRAPS = /^now on \d+ lines?, was on \d+$/;
    for (const [container, lines] of groups) for (const line of lines) {
      const at = line.now?.with && line.said && ["changed", "because", "space"].includes(line.how) && over(line.now);
      if (!at || line.now === at) continue;
      line.said = line.said.filter((one) => !WRAPS.test(one));
      if (line.now.k === "picture" && !line.now.i && line.said.some((one) => /^(?:larger|smaller), .* px wide$/.test(one)) && Math.sign(line.now.b[2] - line.was.b[2]) === Math.sign(at.b[2] - at.with.b[2])) line.said = line.said.filter((one) => one !== "changed" && !/ px wide$/.test(one));
    }
    drop((line) => ["changed", "because", "space"].includes(line.how) && line.said && !line.said.length && !line.words && !line.text);
  }
  // The same said of three or more alike that stand together (each plan's
  // card): once, of what they stand in
  function twins() {
    twin((said) => said);
    // By how much is each one's own
    twin((said) => said.replace(/, [\d.]+ → [\d.]+ px(?: (?:wide|high))?/g, ""));
  }
  // What the like of it stand in: each alone in an item of a list is one of that list
  function listOf(container) { let at = container; while (B[at.p]?.children.length === 1 && B[at.p].p >= 0) at = B[at.p]; return at.p; }
  function twin(plain) {
    const found = new Map();
    for (const [container, lines] of groups) if (container.p >= 0) for (const line of lines) {
      if (line.boxes || !line.part || !["changed", "because", "added", "removed", "space", "moved"].includes(line.how)) continue;
      const said = line.text ?? (["added", "removed"].includes(line.how) ? `${line.how} ${line.part.all || line.part.n || ""}` : line.words ? `${line.words.join(" → ")}; ${line.said.join("; ")}` : plain(line.said.join("; "))), key = [listOf(container), container.k, line.part === container ? "" : line.part.k, said].join("\n");
      const its = found.get(key) ?? found.set(key, new Map()).get(key);
      (its.get(container) ?? its.set(container, []).get(container)).push(line);
    }
    for (const its of found.values()) if (its.size >= 3) {
      const gone = new Set([...its.values()].flat());
      drop((line) => gone.has(line));
      const apart = new Set([...gone].map((line) => line.said?.join())).size > 1;
      for (const line of gone) say(around(B, B[listOf([...its.keys()][0])]), apart && !line.words ? { ...line, said: line.said.map(plain) } : line);
    }
  }
  relaid();
  twins();
  likewise();
  echoed();
  followed();
  // The same words written otherwise in two parts of the page (a menu and the
  // path over the page): once, of what both stand in
  function echoed() {
    const found = new Map();
    for (const [container, lines] of groups) for (const line of lines) if (line.how === "changed" && line.words?.every(Boolean) && !line.rest && !line.boxes && !line.said.length) { const key = line.words.join("\n"); (found.get(key) ?? found.set(key, []).get(key)).push([container, line]); }
    for (const its of found.values()) {
      if (new Set(its.map(([container]) => container)).size < 2 || !its.some(([{ k }]) => k === "nav" || k === "aside" || k === "header")) continue;
      const gone = new Set(its.map(([, line]) => line));
      drop((line) => gone.has(line));
      for (const line of gone) say(B[0], line);
    }
  }
  // What only follows from what another line says, or can't be told apart from
  // that: where words wrap, the room over one thing beside what moved, came or
  // went, a picture as large as what it fills, a small place drawn otherwise
  function followed() {
    const all = () => [...groups].flatMap(([container, lines]) => lines.map((line) => ({ container, line })));
    const WRAPS = /^now on \d+ lines?, was on \d+$/, ROOM = /^(?:more|less) space (?:above|beside)$/, SIZED = /^(?:larger|smaller), [\d.]+ → [\d.]+ px (wide|high)$/;
    // Traces of something else: a shape cut otherwise, words a hair off, a page as long as what is in it, all of it further down
    const TRACE = /^(?:(?:shape (?:added|removed)|drawn otherwise|background colour changed|painted shape [^:]*)(?:, \d+ × \d+ px)?|words (?:drawn otherwise|break into lines otherwise|in it moved .*)|part of it (?:now|no longer) shows)$/, PUSHED = /^(?:what is in it moved \d+ px \w+|moved \d+ px (?:up|down))$/, LONGER = /^(?:taller|shorter), /;
    // In the same part as it: beside it on either side, or right before it
    const next = (parent, x, y) => !!parent && parent.children.includes(x) && (beside(x.b, y.b) || parent.children.indexOf(y) - parent.children.indexOf(x) === 1);
    const by = (x, line) => (x.how !== "added" && next(up(A, line.was), x.was ?? x.part, line.was)) || (x.how !== "removed" && next(up(B, line.now), x.now ?? x.part, line.now));
    const within = (part, round) => part.at > round.at && part.at < round.at + round.size;
    const only = (line, test) => line.said?.length > 0 && !line.words && !line.text && line.said.every((one) => test.test(one));
    const weak = ({ container, line }, others) => {
      if (only(line, WRAPS)) return others.length > 0;
      const plain = others.filter((x) => !only(x.line, TRACE) && !only(x.line, PUSHED) && !(x.line.part === x.container && only(x.line, LONGER))), related = plain.some((x) => x.container === container || within(x.container, container) || within(container, x.container));
      if (only(line, TRACE)) { const [, w, h] = /(\d+) × (\d+) px$/.exec(line.said.at(-1)) ?? [0, 0, 0]; return (plain.length > 0 && w * h < PATCH) || (container.p >= 0 && related); }
      if (line.part === container && only(line, LONGER)) return related || others.some((x) => only(x.line, PUSHED));
      // One thing as far down or up as something that came or went is high
      if (only(line, PUSHED)) { const [, far, way] = /moved (\d+) px (\w+)/.exec(line.said[0]), by = Number(far); return line.part === container ? plain.length > 0 : plain.some((x) => x.line.how === (way === "up" ? "removed" : "added") && by - x.line.part.b[3] >= -1 && by - x.line.part.b[3] <= 40); }
      if (!line.now || !line.was) return false;
      if (only(line, ROOM)) return !others.some((x) => x.line.said?.join() === line.said.join()) && others.some((x) => by(x.line, line) && (["added", "removed", "moved"].includes(x.line.how) || x.line.said?.some((one) => /^moved /.test(one))));
      // An icon in its button's or its tile's new colour, and a tile whose icon is said to have changed with it
      if (only(line, /^colour changed$/)) return others.some(({ line: { now, said } }) => now && said?.includes("colour changed") && ((line.now.k === "picture" && !line.now.n && within(line.now, now) && (["button", "link"].includes(now.k) || now.size === 2)) || (line.now.size === 2 && now === line.now.children[0] && now.k === "picture")));
      if (line.now.k !== "picture" || line.now.n || !only(line, SIZED)) return false;
      // As its container is: by as much, or by the same share of it
      const n = SIZED.exec(line.said[0])[1] === "wide" ? 2 : 3, box = up(B, line.now), was = box?.with;
      return !!was && others.length > 0 && Math.sign(box.b[n] - was.b[n]) === Math.sign(line.now.b[n] - line.was.b[n]) && Math.abs(box.b[n] - was.b[n]) >= Math.abs(line.now.b[n] - line.was.b[n]) - 1;
    };
    // One at a time: of two that would each follow from the other, one stays
    for (;;) {
      const lines = all(), one = lines.find((x) => weak(x, lines.filter((y) => y !== x)));
      if (!one) return;
      drop((line) => line === one.line);
    }
  }
  // Words written otherwise in the same way three times or more (a date's
  // format, a number put after each): once, by the first of them
  function likewise() {
    const shape = (words) => words.replace(/\p{L}+/gu, "a").replace(/\d+/g, "0"), digits = (words) => words.replace(/\d+/g, "0"), found = new Map();
    const way = ([from, to]) => {
      if (!from || !to) return null;
      if (to.startsWith(from)) return `+ ${digits(to.slice(from.length))}`;
      if (from.startsWith(to)) return `- ${digits(from.slice(to.length))}`;
      if (to.endsWith(from)) return `^ ${digits(to.slice(0, -from.length))}`;
      return /\d/.test(from) && /\d/.test(to) && shape(from) !== shape(to) && /\p{L}|\D0|0\D/u.test(shape(from) + shape(to)) ? `${shape(from)} > ${shape(to)}` : null;
    };
    for (const lines of groups.values()) for (const line of lines) {
      const how = line.words && !line.rest && !line.boxes && line.how === "changed" && way(line.words);
      if (how) { const key = [how, line.part.k, line.said.join("; ")].join("\n"); (found.get(key) ?? found.set(key, []).get(key)).push(line); }
    }
    for (const its of found.values()) {
      if (its.length < 3 || new Set(its.map((line) => line.words.join("\n"))).size === 1) continue;
      its.sort((p, q) => p.now.at - q.now.at);
      const gone = new Set(its), over = (part) => { const list = []; for (let at = part; at; at = up(B, at)) list.push(at); return list; };
      const round = over(its[0].now).slice(1).find((at) => its.every((line) => line.now.at > at.at && line.now.at < at.at + at.size));
      drop((line) => gone.has(line));
      say(around(B, round), { ...its[0], rest: its.length - 1, boxes: its.slice(0, MARKS).map(({ was, now }) => ({ was: was.b, now: now.b })) });
    }
  }

  const nameOf = (container) => {
    if (container.p < 0 || container.k === "main") return NOUN.page;
    if (FRAME.has(container.k) && container.k !== "nav" && !parted(container)) return NOUN[container.k];
    if (column(B, container)) return NOUN.aside;
    const name = titleOf(container) ?? container.n;
    if (container.k === "nav") return name ? `${NOUN.nav} ${quoted(name, 30)}` : NOUN.nav;
    return cut(name ?? NOUN[container.k]);
  };
  for (const lines of groups.values()) for (const line of lines) if (line.from) { const name = nameOf(line.from); line.said = [`moved here from ${Object.values(NOUN).includes(name) ? `the ${name.toLowerCase()}` : /“/.test(name) ? name : quoted(name)}`]; }
  const placed = [...groups].map(([container, lines]) => ({ container, name: nameOf(container), before: container.with.b, after: container.b, lines: linesOf(container, lines) })).filter((g) => g.lines.length);
  placed.sort((p, q) => p.after[1] - q.after[1] || p.after[0] - q.after[0] || p.container.at - q.container.at);
  const found = placed.slice(0, GROUPS).map(({ container: _, ...group }) => group);
  return found;
}
const reachOf = (shadow) => Math.max(...shadow.split(/,(?![^(]*\))/).map((one) => { const [x = 0, y = 0, blur = 0, spread = 0] = (one.replace(/[\w-]+\([^)]*\)/g, "").match(/-?[\d.]+(?=px)/g) ?? []).map(Number); return Math.max(Math.abs(x), Math.abs(y)) + blur + Math.max(0, spread); }));
const boxesOf = (areas) => areas.slice(0, MARKS).map(({ x, y, w, h }) => [x, y, w, h]);

// The lines of one container, in page order, those that say the same as one
function linesOf(container, all) {
  // A field and the words over it, or a switch and those beside it, are one thing
  const labels = new Map(), bare = (words = "") => words.replace(/[\s*:]+$/, "").toLowerCase();
  for (const line of all) {
    const { part, how } = line;
    if (!["added", "removed"].includes(how) || line.text || !(part.k === "field" || (part.k === "button" && !part.x))) continue;
    // Nor one told only by what stands in it while it is empty
    const name = part.l || part.n, over = ({ b: [x, y, , h] }) => part.k === "field" && Math.abs(x - part.b[0]) <= 24 && part.b[1] - y >= 0 && part.b[1] - y - h <= 16;
    const its = all.find((x) => x.how === how && x.part.k === "text" && x.part.x && !x.text && ![...labels.values()].includes(x) && ((name && bare(name) === bare(x.part.x)) || (!part.l && over(x.part))));
    if (its) labels.set(line, its);
  }
  const said = all.filter((line) => ![...labels.values()].includes(line));
  const thin = (part) => part.k === "box" && !part.children.length && !part.all && Math.min(part.b[2], part.b[3]) <= 2;
  // A link often looks like a button, and a button like a link
  const press = ["button", "link"], alike = (kind) => (press.includes(kind) ? press : [kind]);
  const alone = (kind) => said.filter(({ part }) => alike(kind).includes(part.k) && part !== container).length < 2 && alike(kind).reduce((n, one) => n + count(container, one), 0) < 2;
  const titled = (part) => { const lead = cardTitle(part), first = lead && firstHeading(part); if (lead && first && lead.style.z > first.style.z) return lead.x; if (part.children.find((x) => x.k === "heading" && x.x && !/\p{L}/u.test(x.x)) || part.children[0]?.children.some((x) => x.k === "heading" && x.x && !/\p{L}/u.test(x.x))) return ""; for (const child of part.children) { const words = child.k === "heading" && /\p{L}/u.test(child.x ?? "") ? child.x : titled(child); if (words) return words; } return cardTitle(part)?.x ?? ""; };
  // A card that begins with a figure is told by the words after it
  const unnumbered = (part) => { const its = (at) => (at.x ? [at.x] : at.children.flatMap(its)), words = part.k === "box" && !part.x ? its(part) : []; return words.length > 1 && !/\p{L}/u.test(words[0]) ? words.find((x) => /\p{L}{3}/u.test(x) && x.length <= 40) ?? part.all : part.all; };
  const labelled = (part) => (PLAIN.has(part.k) && !part.set && !["form", "dialog", "table"].includes(part.k) ? "" : part.x || titled(part) || part.n || (CONTAINERS.has(part.k) || part.k === "row" ? unnumbered(part) : ""));
  // Button "Save", "Trial", Title: as few words as tell it from the others
  function called(part, always = false) {
    // The frame of one picture is that picture
    if (part.k === "box" && part.size === 2 && part.children[0].k === "picture" && !part.all && !part.n) return called(part.children[0], always);
    const words = labelled(part) || (part.k === "field" ? part.l : ""), noun = thin(part) ? "Line" : dotted(part) ? "Dot" : part.k === "picture" && Math.max(part.b[2], part.b[3]) <= 40 ? "Icon" : part.set ? "Box" : NOUN[part.k];
    if (part.k === "text" && words) return quoted(words);
    // "Box" alone says nothing, but where its title names what it is in too
    if (!words && part.k === "box") for (const kind of ["button", "link", "field", "picture"]) { const n = count(part, kind); if (n > 1 && part.size <= 6 * n) return `${noun} with ${plural(kind, n)}`; }
    return words && (always || (part.k === "box" && words !== titled(container)) || !alone(part.k)) ? `${noun} ${quoted(words)}` : noun;
  }
  const rows = said.map((line) => {
    const { part, how } = line, box = line.now?.b ?? line.was?.b ?? line.boxes[0];
    if (line.text) return { ...line, box, same: line.same ?? null, few: true };
    if ((how === "added" || how === "removed") && thin(part)) return { ...line, box, same: `${how} line`, few: true, text: part.owner ? `${NOUN[part.owner.k]} ${quoted(part.owner.x)}: line ${how}` : `Line ${how}`, many: (n) => `${n} lines ${how}` };
    if ((how === "added" || how === "removed") && part.owner && !thin(part) && part.k === "picture") return { ...line, box, same: `${how} icon`, text: `${NOUN[part.owner.k]} ${quoted(part.owner.x)}: icon ${how}`, many: (n) => `${n} icons ${how}` };
    if (how === "added" || how === "removed") return { ...line, box, label: labels.get(line)?.part.x, same: `${how} ${small40(part) ? "icon" : dotted(part) ? "dot" : part.k}`, text: `${labels.has(line) ? `${NOUN[part.k]} ${quoted(labels.get(line).part.x.replace(/[\s*:]+$/, ""))}` : called(part, !line.frame)} ${how}`, many: (n) => { const first = !small40(part) && part.k !== "row" && called(part, true); return first && first.includes("“") ? `${first} and ${n - 1} more ${how}` : `${plural(small40(part) ? "icon" : dotted(part) ? "dot" : part.k, n)} ${how}`; } };
    const rest = thin(part) ? line.said.join("; ").replace("border colour", "colour") : line.said.join("; ");
    if (how === "instead") { const [p, q] = [line.other, part].map((x) => called(x, true)); return { ...line, box, same: `instead ${line.other.k} ${part.k}`, text: `${p} replaced by ${/^“/.test(q) ? q : q[0].toLowerCase() + q.slice(1)}`, many: (n) => `${p} and ${n - 1} more replaced by ${plural(part.k, 2).slice(2)}` }; }
    if (how === "column") return { ...line, box, same: null, text: capital(rest) };
    if (how === "swept") return { ...line, box, same: rest, text: `${capital(rest)} all over` };
    // By what it was, where what it is now is the news
    const turned = /^now a (?:link|button)/.test(line.said[0] ?? "") && line.was && ["button", "link"].includes(line.was.k) ? { ...part, k: line.was.k } : part;
    const own = part === container, name = called(turned, !!line.from), apart = /^(?:moved|changed)/.test(rest) ? " " : ": ";
    if (line.words) {
      const [from, to] = line.words, noun = NOUN[part.k].toLowerCase(), change = !from ? `${quoted(to)} added to a ${noun}` : !to ? `${quoted(from)} removed from a ${noun}` : fromTo(from, to);
      const text = `${change}${rest ? `; ${rest}` : ""}`;
      if (line.rest) return { ...line, box, same: null, few: true, text: `${line.column ? `Column ${quoted(line.column, 30)}: ` : ""}${text}, and ${line.rest} more like it` };
      return { ...line, box, same: `words ${text}`, text, many: (n) => `${text}, in ${n} places` };
    }
    // Things with no name: how many of what
    const each = `${called(part, true)}`, bare = each === NOUN[part.k] || each === "Icon" || each === "Line" || each === "Dot", kind = each === "Icon" ? "icon" : each === "Line" ? "line" : part.k;
    const more = (n, kinds) => (bare && kinds === 1 ? `${kind === "line" ? `${n} lines` : plural(kind, n)}${apart}${rest}` : `${each} and ${n - 1} more${apart}${rest}`);
    const inside = part.k === "box" && part.size === 2 ? part.children[0] : part, by = inside.owner ?? (inside.card && inside.card.at !== container.at && inside.card.x !== titled(container) ? { k: "box", x: inside.card.x } : null);
    if (by && !own && each === "Icon") return { ...line, box, same: rest, kind, text: `${NOUN[by.k]} ${quoted(by.x)}: icon${/^(?:shape|painted|“)/.test(rest) ? ":" : ""} ${rest}`, many: more };
    return { ...line, box, kind, same: thin(part) ? `line ${rest}` : rest, text: own ? capital(rest) : `${name}${name.endsWith("”") || /^(?:more|less|what|shape|painted|drawn|part of|now on|words|column|“|\w+ now \d)/.test(rest) ? apart : " "}${rest}`, many: more };
  }).sort((p, q) => p.box[1] - q.box[1] || p.box[0] - q.box[0] || byText(p.text, q.text));
  // Too few to be a number of things: those that read the same are one line
  const again = (alike) => { const by = new Map(), within = (x, y) => x !== y && x.now && y.now && x.words && y.words && x.now.at > y.now.at && x.now.at < y.now.at + y.now.size; for (const row of alike) if (!alike.some((other) => other.text === row.text && within(row, other))) (by.get(row.text) ?? by.set(row.text, []).get(row.text)).push(row); return [...by].map(([text, rows]) => ({ text: rows.length < 2 ? text : /“/.test(text) || !rows[0].many ? `${text}, in ${rows.length} places` : rows[0].many(rows.length, kinds(rows)), rows })); };
  // The names of two or three that came or went together
  const names = (alike) => {
    const [{ how, part }] = alike, words = alike.map((row) => (row.label ? row.label.replace(/[\s*:]+$/, "") : labelled(row.part) || row.part.l || ""));
    if (!["added", "removed"].includes(how) || alike.some((row) => row.few || row.frame || row.part.owner || row.part.p !== part.p) || words.some((one) => !one || one.length > 30) || new Set(words).size < words.length || !["link", "button", "item", "text", "field", "box"].includes(part.k)) return null;
    const list = `${words.slice(0, -1).map((one) => quoted(one)).join(", ")} and ${quoted(words.at(-1))}`;
    return `${part.k === "text" ? list : `${capital(plural(part.k, 2).slice(2))} ${list}`} ${how}`;
  };
  const kinds = (rows) => new Set(rows.map((row) => row.kind ?? "")).size;
  const lines = new Map();
  for (const [i, row] of rows.entries()) { const key = row.same ?? `#${i}`; (lines.get(key) ?? lines.set(key, []).get(key)).push(row); }
  // A label and its list, words and their icon or their box, that came or went
  // side by side, are one thing
  const joined = (list) => {
    const whole = ({ rows }) => { const [{ how, part }] = rows; return ["added", "removed"].includes(how) && part.p >= 0 && rows.every((row) => row.how === how && !row.boxes && !row.frame && !row.part.owner && row.part.p === part.p) ? { how, p: part.p, at: Math.min(...rows.map((row) => row.part.at)), end: Math.max(...rows.map((row) => row.part.at + row.part.size)), size: rows.reduce((n, row) => n + row.part.size, 0) } : null; };
    const kinds = (line, ...its) => (line.more ? line.rows.slice(0, 1) : line.rows).every((row) => its.includes(row.part.k)), named = (line) => /“/.test(line.text), out = [...list];
    for (let again = true; again;) { again = false; for (const first of [...out]) for (const second of again ? [] : [...out]) {
      const [a, b] = [first, second].map((line) => out.includes(line) && whole(line));
      if (first === second || !a || !b || b.how !== a.how || b.p !== a.p || !named(first) || second.more || Math.max(a.end, b.end) - Math.min(a.at, b.at) !== a.size + b.size) continue;
      const unnamed = !named(second) && kinds(second, "picture", "box"), under = a.at < b.at && (kinds(first, "text", "heading") ? kinds(second, "item") || (kinds(first, "heading") && kinds(second, "text")) : false);
      // Or a few of other kinds, one after another: a name, an e-mail and a button
      const few = a.at < b.at && first.rows.length + second.rows.length <= 4 && !kinds(second, "row", "table", "form", "section", "article") && !kinds(first, "row", "table", "form", "section", "article");
      if (!unnamed && !under && !few) continue;
      const what = second.text.replace(new RegExp(` ${a.how}$`), ""), said = /^[\d“]/.test(what) ? what : `${unnamed ? (/^[AEIOU]/.test(what) ? "an " : "a ") : ""}${what[0].toLowerCase()}${what.slice(1)}`;
      const more = [...(first.more ?? []), said], text = first.more ? first.plain : first.text;
      out[out.indexOf(first)] = { text: `${text}, with ${more.slice(0, -1).join(", ")}${more.length > 1 ? " and " : ""}${more.at(-1)}`, plain: text, rows: [...first.rows, ...second.rows], more };
      out.splice(out.indexOf(second), 1);
      again = true;
      break;
    } }
    return out;
  };
  return joined([...lines.values()].flatMap((alike) => {
    const least = ["added", "removed"].includes(alike[0].how) && !alike[0].few ? MANY : 2;
    const owners = alike.map(({ part, how }) => (["added", "removed"].includes(how) && part.owner && part.k === "picture" ? part.owner.k : null));
    if (alike.length >= least && owners.every((k) => k && k !== "box" && k === owners[0]) && new Set(alike.map((row) => row.part.owner.x)).size === alike.length) return [{ text: `${plural(owners[0], alike.length)}: icon ${alike[0].how}`, rows: alike }];
    if (alike.length >= least && alike[0].many) return [{ text: alike[0].many(alike.length, kinds(alike)), rows: alike }];
    const listed = alike.length > 1 && names(alike);
    return listed ? [{ text: listed, rows: alike }] : again(alike);
  })).map(({ text, rows }) => {
    const marks = (side) => rows.flatMap((row) => row.boxes ? row.boxes.map((b) => b[side]).filter(Boolean) : row[side]?.b ? [row[side].b] : []).slice(0, MARKS);
    return { text, before: marks("was"), after: marks("now") };
  });
}
const count = (container, kind) => { let n = 0; const visit = (part) => { for (const child of part.children) { if (child.k === kind) n++; visit(child); } }; visit(container); return n; };

// Where a part that is on both sides looks different at its own place, and
// no line is about it: painted by something that is no part (a shape drawn
// before a box). Each small square of the page is the innermost part's there,
// and is looked at only where nothing that moved, changed, came or went is
// over it on either side
function unsaid(A, B, told, pixels, areas, groups) {
  // What is painted behind a whole page stretches with it
  if (!pixels || told.has(B[0]) || (B[0].style.i && Math.abs(B[0].b[3] - A[0].b[3]) > 0.6)) return [];
  const { a, b, width, height } = pixels, { across, down, each: eachSquare } = squaresOf(pixels), found = new Map();
  const lines = [...groups.values()].flat(), sameBox = (part) => part.with.b.every((n, k) => Math.abs(n - part.b[k]) <= 0.6);
  // One told of that stands where it did, on the same ground: what is in it is looked at still
  const kept = (part) => part.with && told.has(part) && holder(part) && sameBox(part) && part.style.i === part.with.style.i && sameTint(part.style.g, part.with.style.g) && part.style.o === part.with.style.o && !lines.some((line) => line.part === part && line.how !== "changed" && line.how !== "because");
  // One that grew from the same corner, with more in it: what is drawn in it
  // above where the shorter one ended is held against what was there
  const grew = (part) => part.p < 0 || holder(part);
  // How far it stands from where it stood, in whole pixels, or null
  const shifts = new Map();
  const shift = (part) => {
    if (shifts.has(part)) return shifts.get(part);
    let by = null;
    if (part.with && !part.v && !part.with.v && !told.has(part) && (part.p <= 0 || !under(part))) {
      const [p, q] = [part.with.b, part.b], dx = p[0] - q[0], dy = p[1] - q[1];
      if (Math.abs(p[2] - q[2]) <= 0.6 && (Math.abs(p[3] - q[3]) <= 0.6 || (grew(part) && !part.style.i)) && within(dx) && within(dy)) by = [Math.round(dx), Math.round(dy)];
    }
    shifts.set(part, by);
    return by;
  };
  const under = (part) => { for (let at = B[part.p]; at; at = B[at.p]) if (told.has(at) && !kept(at)) return true; return false; };
  // What lies over each square: 0 nothing, -1 something told of or of another
  // size, else how far all that is there stands from where it stood
  const codes = new Map(), codeOf = (by) => { const key = by.join(); return codes.get(key) ?? codes.set(key, codes.size + 1).get(key); };
  const over = (all) => {
    const squares = new Int32Array(across * down);
    for (const part of all) {
      if (part.v === 2) continue;
      const now = all === A ? part.with : part, plain = now && !told.has(now);
      // The mark of a list's item stands left of it
      if (part.k === "item" && plain && shift(now)) { const code = codeOf(shift(now)); eachSquare([part.b[0] - 32, part.b[1], 32, part.b[3]], (k) => { squares[k] = squares[k] && squares[k] !== code ? -1 : code; }); }
      else if (part.k === "item") eachSquare([part.b[0] - 32, part.b[1], 32, part.b[3]], (k) => { squares[k] = -1; });
      if (now && kept(now)) { const its = new Set(); eachSquare(grown(part.b, -8), (k) => its.add(k)); eachSquare(grown(part.b, part.style.h || part.with.style.h ? 48 : 8), (k) => { if (!its.has(k)) squares[k] = -1; }); continue; }
      // A box that only holds others may have grown with them
      // One that holds others and moved took its shadow along too
      if (part.p >= 0 && plain && holder(part) && part.style.h && shift(now)?.some(Boolean)) { const code = codeOf(shift(now)), its = new Set(); eachSquare(part.b, (k) => its.add(k)); eachSquare(grown(part.b, reachOf(part.style.h)), (k) => { if (!its.has(k)) squares[k] = squares[k] && squares[k] !== code ? -1 : code; }); }
      if (part.p < 0 || (plain && holder(part))) continue;
      const by = plain ? shift(now) : null, code = by ? codeOf(by) : -1;
      if (part.with && part.k === "item" && (part.style.m?.mark ?? "") !== (part.with.style.m?.mark ?? "")) eachSquare(bulletOf(part.b), (k) => { squares[k] = -1; });
      // One that moved took its shadow along
      if (by && (by[0] || by[1]) && part.style.h) eachSquare(grown(part.b, reachOf(part.style.h)), (k) => { squares[k] = squares[k] && squares[k] !== code ? -1 : code; });
      eachSquare(part.b, (k) => { squares[k] = squares[k] && squares[k] !== code ? -1 : code; });
      // What is told of may be drawn a little past itself, and its shadow far
      if (!by) eachSquare(grown(part.b, part.style.h || (now && part.with?.style.h) || (part.style.m?.glow) ? 48 : 8), (k) => { squares[k] = -1; });
    }
    return squares;
  };
  // What is drawn on the page itself, where no part is: each place apart
  const bare = new Map();
  const { words: one } = wholePixels(a), { words: two } = wholePixels(b);
  const before = over(A), after = over(B), owner = new Int32Array(across * down).fill(-1);
  for (const [n, part] of B.entries()) if (!part.v) eachSquare(part.b, (k) => { owner[k] = n; });
  // Whose each square was: what stood on another's ground isn't held against it
  const owned = new Int32Array(across * down).fill(-1);
  for (const [n, part] of A.entries()) if (!part.v) eachSquare(part.b, (k) => { owned[k] = n; });
  const mine = (part, x, y) => { let all = true; eachSquare([x, y, BLOCK, BLOCK], (k) => { if (owned[k] !== part.with.at) all = false; }); return all; };
  const clear = (squares, x, y, code) => {
    let all = true;
    eachSquare([x, y, BLOCK, BLOCK], (k) => { if (squares[k] && squares[k] !== code) all = false; });
    return all;
  };
  for (let j = 0; j < down; j++) for (let i = 0; i < across; i++) {
    const k = j * across + i, n = owner[k];
    if (n < 0) continue;
    const part = B[n], by = shift(part), [x0, y0] = [i * BLOCK, j * BLOCK];
    if (!by || !mine(part, x0 + by[0], y0 + by[1]) || !clear(after, x0, y0, codeOf(by)) || !clear(before, x0 + by[0], y0 + by[1], codeOf(by))) continue;
    if (Math.abs(part.b[3] - part.with.b[3]) > 0.6 && y0 + 3 * BLOCK > part.b[1] + Math.min(part.b[3], part.with.b[3])) continue;
    let differ = 0, clearly = 0;
    for (let y = y0; y < Math.min(height, y0 + BLOCK); y++) for (let x = x0; x < Math.min(width, x0 + BLOCK); x++) {
      if (y + by[1] < 0 || y + by[1] >= height || x + by[0] < 0 || x + by[0] >= width) continue;
      const p = ((y + by[1]) * width + x + by[0]) * 4, q = (y * width + x) * 4;
      // Past the end of the shorter page there is nothing to hold against it
      if (one[p >> 2] === two[q >> 2] || (lines.length && !(a[p + 3] && b[q + 3]))) continue;
      if (differs(a, p, b, q, FAINT.channel)) { differ++; if (differs(a, p, b, q, CLEAR.channel)) clearly++; }
    }
    // Something faint is seen where there is more of it: a tint, a line
    if (clearly <= CLEAR.pixels && (differ < BLOCK || (part.k === "picture" && (by[0] || by[1])))) continue;
    const at = n ? part : areas.find(({ x, y, w, h }) => x < x0 + BLOCK && x0 < x + w && y < y0 + BLOCK && y0 < y + h) ?? "faint", all = n ? found : bare;
    const box = all.get(at) ?? all.set(at, [i, j, i, j]).get(at);
    box[0] = Math.min(box[0], i); box[1] = Math.min(box[1], j); box[2] = Math.max(box[2], i); box[3] = Math.max(box[3], j);
  }
  // Words set aslant reach a little past their own part, into what is round it
  const inIt = (part, n) => { for (let at = B[part.p]; at; at = B[at.p]) if (at === n) return true; return false; };
  for (const [part, box] of [...found]) if (Math.min(box[2] - box[0], box[3] - box[1]) < 2 && [...found].some(([other, [x0, y0, x1, y1]]) => inIt(other, part) && box[0] >= x0 - 2 && box[1] >= y0 - 2 && box[2] <= x1 + 2 && box[3] <= y1 + 2)) found.delete(part);
  return [...found, ...[...bare.values()].map((box) => [B[0], box])].map(([part, [x0, y0, x1, y1]]) => {
    const now = [x0 * BLOCK, y0 * BLOCK, (x1 - x0 + 1) * BLOCK, (y1 - y0 + 1) * BLOCK], [dx, dy] = shift(part);
    return { part, boxes: [{ was: [now[0] + dx, now[1] + dy, now[2], now[3]], now }], still: part.p < 0 || holder(part) || !!(dx || dy) };
  });
}

// Where each part that is on both pages was and is, in page order, for the
// viewer to take it from one to the other (compare.js): [{ from, to, p }], p
// the nearest of them it stands in, by its place in the list, or -1
const MOVES = 1500;
export function movesBetween(before, after) {
  const A = treeOf(before), B = treeOf(after), moves = [], at = new Map();
  pair(A, B);
  for (const b of B) {
    const a = b.with;
    if (!a || b.p < 0 || a.p < 0 || a.v || b.v || moves.length >= MOVES || [a, b].some((x) => x.b[2] < 1 || x.b[3] < 1)) continue;
    let up = B[b.p];
    while (up && !at.has(up)) up = B[up.p];
    at.set(b, moves.length);
    moves.push({ from: a.b, to: b.b, p: up ? at.get(up) : -1 });
  }
  return moves;
}

// A container's first lines as one, for the card of the change
const LINES = 2;
export function inOneLine({ lines }) {
  const said = lines.slice(0, LINES).map(({ text }) => (/^\p{Lu}\p{Ll}/u.test(text) ? text[0].toLowerCase() + text.slice(1) : text));
  return `${said.join("; ")}${lines.length > LINES ? `; ${lines.length - LINES} more` : ""}`;
}

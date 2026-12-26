// Why a place on two pages looks different where no line of change-match.mjs
// says so: the parts there by the styles that are rarer, what CSS alone draws
// in them, where they stand and how large they are, and last what the two
// pictures show of it. Every place gets a reason that can be read.
// No browser or files.
// Spec: docs/specs/2026-12-16-named-changes-design.md
const NEAR = 8, FAR = 64, INK = 48;
const meet = (p, q, by = 0) => p[0] < q[0] + q[2] + by && q[0] < p[0] + p[2] + by && p[1] < q[1] + q[3] + by && q[1] < p[1] + p[3] + by;
const quoted = (words) => `“${words.length > 30 ? `${words.slice(0, 29).trimEnd()}…` : words}”`;
const whole = (n) => Math.round(n);
export const far = (x, y, least = 1) => [Math.abs(x) >= least && `${Math.abs(whole(x))} px ${x > 0 ? "right" : "left"}`, Math.abs(y) >= least && `${Math.abs(whole(y))} px ${y > 0 ? "down" : "up"}`].filter(Boolean).join(" and ");

// ---- Styles ----
const cameOr = (name) => (a, b) => (!a ? `${name} added` : !b ? `${name} removed` : `${name} changed`);
const SIDE = { center: "in the middle", right: "to the right", end: "to the right", justify: "to both sides" };
const RARE = {
  mark: (a, b) => { const of = /^(?:decimal|lower|upper|cjk|[\w-]*(?:roman|alpha|latin))/.test(b || a) ? "numbers" : "bullets"; return !a ? `${of} added` : !b ? `${of} removed` : `${of} changed`; },
  italic: (a, b) => (b ? "now italic" : "no longer italic"),
  letters: (a = 0, b = 0) => (b > a ? "letters further apart" : "letters closer together"),
  lines: (a, b) => (a && b ? (b > a ? "lines further apart" : "lines closer together") : null),
  align: (a, b) => `words set ${SIDE[b] ?? "to the left"}`,
  turn: () => "turned or scaled otherwise",
  under: (a, b) => "underline changed",
  caps: (a, b) => (b === "uppercase" ? "now in capitals" : a === "uppercase" ? "no longer in capitals" : "capitals set otherwise"),
  filter: cameOr("filter"), outline: cameOr("outline"), glow: cameOr("shadow on the words"), shape: cameOr("cut-out shape"),
  cut: (a, b) => (b ? "corners rounder" : "corners squarer"),
};
// Struck through is no underline
export const lined = (s = "", t = "") => { const has = (u, v) => u.includes(v); return has(s, "line-through") !== has(t, "line-through") ? (has(t, "line-through") ? "struck through" : "no longer struck through") : !s === !t ? "underline changed" : t ? "underlined" : "underline removed"; };
export const rare = (a, b) => Object.keys(RARE).filter((key) => a?.[key] !== b?.[key]).map((key) => RARE[key](a?.[key], b?.[key])).filter(Boolean);

// Words in the line that look otherwise than they did
export function runs(a, b) {
  const was = new Map((a.t ?? []).map((run) => [run[0], run])), now = new Map((b.t ?? []).map((run) => [run[0], run])), said = [];
  const plain = (part) => [part.style.c, part.style.w, part.style.m?.italic ?? "", part.style.u, "", part.style.z, 0, ""];
  for (const words of new Set([...was.keys(), ...now.keys()])) {
    // One no longer set apart has the look of the line
    if (!(a.x ?? "").includes(words) || !(b.x ?? "").includes(words)) continue;
    const p = was.get(words)?.slice(1) ?? plain(a), q = now.get(words)?.slice(1) ?? plain(b), one = [];
    // What the whole line did as well is the line's
    for (const [n, [was, now]] of plain(a).map((v, n) => [v, plain(b)[n]]).entries()) if (was !== now && p[n] === was && q[n] === now) q[n] = p[n];
    if (p[0] !== q[0]) one.push("colour changed");
    if (p[1] !== q[1]) one.push(q[1] > p[1] ? "bolder" : "lighter");
    if (p[2] !== q[2]) one.push(q[2] ? "now italic" : "no longer italic");
    if (p[3] !== q[3]) one.push(lined(p[3], q[3]));
    if (p[4] !== q[4]) one.push("background changed");
    if (p[5] !== q[5]) one.push(q[5] > p[5] ? "larger" : "smaller");
    if ((p[7] ?? "") !== (q[7] ?? "")) one.push(!p[7] ? "border added" : !q[7] ? "border removed" : "border changed");
    if (Math.abs((p[6] ?? 0) - (q[6] ?? 0)) >= 1 && p[4] && q[4]) one.push(q[6] > p[6] ? "corners rounder" : "corners squarer");
    if (one.length) said.push(`${quoted(words)} ${one.join(", ")}`);
  }
  return said;
}

// What ::before and ::after draw, each with the one that is most like it
function shapes(a, b, styles) {
  const key = (shape, side) => JSON.stringify([shape.on, shape.x, shape.w, shape.h, shape.at, styles[side][shape.s]]);
  const right = [...(b.e ?? [])], left = (a.e ?? []).filter((shape) => { const at = right.findIndex((x) => key(x, 1) === key(shape, 0)); if (at >= 0) right.splice(at, 1); return at < 0; });
  const name = (shape) => (shape.x ? `painted ${quoted(shape.x)}` : "painted shape"), said = [];
  for (const was of left) {
    const at = right.findIndex((x) => x.on === was.on && !x.x === !was.x);
    if (at < 0) { said.push(`${name(was)} removed`); continue; }
    const [now] = right.splice(at, 1), [s, t] = [styles[0][was.s], styles[1][now.s]];
    if ((was.x ?? "") !== (now.x ?? "")) { said.push(`${name(was)} → ${name(now)}`); continue; }
    const one = [];
    if (s.c !== t.c && was.x || s.g !== t.g || s.i !== t.i || s.bc !== t.bc) one.push("colour changed");
    if (Math.abs(was.w - now.w) >= 1) one.push(`${now.w > was.w ? "wider" : "narrower"}, ${whole(was.w)} → ${whole(now.w)} px`);
    if (Math.abs(was.h - now.h) >= 1) one.push(`${now.h > was.h ? "taller" : "shorter"}, ${whole(was.h)} → ${whole(now.h)} px`);
    const moved = far(now.at[0] - was.at[0], now.at[1] - was.at[1]);
    if (moved) one.push(`moved ${moved}`);
    // Many at once: which, without how much
    const brief = one.map((x) => (/^moved/.test(x) ? "place" : /^colour/.test(x) ? "colour" : /^(?:wider|narrower)/.test(x) ? "width" : "height"));
    said.push(one.length > 2 ? `${name(was)} changed: ${brief.slice(0, -1).join(", ")} and ${brief.at(-1)}` : `${name(was)} ${one.join("; ") || "changed"}`);
  }
  for (const shape of right) said.push(`${name(shape)} added`);
  return [...new Set(said)];
}

// ---- Where it stands ----
const changedBox = ({ b, with: a }) => b.some((n, k) => Math.abs(n - a.b[k]) >= 1);
// The outermost of those round it that stand or measure otherwise, from the
// innermost out
function placed(B, inner) {
  if (!inner?.with || inner.p < 0 || !changedBox(inner)) return null;
  let part = inner;
  for (let up = B[part.p]; up?.with && up.p >= 0 && changedBox(up); up = B[up.p]) {
    // One only longer for what is in it moved nothing
    const [p, q] = [up.with.b, up.b];
    if (Math.abs(p[0] - q[0]) < 1 && Math.abs(p[1] - q[1]) < 1 && Math.abs(p[2] - q[2]) < 1) break;
    part = up;
  }
  const [p, q] = [part.with.b, part.b], said = [], wide = q[2] - p[2], high = q[3] - p[3];
  if (Math.abs(wide) >= 1) said.push(`${wide > 0 ? "wider" : "narrower"}, ${whole(p[2])} → ${whole(q[2])} px`);
  if (Math.abs(high) >= 1) said.push(`${high > 0 ? "taller" : "shorter"}, ${whole(p[3])} → ${whole(q[3])} px`);
  if (!said.length) said.push(`moved ${far(q[0] - p[0], q[1] - p[1])}`);
  return { part, said: [said.join("; ")], was: part.with, now: part };
}

// ---- What the pictures show ----
const apart = (a, p, b, q, by) => Math.abs(a[p] - b[q]) > by || Math.abs(a[p + 1] - b[q + 1]) > by || Math.abs(a[p + 2] - b[q + 2]) > by;
// A box of one picture: its background, the commonest colour, and what is drawn on it
function inkOf(data, width, height, [x, y, w, h], ground = null) {
  const x0 = Math.max(0, whole(x)), y0 = Math.max(0, whole(y)), x1 = Math.min(width, whole(x + w)), y1 = Math.min(height, whole(y + h)), count = new Map();
  for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) { const p = (j * width + i) * 4, key = (data[p] << 16) | (data[p + 1] << 8) | data[p + 2]; count.set(key, (count.get(key) ?? 0) + 1); }
  let common = 0, most = -1;
  for (const [key, n] of count) if (n > most) { most = n; common = key; }
  const back = ground ?? [common >> 16, (common >> 8) & 255, common & 255], rows = new Uint32Array(Math.max(0, y1 - y0));
  let n = 0, strength = 0, left = x1, top = y1, right = x0, foot = y0;
  const sum = [0, 0, 0];
  for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) {
    const p = (j * width + i) * 4, by = Math.max(Math.abs(data[p] - back[0]), Math.abs(data[p + 1] - back[1]), Math.abs(data[p + 2] - back[2]));
    if (by > 16) { n++; strength = Math.max(strength, by); rows[j - y0]++; for (let c = 0; c < 3; c++) sum[c] += data[p + c]; left = Math.min(left, i); right = Math.max(right, i + 1); top = Math.min(top, j); foot = Math.max(foot, j + 1); }
  }
  let lines = 0;
  // A row or two is the edge of something else, and no line of words
  for (let j = 0, high = 0; j <= rows.length; j++) { if (rows[j]) high++; else { if (high > 2) lines++; high = 0; } }
  return { back, n, strength, lines, mean: sum.map((v) => v / Math.max(1, n)), size: `${Math.max(0, right - left)} × ${Math.max(0, foot - top)} px` };
}
// How far what is drawn in a box moved, or null: the least of the ways that
// lays nearly all of it on what was there
function slid({ a, b, width, height }, [x, y, w, h]) {
  const x0 = Math.max(0, whole(x)), y0 = Math.max(0, whole(y)), x1 = Math.min(width, whole(x + w)), y1 = Math.min(height, whole(y + h));
  const drawn = [];
  const { back } = inkOf(b, width, height, [x, y, w, h]);
  for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) { const p = (j * width + i) * 4; if (apart(b, p, back, 0, INK)) drawn.push(i, j); }
  const step = Math.max(1, Math.floor(drawn.length / 2 / 1500)) * 2;
  if (drawn.length < 24) return null;
  let best = null;
  const attempt = (dx, dy) => {
    let miss = 0, n = 0;
    const most = (drawn.length / step) * 0.1;
    for (let k = 0; k < drawn.length; k += step) {
      const i = drawn[k] - dx, j = drawn[k + 1] - dy;
      n++;
      if (i < 0 || j < 0 || i >= width || j >= height || apart(a, (j * width + i) * 4, b, (drawn[k + 1] * width + drawn[k]) * 4, INK)) if (++miss > most) return;
    }
    const cost = miss / n + (Math.abs(dx) + Math.abs(dy)) / 1000;
    if (!best || cost < best.cost) best = { cost, by: [dx, dy] };
  };
  for (let d = 1; d <= FAR; d++) { attempt(d, 0); attempt(-d, 0); if (d <= 24) { attempt(0, d); attempt(0, -d); } }
  if (!best) for (let dy = -8; dy <= 8; dy++) for (let dx = -24; dx <= 24; dx++) if (dx && dy) attempt(dx, dy);
  if (!best) return null;
  // It must be why the place looks different: what differs there no longer
  // does once it is laid where it was
  const [dx, dy] = best.by;
  let differs = 0, still = 0;
  for (let j = Math.max(y0, dy); j < Math.min(y1, height + dy); j++) for (let i = Math.max(x0, dx); i < Math.min(x1, width + dx); i++) {
    const p = (j * width + i) * 4;
    if (!apart(a, p, b, p, INK)) continue;
    differs++;
    if (apart(a, ((j - dy) * width + i - dx) * 4, b, p, INK)) still++;
  }
  return still <= differs / 4 ? best.by : null;
}
// Whether what is drawn stands at the same places on both, whatever its colour
// most: how much one place may differ
function overlaid({ a, b, width, height }, [x, y, w, h], was, p, q, most = 255) {
  const dx = whole(was[0] - x), dy = whole(was[1] - y);
  let both = 0, one = 0;
  for (let j = Math.max(0, whole(y), -dy); j < Math.min(height, y + h, height - dy); j++) for (let i = Math.max(0, whole(x), -dx); i < Math.min(width, x + w, width - dx); i++) {
    const from = ((j + dy) * width + i + dx) * 4, to = (j * width + i) * 4, m = apart(a, from, p.back, 0, 16), n = apart(b, to, q.back, 0, 16);
    if (apart(a, from, b, to, most)) return false;
    if (m && n) both++; else if (m || n) one++;
  }
  return both >= (both + one) * 0.8;
}
// How many pixels clearly differ where one place is laid on the other
function laid({ a, b, width, height }, [x, y, w, h], was) {
  const dx = whole(was[0] - x), dy = whole(was[1] - y);
  let n = 0;
  for (let j = Math.max(0, whole(y), -dy); j < Math.min(height, y + h, height - dy); j++) for (let i = Math.max(0, whole(x), -dx); i < Math.min(width, x + w, width - dx); i++) if (apart(a, ((j + dy) * width + i + dx) * 4, b, (j * width + i) * 4, INK)) n++;
  return n;
}
// Whether only the edges of what is drawn were smoothed otherwise: what is
// solid on both has its colour still, and all that differs is beside it
function smoothed({ a, b, width, height }, [x, y, w, h], was, p, q) {
  const dx = whole(was[0] - x), dy = whole(was[1] - y), strong = (data, at, { back, strength }) => apart(data, at, back, 0, strength * 0.75);
  const solid = (i, j) => (i + dx >= 0 && i + dx < width && j + dy >= 0 && j + dy < height && strong(a, ((j + dy) * width + i + dx) * 4, p)) || (i >= 0 && i < width && j >= 0 && j < height && strong(b, (j * width + i) * 4, q));
  const sums = [[0, 0, 0], [0, 0, 0]];
  let n = 0;
  for (let j = Math.max(0, whole(y), -dy); j < Math.min(height, y + h, height - dy); j++) for (let i = Math.max(0, whole(x), -dx); i < Math.min(width, x + w, width - dx); i++) {
    const from = ((j + dy) * width + i + dx) * 4, to = (j * width + i) * 4;
    if (strong(a, from, p) && strong(b, to, q)) { n++; for (let c = 0; c < 3; c++) { sums[0][c] += a[from + c]; sums[1][c] += b[to + c]; } continue; }
    if (!apart(a, from, b, to, 16)) continue;
    let beside = false;
    for (let v = -1; v <= 1 && !beside; v++) for (let u = -1; u <= 1 && !beside; u++) beside = solid(i + u, j + v);
    if (!beside) return false;
  }
  return n > 0 && !apart(sums[0].map((v) => v / n), 0, sums[1].map((v) => v / n), 0, 12);
}
// Whether one is the other's colour, only more or less of it on what is behind
function sameHue(p, q) {
  const [u, v] = [p, q].map(({ mean, back }) => mean.map((n, c) => n - back[c])), long = (w) => Math.hypot(...w);
  return u.reduce((sum, n, c) => sum + n * v[c], 0) >= 0.97 * long(u) * long(v);
}
// A line's words with those of what is set in it
export const fullOf = (part) => { let n = 0; const its = part.children.filter((x) => x.all); return (part.x ?? "").replace(/…/g, () => its[n++]?.all ?? "…"); };
// The same look. Not told by its place in the page's list of looks, which is another on another page
const alike = (part) => JSON.stringify(part.style) === JSON.stringify(part.with.style);
// A picture whose own pixels differ in no way that has a word has changed
function seen(...at) { const said = seenAt(...at); const { k, d, with: was } = at[3]; return k === "picture" && (/^(?:drawn otherwise|background colour)/.test(said ?? "") || (d !== was?.d && /^(?:colour changed|stronger|fainter)/.test(said ?? ""))) ? "changed" : said; }
function seenAt(pixels, box, was, part) {
  const worded = !!part.x && part.k !== "field", size = `${whole(box[2])} × ${whole(box[3])} px`;
  if (!pixels) return `drawn otherwise, ${size}`;
  const moved = (by) => `${part.k === "text" || part.k === "heading" ? "" : worded ? "words in it " : "what is in it "}moved ${far(...by)}`;
  const { a, b, width, height } = pixels, ink = (now, then) => [inkOf(a, width, height, then), inkOf(b, width, height, now)];
  let [p, q] = ink(box, was);
  // Drawn on what was plain: told from the plain colour, which it may hide
  if (p.n <= 4) q = inkOf(b, width, height, box, p.back); else if (q.n <= 4) p = inkOf(a, width, height, was, q.back);
  const like = (m, n, by) => Math.min(m.n, n.n) >= Math.max(m.n, n.n) * by;
  const still = Math.abs(box[0] - was[0]) < 1 && Math.abs(box[1] - was[1]) < 1;
  // The same words or shape in the same place and colour: only its edges were
  // smoothed otherwise by the browser, which nobody changed
  if (p.n > 4 && q.n > 4 && !apart(p.back, 0, q.back, 0, 8) && Math.abs(p.strength - q.strength) <= 16 && smoothed(pixels, box, was, p, q) && overlaid(pixels, box, was, p, q, Math.min(p.strength, q.strength) / 2)) return null;
  // The same words went elsewhere as they were: what differs is the edge of what they stand in
  if (worded && !still && part.x === part.with.x && alike(part) && !apart(p.back, 0, q.back, 0, 8) && laid(pixels, part.b, part.with.b) <= Math.max(4, inkOf(b, width, height, part.b).n * 0.15)) return null;
  if (worded) {
    // Its words as a whole, not only the squares that differ
    const [m, n] = ink(part.b, part.with.b), by = still && like(m, n, 0.85) && slid(pixels, part.b);
    if (by) return moved(by);
    // Lines of ink are lines of words only where nothing is drawn round them
    if (m.lines !== n.lines && m.lines && n.lines && !part.style.b.some(Boolean) && !part.with.style.b.some(Boolean)) return `now on ${n.lines} ${n.lines === 1 ? "line" : "lines"}, was on ${m.lines}`;
  }
  if (p.n <= 4 && q.n > 4) return worded ? "part of it now shows" : `shape added, ${q.size}`;
  if (q.n <= 4 && p.n > 4) return worded ? "part of it no longer shows" : `shape removed, ${p.size}`;
  const by = still && p.n > 4 && like(p, q, 0.6) && slid(pixels, box);
  if (by) return moved(by);
  const over = overlaid(pixels, box, was, p, q);
  if (over && apart(p.back, 0, q.back, 0, 8)) return `background colour changed, ${size}`;
  if (over && !sameHue(p, q)) return "colour changed";
  if (over && Math.abs(p.strength - q.strength) > 16) return q.strength > p.strength ? "stronger" : "fainter";
  if (over && apart(p.mean, 0, q.mean, 0, 12)) return "colour changed";
  const [m, n] = worded ? ink(part.b, part.with.b) : [];
  // The same words a part of a pixel further are smoothed otherwise, no more
  if (worded && part.x === part.with.x && alike(part) && [0, 1].some((k) => { const d = Math.abs(part.b[k] - part.with.b[k]); return Math.abs(d - Math.round(d)) > 0.06; })) return null;
  return worded && Math.max(m.lines, n.lines) > 1 && Math.max(part.b[3], part.with.b[3]) > part.style.z * 2.2 ? "words break into lines otherwise" : worded ? "words drawn otherwise" : `drawn otherwise, ${size}`;
}

// ---- The whole ----
// box: where it differs, was: the same place before, part: the one there, or
// null. Returns [{ part, said: [phrase], words?, was, now, boxes? }]: none only
// where nothing but the smoothing of an edge differs
// told: the parts a line is about already. still: only what is drawn there,
// and never that something stands or measures otherwise
export function reasonsAt({ A: _, B, pixels, fonts, styles, phrases, told = new Set(), still = false }, box, was, part) {
  const here = B.filter((x) => x.with && !x.v && !x.with.v && !told.has(x) && (meet(x.b, box, NEAR) || meet(x.with.b, was, NEAR))), said = [];
  for (const x of here) {
    const a = x.with, inside = meet(x.b, box) || meet(a.b, was);
    // Words of a part that is told by what it holds, as an item is
    if (inside && a.x !== x.x && (a.x || x.x) && fullOf(a) !== fullOf(x)) { said.push({ part: x, said: [], words: [fullOf(a), fullOf(x)], was: a, now: x }); continue; }
    // Beside a part, what is drawn round it
    const own = inside ? [...rare(a.style.m, x.style.m), ...runs(a, x), ...shapes(a, x, styles), ...phrases(a, x)] : phrases(a, x, false).filter((one) => /^shadow/.test(one));
    if (own.length) said.push({ part: x, said: [...new Set(own)].slice(0, 3), was: a, now: x });
  }
  if (said.length) return said.slice(0, 3);
  // The smallest it is in: one that dims the page lies over all the others
  const holds = ([x, y, w, h]) => x <= box[0] + 8 && y <= box[1] + 8 && x + w >= box[0] + box[2] - 8 && y + h >= box[1] + box[3] - 8, area = (x) => x.b[2] * x.b[3];
  let inner = here.filter((x) => holds(x.b)).reduce((least, x) => (!least || area(x) < area(least) ? x : least), null) ?? part ?? B[0];
  // What stood beside it may have moved into it
  const shifted = ({ b, with: { b: a } }) => Math.abs(b[0] - a[0]) >= 1 || Math.abs(b[1] - a[1]) >= 1;
  const touched = B.filter((x) => x.p >= 0 && x.with && (meet(x.b, box) || meet(x.with.b, was) || (shifted(x) && (meet(x.b, box, 2 * NEAR) || meet(x.with.b, was, 2 * NEAR))))).sort((x, y) => area(x) - area(y));
  // One longer or wider from the same corner explains only what is past where it ended
  const past = (x) => { const b = x.b, a = x.with.b; return shifted(x) || box[0] + box[2] + NEAR > a[0] + Math.min(a[2], b[2]) && Math.abs(a[2] - b[2]) >= 1 || box[1] + box[3] + NEAR > a[1] + Math.min(a[3], b[3]) && Math.abs(a[3] - b[3]) >= 1; };
  if (!still) for (const x of new Set([inner, ...touched])) { const stands = x.with && past(x) && placed(B, x); if (stands) return [stands]; }
  // Drawn in another font for want of its own, whatever the change did
  if (!fonts && inner.x) return [{ part: inner, said: ["drawn without its own font on one side"], was: inner.with, now: inner }];
  // The same picture: what differs lies over it
  while (inner.k === "picture" && inner.i && inner.i === inner.with.i) inner = B[inner.p];
  const shown = seen(pixels, box, was, inner);
  return shown ? [{ part: inner, said: [shown], was: null, now: null, boxes: [{ was, now: box }] }] : [];
}

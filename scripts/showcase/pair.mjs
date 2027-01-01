// The picture of a comment: a page before and after beside each other, with
// what changed ringed in blue. And which of the differences are
// the change's own: what differs between two looks at the same version is not.
// Spec: docs/specs/2027-01-01-github-app-design.md
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fontCss } from "../../src/font.mjs";
import { pictureName, pictured } from "./page.mjs";
import { BESIDE, GAP, PAD, SHARP, STACKED, TITLE } from "./sides.mjs";

// The part of the page that changed, with what is round it. Taller than a
// screen: the stretch of it where the most changed
// Near an edge of the page it starts at the edge, or a name there is cut
const LEAST = [720, 420], MOST = [1280, 860], ROUND = 70, EDGE = 120;
export function boxOf(areas, { width, height }) {
  if (!areas.length) return null;
  const weigh = (list) => list.reduce((sum, a) => sum + a.w * a.h, 0);
  let within = areas;
  const span = (list) => { const x = Math.min(...list.map((a) => a.x)), y = Math.min(...list.map((a) => a.y)); return { x, y, w: Math.max(...list.map((a) => a.x + a.w)) - x, h: Math.max(...list.map((a) => a.y + a.h)) - y }; };
  if (span(areas).h > MOST[1]) {
    const from = (a) => areas.filter((b) => b.y >= a.y && b.y < a.y + MOST[1] - ROUND);
    within = areas.map(from).reduce((best, list) => (weigh(list) > weigh(best) ? list : best));
  }
  const all = span(within), side = (at, size, least, most, whole) => {
    const long = Math.min(whole, most, Math.max(least, size + 2 * ROUND)), start = size + ROUND > long ? at - ROUND / 2 : at + size / 2 - long / 2;
    const from = Math.max(0, Math.min(whole - long, start)), end = Math.min(whole, at + size + ROUND / 2);
    // Widened to the edge where it wouldn't be all of it otherwise
    if (from <= EDGE && end <= Math.min(whole, most)) return [0, Math.round(Math.max(long, end))];
    return [Math.round(whole - long - from <= EDGE && at >= whole - long ? whole - long : from), Math.round(long)];
  };
  const [x, w] = side(all.x, all.w, LEAST[0], MOST[0], width), [y, h] = side(all.y, all.h, LEAST[1], MOST[1], height);
  return { x, y, w, h };
}

const area = ([x, y, w, h]) => ({ x, y, w, h });
// A whole new page: its first screen
export const firstScreen = ({ width, height }) => ({ x: 0, y: 0, w: width, h: Math.min(height, MOST[1]) });

// How much of a box the areas lie over, 0 to 1. They never lie over each other
const covered = ([x, y, w, h], areas) => areas.reduce((sum, a) => sum + Math.max(0, Math.min(x + w, a.x + a.w) - Math.max(x, a.x)) * Math.max(0, Math.min(y + h, a.y + a.h) - Math.max(y, a.y)), 0) / Math.max(1, w * h);
// The lines that hold on a second look at both versions: said again, and not
// about a part that differs between two looks at one version (a clock, a
// carousel). A redesigned page with a clock on it is still redesigned, so a
// little of that in a large part is no reason to leave it out
const UNSTEADY = 0.2;
// Nor about the version or commit an app writes on its own pages, which every
// pull request changes: v2.0.1664 → v2.0.1665. A price (1.20) isn't one
const BUILD = /\bv\d+(?:\.\d+)*(?:[-+.]\w+)*|\b\d+\.\d+\.\d+(?:[-+.]\w+)*|\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}\b/gi;
export const onlyBuild = (text) => { const said = /“([^”]*)” → “([^”]*)”$/.exec(text); return !!said && said[1] !== said[2] && said[1].replace(BUILD, "#") === said[2].replace(BUILD, "#"); };
export function steadyLines(lines, again, [before, after]) {
  const said = new Set(again.map((l) => l.text));
  return lines.filter((l) => said.has(l.text) && !onlyBuild(l.text) && !l.before.some((b) => covered(b, before) > UNSTEADY) && !l.after.some((b) => covered(b, after) > UNSTEADY));
}

// The part of each side to show, of one size: { box, was }, was being the top
// of the before's. What was put in above it moved it, so the before is shown
// from where the same part stood: by the last thing above the change that both
// versions have (moves), in the same column. Where a long addition leaves none
// of those in sight, the part shown starts at the addition's own start
export function frameOf(lines, size, moves = []) {
  const after = lines.flatMap((l) => l.after.map(area)), box = boxOf(after.length ? after : lines.flatMap((l) => l.before.map(area)), size);
  if (!box) return null;
  const put = (y, by) => ({ box: { ...box, y }, was: Math.abs(by) < 40 ? y : Math.max(0, y + Math.round(by)) }), ends = box.y + box.h;
  const parents = new Set(moves.map((m) => m.p)), both = moves.filter((m, i) => !parents.has(i) && m.to[3] > 0 && m.to[3] < 300).map(({ from, to }) => ({ x: to[0], w: to[2], y: to[1], end: to[1] + to[3], by: from[1] - to[1] }));
  const first = after.filter((a) => a.y + a.h > box.y && a.y < ends).sort((a, b) => a.y - b.y)[0], beside = first ? both.filter((m) => m.x < first.x + first.w && m.x + m.w > first.x) : [];
  // One alone may be matched with another of its kind: as far as most near it say
  const near = beside.filter((m) => m.end <= first.y + 4).sort((a, b) => b.end - a.end).slice(0, 6), agree = (m) => near.filter((n) => Math.abs(n.by - m.by) < 4).length;
  const above = near.reduce((best, m) => (!best || agree(m) > agree(best) ? m : best), null);
  if (above && above.y >= box.y) return put(box.y, above.by);
  if (above && !beside.some((m) => m.y >= box.y && m.y < ends)) {
    const y = Math.max(0, Math.min(Math.round(above.y - ROUND / 2), size.height - box.h));
    if (after.some((a) => a.y >= y && a.y < y + box.h)) return put(y, above.by);
  }
  const inIt = lines.find((l) => l.before.length && l.after.length && l.after[0][1] >= box.y && l.after[0][1] < ends);
  return put(box.y, inIt ? inIt.before[0][1] - inIt.after[0][1] : 0);
}

// What to ring: on the after where each thing is, on the before where it was
// if it is gone. Not what fills most of the picture, and the largest of several
// in one another alone
const RINGS = 24, FILLS = 0.6;
export function ringsOf(lines, { box, was }) {
  const on = (boxes, top) => {
    const cut = boxes.map(([x, y, w, h]) => { const x0 = Math.max(0, x - box.x), y0 = Math.max(0, y - top), x1 = Math.min(box.w, x - box.x + w), y1 = Math.min(box.h, y - top + h); return [x0, y0, x1 - x0, y1 - y0]; }).filter(([, , w, h]) => w >= 2 && h >= 2 && w * h < FILLS * box.w * box.h);
    const size = ([, , w, h]) => w * h, out = [];
    for (const one of cut.sort((a, b) => size(b) - size(a))) if (!out.some((o) => covered(one, [area(o)]) > 0.9)) out.push(one);
    return out.slice(0, RINGS);
  };
  return { before: on(lines.filter((l) => !l.after.length).flatMap((l) => l.before), was), after: on(lines.flatMap((l) => l.after), box.y) };
}

// room: round a ring. Little, or two of them hide the words between them
const WIDE = 2.4, room = 2;
// sides: [{ name, file, top, rings }], one or two, each cut at box
export async function pairPicture(browser, { sides, box }, file) {
  const stacked = box.w / box.h > WIDE, W = Math.min(stacked || sides.length < 2 ? STACKED : BESIDE, box.w), k = W / box.w;
  const ring = ([x, y, w, h]) => { const x0 = Math.max(4, x * k - room), y0 = Math.max(4, y * k - room), x1 = Math.min(W - 6, (x + w) * k + room), y1 = Math.min(box.h * k - 6, (y + h) * k + room); return `<i style="left:${x0}px;top:${y0}px;width:${x1 - x0}px;height:${y1 - y0}px"></i>`; };
  const shown = await Promise.all(sides.map(async ({ name, file: from, top, rings }) => `<section><h2>${name}</h2><div><img style="top:${-top * k}px;left:${-box.x * k}px" src="data:image/png;base64,${(await readFile(from)).toString("base64")}">${rings.map(ring).join("")}</div></section>`));
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: SHARP });
  try {
    await page.setContent(`<!doctype html><style>${fontCss()}*{margin:0;box-sizing:border-box}body{display:inline-flex;flex-direction:${stacked ? "column" : "row"};gap:${GAP}px;padding:${PAD}px;background:#fffdf7;color:#22252f;font-family:Overpass,sans-serif}h2{font-size:21px;line-height:27px;height:${TITLE}px;font-weight:750;padding-left:2px}div{width:${W}px;height:${box.h * k}px;overflow:hidden;border-radius:12px;background:#fff;position:relative}div::after{content:"";position:absolute;inset:0;border-radius:12px;box-shadow:inset 0 0 0 1.5px #ddd3ba}img{position:absolute;transform-origin:0 0;transform:scale(${k})}i{position:absolute;z-index:1;border-radius:7px;background:#1b74f514;box-shadow:0 0 0 2.5px #1b74f5,0 0 0 4px #fffffff0}</style>${shown.join("")}`);
    await page.evaluate(() => Promise.all([document.fonts.ready, ...[...document.images].map((i) => i.decode())]));
    await writeFile(file, await page.locator("body").screenshot());
  } finally { await page.close(); }
}

// The picture of each page a comment shows, beside what it was taken from:
// their names, in the comment's order
export async function drawPairs(browser, pages, to) {
  const names = [];
  for (const [i, page] of pictured(pages).entries()) {
    const rings = ringsOf(page.lines, page), files = page.files.map((f) => join(to, f)), after = { name: page.kind === "new" ? "New page" : "After", file: files.at(-1), top: page.box.y, rings: rings.after };
    await pairPicture(browser, { box: page.box, sides: page.kind === "new" ? [after] : [{ name: "Before", file: files[0], top: page.was, rings: rings.before }, after] }, join(to, pictureName(i)));
    names.push(pictureName(i));
  }
  return names;
}

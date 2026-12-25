// What to say of a place that looks different where no part's own words,
// styles or place say why (change-match.mjs): which part it is on, which of
// its corners, and what the two pictures show there. Only what they show: with no more to tell, that it is drawn differently.
// Spec: docs/specs/2026-12-16-named-changes-design.md
const CLEAR = 48, NEAR = 10, LEAST = 3, FURTHEST = 24, ENOUGH = 12;
const at = ({ width }, x, y) => (y * width + x) * 4;
const unlike = (a, p, b, q) => Math.abs(a[p] - b[q]) > CLEAR || Math.abs(a[p + 1] - b[q + 1]) > CLEAR || Math.abs(a[p + 2] - b[q + 2]) > CLEAR;
const inside = ({ width, height }, [x, y, w, h]) => x >= 0 && y >= 0 && x + w <= width && y + h <= height;

// One colour all over
function blank(picture, size, [x0, y0, w, h]) {
  const first = at(size, x0, y0);
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) if (unlike(picture, first, picture, at(size, x, y))) return false;
  return true;
}
// How far what is drawn in a place moved along its line, in whole pixels, or
// null: laid that far on, the two are the same. One or two may be an edge
// drawn softer, and one line of words is much like the next, so neither tells
function slid({ a, b, ...size }, was, now) {
  const off = (dx, most) => {
    let n = 0;
    for (let y = 0; y < now[3]; y++) for (let x = 0; x < now[2]; x++) if (unlike(a, at(size, was[0] + x - dx, was[1] + y), b, at(size, now[0] + x, now[1] + y)) && ++n > most) return n;
    return n;
  };
  const still = off(0, Infinity);
  // Too little, or too narrow a place, to tell
  if (still < ENOUGH) return null;
  for (let by = LEAST; by <= Math.min(FURTHEST, now[2] / 2); by++) for (const [dx, way] of [[by, "right"], [-by, "left"]]) {
    if (!inside(size, [was[0] - dx, was[1], was[2], was[3]])) continue;
    if (off(dx, still / 10) <= still / 10) return `${by} px ${way}`;
  }
  return null;
}

// boxes: [{ was, now }], the places on both pages, in whole pixels
// → "came", "went", the way it slid, or null
export function shownIn(pixels, boxes) {
  if (!pixels || boxes.some(({ was, now }) => !inside(pixels, was) || !inside(pixels, now))) return null;
  const empty = (picture, side) => boxes.every((box) => blank(picture, pixels, box[side])), was = empty(pixels.a, "was"), now = empty(pixels.b, "now");
  // Both of one colour: that is what differs
  if (was !== now) return was ? "came" : "went";
  if (was) return null;
  const ways = new Set(boxes.map((box) => slid(pixels, box.was, box.now)));
  return ways.size === 1 ? [...ways][0] : null;
}

// ---- Corners ----
// Which corner of a part a place is on, or null
function cornerOf([x, y, w, h], [px, py, pw, ph], round) {
  const room = NEAR + round;
  if (Math.min(pw, ph) < 2 * room) return null;
  const side = (from, size, start, long) => (from >= start - NEAR && from + size <= start + room ? 0 : from >= start + long - room && from + size <= start + long + NEAR ? 1 : null);
  const across = side(x, w, px, pw), down = side(y, h, py, ph);
  return across === null || down === null ? null : `${down ? "bottom" : "top"} ${across ? "right" : "left"}`;
}
function cornersSaid(corners) {
  const all = [...new Set(corners)];
  if (all.length === 1) return `${all[0]} corner`;
  if (all.length === 2) for (const side of ["left", "right", "top", "bottom"]) if (all.every((one) => one.split(" ").includes(side))) return `${side} corners`;
  return "corners";
}
// The part whose corners these places are, and what is said of them. Its own
// edge tells it from what only fills it. parts: those after the change
export function onCorners(parts, places) {
  const found = [];
  for (const part of parts) {
    const { style } = part, was = part.with;
    if (!was || part.p < 0 || !style.r || !(style.b.some(Boolean) || style.g || style.i) || was.b.some((n, i) => Math.abs(n - part.b[i]) > 0.6)) continue;
    const corners = places.map((place) => cornerOf(place, part.b, style.r));
    if (corners.includes(null)) continue;
    const cuts = !!style.v - !!was.style.v;
    found.push({ part, rank: Math.abs(cuts) * 2 + style.b.some(Boolean), said: `${cornersSaid(corners)} ${cuts > 0 ? "no longer covered by what is inside" : cuts < 0 ? "covered by what is inside" : "drawn differently"}` });
  }
  return found.sort((p, q) => q.rank - p.rank || p.part.at - q.part.at)[0] ?? null;
}

// The innermost part that a place is in, but for the page and what covers all
// of it
export function partAt(parts, [x, y, w, h], page) {
  let best = null;
  for (const part of parts) {
    const [px, py, pw, ph] = part.b;
    if (part.p < 0 || !part.with || pw * ph > 0.8 * page[2] * page[3]) continue;
    if (x < px - NEAR || y < py - NEAR || x + w > px + pw + NEAR || y + h > py + ph + NEAR) continue;
    if (!best || pw * ph <= best.b[2] * best.b[3]) best = part;
  }
  return best;
}

// Find visible differences between two equally sized rendered HTML viewports.
// What a change pushed up or down the page is the same as it was, so it is
// told apart from what changed: its pixels are found again a step away
// (docs/specs/2026-12-15-changed-page-comparison-design.md). What went
// sideways counts as changed: that is a line or a row laid out anew.
const COMPARE = { block: 8, channel: 48, pixels: 4, gap: 5, votes: 6, steps: 12 };

// Two RGBA pictures of one size → the rectangles where they differ, in
// pixels, top to bottom. on: the one side ("before", "after") a rectangle is
// on, where it isn't on both; moved: what is there only moved
export function differingAreas(a, b, width, height, opt = COMPARE) {
  const size = { width, height, bw: Math.ceil(width / opt.block), bh: Math.ceil(height / opt.block) };
  const unlike = new Uint8Array(width * height);
  for (let p = 0; p < unlike.length; p++) unlike[p] = differs(a, p, b, p, opt) ? 1 : 0;
  if (!areas(unlike, size, opt).length) return [];
  const steps = stepsBetween(a, b, unlike, size, opt);
  const left = { before: changed(a, b, unlike, steps, size, opt), after: changed(b, a, unlike, steps.map((step) => -step), size, opt) };
  const found = bothSides(areas(left.before, size, opt), areas(left.after, size, opt), a, b, steps, size, opt);
  if (!steps.length) return found;
  // What moved, where each side draws it
  const rest = (picture, mask, on) => areas(unlike.map((is, p) => is && !mask[p]), size, opt, (k) => drawn(picture, k, size, opt)).map((r) => ({ ...r, on, moved: true }));
  return [...found, ...rest(a, left.before, "before"), ...rest(b, left.after, "after")];
}

function differs(a, p, b, q, opt) {
  const i = p * 4, j = q * 4;
  return Math.abs(a[i] - b[j]) > opt.channel || Math.abs(a[i + 1] - b[j + 1]) > opt.channel || Math.abs(a[i + 2] - b[j + 2]) > opt.channel || Math.abs(a[i + 3] - b[j + 3]) > opt.channel;
}
// How many pixels of a block are so
function pixelsIn(k, { width, height, bw }, opt, is) {
  const x0 = (k % bw) * opt.block, y0 = Math.floor(k / bw) * opt.block;
  let count = 0;
  for (let y = y0; y < Math.min(height, y0 + opt.block); y++) for (let x = x0; x < Math.min(width, x0 + opt.block); x++) if (is(y * width + x, x, y)) count++;
  return count;
}
// Whether a block holds something to tell it by, not one plain colour
const drawn = (a, k, size, opt) => pixelsIn(k, size, opt, (p, x, y) => differs(a, p, a, (y - y % opt.block) * size.width + x - x % opt.block, opt)) > 0;

// The steps, down or up, by which enough blocks of the first picture are
// found again in the second, pixel for pixel
function stepsBetween(a, b, unlike, size, opt) {
  const { width, height, bw } = size, n = opt.block, votes = new Map();
  const [pa, pb] = [a, b].map((s) => new Uint32Array(s.buffer, s.byteOffset, width * height));
  const mix = (h, v) => { h = Math.imul(h ^ v, 0x01000193); return h ^ (h >>> 15); };
  for (let bx = 0; (bx + 1) * n <= width; bx++) {
    // A column one block wide, read line by line
    const lines = (s) => Int32Array.from({ length: height }, (_, y) => { let h = 17; for (let x = bx * n; x < (bx + 1) * n; x++) h = mix(h, s[y * width + x]); return h; });
    const patch = (read, y) => { let h = 23; for (let k = 0; k < n; k++) h = mix(h, read[y + k]); return h; };
    const wanted = new Map();
    let mine = null;
    for (let y = 0; y + n <= height; y += n) {
      const k = (y / n) * bw + bx;
      if (pixelsIn(k, size, opt, (p) => unlike[p]) <= opt.pixels || !drawn(a, k, size, opt)) continue;
      const h = patch(mine ??= lines(pa), y);
      (wanted.get(h) ?? wanted.set(h, { from: [], to: [] }).get(h)).from.push(y);
    }
    if (!mine) continue;
    const other = lines(pb);
    for (let y = 0; y + n <= height; y++) wanted.get(patch(other, y))?.to.push(y);
    // One found in many places (a rule, a pattern) says nothing of a step
    for (const { from, to } of wanted.values()) if (from.length <= 4 && to.length <= 4) for (const f of from) for (const t of to) if (t !== f) votes.set(t - f, (votes.get(t - f) ?? 0) + 1);
  }
  return [...votes].filter(([, count]) => count >= opt.votes).sort((p, q) => q[1] - p[1]).slice(0, opt.steps).map(([step]) => step);
}

// The pixels of a that differ from b and that no step accounts for
function changed(a, b, unlike, steps, size, opt) {
  const { width, height, bw, bh } = size, n = opt.block, left = unlike.slice();
  if (!steps.length) return left;
  const inked = Uint8Array.from({ length: bw * bh }, (_, k) => (drawn(a, k, size, opt) ? 1 : 0));
  const still = Uint8Array.from({ length: bw * bh }, (_, k) => (pixelsIn(k, size, opt, (p) => unlike[p]) <= opt.pixels ? 1 : 0));
  // The blocks from one on that touch, or stand beside each other (cross)
  const spread = (group, seen, next, cross = false) => {
    for (let i = 0; i < group.length; i++) for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) {
      const cx = group[i] % bw + x, cy = Math.floor(group[i] / bw) + y, k = cy * bw + cx;
      if ((cross && x && y) || cx < 0 || cy < 0 || cx >= bw || cy >= bh || seen[k] || !next(k)) continue;
      seen[k] = 1;
      group.push(k);
    }
    return group;
  };
  for (const step of steps) {
    const seenAt = (y) => y + step >= 0 && y + step < height;
    // Whether the block stands in b a step away. Over the top of the page
    // there is nothing; past the foot of the view it can't be known (below)
    const known = new Int8Array(bw * bh).fill(-1);
    const found = (k) => {
      if (known[k] < 0) known[k] = pixelsIn(k, size, opt, (p, x, y) => !seenAt(y) || differs(a, p, b, p + step * width, opt)) <= opt.pixels ? 1 : 0;
      return known[k] === 1;
    };
    // What moved: drawn blocks found a step away, enough of them together that
    // it isn't a piece of one letter found in another
    const moves = (k) => inked[k] && !still[k] && found(k), tried = new Uint8Array(bw * bh), region = new Uint8Array(bw * bh), all = [];
    for (let k = 0; k < tried.length; k++) {
      if (tried[k] || !moves(k)) continue;
      tried[k] = 1;
      const group = spread([k], tried, moves), xs = new Set(group.map((g) => g % bw)), ys = new Set(group.map((g) => Math.floor(g / bw)));
      if (group.length >= 4 && Math.max(xs.size, ys.size) >= 3 && Math.min(xs.size, ys.size) >= 2) for (const g of group) { region[g] = 1; all.push(g); }
    }
    if (!all.length) continue;
    // With the ground round it that is the same a step away
    spread(all, region, found, true);
    // What the step takes past the foot of the view went with the last thing
    // drawn over it, if that moved
    const under = new Uint8Array(bw);
    for (let bx = 0; step > 0 && bx < bw; bx++) {
      const foot = Math.floor((height - step) / n) - 1;
      let by = foot;
      while (by > 0 && !inked[by * bw + bx]) by--;
      under[bx] = foot >= 0 && region[(inked[by * bw + bx] ? by : foot) * bw + bx];
    }
    for (let k = 0; k < region.length; k++) {
      // A block beside it may hold the edge of what moved
      const bx = k % bw, by = Math.floor(k / bw);
      let near = 0;
      for (let y = Math.max(0, by - 1); y <= Math.min(bh - 1, by + 1); y++) for (let x = Math.max(0, bx - 1); x <= Math.min(bw - 1, bx + 1); x++) near |= region[y * bw + x];
      pixelsIn(k, size, opt, (p, x, y) => { if (left[p] && (y + step >= height ? under[bx] : near && seenAt(y) && !differs(a, p, b, p + step * width, opt))) left[p] = 0; });
    }
  }
  return left;
}

// The marked pixels as rectangles round each group of them, in the blocks
// that count
function areas(mask, { width, height, bw, bh }, opt, counts = () => true) {
  const count = new Uint32Array(bw * bh);
  for (let y = 0; y < height; y++) for (let x = 0, row = Math.floor(y / opt.block) * bw; x < width; x++) if (mask[y * width + x]) count[row + Math.floor(x / opt.block)]++;
  const hot = (k) => count[k] > opt.pixels && counts(k);
  const seen = new Uint8Array(bw * bh), boxes = [];
  // To the pixel, not the block
  const grow = (box, k) => {
    const x0 = (k % bw) * opt.block, y0 = Math.floor(k / bw) * opt.block;
    for (let y = y0; y < Math.min(height, y0 + opt.block); y++) for (let x = x0; x < Math.min(width, x0 + opt.block); x++) {
      if (!mask[y * width + x]) continue;
      box.x0 = Math.min(box.x0, x); box.x1 = Math.max(box.x1, x + 1); box.y0 = Math.min(box.y0, y); box.y1 = Math.max(box.y1, y + 1);
    }
  };
  for (let k = 0; k < count.length; k++) {
    if (seen[k] || !hot(k)) continue;
    // Neighbouring blocks, up to `gap` apart, are one area
    const box = { x0: width, y0: height, x1: 0, y1: 0 }, queue = [k];
    seen[k] = 1;
    while (queue.length) {
      const c = queue.pop(), cx = c % bw, cy = Math.floor(c / bw);
      grow(box, c);
      for (let dy = -opt.gap; dy <= opt.gap; dy++) for (let dx = -opt.gap; dx <= opt.gap; dx++) {
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= bw || ny >= bh) continue;
        const n = ny * bw + nx;
        if (!seen[n] && hot(n)) { seen[n] = 1; queue.push(n); }
      }
    }
    boxes.push(box);
  }
  // Areas whose rectangles come as near are one area
  const near = (opt.gap - 1) * opt.block;
  for (let merged = true; merged;) {
    merged = false;
    for (let i = 0; i < boxes.length && !merged; i++) for (let j = i + 1; j < boxes.length; j++) {
      const p = boxes[i], q = boxes[j];
      if (p.x0 <= q.x1 + near && q.x0 <= p.x1 + near && p.y0 <= q.y1 + near && q.y0 <= p.y1 + near) {
        boxes[i] = { x0: Math.min(p.x0, q.x0), y0: Math.min(p.y0, q.y0), x1: Math.max(p.x1, q.x1), y1: Math.max(p.y1, q.y1) };
        boxes.splice(j, 1);
        merged = true;
        break;
      }
    }
  }
  return boxes.map((r) => ({ x: r.x0, y: r.y0, w: r.x1 - r.x0, h: r.y1 - r.y0 })).sort(byPlace);
}
const byPlace = (p, q) => p.y - q.y || p.x - q.x;

// Each side's rectangles as one list. One is on both sides where they have
// the same, and where the other has nothing drawn there: what came, or went,
// left a gap. Not where the other has it a step away: it changed and moved
function bothSides(before, after, a, b, steps, size, opt) {
  const same = (p, q) => p.x === q.x && p.y === q.y && p.w === q.w && p.h === q.h;
  const meets = (p, q) => p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h;
  const holds = (p, q) => p.x <= q.x && p.y <= q.y && p.x + p.w >= q.x + q.w && p.y + p.h >= q.y + q.h;
  const empty = (picture, r) => {
    for (let by = Math.floor(r.y / opt.block); by * opt.block < r.y + r.h; by++) for (let bx = Math.floor(r.x / opt.block); bx * opt.block < r.x + r.w; bx++) if (drawn(picture, by * size.bw + bx, size, opt)) return false;
    return true;
  };
  const both = (r, others, picture, way) => others.some((o) => same(o, r))
    || (empty(picture, r) && others.every((o) => (!meets(o, r) || holds(r, o)) && !steps.some((step) => !meets(o, r) && meets(o, { ...r, y: r.y + step * way }))));
  const shared = before.filter((r) => both(r, after, b, 1));
  shared.push(...after.filter((r) => !shared.some((o) => holds(o, r)) && both(r, before, a, -1)));
  const alone = (list, on) => list.filter((r) => !shared.some((o) => holds(o, r))).map((r) => ({ ...r, on }));
  return [...shared, ...alone(before, "before"), ...alone(after, "after")].sort(byPlace);
}

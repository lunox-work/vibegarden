// Find visible differences between two equally sized rendered HTML viewports.
import { wholePixels } from "./change-shot.mjs";

const COMPARE = { block: 8, channel: 48, pixels: 4, gap: 5 };
// Two RGBA pictures of one size → the rectangles where they differ, in
// pixels, top to bottom
export function differingAreas(a, b, width, height, opt = COMPARE) {
  const bw = Math.ceil(width / opt.block), bh = Math.ceil(height / opt.block);
  const count = new Uint32Array(bw * bh), p = wholePixels(a), q = wholePixels(b);
  for (let y = 0; y < height; y++) {
    const row = y * width * 4, by = Math.floor(y / opt.block) * bw;
    if (p.bytes.compare(q.bytes, row, row + width * 4, row, row + width * 4) === 0) continue;
    for (let x = 0; x < width; x++) {
      const i = row + x * 4;
      if (p.words[i >> 2] === q.words[i >> 2]) continue;
      const d = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2]), Math.abs(a[i + 3] - b[i + 3]));
      if (d > opt.channel) count[by + Math.floor(x / opt.block)]++;
    }
  }
  const hot = (k) => count[k] > opt.pixels;
  const seen = new Uint8Array(bw * bh), boxes = [];
  for (let k = 0; k < count.length; k++) {
    if (seen[k] || !hot(k)) continue;
    // Neighbouring blocks, up to `gap` apart, are one area
    const box = { x0: k % bw, y0: Math.floor(k / bw), x1: k % bw, y1: Math.floor(k / bw) };
    const queue = [k];
    seen[k] = 1;
    while (queue.length) {
      const c = queue.pop(), cx = c % bw, cy = Math.floor(c / bw);
      box.x0 = Math.min(box.x0, cx); box.x1 = Math.max(box.x1, cx); box.y0 = Math.min(box.y0, cy); box.y1 = Math.max(box.y1, cy);
      for (let dy = -opt.gap; dy <= opt.gap; dy++) for (let dx = -opt.gap; dx <= opt.gap; dx++) {
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= bw || ny >= bh) continue;
        const n = ny * bw + nx;
        if (!seen[n] && hot(n)) { seen[n] = 1; queue.push(n); }
      }
    }
    boxes.push(box);
  }
  // Areas whose rectangles overlap are one area
  for (let merged = true; merged;) {
    merged = false;
    for (let i = 0; i < boxes.length && !merged; i++) for (let j = i + 1; j < boxes.length; j++) {
      const p = boxes[i], q = boxes[j];
      if (p.x0 <= q.x1 + opt.gap && q.x0 <= p.x1 + opt.gap && p.y0 <= q.y1 + opt.gap && q.y0 <= p.y1 + opt.gap) {
        boxes[i] = { x0: Math.min(p.x0, q.x0), y0: Math.min(p.y0, q.y0), x1: Math.max(p.x1, q.x1), y1: Math.max(p.y1, q.y1) };
        boxes.splice(j, 1);
        merged = true;
        break;
      }
    }
  }
  return boxes
    .map((r) => ({ x: r.x0 * opt.block, y: r.y0 * opt.block, w: Math.min(width, (r.x1 + 1) * opt.block) - r.x0 * opt.block, h: Math.min(height, (r.y1 + 1) * opt.block) - r.y0 * opt.block }))
    .sort((p, q) => p.y - q.y || p.x - q.x);
}

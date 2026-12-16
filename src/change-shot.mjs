// A picture of a frozen page as its pixels, read here: through a canvas in
// the browser each one crosses to it and back as text. Only what the
// browser's own screenshots are: 8 bits a channel, RGB or RGBA, no interlace.
import { inflateSync } from "node:zlib";

export function pixelsOf(png) {
  let width = 0, height = 0, bytes = 0;
  const data = [];
  for (let at = 8; at < png.length;) {
    const size = png.readUInt32BE(at), type = png.toString("latin1", at + 4, at + 8), chunk = png.subarray(at + 8, at + 8 + size);
    if (type === "IHDR") {
      [width, height, bytes] = [chunk.readUInt32BE(0), chunk.readUInt32BE(4), { 2: 3, 6: 4 }[chunk[9]]];
      if (chunk[8] !== 8 || chunk[12] || !bytes) throw new Error("Not a picture this reads.");
    } else if (type === "IDAT") data.push(chunk);
    at += size + 12;
  }
  const raw = inflateSync(Buffer.concat(data)), row = width * bytes, lines = new Uint8Array(row * height), out = new Uint8Array(width * height * 4).fill(255);
  // Each line says how it was told from the one over it and the pixel before
  for (let y = 0; y < height; y++) {
    const from = y * (row + 1) + 1, to = y * row, filter = raw[from - 1];
    for (let x = 0; x < row; x++) {
      const left = x >= bytes ? lines[to + x - bytes] : 0, up = y ? lines[to + x - row] : 0;
      let guess = 0;
      if (filter === 1) guess = left;
      else if (filter === 2) guess = up;
      else if (filter === 3) guess = (left + up) >> 1;
      else if (filter === 4) {
        const corner = x >= bytes && y ? lines[to + x - row - bytes] : 0, sum = left + up - corner;
        const l = Math.abs(sum - left), u = Math.abs(sum - up), c = Math.abs(sum - corner);
        guess = l <= u && l <= c ? left : u <= c ? up : corner;
      }
      lines[to + x] = raw[from + x] + guess;
    }
  }
  for (let i = 0, o = 0; i < lines.length; i += bytes, o += 4) {
    out[o] = lines[i];
    out[o + 1] = lines[i + 1];
    out[o + 2] = lines[i + 2];
    if (bytes === 4) out[o + 3] = lines[i + 3];
  }
  return out;
}

// What was taken once, kept while it fits, the ones asked for longest ago
// let go first. good(value): whether it may be given again. Nothing (null)
// and what failed aren't kept
export function createKept(take, { room = 64e6, size = (value) => value.length, good = () => true } = {}) {
  const kept = new Map();
  let held = 0;
  const drop = (name) => { held -= kept.get(name)?.size ?? 0; kept.delete(name); };
  return async (name, ...args) => {
    let one = kept.get(name);
    if (one && (!one.value || good(one.value))) { kept.delete(name); kept.set(name, one); return one.coming; }
    if (one) drop(name);
    one = { size: 0, value: null, coming: take(name, ...args) };
    kept.set(name, one);
    try {
      const value = one.value = await one.coming;
      if (kept.get(name) !== one) return value;
      if (!value) { drop(name); return value; }
      held += one.size = size(value);
      for (const [old, { value: there }] of [...kept]) { if (held <= room) break; if (old !== name && there) drop(old); }
      return value;
    } catch (error) { if (kept.get(name) === one) drop(name); throw error; }
  };
}

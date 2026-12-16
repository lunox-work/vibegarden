// The browser's pictures read as pixels, and kept while they fit
import assert from "node:assert/strict";
import { test } from "node:test";
import { deflateSync } from "node:zlib";
import { createKept, pixelsOf } from "../src/change-shot.mjs";

// One line for each way a line is told (PNG's filters 0 to 4)
function png(width, rows, bytes) {
  const chunk = (type, data) => { const head = Buffer.alloc(8); head.writeUInt32BE(data.length); head.write(type, 4, "latin1"); return Buffer.concat([head, data, Buffer.alloc(4)]); };
  const size = Buffer.alloc(13);
  size.writeUInt32BE(width); size.writeUInt32BE(rows.length, 4); size[8] = 8; size[9] = bytes === 4 ? 6 : 2;
  const paeth = (a, b, c) => { const p = a + b - c, [l, u, o] = [a, b, c].map((v) => Math.abs(p - v)); return l <= u && l <= o ? a : u <= o ? b : c; };
  const lines = rows.map((row, y) => Buffer.from([y % 5, ...row.map((v, x) => {
    const a = row[x - bytes] ?? 0, b = rows[y - 1]?.[x] ?? 0, c = x >= bytes ? rows[y - 1]?.[x - bytes] ?? 0 : 0;
    return (v - [0, a, b, (a + b) >> 1, paeth(a, b, c)][y % 5]) & 255;
  })]));
  const data = deflateSync(Buffer.concat(lines));
  return Buffer.concat([Buffer.alloc(8), chunk("IHDR", size), chunk("IDAT", data.subarray(0, 5)), chunk("IDAT", data.subarray(5)), chunk("IEND", Buffer.alloc(0))]);
}

test("a picture reads as its pixels, however each line was told, with and without alpha", () => {
  for (const bytes of [3, 4]) {
    const rows = Array.from({ length: 10 }, (_, y) => Array.from({ length: 7 * bytes }, (_, x) => (x * 37 + y * y * 91 + x * y * 13) % 256));
    const expected = rows.flatMap((row) => Array.from({ length: 7 }, (_, i) => [...row.slice(i * bytes, i * bytes + 3), bytes === 4 ? row[i * bytes + 3] : 255]).flat());
    assert.deepEqual([...pixelsOf(png(7, rows, bytes))], expected);
  }
});

test("a picture is taken once while it fits, again once let go, and one that failed isn't kept", async () => {
  const taken = [];
  const shots = createKept(async (name) => { taken.push(name); if (name === "bad" && taken.length < 3) throw new Error("No"); return name === "gone" ? null : Buffer.alloc(40); }, { room: 100 });
  await Promise.all([shots("a"), shots("a")]);
  await assert.rejects(shots("bad"));
  await shots("bad");
  assert.deepEqual(taken, ["a", "bad", "bad"]);
  await shots("a");
  await shots("c"); // "bad" was asked for longest ago
  await shots("a");
  assert.equal(taken.length, 4);
  await shots("bad");
  assert.equal(taken.length, 5);
  assert.equal(await shots("gone"), null);
  await shots("gone");
  assert.equal(taken.length, 7);
});

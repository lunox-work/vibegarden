// Where two pictures of a page differ, and what only moved told apart from it
import assert from "node:assert/strict";
import { test } from "node:test";
import { differingAreas } from "../src/change-regions.mjs";

const W = 320, H = 240;
// A white page with things drawn on it: a plain block of one colour, or a
// "text" whose pixels are its own by its seed
function picture(...things) {
  const out = new Uint8Array(W * H * 4).fill(255);
  for (const { x, y, w, h, colour, seed } of things) for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    if (y + j >= H) continue;
    const ink = colour ?? ((Math.imul((j * w + i + 1) * 31 + seed * 7919, 0x9e3779b1) >>> 28) < 8 ? [20, 20, 40] : [255, 255, 255]);
    out.set(ink, ((y + j) * W + x + i) * 4);
  }
  return out;
}
const text = (seed, x, y, w = 80, h = 16) => ({ seed, x, y, w, h });
const areas = (a, b) => differingAreas(picture(...a), picture(...b), W, H);
const changes = (a, b) => areas(a, b).filter((r) => !r.moved);
// Within a few pixels: a text's own edge may be white
const about = (r, { x, y, w, h }) => assert.ok([r.x - x, r.y - y, r.x + r.w - x - w, r.y + r.h - y - h].every((d) => Math.abs(d) <= 3), JSON.stringify(r));

test("two pictures that are the same have no areas, and a change in place is on both sides, to the pixel", () => {
  const still = text(1, 20, 20);
  assert.deepEqual(areas([still], [still]), []);
  const button = { x: 101, y: 83, w: 50, h: 21 };
  assert.deepEqual(areas([still, { ...button, colour: [30, 90, 230] }], [still, { ...button, colour: [20, 160, 70] }]), [button]);
});

test("what came in is outlined, and not what it pushed down, in view or out of it", () => {
  const rows = (by) => [text(1, 20, 20 + by), text(2, 20, 100 + by), text(3, 20, 210 + by)];
  const banner = { x: 0, y: 0, w: W, h: 48, colour: [30, 27, 75] };
  const found = areas(rows(0), [banner, ...rows(48)]);
  assert.deepEqual(found.filter((r) => !r.moved), [{ x: 0, y: 0, w: W, h: 48, on: "after" }]);
  assert.ok(found.some((r) => r.moved), "what moved is still told");
  // And the other way round: taken out, the rest comes up
  assert.deepEqual(changes([banner, ...rows(48)], rows(0)), [{ x: 0, y: 0, w: W, h: 48, on: "before" }]);
});

test("a change on something that moved is outlined where each side has it", () => {
  const banner = { x: 0, y: 0, w: W, h: 48, colour: [30, 27, 75] }, button = { x: 200, y: 60, w: 64, h: 24 };
  const found = changes([text(1, 20, 20), text(2, 20, 110), { ...button, colour: [30, 90, 230] }], [banner, text(1, 20, 68), text(2, 20, 158), { ...button, y: 108, colour: [20, 160, 70] }]);
  assert.equal(found.length, 3);
  about(found.find((r) => r.on === "before"), button);
  about(found.find((r) => r.on === "after" && r.y > 48), { ...button, y: 108 });
});

test("what is gone leaves its gap outlined on the other side", () => {
  const found = changes([text(1, 20, 20), text(4, 180, 100), text(2, 20, 160)], [text(1, 20, 20), text(2, 20, 156)]);
  assert.equal(found.length, 1);
  assert.equal(found[0].on, undefined);
  about(found[0], { x: 180, y: 100, w: 80, h: 16 });
});

test("where things only moved, every area says so, on the side it is on", () => {
  const found = areas([text(1, 20, 20), text(2, 20, 80)], [text(1, 20, 20), text(2, 20, 120)]);
  assert.deepEqual(found.map((r) => [r.on, r.moved]), [["before", true], ["after", true]]);
  about(found[0], { x: 20, y: 80, w: 80, h: 16 });
  about(found[1], { x: 20, y: 120, w: 80, h: 16 });
});

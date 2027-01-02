// Where the two sides stand in a picture pair.mjs drew, so that the app can
// lay one over the other. No imports: a browser reads it too
export const PAD = 20, GAP = 24, TITLE = 36, SHARP = 1.5, BESIDE = 720, STACKED = 1100;
// The one side of a new page's picture, in the picture's own pixels
export const sideOf = (width, height) => ({ x: PAD * SHARP, y: (PAD + TITLE) * SHARP, w: width - 2 * PAD * SHARP, h: height - (2 * PAD + TITLE) * SHARP });
// [{ x, y, w, h }, …] in the picture's own pixels, before and then after; null
// where it isn't a picture of two
export function sidesOf(width, height) {
  const [w, h] = [width / SHARP - 2 * PAD, height / SHARP - 2 * PAD], beside = w > STACKED, side = beside ? [(w - GAP) / 2, h - TITLE] : [w, (h - GAP) / 2 - TITLE];
  if (side.some((s) => s < 40)) return null;
  return [0, 1].map((i) => ({ x: PAD + (beside ? i * (side[0] + GAP) : 0), y: PAD + TITLE + (beside ? 0 : i * (side[1] + TITLE + GAP)), w: side[0], h: side[1] })).map((s) => Object.fromEntries(Object.entries(s).map(([key, n]) => [key, n * SHARP])));
}

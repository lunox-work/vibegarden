// One picture turning into the other, drawn as the viewer's Morph draws it
// (src/viewer/compare.js), on the part of the page that changed, for the page
// of a showcase.
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";

// The viewer's own drawing, from its tiles to its canvas, with the two helpers
// it uses of core.js
export function drawing() {
  const code = readFileSync(new URL("../../src/viewer/compare.js", import.meta.url), "utf8"), from = code.indexOf("const CMP_REST"), to = code.indexOf("// The outlines go along");
  if (from < 0 || to < from) throw new Error("compare.js no longer has Morph's drawing where scripts/showcase/morph.mjs looks for it");
  return `const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), el = (tag) => document.createElement(tag);\n${code.slice(from, to)}`;
}
// Two pictures and where each part went, ready for cmpDraw
export const SCENE = `async function sceneOf([before, after], moves) {
  const pictures = await Promise.all([before, after].map(async (src) => { const image = new Image(); image.src = src; await image.decode(); return image; }));
  const pixels = pictures.map((image) => { const c = Object.assign(el("canvas"), { width: image.naturalWidth, height: image.naturalHeight }), ctx = c.getContext("2d", { willReadFrequently: true }); ctx.drawImage(image, 0, 0); return ctx.getImageData(0, 0, c.width, c.height); });
  const root = cmpTiles(moves), colour = (tile) => { for (const kid of tile.kids) { kid.ground = [cmpGround(pixels[0], kid.from), cmpGround(pixels[1], kid.to)]; if ((kid.fit = cmpFit(pixels, kid))) kid.inside = [cmpGround(pixels[0], cmpInner(kid.from)), cmpGround(pixels[1], cmpInner(kid.to))]; colour(kid); } };
  colour(root);
  return { pictures, layers: cmpLayers(root, pictures), root, foot: pixels.map((p) => cmpGround(p, [4, p.height - 1, 1, 1])) };
}`;

// The moves as they are on the part cut out: those that stay out of sight on
// both pictures go, and what stood in one of them stands in what that stood in
export function movesIn(moves, { x, y, w, h }) {
  const at = new Map(), kept = [], seen = ([a, b, c, d]) => a < x + w && a + c > x && b < y + h && b + d > y;
  moves.forEach(({ from, to, p }, i) => {
    let up = p;
    while (up >= 0 && !at.has(up)) up = moves[up].p;
    if (!seen(from) && !seen(to)) return;
    at.set(i, kept.length);
    kept.push({ from: [from[0] - x, from[1] - y, from[2], from[3]], to: [to[0] - x, to[1] - y, to[2], to[3]], p: up >= 0 ? at.get(up) : -1 });
  });
  return kept;
}

const dataUrl = async (file) => `data:image/png;base64,${(await readFile(file)).toString("base64")}`;
// Both sides of a page cut to its box, as data URLs. Past the foot of the
// shorter one its last row's colour goes on
export async function cut(browser, files, box, { type = "image/png", quality = 0.9 } = {}) {
  const page = await browser.newPage();
  try {
    return await page.evaluate(async ({ sources, box, type, quality }) => Promise.all(sources.map(async (src) => {
      const image = new Image();
      image.src = src;
      await image.decode();
      const c = Object.assign(document.createElement("canvas"), { width: box.w, height: box.h }), ctx = c.getContext("2d");
      ctx.drawImage(image, 4, image.naturalHeight - 1, 1, 1, 0, 0, box.w, box.h);
      ctx.drawImage(image, -box.x, -box.y);
      return c.toDataURL(type, quality);
    })), { sources: await Promise.all(files.map(dataUrl)), box, type, quality });
  } finally { await page.close(); }
}

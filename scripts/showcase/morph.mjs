// One picture turning into the other, drawn as the viewer's Morph draws it
// (src/viewer/compare.js), on the part of the page that changed: for the page
// of a showcase, and as a GIF for a comment.
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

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

// How long each picture stands and how many steps are between them, in seconds
const GIF = { width: 960, rest: 1.5, step: 0.05, steps: 14, bar: 40, most: 10 * 1024 * 1024 };
export async function gif(browser, { pictures, moves }, file) {
  const dir = await mkdtemp(join(tmpdir(), "showcase-gif-")), page = await browser.newPage();
  try {
    await page.setContent("<!doctype html><canvas></canvas>");
    await page.addScriptTag({ content: `${drawing()}\n${SCENE}\nwindow.showcase = { sceneOf, cmpDraw };` });
    const frames = await page.evaluate(async ({ pictures, moves, GIF }) => {
      const scene = await showcase.sceneOf(pictures, moves), whole = document.createElement("canvas"), out = document.createElement("canvas"), ctx = out.getContext("2d");
      const w = scene.pictures[0].naturalWidth, h = scene.pictures[0].naturalHeight, k = Math.min(1, GIF.width / w);
      Object.assign(out, { width: Math.round((w * k) / 2) * 2, height: Math.round((h * k + GIF.bar) / 2) * 2 });
      // Which of the two it is, said over it: a GIF has nothing to press
      const draw = (t) => {
        showcase.cmpDraw(whole, scene, t);
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, out.width, out.height);
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(whole, 0, GIF.bar, out.width, out.height - GIF.bar);
        ctx.fillStyle = "#f3f4ef";
        ctx.fillRect(0, 0, out.width, GIF.bar);
        ctx.font = "600 17px system-ui, sans-serif";
        ctx.textBaseline = "middle";
        let x = 16;
        for (const [word, on] of [["Before", t < 0.5], ["After", t >= 0.5]]) {
          const wide = ctx.measureText(word).width;
          if (on) { ctx.fillStyle = "#2c5e3f"; ctx.beginPath(); ctx.roundRect(x - 9, 7, wide + 18, GIF.bar - 14, 7); ctx.fill(); }
          ctx.fillStyle = on ? "#fff" : "#6b7280";
          ctx.fillText(word, x, GIF.bar / 2 + 1);
          x += wide + 28;
        }
        return out.toDataURL("image/png");
      };
      const ease = (t) => t * t * (3 - 2 * t), way = Array.from({ length: GIF.steps - 1 }, (_, i) => ease((i + 1) / GIF.steps));
      const turn = way.map((t) => ({ src: draw(t), s: GIF.step }));
      return [{ src: draw(0), s: GIF.rest }, ...turn, { src: draw(1), s: GIF.rest }, ...turn.toReversed()];
    }, { pictures, moves, GIF });
    // The same picture forth and back is one file
    const names = new Map(), list = [];
    for (const { src, s } of frames) {
      if (!names.has(src)) { const name = `${String(names.size).padStart(3, "0")}.png`; names.set(src, name); await writeFile(join(dir, name), Buffer.from(src.split(",")[1], "base64")); }
      list.push(`file '${names.get(src)}'\nduration ${s}`);
    }
    await writeFile(join(dir, "list.txt"), `${list.join("\n")}\n`);
    await promisify(execFile)("ffmpeg", ["-y", "-loglevel", "error", "-f", "concat", "-i", join(dir, "list.txt"), "-filter_complex", "[0:v]split[a][b];[a]palettegen=stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle", "-fps_mode", "passthrough", "-loop", "0", file])
      .catch((error) => { throw new Error(error.code === "ENOENT" ? "ffmpeg isn't installed: brew install ffmpeg" : `the GIF wasn't made: ${String(error.stderr).split("\n")[0]}`); });
    const { size } = await stat(file);
    if (size > GIF.most) console.error(`  the GIF is ${(size / 1048576).toFixed(1)} MB: GitHub takes 10 MB at most`);
    return size;
  } finally { await page.close(); await rm(dir, { recursive: true, force: true }); }
}

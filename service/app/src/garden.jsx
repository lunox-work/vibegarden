import { useEffect, useRef } from "react";

// A garden in large pixels, behind what is said: it grows when the page opens,
// then its trees sway and its lights drift. Its sky thins out into whatever is
// behind it. Night where the page is dark, day where it is light. Drawn still
// for whoever asked for less motion, and not at all while nobody can see it
const PIXEL = 3, TURN = 80, GROWS = 1500;
const NIGHT = { sky: ["#14241d", "#1b3a2c", "#265340"], far: ["#1a3b2d", "#2c6249"], near: ["#112a1f", "#1b4331"], ground: ["#0d2018", "#1a3d2c"], trunk: "#8a6248", leaves: ["#3f9a6b", "#52b57e", "#2d7552"], glow: "#8fe0b0", shade: "#1d5439", stars: "#cfe8da", lights: "#f6d97a", flowers: ["#f2c35b", "#e98a7b", "#f4efe2"] };
const DAY = { sky: ["#eef7f1", "#d9eee1", "#c3e3cf"], far: ["#b4dbc2", "#9ccfae"], near: ["#8cc5a0", "#74b58b"], ground: ["#5fa679", "#4c9468"], trunk: "#8f664b", leaves: ["#3c8a58", "#539f5e", "#2d7552"], glow: "#93cf8f", shade: "#23603f", stars: null, lights: "#fffdf2", flowers: ["#f2b632", "#e2705f", "#ffffff"] };
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((n) => (n + 0.5) / 16);
const threshold = (x, y) => BAYER[(y & 3) * 4 + (x & 3)];
// The same garden at every visit
function dice(seed) { let s = seed; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

function plant(W, H, colours) {
  const any = dice(7), back = document.createElement("canvas"), pen = (back.width = W, back.height = H, back.getContext("2d"));
  const dot = (x, y, colour) => { pen.fillStyle = colour; pen.fillRect(x, y, 1, 1); };
  const ridge = (at, high, a, b, c) => (x) => Math.round(H * at - high * H * (Math.sin(x / a + c) * 0.5 + Math.sin(x / b + c * 2.3) * 0.35 + 0.4));
  const far = ridge(0.74, 0.2, 31, 13, 1.1), near = ridge(0.86, 0.12, 23, 9, 4.2), floor = (x) => Math.round(H * 0.93 - Math.sin(x / 17) * 1.2);
  for (let x = 0; x < W; x++) {
    const f = far(x), n = near(x), g = floor(x);
    for (let y = 0; y < H; y++) {
      const t = threshold(x, y);
      if (y >= g) dot(x, y, colours.ground[y - g < 1 || t > 0.9 ? 1 : 0]);
      else if (y >= n) dot(x, y, colours.near[t > (y - n) / (H * 0.1) ? 1 : 0]);
      else if (y >= f) dot(x, y, colours.far[t > (y - f) / (H * 0.16) ? 1 : 0]);
      else { const deep = (y / H) * 1.5; if (deep > t) dot(x, y, colours.sky[Math.min(2, Math.max(0, Math.floor(deep * 1.9 + t - 0.5)))]); }
    }
  }
  const trees = [], flowers = [], stars = [], lights = [];
  for (let x = 6 + any() * 10; x < W - 4; x += 9 + any() * 24) { const tall = H * (0.24 + any() * 0.34); trees.push({ x: Math.round(x), y: floor(Math.round(x)) + 1, tall, leaf: 1.6 + tall * 0.13, hue: Math.floor(any() * 3), phase: any() * 6.3, wait: any() * 0.35 }); }
  for (let x = 2; x < W; x += 3 + any() * 9) flowers.push({ x: Math.round(x), y: floor(Math.round(x)) - 1, colour: colours.flowers[Math.floor(any() * 3)], phase: any() * 6.3 });
  if (colours.stars) for (let i = 0; i < W / 9; i++) stars.push({ x: Math.floor(any() * W), y: Math.floor(any() * H * 0.45), phase: any() * 6.3, large: any() > 0.82 });
  for (let i = 0; i < Math.max(5, W / 22); i++) lights.push({ x: any() * W, y: H * (0.45 + any() * 0.42), phase: any() * 6.3, wide: 4 + any() * 10, pace: 0.3 + any() * 0.5 });
  return { back, trees, flowers, stars, lights };
}
function draw(pen, { back, trees, flowers, stars, lights }, W, H, colours, s, grown) {
  const box = (x, y, w, h, colour) => { pen.fillStyle = colour; pen.fillRect(Math.round(x), Math.round(y), w, h); };
  const ball = (cx, cy, r, colour) => { for (let y = -Math.ceil(r); y <= r; y++) { const half = Math.round(Math.sqrt(Math.max(0, r * r - y * y))); if (half) box(Math.round(cx) - half, Math.round(cy) + y, half * 2, 1, colour); } };
  // A crown has its light from above, in dots
  const crown = (cx, cy, r, colour) => { ball(cx, cy, r, colour); if (r < 2.5) return; const x0 = Math.round(cx), y0 = Math.round(cy); for (let y = -Math.ceil(r); y <= r; y++) for (let x = -Math.ceil(r); x < r; x++) { if (x * x + y * y > (r - 0.8) ** 2) continue; const light = (-x * 0.55 - y) / r, t = threshold(x + 64, y + 64); if (light - 0.15 > t) box(x0 + x, y0 + y, 1, 1, colours.glow); else if (-light - 0.3 > t) box(x0 + x, y0 + y, 1, 1, colours.shade); } };
  const sway = (at, phase) => Math.sin(s * 1.1 + phase) * 0.7 * at + Math.sin(s * 0.37 + phase) * 0.9 * at;
  pen.clearRect(0, 0, W, H);
  pen.drawImage(back, 0, 0);
  for (const { x, y, phase, large } of stars) { const lit = Math.sin(s * 1.7 + phase); if (lit < -0.55) continue; pen.globalAlpha = 0.35 + 0.3 * (lit + 1); box(x, y, 1, 1, colours.stars); if (large && lit > 0.4) { box(x - 1, y, 3, 1, colours.stars); box(x, y - 1, 1, 3, colours.stars); } }
  pen.globalAlpha = 1;
  for (const { x, y, tall, leaf, hue, phase, wait } of trees) {
    const g = Math.min(1, Math.max(0, (grown - wait) / (1 - wait))), up = 1 - (1 - g) ** 3, high = tall * up, full = leaf * Math.min(1, Math.max(0, (g - 0.35) / 0.5));
    for (let i = 0; i < high; i++) box(x + sway(i / tall, phase), y - i, tall > H * 0.4 && i < high * 0.5 ? 2 : 1, 1, colours.trunk);
    const tip = (part, side) => { const lean = sway(part, phase), reach = side * leaf * 1.7; for (let i = 0; i < Math.abs(reach) * up; i++) box(x + lean + Math.sign(side) * i, y - high * part * 0.8 - i * 0.5, 1, 1, colours.trunk); return [x + lean + reach * up, y - high * part * 0.8 - Math.abs(reach) * 0.5 * up]; };
    const [lx, ly] = tip(0.68, -1), [rx, ry] = tip(0.8, 0.9);
    crown(lx, ly, full * 0.85, colours.leaves[hue]); crown(rx, ry, full * 0.7, colours.leaves[(hue + 1) % 3]); crown(x + sway(1, phase), y - high, full, colours.leaves[(hue + 2) % 3]);
  }
  if (grown > 0.6) for (const { x, y, colour, phase } of flowers) { box(x, y, 1, 2, colours.leaves[1]); box(x + Math.round(Math.sin(s * 1.3 + phase) * 0.6), y - 1, 1, 1, colour); }
  for (const { x, y, phase, wide, pace } of lights) { const lit = Math.sin(s * pace * 2.4 + phase); if (lit < -0.2) continue; pen.globalAlpha = Math.min(1, (lit + 0.2) * 1.3) * Math.min(1, grown * 1.5); box(x + Math.sin(s * pace + phase) * wide, y + Math.sin(s * pace * 1.7 + phase) * 4, 1, 1, colours.lights); }
  pen.globalAlpha = 1;
}

export function Garden() {
  const canvas = useRef(null);
  useEffect(() => {
    const on = canvas.current, pen = on.getContext("2d"), dark = matchMedia("(prefers-color-scheme: dark)"), still = matchMedia("(prefers-reduced-motion: reduce)");
    let W = 0, H = 0, garden, colours, frame = 0, drawn = -TURN, seen = true;
    const began = performance.now();
    const show = (now) => draw(pen, garden, W, H, colours, still.matches ? 2 : now / 1000, still.matches ? 1 : Math.min(1, (now - began) / GROWS));
    const turn = (now) => { frame = 0; if (now - drawn >= TURN) { drawn = now; show(now); } go(); };
    const go = () => { if (!frame && garden && seen && !document.hidden && !still.matches) frame = requestAnimationFrame(turn); };
    const lay = () => {
      const { width, height } = on.getBoundingClientRect();
      if (!width || !height) return;
      W = on.width = Math.ceil(width / PIXEL); H = on.height = Math.ceil(height / PIXEL);
      colours = dark.matches ? NIGHT : DAY; garden = plant(W, H, colours);
      show(performance.now()); go();
    };
    const size = new ResizeObserver(lay), sight = new IntersectionObserver(([e]) => { seen = e.isIntersecting; go(); });
    size.observe(on); sight.observe(on);
    dark.addEventListener("change", lay); still.addEventListener("change", lay); document.addEventListener("visibilitychange", go);
    return () => { cancelAnimationFrame(frame); size.disconnect(); sight.disconnect(); dark.removeEventListener("change", lay); still.removeEventListener("change", lay); document.removeEventListener("visibilitychange", go); };
  }, []);
  return <canvas ref={canvas} className="garden" aria-hidden="true" />;
}

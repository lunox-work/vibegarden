import { useEffect, useRef } from "react";

// A garden in large pixels, behind what is said. It grows the first time it is
// seen, and is simply there after that. Wind crosses it from the left: each
// tree is a spring that leans and settles, and lets go of a leaf or two. Night
// where the page is dark, day where it is light. Drawn still for whoever asked
// for less motion, and not at all while nobody can see it
const PIXEL = 3, TURN = 1000 / 24, GROWS = 2.1;
const NIGHT = { sky: ["#14241d", "#1b3a2c", "#265340"], far: ["#1a3b2d", "#2c6249"], near: ["#112a1f", "#1b4331"], ground: ["#0d2018", "#1a3d2c"], grass: ["#25573e", "#3f9a6b"], trunk: "#8a6248", leaves: ["#3f9a6b", "#52b57e", "#2d7552"], glow: "#8fe0b0", shade: "#1d5439", cloud: "#2b5a47", moon: ["#f1ecd2", "#cfd6bd"], stars: "#cfe8da", lights: "#f6d97a", flowers: ["#f2c35b", "#e98a7b", "#f4efe2"] };
const DAY = { sky: ["#eef7f1", "#d9eee1", "#c3e3cf"], far: ["#b4dbc2", "#9ccfae"], near: ["#8cc5a0", "#74b58b"], ground: ["#5fa679", "#4c9468"], grass: ["#4c9468", "#3c8a58"], trunk: "#8f664b", leaves: ["#3c8a58", "#539f5e", "#2d7552"], glow: "#93cf8f", shade: "#23603f", cloud: "#ffffff", moon: null, stars: null, lights: "#fffdf2", flowers: ["#f2b632", "#e2705f", "#ffffff"] };
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((n) => (n + 0.5) / 16);
const threshold = (x, y) => BAYER[(y & 3) * 4 + (x & 3)], within = (n) => Math.min(1, Math.max(0, n));
// Past its end a little, and back
const spring = (n) => 1 + 2.3 * (n - 1) ** 3 + 1.3 * (n - 1) ** 2;
// The same garden at every visit
function dice(seed) { let s = seed; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
const sheet = (w, h) => { const on = document.createElement("canvas"); on.width = w; on.height = h; return [on, on.getContext("2d")]; };

// Round things, each drawn once for its size and colour: lit from above, in dots
function rounds(colours) {
  const made = new Map();
  return (r, colour, glow = colours.glow, shade = colours.shade) => {
    const size = Math.round(r * 2) / 2, key = size + colour;
    if (!made.has(key)) {
      const half = Math.ceil(size), [on, pen] = sheet(half * 2 + 1, half * 2 + 1);
      for (let y = -half; y <= half; y++) for (let x = -half; x <= half; x++) {
        if ((x + 0.5) ** 2 + y * y > size * size) continue;
        const light = (-x * 0.55 - y) / size, t = threshold(x + 64, y + 64), edge = (x + 0.5) ** 2 + y * y > (size - 0.8) ** 2;
        pen.fillStyle = size < 2.5 || edge ? colour : light - 0.15 > t ? glow : -light - 0.3 > t ? shade : colour;
        pen.fillRect(x + half, y + half, 1, 1);
      }
      made.set(key, [on, half]);
    }
    return made.get(key);
  };
}

function plant(W, H, colours) {
  const any = dice(7), [sky, above] = sheet(W, H), [land, below] = sheet(W, H);
  const ridge = (at, high, a, b, c) => (x) => Math.round(H * at - high * H * (Math.sin(x / a + c) * 0.5 + Math.sin(x / b + c * 2.3) * 0.35 + 0.4));
  const far = ridge(0.74, 0.2, 31, 13, 1.1), near = ridge(0.86, 0.12, 23, 9, 4.2), floor = (x) => Math.round(H * 0.93 - Math.sin(x / 17) * 1.2);
  for (let x = 0; x < W; x++) for (let y = 0, f = far(x), n = near(x), g = floor(x); y < H; y++) {
    const t = threshold(x, y), deep = (y / H) * 1.5, pen = y < Math.min(f, n, g) ? above : below;
    if (pen === above && deep <= t) continue;
    pen.fillStyle = y >= g ? colours.ground[y - g < 1 || t > 0.9 ? 1 : 0] : y >= n ? colours.near[t > (y - n) / (H * 0.1) ? 1 : 0] : y >= f ? colours.far[t > (y - f) / (H * 0.16) ? 1 : 0] : colours.sky[Math.min(2, Math.max(0, Math.floor(deep * 1.9 + t - 0.5)))];
    pen.fillRect(x, y, 1, 1);
  }
  const trees = [], grass = [], flowers = [], stars = [], lights = [], clouds = [];
  for (let x = 6 + any() * 10; x < W - 4; x += 9 + any() * 24) { const tall = H * (0.24 + any() * 0.34), at = Math.round(x); trees.push({ x: at, y: floor(at) + 1, tall, leaf: 1.6 + tall * 0.13, hue: Math.floor(any() * 3), phase: any() * 6.3, wait: (x / W) * 0.34 + any() * 0.14, lean: 0, speed: 0 }); }
  for (let x = 1; x < W; x += 1 + any() * 4) { const at = Math.round(x); grass.push({ x: at, y: floor(at), tall: any() > 0.7 ? 3 : 2, colour: colours.grass[any() > 0.6 ? 1 : 0], phase: any() * 6.3 }); }
  for (let x = 2; x < W; x += 3 + any() * 9) { const at = Math.round(x); flowers.push({ x: at, y: floor(at) - 1, colour: colours.flowers[Math.floor(any() * 3)], phase: any() * 6.3, wait: 0.55 + any() * 0.4 }); }
  if (colours.stars) for (let i = 0; i < W / 9; i++) stars.push({ x: Math.floor(any() * W), y: Math.floor(any() * H * 0.45), phase: any() * 6.3, large: any() > 0.82 });
  for (let i = 0; i < Math.max(5, W / 22); i++) lights.push({ x: any() * W, y: H * (0.45 + any() * 0.42), phase: any() * 6.3, wide: 5 + any() * 11, pace: 0.25 + any() * 0.35, dx: 0, dy: 0 });
  for (let i = 0; i < Math.max(2, W / 130); i++) {
    const w = Math.round(22 + any() * 26), h = Math.round(5 + any() * 4), [on, pen] = sheet(w, h), humps = Array.from({ length: 4 }, () => [any() * w, h * (0.5 + any() * 0.5)]);
    pen.fillStyle = colours.cloud;
    for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) { const full = Math.max(...humps.map(([hx, hr]) => 1 - Math.hypot((x - hx) / (hr * 1.9), (y - h) / hr))); if (full * 1.3 * Math.sin((x / w) * Math.PI) > threshold(x, y)) pen.fillRect(x, y, 1, 1); }
    clouds.push({ on, x: any() * W, y: H * (0.12 + any() * 0.26), pace: 1.2 + any() * 1.6, w });
  }
  return { sky, land, floor, trees, grass, flowers, stars, lights, clouds, round: rounds(colours), gusts: [], flying: [], rising: [], star: null, next: 2.6, shoots: 7 };
}

// A moment later. s: seconds, dt: since the last one, at: the pointer, or null
function move(g, W, H, colours, s, dt, at) {
  const some = Math.random;
  if (s > g.next) { g.gusts.push({ at: -30, pace: 70 + some() * 40, strong: 0.7 + some() * 0.6 }); g.next = s + 7 + some() * 6; }
  for (const gust of g.gusts) gust.at += gust.pace * dt;
  g.gusts = g.gusts.filter((gust) => gust.at < W + 70);
  for (const tree of g.trees) {
    const wind = windAt(g, tree.x, s, tree.phase), near = at ? Math.max(0, 1 - Math.hypot(tree.x - at.x, (tree.y - tree.tall * 0.7 - at.y) * 0.7) / 26) : 0;
    const to = wind + near * 1.5 * (tree.x < at?.x ? -1 : 1);
    tree.speed += ((to - tree.lean) * 34 - tree.speed * 4.6) * dt; tree.lean += tree.speed * dt;
    for (const gust of g.gusts) if (Math.abs(gust.at - tree.x) < gust.pace * dt * 0.6 && some() < 0.55 && g.flying.length < 40) g.flying.push({ x: tree.x + (some() - 0.3) * tree.leaf * 2, y: tree.y - tree.tall * (0.7 + some() * 0.3), vx: gust.pace * (0.22 + some() * 0.2), vy: -4 - some() * 5, phase: some() * 6.3, colour: colours.leaves[Math.floor(some() * 3)], rest: 0 });
  }
  for (const leaf of g.flying) {
    if (leaf.y >= g.floor(Math.round(leaf.x)) - 1) { leaf.rest += dt; continue; }
    leaf.vx += (6 - leaf.vx) * 0.7 * dt; leaf.vy += (7 - leaf.vy) * 1.1 * dt;
    leaf.x += (leaf.vx + Math.sin(s * 5 + leaf.phase) * 5) * dt; leaf.y += (leaf.vy + Math.cos(s * 5 + leaf.phase) * 4) * dt;
  }
  g.flying = g.flying.filter((leaf) => leaf.rest < 1.4 && leaf.x < W + 4);
  for (const mote of g.rising) { mote.age += dt; mote.vy *= 1 - 0.55 * dt; mote.y += mote.vy * dt; mote.x += Math.sin(s * 2.2 + mote.phase) * 7 * dt; }
  g.rising = g.rising.filter((mote) => mote.age < mote.life);
  // Lights are drawn to the pointer, and go back to their own ways
  for (const light of g.lights) { const dx = at ? at.x - light.x : 0, dy = at ? at.y - light.y : 0, pull = at && Math.hypot(dx, dy) < 46 ? 0.55 : 0; light.dx += (dx * pull - light.dx) * 1.6 * dt; light.dy += (dy * pull - light.dy) * 1.6 * dt; }
  for (const cloud of g.clouds) { cloud.x += cloud.pace * dt; if (cloud.x > W) cloud.x = -cloud.w; }
  if (colours.stars && s > g.shoots) { g.star = { x: W * (0.35 + some() * 0.5), y: H * some() * 0.14, age: 0 }; g.shoots = s + 13 + some() * 14; }
  if (g.star && (g.star.age += dt) > 0.75) g.star = null;
}
const windAt = (g, x, s, phase) => Math.sin(s * 0.9 + phase) * 0.2 + Math.sin(s * 0.33 + x * 0.04) * 0.24 + g.gusts.reduce((sum, { at, strong }) => sum + strong * 1.7 * Math.exp(-(((x - at) / 24) ** 2)), 0);
// Something has come: a strong gust, and lights out of the grass
function rejoice(g, W) {
  g.gusts.push({ at: -20, pace: Math.max(150, W * 0.55), strong: 1.25 });
  for (let i = 0; i < Math.min(60, W / 7); i++) { const x = Math.random() * W; g.rising.push({ x, y: g.floor(Math.round(x)) - 1, vy: -13 - Math.random() * 20, phase: Math.random() * 6.3, age: -(x / W) * 0.9, life: 1.5 + Math.random() * 1.6 }); }
}

function draw(pen, g, W, H, colours, s, grown) {
  const box = (x, y, w, h, colour) => { pen.fillStyle = colour; pen.fillRect(Math.round(x), Math.round(y), w, h); };
  const round = (x, y, r, colour, ...more) => { if (r < 0.5) return; const [on, half] = g.round(r, colour, ...more); pen.drawImage(on, Math.round(x) - half, Math.round(y) - half); };
  pen.clearRect(0, 0, W, H);
  pen.drawImage(g.sky, 0, 0);
  for (const { x, y, phase, large } of g.stars) { const lit = Math.sin(s * 1.5 + phase); if (lit < -0.7) continue; pen.globalAlpha = 0.25 + 0.35 * (lit + 1); box(x, y, 1, 1, colours.stars); if (large && lit > 0.2) { pen.globalAlpha = (lit - 0.2) * 0.9; box(x - 1, y, 3, 1, colours.stars); box(x, y - 1, 1, 3, colours.stars); } }
  if (g.star) for (let i = 0; i < 13; i++) { const far = g.star.age * 78 - i; if (far < 0) continue; pen.globalAlpha = (1 - i / 13) * Math.sin(Math.min(1, g.star.age / 0.75) * Math.PI); box(g.star.x - far, g.star.y + far * 0.42, 1, 1, colours.stars); }
  pen.globalAlpha = 1;
  if (colours.moon) round(W * 0.86, H * 0.2, Math.min(9, H * 0.09), colours.moon[0], colours.moon[0], colours.moon[1]);
  pen.globalAlpha = colours.moon ? 0.5 : 0.85;
  for (const cloud of g.clouds) pen.drawImage(cloud.on, Math.round(cloud.x), Math.round(cloud.y));
  pen.globalAlpha = 1;
  pen.drawImage(g.land, 0, 0);
  for (const { x, y, tall, leaf, hue, wait, lean } of g.trees) {
    const mine = within((grown - wait) / 0.5), up = mine ? spring(mine) : 0, high = tall * up, full = leaf * (mine > 0.3 ? Math.max(0, spring(within((mine - 0.3) / 0.7))) : 0);
    if (high < 1) continue;
    const bent = (part) => lean * tall * 0.11 * part ** 1.7;
    for (let i = 0; i < high; i++) box(x + bent(i / tall), y - i, tall > H * 0.4 && i < high * 0.5 ? 2 : 1, 1, colours.trunk);
    const tip = (part, side) => { const from = x + bent(part * 0.8), reach = side * leaf * 1.7, on = y - high * part * 0.8; for (let i = 0; i < Math.abs(reach) * up; i++) box(from + Math.sign(side) * i, on - i * 0.5, 1, 1, colours.trunk); return [from + reach * up + lean * 0.6, on - Math.abs(reach) * 0.5 * up + lean * side * 0.5]; };
    round(...tip(0.68, -1), full * 0.85, colours.leaves[hue]); round(...tip(0.8, 0.9), full * 0.7, colours.leaves[(hue + 1) % 3]); round(x + bent(1), y - high, full, colours.leaves[(hue + 2) % 3]);
  }
  for (const { x, y, tall, colour, phase } of g.grass) { const bend = windAt(g, x, s, phase), high = Math.ceil(tall * within(grown * 3 - x / W)); if (high) { box(x, y - high + 1, 1, high, colour); if (high > 1) box(x + Math.round(bend), y - high, 1, 1, colour); } }
  for (const { x, y, colour, phase, wait } of g.flowers) { if (grown < wait) continue; box(x, y, 1, 2, colours.leaves[1]); box(x + Math.round(windAt(g, x, s, phase) * 0.9), y - 1, 1, 1, colour); }
  for (const { x, y, colour, rest } of g.flying) { pen.globalAlpha = within(1.4 - rest); box(x, y, 1, 1, colour); }
  const shine = (x, y, lit) => { pen.globalAlpha = lit; box(x, y, 1, 1, colours.lights); if (lit > 0.55) { pen.globalAlpha = (lit - 0.55) * 0.7; box(x - 1, y, 3, 1, colours.lights); box(x, y - 1, 1, 3, colours.lights); } };
  for (const { x, y, phase, wide, pace, dx, dy } of g.lights) { const lit = within((Math.sin(s * pace * 3 + phase) + 0.35) * 0.9) * within(grown * 2 - 1); if (lit) shine(x + dx + Math.sin(s * pace + phase) * wide, y + dy + Math.sin(s * pace * 1.7 + phase) * 4, lit); }
  for (const { x, y, age, life } of g.rising) if (age > 0) shine(x, y, Math.sin(within(age / life) ** 0.6 * Math.PI));
  pen.globalAlpha = 1;
}

// cheer: a number that changes when there is something to be glad of
let grew = false;
export function Garden({ cheer = 0 }) {
  const canvas = useRef(null), glad = useRef(null), last = useRef(cheer);
  useEffect(() => { if (last.current !== cheer) glad.current?.(); last.current = cheer; }, [cheer]);
  useEffect(() => {
    const on = canvas.current, round = on.parentElement, pen = on.getContext("2d"), dark = matchMedia("(prefers-color-scheme: dark)"), still = matchMedia("(prefers-reduced-motion: reduce)");
    let W = 0, H = 0, garden, colours, frame = 0, drawn = 0, seen = true, s = 0, at = null, grown = grew ? 1 : 0;
    const turn = (now) => {
      frame = 0;
      if (now - drawn >= TURN - 3) { const dt = Math.min(0.08, (now - drawn) / 1000); drawn = now; s += dt; grown = Math.min(1, grown + dt / GROWS); if (grown === 1) grew = true; move(garden, W, H, colours, s, dt, at); draw(pen, garden, W, H, colours, s, grown); }
      go();
    };
    const go = () => { if (!frame && garden && seen && !document.hidden && !still.matches) frame = requestAnimationFrame(turn); };
    const lay = () => {
      const { offsetWidth: width, offsetHeight: height } = on;
      if (!width || !height) return;
      const was = garden;
      W = on.width = Math.ceil(width / PIXEL); H = on.height = Math.ceil(height / PIXEL);
      colours = dark.matches ? NIGHT : DAY; garden = plant(W, H, colours); garden.next += s; garden.shoots += s;
      if (was) garden.gusts = was.gusts;
      draw(pen, garden, W, H, colours, s, still.matches ? 1 : grown); go();
    };
    const point = (e) => { if (e.pointerType !== "mouse") return; const { left, top } = on.getBoundingClientRect(); at = { x: (e.clientX - left) / PIXEL, y: (e.clientY - top) / PIXEL }; }, gone = () => { at = null; };
    glad.current = () => { if (garden && !still.matches) rejoice(garden, W); };
    const size = new ResizeObserver(lay), sight = new IntersectionObserver(([e]) => { seen = e.isIntersecting; go(); });
    size.observe(on); sight.observe(on);
    round.addEventListener("pointermove", point); round.addEventListener("pointerleave", gone);
    dark.addEventListener("change", lay); still.addEventListener("change", lay); document.addEventListener("visibilitychange", go);
    return () => { cancelAnimationFrame(frame); size.disconnect(); sight.disconnect(); round.removeEventListener("pointermove", point); round.removeEventListener("pointerleave", gone); dark.removeEventListener("change", lay); still.removeEventListener("change", lay); document.removeEventListener("visibilitychange", go); };
  }, []);
  return <canvas ref={canvas} className="garden" aria-hidden="true" />;
}

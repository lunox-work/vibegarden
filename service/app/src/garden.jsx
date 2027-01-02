import { useEffect, useRef, useSyncExternalStore } from "react";

// A garden in small pixels, behind what is said: a wood by moonlight where the
// page is dark, by day where it is light. What is further off is nearer the
// colour of the sky, and mist lies between. It grows the first time it is seen,
// and is simply there after that. Wind crosses it from the left: each tree is a
// spring that leans and settles, and lets go of a leaf or two. Drawn still for
// whoever asked for less motion, and not at all while nobody can see it
const TURN = 1000 / 24, GROWS = 2.1;
// Each list goes from dark to light; a tree has one list of leaves
const NIGHT = {
  sky: ["#15191b", "#172422", "#1c3530", "#27503f"], halo: "#6fb08c",
  back: ["#1f4138", "#234a3e", "#295446", "#305f4e", "#37694f"], mid: ["#16362c", "#1c4536", "#245641", "#2f6a4e", "#40805d"],
  front: [["#0f2b22", "#174232", "#236046", "#3a8a60", "#7cc993"], ["#0f2d27", "#164538", "#20634d", "#358c6c", "#79cba4"], ["#142e1f", "#20482b", "#33693a", "#55924f", "#9fcb82"]],
  bark: ["#2c2320", "#4b372c", "#765440"], hills: [["#1c3b31", "#244a3c"], ["#153026", "#1e4434"], ["#0d1f18", "#173527"]], grass: ["#1f4a35", "#2f6e4c", "#5aa878"],
  mist: "#6fae92", haze: 0.34, disc: ["#f4edd0", "#d9d3b4"], lit: 0.5, stars: "#dcefe4", cloud: null, lights: "#ffe08a", flowers: ["#f2c35b", "#e98a7b", "#f4efe2"] };
const DAY = {
  sky: ["#f2f7f5", "#e6f2ec", "#d6ebe0", "#cbe6d3"], halo: "#fff3c4",
  back: ["#a9d0b9", "#b0d6bf", "#b8dbc5", "#c0e0cb", "#c9e5d1"], mid: ["#74b08d", "#82bb98", "#91c6a3", "#a2d1af", "#b6ddbd"],
  front: [["#1f5c40", "#2d7552", "#3f9163", "#62ad74", "#a3d68f"], ["#1f5c4b", "#2d7763", "#3f947b", "#64b193", "#a5dcb9"], ["#336a35", "#478544", "#62a054", "#88bb69", "#c0dd92"]],
  bark: ["#5d4131", "#805a43", "#a87b5d"], hills: [["#a5d0b2", "#b8dcc0"], ["#83bd97", "#9bcda7"], ["#559b70", "#78b787"]], grass: ["#478c62", "#5fa675", "#9acb8b"],
  mist: "#ffffff", haze: 0.55, disc: ["#fffbe6", "#fff3c0"], lit: 0.9, stars: null, cloud: "#ffffff", lights: "#fffdf2", flowers: ["#f2b632", "#e2705f", "#ffffff"] };
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((n) => (n + 0.5) / 16);
const threshold = (x, y) => BAYER[(y & 3) * 4 + (x & 3)], within = (n) => Math.min(1, Math.max(0, n));
// Past its end a little, and back
const spring = (n) => 1 + 2.3 * (n - 1) ** 3 + 1.3 * (n - 1) ** 2;
// The same garden at every visit
function dice(seed) { let s = seed; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
const speck = (x, y) => { const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return n - Math.floor(n); };
const sheet = (w, h) => { const on = document.createElement("canvas"); on.width = w; on.height = h; return [on, on.getContext("2d")]; };
// One of a list of colours, its steps worn into each other in dots
const shade = (list, n, x, y, worn = 1) => list[Math.floor(within((n * (list.length - 1) + (threshold(x, y) - 0.5) * worn + 0.5) / list.length) * list.length * 0.9999)];

// The sky in steps too small to see, the last of them worn in dots
const parts = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const between = (a, b, p) => a.map((n, i) => n + (b[i] - n) * p);
function heavens(W, H, colours, disc, open) {
  const [on, pen] = sheet(W, H), all = pen.createImageData(W, H), list = colours.sky.map(parts), halo = parts(colours.halo);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const t = (threshold(x, y) - 0.5) / 22, deep = within((y / H) ** 1.2 * 1.15 * (0.4 + 0.6 * open(x)) + t) * 2.999, from = Math.floor(deep), glow = within(1 - Math.hypot(x - disc.x, y - disc.y) / (H * 1.25));
    const step = (n) => Math.round(n * 22) / 22, rgb = between(between(list[from], list[from + 1], step(deep - from)), halo, step(within(glow ** 2.4 * colours.lit + t)));
    all.data.set([...rgb, 255], (y * W + x) * 4);
  }
  pen.putImageData(all, 0, 0);
  return [on, pen];
}

// A tree, drawn once: a trunk that forks, and a crown of leafy lobes, each lit from the side the moon is on
function oak(any, tall, leaves, bark, side) {
  const wide = Math.ceil(tall * 1.5) | 1, mid = wide >> 1, [on, pen] = sheet(wide, tall + 1), R = tall * 0.3, top = tall * 0.38, squat = 0.9 + any() * 0.35;
  const dot = (x, y, colour) => { pen.fillStyle = colour; pen.fillRect(Math.round(x), Math.round(y), 1, 1); };
  const lobes = [{ x: 0, y: 0, r: R * 0.82, z: 0 }], many = tall < 22 ? 5 : 8;
  for (let i = 0; i < many; i++) { const turn = (i / many) * 6.283 + any() * 0.5, low = Math.sin(turn); lobes.push({ x: Math.cos(turn) * R * (0.78 + any() * 0.22) * squat, y: low * R * 0.66 + any() * 2, r: R * (0.4 + any() * 0.2) * (low > 0.5 ? 0.85 : 1), z: R * (0.16 + low * 0.2) }); }
  const thick = Math.max(1, tall * 0.055), limb = (x0, y0, x1, y1, w) => { const long = Math.ceil(Math.hypot(x1 - x0, y1 - y0)); for (let i = 0; i <= long; i++) { const p = i / long, half = w * (1 - p * 0.45); for (let k = -Math.floor(half / 2); k < Math.ceil(half / 2 + 0.01); k++) dot(x0 + (x1 - x0) * p + k, y0 + (y1 - y0) * p, bark[k * side > half * 0.1 ? 2 : k * side < -half * 0.2 ? 0 : 1]); } };
  limb(mid, tall, mid, top, thick * 1.5); limb(mid, tall * 0.68, mid - R * 0.75, top + R * 0.3, thick * 0.8); limb(mid, tall * 0.62, mid + R * 0.75, top + R * 0.2, thick * 0.8);
  if (thick > 1.4) for (const k of [-1, 1]) { dot(mid + k * Math.ceil(thick), tall, bark[1]); dot(mid + k * Math.ceil(thick * 0.8), tall - 1, bark[1]); }
  for (let y = 0; y < tall; y++) for (let x = 0; x < wide; x++) {
    let best = null, high = -1e9, second = -1e9;
    for (const lobe of lobes) { const dx = x - mid - lobe.x, dy = y - top - lobe.y, far = dx * dx + dy * dy, r = lobe.r + (speck(x >> 1, y >> 1) - 0.55) * Math.min(2.6, tall * 0.055); if (r <= 0 || far > r * r) continue; const z = Math.sqrt(r * r - far) + lobe.z; if (z > high) { second = high; high = z; best = [dx / r, dy / r]; } else if (z > second) second = z; }
    if (!best) continue;
    const own = best[0] * side * 0.5 - best[1] * 0.75, all = ((x - mid) * side * 0.45 - (y - top) * 0.8) / (R * 1.5), crease = second > -1e8 && high - second < 0.7 ? 0.16 : 0;
    pen.fillStyle = shade(leaves, 0.4 + own * 0.34 + all * 0.34 - crease + (speck(x >> 1, y) - 0.5) * 0.2, x, y, 0.55); pen.fillRect(x, y, 1, 1);
  }
  return { on, wide, high: tall + 1 };
}
// A fir: tiers of boughs, each dark beneath
function fir(any, tall, leaves, bark, side) {
  const wide = Math.ceil(tall * 0.56) | 1, mid = wide >> 1, [on, pen] = sheet(wide, tall + 1), tiers = Math.max(3, Math.min(7, Math.round(tall / 8))), foot = Math.round(tall * 0.9);
  pen.fillStyle = bark[1]; pen.fillRect(mid, foot, tall > 26 ? 2 : 1, tall + 1 - foot);
  for (let y = 0; y < foot; y++) { const p = (y / foot) * tiers, down = p % 1, half = mid * (Math.floor(p) * 0.62 + down * (1 + Math.floor(p) * 0.36)) / tiers + 0.7; for (let x = -Math.ceil(half); x <= half; x++) { if (Math.abs(x) > half - speck(x >> 1, y) * 1.4) { if (x) continue; } pen.fillStyle = shade(leaves, 0.56 - down * 0.42 + (x * side) / (half + 1) * 0.26 + (speck(x, y) - 0.5) * 0.2, x + 64, y, 0.5); pen.fillRect(mid + x, y, 1, 1); } }
  return { on, wide, high: tall + 1 };
}

// clear: how much of its left is kept open, for words
function plant(W, H, colours, clear) {
  const any = dice(11), [land, below] = sheet(W, H), [lawn, front] = sheet(W, H);
  const open = (x) => within((x / W - clear) / 0.3 + (clear ? 0 : 1)), disc = { x: Math.round(W * (clear ? 0.8 : 0.84)), y: Math.round(H * 0.27), r: Math.max(6, Math.min(13, H * 0.115)) };
  const ridge = (at, high, a, b, c) => (x) => Math.round(H * (at - high * (Math.sin(x / a + c) * 0.5 + Math.sin(x / b + c * 2.3) * 0.3) - high * 0.9 * open(x)));
  const far = ridge(0.8, 0.08, 53, 21, 1.1), near = ridge(0.86, 0.05, 41, 17, 4.2), floor = (x) => Math.round(H * 0.925 - Math.sin(x / 37 + 0.6) * 1.6 - open(x) * H * 0.02);
  const [sky, above] = heavens(W, H, colours, disc, open);
  for (let y = -Math.ceil(disc.r); y <= disc.r; y++) for (let x = -Math.ceil(disc.r); x <= disc.r; x++) { if (x * x + y * y > disc.r ** 2) continue; const sea = [[-0.3, -0.25, 0.3], [0.3, 0.2, 0.24], [-0.15, 0.5, 0.17]].some(([a, b, c]) => Math.hypot(x / disc.r - a, y / disc.r - b) < c); above.fillStyle = colours.disc[colours.stars && sea ? 1 : 0]; above.fillRect(disc.x + x, disc.y + y, 1, 1); }
  const hill = (pen, line, tones, deep) => { for (let x = 0; x < W; x++) for (let y = line(x); y < H; y++) { const d = y - line(x); pen.fillStyle = d < 1 ? tones[1] : tones[threshold(x, y) + (speck(x >> 1, y) - 0.5) * 0.3 > d / (H * deep) ? 1 : 0]; pen.fillRect(x, y, 1, 1); } };
  const side = (x) => (x < disc.x ? 1 : -1), make = (kind, x, tall, leaves, bark) => (tall < 13 ? oak : kind)(any, Math.max(7, Math.round(tall)), leaves, bark, side(x));
  // The wood behind: one line of it, low where the words are
  for (let x = -4; x < W + 4; x += 2 + any() * 5) { const tree = make(any() > 0.45 ? fir : oak, x, H * (0.07 + (0.12 + any() * 0.17) * (0.15 + 0.85 * open(x))), colours.back, [colours.back[0], colours.back[0], colours.back[1]]); below.drawImage(tree.on, Math.round(x - tree.wide / 2), far(Math.round(x)) - tree.high + 3); }
  hill(below, far, colours.hills[0], 0.12);
  const trees = [], grass = [], flowers = [], stars = [], lights = [], clouds = [], mists = [];
  const grow = (x, tree, y, tall, depth) => trees.push({ ...tree, x: Math.round(x), y, tall, depth, leaf: tall * 0.3, phase: any() * 6.3, wait: (x / W) * 0.34 + any() * 0.14, lean: 0, speed: 0 });
  for (let x = W * clear * 0.72 + any() * 8; x < W; x += H * (0.1 + any() * 0.24)) { const tall = H * (0.26 + any() * 0.16) * (0.55 + 0.45 * open(x)); grow(x, make(any() > 0.6 ? fir : oak, x, tall, colours.mid, [colours.mid[0], colours.mid[1], colours.mid[2]]), near(Math.round(x)) + 2, tall, 0); }
  const size = H > 110 ? 0.8 : 1;
  // In front, a few that are large, and never one over the moon
  for (let x = W * clear + H * 0.3, i = 0; x < W - 4; x += H * (0.34 + any() * 0.42), i++) { const over = Math.abs(x - disc.x) < H * 0.3, tall = H * (over ? 0.34 + any() * 0.08 : i % 3 === 1 ? 0.42 + any() * 0.1 : 0.58 + any() * 0.18) * size; grow(x, make(!over && any() > 0.78 ? fir : oak, x, tall, colours.front[Math.floor(any() * 3)], colours.bark), floor(Math.round(x)) + 1, tall, 1); }
  hill(below, near, colours.hills[1], 0.1); hill(front, floor, colours.hills[2], 0.06);
  for (let x = 0; x < W; x += 2 + any() * 6) for (let i = 0, many = 1 + any() * 4; i < many; i++) { const at = Math.round(x + i * 1.4); grass.push({ x: at, y: floor(at), tall: 1 + Math.round(any() * any() * 4 + (i && i < many - 1 ? 1 : 0)), colour: colours.grass[any() > 0.86 ? 2 : any() > 0.45 ? 1 : 0], phase: x }); }
  for (let x = 4; x < W; x += 9 + any() * 26) for (let i = 0, many = 1 + any() * 3, colour = colours.flowers[Math.floor(any() * 3)]; i < many; i++) { const at = Math.round(x + i * 3 + any()); flowers.push({ x: at, y: floor(at) + 1, tall: 2 + Math.floor(any() * 3), colour, phase: x, wait: 0.55 + any() * 0.4 }); }
  if (colours.stars) for (let i = 0; i < W / 8; i++) { const x = Math.floor(any() * W), y = Math.floor(any() ** 1.4 * H * 0.56); if (Math.hypot(x - disc.x, y - disc.y) > disc.r * 2.2) stars.push({ x, y, phase: any() * 6.3, dim: 0.25 + any() * 0.5, large: any() > 0.9 }); }
  for (let i = 0; i < Math.max(4, W / 34); i++) lights.push({ x: W * clear * 0.8 + any() * W * (1 - clear * 0.8), y: H * (0.56 + any() * 0.34), phase: any() * 6.3, wide: 5 + any() * 11, pace: 0.25 + any() * 0.35, dx: 0, dy: 0 });
  const puff = (w, h, colour, thin) => { const [on, pen] = sheet(w, h), humps = Array.from({ length: 6 }, (_, i) => [w * (0.14 + i * 0.145 + any() * 0.05), h * (0.45 + Math.sin(((i + 0.5) / 6) * Math.PI) * 0.5 * (0.6 + any() * 0.4))]); pen.fillStyle = colour; for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) { const full = Math.max(...humps.map(([hx, hr]) => 1 - Math.hypot((x - hx) / (w * 0.16), (y - h) / hr))); const lit = Math.floor(within(full * thin) * 5 + threshold(x, y)) / 5; if (lit) { pen.globalAlpha = lit; pen.fillRect(x, y, 1, 1); } } return on; };
  if (colours.cloud) for (let i = 0; i < Math.max(2, W / 150); i++) { const w = Math.round(H * (0.4 + any() * 0.4)); clouds.push({ on: puff(w, Math.round(w * 0.26), colours.cloud, 4), x: any() * W, y: H * (0.1 + any() * 0.24), pace: 1 + any() * 1.4, w }); }
  // Mist, lying between the wood behind and the trees
  for (let i = 0; i < Math.max(3, W / 90); i++) { const w = Math.round(H * (1.1 + any() * 1.1)), h = Math.round(H * (0.09 + any() * 0.07)); mists.push({ on: puff(w, h, colours.mist, 1.1), x: any() * (W + w) - w, y: H * (0.79 - any() * 0.07) - h, pace: 1.6 + any() * 2, w }); }
  return { sky, land, lawn, floor, trees, grass, flowers, stars, lights, clouds, mists, leaves: colours.front.map((list) => list[3]), gusts: [], flying: [], rising: [], star: null, next: 2.6, shoots: 7 };
}

// A moment later. s: seconds, dt: since the last one, at: the pointer, or null
function move(g, W, H, colours, s, dt, at) {
  const some = Math.random;
  if (s > g.next) { g.gusts.push({ at: -30, pace: 70 + some() * 40, strong: 0.7 + some() * 0.6 }); g.next = s + 7 + some() * 6; }
  for (const gust of g.gusts) gust.at += gust.pace * dt;
  g.gusts = g.gusts.filter((gust) => gust.at < W + 70);
  for (const tree of g.trees) {
    const wind = windAt(g, tree.x, s, tree.phase), near = at && tree.depth ? Math.max(0, 1 - Math.hypot(tree.x - at.x, (tree.y - tree.tall * 0.7 - at.y) * 0.7) / 26) : 0;
    const to = wind + near * 1.5 * (tree.x < at?.x ? -1 : 1);
    tree.speed += ((to - tree.lean) * 34 - tree.speed * 4.6) * dt; tree.lean += tree.speed * dt;
    for (const gust of g.gusts) if (Math.abs(gust.at - tree.x) < gust.pace * dt * 0.6 && some() < 0.55 * tree.depth && g.flying.length < 40) g.flying.push({ x: tree.x + (some() - 0.3) * tree.leaf * 2, y: tree.y - tree.tall * (0.7 + some() * 0.3), vx: gust.pace * (0.22 + some() * 0.2), vy: -4 - some() * 5, phase: some() * 6.3, colour: g.leaves[Math.floor(some() * 3)], rest: 0 });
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
  for (const cloud of [...g.clouds, ...g.mists]) { cloud.x += cloud.pace * dt; if (cloud.x > W) cloud.x = -cloud.w; }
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
  pen.globalAlpha = 1; pen.drawImage(g.sky, 0, 0);
  for (const { x, y, phase, dim, large } of g.stars) { const lit = Math.sin(s * 1.3 + phase); pen.globalAlpha = dim * (0.65 + 0.35 * lit); box(x, y, 1, 1, colours.stars); if (large && lit > 0) { pen.globalAlpha = lit * 0.4; box(x - 1, y, 3, 1, colours.stars); box(x, y - 1, 1, 3, colours.stars); } }
  if (g.star) for (let i = 0; i < 16; i++) { const far = g.star.age * 96 - i; if (far < 0) continue; pen.globalAlpha = (1 - i / 16) * Math.sin(Math.min(1, g.star.age / 0.75) * Math.PI); box(g.star.x - far, g.star.y + far * 0.42, 1, 1, colours.stars); }
  pen.globalAlpha = 0.9; for (const cloud of g.clouds) pen.drawImage(cloud.on, Math.round(cloud.x), Math.round(cloud.y));
  pen.globalAlpha = 1; pen.drawImage(g.land, 0, 0);
  // A tree leans row by row, more the higher, and its leaves stir; rows that go as far are drawn together
  const stand = ({ on, wide, high, x, y, tall, wait, lean, depth, phase }) => {
    const mine = within((grown - wait) / 0.5); if (!mine) return;
    const up = spring(mine), out = Math.max(0.1, spring(within((mine - 0.12) / 0.88))), stir = Math.min(1.1, Math.abs(lean) * 0.8) * depth, full = Math.round(wide * out), left = x - (wide >> 1) * out;
    const off = (row) => { const part = (high - row) / tall; return Math.round(lean * tall * 0.07 * part ** 1.7 + (part > 0.38 ? Math.sin(row * 0.55 + s * 6 + phase) * stir * 0.6 : 0)); };
    for (let from = 0, to; from < high; from = to) { const by = off(from); for (to = from + 1; to < high && off(to) === by; to++); const a = Math.round((high - from) * up), b = Math.round((high - to) * up); if (a > b) pen.drawImage(on, 0, from, wide, to - from, Math.round(left + by), y - a, full, a - b); }
  };
  for (const tree of g.trees) if (!tree.depth) stand(tree);
  pen.globalAlpha = colours.haze; for (const mist of g.mists) pen.drawImage(mist.on, Math.round(mist.x), Math.round(mist.y)); pen.globalAlpha = 1;
  for (const tree of g.trees) if (tree.depth) stand(tree);
  pen.drawImage(g.lawn, 0, 0);
  for (const { x, y, tall, colour, phase } of g.grass) { const bend = windAt(g, x, s, phase), high = Math.ceil(tall * within(grown * 3 - x / W)); if (high) { box(x, y - high + 1, 1, high, colour); if (high > 1) box(x + Math.round(bend * 0.8), y - high, 1, 1, colour); } }
  for (const { x, y, tall, colour, phase, wait } of g.flowers) { if (grown < wait) continue; const to = x + Math.round(windAt(g, x, s, phase) * 0.9); box(x, y - tall, 1, tall, colours.grass[1]); box(to, y - tall - 1, 1, 1, colour) }
  for (const { x, y, colour, rest } of g.flying) { pen.globalAlpha = within(1.4 - rest); box(x, y, 1, 1, colour); }
  const shine = (x, y, lit) => { pen.globalAlpha = lit * 0.13; box(x - 2, y - 1, 5, 3, colours.lights); box(x - 1, y - 2, 3, 5, colours.lights); pen.globalAlpha = lit; box(x, y, 1, 1, colours.lights); };
  for (const { x, y, phase, wide, pace, dx, dy } of g.lights) { const lit = within((Math.sin(s * pace * 3 + phase) + 0.35) * 0.9) * within(grown * 2 - 1); if (lit) shine(x + dx + Math.sin(s * pace + phase) * wide, y + dy + Math.sin(s * pace * 1.7 + phase) * 4, lit); }
  for (const { x, y, age, life } of g.rising) if (age > 0) shine(x, y, Math.sin(within(age / life) ** 0.6 * Math.PI));
  pen.globalAlpha = 1;
}

// One repository's own tree, the same at every visit: a sprout until a pull
// request of it was opened, grown from then on, and grey while it is off
const PLOT = [26, 24], GREY = { dark: ["#25292b", "#2f3436", "#3c4245", "#4d5457", "#697175"], light: ["#9aa2a5", "#aab1b4", "#bac1c3", "#cad0d2", "#dfe3e4"] };
const theme = matchMedia("(prefers-color-scheme: dark)"), onTheme = (told) => { theme.addEventListener("change", told); return () => theme.removeEventListener("change", told); };
const seedOf = (name) => [...name].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7);
export function Plot({ name, grown, on, busy }) {
  const canvas = useRef(null), dark = useSyncExternalStore(onTheme, () => theme.matches);
  useEffect(() => {
    const [W, H] = PLOT, pen = canvas.current.getContext("2d"), colours = dark ? NIGHT : DAY, seed = seedOf(name), any = dice(seed), [, ...lit] = colours.front[seed % 3], leaves = on ? (dark ? [...lit, lit[3]] : colours.front[seed % 3]) : GREY[dark ? "dark" : "light"], bark = on ? colours.bark : [leaves[0], leaves[1], leaves[1]];
    const dot = (x, y, colour, w = 1, h = 1) => { pen.fillStyle = colour; pen.fillRect(x, y, w, h); };
    pen.clearRect(0, 0, W, H);
    for (let x = 0; x < W; x++) { const top = H - 3 + (Math.sin(x / 5 + seed) > 0.4 ? 0 : 1); dot(x, top, on ? colours.hills[2][1] : leaves[1], 1, H - top); if (speck(x, seed % 97) > 0.72) dot(x, top - 1, on ? colours.grass[1] : leaves[2]); }
    if (!grown) { const x = W >> 1, y = H - 3; dot(x, y - 5, leaves[2], 1, 6); dot(x - 3, y - 7, leaves[3], 3, 2); dot(x - 2, y - 5, leaves[2], 2); dot(x + 1, y - 8, leaves[4], 3, 2); dot(x + 1, y - 6, leaves[3], 2); return; }
    const tree = (seed >> 3) % 4 ? oak(any, 19, leaves, bark, 1) : fir(any, 20, leaves, bark, 1);
    pen.drawImage(tree.on, Math.round((W - tree.wide) / 2), H - 2 - tree.high);
  }, [name, grown, on, dark]);
  return <span className="plot" data-busy={busy || undefined} aria-hidden="true"><canvas ref={canvas} width={PLOT[0]} height={PLOT[1]} /></span>;
}

// cheer: a number that changes when there is something to be glad of. clear: how
// much of its left is kept open, for words
let grew = false;
export function Garden({ cheer = 0, clear = 0 }) {
  const canvas = useRef(null), glad = useRef(null), last = useRef(cheer);
  useEffect(() => { if (last.current !== cheer) glad.current?.(); last.current = cheer; }, [cheer]);
  useEffect(() => {
    const on = canvas.current, round = on.parentElement, pen = on.getContext("2d"), dark = matchMedia("(prefers-color-scheme: dark)"), still = matchMedia("(prefers-reduced-motion: reduce)");
    let W = 0, H = 0, pixel = 2, garden, colours, frame = 0, drawn = 0, seen = true, s = 0, at = null, grown = grew ? 1 : 0;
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
      pixel = height > 220 ? 3 : 2;
      W = on.width = Math.ceil(width / pixel); H = on.height = Math.ceil(height / pixel);
      colours = dark.matches ? NIGHT : DAY; garden = plant(W, H, colours, clear && W < 260 ? 0.66 : clear); garden.next += s; garden.shoots += s;
      if (was) garden.gusts = was.gusts;
      draw(pen, garden, W, H, colours, s, still.matches ? 1 : grown); go();
    };
    const point = (e) => { if (e.pointerType !== "mouse") return; const { left, top } = on.getBoundingClientRect(); at = { x: (e.clientX - left) / pixel, y: (e.clientY - top) / pixel }; }, gone = () => { at = null; };
    glad.current = () => { if (garden && !still.matches) rejoice(garden, W); };
    const size = new ResizeObserver(lay), sight = new IntersectionObserver(([e]) => { seen = e.isIntersecting; go(); });
    size.observe(on); sight.observe(on);
    round.addEventListener("pointermove", point); round.addEventListener("pointerleave", gone);
    dark.addEventListener("change", lay); still.addEventListener("change", lay); document.addEventListener("visibilitychange", go);
    return () => { cancelAnimationFrame(frame); size.disconnect(); sight.disconnect(); round.removeEventListener("pointermove", point); round.removeEventListener("pointerleave", gone); dark.removeEventListener("change", lay); still.removeEventListener("change", lay); document.removeEventListener("visibilitychange", go); };
  }, []);
  return <canvas ref={canvas} className="garden" aria-hidden="true" />;
}

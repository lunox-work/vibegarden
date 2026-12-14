// ---------- The lawn, fences, trails and signs: the garden's ground -----------------------------
// Spec: docs/specs/2026-12-13-garden-design.md
// The garden's ground seen from above at an angle (isoAt in garden.js),
// lit from the right: one raised platform of lawn under every cell; a
// single post-and-rail fence where two users' cells meet and round the
// edge; where two of one user's states meet, stepping stones. A fence means
// another user and a trail another state, and nothing else. Under each
// tree's foot a sign names its user over its state, a button that flies
// into it

// The world's transform, moved so garden coordinates draw in place
function gardenTransform() {
  const a = anchorAt();
  ctx.setTransform(cam.k * DPR, 0, 0, -cam.k * DPR, (W / 2 - cam.x * cam.k) * DPR, (H / 2 + cam.y * cam.k) * DPR);
  ctx.translate(-a.x, -a.y);
}
const groundPath = (pts, p = new Path2D()) => { pts.forEach(([u, v], i) => { const q = isoAt(u, v); i ? p.lineTo(q.x, q.y) : p.moveTo(q.x, q.y); }); p.closePath(); return p; };
// The platform's edge as sides, each with the way it faces on the ground
const outlineSides = () => garden.outline.flatMap((loop) => loop.map((a, i) => {
  const b = loop[(i + 1) % loop.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  return { a, b, n: [(b[1] - a[1]) / len, -(b[0] - a[0]) / len] };
}));
// The edge moved out by d on every side: a corner moves along both its
// sides' facings, which holds for a corner turning in as well as out
const outlineOut = (d) => garden.outline.map((loop) => loop.map((p, i) => {
  const a = loop[(i + loop.length - 1) % loop.length], b = loop[(i + 1) % loop.length];
  const n1 = [Math.sign(p[1] - a[1]), -Math.sign(p[0] - a[0])], n2 = [Math.sign(b[1] - p[1]), -Math.sign(b[0] - p[0])];
  return [p[0] + d * (n1[0] + n2[0]), p[1] + d * (n1[1] + n2[1])];
}));

// The platform and its trails, the grass over both, then the shadows the
// fences throw on it
function drawGardenGround() {
  ctx.save();
  gardenTransform();
  drawPlatform();
  garden.trails.forEach(drawTrail);
  drawGrass();
  drawFenceShadows();
  ctx.restore();
}
const LAWN_BANDS = 16;
// Every tree's cell on one raised platform, a slab of turf lit from
// the right: a soft shadow on the paper to its left; soil on the two sides
// it shows towards the viewer, darker low down, the turf hanging a little
// over it; a lawn on top, lighter at the back, with soft patches of light
// and shade; a pale lip round its edge
function drawPlatform() {
  const L = garden.cell, T = garden.thick, px = 1 / cam.k;
  const top = (garden.top ??= garden.outline.reduce((p, loop) => groundPath(loop, p), new Path2D()));
  // The shadow, in thin layers, each a little wider, for a soft edge. Only
  // the rim of each is painted: the slab covers the rest
  garden.shadow ??= Array.from({ length: 8 }, (_, i) => {
    const d = L * 0.0055 * i, p = new Path2D(), ring = (pts, dx, dy) => { pts.forEach(([u, v], k) => { const q = isoAt(u, v); k ? p.lineTo(q.x + dx, q.y + dy) : p.moveTo(q.x + dx, q.y + dy); }); p.closePath(); };
    for (const loop of outlineOut(d)) ring(loop, -L * 0.035, -T);
    for (const loop of garden.outline) ring(loop, 0, -T / 2);
    return p;
  });
  ctx.fillStyle = col("liftShadow", 0.15);
  for (const p of garden.shadow) ctx.fill(p, "evenodd");
  const side = (a, b, soil, turf) => {
    const p = isoAt(...a), q = isoAt(...b);
    const band = (y0, y1, colour) => {
      ctx.beginPath(); ctx.moveTo(p.x, p.y - y0); ctx.lineTo(q.x, q.y - y0); ctx.lineTo(q.x, q.y - y1); ctx.lineTo(p.x, p.y - y1);
      ctx.closePath(); ctx.fillStyle = colour; ctx.fill();
    };
    band(0, T, soil);
    band(T * 0.6, T, col("bedDeep"));
    // The turf's edge, uneven where it hangs over the soil
    const sod = T * 0.22, n = Math.max(4, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / (L * 0.032))), rnd = mulberry32(hash(`sod:${a}:${b}`));
    ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.lineTo(q.x, q.y - sod);
    for (let i = n - 1; i >= 0; i--) {
      const f = i / n, m = (i + 0.5) / n;
      ctx.quadraticCurveTo(lerp(p.x, q.x, m), lerp(p.y, q.y, m) - sod * (1.15 + rnd() * 0.7), lerp(p.x, q.x, f), lerp(p.y, q.y, f) - sod * (0.8 + rnd() * 0.3));
    }
    ctx.closePath(); ctx.fillStyle = turf; ctx.fill();
  };
  // The sides that face the viewer, the one facing right lit, back to front
  const shown = (garden.shownSides ??= outlineSides().filter((s) => s.n[0] > 0 || s.n[1] > 0).sort((p, q) => p.a[0] + p.a[1] + p.b[0] + p.b[1] - (q.a[0] + q.a[1] + q.b[0] + q.b[1])));
  for (const s of shown) s.n[0] > 0 ? side(s.a, s.b, col("bedSideLit"), col("turfLit")) : side(s.a, s.b, col("bedSide"), col("turf"));
  // The lawn, lighter at the back: flat bands across it, each a shade off
  // the next by less than an eye can tell, since one fade over the whole
  // lawn is the dearest thing a frame could paint
  ctx.fillStyle = col("bedTop"); ctx.fill(top);
  garden.bands ??= Array.from({ length: LAWN_BANDS }, (_, i) => {
    // The part of the platform between two lines across the picture
    const cut = (pts, sign, at) => pts.flatMap((p, k) => {
      const q = pts[(k + 1) % pts.length], dp = sign * (p[0] + p[1] - at), dq = sign * (q[0] + q[1] - at);
      return [...(dp <= 0 ? [p] : []), ...((dp < 0) !== (dq < 0) && dp !== dq ? [[lerp(p[0], q[0], dp / (dp - dq)), lerp(p[1], q[1], dp / (dp - dq))]] : [])];
    });
    const span = (garden.cols + garden.rows) * L, path = new Path2D();
    let any = false;
    for (const loop of garden.outline) {
      const pts = cut(cut(loop, -1, (span * i) / LAWN_BANDS - L * 0.004), 1, (span * (i + 1)) / LAWN_BANDS);
      if (pts.length > 2) { groundPath(pts, path); any = true; }
    }
    return any ? path : null;
  });
  const far = mixRgb(...PAL.bedBack), near = mixRgb(...PAL.bedTop);
  garden.bands.forEach((band, i) => {
    if (!band) return;
    ctx.fillStyle = `rgb(${[0, 1, 2].map((k) => Math.round(lerp(far[k], near[k], (i + 0.5) / LAWN_BANDS))).join(",")})`;
    ctx.fill(band);
  });
  // Each patch a round pool laid flat on the ground, kept off the
  // platform's edge, and cut where it would reach past a corner
  // Laid out once per layout; their gradients made again only when the
  // palette moves (a switch between day and night)
  garden.pools ??= garden.grid.flat().filter(Boolean).flatMap(({ r, c }) => {
    const rnd = mulberry32(hash(`lawn:${r}:${c}`)), has = (dr, dc) => !!garden.grid[r + dr]?.[c + dc];
    return Array.from({ length: 4 }, (_, i) => {
      const rad = L * (0.17 + rnd() * 0.15), in0 = rad * Math.SQRT1_2, tone = i % 2 ? "lawnLit" : "lawnDark";
      const u = clamp((c + rnd()) * L, c * L + (has(0, -1) ? 0 : in0), (c + 1) * L - (has(0, 1) ? 0 : in0));
      const v = clamp((r + rnd()) * L, r * L + (has(-1, 0) ? 0 : in0), (r + 1) * L - (has(1, 0) ? 0 : in0));
      return { q: isoAt(u, v), rad, tone };
    });
  });
  if (garden.poolsK !== nightK) {
    garden.poolsK = nightK;
    for (const p of garden.pools) {
      p.fill = ctx.createRadialGradient(p.q.x, p.q.y, 0, p.q.x, p.q.y, p.rad);
      p.fill.addColorStop(0, col(p.tone, 0.34)); p.fill.addColorStop(0.5, col(p.tone, 0.16)); p.fill.addColorStop(1, col(p.tone, 0));
    }
  }
  // Mown stripes, a little lighter and a little darker in turn, one way
  // over the whole platform as one mower would leave them
  garden.stripes ??= (() => {
    const w = L / 7, U = garden.cols * L, s = [new Path2D(), new Path2D()];
    for (let k = 0; k * w < garden.rows * L; k++) groundPath([[0, k * w], [U, k * w], [U, (k + 1) * w], [0, (k + 1) * w]], s[k % 2]);
    return s;
  })();
  ctx.save();
  ctx.clip(top);
  ctx.fillStyle = col("lawnLit", 0.1); ctx.fill(garden.stripes[0]);
  ctx.fillStyle = col("lawnDark", 0.06); ctx.fill(garden.stripes[1]);
  for (const { q, rad, fill } of garden.pools) {
    ctx.save(); ctx.translate(q.x, q.y); ctx.scale(1, ISO); ctx.translate(-q.x, -q.y);
    ctx.fillStyle = fill;
    ctx.beginPath(); ctx.arc(q.x, q.y, rad, 0, TAU); ctx.fill();
    ctx.restore();
  }
  ctx.restore();
  ctx.strokeStyle = col("bedLip"); ctx.lineWidth = 1.2 * px; ctx.lineJoin = "round";
  ctx.stroke(top);
}
// The grass, laid out once per garden in the garden's own coordinates, a
// cell at a time, so a cell off the screen costs nothing: short blades all
// over the lawn, in a darker and a lighter green, and tufts of longer
// ones, each blade a tapered, bending shape in one of four greens, the
// middle ones' tips caught by the light, with a little shade at its foot.
// The tufts stand in the open, some in clumps, thicker along the fences,
// where no mower reaches, round each post's foot and against the front
// of each stepping stone; none on a stone or at a trunk's foot
function grassOf() {
  if (garden.grass) return garden.grass;
  const L = garden.cell, patches = [];
  let blades, flecks, shade, tips;
  const patch = (r, c) => {
    const p = (patches[r * garden.cols + c] ??= { r, c, blades: [new Path2D(), new Path2D(), new Path2D(), new Path2D()], flecks: [new Path2D(), new Path2D()], shade: new Path2D(), tips: new Path2D() });
    ({ blades, flecks, shade, tips } = p);
  };
  const stones = garden.trails.flatMap((t, i) => stonesOf(t, i));
  const onStone = (u, v, k) => stones.some((s) => Math.hypot(u - s.u, v - s.v) < s.r * k);
  const fleck = (u, v, rnd) => {
    const q = isoAt(u, v), h = L * (0.006 + rnd() * 0.008), lean = (rnd() - 0.5) * h, p = flecks[rnd() < 0.55 ? 0 : 1];
    p.moveTo(q.x, q.y); p.lineTo(q.x + lean, q.y + h);
    if (rnd() < 0.5) { p.moveTo(q.x + h * 0.4, q.y); p.lineTo(q.x + h * 0.6 - lean * 0.5, q.y + h * 0.8); }
  };
  const tuftAt = (q, size, rnd) => {
    const k = 5 + Math.floor(rnd() * 5);
    shade.moveTo(q.x + size * 0.6, q.y); shade.ellipse(q.x, q.y, size * 0.6, size * 0.22, 0, 0, TAU);
    for (let j = 0; j < k; j++) {
      // Across the fan: the outer blades lean out, shorter and darker, and
      // bend further over as they go
      const f = j / (k - 1) - 0.5, x = q.x + f * size * 0.55 + (rnd() - 0.5) * size * 0.1, w = size * (0.06 + rnd() * 0.035);
      const h = size * (1 - Math.abs(f) * 0.7) * (0.7 + rnd() * 0.5), lean = f * size * 1.05 + (rnd() - 0.5) * size * 0.3;
      const bend = lean * (0.1 + Math.abs(f) * 0.5);
      const p = blades[clamp(Math.round(2.6 - Math.abs(f) * 4 + (rnd() - 0.5) * 1.6), 0, 3)];
      const cx = x + w + bend * 1.4, cy = q.y + h * 0.55, tx = x + lean, ty = q.y + h;
      p.moveTo(x - w, q.y);
      p.quadraticCurveTo(x - w + bend, q.y + h * 0.7, tx, ty);
      p.quadraticCurveTo(cx, cy, x + w, q.y);
      p.closePath();
      // The light from the right along the upper half of a middle blade's
      // right edge: from halfway up that edge to the tip, and back a
      // little inside it
      if (Math.abs(f) < 0.3 && rnd() < 0.8) {
        const mx = (x + w) * 0.25 + cx * 0.5 + tx * 0.25, my = q.y * 0.25 + cy * 0.5 + ty * 0.25;
        tips.moveTo(mx, my);
        tips.quadraticCurveTo((cx + tx) / 2, (cy + ty) / 2, tx, ty);
        tips.quadraticCurveTo((mx + tx) / 2 - w * 0.5, (my + ty) / 2, mx - w * 0.9, my);
        tips.closePath();
      }
    }
  };
  const tuft = (u, v, size, rnd) => tuftAt(isoAt(u, v), size, rnd);
  for (const cell of garden.grid.flat()) {
    if (!cell) continue;
    const { r, c } = cell, u0 = c * L, v0 = r * L, cu = u0 + L / 2, cv = v0 + L / 2, rnd = mulberry32(hash(`grass:${r}:${c}`));
    patch(r, c);
    const trunk = (u, v, k) => Math.hypot(u - cu, v - cv) < L * k;
    // Only a joined side has stones along it
    const j = cell.joined, band = L * 0.09;
    const stony = (u, v) => (j.back && v - v0 < band) || (j.front && v0 + L - v < band) || (j.left && u - u0 < band) || (j.right && u0 + L - u < band);
    for (let i = 0; i < 440; i++) {
      const u = u0 + rnd() * L, v = v0 + rnd() * L;
      if (!trunk(u, v, 0.03) && !(stony(u, v) && onStone(u, v, 1.1))) fleck(u, v, rnd);
    }
    for (let i = 0; i < 30; i++) {
      const u = u0 + (0.03 + rnd() * 0.94) * L, v = v0 + (0.03 + rnd() * 0.94) * L, size = L * (0.018 + rnd() * 0.016);
      if (trunk(u, v, 0.07) || (stony(u, v) && onStone(u, v, 1.5))) continue;
      tuft(u, v, size, rnd);
      // Some grow in a clump: a smaller one or two beside it
      if (rnd() < 0.35) for (let m = 1 + Math.floor(rnd() * 2); m > 0; m--) {
        const a = rnd() * TAU, d = size * (0.5 + rnd() * 0.5), uu = u + Math.cos(a) * d, vv = v + Math.sin(a) * d;
        if (!trunk(uu, vv, 0.07) && !(stony(uu, vv) && onStone(uu, vv, 1.5))) tuft(uu, vv, size * (0.55 + rnd() * 0.3), rnd);
      }
    }
    // Along each fence, a little way in from it, where no mower reaches:
    // one on every side that isn't joined
    for (const [side, at] of [["back", (f, e) => [u0 + f * L, v0 + e]], ["front", (f, e) => [u0 + f * L, v0 + L - e]], ["left", (f, e) => [u0 + e, v0 + f * L]], ["right", (f, e) => [u0 + L - e, v0 + f * L]]]) {
      if (j[side]) continue;
      for (let i = 0; i < 20; i++) {
        const f = (i + rnd()) / 20, e = L * (0.022 + rnd() * 0.026), size = L * (0.02 + rnd() * 0.02);
        if (rnd() < 0.75) tuft(...at(f, e), size, rnd);
      }
    }
  }
  // Round each post's foot, to either side of it
  for (const f of garden.fences) {
    const rnd = mulberry32(hash(`posts:${f.cell.r}:${f.cell.c}:${f.side}`)), w = L * 0.011;
    patch(f.cell.r, f.cell.c);
    for (const p of fencePosts(f)) {
      if (rnd() < 0.3) continue;
      const s = rnd() < 0.5 ? -1 : 1;
      tuftAt({ x: p.x + s * w * (1.2 + rnd()), y: p.y - L * 0.002 }, L * (0.016 + rnd() * 0.012), rnd);
    }
  }
  stones.forEach((s, i) => {
    const rnd = mulberry32(hash(`stone:${i}`));
    patch(clamp(Math.floor(s.v / L), 0, garden.rows - 1), clamp(Math.floor(s.u / L), 0, garden.cols - 1));
    for (let k = 0; k < 2; k++) {
      const turn = Math.PI / 4 + (rnd() - 0.5) * 2.4;
      tuft(s.u + Math.cos(turn) * s.r * 1.06, s.v + Math.sin(turn) * s.r * 1.06, L * (0.016 + rnd() * 0.01), rnd);
    }
  });
  return (garden.grass = patches.filter(Boolean));
}
function drawGrass() {
  const L = garden.cell, px = 1 / cam.k;
  // Too small to see: a lawn without its blades
  if (L * 0.02 * cam.k < 1.2) return;
  // The cells on the screen: a cell's picture is a diamond two sides wide
  // and one high, its back corner at the top, and a tuft may lean a little
  // out of it
  const a = anchorAt(), m = L * 0.06;
  const seen = grassOf().filter((p) => {
    const back = isoAt(p.c * L, p.r * L), lo = toScreen(back.x - L - m - a.x, back.y + m - a.y), hi = toScreen(back.x + L + m - a.x, back.y - L - m - a.y);
    return hi.x > 0 && lo.x < W && hi.y > 0 && lo.y < H;
  });
  ctx.lineCap = "butt";
  ctx.lineWidth = Math.max(L * 0.0028, 0.6 * px);
  ctx.strokeStyle = col("grass1", 0.5); for (const p of seen) ctx.stroke(p.flecks[0]);
  ctx.strokeStyle = col("grass3", 0.75); for (const p of seen) ctx.stroke(p.flecks[1]);
  ctx.fillStyle = col("lawnDark", 0.5); for (const p of seen) ctx.fill(p.shade);
  for (let i = 0; i < 4; i++) { ctx.fillStyle = col(`grass${i}`); for (const p of seen) ctx.fill(p.blades[i]); }
  ctx.fillStyle = col("grassTip", 0.85); for (const p of seen) ctx.fill(p.tips);
}
// The stepping stones along the join of two of one user's cells, a little
// to either side of it, as footsteps fall: flat flagstones, each its own
// uneven shape with softened corners and a tone of its own, flecked, one
// in three cracked, and a few pebbles strewn beside them; laid out once
// per garden
function stonesOf(t, i) {
  if (t.stones) return t.stones;
  const L = garden.cell, rnd = mulberry32(hash(`trail${i}`)), N = 7;
  const [a, b] = [t.a, t.b], du = b[0] - a[0], dv = b[1] - a[1], len = Math.hypot(du, dv) || 1, nu = -dv / len, nv = du / len;
  const marks = (t.marks = new Path2D()), pebbles = (t.pebbles = new Path2D());
  t.stones = Array.from({ length: N }, (_, k) => {
    // Clear of the fence or the trail its ends meet
    const f = 0.08 + 0.84 * (k + 0.5 + (rnd() - 0.5) * 0.25) / N, off = (k % 2 ? 1 : -1) * L * 0.024 + (rnd() - 0.5) * L * 0.014;
    const u = a[0] + du * f + nu * off, v = a[1] + dv * f + nv * off, r = L * (0.033 + rnd() * 0.012), turn = rnd() * TAU, n = 6 + Math.floor(rnd() * 3);
    const pts = Array.from({ length: n }, (_, m) => {
      const th = turn + ((m + (rnd() - 0.5) * 0.45) / n) * TAU, rr = r * (0.8 + rnd() * 0.28);
      return isoAt(u + Math.cos(th) * rr, v + Math.sin(th) * rr);
    });
    // Straight sides between corners worn round
    const path = new Path2D(), near = (p, q, k) => ({ x: lerp(p.x, q.x, k), y: lerp(p.y, q.y, k) });
    pts.forEach((p, m) => {
      const prev = pts[(m + n - 1) % n], next = pts[(m + 1) % n], s = near(p, prev, 0.3), e = near(p, next, 0.3);
      m ? path.lineTo(s.x, s.y) : path.moveTo(s.x, s.y);
      path.quadraticCurveTo(p.x, p.y, e.x, e.y);
    });
    path.closePath();
    // Flecks in the stone, and now and then a crack across it
    for (let m = 0; m < 5; m++) {
      const th = rnd() * TAU, d = r * 0.6 * Math.sqrt(rnd()), q = isoAt(u + Math.cos(th) * d, v + Math.sin(th) * d), s = L * (0.0012 + rnd() * 0.0016);
      marks.moveTo(q.x + s, q.y); marks.ellipse(q.x, q.y, s, s * 0.6, 0, 0, TAU);
    }
    const crack = rnd() < 0.35 ? (() => {
      const th = rnd() * TAU, c = new Path2D(), at = (d, w) => isoAt(u + Math.cos(th) * d - Math.sin(th) * w, v + Math.sin(th) * d + Math.cos(th) * w);
      const p0 = at(-r * 0.7, 0), p1 = at(-r * 0.1, r * 0.12 * (rnd() - 0.5)), p2 = at(r * 0.45, r * 0.15 * (rnd() - 0.5));
      c.moveTo(p0.x, p0.y); c.lineTo(p1.x, p1.y); c.lineTo(p2.x, p2.y);
      return c;
    })() : null;
    return { u, v, r, at: isoAt(u, v), path, tone: rnd(), crack };
  });
  // Pebbles beside the stones, never on one
  for (let m = 0; m < 9; m++) {
    const f = 0.1 + rnd() * 0.8, off = (rnd() - 0.5) * L * 0.14, u = a[0] + du * f + nu * off, v = a[1] + dv * f + nv * off, s = L * (0.0035 + rnd() * 0.004);
    if (t.stones.some((st) => Math.hypot(u - st.u, v - st.v) < st.r * 1.25)) continue;
    const q = isoAt(u, v);
    pebbles.moveTo(q.x + s, q.y); pebbles.ellipse(q.x, q.y, s, s * 0.62, rnd() - 0.5, 0, TAU);
  }
  return t.stones;
}
// Each stone bedded in the lawn: shade round it where it sits, its edge
// showing towards the viewer, a flat top with a rim lit on its right and
// one in shade on its left, its own tone over it, then its flecks
function drawTrail(t, i) {
  const L = garden.cell, px = 1 / cam.k, thick = L * 0.008, o = L * 0.0035, stones = stonesOf(t, i);
  ctx.lineJoin = "round";
  ctx.save();
  ctx.translate(0, -thick * 0.9);
  ctx.fillStyle = ctx.strokeStyle = col("lawnDark", 0.6); ctx.lineWidth = L * 0.012;
  for (const s of stones) { ctx.fill(s.path); ctx.stroke(s.path); }
  ctx.fillStyle = col("stoneSide");
  for (const s of stones) ctx.fill(s.path);
  ctx.translate(0, thick / 2);
  for (const s of stones) ctx.fill(s.path);
  ctx.restore();
  for (const s of stones) {
    ctx.save();
    ctx.clip(s.path);
    ctx.fillStyle = col("stoneLit"); ctx.fill(s.path);
    ctx.translate(-o, -o * 0.5);
    ctx.fillStyle = col("stone"); ctx.fill(s.path);
    // The rim in shade: what the stone moved right and up leaves bare
    ctx.translate(o * 2, o);
    s.rim ??= (() => { const p = new Path2D(); p.rect(s.at.x - L, s.at.y - L, L * 2, L * 2); p.addPath(s.path); return p; })();
    ctx.fillStyle = col("stoneShade"); ctx.fill(s.rim, "evenodd");
    ctx.restore();
    ctx.fillStyle = col("stoneSide", 0.04 + s.tone * 0.22); ctx.fill(s.path);
  }
  ctx.fillStyle = col("stoneEdge", 1.4); ctx.fill(t.marks);
  ctx.strokeStyle = col("stoneEdge", 1.6); ctx.lineWidth = Math.max(L * 0.0012, 0.6 * px); ctx.lineCap = "round";
  for (const s of stones) if (s.crack) ctx.stroke(s.crack);
  ctx.strokeStyle = col("stoneEdge"); ctx.lineWidth = 0.8 * px;
  for (const s of stones) ctx.stroke(s.path);
  ctx.fillStyle = col("stoneSide"); ctx.fill(t.pebbles);
  ctx.save(); ctx.translate(o * 0.4, o * 0.5); ctx.fillStyle = col("stone"); ctx.fill(t.pebbles); ctx.restore();
}
// A fence's posts, back to front, as places in the picture. A fence on the
// platform's edge stands a little way in from it, and one that ends there
// ends at that line; where the edge turns inwards, two such fences reach
// on to meet
const FENCE = { high: 0.08, rails: [0.74, 0.36], inset: 0.016, step: 0.125 };
function fencePosts(f) {
  if (f.posts) return f.posts;
  const L = garden.cell, e = L * FENCE.inset, { r, c } = f.cell, has = (dr, dc) => !!garden.grid[r + dr]?.[c + dc];
  const [sr, sc] = SIDES[f.side], edge = !has(sr, sc), in0 = edge ? e : 0, cu = (c + 0.5) * L, cv = (r + 0.5) * L;
  let [a, b] = [f.a, f.b].map(([u, v]) => {
    // The side of the cell this end meets, and along the fence towards it
    const [pr, pc] = SIDES[sr ? (u < cu ? "left" : "right") : v < cv ? "back" : "front"];
    const on = !has(pr, pc) ? -e : edge && has(sr + pr, sc + pc) ? e : 0;
    return [u + pc * on - sc * in0, v + pr * on - sr * in0];
  });
  if (a[0] + a[1] > b[0] + b[1]) [a, b] = [b, a];
  const N = Math.max(3, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / (L * FENCE.step)) + 1), rnd = mulberry32(hash(`fence:${r}:${c}:${f.side}`));
  // Each post a little taller or shorter than the next, as hand-set posts
  // are, and each plank (two to a span) weathered or not
  return (f.posts = Array.from({ length: N }, (_, i) => ({ ...isoAt(lerp(a[0], b[0], i / (N - 1)), lerp(a[1], b[1], i / (N - 1))), k: 0.95 + rnd() * 0.1, worn: FENCE.rails.map(() => rnd() < 0.35) })));
}
// The light comes from the right and low, so a fence's shadow lies on the
// lawn to its left: each post's and each rail's, as one shape for all the
// fences, so shadows that cross are no darker
function drawFenceShadows() {
  const L = garden.cell;
  if (!garden.fenceShade) {
    const p = (garden.fenceShade = new Path2D()), reach = L * FENCE.high * 0.85;
    for (const f of garden.fences) fencePosts(f).forEach((at, i, posts) => {
      p.moveTo(at.x, at.y); p.lineTo(at.x - reach, at.y);
      const q = posts[i - 1];
      if (q) for (const h of FENCE.rails) { p.moveTo(q.x - reach * h, q.y); p.lineTo(at.x - reach * h, at.y); }
    });
  }
  ctx.save();
  ctx.clip(garden.top);
  // A soft edge round a darker core. Inside a tree the fences step back,
  // and their shadows with them
  const k = gardenView ? 1 : 0.4;
  ctx.lineCap = "round";
  ctx.lineWidth = L * 0.015; ctx.strokeStyle = col("lawnDark", 0.28 * k); ctx.stroke(garden.fenceShade);
  ctx.lineWidth = L * 0.007; ctx.strokeStyle = col("lawnDark", 0.5 * k); ctx.stroke(garden.fenceShade);
  ctx.restore();
}
// One side's fence: two rails of planks from post to post, their face lit
// where it looks right and in shade where it looks left, as the
// platform's sides are, some planks more weathered than others; then the
// posts over them, square, with a pointed cap, a crisp front corner and a
// foot darkened by the wet. Each colour is filled once for the whole fence
function drawFence(f) {
  ctx.save();
  gardenTransform();
  const L = garden.cell, px = 1 / cam.k, h = L * FENCE.high, w = Math.max(L * 0.0105, 1 * px), plank = Math.max(L * 0.014, 1.3 * px);
  // Inside a tree the fences step back with its neighbours
  if (!gardenView) ctx.globalAlpha = 0.4;
  const posts = fencePosts(f), lit = f.side === "left" || f.side === "right";
  const each = (fn) => { ctx.beginPath(); posts.forEach(fn); };
  const shape = (...pts) => { pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); };
  // A rail stops at each post's side, so nothing shows through a faded post
  const rails = (y, worn) => each((p, i) => {
    const q = posts[i - 1];
    if (!q) return;
    const t = Math.min(0.4, w / Math.abs(p.x - q.x)), x0 = lerp(q.x, p.x, t), y0 = lerp(q.y, p.y, t), x1 = lerp(p.x, q.x, t), y1 = lerp(p.y, q.y, t);
    FENCE.rails.forEach((at, k) => { if (!worn || p.worn[k]) { ctx.moveTo(x0, y0 + h * at + y); ctx.lineTo(x1, y1 + h * at + y); } });
  });
  ctx.lineCap = "butt";
  ctx.strokeStyle = col(lit ? "fenceLit" : "fence"); ctx.lineWidth = plank; rails(0); ctx.stroke();
  ctx.strokeStyle = col("fenceEdge", 0.35); rails(0, true); ctx.stroke();
  ctx.lineWidth = Math.max(L * 0.0022, 0.6 * px);
  ctx.strokeStyle = col("fenceTop"); rails(plank / 2); ctx.stroke();
  ctx.strokeStyle = col("fenceEdge"); rails(-plank / 2); ctx.stroke();
  // Where each post stands
  each((p) => { ctx.moveTo(p.x + w * 1.4, p.y); ctx.ellipse(p.x - w * 0.6, p.y, w * 2, w * 2 * ISO, 0, 0, TAU); });
  ctx.fillStyle = col("lawnDark", 0.6); ctx.fill();
  const d = w * ISO, top = (p) => h * p.k, foot = h * 0.16;
  each((p) => shape([p.x - w, p.y], [p.x, p.y - d], [p.x, p.y - d + top(p)], [p.x - w, p.y + top(p)]));
  ctx.fillStyle = col("fence"); ctx.fill();
  each((p) => {
    shape([p.x, p.y - d], [p.x + w, p.y], [p.x + w, p.y + top(p)], [p.x, p.y - d + top(p)]);
    shape([p.x - w, p.y + top(p)], [p.x, p.y - d + top(p)], [p.x, p.y + top(p) + w]);
  });
  ctx.fillStyle = col("fenceLit"); ctx.fill();
  each((p) => shape([p.x, p.y - d + top(p)], [p.x + w, p.y + top(p)], [p.x, p.y + top(p) + w]));
  ctx.fillStyle = col("fenceTop"); ctx.fill();
  // The foot, darker where the wet gets in, and the front corner
  each((p) => shape([p.x - w, p.y], [p.x, p.y - d], [p.x + w, p.y], [p.x + w, p.y + foot], [p.x, p.y - d + foot * 0.7], [p.x - w, p.y + foot]));
  ctx.fillStyle = col("fenceEdge", 0.45); ctx.fill();
  each((p) => { ctx.moveTo(p.x, p.y - d); ctx.lineTo(p.x, p.y - d + top(p)); });
  ctx.lineWidth = Math.max(L * 0.0012, 0.5 * px); ctx.strokeStyle = col("fenceEdge", 0.5); ctx.stroke();
  ctx.restore();
}

// ---------- Signs -----------------------------------------------------------------------------
// Built again only when the journeys change, so a snapshot keeps focus
function renderSigns() {
  const box = $("signs");
  const key = garden ? JSON.stringify(garden.trees.map((t) => [t.role, t.user, t.state, t.label, t.blocked])) : "";
  if (box.dataset.key !== key) {
    box.dataset.key = key;
    box.replaceChildren();
    if (garden) {
      for (const t of garden.trees) {
        // Who on a plank, the state under it: a tree names its whole journey,
        // so no sign has to be matched to a plot by where it stands
        const b = el("button", `sign tree${t.blocked ? " blocked" : ""}`);
        b.append(el("span", "sign-who", t.user), el("span", "sign-state", t.blocked ? `${t.state} (couldn’t get in)` : t.state));
        b.type = "button";
        b.dataset.role = t.role;
        b.setAttribute("aria-label", `${t.label}: open its tree`);
        if (t.blocked) b.title = "Pending: couldn’t get in";
        b.addEventListener("click", (e) => { e.stopPropagation(); enterTree(t.role); });
        b.addEventListener("pointerenter", () => setGardenHot(gardenTree(t.role)));
        b.addEventListener("pointerleave", () => setGardenHot(null));
        b.addEventListener("focus", () => setGardenHot(gardenTree(t.role)));
        b.addEventListener("blur", () => setGardenHot(null));
        box.append(b);
      }
    }
  }
  renderTapes();
  positionSigns();
}
function positionSigns() {
  positionTapes();
  if (!garden) return;
  const a = anchorAt();
  for (const s of $("signs").children) {
    const t = gardenTree(s.dataset.role);
    if (!t) continue;
    // In front of whatever lies or stands round its foot (ground.js)
    const p = toScreen(t.ox - a.x, t.oy - a.y + ((t.role === role ? model : t.model).low ?? 0));
    s.style.transform = `translate(${p.x}px,${p.y + 6}px) translateX(-50%)`;
  }
}

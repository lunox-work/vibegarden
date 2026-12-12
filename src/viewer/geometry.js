// ---------- Geometry -------------------------------------------------------------------------
// Every stem is a cubic: it leaves its parent along the parent's heading
// (c1) and arrives at its page turned a little towards the light (c2)
const bez = (s, t) => { const u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t; return { x: a * s.from.x + b * s.c1.x + c * s.c2.x + d * s.to.x, y: a * s.from.y + b * s.c1.y + c * s.c2.y + d * s.to.y }; };
const bezTan = (s, t) => {
  const u = 1 - t;
  const x = 3 * u * u * (s.c1.x - s.from.x) + 6 * u * t * (s.c2.x - s.c1.x) + 3 * t * t * (s.to.x - s.c2.x);
  const y = 3 * u * u * (s.c1.y - s.from.y) + 6 * u * t * (s.c2.y - s.c1.y) + 3 * t * t * (s.to.y - s.c2.y);
  const l = Math.hypot(x, y) || 1; return { x: x / l, y: y / l };
};
// Girth along a stem: a straight taper, except where a flare is set (the
// trunk), which swells into the ground over its lowest part
const radAt = (s, t) => lerp(s.r0, s.r1, t) * (1 + (s.flare ?? 0) * (1 - smooth(0, 0.22, t)));
// Length along a stem, by sampling
const curveLen = (s) => { let l = 0, p = s.from; for (let i = 1; i <= 24; i++) { const q = bez(s, i / 24); l += Math.hypot(q.x - p.x, q.y - p.y); p = q; } return l; };

// A tapered stem as a closed outline, grown to f of its length and to a
// share of its girth as it goes, with a rounded tip. A strip
// drawn along a stem (scale < 1) can ease in from nothing at its base, so
// where stems overlap at a fork no strip starts with a hard edge, or start
// partway up, at t0
function stemPath(path, s, f, widen, shift = 0, scale = 1, easeIn = false, t0 = 0) {
  const N = 24, left = [], right = [];
  for (let i = 0; i <= N; i++) {
    const t = t0 + (i / N) * (f - t0);
    const p = bez(s, t), d = bezTan(s, t);
    // The shift follows the stem's girth where it is, so a lit strip
    // tapers with its stem and meets the next stem's strip at a fork
    const rb = radAt(s, t) * widen, r = rb * scale * (easeIn ? smooth(0, 0.22, t) : 1), o = shift * rb;
    const nx = -d.y, ny = d.x;
    left.push([p.x + nx * (r + o), p.y + ny * (r + o)]);
    right.push([p.x - nx * (r - o), p.y - ny * (r - o)]);
  }
  path.moveTo(left[0][0], left[0][1]);
  for (const [x, y] of left) path.lineTo(x, y);
  const tip = bez(s, f), d = bezTan(s, f), rbt = radAt(s, f) * widen, rt = rbt * scale, ot = shift * rbt;
  path.arc(tip.x + -d.y * ot, tip.y + d.x * ot, Math.max(rt, 0.01), Math.atan2(d.x, -d.y), Math.atan2(d.x, -d.y) - Math.PI, true);
  for (let i = right.length - 1; i >= 0; i--) path.lineTo(right[i][0], right[i][1]);
  path.closePath();
}

// Part of a branch's curve, from its base to fraction f (de Casteljau)
function partCurve(g, s, f) {
  const L = (a, b) => ({ x: lerp(a.x, b.x, f), y: lerp(a.y, b.y, f) });
  const p01 = L(s.from, s.c1), p12 = L(s.c1, s.c2), p23 = L(s.c2, s.to);
  const p012 = L(p01, p12), p123 = L(p12, p23), end = L(p012, p123);
  g.moveTo(s.from.x, s.from.y);
  g.bezierCurveTo(p01.x, p01.y, p012.x, p012.y, end.x, end.y);
}

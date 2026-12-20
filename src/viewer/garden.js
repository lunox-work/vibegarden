// ---------- The garden: one tree, a person for each view of it -----------------------------------
// Decision: docs/architecture.md (one tree with a person round it for each user)
// The one tree (every journey's pages, model.js) stands on a round lawn
// from the first frame, so a journey that joins later only brings its
// person, never the ground. With more than one journey, round it on a ring
// of trodden grass stands a person for each user: Visitor, Member, Admin. Each person is a view of
// the tree. The people stay where they stand: a click takes the lens round
// the tree until it is behind them, and in over their shoulder to the tree
// as they see it, in one move. The lawn turns under the lens with the
// people on it; the tree and its ground
// face the lens. The camera works in the tree's own coordinates, its foot
// the origin, as it always has for one tree. The people themselves are
// drawn, walked and labelled in people.js
let garden = null;
let gardenHot = null;
const TREE_LABEL = canvas.getAttribute("aria-label");
// The ground is seen from above at an angle: its depth half its width
const ISO = 0.5;
// The lens: the angle round the tree the lawn is seen from, and its turn
// under way. Only the lens goes round; the people stay where they stand
let lensA = null, lensTw = null;
// A point on the ground round the tree's foot, as the lens sees it: a (0 in
// front, towards the viewer, a quarter turn to the right) at distance r
const flatAt = (a, r) => ({ x: Math.sin(a) * r, y: -Math.cos(a) * r * ISO });
// The same for a point on the lawn, at angle a round it, wherever the lens is
const ringAt = (a, r) => flatAt(a - (lensA ?? 0), r);
const wrapAngle = (a) => { a = (a + Math.PI) % TAU; if (a < 0) a += TAU; return a - Math.PI; };
// The garden is drawn on the stage's tree, never docked beside an open page
// The lawn stays under the tree beside an open page too, where the tree
// waits in the home button; the people fade from it (peopleK, people.js)
const gardenShown = () => !!garden;
// Anyone standing on the lawn: there is more than one journey
function peopleShown() { return !!garden?.people.length; }

// The users, in the journeys' order, each with their journeys
function gardenUsers() {
  const users = [];
  for (const r of journeyOrder(graph.roles)) {
    const user = journeyUser(r);
    let u = users.find((x) => x.user === user);
    if (!u) users.push((u = { user, roles: [] }));
    u.roles.push(r);
  }
  return users;
}
// The state each user was last seen in this visit, so their person goes
// back to it (personRole)
const lastState = new Map();
const gardenPerson = (name) => garden?.people.find((p) => p.roles.includes(name)) ?? null;
// The person whose view is open: the one standing in front
const frontPerson = () => gardenPerson(role) ?? garden?.people[0] ?? null;
// The journey a person stands for: the open one if it is theirs, else the
// state they were last in, else their first
function personRole(p) {
  if (p.roles.includes(role)) return role;
  const last = lastState.get(p.user);
  return p.roles.includes(last) ? last : p.roles[0];
}

// How tall a person stands beside this tree: a little over half the trunk
// below the first fork, so a person reads as a person and the tree as a tree
const personHeight = (m) => (m && !m.empty ? clamp(m.root.pos.y * 0.9, 40, 86) : 50);
// How far round the trunk what lies on the ground reaches, on the ground
function groundReach(m) {
  let reach = 0;
  for (const f of m?.ground ?? []) {
    const rest = f.lie.rest;
    if (f.lie.kind === "sapling") { if (rest) reach = Math.max(reach, Math.hypot(rest.x, rest.y / ISO) + (f.lie.box.x1 - f.lie.box.x0) * 0.5); continue; }
    for (const k of offUnder(f)) for (const q of [k.pos, k.from]) reach = Math.max(reach, Math.hypot(q.x, q.y / ISO));
  }
  return reach;
}

// The people, the ring and the lawn, from the users and the one tree. People
// keep their places by user; one who moves to another place on the ring
// walks there. One journey has the lawn and no people
function layoutGarden() {
  if (!model) {
    garden = null;
    setGardenHot(null);
    renderSigns();
    return;
  }
  // The people and the lawn are sized by the tree, the same whoever looks
  const tree = model;
  const now = moveStart(), users = oneTree() ? gardenUsers() : [], old = garden?.people ?? [];
  const open = graph.roles.find((r) => r.name === role);
  if (open) lastState.set(journeyUser(open), role);
  const h = personHeight(tree), reach = groundReach(tree);
  const b = tree.empty ? { minX: -130, maxX: 130, maxY: 220 } : tree.bounds;
  const crown = Math.max(-b.minX, b.maxX);
  // The ring is clear of the crown's foot and of whatever lies round it; it
  // only grows while the same people stand on it, so a tree that shrinks
  // never pulls everyone in after it
  const same = garden && garden.people.length === users.length && garden.people.every((p, i) => p.user === users[i].user);
  const R = Math.max(crown * 0.7, reach + h * 1.1, h * 3, same ? garden.R : 0);
  const lawnR = R + h * 1.15;
  const people = users.map((u, i) => {
    const was = old.find((p) => p.user === u.user);
    const p = was ?? { user: u.user, seed: hash(u.user), born: null, a: null, r: null, tw: null, walk: 0, stride: 0, hov: 0, wave: 0, alpha: 1, grey: null, unlockT0: null, shakeT0: null };
    p.roles = u.roles.map((r) => r.name);
    p.slot = i;
    p.role = personRole(p);
    const r = graph.roles.find((x) => x.name === p.role);
    p.state = journeyState(r);
    p.label = r.label ?? roleLabel(r);
    p.blocked = u.roles.every((x) => x.status === "blocked");
    // Where this journey's pictures are (role.filling): said on the plank
    p.filling = fillingOf(r);
    p.why = r.filling?.why ?? null;
    // Locked: none of this user's journeys can be opened until a sign-in
    // gets in (tape.js)
    const locked = u.roles.every((x) => taped(x.name));
    p.unlocked = !!was?.locked && !locked;
    // One who comes to need a sign-in: the padlock drops onto them
    if (was && !was.locked && locked && !reduceMotion) p.lockT0 = now;
    if (p.unlocked && !reduceMotion) p.unlockT0 = now;
    p.locked = locked;
    if (p.grey == null) p.grey = locked ? 1 : 0;
    return p;
  });
  // Evenly round the tree, each in their place by the users' order; one
  // whose place changes (a user joins or goes) walks there. The lens stands
  // behind the person of the open journey. With an even number the one
  // opposite would stand right behind the trunk, so the lens is turned a
  // little off them, the same for everyone
  const step = TAU / Math.max(1, people.length), front = people.find((p) => p.roles.includes(role)) ?? people[0];
  const skew = people.length % 2 ? 0 : -Math.min(step * 0.22, 0.32);
  const lens = front ? wrapAngle(front.slot * step - skew) : lensA ?? 0;
  for (const p of people) {
    p.home = wrapAngle(p.slot * step);
    // Where they stand as the lens will see them, once it is round
    p.goal = wrapAngle(p.home - lens);
    if (p.a == null) p.a = p.home;
    else turnPerson(p, p.home, now);
  }
  if (lensA == null) lensA = lens;
  else turnLens(lens, now);
  const fresh = !garden;
  garden = { people, step, skew, h, R, lawnR, thick: clamp(lawnR * 0.045, 9, 26), lawn: garden?.lawnR === lawnR ? garden.lawn : null };
  if (gardenHot) gardenHot = garden.people.find((p) => p.user === gardenHot.user) ?? null;
  // A first garden: people rise out of the lawn one after another as the
  // wood reaches the crown; one who joins later rises at once, and the
  // first people on a lawn that stood empty one after another from now
  const first = !old.length;
  for (const p of people) if (p.born == null) p.born = fresh ? growStart + GROW_MS * 0.55 + p.slot * 150 : now + (first ? p.slot * 150 : 0);
  renderSigns();
}
// A person walks round the ring to angle goal, the short way, over a time
// scaled by how far it is: about a second for half the ring
function turnPerson(p, goal, now) {
  const from = p.a, delta = wrapAngle(goal - from);
  if (Math.abs(delta) < 1e-4) { p.tw = null; p.a = goal; return; }
  if (reduceMotion) { p.a = goal; p.tw = null; return; }
  p.tw = { from, delta, t0: now, dur: 520 + 620 * (Math.abs(delta) / Math.PI) };
}
// The lens goes round to angle goal, the short way, over a time scaled by
// how far it is; a turn that takes over from one going the same way leaves
// as fast as that one was going (carryOn, camera.js)
function turnLens(goal, now) {
  const delta = wrapAngle(goal - lensA);
  if (lensTw && Math.abs(wrapAngle(lensTw.from + lensTw.delta - goal)) < 1e-4) return;
  if (Math.abs(delta) < 1e-4 || reduceMotion) { lensA = goal; lensTw = null; treeNeedsPaint = true; return; }
  const going = lensTw && Math.sign(lensTw.delta) === Math.sign(delta) ? lensTw : null;
  const way = carryOn(going, now, 700 + 600 * (Math.abs(delta) / Math.PI));
  lensTw = { from: lensA, delta, t0: now, dur: way.dur, ease: way.ease };
  treeNeedsPaint = true;
}
// Moves the lens on, once a frame
function stepLens(now) {
  if (!lensTw) return false;
  const t = clamp((now - lensTw.t0) / lensTw.dur, 0, 1);
  lensA = lensTw.from + lensTw.delta * lensTw.ease(t);
  if (t >= 1) { lensA = wrapAngle(lensTw.from + lensTw.delta); lensTw = null; }
  return true;
}

// The tree is fitted with the whole lawn under it, its near edge and the
// soil below that in view, never cut off at the foot of the frame; the
// person looking at it stands on the lawn, where the lens has gone round to
function gardenBounds(b) {
  if (!garden) return b;
  const g = garden, L = g.lawnR, deep = L * ISO;
  const out = { minX: Math.min(b.minX, -L), maxX: Math.max(b.maxX, L), minY: Math.min(b.minY, -deep - g.thick * 1.1), maxY: Math.max(b.maxY, deep) };
  if (!peopleShown()) return out;
  const at = flatAt(g.skew ?? 0, g.R);
  return { minX: Math.min(out.minX, at.x - g.h * 0.4), maxX: Math.max(out.maxX, at.x + g.h * 0.4), minY: Math.min(out.minY, at.y - g.h * 0.16), maxY: out.maxY };
}

// The person under a screen point: the nearest one whose figure is there,
// since a nearer one is drawn over those behind
function personAt(sx, sy) {
  if (!garden || mode !== "tree" || peopleK < 0.5 || bedOpen) return null;
  const h = garden.h;
  for (const p of [...garden.people].sort((a, b) => ringAt(a.a, a.r ?? garden.R).y - ringAt(b.a, b.r ?? garden.R).y)) {
    const at = ringAt(p.a, p.r ?? garden.R), lo = toScreen(at.x - h * 0.26, at.y - h * 0.06), hi = toScreen(at.x + h * 0.26, at.y + h * (p.locked ? 1.3 : 1.05));
    if (sx >= lo.x && sx <= hi.x && sy >= hi.y && sy <= lo.y) return p;
  }
  return null;
}
// Switching journeys turns the lens; the tree stays as it is but for its marks.
function enterTree(name) {
  if (name === role) return;
  noteAddress(true);
  keepJourney(name);
  setGardenHot(null);
  setRole(name, { keep: true });
  const left = lensTw ? lensTw.t0 + lensTw.dur - moveStart() : 0;
  flyTo(fitView, left > 200 ? left : undefined);
}
const hereOnly = (p) => p === frontPerson();
function setGardenHot(p) {
  if (p === gardenHot) return;
  gardenHot = p;
  stage.classList.toggle("on-tree", !!p && !hereOnly(p));
  for (const b of $("signs").querySelectorAll(".sign.person")) b.classList.toggle("hot", b.dataset.user === p?.user);
  treeNeedsPaint = true;
}

// A person clicked: their view, or, for one who needs a sign-in, the
// sign-in (tape.js) after the padlock shakes
function choosePerson(p) {
  if (!p) return;
  enterTree(p.role);
  if (!p.locked) return;
  p.shakeT0 = performance.now();
  treeNeedsPaint = true;
  askSignin(p.role);
}

// ---------- The lawn ------------------------------------------------------------------------------
// One round slab of turf under the tree, lit from the right: a soft shadow
// on the paper to its left, soil round the half that faces the viewer with
// the turf's uneven edge hanging over it, a lawn lighter at the back with
// pools of light and shade, short blades and tufts of grass, a ring of
// trodden grass where the people walk, and a pale lip
function worldTransform() {
  ctx.setTransform(cam.k * DPR, 0, 0, -cam.k * DPR, (W / 2 - cam.x * cam.k) * DPR, (H / 2 + cam.y * cam.k) * DPR);
}
// The top, earth underneath it, and uneven lip of a raised piece of turf.
function turfShape(rx, ry, thick, rnd) {
  const top = new Path2D();
  top.ellipse(0, 0, rx, ry, 0, 0, TAU);
  // The near half's side, from the right edge round the front to the left
  const side = new Path2D();
  side.ellipse(0, 0, rx, ry, 0, 0, -Math.PI, true);
  side.lineTo(-rx, -thick);
  side.ellipse(0, -thick, rx, ry, 0, -Math.PI, 0, false);
  side.closePath();
  // The turf's edge, uneven where it hangs over the soil
  const sod = new Path2D(), n = 64, drop = thick * 0.24;
  sod.ellipse(0, 0, rx, ry, 0, 0, -Math.PI, true);
  for (let i = n; i >= 0; i--) {
    const th = -Math.PI * (i / n), m = -Math.PI * ((i + 0.5) / n);
    const x = Math.cos(th) * rx, y = Math.sin(th) * ry, mx = Math.cos(m) * rx, my = Math.sin(m) * ry;
    if (i === n) sod.lineTo(x, y - drop);
    else sod.quadraticCurveTo(mx, my - drop * (1.25 + rnd() * 0.7), x, y - drop * (0.8 + rnd() * 0.3));
  }
  sod.closePath();
  return { rx, ry, thick, top, side, sod };
}

// The lawn's shapes, laid out once for its size; gradients made again when
// the palette moves
function lawnOf() {
  const g = garden;
  if (g.lawn) return g.lawn;
  const L = g.lawnR, rnd = mulberry32(hash(`lawn:${graph.name}`));
  const surface = turfShape(L, L * ISO, g.thick, rnd);
  // Pools of light and shade, laid flat on the lawn, kept off its edge.
  // They and the grass are kept in the lawn's own coordinates (gx across,
  // gz towards the viewer at a lens of 0), drawn once from the lawn's seed,
  // so they turn with it under the lens and are the same at every visit
  const pools = Array.from({ length: 9 }, (_, i) => {
    const rad = L * (0.16 + rnd() * 0.12), d = rnd() * (L - rad * 1.1), th = rnd() * TAU;
    return { gx: Math.cos(th) * d, gz: Math.sin(th) * d, rad, tone: i % 2 ? "lawnLit" : "lawnDark" };
  });
  // Grass: short blades all over, and tufts of longer ones, each blade a
  // tapered shape in one of four greens, with a little shade at its foot;
  // thicker towards the edge, where no one walks; no tufts at the trunk's
  // foot or on the trodden ring. A blade stands up on the screen wherever
  // the lens is, so only where each one stands turns
  const flecks = [], tufts = [];
  const onPath = (r) => Math.abs(r - g.R) < g.h * 0.3;
  const trunk = (r) => r < (treeModel()?.rMax ?? 10) * 3.2;
  const fleck = (gx, gz) => {
    const hh = L * (0.006 + rnd() * 0.006), lean = (rnd() - 0.5) * hh, k = rnd() < 0.55 ? 0 : 1;
    flecks.push({ gx, gz, hh, lean, k, two: rnd() < 0.5 });
  };
  const tuft = (gx, gz, size) => {
    const k = 4 + Math.floor(rnd() * 4), blades = [];
    for (let j = 0; j < k; j++) {
      const f = j / (k - 1) - 0.5, dx = f * size * 0.5 + (rnd() - 0.5) * size * 0.08;
      const hh = size * (1 - Math.abs(f) * 0.7) * (0.7 + rnd() * 0.45), lean = f * size * 0.9 + (rnd() - 0.5) * size * 0.25;
      blades.push({ dx, hh, lean, k: clamp(Math.round(2.6 - Math.abs(f) * 4 + (rnd() - 0.5) * 1.6), 0, 3) });
    }
    tufts.push({ gx, gz, size, blades });
  };
  const polar = (th, rr) => [Math.cos(th) * rr, Math.sin(th) * rr];
  const count = clamp(Math.round((L * L) / 340), 300, 1400);
  for (let i = 0; i < count; i++) { const th = rnd() * TAU, rr = Math.sqrt(rnd()) * L * 0.97; if (!trunk(rr)) fleck(...polar(th, rr)); }
  for (let i = 0; i < count / 12; i++) { const th = rnd() * TAU, rr = Math.sqrt(rnd()) * L * 0.95; if (!trunk(rr) && !onPath(rr)) tuft(...polar(th, rr), L * (0.018 + rnd() * 0.012)); }
  // Round the edge, a little way in from it
  for (let i = 0; i < 70; i++) {
    const th = (i + rnd()) / 70 * TAU, rr = L * (0.93 - rnd() * 0.04);
    if (rnd() < 0.75) tuft(...polar(th, rr), L * (0.02 + rnd() * 0.014));
  }
  // Along both sides of the trodden ring, where feet don't reach
  for (let i = 0; i < 40; i++) {
    const th = (i + rnd()) / 40 * TAU, rr = g.R + (rnd() < 0.5 ? -1 : 1) * g.h * (0.36 + rnd() * 0.12);
    if (rnd() < 0.55) tuft(...polar(th, rr), g.h * (0.08 + rnd() * 0.05));
  }
  return (g.lawn = { ...surface, pools, flecks, tufts, grassA: null, poolsK: -1 });
}
// A point in the lawn's own coordinates as the lens sees it now
function lensProject(gx, gz) {
  const c = Math.cos(lensA ?? 0), s = Math.sin(lensA ?? 0);
  return [gx * c + gz * s, (gz * c - gx * s) * ISO];
}
// The grass's paths for where the lens is: made again only when it has
// moved, so a lawn at rest costs nothing to keep
function lawnGrass(lawn) {
  if (lawn.fleckPaths && lawn.grassA === lensA) return lawn;
  lawn.grassA = lensA;
  const blades = [new Path2D(), new Path2D(), new Path2D(), new Path2D()], flecks = [new Path2D(), new Path2D()], shade = new Path2D();
  for (const f of lawn.flecks) {
    const [x, y] = lensProject(f.gx, f.gz), p = flecks[f.k];
    p.moveTo(x, y); p.lineTo(x + f.lean, y + f.hh);
    if (f.two) { p.moveTo(x + f.hh * 0.4, y); p.lineTo(x + f.hh * 0.6 - f.lean * 0.5, y + f.hh * 0.8); }
  }
  for (const t of lawn.tufts) {
    const [x, y] = lensProject(t.gx, t.gz), size = t.size, w = size * 0.075;
    shade.moveTo(x + size * 0.55, y); shade.ellipse(x, y, size * 0.55, size * 0.2, 0, 0, TAU);
    for (const b of t.blades) {
      const bx = x + b.dx, p = blades[b.k];
      p.moveTo(bx - w, y);
      p.quadraticCurveTo(bx - w + b.lean * 0.15, y + b.hh * 0.6, bx + b.lean, y + b.hh);
      p.quadraticCurveTo(bx + w + b.lean * 0.3, y + b.hh * 0.5, bx + w, y);
      p.closePath();
    }
  }
  Object.assign(lawn, { blades, fleckPaths: flecks, shade });
  return lawn;
}
function drawTurfSurface({ rx, ry, thick, top, side, sod }, soft = 0) {
  // The shadow on the paper, soft, to the left and under
  ctx.save();
  ctx.translate(-rx * 0.035, -thick * 1.25);
  ctx.scale(1, ry / rx);
  const sh = ctx.createRadialGradient(0, 0, rx * 0.9, 0, 0, rx * 1.07);
  sh.addColorStop(0, col("liftShadow", 0.9 * (1 - soft))); sh.addColorStop(0.5, col("liftShadow", 0.45 * (1 - soft))); sh.addColorStop(1, col("liftShadow", 0));
  ctx.fillStyle = sh;
  ctx.beginPath(); ctx.arc(0, 0, rx * 1.07, 0, TAU); ctx.fill();
  ctx.restore();
  // Soil round the near half, the side facing right lit, darker low down
  const soil = ctx.createLinearGradient(-rx, 0, rx, 0);
  soil.addColorStop(0, col("bedSide")); soil.addColorStop(0.55, col("bedSide")); soil.addColorStop(1, col("bedSideLit"));
  ctx.fillStyle = soil; ctx.fill(side);
  ctx.save();
  ctx.clip(side);
  ctx.translate(0, -thick * 0.55);
  ctx.fillStyle = col("bedDeep");
  ctx.beginPath(); ctx.ellipse(0, -thick, rx, ry, 0, -Math.PI, 0); ctx.lineTo(rx, -thick * 3); ctx.lineTo(-rx, -thick * 3); ctx.closePath(); ctx.fill();
  ctx.restore();
  const turf = ctx.createLinearGradient(-rx, 0, rx, 0);
  turf.addColorStop(0, col("turf")); turf.addColorStop(0.55, col("turf")); turf.addColorStop(1, col("turfLit"));
  ctx.fillStyle = turf; ctx.fill(sod);
  // The lawn, lighter at the back
  if (soft > 0) {
    ctx.save();
    ctx.scale(1, ry / rx);
    const fill = ctx.createRadialGradient(0, 0, rx * 0.55, 0, 0, rx);
    fill.addColorStop(0, col("bedTop"));
    fill.addColorStop(0.82, col("bedTop", 1 - 0.1 * soft));
    fill.addColorStop(1, col("bedTop", 1 - soft));
    ctx.fillStyle = fill;
    ctx.beginPath(); ctx.arc(0, 0, rx, 0, TAU); ctx.fill();
    ctx.restore();
  }
  ctx.save();
  ctx.globalAlpha *= 1 - soft;
  const lawnFill = ctx.createLinearGradient(0, ry, 0, -ry);
  lawnFill.addColorStop(0, col("bedBack")); lawnFill.addColorStop(1, col("bedTop"));
  ctx.fillStyle = lawnFill; ctx.fill(top);
  ctx.restore();
}
function drawLawnDetails(lawn, px) {
  const g = garden, L = g.lawnR;
  if (lawn.poolsK !== nightK) {
    lawn.poolsK = nightK;
    for (const p of lawn.pools) {
      p.fill = ctx.createRadialGradient(0, 0, 0, 0, 0, p.rad);
      p.fill.addColorStop(0, col(p.tone, 0.34)); p.fill.addColorStop(0.5, col(p.tone, 0.16)); p.fill.addColorStop(1, col(p.tone, 0));
    }
  }
  ctx.save();
  ctx.clip(lawn.top);
  for (const p of lawn.pools) {
    const [x, y] = lensProject(p.gx, p.gz);
    ctx.save(); ctx.translate(x, y); ctx.scale(1, ISO);
    ctx.fillStyle = p.fill; ctx.beginPath(); ctx.arc(0, 0, p.rad, 0, TAU); ctx.fill();
    ctx.restore();
  }
  // A trodden ring where the people walk
  ctx.strokeStyle = col("lawnDark", 0.32); ctx.lineWidth = g.h * 0.46;
  ctx.beginPath(); ctx.ellipse(0, 0, g.R, g.R * ISO, 0, 0, TAU); ctx.stroke();
  ctx.restore();
  // Grass, too small to see on a lawn drawn small
  if (L * 0.018 * cam.k >= 1.1) {
    lawnGrass(lawn);
    ctx.lineCap = "butt";
    ctx.lineWidth = Math.max(L * 0.0026, 0.6 * px);
    ctx.strokeStyle = col("grass1", 0.5); ctx.stroke(lawn.fleckPaths[0]);
    ctx.strokeStyle = col("grass3", 0.75); ctx.stroke(lawn.fleckPaths[1]);
    ctx.fillStyle = col("lawnDark", 0.45); ctx.fill(lawn.shade);
    for (let i = 0; i < 4; i++) { ctx.fillStyle = col(`grass${i}`); ctx.fill(lawn.blades[i]); }
  }
}
// With a page open the tree alone is in its button in the bar: the lawn goes
// as the people do
function drawLawn() {
  if (peopleK <= 0) return;
  const lawn = lawnOf(), px = 1 / cam.k;
  ctx.save();
  ctx.globalAlpha = peopleK;
  worldTransform();
  drawTurfSurface(lawn);
  drawLawnDetails(lawn, px);
  ctx.strokeStyle = col("bedLip"); ctx.lineWidth = 1.2 * px;
  ctx.stroke(lawn.top);
  ctx.restore();
}
// ---------- Drawing ---------------------------------------------------------------------------------
// The lawn and the people behind the trunk, before the tree; the people in
// front after it (draw-tree.js)
function drawGardenBack(now, turf = true) {
  stepPeople(now);
  if (turf) drawLawn();
  for (const p of peopleBy(now, true)) drawPerson(p, now, { lock: false });
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
}
function drawGardenFront(now) {
  for (const p of peopleBy(now, false)) drawPerson(p, now);
  // A padlock over someone behind the trunk is never lost in the crown
  for (const p of peopleBy(now, true)) drawPerson(p, now, { lockOnly: true });
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  positionSigns();
}
// The people behind the trunk or in front of it, the furthest first
function peopleBy(now, behind) {
  return garden.people.filter((p) => (ringAt(p.a, p.r ?? garden.R).y >= -garden.h * 0.05) === behind).sort((a, b) => ringAt(b.a, b.r ?? garden.R).y - ringAt(a.a, a.r ?? garden.R).y);
}

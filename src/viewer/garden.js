// ---------- The garden: one tree, a person for each view of it -----------------------------------
// Spec: docs/specs/2026-12-14-one-tree-design.md
// With more than one journey the one tree (every journey's pages, model.js)
// stands on a round lawn, and round it, on a ring of trodden grass, stands
// a person for each user: Visitor, Member, Admin. Each person is a view of
// the tree. A click turns the ring until they stand in front, facing it,
// and the camera goes in over their shoulder to the tree as they see it.
// The camera works in the tree's own coordinates, its foot the origin, as
// it always has for one tree. The people themselves are drawn, walked and
// labelled in people.js
let garden = null;
// Which view: everyone round the tree, or one person's view of it
let gardenView = false;
// The person a pointer is over, and when the camera's flight out ends
let gardenHot = null, gardenFlight = 0;
let gardenCanvas = null;
// A view changing: the last view's tree drawn over the new one, fading,
// while the new one's leaves grow in
let povFx = null;
// The person last asked to sign in: once they get in, their view opens
let gardenAsked = null;
const POV_MS = reduceMotion ? 0 : 650;
const TREE_LABEL = canvas.getAttribute("aria-label");
const GARDEN_LABEL = "Your app's sitemap as one tree, with a person round it for each view of it";
// The ground is seen from above at an angle: its depth half its width
const ISO = 0.5;
// A point on the ground round the tree's foot: a (0 in front, towards the
// viewer, a quarter turn to the right) at distance r
const ringAt = (a, r) => ({ x: Math.sin(a) * r, y: -Math.cos(a) * r * ISO });
const wrapAngle = (a) => { a = (a + Math.PI) % TAU; if (a < 0) a += TAU; return a - Math.PI; };
// The garden is drawn on the stage's tree, never docked beside an open page
// The lawn stays under the tree beside an open page too, where the tree
// waits in the home button; the people fade from it (peopleK, people.js)
const gardenShown = () => !!garden;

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
// walks there
function layoutGarden() {
  if (!oneTree() || !model) {
    garden = null;
    setGardenView(false);
    renderSigns();
    return;
  }
  const now = moveStart(), users = gardenUsers(), old = garden?.people ?? [], fresh0 = !garden;
  const open = graph.roles.find((r) => r.name === role);
  if (open) lastState.set(journeyUser(open), role);
  // Round the whole tree, even while a sapling is seen up close
  const m = treeModel(), h = personHeight(m), reach = groundReach(m);
  const b = m.empty ? { minX: -130, maxX: 130, maxY: 220 } : m.bounds;
  const crown = Math.max(-b.minX, b.maxX);
  // The ring is clear of the crown's foot and of whatever lies round it; it
  // only grows while the same people stand on it, so a tree that shrinks
  // never pulls everyone in after it
  const same = garden && garden.people.length === users.length && garden.people.every((p, i) => p.user === users[i].user);
  const R = Math.max(crown * 0.7, reach + h * 1.1, h * 3, same ? garden.R : 0);
  // In a person's view they walk in towards the tree, to just outside what
  // lies on the ground in front of it
  const near = Math.min(R, Math.max(reach + h * 0.6, h * 1.6));
  const lawnR = R + h * 1.15;
  const people = users.map((u, i) => {
    const was = old.find((p) => p.user === u.user);
    const p = was ?? { user: u.user, seed: hash(u.user), born: null, a: null, r: null, tw: null, walk: 0, stride: 0, hov: 0, wave: 0, look: 0, bk: -1, alpha: 1, grey: null, unlockT0: null, shakeT0: null };
    p.roles = u.roles.map((r) => r.name);
    p.slot = i;
    p.role = personRole(p);
    const r = graph.roles.find((x) => x.name === p.role);
    p.state = journeyState(r);
    p.label = r.label ?? roleLabel(r);
    p.blocked = u.roles.every((x) => x.status === "blocked");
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
  // Evenly round the tree, the person of the open journey in front. With
  // an even number the one opposite would stand right behind the trunk, so
  // the ring is turned a little, the same for everyone
  const step = TAU / people.length, front = people.find((p) => p.roles.includes(role)) ?? people[0];
  const skew = people.length % 2 ? 0 : -Math.min(step * 0.22, 0.32);
  for (const p of people) {
    const goal = wrapAngle((p.slot - front.slot) * step + skew);
    p.goal = goal;
    if (p.a == null) p.a = goal;
    else turnPerson(p, goal, now);
  }
  const fresh = !garden;
  // The app's name on its placard beside the trunk, rising with the first
  // people; it keeps its place, and works out a new one, in placard.js
  const placard = garden?.placard ?? { born: fresh0 ? growStart + GROW_MS * 0.55 : now };
  garden = { people, step, skew, h, R, near, lawnR, placard, thick: clamp(lawnR * 0.045, 9, 26), lawn: garden?.lawnR === lawnR ? garden.lawn : null };
  if (gardenHot) gardenHot = garden.people.find((p) => p.user === gardenHot.user) ?? null;
  // A first garden: people rise out of the lawn one after another as the
  // wood reaches the crown; one who joins later rises at once
  for (const p of people) if (p.born == null) p.born = fresh ? growStart + GROW_MS * 0.55 + p.slot * 150 : now;
  // One who was asked to sign in and now gets in: their view opens once
  // the colour has come in
  for (const p of people) if (p.unlocked && gardenAsked === p.user) {
    gardenAsked = null;
    clearTimeout(layoutGarden.later);
    layoutGarden.later = setTimeout(() => { if (garden && mode === "tree" && gardenView && !gardenPerson(p.role)?.locked) enterTree(p.role); }, reduceMotion ? 0 : 1050);
  }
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
// When the people now walking get where they are going
const turnEnds = () => Math.max(0, ...(garden?.people ?? []).map((p) => (p.tw ? p.tw.t0 + p.tw.dur : 0)));

// What everyone's view frames: the lawn, the people and the tree, in the
// tree's units, and the room kept round it in screen pixels (planks under
// the people in front)
function gardenBox() {
  if (!garden) return model && !model.empty ? treeBox() : null;
  const m = treeModel(), g = garden, top = m && !m.empty ? m.bounds.maxY : g.h * 4;
  const b = { minX: -g.lawnR, maxX: g.lawnR, minY: -g.lawnR * ISO - g.thick - 4, maxY: Math.max(top, g.R * ISO + g.h * 1.4) };
  return { b, top: 34, side: free.x1 - free.x0 < 520 ? 8 : 30, bottom: 44 };
}
function gardenFit() {
  if (!garden) return fitView();
  const fw = free.x1 - free.x0, fh = free.y1 - free.y0;
  const { b, top: padTop, side: padSide, bottom: padBottom } = gardenBox();
  const k = clamp(Math.min((fw - padSide * 2) / (b.maxX - b.minX), (fh - padTop - padBottom) / (b.maxY - b.minY)), 0.04, 2.2);
  return centreAt({ x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 }, (free.x0 + free.x1) / 2, (free.y0 + padTop + free.y1 - padBottom) / 2, k);
}
// In a person's view the tree is fitted with the person looking at it, who
// stands at the foot of the frame
function personBounds(b) {
  // Up close to a sapling, the person waits by the tree behind it
  if (!garden || model?.sapling) return b;
  const g = garden, at = ringAt(g.skew ?? 0, g.near);
  return { minX: Math.min(b.minX, at.x - g.h * 0.4), maxX: Math.max(b.maxX, at.x + g.h * 0.4), minY: Math.min(b.minY, at.y - g.h * 0.16), maxY: b.maxY };
}

// The person under a screen point: the nearest one whose figure is there,
// since a nearer one is drawn over those behind
function personAt(sx, sy) {
  if (!garden || mode !== "tree" || peopleK < 0.5 || model?.sapling || saplingFx) return null;
  const h = garden.h;
  for (const p of [...garden.people].sort((a, b) => ringAt(a.a, a.r ?? garden.R).y - ringAt(b.a, b.r ?? garden.R).y)) {
    const at = ringAt(p.a, p.r ?? garden.R), lo = toScreen(at.x - h * 0.26, at.y - h * 0.06), hi = toScreen(at.x + h * 0.26, at.y + h * (p.locked ? 1.3 : 1.05));
    if (sx >= lo.x && sx <= hi.x && sy >= hi.y && sy <= lo.y) return p;
  }
  return null;
}
// Whether a screen point is on the tree (its crown and trunk), for a click
// into the view of the person in front
function onTree(sx, sy) {
  if (!model || model.empty || model.sapling) return false;
  const b = model.bounds, lo = toScreen(b.minX, 0), hi = toScreen(b.maxX, b.maxY);
  return sx >= lo.x && sx <= hi.x && sy >= hi.y && sy <= lo.y;
}
function setGardenHot(p) {
  if (p === gardenHot) return;
  gardenHot = p;
  stage.classList.toggle("on-tree", !!p);
  for (const b of $("signs").querySelectorAll(".sign.person")) b.classList.toggle("hot", b.dataset.user === p?.user);
  treeNeedsPaint = true;
}

function setGardenView(on) {
  on = on && !!garden;
  app.dataset.view = on ? "garden" : "tree";
  canvas.setAttribute("aria-label", on ? GARDEN_LABEL : TREE_LABEL);
  if (on === gardenView) return;
  gardenView = on;
  setGardenHot(null);
  if (on) {
    // Nothing on the tree is in hand while everyone shows
    setHotSection(null);
    focusSec = null;
    hidePeek();
    if (selected) select(null);
  }
  renderTrail();
  positionTapes();
  noteAddress();
  treeNeedsPaint = true;
}
// Into the tree as one person sees it: they walk round to the front as the
// tree changes to their view, and the camera goes in as they arrive
function enterTree(name) {
  meet();
  noteAddress(true);
  keepJourney(name);
  if (name !== role) setRole(name, { keep: true });
  setGardenView(false);
  userMovedCamera = false;
  clearTimeout(enterTree.later);
  const wait = Math.max(0, turnEnds() - 380 - performance.now());
  if (!wait) { flyTo(fitView); return; }
  // Meanwhile the camera holds still, so the turn is seen
  camAnim = null;
  enterTree.later = setTimeout(() => { if (!gardenView && mode === "tree" && role === name && !userMovedCamera) flyTo(fitView); }, wait);
}
// Out to everyone round the tree
function leaveTree() {
  if (!garden) return;
  // Up close to a sapling: back to the tree first, then out
  if (model?.sapling || saplingFx) { closeSapling({ then: leaveTree }); return; }
  noteAddress(true);
  clearTimeout(enterTree.later);
  setGardenView(true);
  userMovedCamera = false;
  flyTo(gardenFit);
  gardenFlight = performance.now() + (camAnim?.dur ?? 0);
}
// A person clicked: their view, or, for one who needs a sign-in, the
// sign-in (tape.js) after the padlock shakes
function choosePerson(p) {
  if (!p) return;
  meet();
  if (!p.locked) { setGardenHot(null); enterTree(p.role); return; }
  p.shakeT0 = performance.now();
  gardenAsked = p.user;
  treeNeedsPaint = true;
  askSignin(p.role);
}

// ---------- A view changing ---------------------------------------------------------------------
// The tree keeps its shape: the last view is drawn over the new one on a
// layer, fading, while the new view's leaves grow in from their bases
function startPov(from) {
  if (!POV_MS || !from || from.empty) { povFx = null; return; }
  povFx = { from, t0: performance.now() };
  for (const n of model.branches) leafState.delete(n.page.id);
}
function drawPov(now) {
  const t = clamp((now - povFx.t0) / POV_MS, 0, 1);
  if (t >= 1) { povFx = null; return; }
  treeNeedsPaint = true;
  const shown = model, host = leafHost, main = ctx;
  ctx = gardenLayer().getContext("2d");
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, gardenCanvas.width, gardenCanvas.height);
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  model = leafHost = povFx.from;
  try { drawTree(now, { quiet: true, ground: false, roots: false, shadow: false }); } finally { model = shown; leafHost = host; ctx = main; }
  ctx.save();
  try {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1 - easeInOutCubic(t);
    ctx.drawImage(gardenCanvas, 0, 0);
  } finally { ctx.restore(); }
}
function gardenLayer() {
  gardenCanvas ??= document.createElement("canvas");
  if (gardenCanvas.width !== canvas.width || gardenCanvas.height !== canvas.height) { gardenCanvas.width = canvas.width; gardenCanvas.height = canvas.height; }
  return gardenCanvas;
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
// The lawn's shapes, laid out once for its size; gradients made again when
// the palette moves
function lawnOf() {
  const g = garden;
  if (g.lawn) return g.lawn;
  const L = g.lawnR, rnd = mulberry32(hash(`lawn:${graph.name}`));
  const top = new Path2D();
  top.ellipse(0, 0, L, L * ISO, 0, 0, TAU);
  // The near half's side, from the right edge round the front to the left
  const side = new Path2D(), T = g.thick;
  side.ellipse(0, 0, L, L * ISO, 0, 0, -Math.PI, true);
  side.lineTo(-L, -T);
  side.ellipse(0, -T, L, L * ISO, 0, -Math.PI, 0, false);
  side.closePath();
  // The turf's edge, uneven where it hangs over the soil
  const sod = new Path2D(), n = 64, drop = T * 0.24;
  sod.ellipse(0, 0, L, L * ISO, 0, 0, -Math.PI, true);
  for (let i = n; i >= 0; i--) {
    const th = -Math.PI * (i / n), m = -Math.PI * ((i + 0.5) / n);
    const x = Math.cos(th) * L, y = Math.sin(th) * L * ISO, mx = Math.cos(m) * L, my = Math.sin(m) * L * ISO;
    if (i === n) sod.lineTo(x, y - drop);
    else sod.quadraticCurveTo(mx, my - drop * (1.25 + rnd() * 0.7), x, y - drop * (0.8 + rnd() * 0.3));
  }
  sod.closePath();
  // Pools of light and shade, laid flat on the lawn, kept off its edge
  const pools = Array.from({ length: 9 }, (_, i) => {
    const rad = L * (0.16 + rnd() * 0.12), d = rnd() * (L - rad * 1.1), th = rnd() * TAU;
    return { x: Math.cos(th) * d, y: Math.sin(th) * d * ISO, rad, tone: i % 2 ? "lawnLit" : "lawnDark" };
  });
  // Grass: short blades all over, and tufts of longer ones, each blade a
  // tapered shape in one of four greens, with a little shade at its foot;
  // thicker towards the edge, where no one walks; no tufts at the trunk's
  // foot or on the trodden ring
  const blades = [new Path2D(), new Path2D(), new Path2D(), new Path2D()], flecks = [new Path2D(), new Path2D()], shade = new Path2D();
  const onPath = (x, y) => Math.abs(Math.hypot(x, y / ISO) - g.R) < g.h * 0.3;
  const trunk = (x, y) => Math.hypot(x, y / ISO) < (treeModel()?.rMax ?? 10) * 3.2;
  const fleck = (x, y) => {
    const hh = L * (0.006 + rnd() * 0.006), lean = (rnd() - 0.5) * hh, p = flecks[rnd() < 0.55 ? 0 : 1];
    p.moveTo(x, y); p.lineTo(x + lean, y + hh);
    if (rnd() < 0.5) { p.moveTo(x + hh * 0.4, y); p.lineTo(x + hh * 0.6 - lean * 0.5, y + hh * 0.8); }
  };
  const tuft = (x, y, size) => {
    const k = 4 + Math.floor(rnd() * 4);
    shade.moveTo(x + size * 0.55, y); shade.ellipse(x, y, size * 0.55, size * 0.2, 0, 0, TAU);
    for (let j = 0; j < k; j++) {
      const f = j / (k - 1) - 0.5, bx = x + f * size * 0.5 + (rnd() - 0.5) * size * 0.08, w = size * 0.075;
      const hh = size * (1 - Math.abs(f) * 0.7) * (0.7 + rnd() * 0.45), lean = f * size * 0.9 + (rnd() - 0.5) * size * 0.25;
      const p = blades[clamp(Math.round(2.6 - Math.abs(f) * 4 + (rnd() - 0.5) * 1.6), 0, 3)];
      p.moveTo(bx - w, y);
      p.quadraticCurveTo(bx - w + lean * 0.15, y + hh * 0.6, bx + lean, y + hh);
      p.quadraticCurveTo(bx + w + lean * 0.3, y + hh * 0.5, bx + w, y);
      p.closePath();
    }
  };
  const inside = (d) => { const th = rnd() * TAU, rr = Math.sqrt(rnd()) * L * d; return [Math.cos(th) * rr, Math.sin(th) * rr * ISO]; };
  const count = clamp(Math.round((L * L) / 340), 300, 1400);
  for (let i = 0; i < count; i++) { const [x, y] = inside(0.97); if (!trunk(x, y)) fleck(x, y); }
  for (let i = 0; i < count / 12; i++) { const [x, y] = inside(0.95); if (!trunk(x, y) && !onPath(x, y)) tuft(x, y, L * (0.018 + rnd() * 0.012)); }
  // Round the edge, a little way in from it
  for (let i = 0; i < 70; i++) {
    const th = (i + rnd()) / 70 * TAU, rr = L * (0.93 - rnd() * 0.04);
    if (rnd() < 0.75) tuft(Math.cos(th) * rr, Math.sin(th) * rr * ISO, L * (0.02 + rnd() * 0.014));
  }
  // Along both sides of the trodden ring, where feet don't reach
  for (let i = 0; i < 40; i++) {
    const th = (i + rnd()) / 40 * TAU, rr = g.R + (rnd() < 0.5 ? -1 : 1) * g.h * (0.36 + rnd() * 0.12);
    if (rnd() < 0.55) tuft(Math.cos(th) * rr, Math.sin(th) * rr * ISO, g.h * (0.08 + rnd() * 0.05));
  }
  return (g.lawn = { top, side, sod, pools, blades, flecks, shade, poolsK: -1 });
}
function drawLawn() {
  const g = garden, L = g.lawnR, T = g.thick, lawn = lawnOf(), px = 1 / cam.k;
  ctx.save();
  worldTransform();
  // The shadow on the paper, soft, to the left and under
  ctx.save();
  ctx.translate(-L * 0.035, -T * 1.25);
  ctx.scale(1, ISO);
  const sh = ctx.createRadialGradient(0, 0, L * 0.9, 0, 0, L * 1.07);
  sh.addColorStop(0, col("liftShadow", 0.9)); sh.addColorStop(0.5, col("liftShadow", 0.45)); sh.addColorStop(1, col("liftShadow", 0));
  ctx.fillStyle = sh;
  ctx.beginPath(); ctx.arc(0, 0, L * 1.07, 0, TAU); ctx.fill();
  ctx.restore();
  // Soil round the near half, the side facing right lit, darker low down
  const soil = ctx.createLinearGradient(-L, 0, L, 0);
  soil.addColorStop(0, col("bedSide")); soil.addColorStop(0.55, col("bedSide")); soil.addColorStop(1, col("bedSideLit"));
  ctx.fillStyle = soil; ctx.fill(lawn.side);
  ctx.save();
  ctx.clip(lawn.side);
  ctx.translate(0, -T * 0.55);
  ctx.fillStyle = col("bedDeep");
  ctx.beginPath(); ctx.ellipse(0, -T, L, L * ISO, 0, -Math.PI, 0); ctx.lineTo(L, -T * 3); ctx.lineTo(-L, -T * 3); ctx.closePath(); ctx.fill();
  ctx.restore();
  const turf = ctx.createLinearGradient(-L, 0, L, 0);
  turf.addColorStop(0, col("turf")); turf.addColorStop(0.55, col("turf")); turf.addColorStop(1, col("turfLit"));
  ctx.fillStyle = turf; ctx.fill(lawn.sod);
  // The lawn, lighter at the back
  const lawnFill = ctx.createLinearGradient(0, L * ISO, 0, -L * ISO);
  lawnFill.addColorStop(0, col("bedBack")); lawnFill.addColorStop(1, col("bedTop"));
  ctx.fillStyle = lawnFill; ctx.fill(lawn.top);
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
    ctx.save(); ctx.translate(p.x, p.y); ctx.scale(1, ISO);
    ctx.fillStyle = p.fill; ctx.beginPath(); ctx.arc(0, 0, p.rad, 0, TAU); ctx.fill();
    ctx.restore();
  }
  // A trodden ring where the people walk
  ctx.strokeStyle = col("lawnDark", 0.32); ctx.lineWidth = g.h * 0.46;
  ctx.beginPath(); ctx.ellipse(0, 0, g.R, g.R * ISO, 0, 0, TAU); ctx.stroke();
  ctx.restore();
  // Grass, too small to see on a lawn drawn small
  if (L * 0.018 * cam.k >= 1.1) {
    ctx.lineCap = "butt";
    ctx.lineWidth = Math.max(L * 0.0026, 0.6 * px);
    ctx.strokeStyle = col("grass1", 0.5); ctx.stroke(lawn.flecks[0]);
    ctx.strokeStyle = col("grass3", 0.75); ctx.stroke(lawn.flecks[1]);
    ctx.fillStyle = col("lawnDark", 0.45); ctx.fill(lawn.shade);
    for (let i = 0; i < 4; i++) { ctx.fillStyle = col(`grass${i}`); ctx.fill(lawn.blades[i]); }
  }
  ctx.strokeStyle = col("bedLip"); ctx.lineWidth = 1.2 * px;
  ctx.stroke(lawn.top);
  ctx.restore();
}
// ---------- Drawing ---------------------------------------------------------------------------------
// The lawn and the people behind the trunk, before the tree; the people in
// front after it (draw-tree.js)
function drawGardenBack(now) {
  stepPeople(now);
  drawLawn();
  drawBeckons(now);
  for (const p of peopleBy(now, true)) drawPerson(p, now, { lock: false });
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
}
// signs: false for the tree drawn behind a sapling up close (sapling.js),
// whose planks stay where they are
function drawGardenFront(now, { signs = true } = {}) {
  // The placard among the people in front, by how near each stands
  let placed = false;
  const placardAt = placardDepth();
  for (const p of peopleBy(now, false)) {
    if (!placed && ringAt(p.a, p.r ?? garden.R).y < placardAt) { drawPlacardInGarden(now); placed = true; }
    drawPerson(p, now);
  }
  if (!placed) drawPlacardInGarden(now);
  // A padlock over someone behind the trunk is never lost in the crown
  for (const p of peopleBy(now, true)) drawPerson(p, now, { lockOnly: true });
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  if (signs) positionSigns();
}
// The people behind the trunk or in front of it, the furthest first
function peopleBy(now, behind) {
  return garden.people.filter((p) => (ringAt(p.a, p.r ?? garden.R).y >= -garden.h * 0.05) === behind).sort((a, b) => ringAt(b.a, b.r ?? garden.R).y - ringAt(a.a, a.r ?? garden.R).y);
}

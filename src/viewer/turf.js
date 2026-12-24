// ---------- What things are called, and why ----------------------------------------------------
// Three things on the tree have a name and a plain reason, shown only while
// they are in hand, so the garden at rest carries no words of its own:
// - helper pages: the saplings on the bed (ground.js, nursery.js), from a
//   plot. The grass round the front of the bed bends flat in
//   one sweep and their name grows up out of it, in earth;
// - stuck pages: a piece that broke off and lies on the ground (ground.js),
//   from anywhere on its wood. The page's card says why (mend.js);
// - your whole app: the trunk, up to the first page's node, and the app's
//   tag on it (app-tag.js). Light rises from the ground through every
//   branch, a ripple at each page it reaches, and the person whose journey
//   this is waves.
// A card beside the bed says the rest in words a child could follow. Under
// an open plot the helper pages' words stand as a caption.
// Spec: docs/specs/2026-12-15-names-on-grass-design.md

// ---------- The words ---------------------------------------------------------------------------
// When a page of a kind is needed, by its group's key (nurseryGroups). A
// group named by its path says nothing: its name isn't known to mean any
const HELPER_WHEN = {
  "kind:Sign-in": "when someone signs in or forgets their password",
  "kind:Legal": "when someone wants to read the rules",
  "kind:Help": "when someone gets stuck",
  "kind:Account": "when someone changes their details",
  "kind:Errors": "when something goes wrong",
};
// What the helper pages of group key are
function helperWhy(key, one = false) {
  const when = HELPER_WHEN[key] ? `, like ${HELPER_WHEN[key]}` : "";
  return one
    ? `This page is in your app, but you can’t click your way to it. It only shows up when it’s needed${when}.`
    : `These pages are in your app, but you can’t click your way to them. They only show up when they’re needed${when}.`;
}
// Why a page on a fallen piece is stuck; one that only lies there with the
// page before it was never tried
function stuckWhy(page) {
  if (!page.broken) return "This page is waiting: the page before it got stuck.";
  return `This page is in your app, but ${page.broken.why === "failed" ? "something went wrong when we tried to open it" : "it wouldn’t let us in. It may need someone else to sign in"}. Once it opens, it grows back on the tree.`;
}
// What the tree is, seen as the open journey sees it
function appWhy() {
  const r = graph.roles.find((x) => x.name === role);
  const who = r ? `${journeyUser(r)} · ${journeyState(r)}` : "", others = (garden?.people.length ?? 0) > 1;
  return { before: "This tree is your whole app, seen through the eyes of ", who, after: `. Every branch leads to pages they can visit.${others ? " Pick someone else on the grass to see theirs." : ""}` };
}
const helperPages = (bed) => bed.rings.reduce((s, r) => s + r.stones.reduce((k, st) => k + (st.pages ?? 0), 0), 0);

// ---------- What is in hand ---------------------------------------------------------------------
let trunkHot = false;
function setTrunkHot(on) {
  if (on === trunkHot) return;
  trunkHot = on;
  setGardenHot(on ? frontPerson() : null);
  treeNeedsPaint = true;
}
// Whether a screen point is on the trunk: its wood from the ground to the
// first page's node
function trunkHit(sx, sy) {
  if (!sectionsLive() || reshapeFx || bedOpen || bedFx || taped(role)) return false;
  const p = toWorld(sx, sy), reach = 3 / cam.k;
  return (model.root.segment.samples ?? []).some((s, i, all) => {
    const q = all[i + 1];
    return q && p.y >= s.y && p.y <= q.y && Math.abs(p.x - lerp(s.x, q.x, (p.y - s.y) / (q.y - s.y || 1))) <= Math.max(s.r, q.r) + reach;
  });
}
const stuckRoot = (n) => { const f = n && groundRootOf(n); return f?.lie.kind === "fallen" ? f : null; };
// The page whose fallen wood is under a screen point: the nearest
function fallenHit(sx, sy) {
  if (!sectionsLive() || reshapeFx) return null;
  const p = toWorld(sx, sy), px = 1 / cam.k;
  let best = null, least = 0;
  for (const f of model.ground ?? []) if (f.lie.kind === "fallen") for (const n of offUnder(f)) {
    if (hushed(n)) continue;
    for (const w of n.wood ?? []) for (const s of w.samples ?? []) {
      const d = Math.hypot(p.x - s.x, p.y - s.y) - Math.max(s.r, 3 * px) - 5 * px;
      if (d < least) { least = d; best = n; }
    }
  }
  return best;
}
// Whether the tree is at rest with its labels in, so something can be in hand
const inHand = () => mode === "tree" && !!model && !model.empty && pointsShown && !bedOpen && !bedFx && !reshapeFx && !lensTw && !treeMotionEnd && !taped(role);
const helperInHand = () => inHand() && !!model.bed && (!!bedHot || !!saplingOf(hotSec ?? focusSec));
const appInHand = () => inHand() && !hotSec && !focusSec && (trunkHot || welcome.on || appTagInfo.matches(":popover-open"));

// ---------- The helper pages' name on the grass ---------------------------------------------------
// a is how far it has come, 0 to 1, at an even pace; at is where it lies,
// worked out once as it starts: its letters, their size, and an arc round
// the trunk from top (their heads) to r (their feet), half of it either
// side of angle c. Nothing is drawn or worked out while a is 0
const turf = { a: 0, t: 0, at: null };
const TURF_IN_MS = 950, TURF_OUT_MS = 380, TURF_FONT = "650 100px Overpass, system-ui, sans-serif", TURF_TRACK = 0.16, TURF_TALL = 1.85;
function turfPlace(px) {
  const bed = model.bed, ring = bed.rings.at(-1), text = helperPages(bed) === 1 ? "HELPER PAGE" : "HELPER PAGES";
  // As big as the plots ask, never under 11 px on screen
  const size = Math.max((ring.r1 - ring.r0) * 0.4, 11 * px), top = bed.outer + size * 0.55, r = top + size * 0.7 * TURF_TALL;
  ctx.save();
  ctx.font = TURF_FONT;
  const widths = [...text].map((ch) => (ctx.measureText(ch).width / 100 + TURF_TRACK) * size);
  ctx.restore();
  const half = widths.reduce((s, w) => s + w, 0) / 2 / r;
  // In front, or as little further round as keeps it clear of the fallen
  // pieces and the people, who count for more: they hide it whole
  const boxes = (garden?.people ?? []).map((p) => { const q = ringAt(p.a, p.r ?? garden.R), h = garden.h; return { x0: q.x - h * 0.26, x1: q.x + h * 0.26, y0: q.y, y1: q.y + h * 1.05, hides: 4 }; });
  for (const f of model.ground) if (f.lie.kind === "fallen") for (const n of offUnder(f)) if (n.box) boxes.push(n.box);
  const pad = size * 0.4, covered = (c) => {
    let sum = Math.abs(c) * 0.1;
    for (let k = -1; k <= 1; k += 0.1) {
      const p = bedAt(c + k * half, (top + r) / 2, 0);
      sum += Math.max(0, ...boxes.map((b) => (p.x > b.x0 - pad && p.x < b.x1 + pad && p.y > b.y0 - pad && p.y < b.y1 + pad ? b.hides ?? 1 : 0)));
    }
    return sum;
  };
  let c = 0, least = Infinity;
  for (let k = 0; k <= 20; k++) { const turn = Math.ceil(k / 2) * (k % 2 ? 0.1 : -0.1), sum = covered(turn); if (sum < least) { least = sum; c = turn; } }
  // Blades of grass over it: where along (k, -1 to 1) and across (v), how
  // long, which way each lies and its green
  const rnd = mulberry32(7), blades = Array.from({ length: 84 }, (_, i) => ({ k: ((i + rnd()) / 84) * 2.1 - 1.05, v: rnd() * 2 - 1, long: size * (0.45 + rnd() * 0.5), tilt: (rnd() - 0.5) * 0.7, tone: i % 3 }));
  return { m: model, text, widths, size, top, r, half, c, blades };
}
// The labels it would lie under step aside while it shows
function turfLabels(on) {
  const g = turf.at, spots = on ? Array.from({ length: 9 }, (_, i) => bedAt(g.c + g.half * (i / 4 - 1), (g.top + g.r) / 2)).map((p) => toScreen(p.x, p.y)) : [];
  for (const n of model.branches) {
    if (!n.el) continue;
    const q = toScreen(n.segment.to.x, n.segment.to.y), w = (n.tagW || 60) + LABEL_OFF, x0 = n.el.classList.contains("left") ? q.x - w : q.x;
    n.el.classList.toggle("under-name", spots.some((p) => Math.abs(p.y - q.y) < 18 && p.x > x0 - 8 && p.x < x0 + w + 8));
  }
}
// Once a frame, after the bed and before anything that stands on the ground
function drawTurf(now, px) {
  const on = helperInHand(), dt = clamp(now - turf.t, 0, 64);
  turf.t = now;
  if (!on && !turf.a) return;
  if (on && (!turf.a || turf.at?.m !== model)) { turf.at = turfPlace(px); turfLabels(true); }
  turf.a = reduceMotion ? +on : clamp(turf.a + (on ? dt / TURF_IN_MS : -dt / TURF_OUT_MS), 0, 1);
  if (!turf.a || mode !== "tree") { turf.a = 0; turfLabels(false); return; }
  const { text, widths, size, top, r, half, c, blades } = turf.at, mid = (top + r) / 2, deep = r - top;
  // It sweeps from its first letter to its last: how far it has come at k
  const come = (k, lag, span) => clamp((turf.a - lag - (k + 1) * 0.5 * (1 - lag - span)) / span, 0, 1);
  ctx.save();
  // The flat grass, paler, its edge soft, as far as the sweep has got
  ctx.save();
  ctx.scale(1, ISO);
  ctx.lineCap = "round";
  const from = c - half - Math.PI / 2, reach = 2 * half * clamp((turf.a - 0.08) / 0.72, 0, 1);
  for (const [wide, a] of [[2, 0.2], [1.65, 0.3], [1.35, 0.5]]) {
    ctx.strokeStyle = col("pressed", a * smooth(0, 0.25, turf.a)); ctx.lineWidth = deep * wide;
    ctx.beginPath(); ctx.arc(0, 0, mid, from, from + reach); ctx.stroke();
  }
  ctx.restore();
  // Its blades stand up, then bend over and lie along it, stirring a little
  ctx.lineWidth = Math.max(size * 0.055, 0.6 * px);
  for (const tone of [0, 1, 2]) {
    const path = new Path2D();
    for (const b of blades) {
      if (b.tone !== tone) continue;
      const bent = come(b.k, 0, 0.3);
      if (!bent) continue;
      const t = c + b.k * half, p = bedAt(t, mid + b.v * deep * 0.8, 0), up = Math.sin(bent * Math.PI) * b.long * 0.9;
      const lie = smooth(0.2, 1, bent) * b.long, stir = reduceMotion ? 0 : Math.sin(now / 700 + b.k * 5) * 0.12, turn = t + b.tilt + stir;
      const x = p.x + Math.cos(turn) * lie, y = p.y + Math.sin(turn) * ISO * lie + up;
      path.moveTo(p.x, p.y); path.quadraticCurveTo(lerp(p.x, x, 0.35), p.y + up * 0.9, x, y);
    }
    ctx.strokeStyle = col(["grass1", "grass2", "lawnLit"][tone], 0.65); ctx.stroke(path);
  }
  // The letters grow up out of it one after another, a little past their
  // height and back, each one's near edge catching the light
  ctx.font = TURF_FONT; ctx.textAlign = "center";
  let along = -half * r;
  [...text].forEach((ch, i) => {
    const t = c + (along + widths[i] / 2) / r, g = come((t - c) / half, 0.16, 0.34), p = bedAt(t, r, 0), s = size / 100;
    along += widths[i];
    if (!g) return;
    const tall = s * TURF_TALL * (reduceMotion ? 1 : easeOutBack(g)), lit = Math.max(size * 0.05, px * 0.8);
    ctx.save();
    ctx.globalAlpha *= Math.min(1, g * 3);
    ctx.transform(Math.cos(t) * s, Math.sin(t) * ISO * s, Math.sin(t) * tall, -Math.cos(t) * ISO * tall, p.x, p.y);
    ctx.fillStyle = col("wordsLit"); ctx.fillText(ch, 0, lit / (ISO * TURF_TALL * s));
    ctx.fillStyle = col("words"); ctx.fillText(ch, 0, 0);
    ctx.restore();
  });
  ctx.restore();
}

// ---------- The whole app: light rising through the tree ------------------------------------------
// From the ground up the trunk and out along every branch at once, at one
// pace along the wood, then a pause and again. a is how much of it shows
const sap = { a: 0, t: 0, t0: 0 };
const SAP_RISE_MS = 1900, SAP_REST_MS = 900, SAP_RING_MS = 620;
function drawSap(now, px) {
  const on = appInHand(), dt = clamp(now - sap.t, 0, 64);
  sap.t = now;
  if (!on && !sap.a) return;
  if (on && !sap.a) sap.t0 = now;
  sap.a = reduceMotion ? +on : clamp(sap.a + (on ? dt : -dt) / 260, 0, 1);
  if (!sap.a) return;
  // Reduced motion: every branch lit, still
  const far = model.maxArc, tail = far * 0.34, pace = (far + tail) / SAP_RISE_MS, beat = (now - sap.t0) % (SAP_RISE_MS + SAP_REST_MS), head = reduceMotion ? far * 2 : beat * pace;
  const own = (n) => !hushed(n) && !groundRootOf(n);
  ctx.save();
  ctx.lineCap = "round"; ctx.lineJoin = "round";
  // Three lengths of it over each other, so it thins out behind its head
  for (const [share, wide, a] of reduceMotion ? [[9, 5, 0.35], [9, 1.6, 0.8]] : [[1, 7, 0.16], [0.6, 4.5, 0.3], [0.28, 2.4, 0.95]]) {
    const path = new Path2D(), back = head - tail * share;
    for (const w of model.segments) {
      const n = swayPage(w);
      if (!w.samples || w.arc0 > head || w.arc0 + w.len < back || !own(n)) continue;
      const t0 = clamp((back - w.arc0) / w.len, 0, 1), t1 = clamp((head - w.arc0) / w.len, 0, 1), steps = Math.max(2, Math.ceil((t1 - t0) * 10));
      for (let i = 0; i <= steps; i++) {
        const p = bez(w, lerp(t0, t1, i / steps)), q = n.sway ? swayAt(n.sway, p) : p;
        i ? path.lineTo(q.x, q.y) : path.moveTo(q.x, q.y);
      }
    }
    ctx.strokeStyle = col("beckon", a * sap.a); ctx.lineWidth = wide * routeZoom() * px; ctx.stroke(path);
  }
  // A ripple at each page as the light reaches it
  if (!reduceMotion) for (const n of model.branches) {
    const g = (head - n.segment.arc1) / pace / SAP_RING_MS;
    if (g <= 0 || g >= 1 || !own(n)) continue;
    const p = n.sway ? swayAt(n.sway, n.segment.to) : n.segment.to;
    ctx.strokeStyle = col("beckon", (1 - g) * sap.a); ctx.lineWidth = lerp(3, 0.8, g) * px;
    ctx.beginPath(); ctx.arc(p.x, p.y, (nodeR() + 2 + 13 * easeOutCubic(g)) * px, 0, TAU); ctx.stroke();
  }
  ctx.restore();
}

// ---------- The card, and the caption under an open plot ------------------------------------------
const turfNote = el("div", "turf-note");
turfNote.setAttribute("role", "note");
stage.append(turfNote);
let turfSays = null;
const appSaying = () => ({ over: "Your whole app", title: String(graph.title ?? graph.name ?? "").trim(), why: appWhy() });
// What it says now: the plot in hand, the trunk, or the open plot. A page in
// hand has its own card (mend.js)
function turfSaying() {
  if (mode !== "tree" || !model) return null;
  if (bedOpen) return bedFx ? null : { title: plural(bedOpen.pages, "helper page"), why: helperWhy(bedOpen.key, bedOpen.pages === 1) };
  // The first visit's says where it goes (welcome.js)
  if (welcomeCard()) return { ...appSaying(), found: "You’ll find this again on the trunk." };
  if (welcome.on || drag?.moved) return null;
  if (appInHand()) {
    if (appTagInfo.matches(":popover-open")) return null;
    return appSaying();
  }
  const g = inHand() && bedHot && !hotSec && !focusSec && model.bed.groups.find((x) => x.key === bedHot), pages = g && bedPages(model, g);
  return g ? { over: pages === 1 ? "Helper page" : "Helper pages", title: bedWords({ ...g, pages }), why: helperWhy(bedHot, pages === 1) } : null;
}
function fillWhy(p, why) {
  if (typeof why === "string") p.textContent = why;
  else p.replaceChildren(why.before, el("b", null, why.who), why.after);
  return p;
}
// Once a frame: what it says, and where
function showTurfNote() {
  const say = turfSaying(), key = say && JSON.stringify(say);
  turfNote.classList.toggle("on", !!say);
  if (!say) { turfSays = null; return; }
  if (key !== turfSays) {
    turfSays = key;
    turfNote.classList.toggle("open", !!bedOpen);
    turfNote.replaceChildren(...[say.over && el("p", "turf-over", say.over), say.title && el("strong", null, say.title), fillWhy(el("p", "turf-why"), say.why), say.found && el("p", "turf-found", say.found)].filter(Boolean));
    turfNote.classList.toggle("welcome", !!say.found);
    if (say.found && !reduceMotion) welcomeWords(turfNote);
  }
  const w = turfNote.offsetWidth, h = turfNote.offsetHeight, O = toScreen(0, 0);
  let x, y;
  if (bedOpen) {
    // Under the open plot, in the middle of the view
    x = (free.x0 + free.x1) / 2 - w / 2;
    const plot = openedPlotSize(bedOpen);
    y = Math.min(toScreen(0, plot.y - plot.turf.ry - plot.turf.thick).y + 16, free.y1 - h - 10);
  } else {
    // Beside the bed and the name round it, level with what it speaks of:
    // just past the ring where the ring comes nearest the card
    const whole = trunkHot || welcome.on;
    let q = toScreen(0, model.root.pos.y * 0.4), ends = [];
    if (!whole) for (const ring of model.bed.rings) for (const st of ring.stones) if (st.key === bedHot) {
      const at = bedAt((st.a0 + st.a1) / 2, (ring.r0 + ring.r1) / 2);
      q = toScreen(at.x, at.y);
      ends = [st.a0, (st.a0 + st.a1) / 2, st.a1].map((a) => { const p = bedAt(a, ring.r1); return toScreen(p.x, p.y).x; });
    }
    const R = Math.max(model.rMax * 5, whole ? model.bed?.outer ?? 0 : turf.at?.r ?? 0) * cam.k;
    const x0 = free.x0 + 8, x1 = free.x1 - 8 - w;
    y = clamp(q.y > O.y ? q.y - 22 : q.y - h / 2, free.y0 + 8, free.y1 - 8 - h);
    const round = (d) => Math.sqrt(Math.max(0, 1 - d * d)), reach = round((clamp(O.y, y, y + h) - O.y) / (R * ISO)) * R + 14;
    const right = O.x + reach, left = O.x - reach - w, first = q.x >= O.x - 4, fits = (v) => v >= x0 && v <= x1;
    x = first ? right : left;
    if (!fits(x)) {
      // No room on its side: tucked under the bed's curve there, as low as
      // the view lets it, while that keeps clear of what it speaks of; else
      // the other side, else (a phone) under the bed
      const tuck = clamp(x, x0, x1), near = clamp(O.x, tuck, tuck + w), under = O.y + round((near - O.x) / R) * R * ISO + 10, low = Math.min(under, free.y1 - 8 - h);
      const other = first ? left : right, past = ends.length && (first ? tuck > Math.max(...ends) : tuck + w < Math.min(...ends));
      if ((past || low > q.y + 14) && under - low < 60) { x = tuck; y = low; }
      else if (fits(other)) x = other;
      else { x = clamp(q.x - w / 2, x0, x1); y = Math.min(O.y + R * ISO + 10, free.y1 - 8 - h); }
    }
  }
  if (welcome.on && !reduceMotion) { welcomePlace(turfNote, x, y, w, h); return; }
  turfNote.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px)`;
}

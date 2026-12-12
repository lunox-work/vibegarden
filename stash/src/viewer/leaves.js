// ---------- Leaves: one per test -----------------------------------------------------------
// Where a page's leaves go at the current zoom. Up to 12 sit one by one,
// alternating sides along the outer part of the branch; from 13, or when
// they would overlap at this zoom, they fold into one cluster per kind,
// then into one for the page. A page whose stem is too short for its
// leaves fans them out around its node instead, in the open angles between
// the wood that meets there, before anything folds. The selected page, and
// a crowded page zoomed into far enough, opens into a whorl around its tip. Unfolding needs a
// little more room than folding did, so clusters do not flicker mid-pinch.
// Another model, at another zoom, can be laid out too (a move between trees
// needs where its leaves will be); only the one on screen gets buttons
function layoutLeaves(m = model, k = cam.k) {
  if (!m || m.empty) return [];
  const L = Math.max(LEAF.W, LEAF.PX / k), sel = selectedPage();
  const items = [];
  for (const n of m.branches) {
    const all = n.leaves;
    if (!all.length) { n.fold = 0; continue; }
    const s = n.segment, avail = n.len * 0.66;
    const step = (c) => (c > 1 ? Math.min(avail / (c - 1), LEAF.STEP) : LEAF.STEP);
    // Leaves on one side are two steps apart; each needs about 0.62 of
    // its length along the branch, plus a few pixels of air
    const fits = (c, slack) => c <= 1 || 2 * step(c) >= (0.62 * L + 3 / k) * slack;
    // A crowded page opens into a whorl only when zoomed in far enough that
    // leaves are drawn at OPEN times their smallest size, and the whorl
    // stays within 0.8 of its branch's length
    const whorlFits = (c, slack) => LEAF.W * k >= LEAF.OPEN * LEAF.PX * slack && 0.45 * L * Math.sqrt(c) * slack <= n.len * 0.8;
    const groups = [];
    for (const l of all) { const g = groups.at(-1); if (g && g.kind === l.kind) g.leaves.push(l); else groups.push({ kind: l.kind, leaves: [l] }); }
    // Going to a less folded level needs 20% more room than staying
    const rank = (level) => (level === 1 ? 1 : level === 2 ? 2 : 0);
    const room = (level) => (rank(level) < rank(n.fold) ? 1.2 : 1);
    let fold;
    let fan = null;
    if (all.length <= LEAF.CAP && fits(all.length, room(0))) fold = 0;
    else if (all.length <= LEAF.FAN && L <= n.len * 1.1 && (fan = fanAngles(n, all.length, room(0)))) fold = "fan";
    else if (n.page === sel || whorlFits(all.length, room("whorl"))) fold = "whorl";
    // Folding by kind needs room for each cluster's count capsule too
    else if (fits(groups.length, room(1)) && (groups.every((g) => g.leaves.length === 1) || 2 * step(groups.length) * k >= 40 * room(1))) fold = 1;
    else fold = 2;
    n.fold = fold;
    const leaf = (l) => ({ key: l.id, n, cluster: false, kind: l.kind, leaves: [l], status: l.status });
    const cluster = (key, kind, leaves) => ({ key, n, cluster: true, kind, leaves, status: worstOf(leaves) });
    const units = fold === 0 || fold === "whorl" || fold === "fan" ? all.map(leaf) : fold === 1 ? groups.map((g) => (g.leaves.length === 1 ? leaf(g.leaves[0]) : cluster(`${n.page.id}:${g.kind}`, g.kind, g.leaves))) : [cluster(`${n.page.id}:all`, null, all)];
    if (fold === "fan") {
      const r = radAt(s, 1) * 0.6;
      units.forEach((u, i) => { const dx = Math.cos(fan[i]), dy = Math.sin(fan[i]); place(u, n.pos.x + dx * r, n.pos.y + dy * r, dx, dy, n.arc1, 0.94); });
    } else if (fold === "whorl") {
      // Golden-angle whorl, opening away from the parent
      const c = 0.45 * L;
      units.forEach((u, i) => {
        const a = n.angle + i * 2.39996, r = c * Math.sqrt(i + 0.7);
        const dx = Math.sin(a), dy = Math.cos(a);
        place(u, n.pos.x + dx * r, n.pos.y + dy * r, dx, dy, n.arc1);
      });
    } else if (fold === 2) {
      const d = bezTan(s, 1);
      place(units[0], n.pos.x, n.pos.y, d.x, d.y, n.arc1);
    } else {
      // A spray at the branch's end: a page with no children ends in a leaf
      // of its own, and the rest pair off behind it, alternating sides and
      // leaning forward, a little smaller the nearer the tip they grow
      const st = step(units.length), tip = !n.kids.length;
      units.forEach((u, i) => {
        if (tip && i === 0) { const d = bezTan(s, 1); place(u, n.pos.x, n.pos.y, d.x, d.y, n.arc1, 1); return; }
        const j = tip ? i - 1 : i;
        const back = (tip ? 0.32 * L : 0.06 * n.len) + j * st;
        const t = clamp(1 - back / n.len, 0.05, 1);
        const p = bez(s, t), d = bezTan(s, t), side = j % 2 ? -1 : 1, r = radAt(s, t);
        const nx = -d.y * side, ny = d.x * side, a = 0.78 + ((hash(u.key) % 100) / 100 - 0.5) * 0.24;
        place(u, p.x + nx * r * 0.8, p.y + ny * r * 0.8, d.x * Math.cos(a) + nx * Math.sin(a), d.y * Math.cos(a) + ny * Math.sin(a), n.arc0 + n.len * t, 0.84 + 0.16 * smooth(0, 3, j));
      });
    }
    function place(u, x, y, dx, dy, arc, sc = 1) { Object.assign(u, { x, y, dx, dy, L: L * sc, arc, cx: x + dx * L * sc * 0.6, cy: y + dy * L * sc * 0.6 }); items.push(u); }
  }
  m.items = items;
  if (m !== model) return items;
  // Zoomed far out, a cluster's capsule keeps only what must never hide:
  // its failed and missing counts
  pointsLayer.classList.toggle("far", k < 0.75);
  syncLeafButtons();
  return items;
}

// Angles for c leaves fanned around a page's node, clear of the wood that
// meets there: the stem coming in, and whatever leaves for its children.
// Each leaf needs about 0.62 rad beside the next, and keeps 0.4 rad off
// any wood; the leaves fill the widest gaps first and stay close together
// in a gap rather than spreading over all of it. Null when they do not fit
function fanAngles(n, c, slack) {
  const s = n.segment, back = bezTan(s, 1), ways = [Math.atan2(-back.y, -back.x)];
  for (const k of n.kids) { const w = k.limbs[0] ?? k.segment, d = bezTan(w, 0); ways.push(Math.atan2(d.y, d.x)); }
  // Down is never open: leaves do not hang under a page's own wood
  ways.push(-Math.PI / 2);
  ways.sort((a, b) => a - b);
  const need = 0.62 * slack, clear = 0.4;
  const gaps = ways.map((a, i) => { const b = i + 1 < ways.length ? ways[i + 1] : ways[0] + TAU; const open = b - a - 2 * clear; return { from: a + clear, open, fit: open < 0 ? 0 : Math.floor(open / need) + 1, take: 0 }; });
  if (gaps.reduce((t, g) => t + g.fit, 0) < c) return null;
  for (let left = c; left > 0; left--) {
    const g = gaps.filter((g) => g.take < g.fit).sort((a, b) => b.open / (b.take + 1) - a.open / (a.take + 1))[0];
    g.take++;
  }
  const out = [];
  for (const g of gaps.sort((a, b) => a.from - b.from)) {
    if (!g.take) continue;
    const step = g.take > 1 ? Math.min(g.open / (g.take - 1), 0.78) : 0, mid = g.from + g.open / 2;
    for (let i = 0; i < g.take; i++) out.push(mid + (i - (g.take - 1) / 2) * step);
  }
  return out;
}

// One invisible, focusable button over each leaf or cluster, so clicks,
// Tab and screen readers reach every test
function syncLeafButtons() {
  const keep = new Set(), sel = selectedPage();
  // Capsules already placed this pass, on screen: one that would land on
  // another steps down a row, so a squeezed tree never stacks counts into
  // an unreadable pile
  const capsules = [];
  for (const u of model.items) {
    keep.add(u.key);
    let b = model.leafEls.get(u.key);
    const label = u.cluster
      ? `${u.n.page.label} · ${countText(u.leaves, { sep: ", " })}`
      : `Test: ${testName(u.leaves[0])} · ${RESULT_TEXT[u.status]}`;
    if (!b) {
      b = document.createElement("button");
      b.type = "button";
      b.addEventListener("click", (e) => { e.stopPropagation(); const v = b._unit; if (v.cluster) pickSection(v.n.page.id); else choose(v.leaves[0].id); });
      b.addEventListener("focus", () => { focusLeaf = b._unit.key; });
      b.addEventListener("blur", () => { if (focusLeaf === b._unit.key) focusLeaf = null; });
      // A lone leaf shows the picture its replay ends on (peek.js)
      b.addEventListener("pointerenter", (e) => { if (e.pointerType !== "touch") peekLeaf(b._unit); });
      b.addEventListener("pointerleave", () => { if (peekLeafUnit?.key === b._unit.key) peekLeaf(null); });
      model.leafEls.set(u.key, b);
      pointsLayer.append(b);
    }
    b._unit = u;
    u.muted = leafMuted(u);
    b.className = `leaf ${u.status}${u.cluster ? " cluster" : ""}${!u.cluster && u.leaves[0].id === selected ? " selected" : ""}${u.n.page === sel ? " open" : ""}${query && !u.n.match ? " dim" : ""}${u.muted ? " muted" : ""}`;
    b.dataset.page = u.n.page.id;
    b.tabIndex = focused && u.n.page.id !== focused ? -1 : 0;
    b.dataset.id = u.cluster ? u.key : u.leaves[0].id;
    if (b.getAttribute("aria-label") !== label) {
      b.setAttribute("aria-label", label);
      b.textContent = "";
      if (u.cluster) {
        const f = u.leaves.filter((l) => l.status === "failed").length, m = u.leaves.filter(untested).length;
        // The total, then what is broken and what is pending (never
        // written or never run, which look the same), each with its noun;
        // when one of those is the whole cluster, its pill alone says it.
        // Zoomed far out only broken and pending stay
        const all = u.leaves.length, pill = el("span", "counts");
        pill.setAttribute("aria-hidden", "true");
        if (f !== all && m !== all) pill.append(el("b", "n", `${all} tests`));
        if (f) pill.append(el("b", "f", `${f} broken`));
        if (m) pill.append(el("b", "m", `${m} pending`));
        b.append(pill);
      }
    }
    if (u.cluster) { const t = b.textContent; u.badgeW = 12 + t.length * 5.4; }
    const p = toScreen(u.cx, u.cy);
    // Zoomed in, a leaf is drawn larger than its button: the button becomes
    // an ellipse lying along the blade, so a click on the leaf is never a
    // click on bare ground, and the wood it grows from stays the page's
    const len = u.cluster ? 0 : u.L * cam.k, big = len * 0.85 > 24;
    b.style.setProperty("--w", big ? `${Math.round(len * 0.85)}px` : "");
    b.style.setProperty("--h", big ? `${Math.round(Math.max(24, len * 0.42))}px` : "");
    b.style.transform = `translate(${p.x}px,${p.y}px)${big ? ` rotate(${Math.atan2(-u.dy, u.dx).toFixed(3)}rad)` : ""}`;
    if (u.cluster) {
      const box = { x: p.x + 19, y: p.y - 6, w: u.badgeW, h: 15 };
      const hits = () => capsules.some((c) => box.x < c.x + c.w && c.x < box.x + box.w && box.y < c.y + c.h + 2 && c.y < box.y + box.h + 2);
      for (let i = 0; i < 8 && hits(); i++) box.y += 17;
      capsules.push(box);
      const pill = b.querySelector(".counts");
      if (pill) pill.style.translate = box.y === p.y - 6 ? "" : `0 ${box.y - (p.y - 6)}px`;
    }
  }
  for (const [key, b] of model.leafEls) if (!keep.has(key)) { b.remove(); model.leafEls.delete(key); }
}
const untested = (l) => l.status === "missing" || l.status === "not-run";
// Pending leaves are muted at rest, so broken and working leaves carry the
// picture. They come back to full strength when their page is open, when
// they are hovered or focused, when they match a search, and when only
// Pending is on. Muted is still drawn and still counted
let focusLeaf = null;
const LEAF_MUTE = { alpha: 0.4, size: 0.8 };
function leafMuted(u) {
  if (!untested({ status: u.status })) return false;
  return !(u.n.page === selectedPage() || hotSec === u.n || focusLeaf === u.key || (query && u.leaves.some(hit)) || (filter.size === 1 && filter.has("gaps")));
}
// Broken leaves pulse once when the tree has grown, so the eye finds them
let pulseAt = null;
const PULSE_MS = 900;
const pulseOf = (now) => (reduceMotion || pulseAt === null ? 0 : Math.sin(Math.PI * clamp((now - pulseAt) / PULSE_MS, 0, 1)));

// A blade along +x from 0 to len, with half-width w·len: fullest a little
// before the middle, then drawn out to a point
function blade(g, len, w) {
  g.moveTo(0, 0);
  g.bezierCurveTo(len * 0.22, len * w * 1.25, len * 0.62, len * w * 1.05, len, 0);
  g.bezierCurveTo(len * 0.62, -len * w * 1.05, len * 0.22, -len * w * 1.25, 0, 0);
}
// The lower half of the same blade, shaded to give the leaf some turn
function halfBlade(g, len, w) {
  g.moveTo(0, 0);
  g.bezierCurveTo(len * 0.22, len * w * 1.25, len * 0.62, len * w * 1.05, len, 0);
  g.closePath();
}
// Passed leaves vary a little in tone, so a full branch reads as foliage
// rather than one stamp repeated; the result colour never changes
// Colour and shape both carry the result, in three looks a newcomer can
// read: an open green leaf works, the same leaf with a bite out of it is
// broken, and a pale leaf with a dashed edge is not tested yet, whether it
// never ran or was never written (Details tells those two apart). Drawn on
// the tree, or on another canvas such as the end-on view in Details
const canvasCtx = ctx;
function drawBlade(status, len, px, selectedLeaf, tone = 0, ctx = canvasCtx) {
  const stalk = len * 0.14;
  ctx.strokeStyle = col("stalk"); ctx.lineWidth = Math.max(0.8 * px, len * 0.05);
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(stalk, 0); ctx.stroke();
  ctx.translate(stalk, 0);
  const body = len - stalk, path = new Path2D(), shade = new Path2D();
  blade(path, body, 0.3); halfBlade(shade, body, 0.3);
  if (selectedLeaf) { ctx.strokeStyle = col("accentSoft", 0.95); ctx.lineWidth = 3.2 * px; ctx.stroke(path); }
  const vein = (colour) => { if (body / px > 9) { ctx.strokeStyle = colour; ctx.lineWidth = 0.7 * px; ctx.beginPath(); ctx.moveTo(body * 0.06, 0); ctx.quadraticCurveTo(body * 0.5, body * 0.02, body * 0.88, 0); ctx.stroke(); } };
  if (status === "missing" || status === "not-run") {
    ctx.fillStyle = col("pendingFill"); ctx.fill(path);
    ctx.setLineDash([2.4 * px, 1.8 * px]);
    ctx.strokeStyle = col("pendingEdge"); ctx.lineWidth = 1.1 * px; ctx.stroke(path);
    ctx.setLineDash([]);
  } else if (status === "failed") {
    ctx.save();
    const cut = new Path2D();
    cut.rect(-len, -len, len * 3, len * 2);
    cut.arc(body * 0.6, body * 0.2, body * 0.14, 0, TAU);
    ctx.clip(cut, "evenodd");
    ctx.fillStyle = col("broken"); ctx.fill(path);
    ctx.fillStyle = col("brokenShade"); ctx.fill(shade);
    vein(col("brokenVein"));
    ctx.restore();
  } else {
    ctx.fillStyle = leafGreen(tone); ctx.fill(path);
    ctx.fillStyle = col("greenShade"); ctx.fill(shade);
    vein(col("greenVein"));
  }
}
// The looks of a cluster's n blades, in drawing order: one per result
// present, the rest by share, so one broken test among nine is one red blade,
// not a red fan. Works sit outside, broken in the middle on top
function fanLooks(leaves, n) {
  const groups = [["passed", leaves.filter((l) => l.status === "passed").length], ["missing", leaves.filter((l) => l.status === "missing" || l.status === "not-run").length], ["failed", leaves.filter((l) => l.status === "failed").length]].filter(([, c]) => c);
  const blades = groups.map(([look, c]) => ({ look, c, k: 1 }));
  for (let left = n - blades.length; left > 0; left--) blades.reduce((a, b) => (b.c / (b.k + 1) > a.c / (a.k + 1) ? b : a)).k++;
  return blades.flatMap((b) => Array(b.k).fill(b.look));
}
function drawLeaves(now, fr, px) {
  for (const u of model.items) {
    let born = model.born.get(u.key);
    if (born === undefined) { if (fr < u.arc) continue; born = now + (reduceMotion ? -2000 : (hash(u.key) % 220)); model.born.set(u.key, born); }
    const k = spring((now - born) / 1000);
    if (k <= 0) continue;
    // Muting eases in and out rather than snapping
    const muted = leafMuted(u), was = model.muteK.get(u.key) ?? (muted ? 1 : 0);
    const mk = reduceMotion ? +muted : was + ((muted ? 1 : 0) - was) * 0.18;
    model.muteK.set(u.key, mk);
    if (muted !== !!u.muted) { u.muted = muted; model.leafEls.get(u.key)?.classList.toggle("muted", muted); }
    const pulse = u.status === "failed" ? pulseOf(now) : 0;
    ctx.save();
    // A leaf leaving or arriving in a move between trees shrinks or grows
    const sc = u.scale ?? 1;
    if (sc <= 0) { ctx.restore(); continue; }
    ctx.globalAlpha = (query && !u.n.match ? 0.35 : 1) * (1 - 0.66 * muteOf(u.n)) * lerp(1, LEAF_MUTE.alpha, mk) * Math.min(1, sc * 1.5);
    if (pulse > 0) {
      const g = ctx.createRadialGradient(u.cx, u.cy, 0, u.cx, u.cy, u.L * 1.3);
      g.addColorStop(0, col("pulse", 0.4 * pulse)); g.addColorStop(1, col("pulse", 0));
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(u.cx, u.cy, u.L * 1.3, 0, TAU); ctx.fill();
    }
    // An opened whorl hangs on fine twigs from the branch tip
    if (u.n.fold === "whorl") {
      ctx.strokeStyle = col("twig"); ctx.lineWidth = 0.9 * px; ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(u.n.pos.x, u.n.pos.y); ctx.lineTo(lerp(u.n.pos.x, u.x, k), lerp(u.n.pos.y, u.y, k)); ctx.stroke();
    }
    ctx.translate(u.x, u.y);
    ctx.rotate(Math.atan2(u.dy, u.dx));
    const len = u.L * Math.max(k, 0.01) * lerp(1, LEAF_MUTE.size, mk) * (1 + 0.3 * pulse) * sc;
    if (u.cluster) {
      // A fan, fuller for a bigger cluster, its blades shared out by result
      // (see fanLooks); drawn outside in, so the middle blade lies on top
      const fan = u.leaves.length >= 5 ? [-0.62, 0.62, -0.32, 0.32, 0] : [-0.42, 0.42, 0];
      const looks = fanLooks(u.leaves, fan.length);
      fan.forEach((a, i) => { ctx.save(); ctx.rotate(a); drawBlade(looks[i], len * (a ? 0.8 + 0.14 * (1 - Math.abs(a)) : 1), px, false, hash(u.key) + i); ctx.restore(); });
    } else drawBlade(u.status, len, px, u.leaves[0].id === selected, hash(u.key));
    ctx.restore();
  }
}

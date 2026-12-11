// ---------- The end-on view: the open page's branch, seen from its tip -------------------------
// Sits at the foot of Details, centred, whenever a page is open. The
// page's cut is in the middle; its tests fan out from under its bark as a
// rosette, in kind order, the first at the top and running clockwise. They
// never fold here: past 24, every other leaf is shorter so the tips do not
// collide. Inside the cut, one ring for each thing the page does in the
// background, outermost first in written order, coloured by the tests that
// show it. A ring lights the leaves that show it, a leaf the rings it shows;
// clicking either opens it, so the view is also a way round the page
const XS_SIZE = 156, XS_TWO = 24, XS_RINGS = 8;
const RING_COLOUR = { proven: "ringWorks", failed: "ringBroken", untested: "ringPending" };
const xsCanvas = $("xsCanvas"), xc = xsCanvas.getContext("2d"), xsHits = $("xsHits");
// The ring and leaf under the pointer or with keyboard focus; when the
// branch was cut, for the leaves' spring; the page it was cut for
let xsHoverRing = null, xsFocusRing = null, xsHover = null, xsBorn = 0, xsPage = null, xsFrame = 0;

// Where everything goes, in view pixels
function xsGeom(page) {
  const info = model.info.get(page.id);
  const leaves = info?.leaves ?? [], behaviors = info?.behaviors ?? [];
  const cx = XS_SIZE / 2, cy = XS_SIZE / 2, R = XS_SIZE / 2 - 6;
  const two = leaves.length > XS_TWO;
  // A cut with rings needs room for them; a plain one stays small, so the
  // leaves carry the picture
  const disc = Math.max(6, R * (behaviors.length ? 0.5 : 0.38));
  const bark = clamp(disc * 0.12, 2.5, 6), heart = disc - bark;
  // Leaf bases, stalks and all, tuck under the bark. What shows grows with
  // the count: a few leaves make a small, neat rosette, many reach the edge
  const tuck = disc * 0.55, out = clamp(Math.min(R - disc, disc * (0.75 + 0.07 * leaves.length)), 10, 60), L = out + disc - tuck;
  const spots = leaves.map((l, i) => {
    const a = -Math.PI / 2 + (i / leaves.length) * TAU, len = two && i % 2 ? L - out * 0.3 : L;
    const dx = Math.cos(a), dy = Math.sin(a), mid = disc + (len - disc + tuck) * 0.5;
    return { l, i, a, len, x: cx + dx * tuck, y: cy + dy * tuck, bx: cx + dx * mid, by: cy + dy * mid };
  });
  // Up to 8 rings; with more, the innermost stands for the rest
  const shown = behaviors.length > XS_RINGS ? behaviors.slice(0, XS_RINGS - 1) : behaviors;
  const more = behaviors.length - shown.length, slots = shown.length + (more ? 1 : 0);
  const hole = heart * 0.3, top = heart * 0.94, step = slots ? (top - hole) / slots : 0;
  const band = (i) => ({ r: top - step * (i + 0.5), w: clamp(step * 0.36, 1.2, 3.4) });
  const rings = shown.map((b, i) => ({ id: b.id, b, ...band(i) }));
  if (more) rings.push({ id: `more:${page.id}`, b: null, more, ...band(slots - 1) });
  return { page, info, leaves, behaviors, cx, cy, disc, bark, heart, spots, rings, step, hole };
}
const ringAt = (g, x, y) => { const d = Math.hypot(x - g.cx, y - g.cy); return d <= g.heart ? g.rings.find((r) => Math.abs(d - r.r) <= g.step / 2) ?? null : null; };
const ringOf = (g, id) => g.rings.find((r) => r.id === id) ?? null;

// What is lit: a ring lights the leaves that show it, a leaf the rings it
// shows; everything else dims
function xsLight() {
  const hot = model.byId.get(xsHoverRing ?? xsFocusRing);
  if (hot) return { ring: (id) => id === hot.id, leaf: (l) => !!l.behaviors?.includes(hot.id) };
  const leaf = xsHover && model.byId.get(xsHover);
  if (leaf) return { ring: (id) => !!leaf.behaviors?.includes(id), leaf: (l) => l === leaf };
  return null;
}

function drawXs(now) {
  const g = xsGeom(xsPage), dpr = Math.min(devicePixelRatio || 1, 2), px = Math.round(XS_SIZE * dpr);
  if (xsCanvas.width !== px) { xsCanvas.width = xsCanvas.height = px; }
  xc.setTransform(dpr, 0, 0, dpr, 0, 0);
  xc.clearRect(0, 0, XS_SIZE, XS_SIZE);
  const light = xsLight();
  let settling = false;
  // Leaves first, so their bases tuck under the bark; the open one last,
  // outlined over its neighbours
  const drawLeaf = (sp) => {
    const t = (now - xsBorn - (reduceMotion ? 0 : sp.i * 22)) / 1000, k = reduceMotion ? 1 : spring(t);
    if (t < 1.2) settling = true;
    if (k <= 0) return;
    xc.save();
    xc.globalAlpha = !light || light.leaf(sp.l) ? 1 : 0.25;
    xc.translate(sp.x, sp.y);
    xc.rotate(sp.a);
    const big = sp.l.id === (xsHover ?? selected) ? 1.08 : 1;
    drawBlade(sp.l.status, sp.len * big * Math.max(k, 0.01), 1, sp.l.id === selected, hash(sp.l.id), xc);
    xc.restore();
  };
  for (const sp of g.spots) if (sp.l.id !== selected) drawLeaf(sp);
  const open = g.spots.find((sp) => sp.l.id === selected);
  if (open) drawLeaf(open);
  // The cut: bark around pale heartwood, lifted off the leaves by a soft
  // shadow. A pending page has pale bark with a dashed line through it, as
  // on the tree
  xc.save();
  xc.shadowColor = col("xsShadow"); xc.shadowBlur = 10; xc.shadowOffsetY = 2;
  xc.fillStyle = g.info.segment?.colour ?? col("xsBark");
  xc.beginPath(); xc.arc(g.cx, g.cy, g.disc, 0, TAU); xc.fill();
  xc.restore();
  if (g.page.status !== "observed") {
    xc.setLineDash([3, 3]); xc.strokeStyle = col("xsDash"); xc.lineWidth = Math.max(1, g.bark * 0.35);
    xc.beginPath(); xc.arc(g.cx, g.cy, g.disc - g.bark / 2, 0, TAU); xc.stroke();
    xc.setLineDash([]);
  }
  const heart = xc.createRadialGradient(g.cx - g.heart * 0.25, g.cy - g.heart * 0.3, 1, g.cx, g.cy, g.heart);
  heart.addColorStop(0, col("faceWood0")); heart.addColorStop(0.7, col("faceWood1")); heart.addColorStop(1, col("faceWood2"));
  xc.fillStyle = heart;
  xc.beginPath(); xc.arc(g.cx, g.cy, g.heart, 0, TAU); xc.fill();
  // The pale growing layer just inside the bark
  xc.strokeStyle = col("xsGrow"); xc.lineWidth = 1;
  xc.beginPath(); xc.arc(g.cx, g.cy, g.heart - 0.5, 0, TAU); xc.stroke();
  // Rings: colour carries the result; one no test ran is faint and dashed
  for (const r of g.rings) {
    xc.globalAlpha = !light || (r.b && light.ring(r.id)) ? 1 : 0.28;
    const st = r.b ? r.b.status : "untested";
    xc.strokeStyle = col(r.b ? RING_COLOUR[st] : "ringNone");
    xc.lineWidth = r.w;
    xc.lineCap = "round";
    if (!r.b) xc.setLineDash([0.1, 3.5]); else if (st === "untested") xc.setLineDash([3, 3.5]);
    xc.beginPath(); xc.arc(g.cx, g.cy, r.r, 0, TAU); xc.stroke();
    xc.setLineDash([]); xc.lineCap = "butt";
  }
  xc.globalAlpha = 1;
  // The open ring, and the one with keyboard focus, are outlined over
  // their neighbours: solid when open, dashed when only focused
  for (const r of g.rings) {
    if (r.id !== behaviorOpen && r.id !== xsFocusRing) continue;
    xc.strokeStyle = col("accent"); xc.lineWidth = 1.5;
    if (r.id !== behaviorOpen) xc.setLineDash([3, 2]);
    for (const o of [-1, 1]) { xc.beginPath(); xc.arc(g.cx, g.cy, r.r + o * (r.w / 2 + 1.2), 0, TAU); xc.stroke(); }
    xc.setLineDash([]);
  }
  const more = g.rings.find((r) => !r.b);
  if (more && g.hole > 7) {
    xc.fillStyle = col("xsText"); xc.textAlign = "center"; xc.textBaseline = "middle";
    xc.font = `600 ${g.hole > 14 ? 11 : 9}px ui-sans-serif, system-ui, sans-serif`;
    xc.fillText(`+${more.more}`, g.cx, g.cy + 0.5);
  }
  return settling;
}
// Draws now, and keeps drawing while the leaves are still springing out
function paintXs() {
  cancelAnimationFrame(xsFrame);
  if (!xsPage) return;
  const tick = (now) => { xsFrame = drawXs(now) ? requestAnimationFrame(tick) : 0; };
  tick(performance.now());
}

// Buttons over the leaves and rings, in the order they are drawn, so Tab
// walks round the rosette and then in through the rings. Leaf buttons take
// the pointer; ring buttons are for the keyboard, since the pointer finds a
// ring on the canvas itself
const xsEls = new Map();
let xsSig = "";
const ringLabel = (r) => (r.b ? `Behaviour · ${r.b.title} · ${behaviorText(r.b)}` : `${r.more} more behaviours`);
function xsButton(key, cls, label, pick, hover) {
  let b = xsEls.get(key);
  if (!b) {
    b = el("button", cls);
    b.type = "button";
    b.addEventListener("click", (e) => { e.stopPropagation(); pick(); });
    b.addEventListener("pointerenter", () => hover(true, false)); b.addEventListener("pointerleave", () => hover(false, false));
    b.addEventListener("focus", () => hover(true, true)); b.addEventListener("blur", () => hover(false, true));
    xsEls.set(key, b);
  }
  if (b.getAttribute("aria-label") !== label) b.setAttribute("aria-label", label);
  return b;
}
// Called whenever Details redraws: shows the view for the open page, or
// hides it when nothing is open
function syncXs() {
  const page = model && !model.empty ? selectedPage() : null;
  const box = $("xsec");
  box.hidden = !page;
  if (!page) { xsPage = null; cancelAnimationFrame(xsFrame); return; }
  if (page !== xsPage) { xsPage = page; xsBorn = performance.now(); xsHover = xsHoverRing = xsFocusRing = null; }
  const g = xsGeom(page), keep = new Set(), order = [];
  for (const sp of g.spots) {
    const l = sp.l;
    const b = xsButton(l.id, "xleaf", `Test: ${testName(l)} · ${RESULT_TEXT[l.status]}`, () => choose(l.id), (on) => {
      if (on) xsHover = l.id; else if (xsHover === l.id) xsHover = null;
      footXs(); paintXs();
    });
    b.dataset.id = l.id;
    b.setAttribute("aria-current", String(l.id === selected));
    b.style.transform = `translate(${sp.bx}px,${sp.by}px)`;
    keep.add(l.id); order.push(l.id);
  }
  for (const r of g.rings) {
    const b = xsButton(r.id, "xring", ringLabel(r), () => pickRing(r), (on, focus) => {
      if (!focus) return;
      xsFocusRing = on ? r.id : xsFocusRing === r.id ? null : xsFocusRing;
      footXs(); paintXs();
    });
    b.dataset.id = r.id;
    b.setAttribute("aria-pressed", String(r.id === behaviorOpen));
    b.style.transform = `translate(${g.cx}px,${g.cy - r.r}px)`;
    keep.add(r.id); order.push(r.id);
  }
  // Reorder only when the set changes, since moving a button drops its focus
  const sig = order.join("\n");
  if (sig !== xsSig) { xsSig = sig; for (const key of order) xsHits.append(xsEls.get(key)); }
  for (const [key, b] of xsEls) if (!keep.has(key)) { b.remove(); xsEls.delete(key); }
  footXs();
  paintXs();
}
// The popup over the view: what is under the pointer, or the page itself
function footXs() {
  const foot = $("xsFoot");
  if (!xsPage) return;
  const info = model.info.get(xsPage.id), leaves = info?.leaves ?? [], behaviors = info?.behaviors ?? [];
  const hotRing = xsHoverRing ?? xsFocusRing, node = model.byId.get(hotRing ?? xsHover);
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  let title, sub;
  if (hotRing && !node) { title = `${behaviors.length - (XS_RINGS - 1)} more`; sub = "Behaviours"; }
  else if (node?.type === "behavior") { title = node.title; sub = `Behaviour · ${behaviorText(node)}`; }
  else if (node?.type === "test") { title = testName(node); sub = `Test · ${RESULT_TEXT[node.status]}`; }
  else {
    title = xsPage.label;
    const broken = leaves.filter((l) => l.status === "failed").length;
    sub = [leaves.length ? plural(leaves.length, "test", "tests") : "No tests", broken ? `${broken} broken` : null, behaviors.length ? plural(behaviors.length, "behaviour", "behaviours") : null].filter(Boolean).join(" · ");
  }
  const text = `${title}\n${sub}`;
  if (foot.dataset.text === text) return;
  foot.dataset.text = text;
  foot.textContent = "";
  foot.append(el("strong", null, title), el("span", null, sub));
}
// A ring opens its behavior in Details while the replay stays on its step;
// the innermost "+N more" steps through the behaviours without a ring of
// their own, one per press
function pickRing(r) {
  if (r.b) { choose(r.id); return; }
  const rest = (model.info.get(xsPage.id)?.behaviors ?? []).slice(XS_RINGS - 1);
  const at = rest.findIndex((b) => b.id === behaviorOpen);
  if (rest.length) choose(rest[(at + 1) % rest.length].id);
}
// The pointer finds rings on the canvas; leaves have their own buttons
{
  const cut = xsCanvas.parentElement;
  const at = (e) => { const b = xsCanvas.getBoundingClientRect(); return xsPage ? ringAt(xsGeom(xsPage), ((e.clientX - b.left) / b.width) * XS_SIZE, ((e.clientY - b.top) / b.height) * XS_SIZE) : null; };
  const hoverRing = (id) => {
    if (id === xsHoverRing) return;
    xsHoverRing = id;
    cut.style.cursor = id ? "pointer" : "";
    footXs(); paintXs();
  };
  cut.addEventListener("pointermove", (e) => hoverRing(e.target === xsCanvas ? at(e)?.id ?? null : null));
  cut.addEventListener("pointerleave", () => hoverRing(null));
  xsCanvas.addEventListener("click", (e) => { const r = at(e); if (r) pickRing(r); });
}

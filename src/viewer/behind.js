// ---------- Behind: the code behind a page --------------------------------------------------------
// A page's `behind` is the newest change to backend code its own code
// calls: an API route, an edge function, a table (src/behind.mjs, dated by
// src/last-change.mjs). It is never wood of its own. It shows as a vein of
// warm light inside the page's own stretch, from its collar to its tip:
// what runs under the page's surface changed.
//
// Kept quiet on purpose, so a busy agent doesn't turn the tree into
// fireworks:
//   - at rest only for a change in the last day; after that only on hover,
//     in the peek and in Details, like the last change's grey dot
//   - in its first hour it is brighter, and a bead of light rises along it
//     now and then, each page on its own beat; never with reduced motion
//   - never on a pending page, whose dotted heart runs where the vein would
//   - dimmed with the rest of the tree while another page is hovered
// Hovered, the lifted section draws it in place of the trail's inside line
const behindOf = (page) => (page?.type === "page" && page.behind && !Number.isNaN(Date.parse(page.behind.at)) ? page.behind : null);
const behindAge = (c, now = Date.now()) => now - Date.parse(c.at);
// How strongly the vein shows: 1 in the first hour, 0.6 for the rest of
// the day, then only when the page is hovered
const behindStrength = (c, now = Date.now()) => (behindAge(c, now) < HOUR ? 1 : behindAge(c, now) < DAY ? 0.6 : 0);
const veinOn = (n) => (pictured(n.page) ? behindOf(n.page) : null);
// The page's own beat, so fresh veins don't pulse together
const veinBeat = (n) => [...n.page.path].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7) % 5000;

// The page's own stem from just above its collar to its tip, as points
// with their distance along it and the stem's girth there
function veinPoints(n) {
  if (n.vein) return n.vein;
  const s = n.segment, t0 = Math.min(0.5, (n.collar?.t ?? 0) + 0.04), N = 40, pts = [];
  let d = 0, prev = null;
  for (let i = 0; i <= N; i++) {
    const t = lerp(t0, 1, i / N), p = bez(s, t);
    if (prev) d += Math.hypot(p.x - prev.x, p.y - prev.y);
    pts.push({ x: p.x, y: p.y, d, r: radAt(s, t) });
    prev = p;
  }
  return (n.vein = pts);
}
// A soft glow and a bright core, easing in from nothing above the collar
// and thinning towards the tip; in the first hour, the rising bead
function drawVein(g, n, c, a, now, px) {
  const pts = veinPoints(n), L = pts.at(-1).d;
  if (L < 6 * px || a <= 0.01) return;
  const ends = (p) => smooth(0, Math.min(L * 0.18, 26 * px), p.d) * (1 - 0.65 * smooth(L * 0.55, L, p.d));
  g.save();
  g.lineCap = "round"; g.lineJoin = "round";
  const along = (style, width, alpha, blur = 0) => {
    g.strokeStyle = style;
    if (blur) { g.shadowColor = style; g.shadowBlur = blur * DPR; }
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i - 1], q = pts[i], e = ends(q);
      if (e <= 0.01) continue;
      g.globalAlpha = alpha * e;
      g.lineWidth = Math.max(width(q), 0.4 * px);
      g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(q.x, q.y); g.stroke();
    }
    g.shadowBlur = 0;
  };
  along(col("veinGlow"), (q) => Math.max(q.r * 0.28, 1.6 * px), (0.2 + 0.12 * nightK) * a, 4);
  along(col("veinCore"), (q) => Math.max(q.r * 0.05, 0.6 * px), 0.9 * a);
  if (!reduceMotion && behindAge(c) < HOUR) {
    const travel = 2200, cycle = 7000, beat = (now + veinBeat(n)) % cycle;
    if (beat < travel) {
      const head = easeInOutCirc(beat / travel) * (L + 30 * px), tail = 40 * px;
      bead(g, pts, head, tail, col("veinGlow"), Math.max(n.midR * 0.36, 2.4 * px), 0.4 * a, ends);
      bead(g, pts, head, tail, col("veinBead"), Math.max(n.midR * 0.1, 1 * px), 0.9 * a, ends);
    }
  }
  g.restore();
}
// Light along the points behind `head`, brightest at it, fading over `tail`
function bead(g, pts, head, tail, style, width, a, ends) {
  g.strokeStyle = style; g.lineWidth = width; g.lineCap = "round";
  for (let i = 1; i < pts.length; i++) {
    const behind = head - pts[i].d;
    if (behind < 0 || behind > tail) continue;
    g.globalAlpha = a * ends(pts[i]) * (1 - behind / tail) ** 2;
    g.beginPath(); g.moveTo(pts[i - 1].x, pts[i - 1].y); g.lineTo(pts[i].x, pts[i].y); g.stroke();
  }
}
// At rest, over the wood and under the veil
function drawBehindVeins(now, fr, px) {
  const t = Date.now();
  for (const n of model.branches) {
    const c = n.band && veinOn(n);
    if (!c) continue;
    const k = behindStrength(c, t) * smooth(0.6, 1, grownOf(n.segment, fr)) * (1 - 0.75 * muteOf(n)) * (1 - n.hov);
    swayed(n, () => drawVein(ctx, n, c, k, now, px));
  }
}
// Hovered, inside the lifted section (g is drawing source-atop): an older
// change shows here too, a little fainter
function liftBehindVein(g, n, now, px) {
  const c = veinOn(n);
  if (!c) return;
  g.globalCompositeOperation = "source-over";
  drawVein(g, n, c, Math.max(0.7, behindStrength(c)), now, px);
  g.globalCompositeOperation = "source-atop";
}

// ---- Words ----

// The mark that leads the words, drawn to match the tree: a little twig
// with its vein
function behindMark() {
  const i = el("i", "behind-mark");
  i.setAttribute("aria-hidden", "true");
  return i;
}
// "This page uses /api/plans.", "… the get-plans function.", "… the projects table."
function behindUses(c) {
  const t = c.through;
  if (!t?.name) return null;
  return t.kind === "table" ? `This page uses the ${t.name} table.` : t.kind === "function" ? `This page uses the ${t.name} function.` : `This page uses ${t.name}.`;
}
// "Code behind it changed 12 min ago", kept current by when.js
function behindLine(c, cls) {
  const line = el("span", cls);
  line.dataset.fresh = changeFresh(c);
  const text = el("span", "ago", `Code behind it changed ${agoText(c.at)}`);
  text.dataset.at = c.at;
  text.dataset.lead = "Code behind it changed";
  line.append(behindMark(), text);
  return line;
}
// In Details, inside the page's change card, under its own change. When the
// same commit changed both, who and what are said once, above
function behindPart(page) {
  const c = behindOf(page);
  if (!c) return null;
  const own = lastChangeOf(page), same = own && c.commit && own.commit === c.commit;
  const part = el("div", "behind");
  part.title = changeDate(c);
  part.append(behindLine(c, "when-line"));
  const who = changeWho(c);
  if (who && !same) part.append(el("p", "when-who", who));
  if (c.subject && !same) part.append(el("q", "when-what", c.subject));
  const uses = behindUses(c);
  if (uses) part.append(el("p", "when-file behind-uses", uses));
  part.append(codeLine(c));
  return part;
}
// In the peek, under the page's own lines: "Code behind it", then when and
// who on their own lines, so the card stays narrow
function peekBehindFill(box, page) {
  const c = behindOf(page);
  if (!c) return false;
  const head = el("span", "peek-ago peek-behind");
  head.dataset.fresh = changeFresh(c);
  head.append(behindMark(), el("span", null, "Code behind it"));
  const ago = el("span", "ago", changedText(c));
  ago.dataset.at = c.at;
  const when = el("span", "peek-who");
  when.append(ago);
  box.append(head, when);
  const who = changeWho(c);
  if (who) box.append(el("span", "peek-who", who));
  return true;
}

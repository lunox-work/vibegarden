// ---------- The app's tag on the trunk --------------------------------------------------------
const appTag = $("appTag"), appTagInfo = $("appTagInfo"), appTagIcon = $("appTagIcon");
const appCommitFormat = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" });
let appTagGraph = null;
// How far up the trunk it sits, 0 to 1
const TAG_AT = 0.38;

function setAppTagDetails() {
  // What the tree is (turf.js), for a screen with no hover and the keyboard
  const why = appWhy(), words = why.before + why.who + why.after;
  if ($("appTagWhy").textContent !== words) fillWhy($("appTagWhy"), why);
  if (appTagGraph === graph) return;
  appTagGraph = graph;
  const name = String(graph.title ?? graph.name ?? "").trim();
  $("appTagName").textContent = name;
  appTag.setAttribute("aria-label", name ? `About ${name}` : "About this app");
  // A data address, or a big icon's copy beside the pictures (src/icon.mjs)
  const icon = typeof graph.icon === "string" && /^(?:data:image\/|shots\/icon-[\w.-]+$)/.test(graph.icon) ? graph.icon : null;
  if (icon !== appTagIcon.getAttribute("src")) {
    appTagIcon.hidden = true;
    appTag.style.removeProperty("--tag-tint");
    if (icon) appTagIcon.src = icon;
    else appTagIcon.removeAttribute("src");
  }

  const date = graph.firstCommitDate;
  const parsed = typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date) ? Date.parse(date) : NaN;
  const commit = $("appTagCommit"), known = Number.isFinite(parsed);
  commit.hidden = !known;
  if (known) {
    commit.dateTime = date;
    commit.textContent = appCommitFormat.format(parsed);
  }
  $("appTagUnknown").hidden = known;
}

// How far back a past day is, cut into the wood in the favicon's place, "1d" with a small "ago" under
// it. Each letter is the strokes of a knife on a grid 10 high, after its width: a stroke bends
// through its points, and a corner is where one ends and the next begins
const CUTS = {
  0: [6, "3,0 5.4,1.6 6,5 5.4,8.4 3,10 .6,8.4 0,5 .6,1.6 3,0"],
  1: [5, ".3,2.7 1.8,1.6 3,0", "3,0 2.9,5 3,10", ".8,10 3,9.8 5.1,10"],
  2: [6, ".2,2.7 1,.7 3,0 5,.8 5.6,2.8 4.6,5.2 2.4,7.6 .2,10", ".2,10 3,9.7 6.1,9.9"],
  3: [6, ".4,1.5 1.8,.2 3.6,.1 5.2,1.2 5.2,3.2 4,4.5 2.2,4.9", "2.2,4.9 4.4,5.1 5.9,6.6 5.7,8.6 4,9.9 1.8,9.9 .1,8.5"],
  4: [6.2, "4.3,0 2.2,3.6 0,7", "0,7 3,6.8 6.3,7", "4.4,.2 4.3,5 4.4,10"],
  5: [6, "5.7,.1 3.2,.2 1,0", "1,0 .7,2.4 .6,4.5", ".6,4.5 2.6,3.7 4.8,4.3 6,6.4 5.4,8.8 3.4,10 1.6,9.9 0,8.8"],
  6: [6, "5.2,.1 2.6,1.6 .7,4.2 .1,7 1,9.2 3,10 5,9.2 5.9,7 5,4.9 3,4.2 1.2,5 .2,6.8"],
  7: [6, "0,.1 3,.3 6,0", "6,0 3.6,4.6 2,10"],
  8: [6, "3,4.7 1,3.7 .6,1.8 1.6,.3 3,0 4.4,.3 5.4,1.8 5,3.7 3,4.7 .9,5.8 0,7.6 .9,9.3 3,10 5.1,9.3 6,7.6 5.1,5.8 3,4.7"],
  9: [6, ".8,9.9 3.4,8.4 5.3,5.8 5.9,3 5,.8 3,0 1,.8 .1,3 1,5.1 3,5.8 4.8,5 5.8,3.2"],
  d: [5, "4.9,5.7 4,4.1 2.4,3.7 .7,4.8 0,6.9 .7,9 2.4,10 4,9.5 4.9,8", "5,-.4 4.9,5 5,10"],
  m: [7.4, "0,3.6 .1,7 0,10", "0,5.7 1.2,4.1 2.6,3.8 3.6,5.2 3.7,10", "3.7,5.7 4.9,4.1 6.3,3.8 7.3,5.2 7.4,10"],
  y: [5.8, "0,3.6 1.4,6.8 2.9,9.7", "5.8,3.6 4.2,7.6 2.4,11.4 .4,12.6"],
  a: [5, "4.9,5.7 4,4.1 2.4,3.7 .7,4.8 0,6.9 .7,9 2.4,10 4,9.5 4.9,8", "5,3.6 4.9,7 5,10"],
  g: [5, "4.9,5.7 4,4.1 2.4,3.7 .7,4.8 0,6.9 .7,9 2.4,10 4,9.5 4.9,8", "5,3.6 5,10.6 4,12.6 2.2,13.1 .2,12.2"],
  o: [5.4, "2.7,3.7 4.7,4.7 5.4,6.9 4.7,9 2.7,10 .7,9 0,6.9 .7,4.7 2.7,3.7"],
};
// A cut is a V: two walls that meet along its middle, each as light as it faces the light, which
// comes from the upper right, in CUT_TONES steps from shade to lit
const CUT_TONES = 12, CUT_STEP = 0.16;
// Adds a stroke to walls (a path for each tone) and rims (its outline): wide as the blade goes deep,
// to a point where it goes in and where it comes out, and thinner across the grain than along it
function cutStroke(points, wide, walls, rims) {
  const n = points.length, round = Math.hypot(points[0].x - points[n - 1].x, points[0].y - points[n - 1].y) < 1e-6;
  const at = (i) => (round ? points[(i + n - 1) % (n - 1)] : points[clamp(i, 0, n - 1)]), line = [];
  for (let i = 0; i < n - 1; i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)], steps = Math.max(2, Math.ceil(Math.hypot(c.x - b.x, c.y - b.y) / (CUT_STEP * wide)));
    const bend = (p, q, r, s, t) => 0.5 * (2 * q + (r - p) * t + (2 * p - 5 * q + 4 * r - s) * t * t + (3 * q - p - 3 * r + s) * t ** 3);
    for (let k = 0; k < steps; k++) line.push({ x: bend(a.x, b.x, c.x, d.x, k / steps), y: bend(a.y, b.y, c.y, d.y, k / steps) });
  }
  line.push(points[n - 1]);
  let long = 0;
  const along = line.map((p, i) => (long += i ? Math.hypot(p.x - line[i - 1].x, p.y - line[i - 1].y) : 0)), last = line.length - 1;
  const edge = line.map((p, i) => {
    const a = line[i ? i - 1 : round ? last - 1 : 0], b = line[i < last ? i + 1 : round ? 1 : last], d = unitV(b.x - a.x, b.y - a.y);
    const deep = round ? 1 : 0.3 + 0.7 * Math.sin(Math.PI / 2 * clamp(Math.min(along[i] + 0.1, long - along[i]) / (wide * 1.3), 0, 1));
    const w = wide / 2 * deep * (0.72 + 0.28 * Math.abs(d.y));
    return { nx: d.y, ny: -d.x, w };
  });
  const put = (q) => `${q.x.toFixed(2)} ${q.y.toFixed(2)}`, off = (i, side) => ({ x: line[i].x + edge[i].nx * edge[i].w * side, y: line[i].y + edge[i].ny * edge[i].w * side });
  for (const side of [1, -1]) for (let i = 0; i < last; i++) {
    // The wall on this side faces back across the cut
    const lit = -side * (edge[i].nx * 0.64 - edge[i].ny * 0.77);
    const tone = clamp(Math.floor((lit + 1) / 2 * CUT_TONES), 0, CUT_TONES - 1);
    walls[tone] += `M${put(line[i])}L${put(off(i, side))}L${put(off(i + 1, side))}L${put(line[i + 1])}Z`;
  }
  rims.push(`M${line.map((_, i) => put(off(i, 1))).join("L")}${round ? "Z" : "L"}${round ? "M" : ""}${line.map((_, i) => put(off(last - i, -1))).join("L")}Z`);
}
function carveAppTag(text, bare = false) {
  const walls = Array(CUT_TONES).fill(""), rims = [];
  let n = 0;
  const row = (words, size, base, wide, gap) => {
    const long = [...words].reduce((s, l) => s + CUTS[l][0] + gap, -gap) * size;
    let x = -long / 2;
    for (const letter of words) {
      const [w, ...strokes] = CUTS[letter];
      for (const stroke of strokes) {
        const points = stroke.split(" ").map((p) => { const [px, py] = p.split(",").map(Number); return { x: x + px * size, y: base + (py - 10) * size }; });
        // A hand isn't a ruler: each point a little off, the same way every time
        const loop = points.length > 3 && points[0].x === points.at(-1).x && points[0].y === points.at(-1).y;
        for (const p of points) { n++; p.x += Math.sin(n * 12.9) * 0.16 * size; p.y += Math.sin(n * 7.7) * 0.16 * size; }
        if (loop) points[points.length - 1] = points[0];
        cutStroke(points, wide, walls, rims);
      }
      x += (w + gap) * size;
    }
    return long;
  };
  const tail = bare ? -7 : text.includes("y") ? 1.2 : 0;
  const wide = Math.max(row(text, 1, 10, 1.6, 2.5), bare ? 0 : row("ago", 0.52, 16.2 + tail, 0.95, 2.8), bare ? 0 : 16);
  const cut = $("appTagCut"), rim = rims.join("");
  cut.setAttribute("viewBox", `${(-wide / 2 - 1).toFixed(2)} -1.4 ${(wide + 2).toFixed(2)} ${(20.2 + tail).toFixed(2)}`);
  // The edge of the wood turned up by the blade, the cut's own dark edge, and its walls
  cut.innerHTML = `<path class="lip" d="${rim}"/><path class="rim" d="${rim}"/>${walls.map((d, i) => (d ? `<path class="wall" style="--lit:${Math.round((i / (CUT_TONES - 1)) * 100)}%" d="${d}"/>` : "")).join("")}`;
}

// Sample the icon once at the size of the carving.
function tintAppTag() {
  const { naturalWidth, naturalHeight } = appTagIcon;
  const size = Math.max(naturalWidth, naturalHeight);
  if (!size) return;
  const sample = document.createElement("canvas");
  const w = sample.width = Math.max(1, Math.round(naturalWidth * 32 / size));
  const h = sample.height = Math.max(1, Math.round(naturalHeight * 32 / size));
  const pixels = sample.getContext("2d");
  let data;
  try {
    pixels.drawImage(appTagIcon, 0, 0, w, h);
    data = pixels.getImageData(0, 0, w, h).data;
  } catch {
    return; // A saved report can display a local image it cannot sample.
  }

  // Let the strongest color on the icon tint the wood. Neutral pixels
  // carry no weight, and sparse antialiasing counts less than solid ink.
  const colors = new Map();
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const chroma = Math.max(r, g, b) - Math.min(r, g, b);
    if (chroma < 24 || data[i + 3] < 64) continue;
    const key = (r >> 6) * 16 + (g >> 6) * 4 + (b >> 6);
    const color = colors.get(key) ?? { r: 0, g: 0, b: 0, weight: 0 };
    const weight = chroma * data[i + 3];
    color.r += r * weight;
    color.g += g * weight;
    color.b += b * weight;
    color.weight += weight;
    colors.set(key, color);
  }
  const tint = [...colors.values()].sort((a, b) => b.weight - a.weight)[0];
  if (tint) {
    const rgb = [tint.r, tint.g, tint.b].map((channel) => Math.round(channel / tint.weight));
    appTag.style.setProperty("--tag-tint", `rgb(${rgb.join(" ")})`);
  }
}

appTagIcon.onload = () => {
  tintAppTag();
  appTagIcon.hidden = false;
};
appTagIcon.onerror = () => { appTagIcon.hidden = true; };
appTagInfo.addEventListener("beforetoggle", (e) => {
  appTag.setAttribute("aria-expanded", String(e.newState === "open"));
  if (e.newState === "closed") delete appTagInfo.dataset.positioned;
});

// What is cut there now
let carved = null;
// The carving sits on the center of the drawn trunk. The route vein runs
// behind it and takes clicks on the exposed wood above and below.
function positionAppTag(drawn, now) {
  const root = drawn?.root, stem = root?.segment;
  if (mode !== "tree" || treeMotionEnd || bedOpen || bedFx || !stem ||
      grownOf(stem, front(now)) < 0.75) {
    hideAppTag();
    return;
  }
  const t = TAG_AT, p = bez(stem, t), at = root.sway ? swayAt(root.sway, p) : p;
  const { x, y } = toScreen(at.x, at.y);
  const carvingWidth = Math.min(radAt(stem, t) * 1.55, stem.len / 2) * cam.k;
  // The trunk where the patch ends, its thinnest there. The patch never covers more than this
  // much of it, however young the tree, so bark shows on both sides
  const trunk = 2 * radAt(stem, Math.min(1, t + carvingWidth / cam.k / stem.len)) * cam.k, most = Math.min(trunk * 0.8, stem.len * 0.42 * cam.k);
  // At the fitted zoom or when the icon would be too small, the glint alone: the favicon shows
  // once the tree is zoomed in. A past day's cut stays under the glint, as big as reads.
  const glint = carvingWidth < 19 || cam.k <= fitView().k * 1.05;
  const hitWidth = glint ? 0 : carvingWidth, ago = timeView?.ago;
  const halfW = Math.max(24, hitWidth) / 2, halfH = Math.max(28, hitWidth * 1.56) / 2;
  // Keep the marker on the bark while it fades at the edge of the view.
  appTag.style.transform = `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px)`;
  if (x - halfW < free.x0 || x + halfW > free.x1 || y - halfH < free.y0 || y + halfH > free.y1) {
    hideAppTag();
    return;
  }

  setAppTagDetails();
  // A trunk too thin for "ago" to read has the number alone
  const cut = ago ? `${ago}${most < 12 ? "" : " ago"}` : null;
  if (cut !== carved) {
    carved = cut;
    if (ago) { appTag.dataset.ago = ago; carveAppTag(ago, most < 12); }
    else delete appTag.dataset.ago;
  }
  const tangent = bezTan(stem, t);
  const swayAngle = root.sway ? Math.atan2(root.sway[1], root.sway[0]) : 0;
  appTag.toggleAttribute("data-glint", glint);
  appTag.style.setProperty("--tag-width", `${(ago ? most : glint ? Math.min(Math.max(22, carvingWidth), most) : carvingWidth).toFixed(2)}px`);
  appTag.style.setProperty("--tag-tilt", `${(Math.atan2(tangent.x, tangent.y) - swayAngle).toFixed(4)}rad`);
  const bark = stem.colour;
  if (appTag.style.getPropertyValue("--tag-bark") !== bark) appTag.style.setProperty("--tag-bark", bark);
  if (appTag.hidden) {
    appTag.hidden = false;
    appTag.inert = false;
  }
  if (appTagInfo.matches(":popover-open")) positionAppTagInfo(x, y, halfW, halfH);
}

function hideAppTag() {
  if (appTag.hidden) return;
  if (appTagInfo.matches(":popover-open")) appTagInfo.hidePopover();
  appTag.inert = true;
  appTag.hidden = true;
}

function positionAppTagInfo(x, y, halfW, halfH) {
  const gap = 10, left = free.x0 + gap, right = free.x1 - gap;
  const top = free.y0 + gap, bottom = free.y1 - gap;
  appTagInfo.style.maxWidth = `${right - left}px`;
  appTagInfo.style.maxHeight = `${bottom - top}px`;
  const w = appTagInfo.offsetWidth, h = appTagInfo.offsetHeight;
  const beside = x + halfW + gap, otherSide = x - halfW - gap - w;
  const fitsBeside = beside + w <= right || otherSide >= left;
  const px = fitsBeside ? (beside + w <= right ? beside : otherSide) : x - w / 2;
  const below = y + halfH + gap;
  const py = fitsBeside ? y - h / 2 : (below + h <= bottom ? below : y - halfH - gap - h);
  appTagInfo.style.left = `${clamp(px, left, right - w)}px`;
  appTagInfo.style.top = `${clamp(py, top, bottom - h)}px`;
  appTagInfo.dataset.positioned = "";
}

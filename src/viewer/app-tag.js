// ---------- The app's tag on the trunk --------------------------------------------------------
const appTag = $("appTag"), appTagInfo = $("appTagInfo"), appTagIcon = $("appTagIcon");
const appCommitFormat = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" });
let appTagGraph = null;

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

// The carving sits on the center of the drawn trunk. The route vein runs
// behind it and takes clicks on the exposed wood above and below.
function positionAppTag(drawn, now) {
  const root = drawn?.root, stem = root?.segment;
  if (mode !== "tree" || treeMotionEnd || bedOpen || bedFx || !stem ||
      grownOf(stem, front(now)) < 0.75) {
    hideAppTag();
    return;
  }
  const t = 0.38, p = bez(stem, t), at = root.sway ? swayAt(root.sway, p) : p;
  const { x, y } = toScreen(at.x, at.y);
  const carvingWidth = Math.min(radAt(stem, t) * 1.55, stem.len / 2) * cam.k;
  // At the fitted zoom or when the icon would be too small, use the glint in place of the carving.
  const glint = carvingWidth < 19 || cam.k <= fitView().k * 1.05;
  const hitWidth = glint ? 0 : carvingWidth;
  const halfW = Math.max(24, hitWidth) / 2, halfH = Math.max(28, hitWidth * 1.56) / 2;
  // Keep the marker on the bark while it fades at the edge of the view.
  appTag.style.transform = `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px)`;
  if (x - halfW < free.x0 || x + halfW > free.x1 || y - halfH < free.y0 || y + halfH > free.y1) {
    hideAppTag();
    return;
  }

  setAppTagDetails();
  const tangent = bezTan(stem, t);
  const swayAngle = root.sway ? Math.atan2(root.sway[1], root.sway[0]) : 0;
  appTag.toggleAttribute("data-glint", glint);
  appTag.style.setProperty("--tag-width", `${carvingWidth.toFixed(2)}px`);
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

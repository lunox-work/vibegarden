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

appTagIcon.onload = () => { appTagIcon.hidden = false; };
appTagIcon.onerror = () => { appTagIcon.hidden = true; };
appTagInfo.addEventListener("beforetoggle", (e) => {
  appTag.setAttribute("aria-expanded", String(e.newState === "open"));
  if (e.newState === "closed") delete appTagInfo.dataset.positioned;
});

// Both rivets sit on the center of the drawn trunk. The route vein runs
// behind the metal and takes clicks on the exposed wood above and below.
function positionAppTag(drawn, now) {
  const root = drawn?.root, stem = root?.segment;
  if (mode !== "tree" || treeMotionEnd || bedOpen || bedFx || !stem ||
      grownOf(stem, front(now)) < 0.75) {
    hideAppTag();
    return;
  }
  const t = 0.38, p = bez(stem, t), at = root.sway ? swayAt(root.sway, p) : p;
  const { x, y } = toScreen(at.x, at.y);
  const width = Math.min(clamp(radAt(stem, t) * cam.k * 1.55, 16, 31), stem.len * cam.k / 2);
  const halfW = Math.max(24, width) / 2, halfH = Math.max(28, width * 1.4) / 2;
  if (x - halfW < free.x0 || x + halfW > free.x1 || y - halfH < free.y0 || y + halfH > free.y1) {
    hideAppTag();
    return;
  }

  setAppTagDetails();
  const tangent = bezTan(stem, t);
  const swayAngle = root.sway ? Math.atan2(root.sway[1], root.sway[0]) : 0;
  appTag.hidden = false;
  // The favicon uses about two thirds of the plate. Below this width a
  // glint is easier to pick out than a 12 px picture between two rivets.
  appTag.toggleAttribute("data-glint", width < 19);
  appTag.style.setProperty("--tag-width", `${width.toFixed(2)}px`);
  appTag.style.setProperty("--tag-tilt", `${(Math.atan2(tangent.x, tangent.y) - swayAngle).toFixed(4)}rad`);
  appTag.style.transform = `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px)`;
  if (appTagInfo.matches(":popover-open")) positionAppTagInfo(x, y, halfW, halfH);
}

function hideAppTag() {
  if (appTag.hidden) return;
  if (appTagInfo.matches(":popover-open")) appTagInfo.hidePopover();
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

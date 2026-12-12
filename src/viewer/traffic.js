// Traffic is a measurement layer. It shares the route positions and
// leaves the garden's route hierarchy and test state alone.
let trafficData = TRAFFIC, trafficOn = false, trafficListOpen = false;
let trafficPaint = null;
const trafficNumbers = new Intl.NumberFormat("en");
const trafficMetric = { pageViews: "page views", requests: "requests", sessions: "sessions", visitors: "visitors" };
const trafficCount = (count, metric) => `${trafficNumbers.format(count)} ${metric}`;
const trafficSorted = (rows) => [...rows].sort((a, b) => b.count - a.count);

function trafficRootCounts(summary) {
  const sources = new Map();
  for (const row of summary.sources) {
    const group = sources.get(row.source) ?? { source: row.source, total: null, rows: [] };
    if (row.path) group.rows.push(row);
    else group.total = row.count;
    sources.set(row.source, group);
  }
  const canAdd = summary.manifest.kind === "events" || ["pageViews", "requests"].includes(summary.manifest.metric);
  return trafficSorted([...sources.values()].map(({ total, rows, ...source }) => ({
    ...source, rows: trafficSorted(rows),
    count: total ?? (canAdd || rows.length === 1 ? rows.reduce((sum, row) => sum + row.count, 0) : null),
  })));
}

function setTraffic(summary) {
  trafficData = summary;
  trafficPaint = null;
  if (!summary) trafficOn = trafficListOpen = false;
  renderTraffic();
}

function setupTraffic() {
  $("trafficToggle").onclick = () => {
    trafficOn = !trafficOn;
    if (!trafficOn) trafficListOpen = false;
    renderTraffic();
  };
  $("trafficCounts").onclick = () => {
    trafficListOpen = !trafficListOpen;
    renderTraffic();
  };
  renderTraffic();
}

function trafficPage(node) {
  const group = el("div", "traffic-page");
  group.id = "trafficPage";
  group.dataset.path = node.path;
  fillTrafficPage(group);
  return group;
}

function fillTrafficPage(target) {
  target.replaceChildren();
  target.hidden = !trafficOn || !trafficData;
  if (target.hidden) return;
  const path = target.dataset.path, metric = trafficMetric[trafficData.manifest.metric];
  const page = trafficData.pages.find((row) => row.path === path);
  const same = trafficData.sameRoute.find((row) => row.path === path);
  const loops = trafficData.transitions.find((row) => row.from === path && row.to === path);
  target.append(el("strong", null, page ? trafficCount(page.count, metric) : "No page total reported"));
  if (same) target.append(el("span", null, trafficCount(same.count, `${trafficData.manifest.kind === "events" ? "moves" : metric} within this route`)));
  if (loops) target.append(el("span", null, trafficCount(loops.count, `${metric} on recorded return links`)));
}

function renderTraffic() {
  const toggle = $("trafficToggle"), counts = $("trafficCounts"), panel = $("trafficPanel");
  toggle.hidden = !trafficData;
  toggle.setAttribute("aria-pressed", String(trafficOn));
  counts.hidden = !trafficOn;
  counts.setAttribute("aria-expanded", String(trafficListOpen));
  panel.hidden = !trafficListOpen;
  treeNeedsPaint = true;
  const page = $("trafficPage");
  if (page) fillTrafficPage(page);
  if (panel.hidden || !trafficData) return;

  const open = new Set([...panel.querySelectorAll("details[open]")].map((item) => item.dataset.measure));
  const first = !panel.childElementCount;
  const { manifest, pages, transitions, sources, sameRoute, excluded } = trafficData;
  const metric = trafficMetric[manifest.metric];
  const titles = new Map(model.pages.map(({ path, label }) => [path, label]));
  const title = (path) => titles.get(path) ?? path;
  const date = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short", timeZone: manifest.timezone });
  const windowLabel = `${date.format(new Date(manifest.from))} to ${date.format(new Date(manifest.to))} · ${manifest.timezone}`;
  panel.replaceChildren(
    el("h2", null, manifest.provider),
    el("p", "traffic-provenance", `${manifest.domain} · ${metric} · app-wide`),
    el("p", "traffic-provenance", windowLabel),
  );
  if (manifest.sample) panel.append(el("p", "traffic-sample", manifest.sample));
  if (!pages.length && !transitions.length && !sources.length) panel.append(el("p", "empty", "No measurements matched this map in the selected window."));
  const sections = [
    ["Sources", sources, (row) => row.path ? `${row.source} → ${title(row.path)}` : row.source,
      manifest.kind === "events" ? "recorded entries" : metric],
    ["Pages", pages, (row) => title(row.path), metric],
    ["Links", transitions, (row) => `${title(row.from)} → ${title(row.to)}`,
      manifest.kind === "events" ? "moves" : metric],
    ["Within a route", sameRoute, (row) => title(row.path), manifest.kind === "events" ? "moves" : metric],
  ];
  for (const [label, rows, name, unit] of sections) {
    if (!rows.length) continue;
    const details = el("details", "traffic-measure");
    details.dataset.measure = label;
    details.open = open.has(label) || (first && (label === "Sources" || (!sources.length && label === "Links")));
    details.append(el("summary", null, label));
    const list = el("ul");
    const ordered = trafficSorted(rows);
    const more = el("button", "traffic-more");
    more.type = "button";
    function appendRows() {
      for (const row of ordered.slice(list.childElementCount, list.childElementCount + 8)) {
        const item = el("li");
        item.append(el("span", null, name(row)), el("strong", null, trafficCount(row.count, unit)));
        list.append(item);
      }
      const left = ordered.length - list.childElementCount;
      more.hidden = left === 0;
      if (left) more.textContent = `Show ${Math.min(left, 8)} more`;
      else if (document.activeElement === more) details.firstElementChild.focus();
    }
    more.onclick = appendRows;
    details.append(list, more);
    appendRows();
    panel.append(details);
  }
  const skips = [
    [excluded.unmatched, "unmatched paths"], [excluded.ambiguous, "ambiguous paths"],
    [excluded.otherDomain, "paths from other domains"], [excluded.ambiguousOrder, "events with ambiguous ordering"],
  ].filter(([n]) => n).map(([n, label]) => trafficCount(n, label));
  if (skips.length) panel.append(el("p", "traffic-provenance", skips.join(" · ")));
}

function drawTraffic(fr, px) {
  if (!trafficOn || !trafficData || model.empty || reshapeFx || fr < model.maxArc) return;
  if (trafficPaint?.model !== model) {
    const nodes = new Map(model.pages.flatMap((page) => { const point = model.info.get(page.id); return point ? [[page.path, point]] : []; }));
    trafficPaint = {
      model, nodes,
      links: trafficSorted(trafficData.transitions).filter((row) => row.count && row.from !== row.to && nodes.has(row.from) && nodes.has(row.to)),
      roots: trafficRootCounts(trafficData).filter((row) => row.count !== 0).slice(0, 3),
    };
  }
  const selected = selectedPage()?.path;
  const night = document.documentElement.dataset.theme === "night";
  const palette = night ? "#9dd7e6" : "#246477";
  const caption = (text, x, y, width = 85) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(px, -px);
    ctx.font = "600 10px Overpass, system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineWidth = 2;
    ctx.lineJoin = "round";
    ctx.strokeStyle = night ? "#151b17" : "#f2edde";
    ctx.strokeText(text, 0, 0, width);
    ctx.fillStyle = palette;
    ctx.fillText(text, 0, 0, width);
    ctx.restore();
  };

  ctx.save();
  ctx.strokeStyle = ctx.fillStyle = palette;
  ctx.lineWidth = 1.35 * px;
  ctx.lineCap = "round";
  ctx.setLineDash([2 * px, 4 * px]);
  const links = trafficPaint.links.filter((row) => !selected || row.from === selected || row.to === selected).slice(0, selected ? 9 : 14);
  for (const link of links) {
    const a = trafficPaint.nodes.get(link.from).pos, b = trafficPaint.nodes.get(link.to).pos;
    const dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy);
    if (length < 8 * px) continue;
    const lift = Math.min(64 * px, length * 0.28);
    const x = (a.x + b.x) / 2 - dy / length * lift, y = (a.y + b.y) / 2 + dx / length * lift;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.quadraticCurveTo(x, y, b.x, b.y);
    ctx.stroke();
    const t = 0.8, u = 1 - t;
    const tipX = u * u * a.x + 2 * u * t * x + t * t * b.x, tipY = u * u * a.y + 2 * u * t * y + t * t * b.y;
    const heading = Math.atan2(u * (y - a.y) + t * (b.y - y), u * (x - a.x) + t * (b.x - x));
    ctx.save();
    ctx.translate(tipX, tipY);
    ctx.rotate(heading);
    ctx.beginPath();
    ctx.moveTo(4 * px, 0);
    ctx.lineTo(-3 * px, 3 * px);
    ctx.lineTo(-3 * px, -3 * px);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    if (selected || links.length < 6) caption(trafficNumbers.format(link.count), (a.x + b.x + 2 * x) / 4, (a.y + b.y + 2 * y) / 4);
  }
  const labelWidth = Math.min(142, W / (trafficPaint.roots.length + 0.55));
  const spacing = labelWidth * px;
  trafficPaint.roots.forEach((source, i, all) => {
    const x = (i - (all.length - 1) / 2) * spacing;
    const y = -23 * px;
    ctx.beginPath();
    ctx.moveTo(x, y + 9 * px);
    ctx.quadraticCurveTo(x * 0.7, -6 * px, 0, 0);
    ctx.stroke();
    const landing = source.rows.find((row) => trafficPaint.nodes.has(row.path) && (!selected || row.path === selected));
    if (landing) {
      const end = trafficPaint.nodes.get(landing.path).pos;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(end.x * 0.8, end.y * 0.44, end.x, end.y);
      ctx.stroke();
    }
    const name = source.source.length > 22 ? `${source.source.slice(0, 20)}…` : source.source;
    caption(name, x, y, labelWidth - 9);
    if (Number.isSafeInteger(source.count)) caption(trafficNumbers.format(source.count), x, y - 12 * px, labelWidth - 9);
  });
  ctx.restore();
}

// ---------- Theme: day and night ----------------------------------------------------------------
// Two looks for everything the canvas draws: day, as the viewer always was,
// and night, the same garden after dark. Every colour is a [day, night] pair;
// col(name, alpha) blends the pair at nightK, which runs 0 (day) to 1 (night)
// and eases across a switch in step with the panels, whose colours are
// registered custom properties that :root transitions (viewer.css). The
// choice is stored for every report in this browser; until one is made the
// system setting is followed. index.html sets data-theme before first paint
const THEME_KEY = "vibegarden:theme", THEME_MS = reduceMotion ? 0 : 500;
const ROUTE_COLORS = ["a", "lake", "b", "ochre", "violet", "slate"].map((name) => `var(--tube-${name})`);
const PALETTE = {
  // The viewer's selection accent, matching the tokens in viewer.css
  accent: ["#4d55a7", "#aab4ff"], accentSoft: ["#aab3f2", "#b6bfff"], accentGlow: ["#e3e8ff", "#dce1ff"],
  // The path up to the open or hovered page. By day the pale accent is lost
  // on wood under the hover veil, so it is deeper, with a light edge
  trail: ["#5860bd", "#b6bfff"], trailEdge: ["rgba(252,250,244,.75)", "rgba(252,250,244,0)"],
  // Light running up a hovered page's path: the pulses, their glow, and the
  // node at the top
  flowCore: ["#ffffff", "#f4f6ff"], flowStrand: ["#4d55a7", "#dfe3ff"], flowGlow: ["rgba(120,132,255,.55)", "rgba(170,180,255,.9)"],
  // The code behind a page (behind.js): a vein of warm sap inside its wood,
  // gold so it never reads as the accent trail that runs there on hover
  veinGlow: ["rgb(236,170,62)", "rgb(246,190,96)"], veinCore: ["rgb(255,240,196)", "rgb(255,236,190)"], veinBead: ["rgb(255,252,236)", "rgb(255,250,230)"],
  // Ground, shadows and roots
  groundLine: ["rgb(48,56,44)", "rgb(170,190,165)"],
  groundShadow: ["rgb(42,44,30)", "rgb(0,0,0)"],
  root0: ["rgba(52,58,44,.3)", "rgba(130,145,125,.2)"],
  root1: ["rgba(70,68,52,.16)", "rgba(110,122,105,.1)"],
  root2: ["rgba(90,82,62,0)", "rgba(90,100,85,0)"],
  // Wood: the dotted heart of a pending page and the lit flank
  heartDots: ["rgba(255,250,236,.7)", "rgba(200,212,196,.5)"],
  litLive: ["rgba(214,206,170,.13)", "rgba(196,220,236,.14)"],
  litDry: ["rgba(255,250,236,.2)", "rgba(170,184,196,.07)"],
  // Leaves: works in five greens, broken, pending
  leaf0: ["#4f7a4e", "#6fae6c"], leaf1: ["#5a8553", "#7cbb74"], leaf2: ["#466f47", "#64a266"], leaf3: ["#5f8a5a", "#82bf79"], leaf4: ["#4a7649", "#6aa868"],
  stalk: ["rgba(56,70,56,.8)", "rgba(150,166,146,.8)"],
  twig: ["rgba(56,70,56,.55)", "rgba(150,166,146,.55)"],
  pendingFill: ["rgba(225,230,208,.78)", "rgba(120,138,122,.3)"],
  pendingEdge: ["rgba(51,64,47,.78)", "rgba(206,220,200,.78)"],
  broken: ["#a8604e", "#e0866f"],
  brokenShade: ["rgba(70,24,14,.2)", "rgba(70,24,14,.25)"],
  brokenVein: ["rgba(250,226,214,.45)", "rgba(255,232,222,.45)"],
  greenShade: ["rgba(16,36,22,.2)", "rgba(8,24,14,.25)"],
  greenVein: ["rgba(226,234,204,.55)", "rgba(226,240,210,.5)"],
  pulse: ["rgb(168,96,78)", "rgb(224,134,111)"],
  // Sections: shading across a hovered stem, bark and cambium, collars
  shadeDark: ["rgba(14,22,16,.32)", "rgba(0,0,0,.4)"], shadeDarkDry: ["rgba(84,74,52,.16)", "rgba(0,0,0,.2)"],
  shadeLit: ["rgba(255,250,232,.2)", "rgba(200,225,240,.16)"], shadeLitDry: ["rgba(255,252,240,.35)", "rgba(180,195,205,.1)"],
  sheen: ["rgba(255,255,246,.3)", "rgba(220,235,245,.22)"], sheenDry: ["rgba(255,255,250,.5)", "rgba(190,205,215,.12)"],
  cambium: ["rgba(214,226,168,.5)", "rgba(170,200,130,.4)"], barkLayer: ["rgba(16,24,18,.4)", "rgba(0,0,0,.45)"],
  cambiumDry: ["rgba(255,252,238,.75)", "rgba(150,160,150,.35)"], barkDry: ["rgba(110,96,68,.3)", "rgba(0,0,0,.3)"],
  collarShadow: ["rgba(20,28,22,.26)", "rgba(0,0,0,.4)"],
  collarLit: ["rgba(226,220,188,.3)", "rgba(190,210,225,.22)"], collarLitDry: ["rgba(255,250,236,.55)", "rgba(170,185,195,.15)"],
  // The veil over the rest of the tree
  veil: ["rgba(236,230,216,.68)", "rgba(17,24,20,.7)"],
  veilHover: ["rgba(236,230,216,.64)", "rgba(17,24,20,.66)"],
  paper: ["#ece6d8", "#111814"],
  liftShadow: ["rgba(31,42,35,.22)", "rgba(0,0,0,.5)"],
  // The cut face at a section's base
  faceDark: ["rgba(20,28,22,.18)", "rgba(0,0,0,.25)"],
  faceCambium: ["#8fa65f", "#7d9454"],
  faceWood0: ["#f7f0dc", "#cfc6ad"], faceWood1: ["#eadfc4", "#bcb196"], faceWood2: ["#d8c8a2", "#a89b7c"],
  faceRings: ["rgba(150,112,62,.34)", "rgba(110,82,46,.4)"],
  facePith: ["rgba(122,88,48,.6)", "rgba(100,72,40,.6)"],
  faceRim: ["rgba(255,250,236,.35)", "rgba(220,230,235,.25)"],
  // The end-on view at the foot of Details
  xsShadow: ["rgba(31,42,35,.3)", "rgba(0,0,0,.5)"],
  xsBark: ["rgb(56,70,56)", "rgb(118,126,114)"],
  xsDash: ["rgba(255,250,236,.85)", "rgba(220,228,215,.8)"],
  xsGrow: ["rgba(250,243,222,.7)", "rgba(220,215,200,.5)"],
  ringWorks: ["#4f7a4e", "#6fae6c"], ringBroken: ["#a8604e", "#e0866f"],
  ringPending: ["rgba(51,64,47,.5)", "rgba(206,220,200,.5)"], ringNone: ["rgba(51,64,47,.4)", "rgba(206,220,200,.35)"],
  xsText: ["#33402f", "#e3e8de"],
};
// Wood by girth, as rgb, for woodColour (model.js): day is WOOD and DRY
const WOOD_NIGHT = { twig: [150, 158, 136], bark: [118, 126, 114], old: [92, 98, 90] };
const DRY_NIGHT = [80, 84, 72];

function parseColour(s) {
  if (s[0] === "#") { const h = s.slice(1); return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)).concat(h.length > 6 ? parseInt(h.slice(6, 8), 16) / 255 : 1); }
  const v = s.slice(s.indexOf("(") + 1, -1).split(",").map(Number);
  return v.length === 3 ? [...v, 1] : v;
}
const PAL = Object.fromEntries(Object.entries(PALETTE).map(([k, [d, n]]) => [k, [parseColour(d), parseColour(n)]]));
let nightK = document.documentElement.dataset.theme === "night" ? 1 : 0;
// Bumped whenever the blend moves, so anything built from colours (the
// wood's shading gradients) knows to build again
let paletteV = 0, themeFx = null;
const paletteCache = new Map();
// A palette colour at the current blend, its alpha times a
function col(name, a = 1) {
  if (a === 1) { const c = paletteCache.get(name); if (c && c.v === paletteV) return c.s; }
  const [d, n] = PAL[name], k = nightK;
  const s = `rgba(${Math.round(lerp(d[0], n[0], k))},${Math.round(lerp(d[1], n[1], k))},${Math.round(lerp(d[2], n[2], k))},${+(lerp(d[3], n[3], k) * a).toFixed(3)})`;
  if (a === 1) paletteCache.set(name, { v: paletteV, s });
  return s;
}
const mixRgb = (day, night) => day.map((v, i) => Math.round(lerp(v, night[i], nightK)));
const leafGreen = (tone) => col(`leaf${tone % 5}`);
// Moves the blend on; true while a switch is running. Called each frame
function themeTick(now) {
  if (!themeFx) return false;
  const t = clamp((now - themeFx.t0) / THEME_MS, 0, 1);
  nightK = lerp(themeFx.from, themeFx.to, smooth(0, 1, t));
  paletteV++;
  if (t >= 1) themeFx = null;
  return true;
}

const themeButton = $("theme");
const isNight = () => document.documentElement.dataset.theme === "night";
function storedTheme() { try { const t = localStorage.getItem(THEME_KEY); return t === "night" || t === "day" ? t : null; } catch { return null; } }
function setTheme(night, { remember = false } = {}) {
  if (remember) { try { localStorage.setItem(THEME_KEY, night ? "night" : "day"); } catch {} }
  if (isNight() !== night) {
    document.documentElement.dataset.theme = night ? "night" : "day";
    treeNeedsPaint = true;
    if (THEME_MS) themeFx = { from: nightK, to: night ? 1 : 0, t0: performance.now() };
    else { nightK = night ? 1 : 0; paletteV++; }
  }
  syncThemeButton();
}
function syncThemeButton() {
  const night = isNight();
  themeButton.setAttribute("aria-pressed", String(night));
  themeButton.title = night ? "Switch to day" : "Switch to night";
}
themeButton.addEventListener("click", () => setTheme(!isNight(), { remember: true }));
// The system setting leads until someone picks
const systemDark = matchMedia("(prefers-color-scheme: dark)");
systemDark.addEventListener("change", (e) => { if (!storedTheme()) setTheme(e.matches); });
syncThemeButton();

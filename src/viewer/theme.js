// ---------- Theme: day and night ----------------------------------------------------------------
// Two looks for everything the canvas draws: day, as the viewer always was,
// and night, the same garden after dark. Every colour is a [day, night] pair;
// col(name, alpha) gives the one for nightK, 0 by day and 1 by night. A switch
// changes everything at once, the page as it is opening out from the button
// over the page as it was (a view transition): faded, words and their ground
// met in one grey halfway, and each part went at its own pace. The choice is
// stored for every report in this browser; until one is made the system setting
// is followed. index.html sets data-theme before first paint
const THEME_KEY = "vibegarden:theme";
// The lines' colours, in the order they are given out (pageRouteColors in
// model.js), each well apart from the next (viewer.css); Home's is its own
const ROUTE_COLORS = ["cobalt", "brown", "navy", "magenta", "sky", "purple", "amber", "pink"].map((name) => `var(--tube-${name})`);
const HOME_COLOR = "var(--tube-home)";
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
  root0: ["rgba(66,54,42,.3)", "rgba(130,145,125,.2)"],
  root1: ["rgba(84,70,54,.16)", "rgba(110,122,105,.1)"],
  root2: ["rgba(90,82,62,0)", "rgba(90,100,85,0)"],
  // Wood: the lit flank
  litLive: ["rgba(214,206,170,.13)", "rgba(196,220,236,.14)"],
  // Leaves: a page the browser opened, in seven greens from the shade to the sun
  leaf0: ["#2f4a31", "#365a3f"], leaf1: ["#3a5937", "#426a47"], leaf2: ["#47683e", "#4f7a4f"], leaf3: ["#557846", "#5d8a57"],
  leaf4: ["#66884d", "#6e9b60"], leaf5: ["#7a9b57", "#84ae6b"], leaf6: ["#93ae65", "#9fc27c"],
  // A fir's needles (fir.js), bluer and deeper than leaves, so the same
  // seven steps read as another tree
  fir0: ["#1d3a30", "#1c3a30"], fir1: ["#25473a", "#244739"], fir2: ["#2f5644", "#2d5543"], fir3: ["#3a664f", "#38654d"],
  fir4: ["#48785c", "#46775a"], fir5: ["#5b8c6c", "#598b6a"], fir6: ["#74a381", "#74a582"],
  firLine: ["#3a664f", "#86b696"],
  // A plum's blossom (plum.js): seven pinks from the shade to the sun, the
  // gold hearts of its flowers, and the petals that fall behind it
  plum0: ["#c0627f", "#a04f6b"], plum1: ["#cf7590", "#b2607c"], plum2: ["#dc8aa2", "#c4738d"], plum3: ["#e79fb3", "#d3889f"],
  plum4: ["#efb3c3", "#df9db1"], plum5: ["#f5c6d2", "#e9b3c3"], plum6: ["#fad9e1", "#f2cad5"],
  plumLine: ["#c0627f", "#e9b3c3"], plumHeart: ["#d79a2b", "#e6b955"], petal: ["#eba9bb", "#d58da3"], petalDeep: ["#d98299", "#b9708a"],
  // Its red pockets, and gold: their edge and the ingots (new-year.js). The
  // red is truer than a broken page's terracotta, and nothing else has it
  pocket: ["#cf2230", "#d63340"], pocketLit: ["#e23c45", "#e54e57"], pocketShade: ["#a31523", "#a71f2d"],
  ingot: ["#d0a243", "#c89d45"], ingotLit: ["#ebca74", "#e2c16e"], ingotGlint: ["#fff6d6", "#fdf0c8"], ingotShade: ["#7f5a1a", "#6e4f18"], ingotEdge: ["#7d5716", "#5c4212"],
  // The outline of a leaf still to come, and the wash inside it
  leafLine: ["#4f7442", "#b4d494"], leafWash: ["#6e9152", "#8fb877"],
  pendingFill: ["rgba(225,230,208,.78)", "rgba(120,138,122,.3)"],
  pendingEdge: ["rgba(51,64,47,.78)", "rgba(206,220,200,.78)"],
  broken: ["#a8604e", "#e0866f"],
  brokenShade: ["rgba(70,24,14,.2)", "rgba(70,24,14,.25)"],
  brokenVein: ["rgba(250,226,214,.45)", "rgba(255,232,222,.45)"],
  pulse: ["rgb(168,96,78)", "rgb(224,134,111)"],
  // Sections: shading across a hovered stem, bark and cambium, collars
  shadeDark: ["rgba(14,22,16,.32)", "rgba(0,0,0,.4)"],
  shadeLit: ["rgba(255,250,232,.2)", "rgba(200,225,240,.16)"],
  sheen: ["rgba(255,255,246,.3)", "rgba(220,235,245,.22)"],
  cambium: ["rgba(214,226,168,.5)", "rgba(170,200,130,.4)"], barkLayer: ["rgba(16,24,18,.4)", "rgba(0,0,0,.45)"],
  collarShadow: ["rgba(20,28,22,.26)", "rgba(0,0,0,.4)"],
  collarLit: ["rgba(226,220,188,.3)", "rgba(190,210,225,.22)"],
  // The veil over the rest of the tree
  veil: ["rgba(236,230,216,.68)", "rgba(17,24,20,.7)"],
  veilHover: ["rgba(236,230,216,.82)", "rgba(17,24,20,.84)"],
  paper: ["#f8f6f1", "#141816"],
  // A node (routes.js) of a page without a vein, in muted ink (--muted),
  // and the ring round the page in hand, in ink
  nodeMuted: ["#5a645b", "#95a197"],
  nodeHeld: ["rgba(31,42,35,.9)", "rgba(232,238,226,.9)"],
  // Christmas (festive.js): flakes a cool grey on the day's pale paper, warm
  // lights, and a gold star with its shaded side
  snow: ["rgba(140,162,188,.8)", "rgba(226,234,244,.85)"],
  // What the people wear (festive.js): Santa's coat, the one red here, a deep
  // berry clear of a broken page's terracotta; fur, boots, and warm wool
  santa: ["#a92f3c", "#bb4450"], fur: ["#faf6ec", "#e4e4dc"], boot: ["#2c2524", "#1a1615"], antler: ["#7a5b3c", "#9a7a56"],
  knit0: ["#d9a441", "#d9ab55"], knit1: ["#e7dcc4", "#d3c9b2"], knit2: ["#8fb0d4", "#8aa9cc"],
  lightCore: ["#fff6d8", "#fff3cf"], lightGlow: ["rgba(255,214,110,.75)", "rgba(255,200,96,.7)"],
  // A present's paper (festive.js): a deep green, a deep blue, a mustard and a teal, none pale
  gift0: ["#2f6a4e", "#3f8262"], gift1: ["#2f4b80", "#48679f"], gift2: ["#c9932e", "#d3a044"], gift3: ["#237a80", "#3b9299"],
  // A bauble (routes.js): its gold cap and thread, the shade and glint of its glass
  // silver on the young firs, whose pages have no line to take a colour from
  silver: ["#c3ccd2", "#b3bec6"],
  baubleCap: ["#c79a3a", "#e0bd62"], baubleShade: ["rgba(20,26,40,1)", "rgba(8,10,16,1)"], baubleGlint: ["rgba(255,255,255,1)", "rgba(255,255,255,1)"],
  star: ["#f0bf45", "#f6cf6a"], starShade: ["#cf9527", "#d59f3a"],
  // The earth a sapling comes up out of (ground.js), the side facing the
  // sun a little lit: brown earth, never terracotta, which would read as red
  soil: ["#5a4a39", "#2e2620"], soilLit: ["#7d6649", "#3f3427"],
  // The bed the saplings stand on (ground.js): plots of dark tilled earth
  // in the grass, a little raised, lit on the right, with furrows along
  // them; a plot in hand glows warm ochre. Never green or red, never
  // terracotta
  plot: ["#6e5641", "#30271f"], plotLit: ["#8c6e50", "#41352a"], plotDark: ["#4b3b2c", "#1d1712"], plotSide: ["#3e3024", "#15110d"],
  plotEdge: ["rgba(52,38,26,.4)", "rgba(0,0,0,.45)"], plotGlow: ["rgba(214,158,44,1)", "rgba(232,190,96,1)"],
  // A name on the grass (turf.js): the grass pressed flat and paler; the
  // letters the plots' own earth by day, pale by night, when earth would be
  // lost on dark grass; their lit edge
  pressed: ["#bccd89", "#41583a"],
  words: ["#443322", "#dccdaa"], wordsLit: ["rgba(228,238,190,.8)", "rgba(0,0,0,.5)"],
  // The light the people beckon with (people.js): warm and pale on the
  // lawn, never green or red
  beckon: ["rgba(255,247,222,1)", "rgba(255,224,160,1)"],
  // A journey that needs a sign-in: the padlock over its person
  // (people.js), ochre and ink, never green or red, its underside in shade
  tape: ["#e2ab2c", "#c9982c"], tapeShade: ["#c08f22", "#a47b22"], tapeInk: ["#1f2a23", "#10160f"],
  // The garden's platform, a raised slab of turf: a lawn on top, lighter at
  // the back, with soft patches of light and shade, short blades all over
  // and tufts of longer ones in four greens, their tips caught by the
  // light, softer and yellower than the leaves'; soil on the sides, the one facing right lit, the one facing
  // left in shade, darker low down, the turf's edge hanging over it; a pale
  // lip round its edge. Grass is the one green off the tree, and only on
  // this ground and round the plots at one tree's foot
  bedTop: ["#a2b670", "#2c3d26"], bedBack: ["#b8c98a", "#34482d"], bedSideLit: ["#a88a62", "#2b241b"], bedSide: ["#8c7150", "#221c15"],
  bedDeep: ["rgba(58,38,18,.2)", "rgba(0,0,0,.3)"], turfLit: ["#8ea65c", "#27371f"], turf: ["#728a48", "#1d2a19"],
  bedLip: ["rgba(236,244,206,.75)", "rgba(190,214,170,.18)"], lawnDark: ["#7f9a55", "#22321e"], lawnLit: ["#c7d796", "#3d5334"],
  grass0: ["#6f8c45", "#2f4a2a"], grass1: ["#86a352", "#3d5a33"], grass2: ["#9dba62", "#4b6a3d"], grass3: ["#b6cc7a", "#5c7c48"],
  liftShadow: ["rgba(31,42,35,.22)", "rgba(0,0,0,.5)"],
  // An open stone's plot (fence.js): a post-and-rail fence round it in
  // weathered wood, lit on the side facing right, with a pale top and a
  // dark edge under each rail; flagstones a shade off the paper between its
  // cells, their edge in shade and their top lit
  fence: ["#8a7055", "#6f6456"], fenceLit: ["#b49770", "#94866f"], fenceTop: ["#dbc6a2", "#b7a98f"], fenceEdge: ["rgba(62,44,26,.5)", "rgba(0,0,0,.5)"],
  stone: ["#e4dccb", "#565e57"], stoneSide: ["#aba18b", "#353c37"], stoneLit: ["rgba(252,248,238,.55)", "rgba(130,144,132,.3)"],
  stoneEdge: ["rgba(90,78,60,.35)", "rgba(190,204,188,.16)"],
  // The people round the one tree (people.js): a coat each in the blues,
  // plum, ochre, violet and ink, never green or red; weathered trousers and
  // shoes; skin and four hair colours. One who needs a sign-in is a slate
  // silhouette, under an ochre padlock with a metal shackle
  coatBlue: ["#4d6fa3", "#6a8cc4"], coatPlum: ["#7d4e72", "#a06d95"], coatOchre: ["#b9852f", "#cf9f4d"], coatViolet: ["#6657a3", "#8878c4"], coatInk: ["#3b4651", "#64717d"],
  trousers: ["#3a434b", "#2b333a"], shoe: ["#2b2622", "#1d1a17"], skin: ["#e0b593", "#c49b7b"],
  hair0: ["#4a392c", "#3a2d23"], hair1: ["#2b2522", "#211c19"], hair2: ["#8a6a3e", "#7a5d36"], hair3: ["#6b4530", "#5a3a28"],
  silhouette: ["#a4aba2", "#4c554f"], silhouetteEdge: ["rgba(60,70,62,.3)", "rgba(200,212,200,.16)"], shackle: ["#7f877e", "#a3ab9f"],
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
// Wood by girth, as rgb, for woodColour (model.js): day is WOOD
const WOOD_NIGHT = { twig: [168, 152, 132], bark: [138, 124, 108], old: [112, 100, 88] };

function parseColour(s) {
  if (s[0] === "#") { const h = s.slice(1); return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)).concat(h.length > 6 ? parseInt(h.slice(6, 8), 16) / 255 : 1); }
  const v = s.slice(s.indexOf("(") + 1, -1).split(",").map(Number);
  return v.length === 3 ? [...v, 1] : v;
}
const PAL = Object.fromEntries(Object.entries(PALETTE).map(([k, [d, n]]) => [k, [parseColour(d), parseColour(n)]]));
let nightK = document.documentElement.dataset.theme === "night" ? 1 : 0;
// Bumped on a switch, so anything built from colours (the
// wood's shading gradients) knows to build again
let paletteV = 0;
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
const themeButton = $("theme");
const isNight = () => document.documentElement.dataset.theme === "night";
function storedTheme() { try { const t = localStorage.getItem(THEME_KEY); return t === "night" || t === "day" ? t : null; } catch { return null; } }
function setTheme(night, { remember = false } = {}) {
  if (remember) { try { localStorage.setItem(THEME_KEY, night ? "night" : "day"); } catch {} }
  if (isNight() !== night) {
    const root = document.documentElement, turn = {};
    setTheme.turn = turn;
    const swap = () => {
      root.dataset.theme = night ? "night" : "day";
      nightK = night ? 1 : 0;
      paletteV++;
      treeNeedsPaint = true;
      syncThemeButton();
    };
    if (!canMorph || document.hidden) { swap(); return; }
    // The whole page as one picture, with nothing fading on its own (viewer.css)
    const at = themeButton.getBoundingClientRect(), x = at.left + at.width / 2, y = at.top + at.height / 2;
    root.style.setProperty("--turn-at", `${x}px ${y}px`);
    root.style.setProperty("--turn-r", `${Math.ceil(Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)))}px`);
    root.toggleAttribute("data-theming", true);
    const fade = document.startViewTransition(swap), done = () => { if (setTheme.turn === turn) root.removeAttribute("data-theming"); };
    fade.ready.catch(() => {});
    fade.finished.then(done, done);
    return;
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

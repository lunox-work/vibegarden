// Vibegarden viewer. Pages are branches of one tree: the app's sitemap.
// (Tests as leaves on the branches, and their replay, are set aside in
// stash/: see stash/README.md.)
//
// The viewer is split into parts that render.mjs joins, in its PARTS order,
// inside one function scope in one offline HTML file. This part loads first:
// the shared state, constants and helpers every other part reads and writes.
//
// Techniques:
//   - pipe-model girth: a stem is as thick as the pages it carries, and
//     tapers to its thickest child
//   - a growth front travelling the branches at constant arc speed
//   - camera moves eased over a time scaled by distance

// The garden. A live page swaps it for each snapshot (applyGraph in live.js)
let graph = shownJourneys(linkViews(JSON.parse(document.getElementById("data").textContent)));
// A user no page asks a sign-in of yet (role.signin "visitor",
// docs/specs/2026-12-20-no-false-signin-design.md) sees what Visitor sees,
// and nothing of theirs was seen: no journey of its own on screen, no
// person, no bare tree, and nothing said: they are set aside in
// graph.alike. A page that stops a visitor brings them back
function shownJourneys(g) {
  const roles = g?.roles ?? [], alike = roles.filter((r) => r.signin === "visitor" && r.name !== "guest");
  return alike.length ? { ...g, roles: roles.filter((r) => !alike.includes(r)), alike } : g;
}
// In a live page, what the garden is doing while it grows ("Reading the code…")
let liveStage = null;
// The picture pass under way: { pages, done, total, nos } (pages: the node
// ids the browser has open, in every journey and branch at once; nos: each
// one's number in the pass), or null
let liveTaking = null;
// And what its host wants said, such as the app not running
let liveNotice = null;
// The app's own address as the host has it now ("http://localhost:5173"): it
// may move to another port while the garden runs (src/host/proxy.mjs). Null
// where the host doesn't say: the graph's is used then (page.js)
let liveApp = typeof LIVE?.app === "string" ? LIVE.app : null;
// The host says the app isn't answering (its notice, "Your app isn't running
// at :5173"). An open page then shows its saved picture and says so: nothing
// of it is the app as it is now (frame.js, page-history.js)
const APP_DOWN = /^Your app isn['’]t running/;
const APP_DOWN_WORDS = "Your app isn't running.";
let appDown = APP_DOWN.test(LIVE?.notice ?? "");
// In an app builder's preview (Lovable, Bolt, Replit) the builder's own chat
// stands left of the garden, so the garden adds no second left panel while
// the preview is narrow (room.js). The builder is named from the preview's
// address, where it can tell: a test names it in LIVE.builder
const PREVIEW = LIVE?.preview === true;
const BUILDER = PREVIEW ? (LIVE?.builder ?? (/(^|\.)(lovable\.app|lovableproject\.com)$/.test(location.hostname) ? "lovable" : null)) : null;
const ROOM_WIDE = 1000;
// Lovable floats its own edit toolbar over the bottom of its preview: the
// tree, an open page and its pictures keep this much clear of it
const ROOM_FLOOR = 56;
const roomy = () => innerWidth >= ROOM_WIDE;
const $ = (id) => document.getElementById(id);
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const easeOutCubic = (t) => 1 - (1 - t) ** 3;
// Smooth both ends and through the middle: no step at the halfway point
const easeInOutCubic = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const easeInOutCirc = (t) => (t < 0.5 ? (1 - Math.sqrt(1 - (2 * t) ** 2)) / 2 : (Math.sqrt(1 - (-2 * t + 2) ** 2) + 1) / 2);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
function mulberry32(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function hash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

// How long the wood takes to grow. A tree this browser has grown before (a
// later visit, another journey) grows quickly, its leaves and veins coming in
// with its wood; only the first growth is slow (freshStart)
const GROW_FULL_MS = reduceMotion ? 0 : 1500, GROW_QUICK_MS = reduceMotion ? 0 : 650;
const GREW_KEY = "vibegarden:grew";
let GROW_MS = GROW_FULL_MS, growQuick = false, lastFresh = null;
const grewBefore = (() => { try { return localStorage.getItem(GREW_KEY) === "1"; } catch { return false; } })();
// A page that opens from a link (#open=, #tree=) or from a refresh shows its
// tree already grown: growing in is for a first visit. Until the person
// first touches the page, a tree "starts" long ago (freshStart), so it
// stands whole, its leaves, veins and people with it
const ARRIVED_AT = performance.now();
let arriving = (() => { try { return /^#(?:open|tree|change)=/.test(location.hash) || performance.getEntriesByType("navigation")[0]?.type === "reload"; } catch { return false; } })();
for (const type of ["pointerdown", "keydown", "wheel"]) addEventListener(type, () => { arriving = false; app.removeAttribute("data-arriving"); app.removeAttribute("data-landing"); }, { capture: true, once: true });
function freshStart() {
  const now = performance.now();
  if (arriving && now - ARRIVED_AT < 8000) return -Infinity;
  growQuick = grewBefore || (lastFresh !== null && now - lastFresh > GROW_FULL_MS);
  GROW_MS = growQuick ? GROW_QUICK_MS : GROW_FULL_MS;
  lastFresh = now;
  try { localStorage.setItem(GREW_KEY, "1"); } catch {}
  return now;
}
// An opened page is the normal case and says nothing at rest
const PAGE_TEXT = { observed: "", "source-only": "Pending", blocked: "Pending" };
const plural = (n, one, many = one + "s") => `${n} ${n === 1 ? one : many}`;
// Grey-brown bark: young wood paler, the trunk dark with age
const WOOD = { twig: [128, 112, 90], bark: [92, 78, 63], old: [58, 49, 41] };

const stage = $("stage"), canvas = $("tree");
// Draw on the stage, or on a layer while an open stone transitions.
let ctx = canvas.getContext("2d");
const pointsLayer = $("points");
let W = 0, H = 0, DPR = 1;
// The journey the viewer opens on: the one chosen last time, while it is
// still there and has its pages to show now; else the first that has; else
// the first. One that needs a sign-in (role.signin "none" or "out", tape.js)
// is never opened on by itself, and what was chosen stays kept for the day
// its sign-in is back
const JOURNEY_KEY = `vibegarden:${graph.name}:journey`;
function openingJourney() {
  let kept = null;
  try { kept = localStorage.getItem(JOURNEY_KEY); } catch {}
  const open = graph.roles.filter((r) => r.signin !== "none" && r.signin !== "out");
  return (open.find((r) => r.name === kept) ?? open[0] ?? graph.roles[0])?.name ?? null;
}
// A live page starts on a graph with no pages (graph.shell, src/garden.mjs):
// its journeys come with the first tree, and the one to open on is chosen then
// (arriveOnTree, address.js)
let awaitsTree = !!graph.shell;
const keepJourney = (name) => { try { localStorage.setItem(JOURNEY_KEY, name); } catch {} };
let role = openingJourney(), selected = null, query = "";
// The time machine (time.js): the date being looked at, null for Live; the
// live graph held while it is, and which request is the latest
let timeView = null, heldGraph = null;
// The page a link asked to open, when the tree holds back pages not yet known (model.js)
let askedPath = null;
let model = null;
const cam = { x: 0, y: 0, k: 1 };
let camAnim = null, userMovedCamera = false;
// The part of the stage not under an open panel; the camera
// frames the tree in it and labels stay inside it
let free = { x0: 0, x1: 0, y0: 0, y1: 0 };
// The tree fills the stage and shrinks into the tree button while a page
// is open. The mode an open page has is still named "replay", and `replay`
// holds the open page (page.js): the names the stashed test replay used,
// kept so it plugs back in where it came out
let mode = "tree";
let replay = null;
const app = document.querySelector(".app");
// Arriving by a link or a refresh, nothing slides or fades into its place
// for a moment (data-arriving, held a while longer by each move that comes
// with the arrival), and a link to a page or a change keeps the sitemap out of sight
// until the page is open (data-landing), so it never shows a frame of it
let arrivingTimer = 0;
function holdArriving(ms) {
  app.setAttribute("data-arriving", "");
  clearTimeout(arrivingTimer);
  arrivingTimer = setTimeout(() => app.removeAttribute("data-arriving"), ms);
}
if (arriving) {
  holdArriving(1600);
  // A change may have to be read first: the sitemap doesn't wait for that long
  const [, to] = /^#(open|change)=/.exec(location.hash) ?? [];
  if (to) { app.setAttribute("data-landing", ""); setTimeout(() => app.removeAttribute("data-landing"), to === "open" ? 5000 : 1500); }
}
// The path to the selected page grows up from where it leaves the
// previous one, and the abandoned part fades
let selFx = null;

// ---------- Helpers ---------------------------------------------------------------------------
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
// A page of the app, wherever one is named by its address: a leaf, one half of
// it in the light
const PAGE = '<path class="lit" d="M13.9 1.3c.5 0 .8.3.8.8.3 4.3-.5 7.9-2.9 10.3-2.5 2.5-6.3 2.8-8.7.6C.8 10.7 1 7 3.4 4.7 5.8 2.3 9.5 1.4 13.9 1.3Z"/><path d="M14.65 1.7c.4 4.5-.4 8.2-2.85 10.7-2.5 2.5-6.3 2.8-8.7.6C5.2 9.3 9.2 5.3 14.65 1.7Z"/>';
function pageMark() {
  const mark = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  for (const [name, value] of Object.entries({ class: "page-mark", viewBox: "0 0 16 16", "aria-hidden": "true" })) mark.setAttribute(name, value);
  mark.innerHTML = PAGE;
  return mark;
}
// The page a node is. Every node is a page for now; a test hung on one
const pageOfNode = (n) => (n.type === "page" ? n : model.byId.get(n.page) ?? model.pages.find((p) => p.path === n.path) ?? model.root.page);
function selectedPage() { if (!selected || !model || model.empty) return null; const n = model.byId.get(selected); return n ? pageOfNode(n) : null; }

// Whether the pointer was used last, on the root for viewer.css: a focus ring
// is for the keyboard, and a button pressed, or given the focus after a
// press, shows none
addEventListener("pointerdown", () => { document.documentElement.dataset.pointer = ""; }, true);
// Only a key that moves the focus brings the ring: Tab, or another that did move it (the arrows along a
// list). Not a shortcut, a screenshot's among them, Escape or typing, which leave it where a press put it
document.documentElement.dataset.pointer = "";
addEventListener("keydown", (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const byKeys = () => { delete document.documentElement.dataset.pointer; };
  if (e.key === "Tab") return byKeys();
  if (!/^(Arrow|Home|End|Page)/.test(e.key)) return;
  const was = document.activeElement;
  setTimeout(() => { if (document.activeElement !== was) byKeys(); });
}, true);

// Vibegarden viewer. Pages are branches of one tree; each leaf on a branch is
// one of that page's tests (tests, in the data), shaped and coloured by
// its result. Everything a person reads says "test", never "test".
//
// The viewer is split into parts that render.mjs joins, in its PARTS order,
// inside one function scope in one offline HTML file. This part loads first:
// the shared state, constants and helpers every other part reads and writes.
// KINDS and RESULTS are declared before it by render.mjs, from
// src/tests/rubric.mjs, so the viewer and the CLI agree on leaf order.
//
// Techniques:
//   - pipe-model girth: a stem is as thick as the leaves it carries, and
//     tapers to its thickest child
//   - a growth front travelling the branches at constant arc speed, leaves
//     popping on a damped spring as it passes
//   - camera moves eased over a time scaled by distance

// The garden. A live page swaps it for each snapshot (applyGraph in live.js)
let graph = JSON.parse(document.getElementById("data").textContent);
// In a live page, what the garden is doing while it grows ("Finding tests…")
let liveStage = null;
// And what its host wants said, such as the app not running
let liveNotice = null;
const $ = (id) => document.getElementById(id);
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const easeOutCubic = (t) => 1 - (1 - t) ** 3;
const easeInOutCirc = (t) => (t < 0.5 ? (1 - Math.sqrt(1 - (2 * t) ** 2)) / 2 : (Math.sqrt(1 - (-2 * t + 2) ** 2) + 1) / 2);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
function mulberry32(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function hash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
// A damped spring released from 0 towards 1: overshoots by about a quarter
// and settles (damping ratio 0.4)
const ZETA = 0.4, OMEGA = TAU * 2.4, OMEGA_D = OMEGA * Math.sqrt(1 - ZETA * ZETA);
const spring = (t) => (t <= 0 ? 0 : 1 - Math.exp(-ZETA * OMEGA * t) * (Math.cos(OMEGA_D * t) + (ZETA / Math.sqrt(1 - ZETA * ZETA)) * Math.sin(OMEGA_D * t)));

const GROW_MS = reduceMotion ? 0 : 1500;
// Leaves: a world length that never drops under a screen size, so zooming
// out crowds a branch and folds its leaves; past 12 a branch always folds
const LEAF = { W: 20, PX: 25, CAP: 12, STEP: 14, OPEN: 1.5, FAN: 7 };
// Three words, as on the filter buttons: what a newcomer needs is whether it works.
// Details and replay say which kind of "not tested yet" it is, and why
const RESULT_TEXT = { passed: "Works", failed: "Broken", "not-run": "Pending", missing: "Pending" };
// An opened page is the normal case and says nothing at rest
const PAGE_TEXT = { observed: "", "source-only": "Pending", blocked: "Pending" };
const plural = (n, one, many = one + "s") => `${n} ${n === 1 ? one : many}`;
// "14 tests · 2 broken · 3 pending"; short, "2 broken · 3 pending". Never a
// bare number
function countText(leaves, { short = false, sep = " · " } = {}) {
  const f = leaves.filter((l) => l.status === "failed").length, m = leaves.filter((l) => l.status === "missing" || l.status === "not-run").length;
  const parts = [!short || (!f && !m) ? `${leaves.length} test${leaves.length === 1 ? "" : "s"}` : null, f ? `${f} broken` : null, m ? `${m} pending` : null];
  return parts.filter(Boolean).join(sep);
}
// A repository test has no kind: null, and its row is left out
const kindText = (n) => (!n.kind ? null : n.kind === "custom" ? n.customLabel ?? "Custom" : n.kind[0].toUpperCase() + n.kind.slice(1));
// A test as a person would say what it checks: "When a visitor clicks
// “Annual”, they see “$5/mo”" (shownTest in src/tests/plain.mjs, which the
// CLI's summary and the bubble use too). The name it has in its test file
// stays on the Agent tab
const plainNames = new WeakMap();
function testName(n) {
  if (n?.type !== "test") return n?.label ?? "";
  if (!plainNames.has(n)) plainNames.set(n, shownTest(graph, n));
  return plainNames.get(n);
}
const worstOf = (leaves) => RESULTS.find((r) => leaves.some((l) => l.status === r)) ?? "passed";
const leafOrder = (a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || (a.customLabel ?? "").localeCompare(b.customLabel ?? "") || RESULTS.indexOf(a.status) - RESULTS.indexOf(b.status);
const WOOD = { twig: [104, 112, 78], bark: [56, 70, 56], old: [33, 44, 37] };
const DRY = [160, 146, 118];

const stage = $("stage"), canvas = $("tree"), ctx = canvas.getContext("2d");
const pointsLayer = $("points");
let W = 0, H = 0, DPR = 1;
// The journey the viewer opens on: the one chosen last time, while it is
// still there, else the one with the most broken tests
const JOURNEY_KEY = `vibegarden:${graph.name}:journey`;
function openingJourney() {
  let kept = null;
  try { kept = localStorage.getItem(JOURNEY_KEY); } catch {}
  if (graph.roles.some((r) => r.name === kept)) return kept;
  const broken = (name) => graph.nodes.filter((n) => n.type === "test" && n.role === name && n.status === "failed").length;
  return graph.roles.reduce((best, r) => (best === null || broken(r.name) > broken(best) ? r.name : best), null);
}
const keepJourney = (name) => { try { localStorage.setItem(JOURNEY_KEY, name); } catch {} };
let role = openingJourney(), selected = null, query = "";
let model = null;
const cam = { x: 0, y: 0, k: 1 };
let camAnim = null, userMovedCamera = false;
// The part of the stage not under an open panel; the camera
// frames the tree in it and labels stay inside it
let free = { x0: 0, x1: 0, y0: 0, y1: 0 };
// The tree fills the stage and shrinks into the tree button for replay.
// The replay shows its own tube map of the open page, plays the selected
// test or page walk and describes the current step in Details.
let mode = "tree";
let replay = null, playTimer = null;
const STEP_MS = 2400;
const app = document.querySelector(".app");
// The path to the selected page grows up from where it leaves the
// previous one, and the abandoned part fades
let selFx = null;

// ---------- Helpers ---------------------------------------------------------------------------
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
// The page a node belongs to: itself, or the page a test hangs on
const pageOfNode = (n) => (n.type === "page" ? n : model.byId.get(n.page) ?? model.pages.find((p) => p.path === n.path) ?? model.root.page);
function selectedPage() { if (!selected || !model || model.empty) return null; const n = model.byId.get(selected); return n ? pageOfNode(n) : null; }

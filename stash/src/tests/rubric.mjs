// The coverage rubric: which test kinds exist, in what order their leaves
// grow, and which kinds each page type must cover.
// Reference: skills/vibegarden/tests.md

// Leaf order along a branch, from the tip back towards the base
export const KINDS = ["happy", "empty", "boundary", "invalid", "failure", "access", "recovery", "custom"];

// Worst first: what a cluster shows and where a kind's leaves start
export const RESULT_ORDER = ["failed", "missing", "not-run", "passed"];

const REQUIRED = {
  form: ["happy", "invalid", "boundary", "failure", "recovery"],
  list: ["happy", "empty", "boundary", "failure"],
  detail: ["happy", "access", "failure"],
  static: ["happy"],
};
export const PAGE_TYPES = Object.keys(REQUIRED);
const byLeafOrder = (a, b) => KINDS.indexOf(a) - KINDS.indexOf(b);

// The kinds a page must cover in one journey, minus waivers. Someone turned
// away from the page (a guest on a gated page, or a role the crawl saw
// stopped at sign-in) needs only its access leaf; whoever can enter needs
// the page type's kinds. Waivers for kinds not needed are dropped
export function requiredKinds({ type = "static", outsider = false, waive = {} } = {}) {
  const known = Object.hasOwn(REQUIRED, type);
  const needed = new Set(outsider ? ["access"] : REQUIRED[known ? type : "static"]);
  const waived = {};
  for (const [kind, reason] of Object.entries(waive ?? {})) if (needed.delete(kind)) waived[kind] = reason;
  return { type: known ? type : "static", kinds: [...needed].sort(byLeafOrder), waived, problem: known ? null : `unknown page type "${type}", treated as static` };
}

// Why a planned test is pending, in words a person who never wrote a test
// reads: one sentence per kind and page type. The viewer shows it, the
// CLI's report and the agent's prompts reuse it
const PENDING = {
  happy: { form: "filling in this form and sending it", list: "opening this list with things in it", detail: "opening one of these and seeing it", static: "opening this page" },
  empty: { list: "this list with nothing in it", "*": "this page with nothing to show" },
  boundary: { form: "the longest and largest values this form allows", list: "this list with a lot in it", "*": "this page with very long or very large content" },
  invalid: { form: "sending this form with wrong input", "*": "wrong input on this page" },
  failure: { form: "what happens when saving fails", list: "what happens when this list fails to load", "*": "what happens when this page fails to load" },
  access: { detail: "opening one that doesn't exist or isn't yours", "*": "opening this page without being allowed in" },
  recovery: { form: "getting back on track after a failed save", "*": "getting back on track after something fails here" },
  custom: { "*": "this" },
};
const pendingWhat = ({ kind, type = "static", outsider = false }) => {
  const by = PENDING[kind] ?? PENDING.custom;
  return outsider && kind === "access" ? PENDING.access["*"] : by[type] ?? by["*"] ?? by.static;
};
export const pendingSentence = (o) => `No one has tried ${pendingWhat(o)} yet`;
// A test never written has no title of its own: it is named for what it
// would try, "Getting back on track after a failed save"
export const pendingTitle = (o) => { const w = pendingWhat(o); return w[0].toUpperCase() + w.slice(1); };

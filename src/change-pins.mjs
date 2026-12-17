// Where a rule from the code is on the two pages of a change: the field or
// link it is about, in each version's parts (change-elements.mjs), where
// that is certain. No browser saw the rule, so this is only where to put
// its tag: a part found on one side alone, or two that could be the one,
// give none, and the rule is said without one.
// Spec: docs/specs/2026-12-17-logic-before-after-design.md
const said = (text) => String(text ?? "").toLowerCase().replace(/\s+/g, " ").replace(/[\s:*]+$/, "").trim();
const CLICKED = new Set(["link", "button"]);

// match: { k: "field", l } | { k: "link" | "button", x } | { page: true }
// (change-rules.mjs). Returns the box [x, y, w, h] of the one part, or null
function partFor(match, kept) {
  const parts = kept?.parts;
  if (!match || !parts?.length) return null;
  if (match.page) return [0, 0, parts[0].b[2], 0];
  const words = said(match.k === "field" ? match.l : match.x);
  if (!words) return null;
  // A component may draw a button as a link and a link as a button: the
  // words tell them apart, so either kind is the one
  const found = match.k === "field"
    ? parts.filter((p) => p.k === "field" && (said(p.l) === words || said(p.n) === words))
    : parts.filter((p) => CLICKED.has(p.k) && (said(p.x) === words || said(p.n) === words));
  return found.length === 1 ? found[0].b : null;
}

// match: { before, after }, each side's; kept: the two sides' parts. Returns
// { before, after, edge? }, each a box, or null where either isn't certain
export function pinsOf(match, [before, after]) {
  const boxes = [partFor(match?.before, before), partFor(match?.after, after)];
  if (boxes.includes(null)) return null;
  return { before: boxes[0], after: boxes[1], ...(match.after?.page ? { edge: true } : {}) };
}

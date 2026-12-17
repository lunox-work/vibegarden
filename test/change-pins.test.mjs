// Where a rule from the code is pinned on the two pages, and where it isn't
// (src/change-pins.mjs)
import assert from "node:assert/strict";
import { test } from "node:test";
import { pinsOf } from "../src/change-pins.mjs";

const page = (...parts) => ({ styles: [], parts: [{ k: "page", p: -1, b: [0, 0, 1280, 900] }, ...parts.map((part) => ({ p: 0, s: 0, ...part }))] });
const both = (one) => ({ before: one, after: one });

test("a field by its own label or its aria-label, whatever its case and the mark of a required one", () => {
  const before = page({ k: "text", x: "Full name *", b: [10, 10, 80, 20] }, { k: "field", l: "Full name *", b: [10, 40, 300, 30] });
  const after = page({ k: "field", n: "full name", b: [10, 60, 300, 30] });
  assert.deepEqual(pinsOf(both({ k: "field", l: "Full name" }), [before, after]), { before: [10, 40, 300, 30], after: [10, 60, 300, 30] });
});

test("two parts that could be the one, or one on a side alone, give no pins", () => {
  const two = page({ k: "field", l: "Email", b: [0, 0, 10, 10] }, { k: "field", l: "Email", b: [0, 20, 10, 10] });
  const one = page({ k: "field", l: "Email", b: [0, 0, 10, 10] });
  const none = page({ k: "field", l: "Name", b: [0, 0, 10, 10] });
  const email = both({ k: "field", l: "Email" });
  assert.equal(pinsOf(email, [one, two]), null);
  assert.equal(pinsOf(email, [one, none]), null);
  assert.equal(pinsOf(email, [one, null]), null, "a side with no parts kept");
  assert.equal(pinsOf(both(null), [one, one]), null, "a rule nothing on a page shows");
  assert.equal(pinsOf(both({ k: "field", l: "" }), [one, one]), null);
});

test("a link or button by its words, either kind, and not a field or words of the same", () => {
  const before = page({ k: "text", x: "Get started", b: [0, 0, 100, 20] }, { k: "link", x: "Get started", b: [0, 30, 100, 20] });
  const after = page({ k: "button", x: "GET STARTED", b: [0, 50, 100, 20] }, { k: "field", x: "Get started", b: [0, 90, 100, 20] });
  assert.deepEqual(pinsOf(both({ k: "link", x: "Get started" }), [before, after]), { before: [0, 30, 100, 20], after: [0, 50, 100, 20] });
  const named = page({ k: "button", n: "Close", b: [5, 5, 20, 20] });
  assert.deepEqual(pinsOf(both({ k: "button", x: "Close" }), [named, named]).after, [5, 5, 20, 20]);
});

test("a redirect is on the top edge of the whole page", () => {
  assert.deepEqual(pinsOf(both({ page: true }), [page(), page()]), { before: [0, 0, 1280, 0], after: [0, 0, 1280, 0], edge: true });
});

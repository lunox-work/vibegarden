// What changed between two pages, said: each kind, the container it stands
// under, and what must not be said. No browser: parts as partsIn gives them.
// docs/specs/2026-12-16-named-changes-design.md
import assert from "node:assert/strict";
import { test } from "node:test";
import { changesBetween, inOneLine } from "../src/change-match.mjs";

const STYLE = { f: "Inter", z: 16, w: 400, c: "black", u: "", g: "", i: "", b: [0, 0, 0, 0], bc: "", r: 0, h: "", o: 1, d: [0, 0, 0, 0] };
// A page from nested [kind, box, { x, n, id, i, q, draw, ...style }, children]; draw: a drawing's own print
function page(...children) {
  const styles = [], parts = [{ k: "page", p: -1, b: [0, 0, 1280, 800], s: 0 }];
  const styled = (more) => { const key = JSON.stringify({ ...STYLE, ...more }); if (!styles.includes(key)) styles.push(key); return styles.indexOf(key); };
  styled({});
  (function add(list, p) {
    for (const [k, b, { x, n, id, i, q, draw, ...style } = {}, inner = []] of list) {
      const at = parts.length;
      parts.push({ k, p, b, s: styled(style), ...(x ? { x } : {}), ...(n ? { n } : {}), ...(id ? { id } : {}), ...(i ? { i } : {}), ...(q ? { q } : {}), ...(draw ? { d: draw } : {}) });
      add(inner, at);
    }
  })(children, 0);
  return { styles: styles.map((s) => JSON.parse(s)), parts };
}
const said = (groups) => groups.flatMap((g) => g.lines.map((l) => `${g.name}: ${l.text}`));
const text = (x, y, more = {}) => ["text", [20, y, 300, 20], { x, ...more }];
const form = (...inner) => page(["form", [0, 0, 400, 400], {}, [["heading", [20, 10, 300, 30], { x: "Sign up", z: 18 }], ...inner]]);
const button = (more = {}, b = [20, 100, 120, 40]) => ["button", b, { x: "Start", g: "blue", ...more }];

test("says what was added and what was removed, under the part it is in", () => {
  const before = form(text("Trial", 50), button()), after = form(button(), ["button", [160, 100, 120, 40], { x: "Later" }]);
  assert.deepEqual(changesBetween(before, after), [{
    name: "Sign up", before: [0, 0, 400, 400], after: [0, 0, 400, 400],
    lines: [{ text: "“Trial” removed", before: [[20, 50, 300, 20]], after: [] }, { text: "Button “Later” added", before: [], after: [[160, 100, 120, 40]] }],
  }]);
});

test("a whole part that came is said once, and what it pushed down isn't a change", () => {
  const rows = (y) => Array.from({ length: 12 }, (_, i) => ["item", [0, y + i * 50, 1280, 50], {}, [text(`Row ${i}`, y + i * 50 + 10)]]);
  const banner = ["section", [0, 0, 1280, 90], { g: "gold" }, [["heading", [20, 10, 300, 30], { x: "Sale" }], text("Until Friday", 40), button({ x: "See it" }, [20, 60, 90, 20])]];
  const groups = changesBetween(page(...rows(0)), page(banner, ...rows(90)));
  assert.deepEqual(said(groups), ["Page: Section “Sale” added"]);
  assert.deepEqual(groups[0].lines[0].after, [[0, 0, 1280, 90]], "no mark on a row");
});

test("says words, size, weight, colour, space, border and shape", () => {
  const one = (was, now) => said(changesBetween(form(text("Hello", 60), button(was)), form(text("Hello", 60), button(now))));
  assert.deepEqual(one({}, { x: "Try it free" }), ["Sign up: “Start” → “Try it free”"]);
  assert.deepEqual(one({ z: 18 }, { z: 24 }), ["Sign up: Button larger, 18 → 24 px"]);
  assert.deepEqual(one({ w: 400 }, { w: 700 }), ["Sign up: Button bolder"]);
  assert.deepEqual(one({}, { g: "red" }), ["Sign up: Button colour changed"]);
  assert.deepEqual(one({}, { d: [8, 16, 8, 16] }), ["Sign up: Button: more space inside"]);
  assert.deepEqual(one({}, { b: [1, 1, 1, 1], bc: "grey grey grey grey" }), ["Sign up: Button border added"]);
  assert.deepEqual(one({ r: 4 }, { r: 20 }), ["Sign up: Button corners rounder"]);
  assert.deepEqual(one({}, { h: "0 1px 4px black" }), ["Sign up: Button shadow added"]);
  assert.deepEqual(one({ o: 1 }, { o: 0.5 }), ["Sign up: Button fainter"]);
  assert.deepEqual(one({}, { z: 20, w: 700, g: "red", r: 8 }), ["Sign up: Button restyled: larger, 16 → 20 px, colour changed and more"], "another style altogether: the two seen first");
  assert.deepEqual(one({ x: "Start" }, { x: "Go", z: 20 }), ["Sign up: “Start” → “Go”; larger, 16 → 20 px"]);
  // Two long ones from where they part
  const long = "We keep your data for as long as your account is open and not a day more than";
  assert.deepEqual(said(changesBetween(form(text(`${long} thirty days.`, 60)), form(text(`${long} sixty days.`, 60)))), ["Sign up: “…more than thirty days.” → “…more than sixty days.”"]);
});

test("says more room between two, and not that of those below it", () => {
  const at = (...ys) => form(...ys.map((y, i) => text(`Line ${i}`, y)));
  const groups = changesBetween(at(50, 80, 110, 140), at(50, 100, 130, 160));
  assert.deepEqual(said(groups), ["Sign up: “Line 1”: more space above"]);
});

test("says how far one moved in a part that stayed where it was", () => {
  // Each heading alone in its cell, as in a table: no neighbour to measure from
  const table = (by, more = {}) => page(["table", [0, 0, 600, 400], { n: "Users" }, [["row", [0, 0, 600, 40], {}, ["Username", "Email", "Role"].map((x, i) => ["box", [i * 200, 0, 200, 40], { g: "white" }, [["button", [i * 200 + 20 + (i < 2 ? by : 0), 4, 100, 32], { x, ...more }]]])]]]);
  const groups = changesBetween(table(0), table(-12));
  assert.deepEqual(said(groups), ["Users: Button “Username” and 1 more moved 12 px left"]);
  assert.deepEqual(groups[0].lines[0].after, [[8, 4, 100, 32], [208, 4, 100, 32]]);
  // Beside others that stayed, and all of them together
  const at = (...ys) => form(...ys.map((y, i) => text(`Line ${i}`, y)));
  assert.deepEqual(said(changesBetween(at(50, 100, 150), at(50, 108, 150))), ["Sign up: “Line 1” moved 8 px down"]);
  const box = (x) => page(["box", [0, 0, 400, 200], { g: "white" }, [["text", [x, 20, 100, 20], { x: "One" }], ["text", [x, 50, 100, 20], { x: "Two" }]]]);
  assert.deepEqual(said(changesBetween(box(20), box(36))), ["Page: “One” and 1 more moved 16 px right"]);
  // Nobody saw it move
  const blank = pixels([], []);
  assert.deepEqual(said(changesBetween(table(0), table(-12), { pixels: blank })), []);
});

test("says which moved among its neighbours, the fewest that can have", () => {
  const list = (...names) => form(...names.map((name, i) => text(name, 50 + i * 30)));
  assert.deepEqual(said(changesBetween(list("One", "Two", "Three", "Four"), list("Four", "One", "Two", "Three"))), ["Sign up: “Four” moved up"]);
  const row = (...names) => form(...names.map((name, i) => ["button", [20 + i * 90, 60, 80, 30], { x: name }]));
  assert.deepEqual(said(changesBetween(row("One", "Two", "Three"), row("Two", "Three", "One"))), ["Sign up: Button “One” moved right"]);
});

test("a box put round what was there adds the box alone", () => {
  const inner = [text("Monthly", 60), text("9 a month", 90)];
  assert.deepEqual(said(changesBetween(form(...inner), form(["box", [10, 50, 380, 80], { b: [1, 1, 1, 1], bc: "grey" }, inner]))), ["Sign up: Border added round “Monthly”"]);
});

test("a layout put round what was there takes nothing out and adds nothing back", () => {
  const icon = (x) => ["button", [x, 14, 36, 36], {}, [["picture", [x + 8, 22, 20, 20]]]], initials = ["button", [1216, 16, 32, 32], { x: "AB" }];
  const menu = (w) => ["nav", [0, 64, w, 360], {}, [["link", [0, 64, w, 48], { x: "Home" }], ["link", [0, 116, w, 48], { x: "Help" }]]];
  const side = (kind, w) => [kind, [0, 0, w, 800], { b: [0, 2, 0, 0], bc: "grey" }, [menu(w), ["button", [w - 18, 400, 36, 36]]]];
  const rest = [["heading", [288, 92, 147, 36], { x: "Plans" }], icon(1100), icon(1164), initials];
  const before = page(side("box", 200), ...rest), after = page(side("aside", 220), ["main", [220, 0, 1060, 800], {}, rest]);
  assert.deepEqual(said(changesBetween(before, after)), ["Sidebar: Wider, 200 → 220 px"]);
  assert.deepEqual(said(changesBetween(after, before)).filter((line) => /added|removed/.test(line)), [], "nor the other way round");
});

test("a sidebar's width is said whatever it is made of, once, and no other box's", () => {
  const side = (kind, w) => [kind, [0, 0, w, 800], { b: [0, 2, 0, 0], bc: "grey" }, [["nav", [0, 0, w, 800], {}, [["link", [0, 64, 90, 48], { x: "Home" }], ["link", [0, 116, 90, 48], { x: "Help" }]]]]];
  const card = (x) => ["section", [x, 100, 1270 - x, 300], { g: "gold" }, [["heading", [300, 110, 200, 30], { x: "Offers" }], ["text", [300, 150, 200, 20], { x: "Up" }]]];
  for (const kind of ["box", "nav", "aside"]) {
    const lines = said(changesBetween(page(side(kind, 200), card(250)), page(side(kind, 250), card(290))));
    assert.equal(lines.filter((line) => /wider, 200 → 250 px/i.test(line)).length, 1, `${kind}: ${lines}`);
    assert.equal(lines.filter((line) => /narrower/i.test(line)).length, 0);
  }
  const callout = (w) => page(["aside", [0, 100, w, 90], { g: "gold" }, [text("Note", 110), text("More", 140)]]);
  assert.deepEqual(said(changesBetween(callout(300), callout(340))), []);
});

test("an icon button that went down with what it stands by is the same one", () => {
  const top = (y) => [["heading", [20, y, 300, 30], { x: "Plans" }], ["button", [340, y, 32, 32]]];
  const lines = said(changesBetween(page(...top(10)), page(["header", [0, 0, 1250, 90], { g: "gold" }, [text("Sale", 40)]], ["main", [0, 90, 1250, 700], {}, top(100)])));
  assert.deepEqual(lines, ["Page: Header added"]);
});

test("a button with no words that came somewhere else is still said", () => {
  const icon = (x) => ["button", [x, 14, 36, 36]], heading = ["heading", [288, 92, 147, 36], { x: "Plans" }];
  const lines = said(changesBetween(page(icon(100), heading), page(["main", [0, 0, 1250, 800], {}, [icon(900), heading]])));
  assert.equal(lines.filter((line) => line.endsWith("Button removed")).length, 1);
  assert.equal(lines.filter((line) => line.endsWith("Button added")).length, 1);
});

test("words that became a link or stopped being one stay the same words", () => {
  assert.deepEqual(said(changesBetween(form(text("Our terms", 60)), form(["link", [20, 60, 300, 20], { x: "Our terms" }]))), ["Sign up: “Our terms”: now a link"].map((s) => s.replace("“Our terms”: ", "Link ")));
  assert.deepEqual(said(changesBetween(form(["link", [20, 60, 300, 20], { x: "Our terms" }]), form(text("Our terms", 60)))), ["Sign up: “Our terms”: no longer a link"]);
});

test("the same of several is one line", () => {
  const rows = (c) => form(...["Monthly", "Yearly", "Team", "Trial"].map((name, i) => text(name, 60 + i * 30, { c })));
  assert.deepEqual(said(changesBetween(rows("black"), rows("grey"))), ["Sign up: “Monthly” and 3 more: colour changed"]);
  const list = (n) => page(["table", [0, 0, 600, 400], { n: "Plans" }, Array.from({ length: n }, (_, i) => ["row", [0, i * 30, 600, 30], {}, [text(`Plan ${i}`, i * 30)]])]);
  assert.deepEqual(said(changesBetween(list(5), list(11))), ["Plans: 6 rows added"]);
});

test("a colour changed all over the page is said once, of the page", () => {
  const cards = (c) => page(...Array.from({ length: 5 }, (_, i) => ["box", [0, i * 150, 600, 140], { g: "white", r: 4 }, [["heading", [10, i * 150, 300, 30], { x: `Card ${i}`, c }], text(`About ${i}`, i * 150 + 40, { c }), text(`More ${i}`, i * 150 + 70, { c })]]));
  const groups = changesBetween(cards("black"), cards("navy"));
  assert.deepEqual(said(groups), ["Page: Colour changed all over"]);
  assert.equal(groups[0].lines[0].after.length, 15);
});

test("says redesigned where most of a part gave way to something else", () => {
  const plans = (...inner) => page(text("About us", 700), ["section", [0, 0, 600, 300], {}, [["heading", [10, 10, 300, 30], { x: "Plans" }], ...inner]]);
  const lines = (...names) => names.map((name, i) => ["text", [10, 50 + i * 30, 300, 20], { x: name }]);
  const was = lines("Pay by the month", "Cancel any time", "Ask for help", "Free for schools");
  const now = [["picture", [10, 50, 300, 80], { i: "a" }], ["field", [10, 140, 300, 30], { n: "Seats" }], ["button", [10, 180, 100, 30], { x: "Buy" }]];
  const more = lines("Pay by the month", "Cancel any time", "Ask for help", "Free for schools", "Bring your team", "Keep your files", "Share with anyone", "Work without a net");
  assert.deepEqual(said(changesBetween(plans(...more), plans(...now))), ["Plans: Redesigned"]);
  // What takes few lines to tell is told
  assert.deepEqual(said(changesBetween(plans(...was), plans(...now))), ["Plans: “Pay by the month” and 3 more removed", "Plans: Field “Seats” added, with a picture and button “Buy”"]);
  assert.ok(!said(changesBetween(plans(...was), plans(...was, ...now))).some((s) => /Redesigned/.test(s)), "more of it isn't another design");
  assert.ok(!said(changesBetween(plans(...was), plans(...lines("Pay once", "Cancel never", "Find help", "Free for all")))).some((s) => /Redesigned/.test(s)), "nor are other words in the same places");
});

// ---- With the pictures of both ----
// Two blank pages, painted: [[x, y, w, h, shade], …] each
function pixels(before, after) {
  const width = 1280, height = 400, draw = (rects) => {
    const data = new Uint8Array(width * height * 4).fill(255);
    for (const [x, y, w, h, shade] of rects) for (let j = y; j < y + h; j++) data.fill(shade, (j * width + x) * 4, (j * width + x + w) * 4);
    return data;
  };
  return { a: draw(before), b: draw(after), width, height };
}
const areas = [{ x: 8, y: 8, w: 16, h: 16 }];

test("a style nobody can see isn't said, and a picture is judged by what it shows", () => {
  const now = [[20, 100, 120, 40, 90]], still = pixels(now, now);
  assert.deepEqual(said(changesBetween(form(button({ f: "Inter" })), form(button({ f: "Inter Variable", c: "rgb(1, 1, 1)" })), { pixels: still })), []);
  const drawing = (i) => form(text("Hello", 60), ["picture", [20, 100, 120, 100], { i }]);
  const other = pixels([[20, 100, 120, 100, 90]], [[20, 100, 120, 100, 160]]);
  assert.deepEqual(said(changesBetween(drawing("a"), drawing("b"), { pixels: other })), ["Sign up: Picture changed"]);
  // Moved whole, and the same picture with something else over it
  const lower = form(text("Hello", 60), ["picture", [20, 130, 120, 100], {}]);
  assert.deepEqual(said(changesBetween(drawing(), lower, { pixels: pixels([[20, 100, 120, 100, 90]], [[20, 130, 120, 100, 90]]) })), ["Sign up: Picture: more space above"]);
  assert.deepEqual(said(changesBetween(drawing("a"), drawing("a"), { pixels: other })).filter((s) => /Picture/.test(s)), []);
});

test("what no style explains is said from the pictures, never only that it looks different", () => {
  // A shape drawn before the box: no part, and no style of one
  const box = page(["form", [0, 0, 400, 300], { g: "white" }, [["heading", [20, 10, 300, 30], { x: "Sign up" }], text("Hello", 60)]]);
  const groups = changesBetween(box, box, { pixels: pixels([], [[200, 150, 64, 64, 40]]), areas });
  assert.deepEqual(said(groups), ["Sign up: Shape added, 64 × 64 px"]);
  const [[x, y, w, h]] = groups[0].lines[0].after;
  assert.ok(x <= 200 && y <= 152 && x + w >= 264 && y + h >= 208, `${[x, y, w, h]}`);
  // No part there: of the page
  assert.deepEqual(changesBetween(page(), page(), { areas }), [{ name: "Page", before: [0, 0, 1280, 800], after: [0, 0, 1280, 800], lines: [{ text: "Drawn otherwise, 16 × 16 px", before: [[8, 8, 16, 16]], after: [[8, 8, 16, 16]] }] }]);
});

test("a reason seen only at places too small to see marks each of them, not the whole part", () => {
  const table = (m) => { const p = page(["box", [100, 100, 600, 300], { r: 8, b: [1, 1, 1, 1] }, [["table", [101, 101, 598, 298], {}, [["row", [101, 101, 598, 40], {}, [text("Name", 110)]]]]]]); if (m) { const box = p.parts[1]; p.styles.push({ ...p.styles[box.s], m }); box.s = p.styles.length - 1; } return p; };
  const corners = [{ x: 96, y: 96, w: 8, h: 8 }, { x: 96, y: 392, w: 8, h: 8 }], line = (areas) => changesBetween(table(), table({ cut: 1 }), { areas })[0].lines;
  const [one, ...more] = line(corners);
  assert.equal(more.length, 0);
  assert.match(one.text, /corners rounder$/i);
  assert.deepEqual([one.before, one.after], [[[96, 96, 8, 8], [96, 392, 8, 8]], [[96, 96, 8, 8], [96, 392, 8, 8]]]);
  // With somewhere larger among them, the part
  assert.deepEqual(line([...corners, { x: 96, y: 200, w: 8, h: 120 }])[0].after, [[100, 100, 600, 300]]);
});

test("a shadow is said though it falls outside its part, and an item's own words are read", () => {
  const under = [[20, 141, 120, 3, 225]], one = (h) => form(text("Hello", 60), button({ h }));
  assert.deepEqual(said(changesBetween(one(""), one("0 1px 2px black"), { pixels: pixels([], under) })), ["Sign up: Button shadow added"]);
  const item = (x) => form(["item", [20, 60, 300, 20], { x }]);
  assert.deepEqual(said(changesBetween(item("3 seats"), item("3 seats, 1 free"))), ["Sign up: “3 seats” → “3 seats, 1 free”"]);
});

test("a header that changed says the same on every page", () => {
  const site = (link, body) => page(["header", [0, 0, 1280, 60], { n: "Site" }, [["link", [20, 20, 80, 20], { x: "Home" }], ["link", [120, 20, 80, 20], { x: "Plans" }], ...(link ? [["link", [220, 20, 80, 20], { x: link }]] : [])]], text(body, 100));
  const lines = ["One", "Two", "Three"].map((body) => JSON.stringify(changesBetween(site(null, body), site("Help", body))));
  assert.equal(new Set(lines).size, 1);
  assert.deepEqual(said(JSON.parse(lines[0])), ["Header: Link “Help” added"]);
});

test("says it in one line for the card, and the same each time", () => {
  const before = form(text("Trial", 50), button(), text("Terms", 200)), after = form(button({ g: "red", x: "Go" }), text("Terms", 200), text("Help", 230));
  const groups = changesBetween(before, after);
  assert.deepEqual(changesBetween(before, after), groups);
  assert.equal(inOneLine(groups[0]), "“Trial” removed; “Start” → “Go”; colour changed; 1 more");
});

test("a font is said to have changed only where both pages were drawn in their own fonts", () => {
  const width = 400, height = 100, a = new Uint8Array(width * height * 4).fill(255), b = a.slice();
  // The words drawn otherwise where they stand
  for (let y = 50; y < 70; y++) for (let x = 20; x < 320; x += 2) b.fill(0, (y * width + x) * 4, (y * width + x) * 4 + 3);
  const pixels = { a, b, width, height }, before = page(text("Trial", 50)), after = page(text("Trial", 50, { f: "Brand" }));
  assert.deepEqual(said(changesBetween(before, after, { pixels })), ["Page: “Trial”: font changed"]);
  // One side's fonts didn't load (nofonts, change-capture.mjs): it is drawn in
  // another font whatever the change did, and that is what is said
  assert.deepEqual(said(changesBetween({ ...before, nofonts: true }, after, { pixels })), ["Page: “Trial”: drawn without its own font on one side"]);
  assert.deepEqual(said(changesBetween(before, { ...after, nofonts: true }, { pixels })), ["Page: “Trial”: drawn without its own font on one side"]);
});

// ---- Why a place looks different (change-reasons.mjs) ----
test("a shape only CSS paints is said: added, removed, and what of it changed", () => {
  const at = [{ x: 200, y: 152, w: 64, h: 64 }], look = pixels([], [[200, 152, 64, 64, 40]]);
  const box = (e) => { const p = page(["form", [0, 0, 400, 300], { g: "white" }, [["heading", [20, 10, 300, 30], { x: "Sign up" }], text("Hello", 60)]]); if (e) p.parts[1].e = [{ on: "before", w: 64, h: 64, at: [200, 152], s: 0, ...e }]; return p; };
  const one = (a, b, px = look) => said(changesBetween(box(a), box(b), { pixels: px, areas: at }));
  assert.deepEqual(one(null, {}), ["Sign up: Painted shape added"]);
  assert.deepEqual(one({}, null), ["Sign up: Painted shape removed"]);
  assert.deepEqual(one({ w: 32 }, {}), ["Sign up: Painted shape wider, 32 → 64 px"]);
  assert.deepEqual(one({ at: [190, 152] }, {}), ["Sign up: Painted shape moved 10 px right"]);
  assert.deepEqual(one({ x: "New" }, { x: "Sale" }), ["Sign up: Painted “New” → painted “Sale”"]);
});

test("words in a line that look otherwise, and rarer styles, are said by name", () => {
  const look = pixels([[20, 60, 100, 16, 90]], [[20, 60, 100, 16, 160]]), at = [{ x: 24, y: 64, w: 88, h: 8 }];
  const line = (t, m) => { const p = form(text("Acmeboard", 60)), part = p.parts.at(-1); if (t) part.t = [["Acme", ...t]]; if (m) { p.styles.push({ ...p.styles[part.s], m }); part.s = p.styles.length - 1; } return p; };
  const one = (a, b) => said(changesBetween(line(...a), line(...b), { pixels: look, areas: at }));
  assert.deepEqual(one([["black", 400, "italic", "", "", 16]], [["black", 400, "", "", "", 16]]), ["Sign up: “Acmeboard”: “Acme” no longer italic"]);
  assert.deepEqual(one([["gold", 400, "", "", "", 16]], []), ["Sign up: “Acmeboard”: “Acme” colour changed"]);
  assert.deepEqual(one([], [null, { letters: 2 }]), ["Sign up: “Acmeboard”: letters further apart"]);
});

test("what is drawn in a part that stayed is said to have moved, how far", () => {
  // Words of three strokes, unlike each other so they fit in one way
  const strokes = (x) => [[x, 64, 6, 12, 40], [x + 11, 60, 4, 16, 40], [x + 31, 66, 9, 10, 40]];
  const one = page(["form", [0, 0, 400, 300], {}, [["heading", [20, 10, 300, 30], { x: "Sign up" }], text("Hello", 60)]]);
  assert.deepEqual(said(changesBetween(one, one, { pixels: pixels(strokes(40), strokes(45)), areas: [{ x: 40, y: 56, w: 56, h: 24 }] })), ["Sign up: “Hello” moved 5 px right"]);
});

test("an edge the browser smoothed otherwise is no change", () => {
  const one = form(text("Hello", 60)), stroke = [20, 64, 79, 12, 40], at = [{ x: 96, y: 64, w: 8, h: 16 }];
  const edge = (shade, h) => [stroke, [99, 64, 1, h, shade]];
  assert.deepEqual(changesBetween(one, one, { pixels: pixels(edge(110, 6), edge(60, 6)), areas: at }), []);
  // One that moved by a pixel is one
  assert.deepEqual(said(changesBetween(one, one, { pixels: pixels([stroke], [[21, 64, 79, 12, 40]]), areas: at })), ["Sign up: “Hello” moved 1 px right"]);
  // And so is a bar of another colour
  assert.deepEqual(said(changesBetween(one, one, { pixels: pixels([stroke], [[20, 64, 79, 12, 90]]), areas: at })), ["Sign up: “Hello”: background colour changed, 88 × 16 px"]);
});

test("a shape on the page itself is said beside what else changed", () => {
  const plans = (x) => page(["section", [0, 40, 600, 300], { n: "Plans", g: "white" }, [["heading", [20, 50, 300, 30], { x: "Plans" }], button({ x })]]);
  const one = (more) => [[30, 112, 40, 12, 90], ...more], shape = [800, 200, 200, 152, 40];
  const at = [{ x: 24, y: 104, w: 64, h: 24 }, { x: 800, y: 200, w: 200, h: 152 }];
  assert.deepEqual(said(changesBetween(plans("Start"), plans("Begin"), { pixels: pixels(one([]), [[30, 112, 60, 12, 90], shape]), areas: at })), ["Page: Shape added, 200 × 152 px", "Plans: “Start” → “Begin”"]);
});

test("another colour is a colour changed, and only more or less of the same is stronger or fainter", () => {
  const card = page(["box", [20, 100, 300, 200], { g: "white", n: "Status" }, [["heading", [30, 110, 100, 20], { x: "Status" }], ["text", [60, 160, 100, 20], { x: "Server" }]]]);
  const dot = (was, now) => {
    const width = 1280, height = 400, drawn = (c) => { const data = new Uint8ClampedArray(width * height * 4).fill(255); for (let y = 166; y < 176; y++) for (let x = 34; x < 44; x++) data.set(c, (y * width + x) * 4); return data; };
    return said(changesBetween(card, card, { pixels: { a: drawn(was), b: drawn(now), width, height }, areas: [{ x: 32, y: 160, w: 16, h: 16 }] }));
  };
  assert.deepEqual(dot([34, 197, 94], [239, 68, 68]), ["Status: Colour changed"]);
  assert.deepEqual(dot([156, 163, 175], [34, 197, 94]), ["Status: Colour changed"]);
  assert.deepEqual(dot([40, 40, 40], [150, 150, 150]), ["Status: Fainter"]);
});

test("an edge smoothed otherwise is no change, wherever its words stand", () => {
  for (const y of [60, 61, 62, 63]) {
    const one = form(text("Hello", y)), edge = (shade) => [[20, y + 4, 79, 12, 40], [99, y + 4, 1, 6, shade]], top = Math.floor((y + 4) / 8) * 8;
    assert.deepEqual(changesBetween(one, one, { pixels: pixels(edge(110), edge(60)), areas: [{ x: 96, y: top, w: 8, h: 16 }] }), [], `at ${y}`);
    assert.deepEqual(changesBetween(one, one, { pixels: pixels(edge(110), edge(60)), areas: [{ x: 96, y: 64, w: 8, h: 8 }] }), [], `one square, at ${y}`);
  }
});

test("one that went far in a part that stayed as large has moved: it isn't only more space", () => {
  const card = (y) => ["box", [20, y, 200, 120], { g: "grey" }, [["heading", [30, y + 10, 180, 20], { x: "Go further" }], ["button", [30, y + 60, 180, 40], { x: "Buy", g: "blue" }]]];
  const side = (y) => page(["aside", [0, 0, 240, 800], { g: "white" }, [["link", [20, 20, 200, 30], { x: "Home" }], ["link", [20, 60, 200, 30], { x: "Pages" }], card(y)]]);
  assert.deepEqual(said(changesBetween(side(110), side(660))).map((s) => s.replace(/^.*?: /, "")), ["Box moved 550 px down"]);
  const bar = (x) => page(["header", [0, 0, 1280, 60], { g: "white" }, [["text", [20, 20, 80, 20], { x: "Shop" }], ["button", [x, 10, 100, 40], { x: "Sign in", g: "blue" }]]]);
  assert.deepEqual(said(changesBetween(bar(120), bar(1160))), ["Header: Button moved 1040 px right"]);
  // One that grew with the room in it only has more of it
  const tall = (y) => page(["section", [0, 0, 1280, y + 80], { g: "white" }, [["heading", [20, 20, 200, 30], { x: "Plans" }], ["text", [20, y, 200, 20], { x: "Pick one" }]]]);
  assert.deepEqual(said(changesBetween(tall(60), tall(220))), ["Plans: “Pick one”: more space above"]);
});

const cards = (names, more, x = (i) => 20 + i * 310) => names.map((name, i) => ["box", [x(i), 100, 290, 200], { g: "grey" }, [["heading", [x(i) + 20, 110, 200, 30], { x: name }], ...more(x(i) + 20, i)]]);
test("the same of several things in each of several cards is one line, not one for each card", () => {
  const plans = (w) => page(["section", [0, 0, 1280, 400], {}, [["heading", [20, 20, 300, 40], { x: "Plans", z: 30 }], ...cards(["Free", "Plus", "Team"], (x) => Array.from({ length: 5 }, (_, i) => ["text", [x, 150 + i * 28, 200, 20], { x: `Point ${x} ${i}`, w }]))]]);
  assert.deepEqual(said(changesBetween(plans(400), plans(700))), ["Plans: “Point 40 0” and 14 more: bolder"]);
});

test("more room inside a card is that, whoever holds it, and not only a taller card", () => {
  const card = (by) => page(["section", [0, 0, 1280, 600], {}, [["heading", [20, 20, 300, 40], { x: "Services" }], ["box", [20, 100, 400, 100 + 2 * by], { g: "grey" }, [["heading", [20 + by, 100 + by, 400 - 2 * by, 30], { x: "Planning" }], ["text", [20 + by, 140 + by, 400 - 2 * by, 20], { x: "By the week" }]]]]]);
  const pixels = { a: new Uint8Array(1280 * 800 * 4).fill(255), b: new Uint8Array(1280 * 800 * 4).fill(255), width: 1280, height: 800 };
  for (const [side, by] of [["a", 24], ["b", 40]]) for (let y = 100; y < 200 + 2 * by; y++) for (let x = 20; x < 420; x++) pixels[side][(y * 1280 + x) * 4] = y < 100 + by || x < 20 + by ? 200 : 180;
  assert.deepEqual(said(changesBetween(card(24), card(40), { pixels })), ["Planning: More space inside"]);
});

test("words set apart in a title say only what the title's own line doesn't", () => {
  const title = (z, w, own = w) => form(["heading", [20, 60, 300, 50], { x: "Join our newsletter", z, w, t: [["newsletter", "green", own, "", "", "", z, 0, ""]] }]);
  const run = (page, t) => { page.parts.at(-1).t = t; return page; };
  const of = (z, w, own) => run(title(z, w), [["newsletter", "green", own, "", "", "", z, 0, ""]]);
  assert.deepEqual(said(changesBetween(of(48, 700, 700), of(36, 600, 600))).map((s) => s.replace(/^.*?: /, "")), ["Title “Join our newsletter”: smaller, 48 → 36 px; lighter"]);
  assert.match(said(changesBetween(of(48, 700, 700), of(36, 700, 400)))[0], /smaller, 48 → 36 px; “newsletter” lighter$/);
});

test("what went into another part is named, and where it came from", () => {
  const stats = (x, y) => ["section", [x, y, 600, 60], {}, [text(x + 20, y + 10, { x: "2.7K users" }), text(x + 20, y + 30, { x: "112 downloads" })].map(([k, , more], i) => [k, [x + 20, y + 10 + i * 20, 200, 20], more])];
  const at = (first, second) => page(["section", [0, 0, 1280, 300], {}, [["heading", [20, 20, 300, 40], { x: "About us" }], ...first]], ["section", [0, 300, 1280, 300], {}, [["heading", [20, 320, 300, 40], { x: "All in one place" }], ...second]]);
  assert.deepEqual(said(changesBetween(at([stats(0, 100)], []), at([], [stats(0, 400)]))), ["All in one place: Section “2.7K users 112 downloads” moved here from “About us”"]);
});

test("a list isn't called by the title of the first thing in it", () => {
  const list = (names) => page(["section", [0, 0, 1280, 600], {}, [["heading", [20, 20, 300, 40], { x: "How it works", z: 30 }], ["box", [20, 80, 1000, 500], { b: [0, 0, 0, 4], bc: "blue" }, names.map((name, i) => ["box", [40, 90 + i * 100, 900, 90], { g: "grey" }, [["heading", [60, 100 + i * 100, 300, 30], { x: name }], ["text", [60, 140 + i * 100, 300, 20], { x: `About ${name}` }]]])]]]);
  assert.deepEqual(said(changesBetween(list(["Plan", "Build", "Ship"]), list(["Plan", "Build", "Ship", "Rest"]))), ["How it works: Box “Rest” added"]);
  // Nor where the first has no box of its own, as one with a line over all but the first
  const lined = (names) => { const of = list(names), [first] = of.parts.flatMap((x, i) => (x.k === "box" && x.p !== 1 ? [i] : [])); for (const x of of.parts) if (x.p === first) x.p = 3; of.parts.splice(first, 1); for (const x of of.parts) if (x.p > first) x.p--; return of; };
  assert.deepEqual(said(changesBetween(lined(["Plan", "Build", "Ship"]), lined(["Plan", "Build", "Ship", "Rest"]))), ["How it works: Box “Rest” added"]);
});

test("the same drawing set in another box isn't one gone and one come", () => {
  const item = (framed) => page(["section", [0, 0, 1280, 400], {}, [["heading", [20, 20, 300, 40], { x: "Why us" }], framed ? ["box", [20, 100, 60, 60], { g: "grey" }, [["picture", [30, 110, 40, 40], {}]]] : ["picture", [20, 100, 40, 40], {}], ["text", [20, 170, 300, 20], { x: "It is quick" }]]]);
  const drawn = (page) => { page.parts.find((x) => x.k === "picture").d = "star"; return page; };
  const lines = said(changesBetween(drawn(item(false)), drawn(item(true))));
  assert.ok(!lines.some((s) => /(?:Icon|Picture).* (?:added|removed)/.test(s)), lines.join("\n"));
});

// A table as partsIn gives one: rows with their cells' columns; a cell with no look is no part
const grid = (heads, rows, { x = 0, y = 100, high = 40, wide = 120 } = {}) => {
  const line = (cells, i) => ["row", [x, y + i * high, heads.length * wide, high], {}, cells.map((words, c) => ["text", [x + c * wide, y + i * high + 10, wide - 20, 20], { x: words, c }])];
  return ["table", [x, y, heads.length * wide, (rows.length + 1) * high], {}, [line(heads, 0), ...rows.map((cells, i) => line(cells, i + 1))]];
};
function withCells(of) { // c is the part's own, and no style
  for (const part of of.parts) { const { c } = of.styles[part.s]; if (typeof c === "number") { part.c = c; part.s = 0; } }
  for (const [at, part] of of.parts.entries()) if (part.k === "row") part.cells = of.parts.filter((x) => x.p === at).length;
  return of;
}
const table = (...args) => withCells(page(grid(...args)));
const PEOPLE = [["Ann", "Admin", "Oslo"], ["Bob", "Cook", "Rome"], ["Cid", "Clerk", "Lima"], ["Dee", "Dean", "Bonn"]];

test("a column of a table that came, went, moved or was renamed is one line", () => {
  const was = table(["Name", "Role", "City"], PEOPLE);
  assert.deepEqual(said(changesBetween(was, table(["Name", "Phone", "Role", "City"], PEOPLE.map(([n, r, c], i) => [n, `55${i}`, r, c])))), ["Table: Column “Phone” added"]);
  assert.deepEqual(said(changesBetween(was, table(["Name", "City"], PEOPLE.map(([n, , c]) => [n, c])))), ["Table: Column “Role” removed"]);
  assert.deepEqual(said(changesBetween(was, table(["City", "Name", "Role"], PEOPLE.map(([n, r, c]) => [c, n, r])))), ["Table: Column “City” moved left"]);
  assert.deepEqual(said(changesBetween(was, table(["Name", "Job", "City"], PEOPLE))), ["Table: “Role” → “Job”"]);
  // One cell of it is still that cell
  assert.deepEqual(said(changesBetween(was, table(["Name", "Role", "City"], PEOPLE.map((row, i) => (i === 1 ? ["Bob", "Chef", "Rome"] : row))))), ["Table: “Cook” → “Chef”"]);
});

test("a table that shows other rows, or the same in another order, says that and not each cell", () => {
  const others = [["Eve", "Pilot", "Kyiv"], ["Fay", "Nurse", "Riga"], ["Gus", "Baker", "Bern"], ["Hal", "Judge", "Doha"]];
  const heads = ["Name", "Role", "City"], was = table(heads, PEOPLE);
  assert.deepEqual(said(changesBetween(was, table(heads, others))), ["Table: 4 rows replaced by others"]);
  assert.deepEqual(said(changesBetween(table(heads, [...PEOPLE, ...others]), table(heads, [...PEOPLE, ...others].reverse()))), ["Table: Rows in another order"]);
  assert.deepEqual(said(changesBetween(was, table(heads, [...PEOPLE, others[0]]))), ["Table: Row “Eve Pilot Kyiv” added"]);
});

test("cards that gave way to others are that, and new words in the same card are new words", () => {
  const of = (cards) => page(["section", [0, 0, 1280, 300], {}, [["heading", [20, 20, 300, 40], { x: "At a glance", z: 30 }], ...cards.map(([title, n, more], i) => ["box", [20 + i * 310, 100, 290, 120], { g: "grey" }, [["text", [40 + i * 310, 110, 200, 20], { x: title }], ["picture", [270 + i * 310, 110, 16, 16], { i: `${title}.svg` }], ["text", [40 + i * 310, 140, 200, 20], { x: n }], ["text", [40 + i * 310, 170, 200, 20], { x: more }]]])]]);
  const was = [["Revenue", "$45", "this month"], ["Orders", "2350", "since May"], ["Refunds", "12", "last week"], ["Users", "573", "right now"]];
  assert.deepEqual(said(changesBetween(of(was), of([["Clicks", "1248", "by Friday"], ["Bounces", "42%", "of all"], ["Session", "3m", "on average"], ["Visitors", "832", "worldwide"]]))), ["At a glance: 4 boxes replaced by others"]);
  // Named by its first words, where its title is no heading
  assert.deepEqual(said(changesBetween(of(was), of([...was.slice(0, 3), ["Users", "574", "right now"]]))), ["Users: “573” → “574”"]);
});

test("what follows from another change says nothing: a border under all but the last, a page's own height, the middle", () => {
  const rows = (n) => page(...Array.from({ length: n }, (_, i) => ["item", [0, i * 50, 1280, 50], i < n - 1 ? { b: [0, 0, 1, 0], bc: "grey" } : {}, [["text", [20, i * 50 + 10, 300, 20], { x: `Row ${i} of them` }], ["text", [400, i * 50 + 10, 300, 20], { x: `More on ${i}` }]]]));
  assert.deepEqual(said(changesBetween(rows(4), rows(5))), ["Page: Item “Row 4 of them More on 4” added"]);
  const middle = (extra) => page(["heading", [400, 300 - extra, 400, 30], { x: "Welcome back" }], ["form", [400, 350 - extra, 400, 200 + 2 * extra], { g: "white" }, [["field", [420, 370 - extra, 360, 30], { x: "Email" }], ["field", [420, 420 - extra, 360, 30], { x: "Password" }], ...(extra ? [["button", [420, 460 - extra, 360, 30], { x: "Keep me in" }]] : [])]]);
  const lines = said(changesBetween(middle(0), middle(14)));
  assert.ok(lines.some((s) => /“Keep me in” added|Button added/.test(s)) && !lines.some((s) => /moved/.test(s)), lines.join("\n"));
});

test("a sidebar a little in from the page's edge is one still, and is called that", () => {
  const side = (w) => page(["box", [8, 8, w, 784], { g: "grey" }, [["item", [16, 16, w - 16, 40], {}, [["link", [16, 16, w - 16, 40], { x: "Home" }]]], ["item", [16, 60, w - 16, 40], {}, [["link", [16, 60, w - 16, 40], { x: "Tasks" }]]]]], ["main", [w + 16, 0, 1264 - w, 800], {}, [["heading", [w + 30, 20, 300, 40], { x: "Tasks" }]]]);
  assert.deepEqual(said(changesBetween(side(240), side(272))), ["Sidebar: Wider, 240 → 272 px"]);
});

test("what scrolled out of its box isn't gone, and what the box cuts isn't smaller", () => {
  const list = (away) => { const of = page(["table", [0, 0, 400, 100], {}, [["row", [0, 0, 400, 50], {}, [text(10, 10, { x: "Ann" }), ["button", [380, 10, 32, 32], { x: "Edit" }]]]]]); if (away) of.parts.at(-1).v = 2; return of; };
  assert.deepEqual(said(changesBetween(list(false), list(true))), []);
  const cut = (w) => { const of = page(["picture", [380, 10, w, 16], {}]); of.parts.at(-1).d = "dots"; if (w < 16) of.parts.at(-1).w = [16, 16]; return of; };
  assert.deepEqual(said(changesBetween(cut(16), cut(8))), []);
});

test("what stands in the middle with a button afloat in the corner moved nowhere either", () => {
  const of = (extra) => page(["heading", [500, 142 - extra, 200, 28], { x: "Acme" }], ["box", [448, 186 - extra, 384, 200 + 2 * extra], { g: "white" }, [["heading", [470, 200 - extra, 300, 30], { x: "Sign in" }], ["field", [470, 250 - extra, 300, 30], { n: "Email" }], ...(extra ? [["field", [470, 290 - extra, 16, 16], { n: "Keep me in" }]] : [])]], ["button", [1200, 750, 40, 40], { x: "?" }]);
  assert.deepEqual(said(changesBetween(of(0), of(14))), ["Sign in: Field “Keep me in” added"]);
});

test("a card with a title and a chart in it is called by that title", () => {
  const of = (d) => { const its = page(["main", [0, 0, 1280, 800], {}, [["box", [20, 20, 600, 400], { g: "white" }, [["text", [40, 40, 200, 20], { x: "Overview" }], ["picture", [40, 80, 560, 320], {}]]], ["box", [640, 20, 600, 400], { g: "white" }, [["text", [660, 40, 200, 20], { x: "Sales" }], ["picture", [660, 80, 560, 320], {}]]]]]); its.parts[4].d = d; its.parts[7].d = "same"; return its; };
  assert.deepEqual(said(changesBetween(of("bars"), of("line"))), ["Overview: Picture changed"]);
});

test("a card with its title in a bar of its own is called by it", () => {
  const of = (d) => { const card = (x, title) => ["box", [x, 20, 500, 400], { g: "white" }, [["box", [x, 20, 500, 40], { g: "grey" }, [["text", [x + 10, 30, 200, 20], { x: title }]]], ["picture", [x + 10, 80, 480, 300], {}], ["text", [x + 10, 390, 200, 20], { x: "Books" }]]], its = page(card(20, "Pie Chart"), card(560, "Bar Chart")); its.parts.find((x) => x.k === "picture").d = d; return its; };
  assert.deepEqual(said(changesBetween(of("pie"), of("donut"))), ["Pie Chart: Picture changed"]);
});

test("the line after what scrolled out of a list went with it", () => {
  const of = (away) => { const its = page(["box", [0, 0, 300, 200], { g: "white" }, [["heading", [10, 0, 200, 20], { x: "Inbox" }], ["button", [0, 40, 300, 50], { x: "Ann" }], ["box", [0, 95, 300, 1], { g: "grey" }], ["button", [0, 100, 300, 50], { x: "Bob" }], ...(away ? [] : [["box", [0, 155, 300, 1], { g: "grey" }]]), ["button", [0, 160, 300, 50], { x: "Cid" }]]]); if (away) its.parts.at(-1).v = 2; return its; };
  assert.deepEqual(said(changesBetween(of(false), of(true))), []);
});

test("a column written otherwise is one line by its first cell, and a heading that only grew is the same column", () => {
  const was = table(["Name", "Price", "City"], PEOPLE.map(([n, , c], i) => [n, `$${i + 1}299.5`, c]));
  const now = table(["Name", "Price (USD)", "City"], PEOPLE.map(([n, , c], i) => [n, `$${i + 1},299.50`, c]));
  assert.deepEqual(said(changesBetween(was, now)), ["Table: “Price” → “Price (USD)”", "Table: Column “Price (USD)”: “$1299.5” → “$1,299.50”, and 3 more like it"]);
});

test("rows closer together are one line of the rows, whatever else changed in them", () => {
  const heads = ["Name", "Role", "City"];
  assert.deepEqual(said(changesBetween(table(heads, PEOPLE), table(heads, PEOPLE.map((row, i) => (i ? row : ["Ann", "Owner", "Oslo"])), { high: 30 }))), ["Table: Rows shorter, 40 → 30 px", "Table: “Admin” → “Owner”"]);
});

test("a cell whose words are in a badge now, and say something else, is that cell", () => {
  const of = (cell) => withCells(page(["table", [0, 0, 600, 120], {}, [["Name", "Status"], ["Ann", null], ["Bob", "Sent"]].map(([p, q], i) => ["row", [0, i * 40, 600, 40], {}, [["text", [0, i * 40 + 10, 200, 20], { x: p, c: 0 }], q ? ["text", [300, i * 40 + 10, 200, 20], { x: q, c: 1 }] : cell]])]));
  const lines = said(changesBetween(of(["text", [300, 50, 200, 20], { x: "Paid", c: 1 }]), of(["box", [300, 48, 60, 24], { g: "green", r: 12, c: 1 }, [["text", [310, 50, 40, 20], { x: "Late" }]]])));
  assert.ok(lines.some((line) => line.startsWith("Table: “Paid” → “Late”")) && !lines.some((line) => /(?<!background )(?:added|removed)/.test(line)), lines.join("\n"));
});

test("a button called otherwise is that button wherever it stands, where it is the only one", () => {
  const of = (label, more) => form(["field", [20, 60, 300, 30], { n: "Name" }], ...(more ? [text("Fill in every field", 100)] : []), button({ x: label }, [20, more ? 140 : 100, more ? 300 : 80, 40]));
  const lines = said(changesBetween(of("Submit", false), of("Create account", true)));
  assert.ok(lines.some((line) => line.startsWith("Sign up: “Submit” → “Create account”")) && lines.includes("Sign up: “Fill in every field” added"), lines.join("\n"));
});

test("“nothing yet” in the place of a list is said by its words, never as a redesign", () => {
  const list = [0, 1, 2, 3].flatMap((i) => [text(`Did thing ${i}`, 60 + i * 50), text(`${i} days ago`, 80 + i * 50)]);
  const lines = said(changesBetween(form(...list), form(text("No activity yet", 100), text("What you do shows up here", 130))));
  assert.ok(lines.includes("Sign up: “No activity yet” and “What you do shows up here” added") && lines.includes("Sign up: “Did thing 0” and 7 more removed") && !lines.some((line) => /Redesigned/.test(line)), lines.join("\n"));
});

test("what hangs from the page's foot follows it, and a number is no title", () => {
  const of = (more) => {
    const its = page(["button", [1200, 720 + more, 60, 60], { n: "Open settings" }], ["box", [0, 0, 600, 200 + more], { g: "white" }, [["heading", [10, 10, 200, 30], { x: "5,359" }], ["text", [10, 60, 200, 20], { x: "Orders" }], ...(more ? [["text", [10, 210, 200, 20], { x: "Up from May" }]] : [])]]);
    its.parts[0].b = [0, 0, 1280, 800 + more];
    return its;
  };
  const lines = said(changesBetween(of(0), of(90)));
  assert.equal(lines.length, 1, lines.join("\n"));
  assert.match(lines[0], /“Up from May” added$/);
  assert.doesNotMatch(lines[0], /^5,359/);
});

test("the knob of a switch that was turned on is no news", () => {
  const of = (on) => {
    const its = form(["field", [300, 60, 44, 20], { n: "Alerts", g: on ? "green" : "grey" }, [["box", [on ? 322 : 302, 62, 16, 16], { g: "white", r: 8 }]]]);
    its.parts.find((x) => x.k === "field").q = ["on", on ? 1 : 0];
    return its;
  };
  assert.deepEqual(said(changesBetween(of(false), of(true))), ["Sign up: Field: now on"]);
});

test("a sidebar under a header, as long as its page, isn't shorter for the page", () => {
  const of = (h) => {
    const its = page(["header", [0, 0, 1280, 64], {}, [text("Acme", 20)]], ["box", [0, 64, 255, h - 64], { g: "grey" }, [["item", [10, 80, 200, 40], {}, [["link", [10, 80, 200, 40], { x: "Home" }]]], ["item", [10, 130, 200, 40], {}, [["link", [10, 130, 200, 40], { x: "Users" }]]]]], ["main", [256, 64, 1024, h - 64], {}, [["text", [300, 100, 300, 20], { x: "One" }], ...(h > 2000 ? [["text", [300, 1900, 300, 20], { x: "Two" }]] : [])]]);
    its.parts[0].b = [0, 0, 1280, h];
    return its;
  };
  assert.deepEqual(said(changesBetween(of(2100), of(1700))), ["Page: “Two” removed"]);
});

test("a new field under other words is no other field that moved", () => {
  const fields = (...list) => form(...list.flatMap(([label, inside], i) => [text(label, 50 + i * 80), ["field", [20, 75 + i * 80, 300, 40], { x: inside }]]));
  assert.deepEqual(said(changesBetween(fields(["Email", "you@acme.io"], ["Password", ""], ["Confirm password", "same again"]), fields(["Full name", "Jane Cooper"], ["Email", "you@acme.io"], ["Password", ""]))), ["Sign up: Field “Full name” added", "Sign up: Field “Confirm password” removed"]);
});

test("a cell that became a badge is that cell where another column came or went too", () => {
  const rows = (badge) => withCells(page(["table", [0, 0, 900, 200], {}, [["Name", "Country", "Status"], ["Ann", "Peru", "Active"], ["Bob", "Chad", "Active"], ["Cid", "Iran", "Active"]].map((cells, i) => ["row", [0, i * 40, 900, 40], {}, (badge ? [cells[0], cells[2]] : cells).map((x, c, { length }) => (badge && i && c === length - 1 ? ["box", [c * 300, i * 40 + 8, 60, 24], { g: "green", c }, [["text", [c * 300 + 8, i * 40 + 12, 44, 16], { x }]]] : ["text", [c * 300, i * 40 + 10, 200, 20], { x, c }]))])]));
  const lines = said(changesBetween(rows(false), rows(true)));
  assert.ok(lines.includes("Table: Column “Country” removed") && !lines.some((line) => /Column “Active”|“Status”.*removed/.test(line)), lines.join("\n"));
});

test("a list whose items are cards now keeps what is in them, the same words in each too", () => {
  const PEOPLE_IN = [["Neil Sims", "$320"], ["Bonnie Green", "$3467"], ["Thomes Lean", "$2367"]];
  const of = (cards) => page(["section", [0, 0, 1280, 400], {}, [["heading", [20, 10, 300, 30], { x: "Customers" }], ...PEOPLE_IN.flatMap(([name, sum], i) => {
    const x = cards ? 20 + i * 220 : 20, y = cards ? 80 : 60 + i * 70, its = [["text", [x, y, 200, 20], { x: cards ? name.replace("Thomes", "Thomas") : name }], ["text", [x, y + 20, 200, 20], { x: "mail@acme.io" }], ["text", [x, y + 40, 200, 20], { x: sum }]];
    return cards ? [["box", [x - 10, 70, 210, 90], { b: [1, 1, 1, 1], bc: "grey" }, its]] : its;
  })]]);
  const lines = said(changesBetween(of(false), of(true)));
  assert.ok(lines.includes("Customers: “Thomes Lean” → “Thomas Lean”") && !lines.some((line) => /(?:removed|mail.*added)$/.test(line)), lines.join("\n"));
});

test("several that came are named by the first, and the marks before a status are dots", () => {
  const stats = (n) => page(...["Orders", "Visitors", "Refunds", "Average"].slice(0, n).map((x, i) => ["box", [20 + i * 300, 20, 280, 120], { g: "grey" }, [["heading", [40 + i * 300, 40, 200, 30], { x }], ["text", [40 + i * 300, 80, 200, 20], { x: `${i + 1}0%` }]]]), text("Welcome", 200));
  assert.deepEqual(said(changesBetween(stats(0), stats(4))), ["Page: Box “Orders” and 3 more added"]);
  const dots = (n) => form(...[0, 1, 2, 3].flatMap((i) => [text(`Server ${i}`, 60 + i * 30), ...(n ? [["box", [4, 65 + i * 30, 10, 10], { g: "green", r: 5 }]] : [])]));
  assert.deepEqual(said(changesBetween(dots(1), dots(0))), ["Sign up: 4 dots removed"]);
});

test("a button that fills its form now says so, with new words or without", () => {
  const of = (x, w) => { const its = page(["form", [0, 0, 400, 300], {}, [["heading", [0, 10, 300, 30], { x: "Sign up" }], ["field", [0, 60, 400, 40], { n: "Email" }], ["button", [0, 120, w, 40], { x, g: "blue" }]]]); return its; };
  assert.deepEqual(said(changesBetween(of("Go", 80), of("Create account", 400))), ["Sign up: “Go” → “Create account”; now full width"]);
  assert.deepEqual(said(changesBetween(of("Go", 400), of("Go", 80))), ["Sign up: Button no longer full width"]);
});

test("an icon put on a tile and beside its title didn't grow: it has a ground, and stands beside it", () => {
  const of = (tile) => {
    const its = page(["section", [0, 0, 1200, 300], {}, [["heading", [20, 10, 400, 30], { x: "Built for teams" }],
      ...[0, 1, 2].flatMap((i) => [["picture", tile ? [20 + i * 400, 80, 40, 40] : [20 + i * 400, 80, 24, 24], tile ? { d: [8, 8, 8, 8], g: "lilac", r: 8 } : {}], ["heading", tile ? [72 + i * 400, 86, 200, 24] : [20 + i * 400, 116, 200, 24], { x: `Point ${i}` }]])]]);
    its.parts.forEach((x) => { if (x.k === "picture") x.d = "star"; });
    return its;
  };
  const there = said(changesBetween(of(false), of(true))), back = said(changesBetween(of(true), of(false)));
  assert.equal(there.length, 1, there.join("\n"));
  assert.match(there[0], /background added.*now beside its title, was above it/);
  assert.match(back[0], /background removed.*now above its title, was beside it/);
  assert.doesNotMatch(there[0] + back[0], /larger|smaller/);
});

test("a glow behind the page is no news, however much of it shows", () => {
  const of = (h, bg) => {
    const its = page(["picture", [0, 100, 488, h], { n: "Glow" }], text("Welcome", 20));
    its.parts.forEach((x) => { if (x.k === "picture") { x.i = "glow"; if (bg) x.bg = 1; } });
    return its;
  };
  assert.deepEqual(said(changesBetween(of(488, true), of(620, true))), []);
  assert.equal(said(changesBetween(of(488, false), of(620, false))).length, 1, "a picture people look at is");
});

test("a picture two pixels narrower is as large as it was, and a stat that came is all its words", () => {
  const chart = (w) => { const its = form(["picture", [20, 60, w, 160], { n: "Sales" }]); its.parts.at(-1).i = "chart"; return its; };
  assert.deepEqual(said(changesBetween(chart(274), chart(272))), []);
  const stats = ["section", [0, 100, 1200, 120], { g: "gold" }, [["heading", [20, 110, 200, 40], { x: "12,000+" }], ["text", [20, 160, 200, 20], { x: "Teams on board" }]]];
  assert.deepEqual(said(changesBetween(page(text("Welcome", 20)), page(text("Welcome", 20), stats))), ["Page: Section “12,000+ Teams on board” added"]);
});

test("a header in other capitals is the same column, and says nothing where both are drawn in capitals", () => {
  const table = (heads, more = {}) => withCells(page(["table", [0, 0, 900, 160], {}, [heads, ["Ann", "12", "3"], ["Bob", "14", "5"], ["Cid", "16", "7"]].map((cells, i) => ["row", [0, i * 40, 900, 40], {}, cells.map((x, c) => ["text", [c * 300, i * 40, 300, 40], { x, ...(i ? {} : more) }])])]));
  assert.deepEqual(said(changesBetween(table(["Name", "calories", "Fat"]), table(["Name", "Calories", "Fat"]))), ["Table: “calories” → “Calories”"]);
  const capitals = { m: { caps: "uppercase" } };
  assert.deepEqual(said(changesBetween(table(["Name", "calories", "Fat"], capitals), table(["Name", "Calories", "Fat"], capitals))), []);
});

test("fields that stand in other rows say so, once, and the pieces of their frames say nothing", () => {
  const of = (across, w, extra = []) => {
    const its = form(...["First name", "Last name", "Email", "City", "Country", "Company"].concat(extra).flatMap((label, i) => {
      const x = 20 + (i % across) * (w + 10), y = 60 + Math.floor(i / across) * 60;
      return [["text", [x + 16, y + 8, 60, 20], { x: label }], ["field", [x, y, w, 40], { id: `#input-${i + (extra.length ? 1 : 0)}` }], ["box", [x, y, 14, 40], { b: [1, 0, 1, 1], bc: "grey" }], ["box", [x + 84, y, w - 84, 40], { b: [1, 1, 1, 0], bc: "grey" }]];
    }));
    let label = "";
    for (const x of its.parts) { if (x.k === "text") label = x.x; if (x.k === "field") x.l = label; }
    return its;
  };
  assert.deepEqual(said(changesBetween(of(2, 175), of(3, 113))), ["Sign up: Fields now 3 in a row, was 2"]);
  assert.deepEqual(said(changesBetween(of(2, 175), of(2, 175, ["Phone"]))), ["Sign up: Field “Phone” added"]);
});

test("buttons that went to the other side of their form say so, whatever else went", () => {
  const of = (x, more) => form(text("Name", 50), ...(more ? [text("Remember me", 80)] : []), ["button", [x, more ? 340 : 300, 80, 40], { x: "Submit", g: "blue" }], ["button", [x + 90, more ? 340 : 300, 80, 40], { x: "Reset", b: [1, 1, 1, 1], bc: "grey" }]);
  assert.deepEqual(said(changesBetween(of(20, true), of(220, false))), ["Sign up: “Remember me” removed", "Sign up: Button “Submit” and 1 more: now at the right, was at the left"]);
});

test("four icons to press that gave way to one wide button are gone, and it came", () => {
  const icons = (...marks) => marks.map((d, i) => ["button", [120 + i * 40, 300, 38, 38], {}, [["picture", [128 + i * 40, 308, 22, 22], { n: "" }]]]);
  const drawn = (its, marks) => { its.parts.filter((x) => x.k === "picture").forEach((x, i) => { x.d = marks[i]; }); return its; };
  const was = drawn(form(text("or", 270), ...icons("f", "t", "h", "g")), ["f", "t", "h", "g"]), now = drawn(form(text("or", 270), ["button", [20, 300, 360, 38], { x: "Continue with Google", b: [1, 1, 1, 1], bc: "grey" }, [["picture", [100, 310, 18, 18]]]]), ["g"]);
  assert.deepEqual(said(changesBetween(was, now)), ["Sign up: Button “Continue with Google” added", "Sign up: 4 buttons removed"]);
});

const between = (a, b, more) => said(changesBetween(a, b, more));
const icon = (draw, x, y, size = 20) => ["picture", [x, y, size, size], { draw }];

test("words written otherwise in the same way are said once, by the first, and other words each for themselves", () => {
  const card = (i, when, title = `Post ${"ABCDE"[i]}`) => ["item", [0, 60 + i * 100, 1280, 90], {}, [["article", [0, 60 + i * 100, 1280, 90], {}, [["text", [20, 65 + i * 100, 120, 20], { x: when }], ["heading", [20, 90 + i * 100, 300, 30], { x: title, z: 24 }]]]]];
  const was = ["August 5, 2023", "August 7, 2021", "May 2, 2021"], now = ["5 Aug 2023", "7 Aug 2021", "2 May 2021"];
  assert.deepEqual(between(page(...was.map((d, i) => card(i, d))), page(...now.map((d, i) => card(i, d)))), ["Page: “August 5, 2023” → “5 Aug 2023”, and 2 more like it"]);
  const tags = (n) => page(...["Astro", "Blog", "Docs", "Guide"].map((x, i) => ["link", [20, 60 + i * 30, 80, 20], { x: n ? `${x} ${i + 1}` : x }]));
  assert.deepEqual(between(tags(false), tags(true)), ["Page: “Astro” → “Astro 1”, and 3 more like it"]);
  // New prices are each news of their own
  const plans = (...prices) => page(...prices.map((x, i) => ["text", [20 + i * 200, 60, 80, 20], { x }]));
  assert.deepEqual(between(plans("$19", "$49", "$99"), plans("$29", "$59", "$89")), ["Page: “$19” → “$29”", "Page: “$49” → “$59”", "Page: “$99” → “$89”"]);
});

test("two or three that came or went together are named in one line", () => {
  const nav = (...items) => page(["nav", [0, 0, 1280, 50], { n: "pages" }, items.map((x, i) => ["item", [20 + i * 40, 10, 30, 30], {}, [["button", [20 + i * 40, 10, 30, 30], { x }]]])]);
  assert.deepEqual(between(nav("1", "2", "3", "9", "10"), nav("1", "2", "3")), ["Menu “pages”: Items “9” and “10” removed"]);
  const row = (...tags) => form(text("Popular", 60), ...tags.map((x, i) => ["link", [20 + i * 70, 90, 60, 20], { x }]));
  assert.deepEqual(between(row(), row("docs", "release", "faq")), ["Sign up: Links “docs”, “release” and “faq” added"]);
  // A field by the words over it, not by what is typed in it
  const fields = (more) => form(...["Work e-mail", ...(more ? ["Last name", "Team size"] : [])].flatMap((x, i) => [["text", [20, 60 + i * 70, 100, 16], { x }], ["field", [20, 80 + i * 70, 300, 36], { x: `e.g. ${i}` }]]));
  assert.deepEqual(between(fields(false), fields(true)), ["Sign up: Fields “Last name” and “Team size” added"]);
});

test("an icon with no name is told by what it is pressed on, and buttons of icons alone by their drawing", () => {
  const menu = (draw) => page(["nav", [0, 0, 200, 700], {}, [["link", [0, 60, 200, 40], { x: "Dashboard" }, [icon(draw, 10, 70)]], ["link", [0, 100, 200, 40], { x: "Users" }, [icon("u", 10, 110)]]]]);
  assert.deepEqual(between(menu("old"), menu("new")), ["Sidebar: Link “Dashboard”: icon changed"]);
  // An eye went with its field: those after it aren't it, moved up one
  const social = (y) => ["g", "h", "x"].map((draw, i) => ["button", [100 + i * 50, y, 38, 38], { r: 19 }, [icon(draw, 108 + i * 50, y + 8)]]);
  const field = [["text", [34, 116, 60, 17], { x: "Password" }], ["field", [20, 125, 280, 56], { n: "Password" }], ["button", [308, 135, 36, 36], { r: 18 }, [icon("eye", 316, 143)]], ["box", [20, 120, 330, 61], { r: 8 }]];
  assert.deepEqual(between(form(...field, ...social(260)), form(...social(260))), ["Sign up: Field “Password” removed"]);
});

test("a card is called by its own title, not by the first smaller one in it", () => {
  const card = (g) => page(["box", [900, 100, 300, 400], { g, r: 16 }, [["text", [920, 120, 200, 28], { x: "Order timeline", z: 18, w: 600 }], ...["1983, orders, $4220", "12 invoices paid"].map((x, i) => ["item", [920, 170 + i * 70, 260, 60], {}, [["heading", [950, 175 + i * 70, 200, 22], { x, z: 14 }], ["text", [950, 200 + i * 70, 120, 16], { x: "12:00", z: 12 }]]])]]);
  assert.deepEqual(between(card("white"), card("black")), ["Order timeline: Colour changed"]);
});

test("the foot of an article isn't the page's, and a tall card down at the edge is no sidebar", () => {
  const comment = (x) => page(["main", [0, 0, 1280, 700], {}, [["box", [20, 80, 500, 300], { g: "white" }, [["heading", [30, 90, 200, 28], { x: "Smart chat", z: 18 }], ["article", [30, 130, 480, 100], {}, [["footer", [30, 130, 480, 40], {}, [["text", [30, 140, 100, 20], { x }], ["text", [200, 140, 100, 20], { x: "Just now" }]]], text("Hello there", 180)]]]]]]);
  assert.deepEqual(between(comment("Bonnie"), comment("Bonnie Green")), ["Smart chat: “Bonnie” → “Bonnie Green”"]);
  const card = (x) => { const its = page(["box", [776, 1749, 488, 590], { g: "white", r: 8 }, [["heading", [800, 1775, 400, 28], { x, z: 20 }], ["text", [800, 1811, 400, 20], { x: "By e-mail" }], ["text", [800, 1851, 400, 20], { x: "Every week" }]]]); its.parts[0].b = [0, 0, 1280, 2400]; return its; };
  assert.deepEqual(between(card("Alerts"), card("Alerts and news")), ["Alerts and news: “Alerts” → “Alerts and news”"]);
});

test("a switch nobody labelled is told by the words beside it, and its track isn't told again", () => {
  const list = (on) => form(...["Comments", "Item updates"].map((x, i) => ["item", [20, 60 + i * 60, 360, 50], {}, [["text", [20, 65 + i * 60, 200, 20], { x }], ["field", [330, 70 + i * 60, 16, 16], { q: ["ticked", i === 1 && on ? 1 : 0] }], ["box", [331, 66 + i * 60, 44, 24], { g: i === 1 && on ? "blue" : "grey", r: 12 }]]]));
  assert.deepEqual(between(list(false), list(true)), ["Sign up: Field “Item updates”: now ticked"]);
});

test("one thing in the place of another is said as that", () => {
  const by = (one) => page(["box", [0, 0, 400, 100], { g: "white" }, [one, text("Just now", 60)]]);
  assert.deepEqual(between(by(["picture", [20, 10, 24, 24], { n: "Bonnie Green", i: "face.png", r: 12 }]), by(["button", [20, 10, 24, 24], { x: "BG", g: "grey", r: 12 }])), ["Page: Icon “Bonnie Green” replaced by button “BG”"]);
});

test("what stands on the other side of its neighbour now has moved, though the code has both in the same order", () => {
  const top = (left) => page(["section", [300, 90, 600, 140], {}, [["text", [left ? 460 : 300, 90, 300, 48], { x: "Hi, I am Mia", z: 48 }], ["box", [left ? 300 : 772, 90, 128, 128], { r: 64, b: [1, 1, 1, 1], bc: "grey grey grey grey" }, [["picture", [left ? 301 : 773, 91, 126, 126], { i: "me.png" }]]]]]);
  assert.deepEqual(between(top(false), top(true)), ["Page: Picture moved left"]);
  // Of a title and the tags under it, the tags
  const post = (tagsFirst) => page(["article", [0, 0, 600, 200], {}, tagsFirst ? [["link", [20, 20, 60, 20], { x: "GUIDE" }], ["link", [90, 20, 60, 20], { x: "NEWS" }], ["heading", [20, 45, 400, 30], { x: "Version one" }]] : [["heading", [20, 20, 400, 30], { x: "Version one" }], ["link", [20, 55, 60, 20], { x: "GUIDE" }], ["link", [90, 55, 60, 20], { x: "NEWS" }]]]);
  assert.deepEqual(between(post(false), post(true)), ["Version one: Link “GUIDE” and 1 more moved up"]);
});

test("a picture that is another size and another shape says both", () => {
  const face = (size, r) => page(["picture", [200 - size / 2, 40, size, size], { n: "Me", i: "me.png", r }], ["text", [600, 40, 300, 20], { x: "Mia" }]);
  assert.deepEqual(between(face(192, 96), face(256, 0)), ["Page: Picture larger, 192 → 256 px wide; corners squarer"]);
  assert.deepEqual(between(face(192, 96), face(256, 128)), ["Page: Picture larger, 192 → 256 px wide"], "as round as it was");
});

test("boxes laid out otherwise say so, and not where the words in them break now", () => {
  const cards = (across) => page(["main", [0, 0, 1280, 800], {}, [0, 1, 2, 3].map((i) => {
    const [w, x, y] = across ? [600, 20 + (i % 2) * 620, 60 + Math.floor(i / 2) * 200] : [1220, 20, 60 + i * 200], lines = across ? 3 : 1;
    return ["box", [x, y, w, 100 + lines * 20], { g: "white", r: 8 }, [["heading", [x + 20, y + 10, 200, 24], { x: `Card ${"ABCD"[i]}` }], ["text", [x + 20, y + 40, w - 40, lines * 20], { x: `A long text about ${"abcd"[i]} that breaks over several lines where there is little room for it` }], ["text", [x + 20, y + 50 + lines * 20, 90, 20], { x: "Read" }]]];
  })]);
  // Each box painted where it stands, and its words
  const drawn = (its) => its.parts.filter((x) => x.k === "box" || x.x).map(({ k, b }) => [...b, k === "box" ? 200 : 60]), [was, now] = [cards(true), cards(false)];
  assert.deepEqual(between(was, now, { pixels: pixels(drawn(was), drawn(now)) }), ["Page: Boxes now one below another, was 2 in a row"]);
});

test("a bar at the side is not said to lose what stands past the end of a page made shorter", () => {
  const orders = (rows) => page(["aside", [0, 0, 240, 400], {}, [["link", [20, 260, 120, 20], { x: "Support" }]]],
    ["main", [240, 0, 1040, rows ? 400 : 200], {}, [["text", [260, 20, 300, 20], { x: "Orders" }], ...(rows ? [["text", [260, 300, 300, 20], { x: "The last of the orders" }]] : [])]]);
  const both = pixels([[20, 260, 120, 20, 60], [260, 20, 300, 20, 60], [260, 300, 300, 20, 60]], [[260, 20, 300, 20, 60]]);
  // The shorter picture's end is empty
  both.b.fill(0, 200 * both.width * 4);
  assert.deepEqual(between(orders(true), orders(false), { pixels: both }), ["Page: “The last of the orders” removed"]);
});

test("of two columns that changed places, those two moved, and not the one between them", () => {
  const five = ([n, r, c], i) => [n, `Likes ${c}`, r, c, `Since 20${10 + i}`];
  assert.deepEqual(between(table(["Name", "Biography", "Position", "Country", "Status"], PEOPLE.map(five)), table(["Name", "Country", "Position", "Biography", "Status"], PEOPLE.map(five).map(([a, b, c, d, e]) => [a, d, c, b, e]))),
    ["Table: Column “Biography” moved right", "Table: Column “Country” moved left"]);
});

test("tags that go on in the next line are in no number to a row, and a footer that stood still has no other space above", () => {
  const tags = (widths, high) => { let x = 0, y = 100; return widths.map((w, i) => { if (x + w > 700) { x = 0; y += high + 12; } const at = [x, y, w, high]; x += w + 12; return ["item", at, high > 30 ? { r: 20, b: [1, 1, 1, 1], bc: "grey" } : {}, [["link", at, { x: `tag ${"abcdefghij"[i]}` }]]]; }); };
  const site = (widths, high, end) => page(["main", [0, 0, 1280, end], {}, tags(widths, high)], ["footer", [0, 740, 1280, 60], {}, [["text", [20, 760, 200, 20], { x: "All rights reserved" }]]]);
  const lines = between(site([200, 210, 160, 160, 130, 60], 30, 300), site([150, 158, 120, 120, 100, 50], 40, 400));
  assert.deepEqual(lines.filter((line) => /in a row|below another|Footer/.test(line)), []);
});

test("the last of a row of badges says its other border too, with one put after it", () => {
  const badges = (names, style) => form(...names.map((x, i) => ["box", [20 + i * 90, 60, 80, 32], { r: 14, ...style }, [["text", [30 + i * 90, 66, 60, 20], { x }]]]));
  const thin = { b: [1, 1, 1, 1], bc: "grey", g: "white" }, thick = { b: [2, 2, 2, 2], bc: "black" };
  assert.deepEqual(between(badges(["Go", "C++"], thin), badges(["Go", "C++", "Rust"], thick)), ["Sign up: Box “Go” and 1 more: background removed; border changed", "Sign up: Box “Rust” added"]);
});

test("an icon nobody named is told by its card, and a card that begins with a figure by the words after it", () => {
  const tile = (x, words, n, draw, g) => ["box", [x, 60, 180, 100], { g: "white", b: [1, 1, 1, 1], bc: "grey" }, [["text", [x + 10, 70, 80, 24], { x: n }], ["box", [x + 130, 70, 34, 34], { g }, [["picture", [x + 135, 75, 24, 24], { draw }]]], ["text", [x + 10, 110, 100, 20], { x: words }]]];
  const board = (draw, g, first) => form(...(first ? [tile(20, "Employees", "25", draw, g), tile(210, "New profit", "27%", "coin", "green")] : [tile(20, "New profit", "27%", "coin", "green"), tile(210, "Employees", "25", draw, g)]));
  assert.deepEqual(between(board("face", "blue", true), board("group", "red", true)), ["Sign up: Box “Employees”: icon colour changed", "Sign up: Box “Employees”: icon changed"]);
  const lines = between(board("face", "blue", true), board("face", "blue", false));
  assert.ok(lines.length === 1 && /Box “(?:Employees|New profit)” moved/.test(lines[0]), lines.join("\n"));
});

test("a switch and what draws it are one, a button beside a link is named, and cards in the middle of one that grew moved nowhere", () => {
  const setting = (on) => form(["text", [20, 60, 100, 20], { x: "Language" }], ...(on ? [["field", [300, 100, 48, 24], { n: "Compact mode" }], ["box", [300, 100, 48, 24], { g: "grey", r: 12 }, [["box", [303, 103, 18, 18], { g: "white", r: 9 }]]], ["text", [20, 100, 100, 20], { x: "Compact mode" }]] : []));
  assert.deepEqual(between(setting(false), setting(true)), ["Sign up: Field “Compact mode” added"]);
  const plan = (x) => form(["text", [20, 60, 100, 20], { x: "Yearly plan" }], ["button", [x, 60, 80, 30], { x: "Switch", g: "blue" }], ["text", [20, 200, 100, 20], { x: "Card on file" }], ["link", [x, 200, 80, 30], { x: "Change", g: "blue" }]);
  for (const line of between(plan(300), plan(200))) assert.match(line, /Button “Switch”|Link “Change”/);
  const card = (x, y, high, name, more = {}) => ["box", [x, y, 200, high], { g: "white", r: 8, ...more }, [["heading", [x + 10, y + 20, 100, 30], { x: name }]]];
  const plans = (by) => page(["heading", [0, 0, 400, 40], { x: "Plans" }], ["section", [0, 60, 1280, 420 + by], {}, [["text", [0, 70, 300, 20], { x: "Pay by the year" }], ["box", [0, 110, 1280, 360 + by], {}, [card(0, 130 + by / 2, 320, "Starter"), card(220, 110, 360 + by, "Pro", by ? { b: [4, 4, 4, 4], bc: "blue" } : {}), card(440, 130 + by / 2, 320, "Team")]]]]);
  assert.deepEqual(between(plans(0), plans(8)), ["Page: Box “Pro”: border added"]);
});

test("a figure is no name for what it stands in, and an icon in a menu is told by its item", () => {
  const card = (x, figure, words) => ["box", [x, 60, 180, 100], { g: "white", b: [1, 1, 1, 1], bc: "grey" }, [["heading", [x + 10, 70, 100, 30], { x: figure, z: 24 }], ["text", [x + 10, 110, 140, 20], { x: words }]]];
  const numbers = (...cards) => page(["box", [0, 0, 800, 200], { g: "white", b: [1, 1, 1, 1], bc: "grey" }, [["text", [10, 10, 200, 20], { x: "Our year" }], ["box", [0, 50, 800, 130], {}, cards]]]);
  for (const figure of ["$24 K", "$ 9.99/per month", "38%"]) {
    const lines = between(numbers(card(10, figure, "Worth"), card(210, "12 K", "Customers")), numbers(card(10, figure, "Worth"), card(210, "12 K", "Customers"), card(410, "7 K", "Countries")));
    assert.ok(lines.length && lines.every((line) => !line.startsWith(figure)), lines.join("\n"));
  }
  const menu = (draw) => page(["nav", [0, 0, 200, 600], {}, ["Home", "Gallery", "Team"].map((x, i) => ["item", [0, 20 + i * 50, 200, 40], {}, [["picture", [10, 30 + i * 50, 16, 16], { draw: i === 1 ? draw : `one${i}` }], ["text", [40, 30 + i * 50, 100, 20], { x }]]])]);
  assert.deepEqual(between(menu("square"), menu("frame")).map((line) => line.replace(/^.*?: /, "")), ["Item “Gallery”: icon changed"]);
});

test("round corners at the ends of a stack are the place's, and a thing's own are its own", () => {
  const stack = (...names) => form(...names.map((x, i) => ["box", [20, 60 + i * 50, 300, 50], { b: [1, 1, 1, 1], bc: "grey", r: i ? 0 : 6 }, [["button", [20, 60 + i * 50, 300, 48], { x }]]]));
  const lines = between(stack("Can I pay later?", "Where are you?", "Who is it for?"), stack("Who is it for?", "Where are you?", "Can I pay later?"));
  assert.ok(lines.length > 0 && lines.every((line) => / moved /.test(line)), lines.join("\n"));
  const lone = (r) => form(["box", [20, 60, 300, 50], { b: [1, 1, 1, 1], bc: "grey", r }, [["text", [30, 70, 200, 20], { x: "Can I pay later?" }]]]);
  assert.match(between(lone(0), lone(12)).join(), /corners rounder/);
  // Two cards that changed places, and one of them is square now
  const cards = (...its) => form(...its.map(([x, r], i) => ["box", [20, 60 + i * 80, 300, 70], { b: [1, 1, 1, 1], bc: "grey", r }, [["heading", [30, 70 + i * 80, 200, 20], { x }]]]));
  assert.match(between(cards(["Best sellers", 12], ["Reviews", 12]), cards(["Reviews", 12], ["Best sellers", 0])).join(), /corners squarer/);
});

test("what only follows from another change is not said beside it", () => {
  const grey = { g: "white", b: [1, 1, 1, 1], bc: "grey" };
  // Words that wrap otherwise, with something added
  const wraps = (more) => form(["text", [20, 60, more ? 90 : 200, more ? 40 : 20], { x: "Remember me on this computer", z: 14, d: [0, 0, 0, 0], m: { lines: more ? 2 : 1 } }], ...(more ? [["button", [20, 200, 200, 40], { x: "Continue with a key", g: "blue" }]] : []));
  assert.deepEqual(between(wraps(false), wraps(true)), ["Sign up: Button “Continue with a key” added"]);
  // A picture that fills a box that grew
  const grown = (h, words) => page(["box", [0, 0, 600, h], grey, [["picture", [0, 0, 600, h - 20], { draw: "dots" }], ["heading", [20, 20, 300, 30], { x: "Write to us" }], ["text", [20, 60, 300, 20], { x: "Any day" }], ...(words ? [["text", [20, 100, 300, 20], { x: words }]] : [])]]);
  assert.deepEqual(between(grown(120), grown(160, "We answer in a day")).filter((line) => /Picture/.test(line)), []);
});

test("one change of words in a menu and in the path over the page is one line", () => {
  const site = (x) => page(["nav", [0, 0, 200, 600], {}, [["link", [10, 20, 100, 20], { x: "Home" }], ["link", [10, 60, 150, 20], { x }]]], ["main", [200, 0, 1080, 600], {}, [["box", [220, 20, 400, 24], {}, [["text", [220, 20, 50, 20], { x: "Start" }], ["text", [280, 20, 150, 20], { x }]]], ["heading", [220, 80, 300, 40], { x: "Welcome" }]]]);
  assert.deepEqual(between(site("Account preferences"), site("My account")), ["Page: “Account preferences” → “My account”, in 2 places"]);
});

test("what has no name is told by what is in it, whose it is, or what it was", () => {
  const tools = (on) => form(["field", [20, 60, 200, 30], { l: "Search" }], ...(on ? [["box", [240, 60, 130, 30], {}, [0, 1, 2, 3].map((i) => ["link", [240 + i * 32, 60, 30, 30], {}, [["picture", [245 + i * 32, 65, 20, 20], { draw: `tool${i}` }]]])]] : []));
  assert.deepEqual(between(tools(true), tools(false)), ["Sign up: Box with 4 links removed"]);
  const tags = (icons) => page(["heading", [0, 0, 300, 40], { x: "Tags" }], ...["docs", "news", "help", "blog"].map((x, i) => ["link", [20 + i * 120, 60, 100, 30], { x }, icons ? [["picture", [22 + i * 120, 66, 16, 16], { draw: "hash" }]] : []]));
  assert.deepEqual(between(tags(true), tags(false)), ["Page: 4 links: icon removed"]);
  const tabs = (line) => form(["button", [20, 60, 80, 40], { x: "Latest" }], ["button", [110, 60, 80, 40], { x: "Popular" }], ...(line ? [["box", [20, 98, 80, 2], { g: "blue" }]] : []));
  assert.deepEqual(between(tabs(false), tabs(true)), ["Sign up: Button “Latest”: line added"]);
});

test("a row of links that went from the left to the middle is said, with the words before them gone", () => {
  const social = (x, label) => page(["section", [0, 0, 800, 300], {}, [["heading", [0, 10, 300, 40], { x: "Notes" }], ...(label ? [["text", [0, 100, 120, 24], { x: "Social links:" }]] : []), ...["Mail", "Feed", "Chat"].map((n, i) => ["link", [x + i * 40, 100, 32, 32], { n }, [["picture", [x + 3 + i * 40, 103, 26, 26], { draw: n }]]])]]);
  assert.ok(between(social(130, true), social(344, false)).some((line) => /now in the middle, was at the left/.test(line)));
});

test("a label and its list, and words and their icon, that came or went together are one line", () => {
  const menu = (more) => page(["nav", [0, 0, 200, 700], {}, [["text", [10, 10, 100, 20], { x: "General" }], ...["Home", "Tasks"].map((x, i) => ["item", [0, 40 + i * 40, 200, 36], {}, [["link", [10, 45 + i * 40, 150, 24], { x }]]]),
    ...(more ? [["text", [10, 140, 100, 20], { x: "Other" }], ...["Settings", "Help"].map((x, i) => ["item", [0, 170 + i * 40, 200, 36], {}, [["link", [10, 175 + i * 40, 150, 24], { x }]]])] : [])]]);
  assert.deepEqual(between(menu(true), menu(false)), ["Sidebar: “Other” removed, with items “Settings” and “Help”"]);
  // More of them, some with a list of their own: one line still
  const more = (on) => page(["nav", [0, 0, 200, 700], {}, [["text", [10, 10, 100, 20], { x: "General" }], ["item", [0, 40, 200, 36], {}, [["link", [10, 45, 150, 24], { x: "Home" }]]], ...(on ? [["text", [10, 140, 100, 20], { x: "Other" }], ...["Charts", "Alerts, badges, buttons and pictures", "Help"].map((x, i) => ["item", [0, 170 + i * 40, 200, 36], {}, [["link", [10, 175 + i * 40, 150, 24], { x }]]])] : [])]]);
  const [whole, ...others] = between(more(false), more(true));
  assert.ok(!others.length && ["Other", "Charts", "Alerts, badges", "Help"].every((x) => whole.includes(`“${x}`)), [whole, ...others].join("\n"));
  const plan = (rows) => form(...rows.flatMap((x, i) => [["text", [20, 60 + i * 30, 200, 20], { x }], ["picture", [240, 60 + i * 30, 16, 16], { draw: `tick${x}` }]]));
  assert.deepEqual(between(plan(["Two users", "Ten projects", "One backup"]), plan(["Two users", "Ten projects"])), ["Sign up: “One backup” removed, with an icon"]);
});

test("one of a row that went, or came, is not another number to a row", () => {
  const cards = (first) => page(...[first, ["Stock", "Staff"]].flatMap((names, row) => names.map((x, i) => ["box", [i * 300, 60 + row * 140, 280, 120], { g: "white", b: [1, 1, 1, 1], bc: "grey" }, [["heading", [i * 300 + 10, 70 + row * 140, 100, 30], { x }]]])));
  assert.deepEqual(between(cards(["Orders", "Visits", "Sales", "Refunds"]), cards(["Orders", "Visits", "Sales"])), ["Page: Box “Refunds” removed"]);
});

test("icons that went with their words are not said to have changed", () => {
  const row = (...its) => form(...its.flatMap(([x, draw], i) => [["picture", [20 + i * 120, 60, 16, 16], { draw }], ["text", [40 + i * 120, 60, 80, 20], { x }]]));
  const lines = between(row(["Views", "eye"], ["Shares", "arrow"], ["Notes", "pen"]), row(["Shares", "arrow"], ["Views", "eye"], ["Notes", "pen"]));
  assert.ok(lines.length && lines.every((line) => /moved/.test(line)), lines.join("\n"));
});

test("a change of its own is said beside others, however the page grew for them", () => {
  const site = (big, gap) => page(["heading", [0, 0, 400, big ? 60 : 40], { x: "Orders", z: big ? 48 : 32 }], ["box", [0, 100 + (big ? 20 : 0), 600, 200], { g: "white", b: [1, 1, 1, 1], bc: "grey" }, [["heading", [10, 110 + (big ? 20 : 0), 200, 30], { x: "This week" }], ["text", [10, 150 + (big ? 20 : 0) + gap, 200, 20], { x: "Nothing late" }], ["text", [10, 180 + (big ? 20 : 0) + gap, 200, 20], { x: "Two returned" }]]]);
  const lines = between(site(false, 0), site(true, 24));
  assert.ok(lines.some((line) => /Title “Orders”: larger|Title larger/.test(line)) && lines.some((line) => /“Nothing late”.*(?:more space above|moved)/.test(line)), lines.join("\n"));
  assert.ok(!lines.some((line) => /Taller|What is in it/.test(line)), lines.join("\n"));
});

test("other room over one thing is said, with something else gone elsewhere on the page", () => {
  const site = (gap, all) => page(["heading", [0, 0, 400, 40], { x: "Apps" }], ["text", [0, 50 + gap, 400, 20], { x: "All that can be connected" }], ["list", [0, 100 + gap, 900, 100], {}, ["Mail", "Chat", "Docs"].slice(0, all ? 3 : 2).map((x, i) => ["item", [i * 300, 100 + gap, 280, 100], { g: "white", b: [1, 1, 1, 1], bc: "grey" }, [["heading", [i * 300 + 10, 110 + gap, 200, 30], { x }]]])]);
  const lines = between(site(0, true), site(40, false));
  assert.ok(lines.some((line) => /“All that can be connected”: more space above/.test(line)) && lines.some((line) => /“Docs” removed/.test(line)) && lines.length === 2, lines.join("\n"));
});

test("a few things of other kinds that stood together and went together are one line, a tab's own line not", () => {
  const bills = (days) => form(...days.flatMap((x, i) => [["text", [20, 60 + i * 40, 120, 20], { x }], ["button", [260, 56 + i * 40, 100, 28], { x: `Download ${i + 1}` }]]));
  assert.deepEqual(between(bills(["1 May", "1 June", "1 July"]), bills(["1 May", "1 June"])), ["Sign up: “1 July” removed, with button “Download 3”"]);
  const tabs = (more) => form(["button", [20, 60, 80, 40], { x: "Latest" }], ...(more ? [["box", [20, 98, 80, 2], { g: "blue" }], ["button", [110, 60, 80, 40], { x: "Popular" }]] : []));
  assert.deepEqual(between(tabs(false), tabs(true)).sort(), ["Sign up: Button “Latest”: line added", "Sign up: Button “Popular” added"]);
});

const framed = { g: "white", b: [1, 1, 1, 1], bc: "grey" };
test("the headline of a page's first section names no other section", () => {
  const site = (title) => page(["box", [0, 0, 1000, 1600], { g: "white" }, [
    ["box", [0, 0, 1000, 600], { i: "url(sky)" }, [["heading", [100, 100, 800, 60], { x: "Ship faster", z: 36 }], ["text", [100, 180, 800, 30], { x: "All of it in one place" }], ["picture", [400, 260, 400, 300], { i: "/hero.png" }]]],
    ["text", [100, 700, 800, 40], { x: title, z: 32 }], ["text", [100, 760, 800, 20], { x: "What you get with it" }]]]);
  assert.deepEqual(between(site("Marvelous features"), site("Everything you need")), ["Page: “Marvelous features” → “Everything you need”"]);
  // The title over what it is of still names it
  const plain = (words) => page(["section", [0, 0, 1000, 600], framed, [["box", [0, 0, 1000, 60], { b: [0, 0, 1, 0], bc: "grey" }, [["heading", [20, 10, 300, 40], { x: "Orders", z: 24 }]]], ["text", [20, 100, 400, 20], { x: words }], ["text", [20, 140, 400, 20], { x: "Paid by card" }]]]);
  assert.deepEqual(between(plain("Three today"), plain("Four today")), ["Orders: “Three today” → “Four today”"]);
});

test("the first row of a list is no title of the list", () => {
  const row = (i, [name, kind], act) => { const y = 100 + i * 140, its = [["picture", [40, y + 10, 140, 90], { i: `/${name}.png` }], ["text", [200, y + 10, 80, 15], { x: kind, z: 12 }], ["text", [200, y + 40, 100, 24], { x: name }], ["button", [700, y + 40, 100, 33], { x: act, g: "green" }]]; return i ? [["box", [20, y, 800, 136], { b: [1, 0, 0, 0], bc: "grey" }, its]] : its; };
  const site = (act) => page(["box", [0, 0, 840, 700], framed, [["text", [20, 20, 400, 30], { x: "Products", z: 20 }], ["button", [500, 20, 200, 30], { x: "Filter" }], ["box", [20, 90, 800, 560], { g: "snow" }, [["Watch", "Accessories"], ["Band", "Fitness"], ["Shirt", "Clothing"]].flatMap((x, i) => row(i, x, act))]]]);
  const lines = between(site("Buy now"), site("Add to cart"));
  assert.ok(lines.includes("Products: “Buy now” → “Add to cart”") && !lines.some((line) => /Accessories/.test(line)), lines.join("\n"));
});

test("a name some code left empty is no name", () => {
  const site = (draw) => page(["box", [0, 0, 400, 200], framed, [["heading", [20, 10, 200, 30], { x: "Reach" }], ["picture", [20, 60, 80, 80], { n: "undefined", draw }], ["text", [120, 60, 100, 20], { x: "Visits" }], ["picture", [20, 150, 80, 80], { n: "undefined", draw: "c" }]]]);
  assert.ok(between(site("a"), site("b")).every((line) => !/undefined/.test(line)) && between(site("a"), site("b")).length === 1);
});

test("a column whose heading was reworded stayed, whatever went beside it", () => {
  const people = (heads, last, cut) => table(heads, PEOPLE.map((x) => [x[0], x[1], ...(cut ? [] : ["Visa"]), last(x)]));
  const lines = between(people(["Name", "Role", "Card", "Activity"], (x) => `Seen in ${x[2]}`), people(["Name", "Role", "Last login"], (x) => `Seen in ${x[2]}`, true));
  assert.ok(lines.some((line) => /“Activity” → “Last login”/.test(line)) && lines.some((line) => /Column “Card” removed/.test(line)), lines.join("\n"));
  assert.ok(!lines.some((line) => /Column “(?:Activity|Last login)”/.test(line)), lines.join("\n"));
});

test("a landmark set in the page's text is what stands in it, and no header or sidebar of the page", () => {
  const site = (...more) => page(["header", [0, 0, 1280, 60], {}, [["link", [20, 20, 60, 20], { x: "Home" }]]], ["main", [200, 80, 800, 900], {}, [...more, ["text", [220, 500, 400, 20], { x: "Three posts so far" }], ["text", [220, 560, 400, 20], { x: "The first of them" }]]]);
  const head = ["header", [200, 80, 800, 80], { b: [0, 0, 1, 0], bc: "grey" }, [["heading", [200, 80, 400, 36], { x: "Blog" }], ["text", [200, 120, 400, 20], { x: "Notes on type" }]]];
  const aside = ["aside", [220, 200, 600, 150], framed, [["heading", [240, 220, 300, 24], { x: "Write for us" }], ["text", [240, 260, 400, 20], { x: "Send a short note" }]]];
  assert.deepEqual(between(site(), site(head)), ["Page: Box “Blog” added"]);
  assert.deepEqual(between(site(), site(aside)), ["Page: Box “Write for us” added"]);
});

test("what stands between two groups that changed places went the way of the first of them", () => {
  const either = (y) => [["box", [20, y, 360, 1], { b: [1, 0, 0, 0], bc: "grey" }], ["text", [180, y - 10, 30, 20], { x: "or", z: 14 }]];
  const keys = (y) => ["Google", "Apple"].map((x, i) => ["button", [20, y + i * 50, 360, 40], { x: `Go on with ${x}`, b: [1, 1, 1, 1] }]);
  const fill = (y) => ["form", [20, y, 360, 200], {}, [["field", [20, y + 20, 360, 40], { n: "Email" }], ["button", [20, y + 100, 360, 40], { x: "Sign in", g: "blue" }]]];
  const site = (...its) => page(["box", [0, 0, 400, 460], framed, [["heading", [20, 10, 300, 30], { x: "Welcome" }], ...its]]);
  const lines = between(site(fill(60), ...either(290), ...keys(320)), site(...keys(60), ...either(180), fill(210)));
  assert.ok(lines.some((line) => /Go on with Google/.test(line) && /moved up/.test(line)) || lines.some((line) => /moved down/.test(line) && /Email|Form|Sign in/.test(line)), lines.join("\n"));
  assert.ok(!lines.some((line) => /(?:“or”|Line).*moved down/.test(line)), lines.join("\n"));
});

test("an icon in its button's new colour, or its tile's, is one line with it", () => {
  const press = (tone, x) => form(["button", [20, 100, 160, 40], { x, g: tone, c: tone }, [["picture", [30, 110, 16, 16], { draw: "plus", c: tone }]]]);
  assert.deepEqual(between(press("grey", "New"), press("green", "Add one")), ["Sign up: “New” → “Add one”; colour changed"]);
  const tile = (tone, size) => form(["box", [20, 100, 48, 48], { g: tone }, [["picture", [34, 114, size, size], { draw: "star", c: tone }]]], ["text", [90, 100, 200, 20], { x: "Clean code" }]);
  const lines = between(tile("gold", 20), tile("lime", 28));
  assert.ok(lines.length === 1 && /larger, 20 → 28 px wide; colour changed/.test(lines[0]), lines.join("\n"));
});

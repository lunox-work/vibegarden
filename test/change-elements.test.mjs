// What is taken of a page as its parts: what a person sees, and no wrapper
// (src/change-elements.mjs)
import assert from "node:assert/strict";
import { test } from "node:test";
import { launchBrowser } from "../src/browser.mjs";
import { areasOf, pixelsBoth, shotOf } from "../src/change-capture.mjs";
import { partsIn } from "../src/change-elements.mjs";
import { changesBetween, movesBetween } from "../src/change-match.mjs";

const browser = await launchBrowser();
test.after(() => browser.close());
async function partsOf(html) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.setContent(`<style>body{margin:0;font:16px Arial}.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0)}.card{border:1px solid #ccc;padding:8px}</style>${html}`);
  const parts = await page.evaluate(`(${partsIn})(${JSON.stringify({ width: 1280, tallest: 4000 })})`);
  await page.close();
  return parts;
}
// As an outline: kind, its words or label, what is in it
function outline({ parts }) {
  const of = (at) => parts.flatMap((part, i) => (part.p === at && !part.v ? [[`${part.k}${part.x ? ` ${part.x}` : ""}${part.n ? ` (${part.n})` : ""}`, ...of(i)]] : []));
  return of(0);
}

test("the parts are what a person sees: words, controls, pictures, boxes with a look, landmarks", async () => {
  assert.deepEqual(outline(await partsOf(`
    <nav aria-label="Main"><div><div><a href="/"><svg width="16" height="16"></svg><span>Home</span></a></div></div></nav>
    <main><div class="wrap">
      <h1>Plans <em>for teams</em></h1>
      <p>Pay by the <b>month</b>, or <a href="/y">by the year</a>.</p>
      <div class="card"><label>Seats <input value="3"></label><select><option>Monthly<option selected>Yearly</select><button>Buy</button></div>
      <p hidden>Not shown</p><p style="opacity:0">Nor this</p><p style="visibility:hidden">Nor that</p><span class="sr">For a screen reader</span>
      <div style="height:20px;overflow:hidden"><p style="margin:0;height:20px">First line</p><p>Cut off</p></div>
      <input type="password" value="secret"><input type="hidden" value="token"><img alt="A shop" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" width="40" height="30">
    </div></main>`)), [
    ["nav (Main)", ["link Home", ["picture"]]],
    ["main", ["heading Plans for teams"], ["text Pay by the month, or ….", ["link by the year"]], ["box", ["text Seats", ["field 3"]], ["field Yearly"], ["button Buy"]], ["text First line"], ["field"], ["picture (A shop)"]],
  ]);
});

test("what something solid lies over is marked as not seen, and what is only partly or thinly covered is", async () => {
  const under = (over) => `<div style="position:relative;height:40px"><button style="position:absolute;left:0;top:0;width:80px;height:30px">Under</button>${over}</div>`;
  const over = (style) => `<div style="position:absolute;left:0;top:0;height:30px;${style}"></div>`;
  const has = async (html) => (await partsOf(html)).parts.some((part) => part.x === "Under" && !part.v);
  assert.equal(await has(under(over("width:80px;background:#fff"))), false);
  assert.equal(await has(under(over("width:40px;background:#fff"))), true, "half of it shows");
  assert.equal(await has(under(over("width:80px;background:rgba(0,0,0,.5)"))), true, "seen through");
  assert.equal(await has(under(over("width:80px;background:#fff;opacity:.5"))), true, "seen through");
  assert.equal(await has(under(over("width:80px"))), true, "nothing drawn over it");
  assert.equal(await has(`<div style="height:1200px"></div>${under(over("width:80px;background:#fff"))}`), true, "below the window: can't be told");
});

test("of two of the same laid over each other the one in front is taken, whole though what it stands in cuts", async () => {
  const side = '<aside style="position:fixed;left:0;top:0;width:200px;height:400px;background:#fff"><a href="/">Home</a><button>Fold</button></aside>';
  const once = [["aside", ["link Home"], ["button Fold"]]], main = (inner) => `<main style="margin-left:200px;height:400px;overflow:hidden"><h1>Plans</h1>${inner}</main>`;
  const both = outline(await partsOf(side + main(side)));
  assert.deepEqual(both, [["main", ["heading Plans"], ...once]]);
  assert.deepEqual(outline(await partsOf(side + main(""))), [...once, ["main", ["heading Plans"]]]);
});

test("what only sits lower, or in one more wrapper, hasn't changed", async () => {
  const body = '<section><h2>Plans</h2><p>Nine a month</p><button>Buy</button></section>';
  const [before, wrapped, lower] = await Promise.all([body, `<div><div>${body}</div></div>`, `<header><p>Sale until Friday</p></header>${body}`].map(partsOf));
  assert.deepEqual(changesBetween(before, wrapped), []);
  assert.deepEqual(changesBetween(before, lower).map((g) => [g.name, g.lines.map((l) => l.text)]), [["Page", ["Header added"]]]);
});

test("a field keeps the words of its own label, and nothing of what is set in it", async () => {
  const { parts } = await partsOf(`
    <form>
      <label for="name">Full name *</label><input id="name" value="Ada">
      <label>Plan <select><option>Monthly<option selected>Yearly</select></label>
      <input aria-label="Search">
      <input placeholder="Email">
    </form>`);
  assert.deepEqual(parts.filter((p) => p.k === "field").map(({ x, n, l }) => ({ x, n, l })), [
    { x: "Ada", n: undefined, l: "Full name *" },
    { x: "Yearly", n: undefined, l: "Plan" },
    { x: undefined, n: "Search", l: undefined },
    { x: "Email", n: undefined, l: undefined },
  ]);
});

test("what only CSS draws and words styled in their line are taken, and say why a page looks different", async () => {
  const side = async (css, words = "Acme") => {
    const html = `<style>body{margin:0;font:16px Arial}.card{position:relative;width:300px;height:200px;border:1px solid #ccc}${css}</style><div class="card"><h2>Plans</h2><p><span class="mark">${words}</span>board</p></div>`;
    return { parts: await partsOf(html), shot: await shotOf(browser, html) };
  };
  const plain = await side("");
  const said = async (css) => { const now = await side(css), pixels = pixelsBoth(plain.shot, now.shot); return changesBetween(plain.parts, now.parts, { pixels, areas: areasOf(pixels) }).flatMap((g) => g.lines.map((l) => `${g.name}: ${l.text}`)); };
  assert.deepEqual(await said(".card::after{content:'';position:absolute;right:10px;bottom:10px;width:40px;height:40px;background:teal}"), ["Plans: Painted shape added"]);
  // Of an element that is no part of its own
  assert.deepEqual(await said("p::after{content:'New';color:red;margin-left:80px}"), ["Plans: “Acmeboard”: painted “New” added"]);
  assert.deepEqual(await said(".mark{font-style:italic;color:goldenrod}"), ["Plans: “Acmeboard”: “Acme” colour changed, now italic"]);
  assert.deepEqual(await said(".card::after{content:none}"), []);
});

test("what a person would call it: more space, fewer in a row, a column gone, a hint in another colour", async () => {
  const side = async (body) => { const html = `<style>body{margin:0;font:16px Arial}</style>${body}`; return { parts: await partsOf(html), shot: await shotOf(browser, html) }; };
  const said = async (before, after) => { const [a, b] = [await side(before), await side(after)], pixels = pixelsBoth(a.shot, b.shot); return changesBetween(a.parts, b.parts, { pixels, areas: areasOf(pixels) }).flatMap((g) => g.lines.map((l) => `${g.name}: ${l.text}`)); };
  const cards = (across, more = "") => `<section><h2>Plans</h2><div style="display:grid;grid-template-columns:repeat(${across},1fr);gap:16px">${["Small", "Middle", "Large", "Huge"].map((name) => `<div style="border:1px solid #999;padding:16px"><h3>${name}</h3><p>For a team</p></div>`).join("")}</div>${more}</section>`;
  assert.deepEqual(await said(cards(4), cards(2)), ["Plans: Boxes now 2 in a row, was 4"]);
  const table = (names) => `<table>${["Name", "Date", "Owner"].filter((n) => names.includes(n)).length ? `<tr>${names.map((n) => `<th style="width:200px;text-align:left">${n}</th>`).join("")}</tr>${[1, 2, 3].map((row) => `<tr>${names.map((n) => `<td>${n} ${row}</td>`).join("")}</tr>`).join("")}` : ""}</table>`;
  assert.deepEqual(await said(table(["Name", "Date", "Owner"]), table(["Name", "Owner"])), ["Table: Column “Date” removed"]);
  const field = (colour) => `<style>input::placeholder{color:${colour}}</style><form><input placeholder="Your email" style="padding:8px"></form>`;
  assert.deepEqual(await said(field("#9ca3af"), field("#4b5563")), ["Page: Field colour changed"]);
  // Another way to write the same page
  assert.deepEqual(await said("<section><ul style='list-style:none;margin:0;padding:0'><li>One</li><li>Two</li></ul></section>", "<section><div><div>One</div><div>Two</div></div></section>"), []);
});

// Its own words for each, found silent, missed or told in ten lines by probes
// on 25 December 2026
test("one cause is one line, and what is put round or beside something says so", async () => {
  const side = async (body) => { const html = `<style>body{margin:0;font:16px Arial}.card{border:1px solid #ccc;padding:16px;background:#fff}td{border-bottom:1px solid #ddd;padding:8px}.sw{width:36px;height:20px;border:0;border-radius:99px}</style>${body}`; return { parts: await partsOf(html), shot: await shotOf(browser, html) }; };
  const said = async (before, after) => { const [a, b] = [await side(before), await side(after)], pixels = pixelsBoth(a.shot, b.shot); return changesBetween(a.parts, b.parts, { pixels, areas: areasOf(pixels) }).flatMap((g) => g.lines.map((l) => `${g.name}: ${l.text}`)); };
  const found = [], wanted = [], add = (lines, want) => { found.push(lines); wanted.push(want); };
  const cards = (css, more = "") => `<main style="padding:24px"><div style="display:grid;grid-template-columns:repeat(3,1fr);gap:16px">${["Visitors", "Revenue", "Orders"].map((name) => `<div class="card" style="${css}"><h3>${name}</h3><p>Up from last week</p><button>Open</button>${more}</div>`).join("")}</div></main>`;
  add(await said(cards(""), cards("padding:28px")), ["Page: Box “Visitors” and 2 more: more space inside"]);
  add(await said(cards(""), cards("").replaceAll("Open", "See all")), ["Page: “Open” → “See all”, in 3 places"]);
  add(await said(cards(""), cards("background:#f9fafb")), ["Page: Box “Visitors” and 2 more: colour changed"]);
  add(await said(cards(""), cards("").replace("padding:24px", "padding:24px;max-width:1000px")), ["Page: Narrower, 1280 → 1048 px"]);
  const top = (h) => `<header style="height:${h}px;display:flex;align-items:center;background:#eef"><b>Acme</b></header><main><p>One</p><p>Two</p></main>`;
  add(await said(top(56), top(80)), ["Page: Header taller, 56 → 80 px"]);
  const para = (x) => `<div class="card"><h2>Plan</h2><p>Read the ${x} before you pay.</p></div>`;
  add(await said(para("full terms"), para('<a href="/t">full terms</a>')), ["Plan: “full terms” now a link"]);
  const row = (x) => `<div class="card"><h2>Plan</h2><div style="${x}">Email me</div><p>Never more than one a week</p></div>`;
  add(await said(row("padding-bottom:1px"), row("border-bottom:1px solid #999")), ["Plan: “Email me”: border added"]);
  const people = (cell, head = "") => `<table><tr>${head}<th>Name</th><th>Role</th></tr>${["Ana", "Ben", "Cy"].map((name) => `<tr>${cell(name)}<td>${name}</td><td>Viewer</td></tr>`).join("")}</table>`;
  add(await said(people(() => ""), people(() => '<td><input type="checkbox"></td>', "<th></th>")), ["Table: Column of fields added"]);
  const form = (more) => `<form>${["Name", ...more, "Email"].map((x) => `<div style="margin:8px"><div>${x}</div><input style="padding:8px"></div>`).join("")}</form>`;
  add(await said(form([]), form(["Company"])), ["Form: Field “Company” added"]);
  const alerts = (on) => `<div class="card"><h2>Alerts</h2><div style="display:flex;justify-content:space-between"><span>Push</span><button class="sw" role="switch" aria-checked="${on}" style="background:${on ? "#111" : "#ccc"}"></button></div></div>`;
  add(await said(alerts(false), alerts(true)), ["Alerts: Field: now on"]);
  const list = (css) => `<h2>Why</h2><ul style="${css}"><li>Fast answers</li><li>Clear prices</li></ul>`;
  add(await said(list("list-style:none"), list("")), ["Page: Item “Fast answers” and 1 more: bullets added"]);
  assert.deepEqual(found, wanted);
});

// More of the same, from another round of probes the same day
test("a change beside another is still said, and what only moved along says nothing", async () => {
  const side = async (body) => { const html = `<style>body{margin:0;font:16px Arial}.card{border:1px solid #ccc;padding:16px;background:#fff}th,td{border-bottom:1px solid #ddd;padding:12px;text-align:left}p,h2,h3{margin:0}</style>${body}`; return { parts: await partsOf(html), shot: await shotOf(browser, html) }; };
  const said = async (before, after) => { const [a, b] = [await side(before), await side(after)], pixels = pixelsBoth(a.shot, b.shot); return changesBetween(a.parts, b.parts, { pixels, areas: areasOf(pixels) }).flatMap((g) => g.lines.map((l) => `${g.name}: ${l.text}`)); };
  const found = [], wanted = [], add = (lines, want) => { found.push(lines); wanted.push(want); };
  // A card with a shadow goes down whole
  const shaded = (more) => `<main style="padding:24px">${more}<div style="padding:24px;box-shadow:0 4px 12px rgba(0,0,0,.2)"><h3>Plan</h3><p>Free</p></div></main>`;
  add(await said(shaded(""), shaded("<p>New note</p>")), ["Page: “New note” added"]);
  // A header's line is its own, and none of what is under it
  const top = (colour) => `<header style="height:56px;border-bottom:1px solid ${colour}"><b>Acme</b></header><main><p>One</p></main>`;
  add(await said(top("#e5e7eb"), top("#6b7280")), ["Page: Header border colour changed"]);
  // A sidebar's width hides nothing else, and it is as tall as its page
  const app = (aside, header, more = "") => `<div style="display:flex;min-height:100vh"><aside style="width:${aside}px;background:#eef">Menu</aside><main style="flex:1"><header style="height:${header}px;background:#fee"><b>Acme</b></header><h2 style="${more}">Plans</h2><p>For a team</p></main></div>`;
  add(await said(app(200, 60), app(260, 80)), ["Page: Sidebar wider, 200 → 260 px", "Page: Header taller, 60 → 80 px"]);
  // Rows of a table
  const names = ["Ana", "Ben", "Cy"], table = (cell, css = "") => `<style>td{${css}}</style><table style="width:600px"><tr><th>Name</th><th>Role</th></tr>${names.map((name) => `<tr>${cell(name)}<td>Viewer</td></tr>`).join("")}</table>`;
  const plain = (name) => `<td>${name}</td>`;
  add(await said(table(plain), table(plain, "padding:4px 12px")), ["Table: Rows shorter, 43 → 27 px"]);
  add(await said(table(plain), `<table style="width:600px"><tr><th>Name</th><th>Role</th></tr><tr><td colspan="2">Nobody yet</td></tr></table>`), ["Table: Row “Ana Viewer” removed", "Table: Row “Ben Viewer” removed", "Table: Row “Cy Viewer” removed", "Table: Row “Nobody yet” added"]);
  add(await said(table(plain), table((name) => `<td><a href="/${name}">${name}</a></td>`)), ["Table: Link “Ana” and 2 more: now a link; underlined; colour changed"]);
  // Put round, numbered, chosen, and edited twice
  const plans = "<h2>Plans</h2><p>Pick one that fits</p><div class=\"card\"><h3>Free</h3><p>For one person</p></div>";
  add(await said(`<main style="padding:24px">${plans}</main>`, `<main style="padding:24px"><div class="card">${plans}</div></main>`), ["Page: Box added round “Plans”"]);
  const steps = (tag) => `<${tag} style="${tag === "ul" ? "list-style:none" : ""}"><li>Sign up</li><li>Pay</li></${tag}>`;
  add(await said(steps("ul"), steps("ol")), ["Page: Item “Sign up” and 1 more: numbers added"]);
  const tabs = (on) => `<div role="tablist">${["Account", "Password"].map((name) => `<button role="tab" aria-selected="${name === on}" style="background:${name === on ? "#fff" : "#ddd"};border:0;padding:8px">${name}</button>`).join("")}</div>`;
  add(await said(tabs("Account"), tabs("Password")), ["Page: Button “Account”: no longer chosen", "Page: Button “Password”: now chosen"]);
  const words = (n, end) => `<p style="width:600px">Today ${n} hundred shops use Acme to plan their week, pay their people and answer their customers within ${end}.</p>`;
  add(await said(words("four", "an hour"), words("six", "a day")), ["Page: “Today four hundred…” → “Today six hundred…” and “…within an hour.” → “…within a day.”"]);
  assert.deepEqual(found, wanted);
});

test("each part that is on both pages says where it was and is, and which of them it stands in", async () => {
  const page = (left, more = "") => `<main style="position:absolute;left:${left}px;top:0;width:600px"><h1>Plans</h1><p>Pay by the month</p>${more}</main>`;
  const [before, after] = [await partsOf(page(100)), await partsOf(page(300, "<button>Buy</button>"))], moves = movesBetween(before, after);
  assert.deepEqual(moves.map(({ from, to, p }) => [to[0] - from[0], p]), [[200, -1], [200, 0], [200, 0]], "the button, on one alone, isn't there");
});

test("a cell's column, what a scrolling box cuts or hides, and what a control is for a person", async () => {
  const { parts } = await partsOf(`<div style="width:300px;overflow-x:auto"><table style="width:600px;border-spacing:0"><tr><th style="width:200px">Name</th><th style="width:150px">Role</th><th style="width:250px">City</th></tr><tr><td>Ann</td><td><button>Admin</button></td><td><button>Oslo</button></td></tr></table></div>
    <button><svg width="16" height="16"><rect width="16" height="16"/></svg><span class="sr">Open menu</span></button>
    <button role="checkbox" aria-checked="false" style="width:16px;height:16px" aria-label="Keep me in"></button>
    <div style="height:0;overflow:hidden"><p>Folded away</p></div>`);
  const of = (words) => parts.find((x) => x.x === words || x.n === words);
  assert.deepEqual(["Name", "Role", "Ann", "Admin", "Oslo"].map((x) => of(x)?.c), [0, 1, 0, 1, 2]);
  assert.equal(of("Oslo").v, 2, "scrolled out, there all the same");
  assert.equal(of("Ann").v, undefined);
  assert.equal(of("Open menu").x, undefined, "said to a reader alone");
  assert.equal(of("Keep me in").k, "field");
  assert.equal(of("Folded away"), undefined, "what is folded isn't there");
  // What the page's own top cuts off keeps its size, or is out of view
  const { parts: high } = await partsOf('<div style="position:absolute;top:-30px;left:20px"><button style="height:40px">Half in</button></div><div style="position:absolute;top:-60px;left:20px"><p>Over the top</p></div><p>Here</p>');
  assert.deepEqual(high.find((x) => x.x === "Half in")?.w?.[1], 40);
  assert.equal(high.find((x) => x.x === "Over the top")?.v, 2);
  // What is laid behind the page for its looks is marked: nobody reads or clicks it
  const { parts: laid } = await partsOf('<div aria-hidden="true" style="position:absolute;pointer-events:none"><svg aria-label="Glow" width="90" height="90"><rect width="90" height="90"/></svg></div><svg role="img" aria-label="Chart" width="90" height="90"><rect width="90" height="90"/></svg>');
  assert.deepEqual(laid.filter((x) => x.k === "picture").map((x) => x.bg), [1, undefined]);
  // A field drawn by what stands round it is one, and says no words nobody sees; a stand-in for a reader isn't
  const { parts: clearly } = await partsOf('<label>Email<input style="opacity:0;width:200px;height:30px" placeholder="you@acme.io"></label><input type="checkbox" aria-hidden="true" style="opacity:0;width:20px;height:20px">');
  assert.deepEqual(clearly.filter((x) => x.k === "field").map(({ x, l }) => [x, l]), [[undefined, "Email"]]);
  // An icon cut out of its colour is a drawing in that colour, and another file is another drawing
  const icon = (file, ink) => `<i style="display:block;width:24px;height:24px;background-color:${ink};-webkit-mask-image:url(/icons/${file}.svg);mask-image:url(/icons/${file}.svg)"></i>`;
  const cut = await partsOf(icon("a", "red") + icon("a", "blue") + icon("b", "red")), [red, blue, other] = cut.parts.filter((x) => x.k === "picture");
  assert.ok(red.d === blue.d && red.d !== other.d);
  assert.deepEqual([red, blue].map((x) => [cut.styles[x.s].c, cut.styles[x.s].g]), [["rgb(255, 0, 0)", ""], ["rgb(0, 0, 255)", ""]]);
  // A sidebar as tall as the window that a script scrolls: what is past its foot is there
  const { parts: tall } = await partsOf('<aside style="position:fixed;top:0;left:0;width:200px;height:100vh;overflow:hidden"><div style="height:2000px"></div><a href="/x">Settings</a></aside>');
  assert.equal(tall.find((x) => x.x === "Settings")?.v, 2);
  // A row to click is a row of its table, each cell with its own words
  const { parts: clicked } = await partsOf('<table><tr><th>Name</th><th>City</th></tr><tr role="button" tabindex="0" aria-label="Open order"><td>Ann</td><td>Oslo</td></tr></table>');
  assert.equal(clicked.filter((x) => x.k === "row").length, 2);
  assert.deepEqual(["Ann", "Oslo"].map((x) => clicked.find((y) => y.x === x)?.c), [0, 1]);
  // A button laid over a box that cuts what is in it, from a place further out, is whole
  const over = (at) => `<div ${at}><div style="overflow:auto;height:50px"><p>Code</p><button style="position:absolute;top:32px;right:10px;width:80px;height:34px">Copy</button></div></div>`;
  const copy = async (at) => (await partsOf(over(at))).parts.find((x) => x.x === "Copy").b[3];
  assert.equal(await copy('style="position:relative;width:400px"'), 34);
  assert.equal(await copy('style="position:relative;width:400px;height:50px;overflow:hidden"'), 18, "cut by the one it is laid in");
});

test("an icon written as a word in a font that draws it is a picture, and no words of what it stands in", async () => {
  // As wide as one letter, as such a font sets it
  const FIT = "<script>for (const i of document.querySelectorAll('i')) { const r = document.createRange(); r.selectNodeContents(i); i.style.letterSpacing = `${(24 - r.getBoundingClientRect().width) / i.textContent.length}px`; }</script>";
  const icon = (word) => `<i style="font:normal 24px Symbols, serif">${word}</i>`;
  const nav = (word) => partsOf(`<nav><a href="/users">${icon(word)} Users</a><p>Press ${icon("home")} to go back</p></nav>${FIT}`);
  const { parts } = await nav("group");
  assert.deepEqual(parts.filter((x) => x.x).map((x) => [x.k, x.x]), [["link", "Users"], ["text", "Press to go back"]]);
  assert.equal(parts.filter((x) => x.k === "picture" && x.d).length, 2);
  assert.deepEqual(changesBetween(await nav("group"), await nav("face")).flatMap((g) => g.lines.map((l) => l.text)), ["Link “Users”: icon changed"]);
  // A word in another font is a word
  assert.ok((await partsOf('<p>Run <code style="font:14px monospace">install</code> first</p>')).parts.some((x) => x.x === "Run install first"));
});

test("the key of a missing translation is no name, and a switch with none takes the words beside it", async () => {
  const { parts } = await partsOf('<div><span>Compact mode</span><div><div><label><input type="checkbox" role="switch" aria-label="$t:switch"></label></div></div></div><p><button aria-label="form.actions.close">x</button><button aria-label="Close: all">y</button></p>');
  assert.equal(parts.find((x) => x.k === "field").n, "Compact mode");
  assert.deepEqual(parts.filter((x) => x.k === "button").map((x) => x.n), [undefined, "Close: all"]);
});

test("an icon a font draws by CSS is a picture, told by what it is in, and one that is left without a font's letter isn't", async () => {
  const icon = (code) => `<i class="pi" style="--c:'\\${code}'"></i>`;
  const site = (cart, tile) => partsOf(`<style>.pi{font:normal 20px Symbols,serif}.pi::before{content:var(--c)}.dot::before{content:"";display:inline-block;width:8px;height:8px;background:red}</style>
    <button>${icon(cart)} Add to cart</button><div class="card"><div class="card" style="width:40px;height:40px;background:${tile}">${icon(cart)}</div><h3>Clean code</h3><p>Easy to read<span class="dot"></span></p></div>`);
  const { parts } = await site("e980", "gold");
  assert.equal(parts.filter((x) => x.k === "picture" && x.d).length, 2);
  assert.ok(parts.every((x) => !(x.e ?? []).some((shape) => shape.x)));
  const lines = changesBetween(await site("e980", "gold"), await site("e9f3", "lime")).flatMap((g) => g.lines.map((l) => l.text));
  assert.ok(lines.some((line) => /Button “Add to cart”: icon changed/.test(line)) && lines.some((line) => /^Icon.*changed|“Clean code”.*icon changed|icon changed.*Clean code/i.test(line)) && lines.some((line) => /colour changed/.test(line)), lines.join("\n"));
});

test("words left straight in a drawing are nobody's: a browser draws none", async () => {
  const { parts } = await partsOf('<div class="card"><svg width="40" height="40">undefined<path d="M0 0h9v9z"/></svg></div><a href="/x"><svg width="20" height="20">undefined<path d="M0 0h9v9z"/></svg> Users</a>');
  assert.deepEqual(parts.filter((x) => x.x || x.n).map((x) => [x.k, x.x ?? x.n]), [["link", "Users"]]);
});

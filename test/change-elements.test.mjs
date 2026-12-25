// What is taken of a page as its parts: what a person sees, and no wrapper
// (src/change-elements.mjs)
import assert from "node:assert/strict";
import { test } from "node:test";
import { launchBrowser } from "../src/browser.mjs";
import { areasOf, pixelsBoth, shotOf } from "../src/change-capture.mjs";
import { partsIn } from "../src/change-elements.mjs";
import { changesBetween } from "../src/change-match.mjs";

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

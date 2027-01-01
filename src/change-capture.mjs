// One page of one version of the app, opened in a guarded browser and what it
// showed frozen into HTML that runs nothing; and where two such pages differ.
// The same page gives the same HTML each time: a fixed clock, a seeded
// random, no timer longer than a page takes to settle.
// Specs: docs/specs/2026-12-15-changed-page-comparison-design.md,
// docs/architecture.md (Decisions: a historical page should repeat)
import { createHash } from "node:crypto";
import { appPath, goSlashed, inPage, pageHref } from "./app-base.mjs";
import { contextOptions } from "./browser.mjs";
import { takeTab } from "./ready-tab.mjs";
import { play } from "./change-replay.mjs";
import { guardWrites, isRenewal, maySave, readMatcher } from "./guard.mjs";
import { isTracker } from "./change-outside.mjs";
import { partsIn } from "./change-elements.mjs";
import { differingAreas } from "./change-regions.mjs";
import { pixelsOf } from "./change-shot.mjs";
import { assetName, digest } from "./change-store.mjs";
import { readVersion, wayNamed } from "./change-demo.mjs";
import { moveInside, openDemo, refusalsTo } from "./demo/open.mjs";
import { sameUnderLocale } from "./locale.mjs";
import { inItsPlace, look, snapshot, stillWaiting, STOPPED, stoppedAt } from "./screen.mjs";
import { SIGNIN_HOST, SIGNIN_PATH } from "./signin-words.mjs";
import { NO_ROW } from "./work-log.mjs";

// A recording of the page's data requests for a bench to put in place of the
// network (scripts/net-tape.mjs): { open({ address, origin }) → a handler for
// each of its data requests, or null, with a close({ partial }) } . Never set
// in the garden
export const net = { tape: null };
// The waits before a copy, for a bench to try shorter ones (scripts/bench-compare.mjs
// --waits). still: how long the page must not change; idle: null for the
// browser's own "network idle" (500 ms), else how long nothing may be in flight;
// quiet: how long the network has at first; load: how long a page may take to load once its server has answered; first:
// how much longer one with nothing to show yet has for what it asked; bars:
// take out a bar fixed along the top of the page before it is copied.
// Never set in the garden
export const waits = { still: 300, idle: null, bars: false, quiet: 4000, load: 12000, first: 20000 };

export const viewport = { width: 1280, height: 800 };
// A page is compared and shown from its top to its end, or to here
const TALLEST = 12000;
// How long a page may take to answer, and then to load. Next builds one when it
// is first asked for, several at once one after another
const ANSWER_MS = 40_000, LOAD_MS = 12_000;
// And what the app then asks that server for, which is built the same way
const DATA_MS = 12_000;
const csp = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; media-src data:; form-action 'none'; base-uri 'none'";

// A side whose requests for data failed (an error from its server, or no
// answer at all) shows an error or an empty state where the change may be:
// it isn't kept, and is tried again (known issue: a page that can't show its
// data compares as it stood)
// And one whose app never began in the browser: its server's words alone
export const NOT_BEGUN = "This version’s page didn’t finish starting, so it isn’t compared as it stood.";
export const NO_DATA = "This version couldn’t load this page’s data, so it isn’t compared as it stood.";
// Why a side didn't open. signin: signing in may open it; retry: it may open
// on another try; broke: its dev server said it couldn't build something
const BROKE = "This version showed an error from the dev server.";
const stop = (reason, why = {}) => Object.assign(new Error(reason), { why });
// A file of the packages, from the folder they happen to stand in
const PACKAGES = /(https?:\/\/[^\s"'()<>/]+)\/@fs\/[^\s"'()<>]*?\/node_modules\//g;

// One file by one name, however its address was spelled: a space in it is
// "%20" to the browser and may be a space where the page names it
function sameFile(address) {
  try {
    const url = new URL(address);
    return `${url.origin}${decodeURIComponent(url.pathname)}${url.search}`;
  } catch { return address; }
}
const fromHtml = (text) => text.replaceAll("&quot;", '"').replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");

// The page watched from its start: when its document last changed, and when
// it last asked for a frame. What moves without end (a pulsing shape drawn by
// a script) is no change: those elements, with the properties that keep
// changing, are remembered for the freeze, which lays them at rest
const ENDLESS = 1500, DRAWING = 600;
function watched(ENDLESS) {
  const moving = new Map(), endless = (window.__vibegardenEndless = new Map()), seen = (window.__vibegardenSeen = { changed: performance.now(), frame: -Infinity });
  // What a web component shows is in a tree of its own, closed to the page's
  // where it says so: each is remembered as it is made. Not a dev tool's (Next's
  // badge, Vite's error, Astro's toolbar, the garden's bubble), which is none of the page
  const shadows = new WeakMap(), { attachShadow } = Element.prototype;
  const shadowOf = (window.__vibegardenShadow = (e) => (/^(?:nextjs-portal|vite-error-overlay|astro-dev-toolbar|vibegarden-bubble)$/.test(e.localName) ? null : e.shadowRoot ?? shadows.get(e) ?? null));
  // Every element under one, those of the components among them, and the one
  // each stands in as it is drawn
  window.__vibegardenAll = (from) => { const out = []; (function under(root) { for (const e of root.querySelectorAll("*")) { out.push(e); const its = shadowOf(e); if (its) under(its); } })(from); return out; };
  window.__vibegardenUp = (e) => e.assignedSlot ?? e.parentElement ?? e.getRootNode().host ?? null;
  const read = (text) => new Map((text ?? "").split(";").map((d) => [d.slice(0, d.indexOf(":")).trim(), d.slice(d.indexOf(":") + 1).trim()]).filter(([k]) => k));
  const observer = new MutationObserver((records) => {
    const now = performance.now();
    for (const { type, attributeName, target, oldValue } of records) {
      if (type !== "attributes" || attributeName !== "style") { seen.changed = now; continue; }
      let m = moving.get(target);
      if (!m || now - m.last > 250) moving.set(target, m = { first: now, keys: new Set() });
      m.last = now;
      const was = read(oldValue), is = read(target.getAttribute("style"));
      for (const key of new Set([...was.keys(), ...is.keys()])) if (was.get(key) !== is.get(key)) m.keys.add(key);
      if (endless.has(target) || now - m.first >= ENDLESS) endless.set(target, new Set([...(endless.get(target) ?? []), ...m.keys]));
      else seen.changed = now;
    }
  }), watch = (root) => observer.observe(root, { subtree: true, childList: true, attributes: true, attributeOldValue: true, characterData: true });
  watch(document);
  Element.prototype.attachShadow = function (options) {
    const root = attachShadow.call(this, options);
    shadows.set(this, root);
    if (shadowOf(this)) watch(root);
    return root;
  };
  const { requestAnimationFrame: next } = window;
  window.requestAnimationFrame = (fn) => { seen.frame = performance.now(); return next.call(window, fn); };
}
// The document unchanged for a moment, or long enough waited. Watched from
// its start, so a page that stood still while the network went quiet has been
// waited for already. calm: nothing is in flight, so its timers needn't be
// sat through (__vibegardenHurry). One that draws frame after frame may be on
// its way to showing something, and is waited for a little (DRAWING)
const settled = (page, calm) => page.evaluate(([STILL, DRAWING, calm]) => new Promise((done) => {
  const began = performance.now(), seen = window.__vibegardenSeen;
  seen.from ??= began;
  (function look() {
    if (calm) window.__vibegardenHurry();
    const now = performance.now(), drawing = now - seen.frame < 60 && now - seen.from < DRAWING;
    if ((now - seen.changed < STILL || window.__vibegardenDue.size || drawing) && now - began < 6000) setTimeout(look, 25); else done();
  })();
}), [waits.still, DRAWING, calm]).catch(() => {});

// A page its server wrote (TanStack Start's, Next.js's) shows its words and
// stands still before the app's own code has begun in it. What that code does
// first (a window that opens, a sign-in asked for) isn't there yet, and was
// taken for a change where only one side had it. React marks each element as
// it takes it over. A page that loads itself again meanwhile has no body for a
// moment, and is looked at once it has. False where it never did
// It marks the first of them while the rest of the page is still to be taken
// over, which on a slow computer is long enough for the page to look at rest:
// a graph drawn as the app starts was missing on one side. So its root must say
// it is through, and then the parts it takes over one by one (Suspense), for
// a while: one still on its way from the server may never be
const BEGIN_MS = 20_000, PARTS_MS = 5000;
const WRITTEN = /\$_TSR\b|\b__next_f\b|id="__NEXT_DATA__"/;
const started = (parts) => {
  if (!document.body) return false;
  const first = [document, document.documentElement, document.body, ...document.body.querySelectorAll("*")].slice(0, 400), named = (e, start) => Object.keys(e).find((key) => key.startsWith(start));
  if (!first.some((e) => named(e, "__reactFiber$") || named(e, "__reactProps$"))) return false;
  for (const e of first) {
    const key = named(e, "__reactContainer$"), root = key && (e[key]?.stateNode?.current ?? e[key]);
    if (!root) continue;
    if (root.memoizedState?.isDehydrated) return false;
    for (const left = parts ? [root] : []; left.length;) {
      const at = left.pop();
      if (at.tag === 13 && at.memoizedState?.dehydrated) return false;
      if (at.sibling) left.push(at.sibling);
      if (at.child) left.push(at.child);
    }
  }
  return true;
};
const begun = async (page) => {
  const by = (parts, timeout) => page.waitForFunction(started, parts, { timeout, polling: 100 }).then(() => true, () => false);
  if (!await by(false, BEGIN_MS)) return false;
  await by(true, PARTS_MS);
  // What it stood still for until now was its server's words
  await page.evaluate(() => { window.__vibegardenSeen.changed = performance.now(); }).catch(() => {});
  return true;
};

// Every animation that ends brought to its end, and what the page does then
// done: one the browser runs changes nothing in the document while it goes,
// and a library sets the style it ended on a frame or two later
const atRest = (page) => page.evaluate(async () => {
  const frame = () => new Promise((done) => { const late = setTimeout(done, 100); requestAnimationFrame(() => { clearTimeout(late); done(); }); });
  for (let round = 0, still = 0; round < 60 && still < 3; round++) {
    // Not those of a shape a script moves without end: each move begins another
    const going = document.getAnimations().filter((a) => !window.__vibegardenEndless?.has(a.effect?.target) && a.playState !== "finished" && a.effect?.getTiming().iterations !== Infinity);
    for (const animation of going) try { animation.finish(); } catch {}
    still = going.length ? 0 : still + 1;
    await frame();
  }
}).catch(() => {});

// Words that stand in the page's own flow with room kept for them, and can't be
// seen: an animation library writes them so and shows them once it has begun
// (Motion), or as they are scrolled to (AOS, whileInView). Frozen before, a
// page was empty on one side alone; never scrolled to, a change in them showed
// on neither. A menu, a tip or what a pointer brings up stands out of the
// flow, or is a few letters. How many are in the window, and further down
const UNSHOWN_MS = 4000;
const unshown = (page) => page.evaluate(() => {
  const out = { here: 0, below: 0 }, hidden = [];
  for (const e of document.body?.querySelectorAll("*") ?? []) {
    if (hidden.at(-1)?.contains(e)) continue;
    const css = getComputedStyle(e);
    if (parseFloat(css.opacity) > 0.05) continue;
    hidden.push(e);
    const { width, height, top } = e.getBoundingClientRect();
    if (width < 80 || height < 8 || css.visibility === "hidden" || (e.textContent.trim().length < 20 && ![...e.querySelectorAll("img,svg,canvas,video"), e].some((x) => /^(?:img|svg|canvas|video)$/i.test(x.tagName) && x.getBoundingClientRect().width >= 64))) continue;
    let flows = true;
    for (let at = e; at && at !== document.body && flows; at = at.parentElement) flows = !/absolute|fixed/.test(getComputedStyle(at).position) && !at.matches("[aria-hidden=true],[inert],[hidden]");
    if (flows) out[top < innerHeight ? "here" : "below"]++;
  }
  return out;
}).catch(() => ({ here: 0, below: 0 }));
async function reveal(page, row) {
  const began = Date.now();
  let left = await unshown(page), scrolled = false, waited = 0;
  if (!left.here && !left.below) return;
  row.phase("words not shown yet", "wait");
  while ((left.here || (left.below && !scrolled)) && Date.now() - began < UNSHOWN_MS) {
    // Not those on their way: an animation the browser runs, brought to its end
    await atRest(page);
    left = await unshown(page);
    // One in the window may wait to be scrolled further into it
    if (left.here && (scrolled || waited++ < 8)) { await new Promise((done) => setTimeout(done, 100)); continue; }
    if (scrolled || !(left.here || left.below)) break;
    scrolled = true;
    // Down the page a window at a time, as a person would, and back
    await page.evaluate(async (tallest) => {
      const frame = () => new Promise((done) => { const late = setTimeout(done, 100); requestAnimationFrame(() => { clearTimeout(late); setTimeout(done, 0); }); });
      const step = innerHeight * 0.7;
      for (let y = step; y < Math.min(document.documentElement.scrollHeight, tallest); y += step) { scrollTo({ top: y, behavior: "instant" }); await frame(); await frame(); }
      scrollTo({ top: 0, behavior: "instant" });
      await frame();
    }, TALLEST).catch(() => {});
  }
  if (left.here) row.note(`${left.here} of its parts never shown`);
}

// What a script drew in each canvas, as an image: a copy of the element is
// empty. One still being drawn (snow, a turning globe) differs every time, so
// it is left empty, as one a page may not read is
const drawnOf = (page) => page.evaluate(async () => {
  const all = window.__vibegardenAll(document).filter((e) => e.localName === "canvas").slice(0, 40);
  if (!all.length) return;
  const take = () => all.map((canvas) => { try { const url = canvas.width * canvas.height <= 8_000_000 ? canvas.toDataURL() : ""; return url.length <= 2_000_000 ? url : ""; } catch { return ""; } });
  const first = take();
  await new Promise((done) => { setTimeout(done, 200); });
  const second = take();
  window.__vibegardenDrawn = new Map(all.map((canvas, i) => [canvas, first[i] === second[i] ? first[i] : ""]));
}).catch(() => {});

// Without the names made up afresh each time a page is opened
const steady = (text) => text.replace(/\b[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}\b|\b(?=[a-f]*\d)[\da-f]{16,}\b/gi, "#");

// Runs in the page: what it shows, as HTML and rules, and its parts
// (partsIn), all in one turn, with nothing of the page's between them
function copyOf(partsOf) {
  // Nothing of the page's runs from here to the copy
  // Nuxt's and Vue's own dev toolbar is on no page a person made
  for (const bar of document.querySelectorAll("#nuxt-devtools-container, #__vue-devtools-container__")) bar.remove();
  for (const [element, keys] of window.__vibegardenEndless ?? []) for (const key of keys) element.style.removeProperty(key);
  // Laid out afresh: a line measured before its font came in keeps a width
  // some fraction of a pixel off
  const { documentElement: page } = document, shown = page.style.display;
  page.style.display = "none";
  void page.offsetWidth;
  page.style.display = shown;
  void page.offsetWidth;
  for (const animation of document.getAnimations()) {
    if (animation.effect?.getTiming().iterations === Infinity) animation.cancel();
    else try { animation.finish(); } catch {}
  }
  const parts = partsOf();
  let originals = [...document.querySelectorAll("*")];
  const TOO_LARGE = "This page is too large to compare.";
  if (originals.length > 5000) throw new Error(TOO_LARGE);
  // Copied into a document where nothing runs: a web component's copy would
  // begin anew in the page's
  const still = document.implementation.createHTMLDocument("");
  const root = still.importNode(document.documentElement, true);
  let copies = [root, ...root.querySelectorAll("*")];
  // A web component's own tree is no part of a copy, and the frozen page runs
  // nothing that would make it. It is set in the component as plain elements,
  // as it is drawn: what the page gave the component stands in the slot that
  // shows it, and what no slot shows is left out (unslotted). Every element says all
  // of its style, so no rule has to reach into it
  const opened = [], unslotted = [];
  for (let i = 0; i < originals.length; i++) {
    const host = originals[i], shadow = window.__vibegardenShadow?.(host);
    if (!shadow) continue;
    const copy = copies[i], given = new Map([...host.childNodes].map((node, n) => [node, copy.childNodes[n]])), inside = still.createDocumentFragment(), left = new Set();
    for (const node of shadow.childNodes) inside.append(still.importNode(node, true));
    const own = [...shadow.querySelectorAll("*")], ownCopies = [...inside.querySelectorAll("*")], shown = new Set();
    own.forEach((slot, n) => {
      if (slot.localName !== "slot") return;
      const nodes = slot.assignedNodes();
      if (!nodes.length) return;
      for (const e of slot.querySelectorAll("*")) left.add(e);
      for (const node of nodes) shown.add(node);
      ownCopies[n].replaceChildren(...nodes.map((node) => given.get(node)));
      opened.push(ownCopies[n]);
    });
    for (const child of host.children) if (!shown.has(child)) for (const e of [child, ...child.querySelectorAll("*")]) { left.add(e); unslotted.push(e); }
    copy.replaceChildren(inside);
    opened.push(copy);
    originals.splice(i + 1, 0, ...own);
    copies.splice(i + 1, 0, ...ownCopies);
    if (left.size) { copies = copies.filter((_, n) => !left.has(originals[n])); originals = originals.filter((e) => !left.has(e)); }
    if (originals.length > 5000) throw new Error(TOO_LARGE);
  }
  // The nearest such element round one, out through the components it is in
  const near = !opened.length ? (e, which) => e.closest(which) : (e, which) => { for (let at = e; at; at = at.getRootNode().host) { const found = at.closest(which); if (found) return found; } return null; };
  const lastOf = !opened.length ? (e) => e.lastElementChild : (e) => (e.localName === "slot" ? e.assignedElements().at(-1) : window.__vibegardenShadow(e)?.lastElementChild) ?? e.lastElementChild;
  const parentOf = !opened.length ? (e) => e.parentElement : (e) => { let at = window.__vibegardenUp(e); while (at?.localName === "slot" && getComputedStyle(at).display === "contents") at = window.__vibegardenUp(at); return at; };
  const rules = [], styles = new Map(), drawnBy = new Map();
  // React numbers the ids it makes (useId) in the order things happened to
  // render, so they are numbered again in the order they stand in the page
  const made = new Map();
  const renumbered = (value) => value.replace(/:[rR][0-9a-zA-Z]+:|«[rR][0-9a-zA-Z]+»|\b_[rR]_[0-9a-zA-Z]+_/g, (id) => made.get(id) ?? made.set(id, `:r${made.size.toString(36)}:`).get(id));
  const skip = "script,style,link,meta,base,iframe,object,embed,template,noscript";
  // The names of a style's properties are the same for every element but for
  // the page's own (--name), and listing them takes longer than reading them.
  // Chrome lists border-spacing by two names of its own alone (-webkit-)
  const names = [...new Set([...getComputedStyle(document.documentElement), "border-spacing"])].filter((key) => !key.startsWith("-webkit-") && !key.startsWith("--") && !key.startsWith("animation") && !key.startsWith("transition"));
  // A table cell as wide as a percentage says is wider than its max-width
  // (max-w-0 w-2/3, a column that cuts its text short). Its width is read in
  // pixels, which max-width would hold to: such a cell may be as wide as it is
  const [isDisplay, isWidth, isMost, isMostInline] = ["display", "width", "max-width", "max-inline-size"].map((key) => names.indexOf(key));
  // Chrome lays out in 64ths of a pixel and says a size in six digits
  // (214.234 for 214.234375): said so, a row comes out narrower than what
  // fills it, and the last thing in it drops under the rest
  const sizes = names.flatMap((key, at) => (/^(?:width|height|(?:inline|block)-size|(?:margin|padding)-.+|grid-template-(?:columns|rows))$/.test(key) ? [at] : []));
  const exactly = (value) => value.replace(/\d+\.\d+(?=px)/g, (size) => Math.round(size * 64) / 64);
  function styleOf(source, pseudo) {
    const style = getComputedStyle(source, pseudo);
    const values = names.map((key) => { const value = style.getPropertyValue(key); return value.includes("url(") ? renumbered(value) : value; });
    if (!source.ownerSVGElement) for (const at of sizes) if (values[at].includes(".")) values[at] = exactly(values[at]);
    if (values[isDisplay] === "table-cell" && parseFloat(values[isMost]) < parseFloat(values[isWidth])) for (const at of [isMost, isMostInline]) if (at >= 0) values[at] = values[isWidth];
    return values;
  }
  // A shape drawn again elsewhere (an icon's <symbol>, by <use>) takes its
  // colours from where it is drawn: what it only passes on from round it is
  // left to each place, or all of them would have the first one's
  const again = new Set(), PASSED = ["color", "fill", "fill-opacity", "fill-rule", "stroke", "stroke-width", "stroke-opacity", "stroke-linecap", "stroke-linejoin", "stroke-dasharray", "stroke-dashoffset", "stroke-miterlimit", "visibility"].filter((key) => names.includes(key));
  for (const use of originals) {
    const href = use.localName === "use" ? use.getAttribute("href") ?? use.getAttribute("xlink:href") : null;
    const shape = href?.startsWith("#") ? use.getRootNode().getElementById(href.slice(1)) : null;
    if (shape && !again.has(shape)) for (const e of [shape, ...shape.querySelectorAll("*")]) again.add(e);
  }
  function passOn(source, values) {
    const round = source.parentElement && getComputedStyle(source.parentElement), color = values[names.indexOf("color")];
    for (const key of PASSED) {
      const at = names.indexOf(key), own = source.style.getPropertyValue(key) || source.getAttribute(key);
      if (!own && values[at] === round?.getPropertyValue(key)) values[at] = "inherit";
      // Read, it is a colour like any other: what the page wrote says so, or that it is the shape's own
      else if (/^(?:fill|stroke)$/.test(key) && (own ? /^currentcolor$/i.test(own) : values[at] === color)) values[at] = "currentcolor";
    }
  }
  const ruled = (over, selector, values) => { (drawnBy.get(over) ?? drawnBy.set(over, []).get(over)).push({ selector, values }); };
  // Nearly every value is the same on nearly every element: what most have is
  // said once for all of them, ahead of what each has otherwise, which is a
  // page a sixteenth the size. A value some have none of is said by each, and
  // so is a ::before's content, or one would stand where only ::after does
  function shared() {
    for (const [over, all] of drawnBy) {
      const most = names.map((key, i) => {
        const counts = new Map();
        for (const { values } of all) counts.set(values[i], (counts.get(values[i]) ?? 0) + 1);
        return key === "content" || counts.has("") ? null : [...counts].reduce((a, b) => (b[1] > a[1] ? b : a))[0];
      });
      const said = (values) => names.map((key, i) => (values[i] ? `${key}:${values[i]};` : "")).join("");
      rules.push(`${over}{${said(most)}}`);
      for (const { selector, values } of all) rules.push(`${selector}{${said(values.map((value, i) => (value === most[i] ? "" : value)))}}`);
    }
  }
  // What is on the page and in no picture of it: what is further on in a box
  // that scrolls or cuts it off, what is hidden or folded away (a closed menu,
  // a question's answer, a list's choices), and what a frame or a video shows
  const past = [], silent = "script,style,template,noscript,link,meta,title,next-route-announcer,nextjs-portal,vite-error-overlay,astro-dev-toolbar,[aria-live]";
  const ownWords = (e) => (e.tagName === "IMG" ? e.currentSrc : [...e.childNodes].map((n) => (n.nodeType === 3 ? n.data.trim() : "")).filter(Boolean).join(" "));
  for (const e of unslotted) if (!near(e, silent) && ownWords(e)) past.push(`hidden ${ownWords(e).slice(0, 500)}`);
  const painted = (copy, i, url, size) => { copy.setAttribute("data-vg-drawn", String(i)); rules.push(`[data-vg-drawn="${i}"]{background-image:url("${url}")!important;background-size:${size}!important;background-position:center!important;background-repeat:no-repeat!important;background-origin:content-box!important}`); };
  for (let i = 0; i < originals.length; i++) {
    const source = originals[i], copy = copies[i];
    if (source.tagName === "IFRAME") past.push(`frame ${/^(?:blob|data):/.test(source.src) ? "" : source.src} ${source.srcdoc}`);
    if (source instanceof HTMLVideoElement) {
      if (!/^blob:/.test(source.currentSrc)) past.push(`video ${source.currentSrc}`);
      if (source.poster) painted(copy, i, source.poster.replace(/["\\\n]/g, encodeURIComponent), "contain");
    }
    if (source instanceof HTMLCanvasElement && window.__vibegardenDrawn?.get(source)) painted(copy, i, window.__vibegardenDrawn.get(source), "100% 100%");
    if (near(source, "body") && (source.scrollHeight > source.clientHeight + 8 || source.scrollWidth > source.clientWidth + 8) && source.clientHeight && /auto|scroll|hidden|clip/.test(`${getComputedStyle(source).overflowY} ${getComputedStyle(source).overflowX}`)) {
      const box = source.getBoundingClientRect();
      for (const e of opened.length ? window.__vibegardenAll(source) : source.querySelectorAll("*")) {
        const words = near(e, silent) ? "" : ownWords(e);
        if (!words) continue;
        const r = e.getBoundingClientRect();
        if (r.width && r.height && (r.top >= box.bottom || r.left >= box.right || r.bottom <= box.top || r.right <= box.left)) past.push(words.slice(0, 500));
      }
    }
    if (near(source, "body") && !near(source, silent) && !near(source, skip)) {
      const words = ownWords(source);
      if (words && (!source.getClientRects().length || source.matches("details:not([open]) > :not(summary), details:not([open]) > :not(summary) *"))) past.push(`hidden ${words.slice(0, 500)}`);
    }
    // In one order, whichever a script set first
    const said = [...copy.attributes].sort((a, b) => (a.name < b.name ? -1 : 1));
    for (const attribute of said) copy.removeAttributeNode(attribute);
    for (const attribute of said) copy.setAttributeNode(attribute);
    if (source.tagName === "IFRAME" && near(source, "body") && !(parentOf(source) && near(parentOf(source), skip))) {
      // What it shows isn't the page's own: its place is kept, in a grey
      const place = document.createElement("div"), values = styleOf(source), at = names.indexOf("display");
      if (values[at] === "inline") values[at] = "inline-block";
      copy.replaceWith(place);
      place.setAttribute("data-vg-frame", String(i));
      rules.push(`[data-vg-frame="${i}"]{${names.map((key, n) => (values[n] ? `${key}:${values[n]};` : "")).join("")}background-color:rgba(127,127,127,.14)}`);
      continue;
    }
    if (near(source, skip)) { copy.remove(); continue; }
    if (source.closest("head")) {
      if (source.tagName !== "HEAD") copy.remove();
      continue;
    }
    for (const { name } of [...copy.attributes]) {
      if (/^(?:href|xlink:href)$/i.test(name) && copy.namespaceURI === "http://www.w3.org/2000/svg" && copy.getAttribute(name)?.startsWith("#")) { copy.setAttribute(name, renumbered(copy.getAttribute(name))); continue; }
      if (/^on|^(?:href|xlink:href|src|srcset|poster|action|formaction|ping|autofocus|srcdoc|nonce|integrity)$/i.test(name)) copy.removeAttribute(name);
      else if (copy.getAttribute(name).length < 2000) copy.setAttribute(name, renumbered(copy.getAttribute(name)));
    }
    copy.removeAttribute("style");
    // Set on those there when the pictures were asked for, so not on one that came later
    if (source instanceof HTMLImageElement) copy.removeAttribute("loading");
    const values = styleOf(source);
    if (again.has(source)) passOn(source, values);
    // A share of a column's height, where that is as tall as what is in it, is
    // no share of anything: the copy says how tall it came out, and each would
    // take all of it. Its own height is said too
    const basis = names.indexOf("flex-basis"), round = parentOf(source), column = round && getComputedStyle(round);
    if (basis >= 0 && /%/.test(values[basis]) && /flex/.test(column?.display) && /^column/.test(column.flexDirection)) values[basis] = "auto";
    // The margin under the last thing in it reaches out under it, where nothing
    // says how tall it is. In the copy its height is said and keeps that margin
    // in, so the room there was is its own margin there
    let next = source.nextElementSibling;
    while (next && /none|absolute|fixed/.test(`${getComputedStyle(next).display} ${getComputedStyle(next).position}`)) next = next.nextElementSibling;
    // Not in a row or a column of a layout: the room there is its gap
    const own = parseFloat(values[names.indexOf("margin-bottom")]) || 0;
    if (next && lastOf(source) && !/flex|grid/.test(column?.display) && /^(?:block|list-item)$/.test(values[names.indexOf("display")])) {
      let reaches = own;
      for (let at = lastOf(source); at; at = lastOf(at)) { const css = getComputedStyle(at); if (opened.length && /^(?:inline|contents)$/.test(css.display) && (at.localName === "slot" || window.__vibegardenShadow(at))) continue; if (!/^(?:block|list-item|flex|grid|table|flow-root)$/.test(css.display) || /absolute|fixed/.test(css.position) || css.float !== "none") break; reaches = Math.max(reaches, parseFloat(css.marginBottom) || 0); if (!/^(?:block|list-item)$/.test(css.display)) break; }
      const room = reaches > own ? next.getBoundingClientRect().top - source.getBoundingClientRect().bottom : 0;
      if (Math.abs(room - reaches) < 0.6) values[names.indexOf("margin-bottom")] = values[names.indexOf("margin-block-end")] = `${reaches}px`;
    }
    const style = values.join("\n");
    if (!styles.has(style)) {
      styles.set(style, styles.size);
      ruled("[data-vg-style]", `[data-vg-style="${styles.get(style)}"]`, values);
    }
    copy.setAttribute("data-vg-style", String(styles.get(style)));
    if (source instanceof HTMLImageElement && source.currentSrc) copy.setAttribute("src", source.currentSrc);
    if (source instanceof HTMLInputElement) {
      // Never what was typed or what a form carries unseen (a token)
      if (source.type === "password" || source.type === "hidden") copy.removeAttribute("value");
      else copy.setAttribute("value", source.value);
      copy.toggleAttribute("checked", source.checked);
    }
    if (source instanceof HTMLTextAreaElement) copy.textContent = source.value;
    if (source instanceof HTMLOptionElement) copy.toggleAttribute("selected", source.selected);
    for (const pseudo of ["::before", "::after"]) {
      if (["none", "normal"].includes(getComputedStyle(source, pseudo).content)) continue;
      copy.setAttribute("data-vg-pseudo", String(i));
      ruled(`[data-vg-pseudo]${pseudo}`, `[data-vg-pseudo="${i}"]${pseudo}`, styleOf(source, pseudo));
    }
  }
  shared();
  // A modal dialog, or a popover that is open, is drawn over everything,
  // wherever it stands in the page and whatever is said to be above it. The
  // copy runs nothing that would lift it there, so it stands at the page's end
  // with what the browser draws behind it
  originals.forEach((source, i) => {
    const copy = copies[i], body = root.querySelector("body");
    if (!source.matches(":modal, :popover-open") || !body?.contains(copy)) return;
    const behind = getComputedStyle(source, "::backdrop"), back = still.createElement("div");
    back.setAttribute("data-vg-behind", String(i));
    rules.push(`[data-vg-behind="${i}"]{position:fixed;inset:0;z-index:2147483647;${["background-color", "background-image", "backdrop-filter", "opacity"].map((key) => `${key}:${behind.getPropertyValue(key)};`).join("")}}`);
    copy.setAttribute("data-vg-over", "");
    body.append(back, copy);
  });
  rules.push("[data-vg-over]{z-index:2147483647!important}");
  // Read again from its text, a paragraph ends where a block begins, and a
  // link where another does: round what a component holds they are elements
  // of no such kind, which look the same. A script can put a link in a link
  // with no component too (a card that is one, with a button to elsewhere)
  for (const inner of [...opened, ...[...root.querySelectorAll("a a")].map((link) => link.parentElement)]) for (let at = inner; at; at = at.parentElement) {
    if (!/^(?:p|a|form|li|dt|dd|h[1-6])$/.test(at.localName)) continue;
    const plain = still.createElement(`vg-${at.localName}`);
    for (const attribute of [...at.attributes]) { at.removeAttributeNode(attribute); plain.setAttributeNode(attribute); }
    plain.append(...at.childNodes);
    at.replaceWith(plain);
    at = plain;
  }
  function fonts(sheet) {
    try {
      for (const rule of sheet.cssRules) {
        if (rule.type === CSSRule.FONT_FACE_RULE) rules.push(rule.cssText.replace(/url\(["']?([^"'()]+)["']?\)/g, (_, url) => `url("${new URL(url, sheet.href ?? document.baseURI).href}")`));
        if (rule.styleSheet) fonts(rule.styleSheet);
      }
    } catch { if (sheet.href) shut.push(sheet.href); }
  }
  // Another site's, which a page may not read (Google's fonts): its address
  const shut = [];
  for (const sheet of document.styleSheets) fonts(sheet);
  return { html: root.outerHTML, rules: rules.join("\n"), parts, shut, past: past.join("\n") };
}

// How long after the last request began or ended a page's timers may go early
const HEARD_MS = 150;

// What a font's file begins with
const FONTS = { wOF2: "font/woff2", wOFF: "font/woff", OTTO: "font/otf", "\0\x01\0\0": "font/ttf", true: "font/ttf" };

// as: how the page is opened ("demo", "visitor", "signin"; null for a
// visitor's own). away(): where the app tried to send the browser, off itself.
// inside: reached from the app's start, as a click would. no: how the app
// would say the page isn't this user's (refusalsTo). frozen(): called just
// before what it shows is copied
async function freeze(page, address, at, { base = "", as = null, act = null, dir = null, away = () => null, inside = false, no = null, row = NO_ROW, answerMs = ANSWER_MS, asking = () => false, frozen = () => {} } = {}) {
  const assets = new Map(), kept = new Map(), receiving = [], asked = new Set(), fontsAsked = new Set(), own = new URL(address).origin;
  page.on("request", (request) => {
    if (request.url().startsWith(`${own}/`)) asked.add(request.url().split("?")[0]);
    if (request.resourceType() === "font") fontsAsked.add(sameFile(request.url()));
  });
  const sheets = new Map();
  page.on("response", (response) => {
    const type = response.headers()["content-type"]?.split(";")[0], font = response.request().resourceType() === "font" && response.ok() && (!type || type === "application/octet-stream");
    if (type === "text/css" && !response.url().startsWith(`${own}/`) && sheets.size < 50) {
      const text = response.text().catch(() => "");
      for (let from = response.request(); from; from = from.redirectedFrom()) sheets.set(from.url(), text);
    }
    // A dev server may not say what a font's file is (Nuxt's says nothing): the file does
    if ((!font && !/^(image\/|font\/|application\/(?:font|x-font))/.test(type ?? "")) || receiving.length >= 1000) return;
    // Under the address the page names it by, where the app sent that on
    const named = [response.url()];
    for (let from = response.request().redirectedFrom(); from; from = from.redirectedFrom()) named.push(from.url());
    receiving.push(response.body().then((body) => {
      if (body.length > 2_000_000) return;
      const kind = font ? FONTS[body.toString("latin1", 0, 4)] : type;
      if (!kind) return;
      const asset = { name: digest(Buffer.concat([Buffer.from(`${kind}\n`), body])), type: kind, body };
      for (const url of named) assets.set(sameFile(url), asset);
    }).catch(() => {}));
  });
  let pending = 0, active = Date.now();
  // code: the app's own scripts still on their way
  const code = new Set();
  page.on("request", (request) => { pending++; active = Date.now(); if (request.resourceType() === "script" && request.url().startsWith(`${own}/`)) code.add(request); });
  for (const end of ["requestfinished", "requestfailed"]) page.on(end, (request) => { pending = Math.max(0, pending - 1); active = Date.now(); code.delete(request); });
  // The network quiet: the browser's own idle, or the bench's shorter one.
  // The page's timers go early meanwhile, whenever nothing is in flight and
  // hasn't been for a moment: on a busy machine a request is heard of a little
  // after the page makes it, and its end a little before the page has the answer
  const quiet = async (limit) => {
    let over = false;
    const hurrying = (async () => { while (!over) { if (!pending && Date.now() - active >= HEARD_MS) await page.evaluate(() => window.__vibegardenHurry()).catch(() => {}); await new Promise((done) => setTimeout(done, 50)); } })();
    try { await idle(limit); } finally { over = true; await hurrying; }
  };
  const idle = async (limit) => {
    if (waits.idle === null) return page.waitForLoadState("networkidle", { timeout: limit });
    const end = Date.now() + limit;
    while (pending > 0 || Date.now() - active < waits.idle) { if (Date.now() > end) throw new Error("still loading"); await new Promise((done) => setTimeout(done, 25)); }
  };
  await page.addInitScript(watched, ENDLESS);
  await page.addInitScript((fixed) => {
    // The date alone stands still. Playwright's own fixed clock makes the
    // page's timer coarse too, and an animation library then leaves out a
    // frame it takes for one it has drawn
    // But for what a frame is drawn by: a chart that grows from nothing goes
    // by the time that has passed, and never grew where none did
    let inFrame = 0;
    const { requestAnimationFrame: frame } = window;
    window.requestAnimationFrame = (fn) => frame.call(window, (at) => { inFrame = Math.round(at); try { return fn(at); } finally { inFrame = 0; } });
    const Real = Date, format = Object.getOwnPropertyDescriptor(Intl.DateTimeFormat.prototype, "format"), { formatToParts } = Intl.DateTimeFormat.prototype;
    window.Date = new Proxy(Real, {
      construct: (target, args, self) => Reflect.construct(target, args.length ? args : [fixed], self),
      apply: () => new Real(fixed).toString(),
      get: (target, key) => (key === "now" ? () => fixed + inFrame : Reflect.get(target, key)),
    });
    Real.prototype.constructor = window.Date;
    Object.defineProperty(Intl.DateTimeFormat.prototype, "format", { ...format, get() { const own = format.get.call(this); return (date = fixed) => own(date); } });
    Intl.DateTimeFormat.prototype.formatToParts = function (date = fixed) { return formatToParts.call(this, date); };
    // Each file of the app its own numbers, the same each time it is opened:
    // with one run of them for the whole page, a file that ran a moment
    // sooner or later than the time before moved every number after it. A
    // file is its path, without the query a dev server adds or the hash in a
    // built file's name
    const seeds = new Map();
    Math.random = () => {
      let line = "";
      try { line = String(new Error().stack).split("\n")[2] ?? ""; } catch {}
      const file = (/[a-z]+:\/\/[^/\s]+(\/[^?:\s)]*)/i.exec(line)?.[1] ?? "").replace(/[-.][\w-]{8}(?=\.m?js$)/, "");
      let seed = seeds.get(file);
      if (seed === undefined) { seed = 1; for (let i = 0; i < file.length; i++) seed = (Math.imul(seed, 31) + file.charCodeAt(i)) >>> 0; }
      seeds.set(file, seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0);
      return seed / 4294967296;
    };
    // A carousel's or a countdown's timer may or may not fire before the page
    // is frozen, so it never does
    const { setInterval: every, setTimeout: later, clearTimeout: forget } = window;
    window.setInterval = (fn, ms, ...args) => (ms >= 1000 ? 0 : every.call(window, fn, ms, ...args));
    // One of the page's own that fires sooner is waited for (settled), since
    // a welcome window it opens would be on one side and not on the other: the
    // first from each place in its code. One set again from there is a
    // carousel's as well
    const due = (window.__vibegardenDue = new Map()), fired = new Set();
    window.setTimeout = (fn, ms, ...args) => {
      if (ms >= 3000) return 0;
      if (!(ms >= 300) || typeof fn !== "function") return later.call(window, fn, ms, ...args);
      const from = /[a-z]+:\/\/[^\s)]+/i.exec(String(new Error().stack).split("\n")[2] ?? "")?.[0];
      if (!from) return later.call(window, fn, ms, ...args);
      if (fired.has(from)) return ms >= 1000 ? 0 : later.call(window, fn, ms, ...args);
      const run = () => { due.delete(id); fired.add(from); return fn.apply(window, args); };
      const id = later.call(window, run, ms), set = performance.now();
      due.set(id, { set, at: set + ms, run });
      return id;
    };
    // Those now, in the order they would fire, each once any shorter one set
    // with it has had its turn: one set a moment later and due sooner holds
    // back those after it. Only with nothing in flight: one that gives up on
    // an answer is cleared by the answer
    window.__vibegardenHurry = () => {
      const now = performance.now();
      for (const [id, { set, run }] of [...due].sort(([, a], [, b]) => a.at - b.at)) {
        if (!due.has(id)) continue;
        if (now - set < 300) break;
        forget.call(window, id);
        try { run(); } catch (error) { later.call(window, () => { throw error; }, 0); }
      }
    };
    window.clearTimeout = (id) => { due.delete(id); forget.call(window, id); };
  }, Number.isFinite(Date.parse(at)) ? Date.parse(at) : Date.parse("2020-01-01T12:00:00Z"));
  row.phase("opening", "app");
  const within = inside && appPath(address, base) !== "/";
  // Its server may build the page as it is asked for it: the answer is waited
  // for apart from the page loading, for as long as it is worth, and one that
  // didn't come isn't asked for at once again
  const response = await goSlashed(within ? pageHref("/", address, base) : address, (href) => page.goto(href, { waitUntil: "commit", timeout: answerMs })).catch((error) => {
    if (error?.name === "TimeoutError") throw stop("The browser couldn’t finish opening this page.", { retry: true, late: true });
    throw error;
  });
  await page.waitForLoadState("load", { timeout: waits.load });
  row.note(`${asked.size} of its own files`);
  if ([401, 403].includes(response?.status())) throw stop(`This version answered HTTP ${response.status()}.`, { signin: true });
  // Its own server broke on it (Next says so with a 500): a commit that never
  // ran, or something that may pass
  if (response?.status() >= 500) {
    const said = (await response.text().catch(() => "")).match(/"message":"((?:[^"\\]|\\.)*)"/)?.[1].split("\\n")[0];
    if (said) row.note(said.slice(0, 200));
    throw stop(BROKE, { retry: true });
  }
  if (!response?.ok()) throw stop("The browser couldn’t open this page.", { retry: true });
  // A sign-in check in the app's code may send the browser on after it loads
  row.phase("network going quiet", "wait");
  let calm = true;
  await quiet(waits.quiet).catch(async () => {
    calm = false;
    row.note(`still loading after ${waits.quiet / 1000} s`);
    // A page fetched in parts (a route loaded when it is opened) draws its
    // frame first: with the app's own code on its way, what shows isn't all
    // of it. No longer than the code takes: a stream never ends
    if (code.size) {
      row.phase("the rest of the app's code", "wait");
      const end = Date.now() + waits.first;
      for (let since = Date.now(); Date.now() - since < 500 && Date.now() < end;) { if (code.size) since = Date.now(); await new Promise((done) => setTimeout(done, 25)); }
      if (code.size) row.note("its code still on its way after that");
      calm = !pending;
    }
    // Nothing of the page yet, or a spinner in its place, with an answer on
    // its way: the version's server is building that too, for the first time
    if (pending && await snapshot(page).then((now) => look(page, now)).then(stillWaiting, () => false)) {
      row.phase("what the page is waiting for", "wait");
      await quiet(waits.first).then(() => { calm = true; }, () => row.note("and after a while more"));
    }
  });
  const written = WRITTEN.test(await response.text().catch(() => ""));
  if (written) {
    row.phase("the app starting in the page", "app");
    if (!await begun(page)) throw stop(NOT_BEGUN, { retry: true });
  }
  row.phase("page standing still", "wait");
  await settled(page, !pending);
  // What the app asks for as it starts goes out after the network first went
  // quiet: frozen before it is in, a list is empty on one side alone and
  // taken for a change. One that never went quiet (a stream) isn't waited
  // for, but for what a page its server wrote asks its own server, which it
  // does only once its app began. The browser says once that it is idle, so
  // what is out is counted here
  const began = Date.now(), out = () => (calm && pending > 0 && Date.now() - began < 8000) || (written && asking() && Date.now() - began < DATA_MS);
  if (out()) {
    row.phase("the data it asked for as it started", "wait");
    while (out()) {
      while (out()) await new Promise((done) => setTimeout(done, 25));
      // One answer may lead to the next request
      await settled(page, !pending);
    }
    if (pending) row.note(`its data still on its way after ${Math.round((Date.now() - began) / 1000)} s`);
  }
  if (within && appPath(page.url(), base) !== appPath(address, base)) {
    const words = () => page.evaluate(() => document.body?.innerText ?? ""), start = await words();
    await moveInside(page, inPage(address));
    await quiet(4000).catch(() => {});
    await settled(page, !pending);
    // An app that doesn't move by its address still shows its start
    if (await words() === start) throw stop("This version didn’t move to this page.", { signin: true });
  }
  const landed = new URL(page.url()).pathname;
  const wanted = new URL(address).pathname, left = away();
  // A gate by the pictures' own rule (snapshot in src/screen.mjs): a page
  // that says little else, at an address that isn't a sign-in's or a
  // sign-up's own
  const { gate } = await snapshot(page);
  const passwords = await page.evaluate(() => [...document.querySelectorAll("input[type=password]")].filter((e) => e.getBoundingClientRect().width > 0).length);
  // The same address with its language in front or not (/en/alerts at /alerts) is the page itself
  if (landed.replace(/\/$/, "") !== wanted.replace(/\/$/, "") && !sameUnderLocale(landed, wanted)) {
    // Nobody signed in may be sent anywhere, Home as well as a sign-in
    const nobody = (as === "demo" || as === "visitor") && !SIGNIN_PATH.test(wanted);
    throw stop(`This version sent the browser to ${landed}.`, { signin: nobody || SIGNIN_PATH.test(landed) || gate || passwords > 0 });
  }
  if (left && (SIGNIN_HOST.test(left.hostname) || SIGNIN_PATH.test(left.pathname))) throw stop(`This version sent the browser to ${left.hostname}.`, { signin: true });
  // Whatever stands at the page's own address in its place, by the
  // pictures' own rule (stoppedAt): a sign-in, or the app saying no. A
  // password field alone may be a signed-in user's settings, so it counts
  // only where nobody is. With a demo login, a wait or an error too:
  // another way of opening it, or the person's own sign-in, may do better
  if (as && !SIGNIN_PATH.test(wanted)) {
    const instead = (await (as === "demo" ? inItsPlace : stoppedAt)(page, wanted, no)) ?? (as === "visitor" && passwords === 1 ? STOPPED.signin : null);
    if (instead) throw stop(instead === STOPPED.signin ? "This version asked for a sign-in." : `This version ${instead}.`, { signin: true });
  }
  if (act) {
    row.phase("the steps of the agent’s note", "app");
    // The browser says once that it is idle, so what a step asks for is counted here
    const still = async () => {
      const since = Date.now();
      await page.waitForTimeout(150);
      await page.waitForLoadState("load", { timeout: waits.load }).catch(() => {});
      while (pending > 0 && Date.now() - since < DATA_MS) await page.waitForTimeout(50);
      await page.evaluate(() => window.__vibegardenHurry()).catch(() => {});
      await settled(page, !pending);
    };
    const go = (to) => { const next = new URL(to, address); return within ? moveInside(page, next.pathname + next.search) : page.goto(next.href, { waitUntil: "load", timeout: waits.load }); };
    await act({ go, still });
    if (away()) throw stop("This step leaves the app, so it stopped there.");
  }
  await reveal(page, row);
  // Every picture, those further down too: one still on its way would be in
  // the page on one run and not on the next
  row.phase("fonts and images", "app");
  await page.evaluate(() => Promise.race([
    Promise.all([document.fonts.ready, ...[...document.images].map((image) => { image.loading = "eager"; return image.decode().catch(() => {}); })]),
    new Promise((done) => setTimeout(done, 2900)),
  ]));
  // A version still building is slow with its fonts: a while longer for those
  // alone, since a page drawn without them looks changed all over
  for (let round = 0; round < 2 && await page.evaluate(() => document.fonts.status === "loading").catch(() => false); round++) {
    await page.evaluate(() => Promise.race([document.fonts.ready, new Promise((done) => setTimeout(done, 2900))])).catch(() => {});
  }
  row.phase("page standing still", "wait");
  await settled(page, !pending);
  row.phase("animations to their end");
  await atRest(page);
  row.phase("freezing the page");
  // A version that stopped on an error is no picture of the page: two of
  // them would compare as no change
  const shown = await page.evaluate(() => (document.querySelector("vite-error-overlay") ? "error"
    : document.body?.innerText.trim() || window.__vibegardenAll(document).some((e) => (e.matches("img,svg,canvas,video,input,button") && e.getBoundingClientRect().width > 0)
      // Words in a web component are none of the page's innerText
      || (e.getRootNode() !== document && !e.matches("style,script,template") && e.getClientRects().length && [...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim()))) ? "page" : "blank"));
  if (shown === "error") {
    // What it says is wrong, for the work log: a file it couldn't build or find
    const said = await page.evaluate(() => { const at = (part) => document.querySelector("vite-error-overlay")?.shadowRoot?.querySelector(part)?.textContent.trim().split("\n")[0] ?? ""; return [at(".message"), at(".file")].filter(Boolean).join(" · ").slice(0, 300); }).catch(() => "");
    if (said) row.note(said);
    throw stop(BROKE, { broke: true });
  }
  // It may have needed someone signed in to draw anything
  if (shown === "blank") throw stop("This version showed a blank page.", { signin: as === "demo" || as === "visitor" });
  // A page that scrolls inside a shell the size of the window (an admin
  // layout's main box) is let out to its full height, that box and the boxes
  // around it, so all of it is in the picture as a page that scrolls itself
  // is. Both sides alike: what differs is still the change
  await page.evaluate(() => {
    const shells = window.__vibegardenAll(document.body).filter((e) => e.scrollHeight > e.clientHeight + 8 && e.clientHeight > innerHeight / 2 && e.clientWidth > innerWidth / 3 && /auto|scroll/.test(getComputedStyle(e).overflowY));
    for (const shell of shells) {
      for (let at = shell; at && at !== document.documentElement; at = window.__vibegardenUp(at)) {
        for (const [name, value] of [["height", "auto"], ["max-height", "none"], ["overflow-y", "visible"]]) at.style.setProperty(name, value, "important");
      }
    }
  });
  // What is pinned to the window is pinned to the whole page here, as if the
  // window were as tall: a column beside it (a sidebar) goes down as far, and
  // what stands at the window's foot (a bar, a round button) stands at the
  // page's. Else they would be half way down it, over what is there
  await page.evaluate((tallest) => {
    const more = Math.min(document.documentElement.scrollHeight, tallest) - innerHeight;
    if (more <= 1) return;
    for (const e of window.__vibegardenAll(document.body)) {
      const css = getComputedStyle(e), { position } = css;
      if (position !== "fixed" && position !== "sticky") continue;
      // Measured as it is come to: one inside another has gone with it already
      const r = e.getBoundingClientRect(), put = (all) => { for (const [name, value] of all) e.style.setProperty(name, value, "important"); };
      if (r.width < 1 || r.height < 1) continue;
      if (Math.abs(r.top) <= 1 && Math.abs(r.height - innerHeight) <= 1 && r.width <= innerWidth / 2) put([["height", `${innerHeight + more}px`], ["max-height", "none"], ["bottom", "auto"]]);
      else if (position === "fixed" && r.top >= innerHeight / 2 && r.bottom <= innerHeight + 1 && innerHeight - r.bottom <= 40) put([["top", `${parseFloat(css.top) + more}px`], ["bottom", `${parseFloat(css.bottom) - more}px`]]);
    }
  }, TALLEST);
  // How far down it goes, and whether some of it is out of the picture: past
  // TALLEST, or scrolled inside a shell that wouldn't let out
  const { tall, inner } = await page.evaluate(() => ({
    tall: document.documentElement.scrollHeight,
    inner: [document.body, ...window.__vibegardenAll(document.body)].some((e) => e.scrollHeight > e.clientHeight + 8 && e.clientHeight > innerHeight / 2 && e.clientWidth > innerWidth / 3 && /auto|scroll/.test(getComputedStyle(e).overflowY) && e !== document.scrollingElement),
  }));
  frozen();
  if (waits.bars) await page.evaluate(() => { for (const e of document.querySelectorAll("body *")) { const s = getComputedStyle(e), r = e.getBoundingClientRect(); if (s.position === "fixed" && r.top <= 1 && r.height > 0 && r.height <= 6 && r.width > 0) e.remove(); } });
  // A font the page was still waiting for, or was refused
  const unloaded = await page.evaluate(() => [...document.fonts].some((face) => face.status === "loading" || face.status === "error")).catch(() => false);
  await drawnOf(page);
  // As text: the app's own rules on scripts keep no expression out
  const drawn = await page.evaluate(`(${copyOf})(() => (${partsIn})(${JSON.stringify({ width: viewport.width, tallest: TALLEST })}))`);
  row.phase("keeping its images");
  await Promise.all(receiving);
  // A picture by its content, and the version's port, new at every start, out
  const { origin } = new URL(address);
  const found = (url) => assets.get(sameFile(url));
  const named = (asset) => { kept.set(asset.name, asset); return assetName(asset.name); };
  // Where the page says where an address ends, all of it is the address,
  // whatever stands in it (a space, a bracket); anywhere else, up to the
  // first thing an address can't hold
  const replaced = (value) => value
    .replace(/url\("((?:[^"\\\n]|\\.)*)"\)/g, (all, url) => { const asset = found(fromHtml(url.replace(/\\(.)/g, "$1"))); return asset ? `url("${named(asset)}")` : all; })
    .replace(/(\ssrc=")(https?:[^"]*)"/g, (all, lead, url) => { const asset = found(fromHtml(url)); return asset ? `${lead}${named(asset)}"` : all; })
    .replace(/https?:\/\/[^\s"'()<>]+/g, (url) => { const asset = found(fromHtml(url)); return asset ? named(asset) : url; })
    .replaceAll(PACKAGES, "$1/node_modules/").replaceAll(dir ?? "\0", "").replaceAll(origin, "http://app.invalid").replaceAll(new URL(origin).host, "app.invalid");
  // The frame loads nothing from anywhere (csp), so what wasn't kept is
  // never asked for there: a font's rule goes, and the words fall back as they
  // would; a picture has no address. A font the page had asked for and that
  // isn't in the copy is one it is drawn without
  let fontless = unloaded;
  const elsewhere = (await Promise.all(drawn.shut.map(async (href) => fontRules(await sheets.get(href) ?? "", href)))).flat();
  const rules = [drawn.rules, ...elsewhere].join("\n").replace(/^@font-face[^\n]*$/gm, (rule) => {
    const from = [...rule.matchAll(/url\("((?:[^"\\\n]|\\.)*)"\)/g)].map(([, url]) => url.replace(/\\(.)/g, "$1")).filter((url) => /^https?:/.test(url));
    if (!from.length || from.some(found)) return rule;
    if (from.some((url) => fontsAsked.has(sameFile(url)))) fontless = true;
    return "";
  });
  const NOWHERE = /url\("https?:(?:[^"\\\n]|\\.)*"\)/g;
  const html = "<!doctype html>" + replaced(drawn.html).replace(/<img\b[^>]*>/g, (image) => image.replace(/\ssrc="https?:[^"]*"/, "")).replace(/<head[^>]*>/i, (head) =>
    head + `<meta http-equiv="Content-Security-Policy" content="${csp}"><style>${replaced(rules).replace(NOWHERE, 'url("data:,")').replace(/<\/style/gi, "<\\/style")}</style>`);
  if ([...kept.values()].reduce((n, a) => n + a.body.length * 4 / 3, html.length) > 16_000_000) throw new Error("This page is too large to compare.");
  // A picture by its content here too. nofonts: not drawn in its own fonts,
  // so nothing is said of them (change-match.mjs)
  const parts = replaced(JSON.stringify({ ...drawn.parts, ...(fontless ? { nofonts: true } : {}) }));
  return { html, parts, assets: kept, asked: [...asked], height: Math.max(viewport.height, Math.min(tall, TALLEST)), ...(inner || tall > TALLEST ? { cut: true } : {}), ...(drawn.past ? { past: createHash("sha256").update(steady(replaced(drawn.past).replaceAll(encodeURIComponent(origin), ""))).digest("hex").slice(0, 16) } : {}) };
}

// The font rules of a stylesheet, one to a line, as the page's own are read:
// each address whole and in quotes
export const fontRules = (css, href) => (css.replace(/\/\*[\s\S]*?\*\//g, "").match(/@font-face\s*\{[^}]*\}/gi) ?? []).map((rule) => rule.replace(/\s+/g, " ").replace(/^@font-face/i, "@font-face")
  .replace(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^"'()\s]+))\s*\)/g, (all, a, b, c) => { try { return `url("${new URL(a ?? b ?? c, href).href}")`; } catch { return all; } }));

// A saved sign-in put in place for the version's own port. The browser still
// drops everything but reads, so the session is never renewed here. session:
// its sessionStorage (an app's token kept for the tab alone), put in place
// with its localStorage
async function holdSignin(context, url, { cookies, storage, session = [] }) {
  for (const c of cookies) {
    const secure = /^__(?:Secure|Host)-/.test(c.name);
    await context.addCookies([{ name: c.name, value: c.value, domain: url.hostname, path: c.path || "/", expires: c.expires > 0 ? c.expires : -1, httpOnly: !!c.httpOnly, secure, sameSite: c.sameSite === "Strict" ? "Strict" : "Lax" }]).catch(() => {});
  }
  if (!storage.length && !session.length) return;
  await context.addInitScript(({ origin, storage, session }) => {
    if (location.origin !== origin || sessionStorage.getItem("__vibegarden")) return;
    sessionStorage.setItem("__vibegarden", "1");
    for (const { name, value } of storage) localStorage.setItem(name, value);
    for (const { name, value } of session) sessionStorage.setItem(name, value);
  }, { origin: url.origin, storage, session });
}

// What a version is opened with: its address, and a demo login as its own
// code has one, read once for each start of it. furnished: what it was run
// with, where its server has to take that login (change-demo.mjs)
export function versionAt(url, dir, framework = null, furnished = null) {
  const read = furnished ? null : readVersion(dir);
  return { url, dir, framework, demo: async () => furnished?.demo ?? (await read())?.demo ?? null };
}

// One page of a running version, as { html, parts, assets, asked, as, height,
// cut, past, partial } or { reason, as, signin, retry }. cut: not all of it is
// in the picture; past: a print of what on it no picture shows; partial: some of its data didn't load, or hadn't when it was
// frozen, so it may show an error or "Loading" where a change would be. role
// "guest" for a visitor; held: a saved sign-in to open it with; way: else the
// way its demo login is tried in (change-demo.mjs), or null for nobody signed
// in. reads: the requests that read through POST (settings.reads), the only
// ones let through that aren't a GET. outside(): what it asks of other sites
// (change-outside.mjs). steps: an agent's, played once
// the page is there (change-replay.mjs), and then unsaved: one of them would
// have saved something and was stopped, or stuck: this version has nothing for
// one. base: where the app's pages are served (app-base.mjs). ahead: more pages are on their way, so a tab is
// opened for one of them now (ready-tab.mjs)
export async function capture(browser, { url, dir, demo }, { address, at, role, journeys, held = null, way = null, steps = null, apart = false, reads = [], outside = async () => false, ahead = false, base = "", answerMs = ANSWER_MS, row = NO_ROW }) {
  const made = role === "guest" || held || !way ? null : await demo(), how = made && wayNamed(way);
  // How a signed-in user's page is opened: "demo", "visitor" or "signin"
  const as = role === "guest" ? null : held ? "signin" : how ? "demo" : "visitor";
  const opened = as ? { as } : {};
  let answering = null;
  let context = null, tab = null, left = null, partial = false, failed = false, acting = false, unsaved = false;
  // Asked for and not answered yet. A stream that has begun to answer has
  const unanswered = new Set();
  const isRead = readMatcher(reads), data = (request) => ["fetch", "xhr"].includes(request.resourceType()) && !isTracker(new URL(request.url()));
  row.phase("a new tab");
  const tape = net.tape?.open({ address, origin: url.origin }) ?? null;
  try {
    ({ context, page: tab } = await takeTab(browser, { ...contextOptions(), viewport }, { ahead }));
    await guardWrites(context, { reads }, { blocked: [] });
    context.on("request", (request) => { if (data(request)) unanswered.add(request); });
    // One the page gave up itself, or the browser was kept from, says nothing here
    context.on("requestfailed", (request) => { unanswered.delete(request); if (data(request) && !/ERR_ABORTED|BLOCKED_BY_CLIENT/.test(request.failure()?.errorText ?? "")) partial = failed = true; });
    context.on("response", (response) => { unanswered.delete(response.request()); if (response.status() >= 500 && data(response.request())) partial = failed = true; });
    if (held) await holdSignin(context, url, held);
    // Steps to play (change-replay.mjs): from the first of them on, nothing a
    // page sends over a socket leaves the browser, for a save sent so is no
    // request the guard sees; and a window of its own is shut
    if (steps) {
      await context.routeWebSocket(() => true, (socket) => { const server = socket.connectToServer(); socket.onMessage((message) => { if (!acting) server.send(message); }); });
      context.on("page", (other) => { if (other !== tab) other.close().catch(() => {}); });
    }
    await context.route("**/*", async (route) => {
      const request = route.request(), target = new URL(request.url());
      if (request.isNavigationRequest() && !request.frame().parentFrame() && /^https?:$/.test(target.protocol) && target.origin !== url.origin) left = target;
      if (request.isNavigationRequest() && target.origin !== url.origin) return route.abort("blockedbyclient");
      if (maySave(request, isRead)) {
        if (acting && !isTracker(target)) unsaved = true;
        // Data may be read so, or a visit counted: there is no telling
        if (data(request) && !isRenewal(request.method(), request.url(), request.postData() ?? "")) partial = true;
        return route.abort("blockedbyclient");
      }
      if (tape && data(request) && await tape.answer(route, request)) return;
      if (!await outside(route)) return route.fallback();
    });
    if (how) answering = await openDemo(context, made, role, how, { baseUrl: url.href, journeys, apart, onSample: () => { opened.samples = true; } });
    if (made?.sampled) opened.samples = true;
    const act = steps && ((tools) => { acting = true; left = null; return play(tab, steps, { ...tools, stop }); });
    const side = await freeze(tab, pageHref(address, url, base), at, { base, as, act, dir, away: () => left, row, answerMs, asking: () => [...unanswered].some((request) => new URL(request.url()).origin === url.origin), frozen: () => { if (unanswered.size) partial = true; }, ...(how ? { inside: !!how.inside, no: refusalsTo(role, journeys, made) } : {}) });
    if (failed) return how?.rows ? { ...opened, reason: NO_DATA, signin: true } : { ...opened, reason: NO_DATA, retry: true };
    return { ...side, ...(partial ? { partial } : {}), ...(unsaved ? { unsaved } : {}), ...opened };
  } catch (error) {
    const why = whyNot(error);
    // A server that broke may have broken on a sample row: the next way has none
    if (how?.rows && why.reason.startsWith(BROKE)) { delete why.retry; delete why.broke; why.signin = true; }
    return { ...opened, ...why };
  } finally { answering?.close(); await context?.close().catch(() => {}); tape?.close({ partial: partial || failed }); }
}
// Why a page, or a whole version, didn't open
export function whyNot(error) {
  const text = String(error?.message ?? error), browserFailed = /^(?:page|browser|browserContext|locator)\./.test(text) || /has been closed/.test(text);
  const { signin = false, broke = false, late = false, stuck = false, retry = browserFailed || /took too long|stopped before/.test(text), detail = "" } = error?.why ?? {};
  // detail: what the installer itself said last (change-packages.mjs), after the sentence
  const said = typeof detail === "string" && detail.trim() ? ` It said: “${detail.trim().replaceAll("“", "\"").replaceAll("”", "\"")}”` : "";
  return { reason: browserFailed ? "The browser couldn’t finish opening this page." : `${text.split("\n")[0]}${said}`, ...(signin ? { signin: true } : retry ? { retry: true } : {}), ...(broke ? { broke } : {}), ...(late ? { late } : {}), ...(stuck ? { stuck } : {}) };
}

// Whether two frozen pages are drawn alike whatever else they say. A frozen
// page's only rules go by its own data-vg names (copyOf), so a class, a role or
// a label for a reader draws nothing. An id may be one a shape is filled
// from, so it counts. False says nothing: their pictures tell
const TAG = /<[a-zA-Z][^\s/>]*(?:\s+[^\s=>"/]+(?:="[^"]*")?)*\s*\/?>/g, UNDRAWN = /(\s+)([^\s=>"/]+)((?:="[^"]*")?)/g;
const drawing = (html) => html.replace(TAG, (tag) => tag.replace(UNDRAWN, (all, _, name) => (/^(?:class|for|role|title|tabindex|aria-.+|data-(?!vg-).+)$/.test(name) ? "" : all)));
export const drawnAlike = (a, b) => a === b || drawing(a) === drawing(b);

// A frozen page as a person scrolling through it would see it
export async function shotOf(browser, html) {
  // One of the tabs kept ready where there is one: its own would start behind
  // those, one after another
  const { context, page } = await takeTab(browser, { ...contextOptions(), viewport });
  try {
    // An image's first attribute counts: each is drawn with the page, where
    // decoding="async" may miss the screenshot even once it is decoded
    await page.setContent(html.replace(/<img(?=[\s>])/g, '<img loading="eager" decoding="sync"'));
    // The load event waits for neither a lazy image nor decoding, and one
    // painted on a single side would be outlined as a change
    await page.evaluate(() => Promise.race([
      Promise.all([document.fonts.ready, ...[...document.images].map((image) => { return image.decode().catch(() => {}); })]),
      new Promise((done) => setTimeout(done, 5000)),
    ]));
    const tall = await page.evaluate(() => document.documentElement.scrollHeight);
    return await page.screenshot({ animations: "disabled", timeout: 20000, fullPage: true, clip: { x: 0, y: 0, width: viewport.width, height: Math.max(viewport.height, Math.min(tall, TALLEST)) } });
  } finally { await context.close(); }
}
// A change of shade too slight for the first look, as a new grey is
const FAINT = { block: 8, channel: 8, pixels: 4, gap: 5 };
// Two of them as pixels of one size, the shorter page's end empty
export function pixelsBoth(before, after) {
  const { width } = viewport, sides = [pixelsOf(before), pixelsOf(after)], size = Math.max(...sides.map((s) => s.length));
  const [a, b] = sides.map((s) => { if (s.length === size) return s; const whole = new Uint8Array(size); whole.set(s); return whole; });
  return { a, b, width, height: size / 4 / width };
}
// Where they differ. One page longer than the other differs there too
export function areasOf({ a, b, width, height }) {
  const areas = differingAreas(a, b, width, height);
  if (areas.length) return areas;
  const faint = differingAreas(a, b, width, height, FAINT);
  // White to the lightest grey: seen only where all of a place is another tint
  return faint.length ? faint : differingAreas(a, b, width, height, { ...FAINT, channel: 2, pixels: 60 });
}

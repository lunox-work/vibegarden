#!/usr/bin/env node
// Makes one known change at a time in frozen pages, and says whether the
// change engine tells of just that. No judge is needed: what was changed is
// known.
//
//   node scripts/known-changes.mjs make <pairs> --to <cases> [--two] [--seed 1] [--only <part of a pair's path>]
//   node scripts/known-changes.mjs say <cases> [--all] [--kind <kind>] [--src <checkout>]
//
// make: takes the page before of every pair scripts/judge.mjs keeps under the
// folder (one of each page), makes eight changes in it, one at a time, and
// keeps the parts and the picture from before and after each. --two makes two
// at once, in different parts of the page. Another --seed picks other things.
//
// say: asks the engine as it is now, in seconds, and counts per kind of change
//   right   told, and nothing else
//   extra   told, with more lines beside it
//   other   something is said, but not that
//   silent  nothing is said
// with the lines of those that aren't right (--all: of every one). --src: the
// matcher of another checkout, to hold two against each other.
//
// A few are never right: a change that shows nothing of itself, or that pushes
// something else past an edge. What counts is what an edit to the engine does
// to the numbers, and which cases it hides
import { execFile } from "node:child_process";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { options } from "./args.mjs";

const [verb, folder, ...argv] = process.argv.slice(2), { opt, flag } = options(argv), WORKERS = 5;
const WORDS = "Quite other words", NEW = "Newly put here";
const TELLS = { text: /Quite other words/i, colour: /colour changed/, size: /larger/, remove: /removed/, add: /added/, swap: /moved/, restyle: /colour changed|restyled/i, space: /more space above|moved \d+ px down/ };
const TWO = ["text+space", "remove+colour", "add+size", "swap+text", "restyle+remove", "space+remove", "size+swap", "colour+add"];
const run = promisify(execFile), self = fileURLToPath(import.meta.url);

// ---- In the page ----
// Something to change, picked by a seed among what a person can see. What is
// over it is only as tall as what is in it again, so the rest moves for it
function choose([kind, seed]) {
  let s = seed;
  const pick = (list) => { s = (s * 1103515245 + 12345) % 2147483648; return list[Math.floor((s / 2147483648) * list.length)]; };
  const box = (el) => el.getBoundingClientRect(), css = (el) => getComputedStyle(el), words = (el) => el.innerText?.replace(/\s+/g, " ").trim() ?? "";
  const shown = (el) => {
    const r = box(el), x = r.left + r.width / 2, y = r.top + r.height / 2;
    if (r.width < 12 || r.height < 8 || x < 0 || x > innerWidth || y < 0 || y > 3000) return false;
    scrollTo(0, Math.max(0, y - 400));
    const q = box(el), hit = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2);
    scrollTo(0, 0);
    return !!hit && (el.contains(hit) || hit.contains(el));
  };
  const all = [...document.body.querySelectorAll("*")].filter((el) => !el.closest("svg") && !["SCRIPT", "STYLE", "BR", "OPTION"].includes(el.tagName));
  // Words of its own, and not an icon's written as a word
  const worded = all.filter((el) => el.childNodes.length === 1 && el.firstChild.nodeType === 3 && /\p{L}{3}/u.test(words(el)) && words(el).length <= 60 && !/icon|symbol|material/i.test(css(el).fontFamily.split(",")[0]) && !/^[a-z]+(_[a-z]+)+$/.test(words(el)));
  const alike = (el) => [...(el.parentElement?.children ?? [])].filter((x) => x.tagName === el.tagName && x.className === el.className && css(x).position !== "absolute" && box(x).width > 0);
  const listed = all.filter((el) => { const n = alike(el).length; return n >= 2 && n <= 30 && !["TD", "TH", "TR", "SPAN", "P"].includes(el.tagName) && words(el).length >= 3 && box(el).height <= 500; });
  const from = {
    text: () => worded, colour: () => worded, size: () => worded.filter((el) => /^H[1-4]$/.test(el.tagName)), remove: () => listed, add: () => listed, swap: () => listed,
    restyle: () => all.filter((el) => { const c = css(el), r = box(el); return r.width >= 60 && r.width <= 900 && r.height >= 24 && r.height <= 500 && words(el) && c.display !== "inline" && (c.borderTopWidth !== "0px" || c.boxShadow !== "none") && c.backgroundColor !== "rgba(0, 0, 0, 0)"; }),
    space: () => all.filter((el) => el.previousElementSibling && ["SECTION", "DIV", "H2", "H3", "UL", "P"].includes(el.tagName) && css(el).display === "block" && css(el.parentElement).display === "block" && css(el).position === "static" && box(el).width > 300 && words(el)),
  }[kind]();
  let el = null;
  for (let n = 0; n < 40 && from.length && !el; n++) { const one = pick(from); if (shown(one)) el = one; }
  if (!el) return null;
  const free = (at) => { const { height } = box(at), was = at.style.height; at.style.setProperty("height", "auto", "important"); if (Math.abs(box(at).height - height) > 0.4) at.style.height = was; };
  if (["text", "size"].includes(kind)) free(el);
  for (let at = el.parentElement; at && at !== document.documentElement; at = at.parentElement) free(at);
  window.vgFirst = window.vgOne; window.vgOne = el; window.vgAlike = alike(el);
  return `${el.tagName.toLowerCase()} ${words(el).slice(0, 50)}`;
}
const apart = () => { const [a, b] = [window.vgFirst, window.vgOne]; return a !== b && !a.contains(b) && !b.contains(a) && a.parentElement !== b.parentElement; };
function change([kind, WORDS, NEW]) {
  const el = window.vgOne, css = getComputedStyle(el), set = (key, value) => el.style.setProperty(key, value, "important");
  if (kind === "text") el.firstChild.data = WORDS;
  if (kind === "colour") set("color", "rgb(200, 0, 120)");
  if (kind === "size") { set("font-size", `${parseFloat(css.fontSize) * 1.4}px`); set("line-height", "1.3"); }
  if (kind === "restyle") { set("background-color", "rgb(255, 225, 160)"); set("border-radius", "22px"); }
  if (kind === "space") set("margin-top", `${parseFloat(css.marginTop) + 40}px`);
  if (kind === "remove") el.remove();
  if (kind === "add") {
    const copy = el.cloneNode(true), walk = document.createTreeWalker(copy, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) if (/\p{L}{2}/u.test(walk.currentNode.data)) { walk.currentNode.data = NEW; break; }
    el.after(copy);
  }
  if (kind === "swap") {
    const other = window.vgAlike.find((x) => x !== el && x.innerText !== el.innerText), mark = document.createComment("");
    if (!other) return false;
    el.replaceWith(mark); other.replaceWith(el); mark.replaceWith(other);
  }
  return true;
}

// ---- Cases ----
async function pagesUnder(root) {
  const found = new Map();
  const look = async (dir) => {
    for (const e of (await readdir(dir, { withFileTypes: true })).filter((e) => (e.isDirectory() || e.isSymbolicLink()) && !e.name.startsWith(".") && e.name !== "look")) {
      const at = join(dir, e.name), page = relative(root, at).replace(/(^|\/)[0-9a-f]{7}-/, "$1");
      if (!(await readdir(at)).includes("before.html")) await look(at);
      else if (!found.has(page)) found.set(page, join(at, "before.html"));
    }
  };
  await look(root);
  return [...found].sort(([p], [q]) => (p < q ? -1 : 1));
}
async function makeShare(n) {
  const [{ launchBrowser }, { viewport }, { partsIn }] = await Promise.all(["browser", "change-capture", "change-elements"].map((name) => import(`../src/${name}.mjs`)));
  const browser = await launchBrowser({ installs: false }), seed = Number(opt("--seed", "1")), to = resolve(opt("--to")), only = opt("--only", "");
  for (const [i, [name, file]] of (await pagesUnder(resolve(folder))).filter(([page]) => page.includes(only)).entries()) {
    if (i % WORKERS !== n) continue;
    // Each image is drawn with the page, as in a compared one's picture
    const html = (await readFile(file, "utf8")).replace(/<img(?=[\s>])/g, '<img loading="eager" decoding="sync"');
    for (const [k, kinds] of (flag("--two") ? TWO : Object.keys(TELLS)).entries()) {
      const context = await browser.newContext({ viewport, reducedMotion: "reduce" }), page = await context.newPage(), [first, second] = kinds.split("+");
      const read = async () => {
        const height = Math.min(12000, await page.evaluate(() => document.documentElement.scrollHeight));
        return [await page.evaluate(`(${partsIn})(${JSON.stringify({ width: viewport.width, tallest: 12000 })})`), await page.screenshot({ fullPage: true, clip: { x: 0, y: 0, width: viewport.width, height }, animations: "disabled" })];
      };
      const made = async () => {
        await page.setContent(html);
        // A frozen page's links have no address, and one without isn't a link
        await page.evaluate(() => { for (const a of document.querySelectorAll("a:not([href])")) a.setAttribute("href", "#"); return document.fonts.ready.then(() => null); });
        const at = [await page.evaluate(choose, [first, 7919 * seed * (i + 1) + 104729 * (k + 1)])];
        if (!at[0]) return;
        const before = await read();
        if (!(await page.evaluate(change, [first, WORDS, NEW]))) return;
        if (second) {
          at.push(await page.evaluate(choose, [second, 31 * seed * (i + 1) + 1299709 * (k + 1)]));
          if (!at[1] || !(await page.evaluate(apart)) || !(await page.evaluate(change, [second, WORDS, NEW]))) return;
        }
        const after = await read(), dir = join(to, `${String(i).padStart(3, "0")}-${kinds}`);
        await mkdir(dir, { recursive: true });
        await Promise.all([writeFile(join(dir, "case.json"), JSON.stringify({ page: name, kinds, at, parts: [before[0], after[0]] })), writeFile(join(dir, "before.png"), before[1]), writeFile(join(dir, "after.png"), after[1])]);
      };
      await made();
      await context.close();
    }
  }
  await browser.close();
}
async function sayShare(n) {
  const src = (name) => import(pathToFileURL(join(resolve(opt("--src", join(self, "../.."))), "src", `${name}.mjs`)).href);
  const [{ areasOf, pixelsBoth }, { changesBetween }] = await Promise.all([src("change-capture"), src("change-match")]), out = [], root = resolve(folder), kind = opt("--kind", "");
  for (const [i, name] of (await readdir(root)).filter((x) => x.includes(kind)).sort().entries()) {
    if (i % WORKERS !== n) continue;
    const { page, kinds, at, parts } = JSON.parse(await readFile(join(root, name, "case.json"))), pixels = pixelsBoth(...await Promise.all(["before", "after"].map((side) => readFile(join(root, name, `${side}.png`))))), areas = areasOf(pixels);
    if (!areas.length) continue; // it shows nothing of itself
    const said = changesBetween(...parts, { pixels, areas }).flatMap((group) => group.lines.map(({ text }) => `${group.name}: ${text}`)), its = kinds.split("+");
    // Two that changed places may both be said to have moved
    const most = its.length + (its.includes("swap") && said.filter((line) => /moved/.test(line)).length > 1 ? 1 : 0);
    out.push({ name, page, kinds, at, said, state: !said.length ? "silent" : !its.every((one) => said.some((line) => TELLS[one].test(line))) ? "other" : said.length <= most ? "right" : "extra" });
  }
  process.stdout.write(JSON.stringify(out));
}

const share = opt("--share");
if (!folder || !["make", "say"].includes(verb) || (verb === "make" && !opt("--to"))) { console.error("make or say: see the top of scripts/known-changes.mjs"); process.exitCode = 1; }
else if (share) await (verb === "make" ? makeShare : sayShare)(Number(share));
else {
  // A share of them to each of a few processes: drawing and comparing keep a processor busy
  const shares = await Promise.all(Array.from({ length: WORKERS }, (_, n) => run(process.execPath, [self, verb, folder, ...argv, "--share", String(n)], { maxBuffer: 1 << 28 })));
  if (verb === "make") console.log(`${(await readdir(resolve(opt("--to")))).length} cases`);
  else {
    const all = shares.flatMap(({ stdout }) => JSON.parse(stdout)).sort((p, q) => (p.name < q.name ? -1 : 1)), STATES = ["right", "extra", "other", "silent"];
    for (const one of all) if (flag("--all") || one.state !== "right") console.log(`${one.name}  ${one.page}  ${one.state}  (${one.at.join(" + ")})\n${one.said.map((line) => `    ${line}`).join("\n")}`);
    const row = (name, its) => console.log(`${name.padEnd(16)}${STATES.map((state) => `${its.filter((x) => x.state === state).length} ${state}`).join(", ")}`);
    for (const kinds of new Set(all.map((x) => x.kinds))) row(kinds, all.filter((x) => x.kinds === kinds));
    row("all", all);
  }
}

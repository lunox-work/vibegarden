// What a maintainer is given: one page of a project's newest visible changes
// beside its tree, or the comment for a pull request. Both are text a person
// reads before anybody else does.
import { fontCss } from "../../src/font.mjs";
import { SCENE, drawing } from "./morph.mjs";
import { clean } from "./words.mjs";

const HOME = "https://github.com/lunox-work/vibegarden";
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const day = (at) => new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
// "/settings/display" as people say it: Settings › Display
export const pageName = (path) => path.split("/").filter(Boolean).map((part) => { const word = part.replace(/^[:[{.]+|[\]}?*]+$/g, "").replace(/[-_]+/g, " "); return word[0]?.toUpperCase() + word.slice(1); }).join(" › ") || "Home";
const many = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;

// First the newest of those anybody would notice (4 or 5), which its maintainer
// remembers best, else the clearest there is; then the newest
export function inOrder(changes) {
  const first = changes.find((c) => c.clear >= 4) ?? changes.reduce((best, c) => (c.clear > (best?.clear ?? 0) ? c : best), null);
  return first ? [first, ...changes.filter((c) => c !== first)] : [];
}

const STYLE = `
:root{--ink:#1f2a24;--soft:#5b6760;--line:#dfe4dc;--ground:#f6f7f2;--card:#fff;--leaf:#2c6b45;--lit:#e8a317;color-scheme:light}
*{box-sizing:border-box}
[hidden]{display:none!important}
body{margin:0;background:var(--ground);color:var(--ink);font:400 17px/1.5 Overpass,system-ui,sans-serif}
a{color:var(--leaf);text-underline-offset:3px}
:focus-visible{outline:3px solid var(--lit);outline-offset:2px;border-radius:4px}
.all{display:grid;grid-template-columns:minmax(300px,34vw) minmax(0,1fr);max-width:1560px;margin:auto}
aside{position:sticky;top:0;height:100vh;height:100dvh;display:flex;align-items:center;padding:20px 0 20px 24px}
.tree{position:relative;width:min(100%,calc((100dvh - 40px)*var(--shape)));aspect-ratio:var(--shape)}
.tree img{display:block;width:100%;height:100%;border-radius:14px}
.spot{position:absolute;width:0;height:0;opacity:0;transition:opacity .35s}
.spot.on{opacity:1}
.spot::before{content:"";position:absolute;left:-15px;top:-15px;width:30px;height:30px;border-radius:50%;border:3px solid var(--lit);background:#e8a31733}
.spot span{position:absolute;left:0;top:19px;transform:translateX(-50%);white-space:nowrap;background:var(--ink);color:#fff;font-size:13px;line-height:1;padding:6px 8px 4px;border-radius:6px}
.spot .off{visibility:hidden}
.spot.left span{transform:none;left:-15px}.spot.right span{transform:none;left:auto;right:-15px}
main{padding:40px 32px 80px;min-width:0}
h1{font-size:clamp(27px,3.2vw,40px);line-height:1.15;margin:0 0 10px;font-weight:750;text-wrap:balance}
.lead{margin:0 0 36px;color:var(--soft);max-width:62ch}
article{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:22px;margin:0 0 28px}
h2{font-size:22px;line-height:1.3;margin:0 0 6px;font-weight:650;max-width:46ch;text-wrap:pretty}
.from{margin:0 0 16px;color:var(--soft);font-size:15px;overflow-wrap:anywhere}
.stage{position:relative;border:1px solid var(--line);border-radius:9px;overflow:hidden;background:#fff}
.stage img,.stage canvas{display:block;width:100%;height:auto}
.stage canvas{position:absolute;inset:0;height:100%}
.bar{display:flex;align-items:center;gap:12px;margin-top:12px;font-size:15px}
.bar b{font-weight:500;color:var(--soft)}.bar b.on{color:var(--leaf);font-weight:700}
.bar input{flex:1;min-width:0;accent-color:var(--leaf);height:28px;margin:0;cursor:pointer}
.bar button{font:inherit;color:var(--ink);background:none;border:1px solid var(--line);border-radius:8px;min-width:76px;height:36px;padding:2px 12px 0;cursor:pointer}
.bar button:hover{background:var(--ground)}
footer{color:var(--soft);font-size:15px;max-width:66ch}
@media(max-width:860px){.all{display:block}aside{position:static;height:auto;padding:16px 16px 0}.tree{width:100%;max-width:460px;margin:auto}main{padding:24px 16px 56px}article{padding:16px}}
`;

// Turns by itself while it is on screen, unless stopped, taken hold of, or the
// person asked their computer for less motion
const SCRIPT = `
const still = matchMedia("(prefers-reduced-motion: reduce)").matches, spots = [...document.querySelectorAll(".spot")];
// The page pictured has its name first; another's only where it covers none
const light = (paths) => {
  const named = [];
  for (const spot of spots) spot.classList.toggle("on", paths.includes(spot.dataset.path));
  for (const path of paths) {
    const word = spots.find((spot) => spot.dataset.path === path)?.firstElementChild;
    if (!word) continue;
    const r = word.getBoundingClientRect(), covers = named.some((n) => r.left < n.right + 3 && r.right > n.left - 3 && r.top < n.bottom + 2 && r.bottom > n.top - 2);
    word.classList.toggle("off", covers);
    if (!covers) named.push(r);
  }
};
const cards = [...document.querySelectorAll("article")].map((card, i) => {
  const { moves, paths } = CHANGES[i], [before, after] = card.querySelectorAll("img"), canvas = card.querySelector("canvas"), range = card.querySelector("input"), button = card.querySelector("button"), words = card.querySelectorAll(".bar b");
  let at = 0, heading = 1, playing = !still, seen = false, rest = 0, last = 0, frame = 0, scene = null, coming = null;
  const show = () => {
    const t = at * at * (3 - 2 * at);
    if (scene) { cmpDraw(canvas, scene, t); canvas.hidden = false; }
    range.value = Math.round(at * 1000);
    range.setAttribute("aria-valuetext", at <= 0 ? "Before" : at >= 1 ? "After" : Math.round(at * 100) + "% of the way to after");
    words[0].classList.toggle("on", at < 0.5);
    words[1].classList.toggle("on", at >= 0.5);
  };
  const ready = () => coming ??= sceneOf([before.src, after.src], moves).then((made) => { scene = made; show(); });
  const say = () => { button.textContent = playing ? "Pause" : "Play"; };
  const step = (now) => {
    frame = 0;
    if (!seen || !playing) return;
    if (now >= rest && scene) {
      at = clamp(at + heading * Math.min(50, now - last) / CMP_TURN, 0, 1);
      if (at === (heading > 0 ? 1 : 0)) { heading = -heading; rest = now + CMP_REST; }
      show();
    }
    last = now;
    frame = requestAnimationFrame(step);
  };
  const go = () => { if (!frame && seen && playing) { last = performance.now(); rest = Math.max(rest, last + 700); frame = requestAnimationFrame(step); } };
  range.oninput = () => { playing = false; say(); at = range.value / 1000; ready(); show(); };
  button.onclick = () => { playing = !playing; say(); go(); };
  new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (seen) { ready(); go(); } }, { threshold: 0.35 }).observe(card.querySelector(".stage"));
  say();
  show();
  return { card, paths };
});
// The tree shows the pages of the change nearest the middle of the window
let lit = null, asked = false;
const follow = () => {
  asked = false;
  const middle = innerHeight * 0.45, far = ({ card }) => { const r = card.getBoundingClientRect(); return r.top > middle ? r.top - middle : Math.max(0, middle - r.bottom); };
  const near = cards.reduce((a, b) => (far(b) < far(a) ? b : a));
  if (near !== lit) light((lit = near).paths);
};
addEventListener("scroll", () => { if (!asked) { asked = true; requestAnimationFrame(follow); } }, { passive: true });
addEventListener("resize", () => { lit = null; follow(); });
follow();
`;

// changes: [{ title, commit, by, at, sentence, path, paths, pictures: [before, after], size: [w, h], moves }]
export function pageOf({ owner, repo, branch, changes, looked, tree, treeImage }) {
  const link = `https://github.com/${owner}/${repo}`, name = `${owner}/${repo}`;
  // A title's own number is the way to it: GitHub leads an issue's to the pull request
  const titled = ({ title, commit }) => { const pr = /\(#(\d+)\)\s*$/.exec(title); return `<a href="${link}/${pr ? `pull/${pr[1]}` : `commit/${commit}`}">${esc(title)}</a>`; };
  const cards = changes.map((c, i) => `<article>
<h2>${esc(c.sentence)}</h2>
<p class="from">${titled(c)}<br>${esc(pageName(c.path))}${c.paths.length > 1 ? `, and its code is on ${many(c.paths.length - 1, "more page")}` : ""} · ${esc(c.by)} · ${day(c.at)}</p>
<div class="stage"><img src="${c.pictures[0]}" width="${c.size[0]}" height="${c.size[1]}" alt="${esc(`${pageName(c.path)} before the change`)}"><img src="${c.pictures[1]}" alt="${esc(`${pageName(c.path)} after the change: ${c.sentence}`)}" hidden><canvas hidden aria-hidden="true"></canvas></div>
<div class="bar"><button type="button" aria-label="Play or pause change ${i + 1}">Play</button><b>Before</b><input type="range" min="0" max="1000" value="0" aria-label="From before to after"><b>After</b></div>
</article>`).join("\n");
  const spots = tree ? Object.entries(tree.spots).filter(([, [x, y]]) => x > 0 && x < 1 && y > 0 && y < 1) : [];
  const side = tree ? `<aside><div class="tree" style="--shape:${tree.width}/${tree.height}"><img src="${treeImage}" alt="${esc(`${name} drawn as a tree, a branch for each of its pages`)}">${spots.map(([path, [x, y]]) => `<div class="spot${x < 0.2 ? " left" : x > 0.8 ? " right" : ""}" data-path="${esc(path)}" style="left:${(x * 100).toFixed(2)}%;top:${(y * 100).toFixed(2)}%"><span>${esc(pageName(path))}</span></div>`).join("")}</div></aside>` : "";
  const data = JSON.stringify(changes.map(({ moves, paths, path }) => ({ moves, paths: [...new Set([path, ...paths])] }))).replace(/</g, "\\u003c");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${esc(`${name}: ${many(changes.length, "recent change")}, before and after`)}</title>
<style>${fontCss()}${STYLE}${tree ? "" : ".all{display:block;max-width:1000px}"}</style></head>
<body><div class="all">${side}<main>
<h1>What changed on ${esc(repo)}’s pages lately</h1>
<p class="lead">The newest ${many(changes.length, "change")} you can see, out of the last ${looked} that touched a page${branch ? ` on ${esc(branch)}` : ""}. Each picture turns from before to after.${tree ? " The tree is your app: the pages a change’s code is on light up as you scroll." : ""}</p>
${cards}
<footer>Unofficial, and not made by the ${esc(repo)} project. <a href="${HOME}">Vibegarden</a> ran the app at each version and took the pictures; an AI model wrote the sentence over each from what the pictures show.</footer>
</main></div>
<script>${`(() => {\n"use strict";\nconst CHANGES = ${data};\n${drawing()}\n${SCENE}\n${SCRIPT}})();`.replace(/<\/(script)/gi, "<\\/$1")}</script>
</body></html>
`;
}

// A page's name as it may stand in a comment: its path is from a stranger's
// code, so only what a name needs stays, and nothing GitHub makes a link of
export const named = (path) => clean(pageName(path)).replace(/https?:|www\./gi, "").replace(/[^\p{L}\p{N} ›&'’.,+-]/gu, "").trim().slice(0, 60) || "A page";
const PICTURED = 3, NAMED = 5;
// Which pages get a picture, the likeliest first: one that only shows again
// what stands on one before it, as a menu does, is named and not pictured
export function pictured(pages) {
  const shown = [], said = new Set();
  for (const page of pages) {
    if (shown.length >= PICTURED) break;
    if (shown.length && page.kind !== "new" && page.lines.every((l) => said.has(l.text))) continue;
    for (const l of page.lines) said.add(l.text);
    shown.push(page);
  }
  return shown;
}
// The pages of a comment, what is seen of each, and its last lines. No link but
// its pictures. pages: as in take.json; differ: every path; picture: where the
// i-th one is; more: what else it says, before its last lines
export function bodyOf({ pages, differ }, last, picture = pictureName, more = "") {
  const shown = pictured(pages), rest = [...new Set(differ.filter((path) => !shown.some((p) => p.path === path)).map(named))];
  const blocks = shown.map((page, i) => {
    const { demo, samples } = page.opened ?? {}, how = [demo && "a demo login", samples && "sample data"].filter(Boolean).join(" and ");
    return `**${named(page.path)}** ${page.kind === "new" ? "is new" : "looks different"}${how ? `, opened with ${how}` : ""}.\n\n![${named(page.path)}, ${page.kind === "new" ? "a new page" : "before and after"}](${picture(i)})`;
  });
  return `${blocks.join("\n\n")}
${rest.length ? `\nAlso different: ${rest.slice(0, NAMED).join(", ")}${rest.length > NAMED ? ` and ${rest.length - NAMED} more` : ""}\n` : ""}${more ? `\n${more}\n` : ""}
<sub>${last}</sub>
`;
}
// The one a person posts by hand says how to say no to another
export const commentOf = (found) => bodyOf(found, "This is generated from the pull request's commits and checked by a person. It is free for selected open source repositories.<br>Not useful here? React with 👎 and we won't comment on this repository again.");
export const pictureName = (i) => `before-and-after${i ? `-${i + 1}` : ""}.png`;

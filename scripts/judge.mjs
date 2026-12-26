#!/usr/bin/env node
// Lays the before and after of real changes out for somebody to judge, and
// says again what the engine makes of them after each change to it.
//
//   node scripts/judge.mjs take --app <copy of an app's repository> --to <folder> [--n 8] [--pages 1] [--role guest] [--only <file.json>] [--times]
//   node scripts/judge.mjs say <folder> [--parts] [--accept] [--all]
//   node scripts/judge.mjs crop <pair> <before|after> <x> <y> <w> <h> <file.png>
//
// take: opens the newest --n changes that have a page, as a garden does, and
// keeps each pair in a folder of its own: both frozen pages, their parts,
// their pictures, look/*.png (the same stretch of both, before over after,
// wherever a pixel differs enough for a screen to show it) and engine.json (what the engine says). --only:
// [{ commit, path, truth }], just those; truth is kept apart in truth.json.
// --times: what the time went to, by the work log's phases
//
// say: compares every pair kept under the folder again with the code as it is
// now, with no version started, and prints the lines that are not as they were
// accepted last. --parts: the parts read again off the frozen page too, for a
// change to change-elements.mjs. --accept keeps the new lines. --all prints
// every pair's lines
//
// The app's own repository gets worktrees while it runs: use a copy, outside
// this repository.
import { execFile } from "node:child_process";
import { mkdir, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { deflateSync, crc32 } from "node:zlib";
import { options } from "./args.mjs";
import { launchBrowser } from "../src/browser.mjs";
import { areasOf, drawnAlike, pixelsBoth, shotOf, viewport } from "../src/change-capture.mjs";
import { partsIn } from "../src/change-elements.mjs";
import { changesBetween } from "../src/change-match.mjs";
import { pixelsOf } from "../src/change-shot.mjs";
import { createStore, digest } from "../src/change-store.mjs";
import { LOCALE_PARAM } from "../src/locale.mjs";

const [verb, ...argv] = process.argv.slice(2), { opt, flag } = options(argv);
const json = (file) => readFile(file, "utf8").then(JSON.parse), save = (file, value) => writeFile(file, `${JSON.stringify(value, null, 1)}\n`);
const SIDES = ["before", "after"];

// ---- Pictures ----
function png(rgba, width) {
  const height = rgba.length / 4 / width, raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0, o = 0; y < height; y++) { o++; for (let x = 0; x < width; x++) { const i = (y * width + x) * 4; raw[o++] = rgba[i]; raw[o++] = rgba[i + 1]; raw[o++] = rgba[i + 2]; } }
  const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]), size = Buffer.alloc(4), sum = Buffer.alloc(4); size.writeUInt32BE(data.length); sum.writeUInt32BE(crc32(body)); return Buffer.concat([size, body, sum]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(width); head.writeUInt32BE(height, 4); head.set([8, 2], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
const TALL = 700;
async function looks(dir, { a, b, width, height }) {
  await rm(join(dir, "look"), { recursive: true, force: true });
  await mkdir(join(dir, "look"), { recursive: true });
  const row = width * 4, differs = (y) => { for (let i = y * row; i < (y + 1) * row; i++) if (Math.abs(a[i] - b[i]) > 2) return true; return false; };
  let n = 0;
  for (let y = 0; y < height;) {
    if (!differs(y)) { y++; continue; }
    // With what stands over it, for its place on the page
    const from = Math.max(0, Math.min(y - 60, height - TALL)), rule = new Uint8Array(row * 12).fill(255);
    for (let i = 0; i < rule.length; i += 4) rule[i + 1] = 0; // magenta between the two
    const cut = (side) => side.subarray(from * row, Math.min(height, from + TALL) * row);
    await writeFile(join(dir, "look", `${String(n++).padStart(2, "0")}-y${from}.png`), png(Buffer.concat([cut(a), rule, cut(b)]), width));
    y = from + TALL;
  }
  return n;
}

// ---- What the engine says ----
const said = (engine) => (engine.alike ? [`(${engine.alike})`] : engine.groups.flatMap((g) => g.lines.map((l) => `${g.name}: ${l.text}`)));
async function engineOf(dir) {
  const [texts, parts] = await Promise.all([Promise.all(SIDES.map((s) => readFile(join(dir, `${s}.html`), "utf8"))), Promise.all(SIDES.map((s) => json(join(dir, `${s}.parts.json`))))]);
  if (drawnAlike(...texts)) return { alike: "same", areas: [], groups: [] };
  const pixels = pixelsBoth(...await Promise.all(SIDES.map((s) => readFile(join(dir, `${s}.png`))))), areas = areasOf(pixels);
  const groups = areas.length ? changesBetween(...parts, { pixels, areas }) : [];
  return groups.length ? { areas, groups } : { alike: "same", areas: [], unsaid: areas, groups: [] };
}
async function partsAgain(browser, dir) {
  for (const side of SIDES) {
    const context = await browser.newContext({ viewport, reducedMotion: "reduce" }), page = await context.newPage(), was = await json(join(dir, `${side}.parts.json`));
    await page.setContent((await readFile(join(dir, `${side}.html`), "utf8")).replace(/<img(?=[\s>])/g, '<img loading="eager" decoding="sync"'));
    await page.evaluate(() => Promise.race([document.fonts.ready, new Promise((done) => setTimeout(done, 5000))]));
    // A frozen page's links have no address, and one without isn't a link
    await page.evaluate(() => { for (const a of document.querySelectorAll("a:not([href])")) a.setAttribute("href", "#"); });
    const parts = await page.evaluate(`(${partsIn})(${JSON.stringify({ width: viewport.width, tallest: 12000 })})`);
    await save(join(dir, `${side}.parts.json`), { ...parts, ...(was.nofonts ? { nofonts: true } : {}) });
    await context.close();
  }
}

if (verb === "take") {
  const app = resolve(opt("--app")), to = resolve(opt("--to")), role = opt("--role", "guest"), only = opt("--only") ? await json(opt("--only")) : null;
  const [{ buildChanges }, { addressesInCode }, { buildGraph }, { everyView, pagesOf }, { scanRepository }, { DEMO_WAYS, createVisualHistory }, { createWorkLog }] = await Promise.all(["changes", "code-addresses", "graph", "pages", "scan", "visual-history", "work-log"].map((name) => import(`../src/${name}.mjs`)));
  const scan = await scanRepository(app), graph = buildGraph({ repoName: basename(app), scan, configRoles: role === "guest" ? [] : [{ name: role }] });
  // A pattern's page (/:locale/orders) at the first address the code has for it, as a garden opens it
  const found = await addressesInCode(scan), at = (path) => found.get(path)?.[0];
  for (const page of everyView(graph)) if (at(page.path)) page.sketch = { ...page.sketch, url: `http://localhost${at(page.path)}` };
  const patternOf = (path) => [...found].find(([, list]) => list.includes(path))?.[0] ?? [...found.keys()].find((x) => LOCALE_PARAM.test(x.split("/")[1]) && x.replace(/^\/[^/]+/, "") === path.replace(/\/$/, "")) ?? path;
  const pages = pagesOf(graph, role).map((x) => x.path).filter((path) => !/[:*[\]]/.test(path) || at(path)), kept = join(to, ".garden");
  const { changes } = await buildChanges({ app, scan, dir: join(kept, "changes") });
  // An app in a folder of its repository: a version is the whole of it
  const root = (await promisify(execFile)("git", ["-C", app, "rev-parse", "--show-toplevel"])).stdout.trim(), inside = relative(await realpath(root), await realpath(app));
  const log = createWorkLog({ max: 5000 }), visual = createVisualHistory({ repo: root, ...(inside ? { app: inside } : {}), out: kept, log, scan: () => scan, ways: () => DEMO_WAYS, history: async () => ({ changes }), soFar: () => ({ changes, full: true }), push: () => {}, compareMs: 240_000 });
  const wanted = only ? only.map(({ commit, path, truth }) => ({ change: changes.find((c) => c.recipe?.commit?.startsWith(commit)), commit, path: patternOf(path), truth }))
    : changes.filter((c) => c.recipe?.commit).map((change) => ({ change, paths: Object.keys(change.byPage ?? {}).filter((path) => pages.includes(path)) })).filter((x) => x.paths.length).slice(0, Number(opt("--n", "8")))
      .flatMap(({ change, paths }) => paths.slice(0, Number(opt("--pages", "1"))).map((path) => ({ change, path })));
  const store = createStore(join(kept, "compare")), printed = new Map();
  let browser = null;
  for (const { change, commit, path, truth } of wanted) {
    const rev = change?.recipe.commit.slice(0, 7) ?? commit, name = `${rev}${path.replace(/\W+/g, "-").replace(/-$/, "") || "-home"}`, dir = join(to, name);
    if (!change) { console.log(`${name}: not among the changes`); continue; }
    if (await json(join(dir, "engine.json")).catch(() => null)) continue;
    const began = performance.now(), { status, body } = await visual.compare({ header: visual.token, search: new URLSearchParams({ id: change.id, path, role }), graph });
    const secs = `${((performance.now() - began) / 1000).toFixed(1)} s`;
    if (!body?.before?.html || !body?.after?.html) { console.log(`${name}: ${status} ${SIDES.map((s) => body?.[s]?.reason ?? (body?.[s]?.html ? "ok" : "none")).join(" / ")}${body?.kind ? ` (${body.kind})` : ""} ${secs}`); continue; }
    await mkdir(dir, { recursive: true });
    // The parts are kept by the page's own print
    for (const name of await readdir(join(kept, "compare", "html"))) { const hash = name.slice(0, -3); if (!printed.has(hash)) printed.set(hash, digest(await store.html(hash))); }
    for (const side of SIDES) {
      await writeFile(join(dir, `${side}.html`), body[side].html);
      const print = digest(body[side].html), hash = [...printed].find(([, its]) => its === print)[0];
      await writeFile(join(dir, `${side}.parts.json`), JSON.stringify(await store.parts(hash)));
    }
    browser ??= await launchBrowser({ installs: false });
    const pictures = await Promise.all(SIDES.map((side) => shotOf(browser, body[side].html)));
    await Promise.all(SIDES.map((side, i) => writeFile(join(dir, `${side}.png`), pictures[i])));
    const n = await looks(dir, pixelsBoth(...pictures)), engine = await engineOf(dir);
    await save(join(dir, "meta.json"), { app: basename(app), commit: change.recipe.commit, title: change.title, path, partial: SIDES.filter((s) => body[s].partial), said: body.alike ?? null });
    if (truth) await save(join(dir, "truth.json"), truth);
    await save(join(dir, "engine.json"), engine);
    console.log(`${name}: ${n} looks, ${secs}\n${said(engine).map((l) => `    ${l}`).join("\n")}`);
  }
  // Where the time went, all of them together
  if (flag("--times")) console.log(log.view().totals.map(({ name, kind, ms, n }) => `${(ms / 1000).toFixed(1).padStart(7)} s  ${String(n).padStart(4)} ×  ${name} (${kind})`).join("\n"));
  await Promise.all([visual.close(), browser?.close()]);
} else if (verb === "say") {
  const find = async (dir) => { const all = await readdir(dir, { withFileTypes: true }); return all.some((e) => e.name === "engine.json") ? [dir] : (await Promise.all(all.filter((e) => e.isDirectory() && e.name !== ".garden").map((e) => find(join(dir, e.name))))).flat(); };
  const dirs = (await find(resolve(argv[0]))).sort(), browser = flag("--parts") ? await launchBrowser({ installs: false }) : null;
  let other = 0;
  // Reading pictures keeps a processor busy: a share of the pairs to each of a few processes
  const share = Math.ceil(dirs.length / Math.min(5, dirs.length || 1)), fresh = new Map();
  await Promise.all(Array.from({ length: Math.ceil(dirs.length / share) }, async (_, i) => {
    const mine = dirs.slice(i * share, (i + 1) * share);
    if (browser) for (const dir of mine) await partsAgain(browser, dir);
    const { stdout } = await promisify(execFile)(process.execPath, [fileURLToPath(import.meta.url), "engine", ...mine], { maxBuffer: 1 << 28 });
    for (const [dir, engine] of Object.entries(JSON.parse(stdout))) fresh.set(dir, engine);
  }));
  for (const dir of dirs) {
    const was = said(await json(join(dir, "engine.json"))), engine = fresh.get(dir), now = said(engine), name = `${basename(dirname(dir))}/${basename(dir)}`;
    const gone = was.filter((l) => !now.includes(l)), came = now.filter((l) => !was.includes(l));
    if (gone.length || came.length) other++;
    if (flag("--all")) console.log(`${name}\n${now.map((l) => `  ${came.includes(l) ? "+" : " "} ${l}`).join("\n")}`);
    else if (gone.length || came.length) console.log(`${name}\n${[...gone.map((l) => `  - ${l}`), ...came.map((l) => `  + ${l}`)].join("\n")}`);
    if (flag("--accept")) await save(join(dir, "engine.json"), engine);
  }
  await browser?.close();
  console.log(`${dirs.length} pairs, ${other} not as accepted`);
} else if (verb === "engine") { // what say asks of itself
  const all = {};
  for (const dir of argv) all[dir] = await engineOf(dir);
  process.stdout.write(JSON.stringify(all));
} else if (verb === "crop") {
  const [dir, side, ...rest] = argv, [x, y, w, h] = rest.slice(0, 4).map(Number), all = pixelsOf(await readFile(join(dir, `${side}.png`))), width = viewport.width, out = [], times = Math.max(1, Math.min(6, Math.floor(1200 / w)));
  for (let j = y; j < Math.min(y + h, all.length / 4 / width); j++) for (let n = 0; n < times; n++) for (let i = x; i < Math.min(x + w, width); i++) for (let m = 0; m < times; m++) out.push(...all.subarray((j * width + i) * 4, (j * width + i) * 4 + 4));
  await writeFile(rest[4], png(Uint8Array.from(out), (Math.min(x + w, width) - x) * times));
} else { console.error("take, say or crop: see the top of scripts/judge.mjs"); process.exitCode = 1; }

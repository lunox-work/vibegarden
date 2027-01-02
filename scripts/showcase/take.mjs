// The part of a showcase that runs the app: its newest changes opened before
// and after, and its tree with a picture of each page. Leaves pictures and
// take.json in a folder, and nothing else of the app's.
// Run by itself, in a container or with a bare environment: node take.mjs <job.json>
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, delimiter, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { launchBrowser } from "../../src/browser.mjs";
import { areasOf, pixelsBoth, shotOf } from "../../src/change-capture.mjs";
import { createPackages, nearestModules } from "../../src/change-packages.mjs";
import { buildChanges } from "../../src/changes.mjs";
import { addressesInCode } from "../../src/code-addresses.mjs";
import { buildGraph } from "../../src/graph.mjs";
import { everyView, pagesOf } from "../../src/pages.mjs";
import { applyPictures, keyOf, takePictures, wantedPictures, withParts, writePictures } from "../../src/pictures.mjs";
import { renderHtml } from "../../src/render.mjs";
import { scanRepository } from "../../src/scan.mjs";
import { DEMO_WAYS, createVisualHistory } from "../../src/visual-history.mjs";
import { createWorkLog } from "../../src/work-log.mjs";
import { installApp, installCommands, lockHash, lockOf, managerCommand, namedManager } from "../../test/corpus/fetch.mjs";
import { devServer } from "../../test/corpus/open.mjs";
import { appFolder } from "./app-folder.mjs";
import { boxOf, firstScreen, frameOf, steadyLines } from "./pair.mjs";
import { fetchSource, gitIn } from "./source.mjs";

// How far back it looks for changes that can be seen, how many of a change's
// pages it opens, and how many of those that differ are kept to choose from
// How long a comparison may take: an older version's packages are installed in
// it, and nobody waits at a screen
const LOOK_BACK = 60, PAGES = 6, KEEP = 3, COMPARE_MS = 600_000;
const say = (text) => console.error(text);

// The package manager on the path for the older versions' packages too, which
// are installed with it by its name: in the work folder, where this computer
// or container has none
async function manager({ name, version }, work) {
  if (!["pnpm", "yarn"].includes(name) || await promisify(execFile)(name, ["--version"], { cwd: work }).then(() => true, () => false)) return;
  const at = join(work, "tools");
  await promisify(execFile)("npm", ["install", "--global", "--prefix", at, `${name}@${version}`, "--no-audit", "--no-fund", "--loglevel=error"], { cwd: work, timeout: 300_000 }).catch((error) => { throw new Error(`${name} didn't install: ${String(error.stderr).split("\n")[0]}`); });
  process.env.PATH = [join(at, "bin"), process.env.PATH].join(delimiter);
}

// Its packages. Corepack can't start some versions a project names (pnpm 12),
// and a container has npm alone: through npx then, as vibegarden init does
async function install(repo, folder, work) {
  const named = namedManager(repo, folder), lock = lockOf(repo, folder), mark = join(lock.dir, "node_modules", ".showcase-lock"), hash = await lockHash(lock);
  await manager(named ?? { name: lock.manager, version: "latest" }, work);
  if ((await readFile(mark, "utf8").catch(() => "")) === hash) return;
  const first = await installApp(repo, folder, work);
  if (!first.ok) {
    const { name, version } = named ?? { name: lock.manager, version: "latest" };
    if (!["pnpm", "yarn"].includes(name)) throw new Error(`its packages didn't install: ${first.why}`);
    const cache = join(work, "cache"), home = await mkdtemp(join(cache, "home-")), [, args] = installCommands(name, cache)[0];
    const through = (npm) => promisify(execFile)("npx", ["-y", `${name}@${version}`, ...args], { cwd: lock.dir, maxBuffer: 1 << 26, timeout: 600_000, env: { ...process.env, HOME: home, CI: "1", npm_config_cache: npm, npm_config_engine_strict: "false" } });
    try {
      // Once more with the manager fetched anew: a download cut short leaves a
      // program that ends at once and says nothing
      await through(join(cache, "npm")).catch(async () => { const anew = await mkdtemp(join(cache, "npm-")); try { await through(anew); } finally { await rm(anew, { recursive: true, force: true }); } });
    } catch (error) { throw new Error(`its packages didn't install: ${`${error.stdout ?? ""}\n${error.stderr ?? ""}`.split("\n").find((l) => /ERR|rror/.test(l)) ?? `${name} ${version} ended with ${error.signal ?? error.code}`}`); } finally { await rm(home, { recursive: true, force: true }); }
  }
  await writeFile(mark, hash);
}

const pngsIn = (turn) => turn.pictures.map((src) => Buffer.from(src.split(",")[1], "base64"));
const linesIn = (body) => (body.groups ?? []).flatMap((g) => g.lines.map((l) => ({ text: `${g.name}: ${l.text}`, before: l.before, after: l.after }))).slice(0, 40);
// With a login or rows the app's own people never made, which is said beside it
const openedAs = ({ before, after }) => ({ demo: [before, after].some((side) => side?.as === "demo"), samples: [before, after].some((side) => side?.samples) });
// A page with one side
async function alone(path, body) {
  const browser = await launchBrowser({ installs: false });
  try {
    const png = await shotOf(browser, body.after.html), { width, height } = pixelsBoth(png, png), box = firstScreen({ width, height });
    return { path, kind: "new", box, was: 0, moves: [], pngs: [png], size: [width, height], lines: [], opened: openedAs(body) };
  } finally { await browser.close(); }
}

async function takeChanges({ repo, app, to, kept, want, only }) {
  const scan = await scanRepository(app), graph = buildGraph({ repoName: basename(repo), scan, configRoles: [] });
  // A pattern's page (/orders/:id) at the first address the code has for it, as a garden opens it
  const found = await addressesInCode(scan), at = (path) => found.get(path)?.[0];
  for (const page of everyView(graph)) if (at(page.path)) page.sketch = { ...page.sketch, url: `http://localhost${at(page.path)}` };
  const open = new Set(pagesOf(graph, "guest").map((x) => x.path).filter((path) => !/[:*[\]]/.test(path) || at(path)));
  const { changes } = await buildChanges({ app, scan, dir: join(kept, "changes") });
  const inside = relative(await realpath(repo), await realpath(app));
  const opening = (out, more = {}) => createVisualHistory({ repo, ...(inside ? { app: inside } : {}), out, ...more, log: createWorkLog({ max: 5000 }), scan: () => scan, ways: () => DEMO_WAYS, history: async () => ({ changes }), soFar: () => ({ changes, full: true }), push: () => {}, compareMs: COMPARE_MS });
  let visual = opening(kept);
  const git = async (...args) => (await promisify(execFile)("git", ["-C", repo, ...args], { maxBuffer: 1 << 26 })).stdout.trim();
  const listed = changes.filter((c) => c.recipe?.commit && (!only || c.recipe.commit === only)).map((change) => ({ change, commit: change.recipe.commit, paths: Object.keys(change.byPage ?? {}) }));
  const queue = listed.map((x) => ({ ...x, tries: x.paths.filter((path) => open.has(path)).slice(0, PAGES) })).filter((x) => x.tries.length).slice(0, only ? 1 : LOOK_BACK);
  const seen = [], alike = [], failed = [];
  try {
    for (const { change, commit, paths, tries } of queue) {
      if (seen.length >= want) break;
      const title = await git("show", "-s", "--format=%s", commit), shown = [], whys = [];
      const ask = async (path, more = {}) => (await visual.compare({ header: visual.token, search: new URLSearchParams({ id: change.id, path, role: "guest", ...more }), graph })).body;
      // The first page says which versions run; the others then open in them together
      const look = async (path) => {
        const body = await ask(path).catch((error) => ({ error: error.message }));
        // A page that is new has only an after
        if (only && body?.before?.absent && body.after?.html) { shown.push(await alone(path, body)); return; }
        if (!body?.before?.html || !body?.after?.html) { whys.push(body?.error ?? body?.before?.reason ?? body?.after?.reason ?? "didn't open"); return; }
        if (body.alike) return;
        const turn = await ask(path, { moving: "1" });
        if (turn?.pictures?.length !== 2) return;
        const pngs = pngsIn(turn), pixels = pixelsBoth(...pngs), box = boxOf(areasOf(pixels), pixels), lines = linesIn(body);
        if (box) shown.push({ path, kind: "changed", box, was: box.y, moves: turn.moves, pngs, size: [pixels.width, pixels.height], lines, opened: openedAs(body) });
      };
      await look(tries[0]);
      // In a pull request one page that won't open says nothing of the next
      if (!whys.length || only) await Promise.all(tries.slice(1).map(look));
      if (only && shown.some((p) => p.kind === "changed")) {
        say("  looking at both versions a second time");
        // The same packages, and nothing else of the first look
        await visual.close();
        visual = opening(join(kept, "again"), { packages: createPackages(kept, { installed: () => nearestModules(app) }) });
        const held = await Promise.all(shown.map(async (page) => {
          if (page.kind !== "changed") return page;
          const body = await ask(page.path).catch((error) => ({ error: error.message })), turn = body?.before?.html && body.after?.html && !body.alike ? await ask(page.path, { moving: "1" }).catch(() => null) : null;
          const pngs = turn?.pictures?.length === 2 ? pngsIn(turn) : null, lines = pngs ? steadyLines(page.lines, linesIn(body), page.pngs.map((png, i) => areasOf(pixelsBoth(png, pngs[i])))) : [];
          const frame = lines.length ? frameOf(lines, { width: page.size[0], height: page.size[1] }, page.moves) : null;
          if (!frame) { say(`  ${page.path} left out: ${pngs || body?.alike ? "what differs there isn't the change's" : `it didn't open a second time: ${body?.error ?? body?.before?.reason ?? body?.after?.reason ?? "no picture"}`}`); return null; }
          return { ...page, ...frame, lines };
        }));
        shown.splice(0, shown.length, ...held.filter(Boolean));
      }
      if (!shown.length) {
        (whys.length ? failed : alike).push({ commit, title, ...(whys.length ? { why: whys[0] } : {}) });
        say(`  ${commit.slice(0, 7)} ${whys.length ? `couldn't be opened: ${whys[0]}` : "looks the same"}: ${title}`);
        continue;
      }
      shown.sort((a, b) => tries.indexOf(a.path) - tries.indexOf(b.path));
      const pages = [];
      for (const [i, { pngs, ...page }] of shown.slice(0, KEEP).entries()) {
        const files = (pngs.length === 2 ? ["before", "after"] : ["after"]).map((side) => `${commit.slice(0, 10)}-${i}-${side}.png`);
        await Promise.all(files.map((file, n) => writeFile(join(to, file), pngs[n])));
        pages.push({ ...page, files });
      }
      const diff = await git("diff", "--no-ext-diff", "--no-color", "-U2", `${commit}^1`, commit, "--", ".", ":(exclude)*lock*", ":(exclude)*.svg", ":(exclude)*.md");
      const [by, when] = (await git("show", "-s", "--format=%an%n%aI", commit)).split("\n");
      seen.push({ commit, title, by, at: when, paths, differ: shown.map((p) => p.path), pages, diff: diff.slice(0, 24000) });
      say(`  ${commit.slice(0, 7)} looks different on ${shown.length === 1 ? shown[0].path : `${shown.length} pages`}: ${title}`);
    }
  } finally { await visual.close(); }
  return { scan, graph, found, seen, alike, failed, looked: seen.length + alike.length + failed.length };
}

// The app's tree with a picture of each page a visitor can open: the page to
// explore, a picture of it, and where each page is on that picture (0 to 1)
// The tree as it is all year, whatever the day this is run
Object.assign(process.env, { VIBEGARDEN_CHRISTMAS: "0", VIBEGARDEN_LUNAR_NEW_YEAR: "0" });
const TREE = { width: 1500, height: 1300 }, AIR = 24;
export async function takeTree({ scan, found, repo, app, to, kept, name }) {
  const base = await mkdtemp(join(tmpdir(), "showcase-dev-")), out = join(kept, "tree"), pictures = new Map();
  const graph = buildGraph({ repoName: name, scan, configRoles: [] });
  await mkdir(out, { recursive: true });
  const named = namedManager(repo, app), server = await devServer({ dir: app, workspace: repo, scan, answers: "http://127.0.0.1:9", manager: managerCommand(named?.name ?? "npm", named) })({ base });
  let browser = null;
  try {
    browser = await launchBrowser({ installs: false });
    const targets = wantedPictures(graph, pictures, { addresses: found });
    await takePictures({ baseUrl: server.url, base: scan.base, targets, out, root: app, routes: scan.routes, browser, onPicture: (p) => pictures.set(keyOf(p), p) });
    await writePictures(out, pictures);
    applyPictures(graph, pictures, { settled: true });
    const whole = await withParts(graph, out);
    await writeFile(join(to, "tree.html"), renderHtml(whole));
    const page = await browser.newPage({ viewport: TREE, deviceScaleFactor: 2, reducedMotion: "reduce", colorScheme: "light" });
    await writeFile(join(kept, "tree-shot.html"), renderHtml(whole, { testHooks: true }));
    await page.goto(`file://${join(kept, "tree-shot.html")}`);
    await page.waitForFunction(() => window.vibegardenTest?.model?.branches?.length, null, { timeout: 20000 });
    // The tree alone on nothing, with none of the viewer's own bars and buttons
    await page.addStyleTag({ content: "html,body,body *{background:transparent!important}body *{visibility:hidden!important}#tree,#tree canvas{visibility:visible!important}" });
    await page.waitForTimeout(2500);
    const spots = await page.evaluate(() => {
      const r = document.getElementById("tree").getBoundingClientRect(), t = window.vibegardenTest;
      return [...t.model.branches, ...(t.model.ground ?? [])].filter((n) => n.page?.path).map((n) => { const p = t.nodeOnScreen(n); return [n.page.path, r.left + p.x, r.top + p.y]; });
    });
    // Cut to what is drawn, and where each page is on that
    const shot = await page.screenshot({ omitBackground: true }), box = await page.evaluate(async (src) => {
      const image = new Image();
      image.src = src;
      await image.decode();
      const c = Object.assign(document.createElement("canvas"), { width: image.naturalWidth, height: image.naturalHeight }), ctx = c.getContext("2d");
      ctx.drawImage(image, 0, 0);
      const { data } = ctx.getImageData(0, 0, c.width, c.height), k = c.width / innerWidth;
      let x0 = c.width, y0 = c.height, x1 = 0, y1 = 0;
      for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) if (data[(y * c.width + x) * 4 + 3] > 24) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      return x1 > x0 ? { x: x0 / k, y: y0 / k, w: (x1 - x0) / k, h: (y1 - y0) / k } : null;
    }, `data:image/png;base64,${shot.toString("base64")}`);
    if (!box) throw new Error("nothing of it was drawn");
    const x = Math.max(0, Math.floor(box.x - AIR)), y = Math.max(0, Math.floor(box.y - AIR)), width = Math.min(TREE.width - x, Math.ceil(box.w + 2 * AIR)), height = Math.min(TREE.height - y, Math.ceil(box.h + 2 * AIR));
    await writeFile(join(to, "tree.png"), await page.screenshot({ omitBackground: true, clip: { x, y, width, height } }));
    return { file: "tree.png", width, height, spots: Object.fromEntries(spots.map(([path, px, py]) => [path, [(px - x) / width, (py - y) / height]])) };
  } finally {
    await browser?.close();
    await server.close();
    await rm(base, { recursive: true, force: true });
  }
}

export async function take({ source, pull, to, work, app: asked = null, want }) {
  await Promise.all([to, work].map((dir) => mkdir(dir, { recursive: true })));
  // The older versions' packages from what the first install fetched
  const cache = join(work, "cache");
  Object.assign(process.env, { npm_config_cache: join(cache, "npm"), npm_config_store_dir: join(cache, "pnpm"), pnpm_config_store_dir: join(cache, "pnpm"), YARN_CACHE_FOLDER: join(cache, "yarn") });
  const repo = join(work, "repo"), kept = join(work, "garden"), t = performance.now(), step = (text) => say(`${((performance.now() - t) / 1000).toFixed(0).padStart(4)} s  ${text}`);
  step("getting the code");
  const { head, only } = await fetchSource(source, pull, repo), write = (found) => writeFile(join(to, "take.json"), `${JSON.stringify({ version: 2, head, want, ...found }, null, 1)}\n`);
  const folder = asked ?? await appFolder(repo, only && (await gitIn(repo)("diff", "--name-only", "-z", `${only}^`, only)).split("\0").filter(Boolean));
  if (folder === null) { step("no app of it is touched"); return write({ seen: [], alike: [], failed: [], looked: 0, tree: null }); }
  if (folder && !asked) step(`its app is in ${folder}`);
  const app = join(repo, folder);
  step("installing its packages, with no install scripts");
  await install(repo, folder || null, work);
  step(only ? "opening the pull request before and after" : `opening its newest changes, until ${want} look different`);
  const { scan, found, ...changes } = await takeChanges({ repo, app, to, kept, want: only ? 1 : want, only });
  delete changes.graph;
  let tree = null;
  if (!only && changes.seen.length) {
    step("drawing the tree");
    tree = await takeTree({ scan, found, repo, app, to, kept, name: source.repo }).catch((error) => { say(`  no tree: ${error.message.split("\n")[0]}`); return null; });
  }
  await write({ ...changes, tree });
  step("done with the app");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  // Whatever the app left running must not hold this open
  take(JSON.parse(await readFile(process.argv[2], "utf8"))).then(() => process.exit(0), (error) => { say(error.message); process.exit(1); });
}

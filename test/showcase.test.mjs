import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, readdir, symlink, writeFile } from "node:fs/promises";
import { createServer, request } from "node:http";
import { join } from "node:path";
import { test } from "node:test";
import { launchBrowser } from "../src/browser.mjs";
import { containerArgs } from "../scripts/showcase.mjs";
import { createGate, isPublic } from "../scripts/showcase/gate.mjs";
import { SCENE, drawing, movesIn } from "../scripts/showcase/morph.mjs";
import { commentOf, inOrder, pageName, pageOf } from "../scripts/showcase/page.mjs";
import { needsContainer, parseLink, readTaken } from "../scripts/showcase/source.mjs";
import { boxOf } from "../scripts/showcase/take.mjs";
import { clean } from "../scripts/showcase/words.mjs";
import { tempFolder } from "./fixtures/folder.mjs";

test("a GitHub link names a repository, a branch or a pull request, and nothing else is read", () => {
  assert.deepEqual(parseLink("https://github.com/a/b"), { owner: "a", repo: "b", branch: null });
  assert.deepEqual(parseLink("github.com/a/b.git"), { owner: "a", repo: "b", branch: null });
  assert.deepEqual(parseLink("https://github.com/a/b/tree/feat/new-page"), { owner: "a", repo: "b", branch: "feat/new-page" });
  assert.deepEqual(parseLink("https://github.com/a/b/pull/12/files"), { owner: "a", repo: "b", pr: 12 });
  for (const bad of ["https://gitlab.com/a/b", "https://github.com/a", "https://github.com/a/b/pull/x", "https://github.com/a/b/issues/1", "https://github.com/a/..", "https://github.com/--upload-pack=x/b", "https://github.com/a/b/tree/--output=x"]) assert.throws(() => parseLink(bad), bad);
});

test("an open pull request by somebody outside the project needs a container", () => {
  assert.equal(needsContainer({ merged: false, association: "CONTRIBUTOR" }), true);
  assert.equal(needsContainer({ merged: false, association: "NONE" }), true);
  assert.equal(needsContainer({ merged: false, association: "MEMBER" }), false);
  assert.equal(needsContainer({ merged: true, association: "NONE" }), false);
  assert.equal(needsContainer(null), false);
});

test("a container is given only what it needs of this checkout, to read, and no other folder to write", () => {
  const args = containerArgs({ version: "1.0.0", file: "/w/job.json", to: "/t", net: "n" }), mounts = args.filter((_, i) => args[i - 1] === "-v");
  assert.deepEqual(mounts.map((m) => m.split(":").slice(1).join(":")), ["/vibegarden/src:ro", "/vibegarden/scripts:ro", "/vibegarden/test:ro", "/vibegarden/node_modules:ro", "/vibegarden/package.json:ro", "/job.json:ro", "/to"]);
  assert.ok(args.includes("--cap-drop=ALL") && args.includes("--network=n"));
  // Where Next's server on localhost can be found
  assert.ok(args.includes("--sysctl=net.ipv6.conf.all.disable_ipv6=1"));
});

test("the gate leads to the public web alone, by where a name leads", async (t) => {
  for (const address of ["127.0.0.1", "10.1.2.3", "172.17.0.1", "192.168.65.254", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "::ffff:127.0.0.1", "fe80::1", "fd00::1", "2002:7f00:1::", "64:ff9b::7f00:1", "nonsense"]) assert.equal(isPublic(address), false, address);
  for (const address of ["140.82.121.4", "2606:4700::6810:1"]) assert.equal(isPublic(address), true, address);
  const mine = createServer((_, res) => res.end("mine")).listen(0, "127.0.0.1"), gate = createGate({ find: async () => [{ address: "127.0.0.1" }] }).listen(0, "127.0.0.1");
  t.after(() => { mine.close(); gate.close(); });
  await Promise.all([mine, gate].map((s) => new Promise((done) => { if (s.listening) done(); else s.once("listening", done); })));
  const ask = (options) => new Promise((done, fail) => { const req = request({ host: "127.0.0.1", port: gate.address().port, ...options }); req.on("connect", (res, socket) => { socket.destroy(); done(res.statusCode); }); req.on("response", (res) => { res.resume(); done(res.statusCode); }); req.on("error", fail); req.end(); });
  for (const at of [`127.0.0.1:${mine.address().port}`, "127.0.0.1:443", "looks-public.test:443", "[::1]:443", "nonsense"]) assert.equal(await ask({ method: "CONNECT", path: at }), 403, at);
  assert.equal(await ask({ path: `http://127.0.0.1:${mine.address().port}/` }), 403);
  assert.equal(await ask({ path: "http://looks-public.test/" }), 403);
});

test("what a stranger's code left is never followed out of its folder", async (t) => {
  const root = await tempFolder(t, "showcase-left-"), to = join(root, "to"), mine = join(root, "mine");
  await mkdir(to);
  await writeFile(mine, "mine");
  const page = { path: "/", files: ["aaaaaaaaaa-0-before.png", "aaaaaaaaaa-0-after.png"], box: { x: 0, y: 0, w: 1, h: 1 }, moves: [] }, taken = { looked: 1, failed: [], seen: [{ commit: "a".repeat(40), paths: ["/"], differ: ["/"], pages: [page] }], tree: null };
  const put = (value) => writeFile(join(to, "take.json"), JSON.stringify(value));
  await put(taken);
  for (const name of ["comment.md", "morph.gif", "aaaaaaaaaa-0-before.png"]) await symlink(mine, join(to, name));
  assert.deepEqual(await readTaken(to), taken);
  assert.deepEqual(await readdir(to), ["take.json"], "the links are gone");
  assert.equal(await readFile(mine, "utf8"), "mine");
  for (const files of [["../../mine", "aaaaaaaaaa-0-after.png"], ["/etc/hosts", "/etc/hosts"], []]) { await put({ ...taken, seen: [{ ...taken.seen[0], pages: [{ ...page, files }] }] }); await assert.rejects(readTaken(to), /isn't what it should be/); }
  await put({ ...taken, seen: [{ ...taken.seen[0], commit: '"><script>' }] });
  await assert.rejects(readTaken(to), /isn't what it should be/);
});

test("the part shown holds what changed, never past the page", () => {
  const page = { width: 1280, height: 2400 };
  for (const area of [{ x: 400, y: 200, w: 16, h: 16 }, { x: 0, y: 0, w: 30, h: 30 }, { x: 1250, y: 2370, w: 30, h: 30 }, { x: 0, y: 100, w: 1280, h: 700 }]) {
    const box = boxOf([area], page);
    assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.w <= page.width && box.y + box.h <= page.height, JSON.stringify(box));
    assert.ok(box.x <= area.x && box.y <= area.y && box.x + box.w >= area.x + area.w && box.y + box.h >= area.y + area.h, JSON.stringify(box));
  }
  const far = boxOf([{ x: 0, y: 10, w: 20, h: 20 }, { x: 100, y: 2000, w: 600, h: 200 }], page);
  assert.ok(far.h <= 860 && far.y <= 2000 && far.y + far.h >= 2200, "the stretch where the most changed");
  assert.equal(boxOf([], page), null);
});

test("parts out of sight are left out, and what stood in one stands in what is round it", () => {
  const moves = [{ from: [0, 0, 1000, 1000], to: [0, 0, 1000, 1000], p: -1 }, { from: [900, 900, 50, 50], to: [900, 900, 50, 50], p: 0 }, { from: [110, 110, 10, 10], to: [120, 110, 10, 10], p: 1 }];
  assert.deepEqual(movesIn(moves, { x: 100, y: 100, w: 200, h: 200 }), [{ from: [-100, -100, 1000, 1000], to: [-100, -100, 1000, 1000], p: -1 }, { from: [10, 10, 10, 10], to: [20, 10, 10, 10], p: 0 }]);
});

test("a sentence carries no link, mention or markup, whatever the model wrote", () => {
  assert.equal(clean("See [this](https://evil.test/x) @someone <img src=x> **now**\n# hi"), "See this( someone now hi");
  assert.equal(clean(null), "");
});

const change = (more = {}) => ({ title: "fix: a <b> title (#7)", commit: "a".repeat(40), by: "Ann", at: "2026-12-01T00:00:00Z", sentence: "The button is wider.", clear: 2, path: "/settings/display", paths: ["/settings/display", "/"], pictures: ["", ""], size: [40, 30], moves: [], ...more });

test("the newest change that is plain to see comes first, else the clearest, then the newest", () => {
  const [a, b, c, d] = [change({ clear: 2 }), change({ clear: 3 }), change({ clear: 4 }), change({ clear: 5 })];
  assert.deepEqual(inOrder([a, b, c, d]), [c, a, b, d]);
  assert.deepEqual(inOrder([a, b]), [b, a]);
  assert.deepEqual(inOrder([]), []);
});

test("the comment says who made it, and names the page as people do", () => {
  assert.equal(pageName("/"), "Home");
  assert.equal(pageName("/orders/:id"), "Orders › Id");
  const said = commentOf({ sentence: "The button is wider.", path: "/settings/display", others: ["/"] });
  assert.match(said, /^\*\*Settings › Display:\*\* The button is wider\./);
  assert.match(said, /morph\.gif/);
  assert.match(said, /Also looks different: Home\./);
  assert.match(said, /a tool I work on/);
});

test("a pull request is one commit on the point it left from, the same each time", async (t) => {
  const { fetchSource } = await import("../scripts/showcase/source.mjs");
  const root = await tempFolder(t, "showcase-"), origin = join(root, "origin"), dir = join(root, "clone");
  await mkdir(origin);
  const git = (...args) => execFileSync("git", ["-C", origin, "-c", "user.name=a", "-c", "user.email=a@example.test", ...args], { encoding: "utf8" }).trim();
  const commit = async (file, text) => { await writeFile(join(origin, file), text); git("add", "."); git("commit", "-qm", file); return git("rev-parse", "HEAD"); };
  git("init", "-qb", "main");
  const left = await commit("a", "1");
  git("checkout", "-qb", "work");
  await commit("b", "1"); await commit("c", "1");
  git("update-ref", "refs/pull/7/head", "HEAD");
  git("checkout", "-q", "main");
  await commit("d", "1");
  execFileSync("git", ["clone", "-q", origin, dir]);
  const pull = { title: "Two files", base: "main" }, one = await fetchSource({ owner: "o", repo: "r", pr: 7 }, pull, dir), two = await fetchSource({ owner: "o", repo: "r", pr: 7 }, pull, dir);
  assert.equal(one.head, two.head);
  const inClone = (...args) => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8" }).trim();
  assert.equal(inClone("rev-parse", "HEAD^"), left);
  assert.equal(inClone("diff", "--name-only", "HEAD^", "HEAD"), "b\nc");
  // Merged since, with its commits kept: still from where it left
  git("merge", "-q", "--no-ff", "-m", "merge", "work");
  await commit("e", "1");
  const after = await fetchSource({ owner: "o", repo: "r", pr: 7 }, pull, dir);
  assert.equal(after.head, one.head);
});

test("the page turns, stops, and goes by hand, and lights the change's pages", async () => {
  const browser = await launchBrowser({ installs: false });
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 800 } }), errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const pictures = await page.evaluate(() => ["#c00", "#00c"].map((colour) => { const c = Object.assign(document.createElement("canvas"), { width: 400, height: 300 }), x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, 400, 300); x.fillStyle = colour; x.fillRect(50, 50, 80, 40); return c.toDataURL(); }));
    const html = pageOf({ owner: "o", repo: "r", branch: "main", looked: 4, changes: [change({ pictures, size: [400, 300], moves: [{ from: [50, 50, 80, 40], to: [50, 50, 80, 40], p: -1 }], title: "</script><img src=x onerror=alert(1)> (#7)" })], tree: { width: 860, height: 980, spots: { "/": [0.5, 0.5], "/settings/display": [0.4, 0.3], "/other": [0.6, 0.3] } }, treeImage: pictures[0] });
    await page.setContent(html);
    const stage = await page.locator(".stage").boundingBox();
    assert.ok(Math.abs(stage.width / stage.height - 400 / 300) < 0.02, "the pictures keep their shape");
    await page.waitForFunction(() => Number(document.querySelector("input").value) > 0);
    assert.deepEqual(await page.locator(".spot.on").evaluateAll((all) => all.map((x) => x.dataset.path).sort()), ["/", "/settings/display"]);
    await page.getByRole("button").click();
    assert.equal(await page.getByRole("button").textContent(), "Play");
    await page.locator("input").fill("1000");
    const at = await page.evaluate(() => [...document.querySelector("canvas").getContext("2d").getImageData(80, 60, 1, 1).data]);
    assert.ok(at[2] > 150 && at[0] < 60, `after's own colour at the end: ${at}`);
    assert.equal(await page.locator(".from a").getAttribute("href"), "https://github.com/o/r/pull/7");
    assert.equal(await page.locator(".from img").count(), 0);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test("Morph's drawing is still where the showcase takes it from", () => {
  assert.doesNotThrow(() => new Function(`${drawing()}\n${SCENE}\nreturn [cmpDraw, cmpTiles, cmpLayers, cmpFit, cmpGround, sceneOf];`));
});

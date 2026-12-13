import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";
import { promisify } from "node:util";
import { launchBrowser } from "../src/browser.mjs";

const exec = promisify(execFile);
const cli = resolve("bin/vibegarden.mjs");
const git = (repo, ...args) => exec("git", args, { cwd: repo });
const runCLI = (...args) => exec(process.execPath, [cli, ...args]);
const fileJson = async (path) => JSON.parse(await readFile(path, "utf8"));
const open = { goto: "/" };
const visible = (text) => [{ visible: { text } }];
const recorded = (graph, id) => graph.nodes.find((node) => node.test === id);
const kinds = (rows) => rows.map((row) => row.kind);
const historyFile = (out) => join(out, "history", "history.json");

const labels = {
  save: "The save notice appears",
  receipt: "The receipt is ready",
  footer: "The footer is shown",
};
// The lists name a test by what it checks; a row is found by its test's id
const ids = { save: "home.happy.save", receipt: "home.custom.receipt", footer: "home.custom.footer" };
const rowOf = (page, key) => page.locator(`#headList .hl-row[data-id$=":${ids[key]}"]`);
const app = (saved) => `<!doctype html>
<html lang="en"><meta charset="utf-8"><title>Desk</title>
<body><h1>Desk</h1><p>${saved ? "Save complete" : "Save interrupted"}</p>
<p>Receipt pending</p><footer>Footer loaded</footer></body></html>`;

function testFile({ edited = false, loosened = false, wait = 0 } = {}) {
  const make = (id, label, steps, expect, kind = "custom") => ({ id, title: label, page: "/", role: "guest", kind, label, steps, expect, writes: false });
  return JSON.stringify({
    version: 1,
    tests: [
      make("home.happy.save", labels.save, [open, ...(wait ? [{ wait }] : [])], visible("Save complete"), "happy"),
      make("home.custom.receipt", labels.receipt, [open], visible(loosened ? "Receipt pending" : "Receipt ready")),
      make("home.custom.footer", labels.footer, [open, ...(edited ? [{ wait: 1 }] : [])], visible("Footer loaded")),
    ],
  }, null, 2);
}

async function openReport(browser, out, width) {
  const phone = width === 390;
  const context = await browser.newContext({
    viewport: { width, height: phone ? 844 : 900 },
    hasTouch: phone,
    isMobile: phone,
    reducedMotion: "reduce",
  });
  const page = await context.newPage();
  const errors = [], remote = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (request) => { if (/^https?:/.test(request.url())) remote.push(request.url()); });
  await page.route(/^https?:\/\//, (route) => route.abort());
  await page.goto(pathToFileURL(join(out, "index.html")).href);
  return { context, page, errors, remote };
}

async function changesOnScreen(browser, out, expected, { playPrevious = false } = {}) {
  const verify = async (width) => {
    const { context, page, errors, remote } = await openReport(browser, out, width);
    try {
      const first = page.locator("#headLine");
      assert.ok(await first.isVisible());
      assert.match(await first.innerText(), /since your last prompt/i);
      assert.match(await first.innerText(), /\d+ broken/);
      const headlineBounds = await first.boundingBox();
      assert.ok(headlineBounds.x >= 0 && headlineBounds.x + headlineBounds.width <= width + 1);
      assert.equal(await page.locator("#view video[src]").count(), 0);
      for (const [kind, key] of Object.entries(expected)) {
        const count = first.locator(`[data-list="${kind}"]`);
        await count.click();
        const row = rowOf(page, key);
        await row.waitFor({ state: "visible", timeout: 3000 });
        assert.match(await row.innerText(), /^When a visitor opens Home, they see “/);
      }
      if (playPrevious) {
        await page.keyboard.press("Escape");
        await first.locator('[data-list="broke"]').click();
        await rowOf(page, "save").click();
        await page.waitForFunction(() => {
          const video = document.querySelector("#view video");
          return video && !video.paused && video.currentTime > 0;
        }, null, { timeout: 5000 });
        if (width === 1440) {
          await page.locator("#back").click();
          await first.locator('[data-list="broke"]').click();
          await rowOf(page, "save").click();
          await page.locator("#detailsToggle").click();
          await page.locator("#detail .change-word").waitFor({ state: "visible", timeout: 3000 });
          assert.match(await page.locator("#detail .change-word").innerText(), /new since your last prompt/);
          await page.locator('#detail [data-history="worked"]').click();
          await page.waitForFunction(() => {
            const video = document.querySelector("#view video");
            return video && video.getAttribute("src")?.startsWith("history/clips/") && !video.paused && video.currentTime > 0;
          }, null, { timeout: 5000 });
          await page.locator('[data-history="current"]').click();
          await page.waitForFunction(() => document.querySelector("#view video")?.getAttribute("src")?.startsWith("clips/"), null, { timeout: 3000 });
        }
      }
      assert.deepEqual(errors, []);
      assert.deepEqual(remote, [], "the viewer and both clips work off disk");
    } finally {
      await context.close();
    }
  };
  await Promise.all([verify(1440), verify(390)]);
}

async function filesUnder(dir) {
  const files = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) files.push(...(await filesUnder(join(dir, entry.name))).map((file) => join(entry.name, file)));
    else if (entry.isFile()) files.push(entry.name);
  }
  return files.sort();
}
const hash = async (path) => createHash("sha256").update(await readFile(path)).digest("hex");

test("the CLI compares full runs, keeps the last working clip and leaves the scanned checkout alone", async (t) => {
  const temp = await mkdtemp(join(tmpdir(), "flow-history-"));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const repo = join(temp, "desk"), out = join(temp, "out");
  const source = join(repo, "src"), pageFile = join(source, "desk.html"), userFile = join(repo, "tests.json");
  await mkdir(source, { recursive: true });
  await writeFile(join(source, "routes.mjs"), 'export const home = "/";\n');
  await writeFile(pageFile, app(true));
  await writeFile(userFile, testFile());
  await git(repo, "init", "-q");
  await git(repo, "add", ".");
  await git(repo, "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "-c", "commit.gpgSign=false", "-c", "core.hooksPath=/dev/null", "commit", "-qm", "Initial desk");
  const commit = (await git(repo, "rev-parse", "--short", "HEAD")).stdout.trim();

  const server = createServer(async (_request, response) => {
    response.setHeader("content-type", "text/html; charset=utf-8");
    response.end(await readFile(pageFile, "utf8"));
  });
  await new Promise((done, fail) => server.listen(0, "127.0.0.1", done).once("error", fail));
  t.after(() => { server.closeAllConnections(); return new Promise((done) => server.close(done)); });
  const args = ["test", repo, "--url", `http://127.0.0.1:${server.address().port}`, "--out", out, "--tests", userFile, "--no-retry", "--no-open", "--max-pages", "2", "--max-states", "1"];
  const gitStatus = async () => (await git(repo, "status", "--porcelain=v1", "--untracked-files=all")).stdout;
  const run = async (...more) => {
    const status = await gitStatus(), original = await readFile(userFile, "utf8");
    const result = await runCLI(...args, ...more);
    assert.equal(await gitStatus(), status, "the status of the scanned checkout is identical");
    assert.equal(await readFile(userFile, "utf8"), original, "the user test file is still intact");
    return { graph: await fileJson(join(out, "flow.json")), covered: await readFile(join(out, "COVERAGE.md"), "utf8"), stdout: result.stdout };
  };
  const baseline = await run();
  assert.equal(baseline.graph.run.n, 1);
  assert.equal(baseline.graph.run.comparedWith, null);
  assert.equal(baseline.graph.run.commit, commit);
  assert.deepEqual(baseline.graph.changes, []);
  assert.equal(recorded(baseline.graph, "home.custom.receipt").status, "failed");
  const previousVideo = await hash(join(out, recorded(baseline.graph, "home.happy.save").clip.video));

  await writeFile(pageFile, app(false));
  await writeFile(userFile, testFile({ edited: true }));
  const regressed = await run();
  assert.equal(regressed.graph.run.comparedWith, 1);
  assert.equal(regressed.graph.run.commit, `${commit}+dirty`);
  assert.deepEqual(kinds(regressed.graph.changes), ["broke", "edited"]);
  const broken = recorded(regressed.graph, "home.happy.save");
  assert.equal(broken.status, "failed");
  assert.equal(broken.change.kind, "broke");
  assert.equal(broken.change.worked.n, 1);
  assert.match(broken.change.worked.clip.video, /^history\/clips\/.*\.webm$/);
  assert.equal(await hash(join(out, broken.change.worked.clip.video)), previousVideo, "the old clip survived replacement of the current clip");
  const browser = await launchBrowser();
  t.after(() => browser.close());
  await changesOnScreen(browser, out, { broke: "save", edited: "footer" }, { playPrevious: true });

  await writeFile(pageFile, app(true));
  await writeFile(userFile, testFile({ edited: true, loosened: true }));
  // --json carries the run and its changes, as `changes --json` did
  const repaired = await run("--json");
  assert.equal(repaired.graph.run.comparedWith, 2);
  assert.deepEqual(kinds(repaired.graph.changes), ["check-changed", "fixed"]);
  assert.equal(recorded(repaired.graph, "home.custom.receipt").status, "passed");
  const changeJson = JSON.parse(repaired.stdout);
  assert.deepEqual(kinds(changeJson.changes), ["check-changed", "fixed"]);
  assert.equal(changeJson.run.comparedWith, 2);
  for (const output of [repaired.stdout, repaired.covered]) {
    assert.match(output, /check.changed/i);
    assert.match(output, /fixed/i);
    assert.ok(output.search(/check.changed/i) < output.search(/fixed/i));
  }
  assert.match(repaired.covered, /^# [^\n]+\n\n## Since the last run/m);
  await changesOnScreen(browser, out, { "check-changed": "receipt", fixed: "save" });

  const beforePartial = await readFile(historyFile(out), "utf8");
  await writeFile(userFile, testFile({ edited: true, loosened: true, wait: 5 }));
  const partial = await run("--only", "home.happy.save");
  assert.equal(partial.graph.run.full, false);
  assert.equal(partial.graph.run.comparedWith, null);
  assert.deepEqual(partial.graph.changes, []);
  assert.equal(await readFile(historyFile(out), "utf8"), beforePartial, "partial run leaves the comparison baseline intact");
  {
    const { context, page } = await openReport(browser, out, 390);
    try {
      const action = page.locator('#headLine [data-list="partial"]');
      assert.match(await action.innerText(), /Only part of the app ran, so nothing was compared/i);
      await action.click();
      assert.match(await page.locator("#headList").innerText(), /selected|subset|limited/i);
    } finally {
      await context.close();
    }
  }

  await writeFile(userFile, testFile({ edited: true, loosened: true }));
  const filesBeforeSame = await filesUnder(out);
  const archive = filesBeforeSame.filter((path) => path.startsWith(join("history", "clips") + "/"));
  const archiveBeforeSame = await Promise.all(archive.map((path) => hash(join(out, path))));
  const unchanged = await run();
  assert.equal(unchanged.graph.run.comparedWith, 3);
  assert.deepEqual(unchanged.graph.changes, []);
  assert.ok(filesBeforeSame.some((path) => /\/partial-/.test(path)), "the partial run's review copies sat beside the live media");
  assert.deepEqual(await filesUnder(out), filesBeforeSame.filter((path) => !/\/partial-/.test(path)), "nothing changed, so no files were added, and the partial run's review copies were swept");
  assert.deepEqual(await Promise.all(archive.map((path) => hash(join(out, path)))), archiveBeforeSame);
  const history = await fileJson(historyFile(out));
  assert.equal(history.runs.length, 4, "the unchanged full run still adds one run to history");
  const { context, page } = await openReport(browser, out, 390);
  try {
    assert.match(await page.locator("#headLine").innerText(), /Nothing changed since your last prompt/i);
  } finally {
    await context.close();
  }

  // A bare `vibegarden` right after a test run reads the code without the
  // browser. It keeps what that run saw instead of writing every page back
  // to "Found in the code, never opened", and still says it is partial
  const tested = await fileJson(join(out, "flow.json"));
  const historyBeforeBare = await readFile(historyFile(out), "utf8");
  const crawled = await fileJson(join(out, "crawl.json"));
  const bare = await runCLI(repo, "--out", out, "--tests", userFile, "--no-open");
  const kept = await fileJson(join(out, "flow.json"));
  assert.equal(kept.run.full, false);
  assert.match(kept.run.reason, /^This run read the code and existing test reports, and kept what the browser saw in your last run on \d{1,2} [A-Z][a-z]{2}\.$/);
  assert.ok(bare.stdout.includes(kept.run.reason), "the summary says where the results came from");
  assert.equal(await readFile(historyFile(out), "utf8"), historyBeforeBare, "a run without the browser leaves the history alone");
  const pagesOf = (graph) => graph.nodes.filter((node) => node.type === "page");
  const seen = pagesOf(tested).filter((node) => node.status !== "source-only");
  assert.ok(seen.length, "the test run opened pages");
  for (const before of seen) {
    const after = kept.nodes.find((node) => node.id === before.id);
    assert.equal(after.status, before.status, `${before.path} keeps what the browser saw`);
    assert.deepEqual(after.evidence.filter((e) => e.kind === "browser"), before.evidence.filter((e) => e.kind === "browser"), `${before.path} keeps its pictures`);
  }
  assert.deepEqual(kept.roles.map((role) => role.status), tested.roles.map((role) => role.status));
  for (const id of Object.values(ids)) {
    const before = recorded(tested, id), after = recorded(kept, id);
    assert.equal(after.status, before.status, `${id} keeps its result`);
    assert.match(after.reason, /^From your last run on /);
    assert.deepEqual(after.clip, before.clip);
    assert.deepEqual(after.steps.map((step) => step.screenshot), before.steps.map((step) => step.screenshot));
  }
  const media = [
    ...kept.nodes.flatMap((node) => [...(node.steps ?? []).map((step) => step.screenshot), node.clip?.video, node.clip?.captions]),
    ...pagesOf(kept).flatMap((node) => node.evidence.filter((e) => e.kind === "browser").map((e) => e.screenshot)),
  ].filter(Boolean);
  assert.ok(media.length);
  const present = new Set(await filesUnder(out));
  for (const path of media) assert.ok(present.has(path), `${path} is still on disk`);
  const coverage = await readFile(join(out, "COVERAGE.md"), "utf8");
  assert.match(coverage, /\*\*guest: observed\*\*/);
  assert.ok(coverage.includes(kept.run.reason));
  assert.deepEqual((await fileJson(join(out, "crawl.json"))).runs, crawled.runs, "the last crawl stays on record");
});

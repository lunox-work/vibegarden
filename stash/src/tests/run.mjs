// Runs tests in a browser. Each runs in a fresh, pinned context with its
// role's saved session, a video, and screenshots after every step. It then
// checks the expectations and keeps the last attempt. A test not marked as
// saving data is stopped from saving any.
// The result is passed, failed (with what broke, in a plain sentence and as
// the raw error) or not run (with the reason, both ways)
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { captionFilter, captionValue, webVtt } from "../captions.mjs";
import { contextOptions, launchBrowser } from "../browser.mjs";
import { firstLine, isLocalUrl, LOCAL_HOSTS, quote } from "../util.mjs";
import { CHECKS } from "./validate.mjs";
import { NOT_RUN, patternThing, plainBlockedWrite, plainCheck, plainExpect, plainStepError, plainTimeLimit } from "./plain.mjs";

// ---------- Whether a test may run ------------------------------------------------------------
export function writesAllowed(baseUrl, allowWrites) {
  return !!(allowWrites && baseUrl && isLocalUrl(baseUrl));
}

// Why a test will not run, or null when it can: `why` is a code from
// NOT_RUN for the agent, `text` the sentence a person reads
export function notRunReason(s, { baseUrl, roles = [], allowWrites = false }) {
  const say = (why, arg) => ({ why, text: NOT_RUN[why](arg) });
  if (!baseUrl) return say("no-url");
  const role = roles.find((r) => r.name === s.role);
  if (s.role !== "guest" && !role?.storageState) return say("session");
  if (s.writes && !writesAllowed(baseUrl, allowWrites)) return say("writes");
  if (!isLocalUrl(baseUrl)) return say("no-url");
  const pattern = s.steps.find((step) => typeof step.goto === "string" && /\/:[^/]/.test(step.goto));
  if (pattern) return say("pattern", patternThing(pattern.goto));
  return null;
}

// ---------- Plain words, for the replay caption and the report -------------------------------------
const nameOf = (t) => t.name ?? t.label ?? t.text ?? t.placeholder ?? t.role;
const describe = (t) => t.role ? (t.name ? `${t.role} ${quote(t.name)}` : t.role) : t.label ? `field ${quote(t.label)}` : t.text ? `text ${quote(t.text)}` : `field with placeholder ${quote(t.placeholder)}`;

export function stepText(step) {
  if ("goto" in step) return `Go to ${step.goto}`;
  if ("click" in step) return `Click ${nameOf(step.click)}`;
  if ("fill" in step) {
    const value = captionValue(step.fill, step.value);
    return `Fill ${nameOf(step.fill)} with ${typeof value === "string" ? quote(value) : `${value.times} × ${quote(value.repeat)}`}`;
  }
  if ("select" in step) return `Choose ${quote(captionValue(step.select, step.value))} in ${nameOf(step.select)}`;
  if ("press" in step) return `Press ${step.press}${step.on ? ` in ${nameOf(step.on)}` : ""}`;
  if ("wait" in step) return typeof step.wait === "number" ? `Wait ${step.wait} ms` : `Wait for ${describe(step.wait)}`;
  if ("fail" in step) { const f = step.fail; return `Make ${f.method ? f.method + " " : ""}${f.url} ${f.status === "abort" ? "drop" : `fail with ${f.status}`}`; }
  if ("unfail" in step) return `Let ${step.unfail} through again`;
  return "Unknown step";
}

export const expectText = plainExpect;

// ---------- Acting on the page ---------------------------------------------------------------------
const locate = (page, t) => t.role ? page.getByRole(t.role, t.name ? { name: t.name } : {}) : t.label ? page.getByLabel(t.label) : t.text ? page.getByText(t.text) : page.getByPlaceholder(t.placeholder);
const one = (page, t) => locate(page, t).nth(t.nth ?? 0);
const fillValue = (v) => (typeof v === "string" ? v : v.repeat.repeat(v.times));

// "/items/:id" matches "/items/42"; trailing slashes do not matter
function pathMatches(pattern, path) {
  const a = pattern.replace(/\/+$/, "").split("/"), b = path.replace(/\/+$/, "").split("/");
  return a.length === b.length && a.every((seg, i) => (seg.startsWith(":") ? b[i] !== "" : seg === b[i]));
}

// One check, once: whether it holds and, when not, what the page showed
async function check(page, e) {
  if ("url" in e) { const path = new URL(page.url()).pathname; return pathMatches(e.url, path) ? { held: true } : { held: false, saw: `URL was ${path}` }; }
  if ("count" in e) {
    const n = await locate(page, e.count).count();
    const ok = ("equals" in e ? n === e.equals : true) && ("min" in e ? n >= e.min : true) && ("max" in e ? n <= e.max : true);
    return ok ? { held: true } : { held: false, saw: `${n} matched` };
  }
  const k = Object.keys(e).find((x) => CHECKS.includes(x)), loc = one(page, e[k]);
  const found = (await locate(page, e[k]).count()) > (e[k].nth ?? 0);
  if (k === "visible") return found && (await loc.isVisible()) ? { held: true } : { held: false, saw: found ? "Matched but not visible" : "Nothing matched" };
  if (k === "hidden") return !found || !(await loc.isVisible()) ? { held: true } : { held: false, saw: "Still visible" };
  if (!found) return { held: false, saw: "Nothing matched" };
  const enabled = await loc.isEnabled();
  return enabled === (k === "enabled") ? { held: true } : { held: false, saw: enabled ? "Enabled" : "Disabled" };
}

// Retried for a while, so a slow render is not a failure
async function settle(page, e, ms) {
  const end = Date.now() + ms;
  for (;;) {
    let r;
    try { r = await check(page, e); } catch (error) { r = { held: false, saw: firstLine(error) }; }
    if (r.held || Date.now() >= end) return r;
    await page.waitForTimeout(100);
  }
}

async function act(page, context, step, { baseUrl, stepMs, routes, quiet }) {
  if ("goto" in step) {
    const target = new URL(step.goto, baseUrl);
    if (target.origin !== new URL(baseUrl).origin) throw new Error("A test can only open pages on the local app's address.");
    await page.goto(target.href, { waitUntil: "domcontentloaded", timeout: stepMs });
    await page.waitForLoadState("networkidle", { timeout: 1500 }).catch(() => {});
  }
  else if ("click" in step) await one(page, step.click).click({ timeout: stepMs });
  else if ("fill" in step) await one(page, step.fill).fill(fillValue(step.value), { timeout: stepMs });
  else if ("select" in step) await one(page, step.select).selectOption(step.value, { timeout: stepMs });
  else if ("press" in step) { if (step.on) await one(page, step.on).press(step.press, { timeout: stepMs }); else await page.keyboard.press(step.press); }
  else if ("wait" in step) { if (typeof step.wait === "number") await page.waitForTimeout(step.wait); else await one(page, step.wait).waitFor({ state: "visible", timeout: stepMs }); }
  else if ("fail" in step) {
    // Faked in the browser: the request never reaches the server
    const { url, method, status } = step.fail;
    const handler = (route) => {
      if (method && route.request().method() !== method) return route.fallback();
      // A failure the test asked for is not a problem the page reported
      quiet.add(route.request());
      return status === "abort" ? route.abort() : route.fulfill({ status, contentType: "application/json", body: JSON.stringify({ error: "Failed by vibegarden" }) });
    };
    await context.route(url, handler);
    routes.set(url, [...(routes.get(url) ?? []), handler]);
  }
  else if ("unfail" in step) {
    for (const handler of routes.get(step.unfail) ?? []) await context.unroute(step.unfail, handler);
    routes.delete(step.unfail);
  }
  // Let a click's navigation or re-render land before the screenshot
  if (!("fail" in step || "unfail" in step || "wait" in step)) await page.waitForTimeout(150);
}

// ---------- Keeping a test from saving data --------------------------------------------------------
// settings.reads names requests that read through POST (GraphQL queries,
// session refresh): "POST /graphql", "/api/**". `*` stays within one path
// segment, `**` crosses them; no method means any method
export function readMatcher(reads = []) {
  const escape = (part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const rules = reads.map((read) => {
    const [method, path] = read.includes(" ") ? read.split(" ") : [null, read];
    const source = path.split(/(\*\*|\*)/).map((part) => (part === "**" ? ".*" : part === "*" ? "[^/]*" : escape(part))).join("");
    return { method, re: new RegExp(`^${source}$`) };
  });
  return (method, path) => rules.some((r) => (!r.method || r.method === method) && r.re.test(path));
}

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const hostOf = (url) => url.hostname.toLowerCase();
// A request that could change data, to a local address or a host the suite
// lists in settings.writeHosts (its hosted backend, such as Supabase), is
// dropped in the browser and noted: it never reaches the network, so not
// even a DNS lookup. Any local address, not only the app's: its API often
// listens on another port. `local: false` (a test that saves, with saving
// on) guards the listed hosts only. A request that could change data to any
// other host still goes through, and its host is noted as one the guard
// doesn't cover. Routed before any step, so a fail step's route, being
// newer, runs first and still fakes its requests; one that falls back
// (another method) or is removed by unfail leaves them to the guard again.
// The crawl sits behind the same guard
export async function guardWrites(context, { reads = [], writeHosts = [], local = true } = {}, { blocked, quiet = new WeakSet(), uncovered = new Set() }) {
  const isRead = readMatcher(reads), listed = new Set(writeHosts.map((h) => h.toLowerCase()));
  const covered = (url) => (local && LOCAL_HOSTS.has(url.hostname)) || listed.has(hostOf(url));
  const saves = (request) => !SAFE_METHODS.has(request.method()) && !isRead(request.method(), new URL(request.url()).pathname);
  await context.route(covered, (route) => {
    const request = route.request();
    if (!saves(request)) return route.fallback();
    const url = new URL(request.url()), host = hostOf(url);
    blocked.push({ method: request.method(), path: url.pathname, host: LOCAL_HOSTS.has(url.hostname) ? null : host });
    quiet.add(request);
    return route.abort("blockedbyclient");
  });
  context.on("request", (request) => {
    let url;
    try { url = new URL(request.url()); } catch { return; }
    if (!/^https?:$/.test(url.protocol) || LOCAL_HOSTS.has(url.hostname) || listed.has(hostOf(url)) || !saves(request)) return;
    uncovered.add(hostOf(url));
  });
}
// "POST /rest/v1/projects on abc.supabase.co"; a local one keeps its path only
export const blockedText = (b) => `${b.method} ${b.path}${b.host ? ` on ${b.host}` : ""}`;

// Before the first page opens: the clock, when the suite pins one (it then
// runs on from there, so the app's own timers still fire), and the guard. A
// test that saves, with saving on, may save on this computer only
async function prepare(context, s, { settings }, watch) {
  if (settings.now) await context.clock.install({ time: new Date(settings.now) });
  await guardWrites(context, { reads: settings.reads ?? [], writeHosts: settings.writeHosts ?? [], local: !s.writes }, watch);
}

// ---------- What the page reported ----------------------------------------------------------------
// Uncaught errors, console errors and requests that failed or answered 400
// or more, from a test's first page. Main navigations are visits, not
// problems; a request the guard dropped or a fail step faked was asked for;
// a request cancelled by leaving the page is not the app's doing; Chromium's
// own "Failed to load resource" console line repeats a request already
// counted. Repeats fold into a count, and the list is capped
const PROBLEM_CAP = 20;
const LOCAL_ADDRESS = /\bhttps?:\/\/(?:localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)(?::\d+)?/g;
// Two problems are the same when they differ only in numbers and local
// addresses: ids, ports, line numbers
export const problemKey = (p) => p.kind === "request"
  ? `request|${p.method}|${p.path.replace(/\d+/g, "#")}|${p.status}`
  : `${p.kind}|${String(p.text).replace(LOCAL_ADDRESS, "<local>").replace(/\d+/g, "#")}`;

function watchProblems(page, problems, quiet, elapsed) {
  const add = (problem) => {
    const key = problemKey(problem), same = problems.find((p) => problemKey(p) === key);
    if (same) same.count++;
    else if (problems.length < PROBLEM_CAP) problems.push({ ...problem, at: elapsed(), count: 1 });
  };
  const line = (text) => String(text).split("\n")[0].slice(0, 300);
  const isMain = (request) => {
    if (!request.isNavigationRequest()) return false;
    try { return request.frame() === page.mainFrame(); } catch { return false; }
  };
  const where = (request) => {
    const url = new URL(request.url());
    return { method: request.method(), host: url.host, path: url.pathname };
  };
  page.on("pageerror", (error) => add({ kind: "error", text: line(error?.message ?? error) }));
  page.on("console", (message) => {
    if (message.type() !== "error" || /^Failed to load resource\b/.test(message.text())) return;
    add({ kind: "console", text: line(message.text()) });
  });
  page.on("requestfailed", (request) => {
    if (isMain(request) || quiet.has(request) || request.failure()?.errorText === "net::ERR_ABORTED") return;
    add({ kind: "request", ...where(request), status: 0 });
  });
  page.on("response", (response) => {
    const request = response.request();
    if (response.status() < 400 || isMain(request) || quiet.has(request)) return;
    add({ kind: "request", ...where(request), status: response.status() });
  });
}

function artifactStem({ role, id }) {
  const key = `${role}-${id}`;
  if (key.length <= 150 && /^[a-z0-9_.]+$/.test(role) && /^[a-z0-9_.-]+$/.test(id)) return key;
  const slug = key.replace(/[^a-z0-9_.-]/gi, "-").slice(0, 130);
  const hash = createHash("sha256").update(JSON.stringify([role, id])).digest("hex").slice(0, 12);
  return `${slug}-${hash}`;
}

function blank(s, reason, mask = captionFilter(s.steps)) {
  return {
    id: s.id, status: "not-run", reason: reason?.text ?? null, notRun: reason?.why ?? null,
    steps: s.steps.map((st) => ({ text: mask(stepText(st)), screenshot: null })),
    expect: s.expect.map((e) => ({ text: mask(expectText(e)), held: null })),
    broken: null, clip: null, visits: [], problems: [], uncovered: [], flaky: false,
  };
}

// ---------- Running --------------------------------------------------------------------------------
// Results keep the tests' order. Progress counts the selected tests
// that can run, one time per test even when it tries again. `reset`, when
// given, puts the app's data back: once before the first test and after
// every attempt of a test that saves data. If it throws, the run stops
export async function runTests({ baseUrl, tests, roles = [], out, allowWrites = false, stepMs = 10000, testMs = 60000, expectMs = 3000, retry = true, pace = 0, only = null, progress = () => {}, settings = {}, reset = null, info = null }) {
  const selection = only?.toLowerCase();
  const results = [], runnable = [];
  for (const s of tests) {
    const excluded = selection && ![s.id, s.page].some((value) => value.toLowerCase().includes(selection));
    const reason = excluded ? { why: "only", text: NOT_RUN.only() } : notRunReason(s, { baseUrl, roles, allowWrites });
    results.push(reason ? blank(s, reason) : null);
    if (!reason) runnable.push([results.length - 1, s]);
  }
  if (!runnable.length) return results;
  await Promise.all([
    mkdir(join(out, "shots"), { recursive: true }),
    mkdir(join(out, "clips"), { recursive: true, mode: 0o700 }),
  ]);
  if (reset) await reset();
  const browser = await launchBrowser();
  // Which browser recorded, for evidence a person compares later
  if (info) info.browser = `${browser.browserType().name()} ${browser.version()}`;
  try {
    let done = 0;
    for (const [at, s] of runnable) {
      progress(done, runnable.length);
      results[at] = await runTest(browser, s, { baseUrl, roles, out, stepMs, testMs, expectMs, retry, pace, settings, reset });
      done++;
    }
    progress(done, runnable.length);
  } finally {
    await browser.close();
  }
  return results;
}

async function runTest(browser, s, options) {
  const dir = await mkdtemp(join(options.out, ".recording-"));
  // After an attempt that may have saved data, put the data back, so the
  // retry and the next test start from the same place
  const tryOnce = async (into) => {
    const done = await runOne(browser, s, options, into);
    if (s.writes && options.reset) await options.reset();
    return done;
  };
  try {
    let attempt = await tryOnce(dir);
    if (attempt.result.status === "failed" && options.retry) {
      const again = await mkdtemp(join(dir, "retry-"));
      attempt = await tryOnce(again);
      attempt.result.flaky = attempt.result.status === "passed";
    }
    return await publish(attempt, options.out, artifactStem(s));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function publish({ result, dir, video }, out, stem) {
  let poster = null;
  for (const [index, step] of result.steps.entries()) {
    if (!step.screenshot) continue;
    const shot = `shots/scn-${stem}-${index + 1}.png`;
    step.screenshot = await rename(join(dir, step.screenshot), join(out, shot)).then(() => shot, () => null);
    poster = step.screenshot ?? poster;
  }
  if (!video) return result;
  const captions = `clips/${stem}.vtt`, clip = `clips/${stem}.webm`;
  try {
    const stagedCaptions = join(dir, "captions.vtt");
    await writeFile(stagedCaptions, webVtt(result.steps, result.expect));
    await rename(video, join(out, clip));
    await rename(stagedCaptions, join(out, captions));
    result.clip = { video: clip, captions, poster };
  } catch (error) {
    result.clipError = firstLine(error);
  }
  return result;
}

function watchVisits(page, baseUrl, visits, elapsed) {
  const origin = new URL(baseUrl).origin, responses = new Map();
  const isMain = (request) => {
    if (!request.isNavigationRequest()) return false;
    try { return request.frame() === page.mainFrame(); } catch { return false; }
  };
  const withoutHash = (url) => url.split("#", 1)[0];
  page.on("response", (response) => {
    if (isMain(response.request())) responses.set(withoutHash(response.url()), response.status());
  });
  page.on("requestfailed", (request) => {
    if (isMain(request)) responses.set(withoutHash(request.url()), 0);
  });
  page.on("framenavigated", (frame) => {
    if (frame !== page.mainFrame()) return;
    const url = new URL(frame.url());
    if (url.origin !== origin) return;
    const status = responses.get(withoutHash(url.href));
    if (status === 0) return;
    visits.push({ path: url.pathname.replace(/\/+$/, "") || "/", at: elapsed(), ...(status >= 400 ? { status } : {}) });
  });
}

async function runOne(browser, s, { baseUrl, roles, stepMs, testMs, expectMs, pace, settings }, dir) {
  const mask = captionFilter(s.steps);
  const r = blank(s, null, mask);
  const storageState = roles.find((x) => x.name === s.role)?.storageState;
  const options = { ...(storageState ? { storageState } : {}), ...contextOptions(settings) };
  const routes = new Map(), blocked = [], quiet = new WeakSet(), uncovered = new Set();
  let context, video;
  let started = performance.now();
  const elapsed = () => Math.round(performance.now() - started);
  const stamp = (entry) => { entry.at = elapsed(); };
  const finish = (entry) => { entry.ms = Math.max(1, elapsed() - entry.at); };
  try {
    // A recording that can't start falls back to a test without one; a
    // clock or guard that can't be set up is not a recording problem, and
    // the test must not run without it
    const open = async (contextOptions) => {
      context = await browser.newContext(contextOptions);
      started = performance.now();
      await prepare(context, s, { settings }, { blocked, quiet, uncovered }).catch((error) => { throw Object.assign(error, { setup: true }); });
      return context.newPage();
    };
    let page;
    try {
      page = await open({ ...options, recordVideo: { dir, size: options.viewport } });
      video = await page.video()?.path();
      if (!video) r.clipError = "The browser did not provide a recording.";
      // A clip's clock starts at the first frame the browser hands the
      // recorder. Left alone that is the app's first paint, however long the
      // first page takes, and every step would be timed that much late
      // against its clip. A picture taken now is that first frame, so the
      // steps are timed from here. On a busy machine the recorder now and
      // then isn't ready for it (1 in 80), so a second follows
      else {
        await page.screenshot().catch(() => {});
        started = performance.now();
        await page.screenshot().catch(() => {});
      }
    } catch (error) {
      if (error.setup) throw error;
      r.clipError = firstLine(error);
      await context?.close().catch(() => {});
      page = await open(options);
    }
    watchVisits(page, baseUrl, r.visits, elapsed);
    watchProblems(page, r.problems, quiet, elapsed);
    page.setDefaultTimeout(stepMs);
    for (let i = 0; i < s.steps.length && !r.broken; i++) {
      if (elapsed() > testMs) {
        r.broken = { step: i + 1, expect: null, saw: plainTimeLimit(testMs), raw: `Test took over ${testMs / 1000} s` };
        break;
      }
      const entry = r.steps[i];
      stamp(entry);
      try { await act(page, context, s.steps[i], { baseUrl, stepMs, routes, quiet }); }
      catch (error) {
        r.broken = { step: i + 1, expect: null, saw: mask(plainStepError(s.steps[i], error, { baseUrl })), raw: firstLine(error) };
      }
      if (pace) await page.waitForTimeout(pace).catch(() => {});
      finish(entry);
      const shot = `step-${i + 1}.png`;
      if (await page.screenshot({ path: join(dir, shot), animations: "disabled" }).then(() => true, () => false)) entry.screenshot = shot;
    }
    if (!r.broken) {
      for (let i = 0; i < s.expect.length; i++) {
        const entry = r.expect[i];
        stamp(entry);
        const c = await settle(page, s.expect[i], expectMs);
        finish(entry);
        entry.held = c.held;
        if (!c.held) {
          const plain = mask(plainCheck(s.expect[i], c.saw));
          Object.assign(entry, { saw: plain, raw: c.saw });
          r.broken ??= { step: null, expect: entry.text, saw: plain, raw: c.saw };
        }
      }
    }
    // Checked last, so the steps and checks still run and show what the app
    // did. It wins over an earlier failure: a check that waited for "Saved"
    // failed because the save was stopped, and the stop is what to fix
    const tried = [...new Set(blocked.map(blockedText))];
    if (tried.length && !s.writes) {
      r.broken = { step: null, expect: null, saw: mask(plainBlockedWrite(tried)), raw: tried.map((t) => `blocked write: ${t}`).join("; ") };
    }
    r.status = r.broken ? "failed" : "passed";
    // A test that saves, whose save to a hosted backend was stopped, didn't
    // run to the end: its result would say nothing about that save
    const hosted = blocked.find((b) => b.host);
    if (s.writes && hosted) Object.assign(r, { status: "not-run", notRun: "hosted-save", reason: NOT_RUN["hosted-save"](hosted.host), broken: null });
  } catch (error) {
    r.status = "failed";
    r.broken = { step: null, expect: null, saw: `Something went wrong: ${firstLine(error)}`, raw: firstLine(error) };
  } finally {
    if (context) await context.close().catch((error) => { r.clipError = firstLine(error); video = null; });
    r.uncovered = [...uncovered].sort();
  }
  return { result: r, dir, video };
}

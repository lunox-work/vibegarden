import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, mkdir, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { begin, changeId, changeLines, changeMain, fileSize, finish, newProblems, parseChangeArgs, seeLine, sideLine } from "../src/change.mjs";
import { sweepMedia } from "../src/output.mjs";

const exec = promisify(execFile);
const git = (repo, ...args) => exec("git", ["-C", repo, "-c", "user.name=Test", "-c", "user.email=test@example.test", "-c", "commit.gpgsign=false", ...args]);
const URL_ = "http://127.0.0.1:5190/";

const yearly = (over = {}) => ({ id: "pricing.custom.yearly", page: "/pricing", role: "guest", kind: "custom", label: "Yearly prices", title: "Yearly billing shows yearly prices", writes: false,
  steps: [{ goto: "/pricing" }, { click: { role: "tab", name: "Yearly" } }], expect: [{ visible: { text: "$120" } }, { visible: { text: "$390" } }], ...over });

async function app(t, { inGit = true, tests = [yearly()] } = {}) {
  const temp = await realpath(await mkdtemp(join(tmpdir(), "vibegarden-change-")));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const repo = join(temp, "app"), out = join(temp, "out");
  await mkdir(join(repo, ".vibegarden"), { recursive: true });
  await writeFile(join(repo, "package.json"), JSON.stringify({ name: "app", dependencies: { "react-router-dom": "6" } }));
  await writeFile(join(repo, ".vibegarden", "tests.generated.json"), JSON.stringify({ version: 1, settings: { now: "2026-12-07T09:00:00Z" }, tests }));
  if (inGit) { await git(repo, "init", "-q"); await git(repo, "add", "-A"); await git(repo, "commit", "-qm", "start"); }
  return { repo, out };
}
const commit = async (repo, file = "edit.txt", text = String(Math.random())) => { await writeFile(join(repo, file), text); await git(repo, "add", "-A"); await git(repo, "commit", "-qm", "edit"); };

// Writes media where the real runner does, and returns its result shape
function fakeRunner({ status = "passed", clip = true, calls = [], before = null, problems = [] } = {}) {
  return async ({ tests, out, retry, info, settings }) => {
    calls.push({ tests, retry, settings });
    if (before) await before();
    const s = tests[0];
    await mkdir(join(out, "shots"), { recursive: true });
    await mkdir(join(out, "clips"), { recursive: true });
    const steps = [];
    for (const [i, step] of s.steps.entries()) {
      const shot = `shots/scn-${s.role}-${s.id}-${i + 1}.png`;
      await writeFile(join(out, shot), `png ${i}`);
      steps.push({ text: "goto" in step ? `Go to ${step.goto}` : "Click Yearly", screenshot: shot, at: i * 400, ms: 300 });
    }
    if (clip) { await writeFile(join(out, `clips/${s.role}-${s.id}.webm`), "webm"); await writeFile(join(out, `clips/${s.role}-${s.id}.vtt`), "WEBVTT"); }
    if (info) info.browser = "chromium 999";
    const failed = status === "failed";
    return [{ id: s.id, status, reason: null, steps,
      expect: s.expect.map((e, i) => ({ text: `“${e.visible.text}” is visible`, held: failed && i === 0 ? false : true, ...(failed && i === 0 ? { saw: "Nothing matched", raw: "Nothing matched" } : {}), at: 900 + i, ms: 5 })),
      broken: failed ? { step: null, expect: "“$120” is visible", saw: "We looked for text “$120” but nothing matched.", raw: "Nothing matched at http://127.0.0.1:5190/pricing" } : null,
      clip: clip ? { video: `clips/${s.role}-${s.id}.webm`, captions: `clips/${s.role}-${s.id}.vtt`, poster: steps.at(-1).screenshot } : null,
      clipError: clip ? undefined : "The browser did not provide a recording.", visits: [], problems: structuredClone(problems), flaky: false }];
  };
}
const opts = (repo, out, over = {}) => ({ action: "before", repo, url: URL_, out, test: "pricing.custom.yearly", name: "Pricing annual savings", ...over });
const finishOpts = (repo, out, id) => ({ action: "after", repo, url: URL_, out, id });
const read = async (path) => readFile(path, "utf8");

test("arguments: before needs only a test; after nothing; an address given is local", () => {
  assert.equal(parseChangeArgs(["--help"], "before").help, true);
  const o = parseChangeArgs(["a.b", "--url", "http://127.0.0.1:5190", "--name", "Savings", "--seed", "data.sql@1"], "before");
  assert.deepEqual([o.action, o.repo, o.url, o.test, o.name, o.seed], ["before", ".", URL_, "a.b", "Savings", "data.sql@1"]);
  const bare = parseChangeArgs(["a.b"], "before");
  assert.deepEqual([bare.url, bare.name, bare.allowWrites], [undefined, undefined, false], "the address and the name are found later");
  assert.equal(parseChangeArgs(["a.b", "--reset", "npm run db:reset"], "before").allowWrites, true, "a reset command lets the test save data");
  assert.throws(() => parseChangeArgs([], "before"), /before needs the id of the test to record/);
  assert.throws(() => parseChangeArgs(["a.b", "--role", "guest"], "before"), /unknown argument --role/);
  assert.deepEqual(parseChangeArgs([], "after").id, undefined);
  assert.throws(() => parseChangeArgs(["--url", "https://example.com"], "after"), /local URL/);
  assert.throws(() => parseChangeArgs(["--id", "../x"], "after"), /not a change id/);
  assert.throws(() => parseChangeArgs(["a.b"], "after"), /unknown argument a\.b/);
  assert.equal(changeId("Pricing: annual savings!", "3f9a"), "pricing-annual-savings-3f9a");
  assert.equal(changeId("💸", "0000"), "change-0000");
});

test("begin freezes one test, records it, and exports evidence with nothing private", async (t) => {
  const { repo, out } = await app(t);
  // A full run's files, to show a pair never touches them
  await mkdir(join(out, "history"), { recursive: true });
  await writeFile(join(out, "flow.json"), "{\"run\":1}"); await writeFile(join(out, "history", "history.json"), "{\"runs\":[]}");
  const calls = [];
  const result = await begin(opts(repo, out, { seed: "data.sql@abc" }), { runner: fakeRunner({ calls }) });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].retry, false, "retries off");
  assert.deepEqual(calls[0].settings, { now: "2026-12-07T09:00:00Z" });
  assert.equal(calls[0].tests[0].source, undefined);
  const { pair } = result;
  assert.match(pair.id, /^pricing-annual-savings-[0-9a-f]{4}$/);
  assert.equal(pair.before.complete, true);
  assert.equal(pair.before.clip.video, "before/clips/guest-pricing.custom.yearly.webm");
  assert.equal(await read(join(result.dir, pair.before.clip.video)), "webm");
  assert.match(pair.before.revision, /^[0-9a-f]{7,}$/);
  assert.equal(await read(join(out, "flow.json")), "{\"run\":1}");
  assert.equal(await read(join(out, "history", "history.json")), "{\"runs\":[]}");

  const files = (await readdir(result.evidence)).sort();
  assert.deepEqual(files, [`${pair.id}.before.step-1.png`, `${pair.id}.before.step-2.png`, `${pair.id}.before.vtt`, `${pair.id}.before.webm`, `${pair.id}.vibegarden.json`]);
  const text = await read(join(result.evidence, `${pair.id}.vibegarden.json`));
  const manifest = JSON.parse(text);
  assert.deepEqual([manifest.vibegarden, manifest.version, manifest.kind, manifest.role, manifest.page], ["evidence", 1, "change", "guest", "/pricing"]);
  assert.deepEqual(manifest.test, { id: "pricing.custom.yearly", label: "Yearly billing shows yearly prices" });
  assert.equal(manifest.after, null);
  assert.equal(manifest.seed, "data.sql@abc");
  assert.deepEqual(manifest.capture, { profile: "desktop", viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, touch: false, mobile: false, browser: "chromium 999" });
  assert.deepEqual(manifest.before.clip, { video: `${pair.id}.before.webm`, captions: `${pair.id}.before.vtt`, poster: `${pair.id}.before.step-2.png` });
  assert.ok(!text.includes(out) && !text.includes(repo) && !text.includes("127.0.0.1") && !text.includes("storageState"), "no absolute path, URL or session");
  const lines = changeLines(result, opts(repo, out));
  assert.match(lines[0], /^Change: pricing-annual-savings-[0-9a-f]{4} · Pricing annual savings$/);
  assert.equal(lines[1], "Test: Yearly billing shows yearly prices · Visitor · /pricing");
  assert.match(lines[2], /^Before: Works · app at [0-9a-f]+ · recorded in \d+\.\d s$/);
  assert.equal(lines.at(-1), "Next: make the change, then run: vibegarden after");
  assert.equal(lines.at(-2), `File: ${join(result.dir, `${pair.id}.vibegarden.json`)} (${fileSize(result.bytes)}; choose it with Open a change in the garden, or drop it there)`);

  // One file beside the folder: the same manifest and every file's bytes
  assert.equal(result.file, join(out, "pairs", pair.id, `${pair.id}.vibegarden.json`));
  const oneText = await read(result.file);
  const one = JSON.parse(oneText);
  const { files: inside, ...rest } = one;
  assert.deepEqual(rest, manifest);
  assert.deepEqual(Object.keys(inside).sort(), files.filter((n) => !n.endsWith(".json")));
  for (const [name, { type, data }] of Object.entries(inside)) {
    assert.match(name, /^[A-Za-z0-9][A-Za-z0-9._-]*\.(png|webm|vtt)$/);
    assert.equal(type, { png: "image/png", webm: "video/webm", vtt: "text/vtt" }[name.split(".").at(-1)]);
    assert.deepEqual(Buffer.from(data, "base64"), await readFile(join(result.evidence, name)), `${name} round-trips`);
  }
  assert.ok(!oneText.includes(out) && !oneText.includes(repo) && !oneText.includes("127.0.0.1") && !oneText.includes("storageState"), "no absolute path, URL or session in the one file");
  assert.equal(result.bytes, Buffer.byteLength(oneText));
  assert.equal(fileSize(4_200_000), "4.2 MB");
  assert.equal(fileSize(620_400), "620 KB");
  // A full run's sweep only reads shots/ and clips/
  assert.deepEqual(await sweepMedia(out), []);
  assert.equal(await read(join(result.dir, pair.before.clip.video)), "webm");
});

test("before names a missing test, and takes the name from the test's title", async (t) => {
  const { repo, out } = await app(t);
  await assert.rejects(begin(opts(repo, out, { test: "pricing.yearly" }), { runner: fakeRunner() }), /No test with id pricing.yearly .*Did you mean pricing.custom.yearly\?/);
  const { pair } = await begin(opts(repo, out, { name: undefined }), { runner: fakeRunner() });
  assert.equal(pair.name, "Yearly billing shows yearly prices");
  assert.match(pair.id, /^yearly-billing-shows-yearly-prices-[0-9a-f]{4}$/);
});

test("after finishes the one open change, and asks which when several are", async (t) => {
  const { repo, out } = await app(t);
  await assert.rejects(finish(finishOpts(repo, out, undefined), { runner: fakeRunner() }), /^Error: No change is waiting for its after side\. Start one with vibegarden before <test>\.$/);
  const first = await begin(opts(repo, out), { runner: fakeRunner() });
  await commit(repo);
  const done = await finish(finishOpts(repo, out, undefined), { runner: fakeRunner() });
  assert.equal(done.pair.id, first.pair.id);
  const a = await begin(opts(repo, out, { name: "One" }), { runner: fakeRunner() });
  const b = await begin(opts(repo, out, { name: "Two" }), { runner: fakeRunner() });
  const asked = await finish(finishOpts(repo, out, undefined), { runner: fakeRunner() }).catch((e) => e.message);
  assert.equal(asked, `2 changes are waiting for their after side. Name one with --id:\n  ${a.pair.id} · One\n  ${b.pair.id} · Two`);
});

test("finish waits for a new revision, records once, and refuses a conflicting one", async (t) => {
  const { repo, out } = await app(t);
  const { pair } = await begin(opts(repo, out), { runner: fakeRunner() });
  const baseline = await read(join(out, "pairs", pair.id, "before", "clips", "guest-pricing.custom.yearly.webm"));
  await assert.rejects(finish(finishOpts(repo, out, pair.id), { runner: fakeRunner() }), /still at [0-9a-f]+, as when this change began/);
  await commit(repo);
  const calls = [];
  const done = await finish(finishOpts(repo, out, pair.id), { runner: fakeRunner({ status: "failed", calls }) });
  assert.equal(done.saved, false);
  assert.equal(done.pair.after.status, "failed");
  assert.equal(done.pair.after.complete, true, "a failed check is still whole evidence");
  assert.notEqual(done.pair.after.revision, done.pair.before.revision);
  assert.deepEqual(calls[0].tests[0], pair.frozen.test);
  const manifest = JSON.parse(await read(join(done.evidence, `${pair.id}.vibegarden.json`)));
  assert.equal(manifest.after.checks[0].held, false);
  assert.equal(manifest.after.broken.saw, "We looked for text “$120” but nothing matched.");
  assert.ok(!JSON.stringify(manifest).includes("Nothing matched at http"), "raw errors stay private");
  const one = JSON.parse(await read(done.file));
  assert.equal(one.after.checks[0].held, false);
  assert.ok(Object.keys(one.files).includes(`${pair.id}.after.webm`) && Object.keys(one.files).includes(`${pair.id}.before.webm`), "both sides in the one file");
  assert.match(sideLine("after", done.pair.after), /^After: Broken · We looked for text “\$120” but nothing matched\. · app at/);
  // Again at the same revision: the saved result, no new recording
  const again = await finish(finishOpts(repo, out, pair.id), { runner: fakeRunner({ calls }) });
  assert.equal(again.saved, true);
  assert.equal(calls.length, 1);
  assert.equal(changeLines(again, finishOpts(repo, out, pair.id))[2], "Already finished: these are the saved results.");
  // A pair finished before the one file existed gets it on the next finish
  await rm(done.file);
  const regrown = await finish(finishOpts(repo, out, pair.id), { runner: fakeRunner({ calls }) });
  assert.equal(calls.length, 1);
  assert.equal(JSON.parse(await read(regrown.file)).after.status, "failed");
  await commit(repo);
  await assert.rejects(finish(finishOpts(repo, out, pair.id), { runner: fakeRunner() }), /already finished with the app at .*Record it again with vibegarden after --again, or start a new one with vibegarden before pricing\.custom\.yearly\./);
  assert.equal(await read(join(out, "pairs", pair.id, "before", "clips", "guest-pricing.custom.yearly.webm")), baseline);
});

test("after --again records the after side once more, for the change begun last", async (t) => {
  const { repo, out } = await app(t);
  await assert.rejects(finish({ ...finishOpts(repo, out, undefined), again: true }, { runner: fakeRunner() }), /^Error: No change is recorded yet\. Start one with vibegarden before <test>\.$/);
  const first = await begin(opts(repo, out, { name: "One" }), { runner: fakeRunner() });
  await commit(repo);
  await finish(finishOpts(repo, out, first.pair.id), { runner: fakeRunner() });
  await new Promise((r) => setTimeout(r, 5));
  const { pair } = await begin(opts(repo, out, { name: "Two" }), { runner: fakeRunner() });
  const baseline = await read(join(out, "pairs", pair.id, "before", "clips", "guest-pricing.custom.yearly.webm"));
  await commit(repo);
  const broken = await finish(finishOpts(repo, out, undefined), { runner: fakeRunner({ status: "failed" }) });
  assert.equal(broken.pair.after.status, "failed");
  // The app was fixed without a new commit: the same change, recorded again
  const calls = [];
  const fixed = await finish({ ...finishOpts(repo, out, undefined), again: true }, { runner: fakeRunner({ calls }) });
  assert.equal(fixed.pair.id, pair.id, "the change begun last, finished or not");
  assert.equal(fixed.saved, false);
  assert.equal(fixed.pair.after.status, "passed");
  assert.deepEqual(calls[0].tests[0], pair.frozen.test, "still the test frozen at before");
  assert.equal(JSON.parse(await read(fixed.file)).after.status, "passed", "the one file carries the new after side");
  assert.equal(await read(join(out, "pairs", pair.id, "before", "clips", "guest-pricing.custom.yearly.webm")), baseline, "the before side is never touched");
  assert.deepEqual((await readdir(join(out, "pairs"))).filter((n) => n.startsWith(".")), [], "no staging left");
  // Named with --id, an earlier change can be recorded again too
  const earlier = await finish({ ...finishOpts(repo, out, first.pair.id), again: true }, { runner: fakeRunner({ status: "failed" }) });
  assert.equal(earlier.pair.after.status, "failed");
  assert.deepEqual(parseChangeArgs(["--again"], "after").again, true);
  assert.throws(() => parseChangeArgs(["x", "--again"], "before"), /--again/);
});

test("the See it line names the garden that answers: the app's own, the live garden, or how to open one", async () => {
  const asked = [];
  const only = (...origins) => async (origin) => { asked.push(origin); return origins.includes(origin); };
  assert.equal(await seeLine("pricing-3f9a", "http://localhost:5173/", { serves: only("http://localhost:5173", "http://localhost:5199") }), "See it: http://localhost:5173/vibegarden/change/pricing-3f9a");
  assert.deepEqual(asked, ["http://localhost:5173"], "the app's own dev server first");
  assert.equal(await seeLine("pricing-3f9a", "http://localhost:5173/", { serves: only("http://localhost:5199") }), "See it: http://localhost:5199/vibegarden/change/pricing-3f9a");
  assert.equal(await seeLine("pricing-3f9a", "http://localhost:5173/", { serves: only() }), "See it: run vibegarden, then open http://localhost:5199/vibegarden/change/pricing-3f9a");
});

test("finish uses the frozen test and says when the suite drifted", async (t) => {
  const { repo, out } = await app(t);
  const { pair } = await begin(opts(repo, out), { runner: fakeRunner() });
  await writeFile(join(repo, ".vibegarden", "tests.generated.json"), JSON.stringify({ version: 1, settings: { now: "2026-12-07T09:00:00Z" }, tests: [yearly({ expect: [{ visible: { text: "$121" } }] })] }));
  await git(repo, "commit", "-qam", "loosen");
  const calls = [];
  const done = await finish(finishOpts(repo, out, pair.id), { runner: fakeRunner({ calls }) });
  assert.deepEqual(calls[0].tests[0].expect, [{ visible: { text: "$120" } }, { visible: { text: "$390" } }]);
  assert.equal(done.pair.drift, "The test file changed since begin. This change used the steps and checks saved then.");
});

test("finish reads the same test files begin was given", async (t) => {
  const { repo, out } = await app(t, { tests: [] });
  // The test lives only in a file named with --tests, outside the default suite
  const own = join(repo, "my-tests.json");
  await writeFile(own, JSON.stringify({ version: 1, tests: [yearly()] }));
  await git(repo, "add", "-A"); await git(repo, "commit", "-qm", "own tests");
  const { pair } = await begin(opts(repo, out, { tests: own }), { runner: fakeRunner() });
  await commit(repo);
  const done = await finish(finishOpts(repo, out, pair.id), { runner: fakeRunner() });
  assert.equal(done.pair.drift, null);
});

test("an interrupted finish leaves the baseline, and the next finish recovers", async (t) => {
  const { repo, out } = await app(t);
  const { pair, dir, file } = await begin(opts(repo, out), { runner: fakeRunner() });
  const before = await read(join(dir, "pair.json")), oneBefore = await read(file);
  await commit(repo);
  await assert.rejects(finish(finishOpts(repo, out, pair.id), { runner: fakeRunner({ before: () => { throw new Error("killed"); } }) }), /killed/);
  assert.equal(await read(join(dir, "pair.json")), before);
  assert.equal(await read(file), oneBefore, "the one file is still the before side, readable");
  assert.deepEqual((await readdir(dir)).filter((n) => n.includes(".json.")), [], "no half-written one file");
  assert.deepEqual((await readdir(join(out, "pairs"))).filter((n) => n.startsWith(".")), [], "no staging left");
  // A crash after the rename but before pair.json named it
  await mkdir(join(dir, "after", "clips"), { recursive: true });
  await writeFile(join(dir, "after", "clips", "half.webm"), "");
  const done = await finish(finishOpts(repo, out, pair.id), { runner: fakeRunner() });
  assert.equal(done.pair.after.complete, true);
  assert.deepEqual((await readdir(join(dir, "after", "clips"))).sort(), ["guest-pricing.custom.yearly.vtt", "guest-pricing.custom.yearly.webm"]);
});

test("two finishes at once settle on one after side", async (t) => {
  const { repo, out } = await app(t);
  const { pair } = await begin(opts(repo, out), { runner: fakeRunner() });
  await commit(repo);
  const calls = [];
  const slow = fakeRunner({ calls, before: () => new Promise((r) => setTimeout(r, 50)) });
  const [a, b] = await Promise.all([finish(finishOpts(repo, out, pair.id), { runner: slow }), finish(finishOpts(repo, out, pair.id), { runner: slow })]);
  assert.deepEqual([a.saved, b.saved].sort(), [false, true]);
  assert.equal(a.pair.after.at, b.pair.after.at);
  assert.deepEqual((await readdir(join(out, "pairs"))).filter((n) => n.startsWith(".")), []);
});

test("a missing clip is an incomplete side; outside git a finished pair returns its result", async (t) => {
  const { repo, out } = await app(t, { inGit: false });
  const { pair } = await begin(opts(repo, out), { runner: fakeRunner({ clip: false }) });
  assert.equal(pair.before.complete, false);
  assert.equal(sideLine("before", pair.before), "Before: incomplete · No clip was recorded: The browser did not provide a recording. · app revision unknown (not in git)");
  const done = await finish(finishOpts(repo, out, pair.id), { runner: fakeRunner() });
  assert.equal(done.saved, false);
  const again = await finish(finishOpts(repo, out, pair.id), { runner: fakeRunner() });
  assert.equal(again.saved, true);
  assert.equal(again.note, "This change already finished. To record its after side again, run vibegarden after --again.");
  assert.equal(await finish(finishOpts(repo, out, "nope-0000"), { runner: fakeRunner() }).catch((e) => e.message), `No change nope-0000 in ${join(out, "pairs")}. Start one with vibegarden before <test>.`);
});

test("finish names what the page reports after the change that it didn't before, and keeps console text private", async (t) => {
  const { repo, out } = await app(t);
  const known = [{ kind: "console", text: "Boom 1 at http://127.0.0.1:5190/x", at: 10, count: 1 }, { kind: "request", method: "GET", host: "127.0.0.1:54321", path: "/auth/v1/user", status: 401, at: 20, count: 1 }];
  const { pair } = await begin(opts(repo, out), { runner: fakeRunner({ problems: known }) });
  await commit(repo);
  const fresh = [
    { kind: "console", text: "Boom 2 at http://localhost:5191/x", at: 12, count: 3 },
    { kind: "error", text: "Price is undefined (token abc123)", at: 30, count: 1 },
    { kind: "request", method: "GET", host: "127.0.0.1:54321", path: "/auth/v1/user", status: 401, at: 20, count: 1 },
    { kind: "request", method: "POST", host: "127.0.0.1:54321", path: "/rest/v1/plans", status: 500, at: 40, count: 1 },
  ];
  const done = await finish(finishOpts(repo, out, pair.id), { runner: fakeRunner({ problems: fresh }) });
  const news = newProblems(done.pair);
  assert.deepEqual(news.errors.map((p) => p.text), ["Price is undefined (token abc123)"], "the same console line with other numbers and addresses is not new");
  assert.deepEqual(news.requests.map((p) => p.path), ["/rest/v1/plans"]);
  assert.match(sideLine("after", done.pair.after, news), /^After: Works · 1 new error in the page · 1 request now fails \(POST \/rest\/v1\/plans\) · app at [0-9a-f]+ · recorded in /);
  assert.match(changeLines(done, finishOpts(repo, out, pair.id))[3], /^After: Works · 1 new error in the page · 1 request now fails/);
  // pair.json keeps the text; the shared files carry counts and request lines
  assert.equal(JSON.parse(await read(join(done.dir, "pair.json"))).after.problems[1].text, "Price is undefined (token abc123)");
  for (const file of [done.file, join(done.evidence, `${pair.id}.vibegarden.json`)]) {
    const text = await read(file), m = JSON.parse(text);
    assert.ok(!text.includes("Price is undefined") && !text.includes("Boom") && !text.includes("abc123") && !text.includes("54321"), "no console text, token or address");
    assert.deepEqual(m.before.problems, { errors: 1, requests: ["GET /auth/v1/user (401)"] });
    assert.deepEqual(m.after.problems, { errors: 2, requests: ["GET /auth/v1/user (401)", "POST /rest/v1/plans (500)"] });
    assert.deepEqual(m.newProblems, { known: true, errors: 1, requests: ["POST /rest/v1/plans (500)"] });
  }
  // Nothing new, an incomplete before side, an after side that didn't run
  const side = (over) => ({ complete: true, status: "passed", problems: [], ...over });
  assert.deepEqual(newProblems({ before: side({ problems: known }), after: side({ problems: known }) }), { known: true, errors: [], requests: [] });
  assert.match(sideLine("after", { ...done.pair.after }, { known: true, errors: [], requests: [] }), /^After: Works · no new errors in the page · app at/);
  assert.deepEqual(newProblems({ before: side({ complete: false }), after: side() }), { known: false });
  assert.deepEqual(newProblems({ before: side({ problems: undefined }), after: side() }), { known: false }, "a before side from an older Vibegarden kept no problems");
  assert.match(sideLine("after", done.pair.after, { known: false }), /^After: Works · can't tell what's new: the before side is incomplete · app at/);
  assert.equal(newProblems({ before: side(), after: side({ status: "not-run" }) }), null);
});

// ---------- begin --at: the before side from a copy at an earlier commit ----------
// A tiny app whose page says which version it is, what its dependency and
// its untracked environment file say
const SERVER = `import { createServer } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import dep from "dep";
const port = Number(process.argv[2]);
createServer((req, res) => {
  const env = existsSync(".env.local") ? readFileSync(".env.local", "utf8").trim() : "no env";
  res.setHeader("content-type", "text/html");
  res.end(readFileSync("page.html", "utf8") + " · " + dep + " · " + (env.startsWith("SECRET=") ? "env ok" : env));
}).listen(port, "127.0.0.1", () => console.log("listening on " + port));
`;
async function versionedApp(t) {
  const { repo, out } = await app(t);
  await writeFile(join(repo, ".gitignore"), "node_modules/\n.env.local\n");
  await writeFile(join(repo, "server.mjs"), SERVER);
  await writeFile(join(repo, "page.html"), "Pricing $120");
  await writeFile(join(repo, "package-lock.json"), '{"lockfileVersion":3}');
  await git(repo, "add", "-A"); await git(repo, "commit", "-qm", "before savings");
  await writeFile(join(repo, "page.html"), "Pricing $120 Save $24");
  await git(repo, "commit", "-qam", "savings");
  // Installed and untracked: only in the checkout
  await mkdir(join(repo, "node_modules", "dep"), { recursive: true });
  await writeFile(join(repo, "node_modules", "dep", "package.json"), '{"name":"dep","type":"module","main":"index.js"}');
  await writeFile(join(repo, "node_modules", "dep", "index.js"), 'export default "dep linked";');
  await writeFile(join(repo, ".env.local"), "SECRET=hunter2-token");
  return { repo, out };
}
// Reads the page it is pointed at, as a browser would
function fetchingRunner(seen = []) {
  const inner = fakeRunner();
  return async (args) => { seen.push({ url: args.baseUrl, body: await (await fetch(args.baseUrl)).text() }); return inner(args); };
}
const checkoutState = async (repo) => Promise.all([git(repo, "status", "--porcelain"), git(repo, "rev-parse", "HEAD"), git(repo, "branch", "--list"), git(repo, "worktree", "list", "--porcelain")]).then((r) => r.map((x) => x.stdout));
const START = `${JSON.stringify(process.execPath)} server.mjs {port}`;

test("begin --at records the before side from a copy at an earlier commit, then removes it", async (t) => {
  const { repo, out } = await versionedApp(t);
  const state = await checkoutState(repo);
  const seen = [], said = [];
  const result = await begin(opts(repo, out, { at: "HEAD~1", start: START, say: (line) => said.push(line) }), { runner: fetchingRunner(seen) });
  const short = (await git(repo, "rev-parse", "--short", "HEAD~1")).stdout.trim();
  assert.equal(seen.length, 1);
  assert.match(seen[0].url, /^http:\/\/127\.0\.0\.1:\d+\/$/);
  assert.notEqual(new URL(seen[0].url).port, "5190", "a free port, not the app's");
  assert.equal(seen[0].body, "Pricing $120 · dep linked · env ok", "the earlier page, with the checkout's dependencies and environment");
  assert.ok(said.includes(`Starting the app at ${short} from a copy…`));
  assert.equal(result.pair.before.revision, short);
  assert.equal(result.pair.before.fromCopy, true);
  assert.match(changeLines(result, opts(repo, out))[2], new RegExp(`^Before: Works · app at ${short}, started from a copy · recorded in \\d+\\.\\d s$`));
  assert.equal(changeLines(result, opts(repo, out)).at(-1), "Next: when your app shows the change, run: vibegarden after");
  for (const file of [join(result.dir, "pair.json"), result.file]) assert.ok(!(await read(file)).includes("hunter2"), "the environment never leaves the copy");
  // Gone: the copy, its server and its record; the checkout as it was
  assert.deepEqual(await readdir(join(out, "worktrees")), []);
  assert.equal(await fetch(seen[0].url).then(() => "answered", () => "gone"), "gone");
  assert.deepEqual(await checkoutState(repo), state);
  // Finish on the checkout as usual, with the app running there: the after side has the savings
  const { spawn } = await import("node:child_process");
  const port = 5300 + Math.floor(Math.random() * 400);
  const live = spawn(process.execPath, ["server.mjs", String(port)], { cwd: repo, stdio: ["ignore", "pipe", "ignore"] });
  t.after(() => live.kill());
  await new Promise((r) => live.stdout.once("data", r));
  const after = [];
  const done = await finish({ ...finishOpts(repo, out, result.pair.id), url: `http://127.0.0.1:${port}/` }, { runner: fetchingRunner(after) });
  assert.equal(after[0].body, "Pricing $120 Save $24 · dep linked · env ok");
  assert.equal(done.pair.after.revision, (await git(repo, "rev-parse", "--short", "HEAD")).stdout.trim());
  assert.equal(done.pair.after.fromCopy, undefined);
});

test("begin --at says plainly what stops it, and leaves nothing behind", async (t) => {
  const { repo, out } = await versionedApp(t);
  const state = await checkoutState(repo);
  const at = (over) => begin(opts(repo, out, { at: "HEAD~1", start: START, ...over }), { runner: fetchingRunner() });
  const short = (await git(repo, "rev-parse", "--short", "HEAD~1")).stdout.trim();
  // Without --start a Vite or Next app's own command runs the copy; this app has neither
  assert.equal(parseChangeArgs(["a", "--at", "HEAD~1"], "before").start, undefined);
  await assert.rejects(at({ start: undefined }), /^Error: --at needs --start here: the command that runs the app, with \{port\} where the port goes\.$/);
  assert.throws(() => parseChangeArgs(["a", "--at", "HEAD~1", "--start", " "], "before"), /--start needs a command/);
  assert.throws(() => parseChangeArgs(["--at", "HEAD~1", "--start", "x"], "after"), /unknown argument --at/);
  assert.throws(() => parseChangeArgs(["a", "--start", "x"], "before"), /--start and --install go with --at/);
  await assert.rejects(at({ at: "8d637e" }), /^Error: No commit 8d637e in this repository\.$/);
  await assert.rejects(at({ start: `${JSON.stringify(process.execPath)} -e "console.log('port in use'); process.exit(3)"` }), new RegExp(`^Error: The copy at ${short} stopped before it answered \\(exit 3\\)\\. Its last lines:\\nport in use$`));
  await assert.rejects(at({ start: `${JSON.stringify(process.execPath)} -e "console.log('still building'); setInterval(() => {}, 1000)"`, copyWaitMs: 3000 }), new RegExp(`^Error: The copy at ${short} didn't answer within 3 s\\. Its last lines:\\nstill building$`));
  // A different lockfile at the earlier commit needs --install
  await writeFile(join(repo, "package-lock.json"), '{"lockfileVersion":3,"packages":{}}');
  await git(repo, "commit", "-qam", "new dependency");
  const older = (await git(repo, "rev-parse", "--short", "HEAD~1")).stdout.trim();
  await assert.rejects(at({ at: "HEAD~2" }), new RegExp(`^Error: The app's dependencies differ at ${short}\\. Add --install with the command that installs them\\.$`));
  await assert.rejects(at({ at: "HEAD~2", install: `${JSON.stringify(process.execPath)} -e "console.log('no network'); process.exit(1)"` }), /^Error: --install exited with 1\. Its last lines:\nno network$/);
  const installed = [];
  const install = `${JSON.stringify(process.execPath)} -e "require('fs').mkdirSync('node_modules/dep',{recursive:true});require('fs').writeFileSync('node_modules/dep/package.json','{\\"name\\":\\"dep\\",\\"type\\":\\"module\\",\\"main\\":\\"index.js\\"}');require('fs').writeFileSync('node_modules/dep/index.js','export default \\"dep installed\\"')"`;
  await begin(opts(repo, out, { at: "HEAD~2", start: START, install }), { runner: fetchingRunner(installed) });
  assert.equal(installed[0].body, "Pricing $120 · dep installed · env ok");
  assert.notEqual(older, short);
  // A signed-in journey's saved sign-in belongs to the app's own address
  await writeFile(join(repo, ".vibegarden", "tests.generated.json"), JSON.stringify({ version: 1, tests: [yearly({ role: "member" })] }));
  await assert.rejects(begin(opts(repo, out, { at: "HEAD~1", start: START }), { runner: fetchingRunner() }), /^Error: --at records Visitor tests only for now: a saved sign-in belongs to the app's own address\.$/);
  assert.deepEqual(await readdir(join(out, "worktrees")), []);
  await git(repo, "checkout", "--", ".vibegarden/tests.generated.json");
  const paths = (list) => list.split("\n").filter((l) => l.startsWith("worktree "));
  const [status, , branches, worktrees] = await checkoutState(repo);
  assert.deepEqual(paths(worktrees), paths(state[3]), "no worktree left registered");
  assert.deepEqual([status, branches], [state[0], state[2]], "no new branch, nothing changed in the checkout");
});

test("a copy a killed begin --at left behind is removed by the next change command", async (t) => {
  const { repo, out } = await versionedApp(t);
  const { spawn } = await import("node:child_process");
  // What a SIGKILLed begin leaves: a worktree, its record and a server still running
  const id = "killed-0000", dir = join(out, "worktrees");
  await mkdir(dir, { recursive: true });
  await git(repo, "worktree", "add", "--detach", join(dir, id), "HEAD~1");
  const server = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { detached: true, stdio: "ignore" });
  const owner = spawn(process.execPath, ["-e", "0"]);
  await new Promise((r) => owner.on("exit", r));
  await writeFile(join(dir, `${id}.json`), JSON.stringify({ pid: owner.pid, repo, server: server.pid }));
  // And a copy whose owner is still running: left alone
  await mkdir(join(dir, "busy-0000"));
  await writeFile(join(dir, "busy-0000.json"), JSON.stringify({ pid: server.pid, repo, server: null }));
  const serverGone = new Promise((r) => server.on("exit", r));
  await begin(opts(repo, out), { runner: fakeRunner() });
  await serverGone;
  assert.deepEqual((await readdir(dir)).sort(), ["busy-0000", "busy-0000.json"]);
  assert.doesNotMatch((await git(repo, "worktree", "list")).stdout, /killed-0000/);
});

test("stopping begin --at mid-recording stops the copy's app and removes the copy", async (t) => {
  const { repo, out } = await versionedApp(t);
  const { spawn } = await import("node:child_process");
  const marker = join(out, "..", "recording.txt");
  // A begin whose recording never ends, in its own process
  const script = `import { begin } from ${JSON.stringify(new URL("../src/change.mjs", import.meta.url).href)};
import { writeFileSync } from "node:fs";
const o = ${JSON.stringify(opts(repo, out, { at: "HEAD~1", start: START }))};
await begin(o, { runner: async ({ baseUrl }) => { writeFileSync(${JSON.stringify(marker)}, baseUrl); await new Promise(() => {}); } });`;
  const child = spawn(process.execPath, ["--input-type=module", "-e", script], { stdio: "ignore" });
  const exited = new Promise((r) => child.on("exit", (code) => r(code)));
  let url = null;
  for (let i = 0; i < 200 && !url; i++) { url = await read(marker).catch(() => null); if (!url) await new Promise((r) => setTimeout(r, 50)); }
  assert.ok(url, "the recording started");
  assert.equal((await (await fetch(url)).text()).split(" · ")[0], "Pricing $120");
  child.kill("SIGTERM");
  assert.equal(await exited, 143);
  assert.equal(await fetch(url).then(() => "answered", () => "gone"), "gone");
  assert.deepEqual(await readdir(join(out, "worktrees")), []);
  assert.doesNotMatch((await git(repo, "worktree", "list")).stdout, /worktrees/);
  assert.equal((await git(repo, "status", "--porcelain")).stdout, "");
});

test("each side marks itself as recording while its test runs, and the mark goes on every way out", async (t) => {
  const { repo, out } = await app(t);
  const mark = join(out, "pairs", ".recording.json");
  const seen = [];
  const peek = async () => seen.push(JSON.parse(await read(mark)));
  const begun = await begin(opts(repo, out), { runner: fakeRunner({ before: peek }) });
  assert.deepEqual(Object.keys(seen[0]).sort(), ["at", "id", "name", "pid", "side"]);
  assert.deepEqual([seen[0].id, seen[0].name, seen[0].side, seen[0].pid], [begun.pair.id, "Pricing annual savings", "before", process.pid]);
  await assert.rejects(read(mark), { code: "ENOENT" });
  await commit(repo);
  await finish(finishOpts(repo, out, begun.pair.id), { runner: fakeRunner({ before: peek }) });
  assert.equal(seen[1].side, "after");
  await assert.rejects(read(mark), { code: "ENOENT" });
  await assert.rejects(begin(opts(repo, out), { runner: async () => { await peek(); throw new Error("browser crashed"); } }), /browser crashed/);
  assert.equal(seen.length, 3);
  await assert.rejects(read(mark), { code: "ENOENT" }, "gone after a failure too");
});

// ---------- Starting the app for a recording -----------------------------------------------------
// A dev script that serves the app (and a garden page) on the port it names
const DEV_SERVER = `import { createServer } from "node:http";
const port = Number(process.argv[process.argv.indexOf("--port") + 1]);
console.log("starting on " + port);
createServer((req, res) => res.end(req.url.startsWith("/vibegarden/") ? "<title>Vibegarden</title>" : "Pricing $120 $390")).listen(port, "127.0.0.1");
`;
const freePort = async () => { const { createServer } = await import("node:net"); return new Promise((r) => { const s = createServer().listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => r(port)); }); }); };
const listening = (port) => fetch(`http://localhost:${port}/`, { signal: AbortSignal.timeout(1000) }).then(() => true, () => false);
// changeMain runs in the app's folder and writes to ~/.vibegarden/<app>: both are moved to the test's folders
async function inApp(t, repo, work) {
  const cwd = process.cwd(), home = process.env.HOME;
  process.chdir(repo);
  process.env.HOME = join(repo, "..", "home");
  try { return await work(); } finally { process.chdir(cwd); process.env.HOME = home; }
}

test("before and after start the app with its dev script when it isn't running, record, and stop it again", async (t) => {
  const { repo } = await app(t);
  const port = await freePort();
  await writeFile(join(repo, "server.mjs"), DEV_SERVER);
  await writeFile(join(repo, "package.json"), JSON.stringify({ name: "app", scripts: { dev: `node server.mjs --port ${port}` }, dependencies: { "react-router-dom": "6" } }));
  await git(repo, "add", "-A"); await git(repo, "commit", "-qm", "dev script");
  const progress = [], log = [], seen = [];
  const begun = await inApp(t, repo, () => changeMain(["pricing.custom.yearly", "--name", "Yearly prices"], "before", { runner: fetchingRunner(seen), log: (l) => log.push(l), progress: (l) => progress.push(l) }));
  assert.equal(seen[0].body, "Pricing $120 $390", "the test ran on the started app");
  assert.equal(progress[0], "Your app isn't running, so starting it with npm run dev…");
  assert.equal(progress.at(-1), "Stopped it again.");
  assert.equal(await listening(port), false, "nothing left running");
  assert.match(log.at(-1), /^Next: make the change, then run: vibegarden after$/);
  await commit(repo);
  log.length = 0;
  await inApp(t, repo, () => changeMain([], "after", { runner: fetchingRunner(seen), log: (l) => log.push(l), progress: () => {} }));
  assert.equal(log.at(-1), `See it: start your dev server, then open http://localhost:${port}/vibegarden/change/${begun.pair.id}`);
  assert.equal(await listening(port), false);
});

test("a dev script that stops or never answers is said plainly, and leaves nothing running; no dev script keeps the old sentence", async (t) => {
  const { repo, out } = await app(t);
  const port = await freePort();
  const run = (dev, over = {}) => inApp(t, repo, async () => {
    await writeFile(join(repo, "package.json"), JSON.stringify({ name: "app", ...(dev ? { scripts: { dev } } : {}), dependencies: { "react-router-dom": "6" } }));
    return changeMain(["pricing.custom.yearly", "--out", out], "before", { runner: fakeRunner(), log: () => {}, progress: () => {}, ...over });
  });
  // npm's own notice after the app's last line is left out of the sentence
  await writeFile(join(repo, "exits.mjs"), 'console.log("port in use"); console.error("npm notice New major version of npm available! 10.9.2 -> 12.2.3"); process.exit(1);\n');
  await assert.rejects(run(`node exits.mjs --port ${port}`), /^Error: npm run dev stopped before it answered \(exit 1\)\. Its last lines:\n[^]*port in use$/);
  await writeFile(join(repo, "hangs.mjs"), 'console.log("still building"); setInterval(() => {}, 1000);\n');
  const started = Date.now();
  await assert.rejects(run(`node hangs.mjs --port ${port}`, { appWaitMs: 8000 }), new RegExp(`^Error: npm run dev didn't answer at :${port} within 8 s\\. Its last lines:\\n[^]*still building$`));
  assert.ok(Date.now() - started < 25000);
  await new Promise((r) => setTimeout(r, 300));
  const { execFileSync } = await import("node:child_process");
  const left = execFileSync("ps", ["-axo", "command"]).toString().split("\n").filter((l) => l.includes(join(repo, "hangs.mjs")) || (l.includes("hangs.mjs") && l.includes(String(port))));
  assert.deepEqual(left, [], "the dev script's whole process group is stopped");
  // The port named in vite.config, so another app on a usual port isn't taken for this one
  await writeFile(join(repo, "vite.config.ts"), `export default { server: { port: ${port} } };\n`);
  await assert.rejects(run(null), /^Error: Your app isn't running\. Start your dev server, or pass --url\.$/);
});

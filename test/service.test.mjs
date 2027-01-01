import assert from "node:assert/strict";
import { createHmac, createVerify, generateKeyPairSync } from "node:crypto";
import { createServer } from "node:http";
import { test } from "node:test";
import { appFolder } from "../scripts/showcase/app-folder.mjs";
import { createGitHub, appToken } from "../service/front/github.mjs";
import { formOf } from "../service/front/cloud.mjs";
import { messagesIn, web } from "../service/front/handler.mjs";
import { A_DAY, GIVES_UP, READS, createJobs } from "../service/front/jobs.mjs";
import { resultOf } from "../service/front/result.mjs";
import { checkOf, commentOn, textOn } from "../service/front/say.mjs";
import { messageOf, signed } from "../service/front/webhook.mjs";
import { createRegistrar, manifestOf } from "../service/register.mjs";
import { foundIn, look, send } from "../service/worker/run.mjs";
import { putFiles, tempFolder } from "./fixtures/folder.mjs";

const A = "a".repeat(40), B = "b".repeat(40), APP = 42;
const pullOf = (more = {}) => ({ number: 7, state: "open", draft: false, title: "A change", user: { type: "User" }, head: { sha: A }, base: { ref: "main", sha: B, repo: { full_name: "o/r", private: false } }, ...more });
const page = { path: "/prices", kind: "changed", lines: [{ text: "a" }], opened: {} };
const png = (width = 10, height = 10) => { const b = Buffer.alloc(40); Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(b); b.writeUInt32BE(width, 16); b.writeUInt32BE(height, 20); return b.toString("base64"); };
const PAGES = { found: { kind: "pages", pages: [page], differ: ["/prices"] }, pictures: [png()] };

// A GitHub with one repository and one pull request, that remembers what is written
function made({ pull = pullOf(), comments = [], checks = [] } = {}) {
  const hub = { pull, comments, checks, calls: [] };
  const ask = async (path, { method = "GET", body } = {}) => {
    hub.calls.push(`${method} ${path}`);
    if (method === "GET" && path === "repos/o/r/pulls/7") return structuredClone(hub.pull);
    if (method === "GET" && path.startsWith("repos/o/r/compare/")) return { merge_base_commit: { sha: "f".repeat(40) } };
    if (path.endsWith("/check-runs") && method === "POST") { const check = { id: hub.checks.length + 1, ...body }; hub.checks.push(check); return check; }
    const check = /check-runs\/(\d+)$/.exec(path), comment = /issues\/comments\/(\d+)$/.exec(path);
    if (check && method === "PATCH") return Object.assign(hub.checks.find((c) => c.id === Number(check[1])), body);
    if (comment && method === "PATCH") return Object.assign(hub.comments.find((c) => c.id === Number(comment[1])), body);
    if (path === "repos/o/r/issues/7/comments" && method === "POST") { hub.comments.push({ id: 100 + hub.comments.length, performed_via_github_app: { id: APP }, ...body }); return hub.comments.at(-1); }
    throw new Error(`not made up: ${method} ${path}`);
  };
  ask.all = async (path) => {
    hub.calls.push(`ALL ${path}`);
    if (path.endsWith("/comments")) return hub.comments;
    throw new Error(`not made up: ${path}`);
  };
  return Object.assign(hub, { ask, github: { at: () => ask } });
}
const first = { type: "start", installation: 1, repo: "o/r", pr: 7, head: A };
// AWS made up: a bucket, a queue that is looked at by hand, and machines
function set(hub = made(), more = {}) {
  const files = new Map(), queue = [], started = [], stopped = [], asked = [], at = { now: 1_800_000_000_000 };
  let ids = 0;
  const cloud = {
    get: async (key) => structuredClone(files.get(key) ?? null), put: async (key, value) => { files.set(key, structuredClone(value)); }, read: async (key) => files.get(key),
    picture: async (key, bytes) => { files.set(key, bytes); return `https://app.test/${key}`; }, count: async (prefix) => [...files.keys()].filter((k) => k.startsWith(prefix)).length,
    drop: async (prefix) => { for (const key of [...files.keys()]) if (key.startsWith(prefix)) files.delete(key); }, form: async (key) => ({ key }), later: async (message, seconds) => { queue.push([message, seconds]); },
    reader: async (job) => { asked.push(job); },
    running: async () => started.length - stopped.length, run: async (job) => { started.push(job); return `task${started.length}`; }, stop: async (task) => { if (!stopped.includes(task)) stopped.push(task); },
  };
  const handle = createJobs({ github: hub.github, cloud, app: APP, site: "https://app.test", allowed: ["o"], now: () => at.now, id: () => `id${++ids}`, ...more });
  // The last run sends its result, and its machine is gone
  const back = async (result) => { const { key } = started.at(-1).form; files.set(key, JSON.stringify(result)); stopped.push(`task${started.length}`); await handle({ type: "came", key }); return key; };
  return { hub, files, queue, started, stopped, asked, at, handle, back };
}

test("the app signs in with its key, and keeps an installation's token until it is nearly over", async () => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs1", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
  let now = 1_800_000_000_000, tokens = 0;
  const [head, body, sign] = appToken({ id: APP, key: privateKey }, now).split("."), said = JSON.parse(Buffer.from(body, "base64url"));
  assert.ok(createVerify("RSA-SHA256").update(`${head}.${body}`).verify(publicKey, sign, "base64url"));
  assert.equal(said.iss, "42");
  assert.ok(said.exp - now / 1000 <= 600 && said.iat < now / 1000);
  const used = [], fetch = async (url, { headers }) => {
    if (url.endsWith("/access_tokens")) return Response.json({ token: `t${++tokens}`, expires_at: new Date(now + 3_600_000).toISOString() });
    used.push(headers.authorization);
    return url.includes("page=2") ? Response.json([2]) : Response.json([1], { headers: { link: '<https://api.github.com/things?page=2>; rel="next"' } });
  };
  const ask = createGitHub({ id: APP, key: privateKey }, { fetch, now: () => now }).at(1);
  assert.deepEqual(await ask.all("things"), [1, 2]);
  now += 58 * 60_000;
  await ask("things");
  assert.deepEqual(used, ["Bearer t1", "Bearer t1", "Bearer t2"]);
});

test("only what GitHub signed is taken, and only of pull requests to be shown", async () => {
  const body = Buffer.from("{}"), right = `sha256=${createHmac("sha256", "s").update(body).digest("hex")}`;
  assert.equal(signed(body, right, "s"), true);
  for (const [signature, secret] of [[right, "other"], [right.slice(0, -1), "s"], [undefined, "s"], [right, ""], [right, undefined]]) assert.equal(signed(body, signature, secret), false);
  const said = (more = {}, pull = {}) => ({ action: "synchronize", installation: { id: 1 }, repository: { full_name: "o/r" }, pull_request: pullOf(pull), ...more });
  assert.deepEqual(messageOf("pull_request", said()), [first, 30]);
  for (const [event, left] of [["pull_request", said({ action: "labeled" })], ["pull_request", said({}, { draft: true })], ["pull_request", said({}, { user: { type: "Bot" } })], ["pull_request", said({ repository: { full_name: "../x" } })], ["push", said()], ["ping", {}]]) assert.equal(messageOf(event, left), null);
  assert.deepEqual(messageOf("installation_repositories", { action: "removed", repositories_removed: [{ full_name: "o/r" }] }), [{ type: "gone", repos: ["o/r"] }, 0]);
  assert.equal((await web({ rawPath: "/webhook", requestContext: { http: { method: "GET" } }, headers: {} })).statusCode, 404);
});

test("a changed page gives one comment, brought up to date on the next commit, and a finished check", async () => {
  const s = set(made({ comments: [{ id: 1, body: "a person's" }] })), { hub } = s;
  await s.handle(first);
  assert.equal(hub.checks[0].status, "in_progress");
  assert.deepEqual(s.started[0].source, { owner: "o", repo: "r", pr: 7 });
  const key = await s.back(PAGES);
  assert.match(hub.comments[1].body, /\*\*Prices\*\* looks different.*https:\/\/app\.test\/p\/o\/r\/id1\/1\.png.*at aaaaaaa/s);
  assert.deepEqual([hub.checks[0].status, hub.checks[0].conclusion, hub.checks[0].output.title], ["completed", "success", "1 page looks different"]);
  assert.equal(hub.checks[0].details_url, "https://app.test/pulls#o/r-7");
  assert.match(hub.checks[0].output.text, /^\*\*Prices\*\* looks different\.\n\n!\[[^\]]+\]\(https:\/\/app\.test\/p\/o\/r\/id1\/1\.png\)\n$/, "the check's own page has the picture too");
  assert.equal(s.files.has(key), false);
  // The same words of GitHub's and of S3's again: nothing more
  await s.handle(first); await s.handle({ type: "came", key });
  assert.deepEqual([s.started.length, hub.comments.length], [1, 2]);
  hub.pull.head.sha = B;
  await s.handle({ ...first, head: B });
  await s.back(PAGES);
  assert.equal(hub.comments.length, 2);
  assert.match(hub.comments[1].body, /id2\/1\.png.*at bbbbbbb/s);
  assert.deepEqual([...s.files.keys()].filter((k) => k.startsWith("p/")), ["p/o/r/id2/1.png"], "the older picture, which nothing shows now, is gone");
  assert.equal(hub.comments[0].body, "a person's");
});

test("a comment isn't left saying what is no longer so", async () => {
  const s = set();
  await s.handle(first); await s.back(PAGES);
  s.hub.pull.head.sha = B;
  await s.handle({ ...first, head: B }); await s.back({ found: { kind: "same" }, pictures: [] });
  assert.match(s.hub.comments[0].body, /^No page looks different any more\./);
  assert.equal([...s.files.keys()].some((k) => k.startsWith("p/")), false);
});

test("what a model read stands under the pictures, said to be a model's, and by itself where there are none", async () => {
  const lines = Array.from({ length: 7 }, (_, i) => ({ says: `Line ${i + 1}`, file: "a.ts" })), FAILED = { found: { kind: "failed", why: "x" }, pictures: [] };
  const s = set(made(), { reads: ["o"] });
  await s.handle(first);
  assert.deepEqual(s.asked, [{ source: { owner: "o", repo: "r", pr: 7 }, pull: { title: "A change", body: "" }, from: "f".repeat(40), head: A, key: "read/o/r/7/id1.json" }]);
  s.files.set("read/o/r/7/id1.json", { lines });
  await s.back(PAGES);
  const body = s.hub.comments[0].body;
  assert.match(body, /looks different.*1\.png\)\n\n\*\*What it does differently\*\*, read from the code by AI\n\n- Line 1\n.*- Line 5\n\n<details><summary>2 more<\/summary>\n\n- Line 6\n- Line 7\n\n<\/details>\n\n<sub>.*can be wrong/s);
  assert.match(s.hub.checks[0].output.text, /read from the code by AI/);
  assert.deepEqual([s.files.get("open/o/r/7.json").result.lines.length, s.files.has("read/o/r/7/id1.json")], [7, false]);
  // The next commit's app can't be opened, and its code can be read all the same
  s.hub.pull.head.sha = B;
  await s.handle({ ...first, head: B });
  s.files.set("read/o/r/7/id2.json", { lines: lines.slice(0, 1) });
  await s.back(FAILED);
  assert.match(s.hub.comments[0].body, /^\*\*What this pull request does differently\*\*, read from the code by AI\n\n- Line 1\n\nThe app couldn’t be opened, so there are no pictures\.\n\n<sub>Read at bbbbbbb/);
  assert.deepEqual([s.hub.comments.length, s.hub.checks[1].output.title, [...s.files.keys()].some((k) => k.startsWith("p/"))], [1, "Couldn’t open the app", false]);
  const slow = set(made(), { reads: ["o"] });
  await slow.handle(first);
  slow.files.set("read/o/r/7/id1.json", { lines: lines.slice(0, 1) });
  slow.at.now += GIVES_UP * 1000;
  await slow.handle(slow.queue.at(-1)[0]);
  assert.match(slow.hub.comments[0].body, /- Line 1\n\nThe app took too long/);
});

test("the pictures wait a little for the lines, and go without them", async () => {
  const s = set(made(), { reads: ["o"] });
  await s.handle(first);
  const key = await s.back(PAGES);
  assert.deepEqual([s.hub.comments.length, s.queue.at(-1)], [0, [{ type: "came", key }, 20]]);
  s.at.now += READS * 1000;
  await s.handle({ type: "came", key });
  assert.ok(s.hub.comments[0].body.includes("looks different") && !s.hub.comments[0].body.includes("AI"));
  // One that couldn't be started holds up nothing
  const broken = set(made(), { reads: ["o"] });
  broken.asked.push = () => { throw new Error("no such function"); };
  await broken.handle(first); await broken.back(PAGES);
  assert.equal(broken.hub.comments.length, 1);
});

test("the model's sign-in is used for its owner's repositories alone, and never a private one's", async () => {
  const hidden = set(made({ pull: pullOf({ base: { ref: "main", sha: B, repo: { full_name: "o/r", private: true } } }) }), { reads: ["o"] }), served = set(made(), { reads: ["lunox-work"] }), unsaid = set();
  for (const s of [hidden, served, unsaid]) { await s.handle(first); assert.equal(s.asked.length, 0); }
  assert.deepEqual([hidden.started.length, served.started.length], [0, 1], "one that isn't read is pictured all the same");
});

test("with nothing to show there is a check and no comment", async () => {
  for (const [kind, title] of [["same", "No page looks different"], ["untouched", "No page touched"], ["failed", "Couldn’t open the app"], ["late", "Stopped after 15 minutes"]]) {
    const s = set();
    await s.handle(first); await s.back({ found: { kind, why: "x" }, pictures: [] });
    assert.deepEqual([s.hub.comments.length, s.hub.checks[0].output.title, s.hub.checks[0].status], [0, title, "completed"]);
  }
});

test("several pushes in a row are one run, and a newer commit stops the one under way", async () => {
  const s = set();
  s.hub.pull.head.sha = B;
  await s.handle(first);
  assert.equal(s.started.length, 0);
  await s.handle({ ...first, head: B });
  const C = "c".repeat(40);
  s.hub.pull.head.sha = C;
  await s.handle({ ...first, head: C });
  assert.deepEqual(s.stopped, ["task1"]);
  assert.deepEqual([s.hub.checks[0].output.title, s.started.length], ["Newer commits came in", 2]);
  // What the stopped one had sent already is not used
  s.files.set("in/o/r/7/id1.json", JSON.stringify(PAGES));
  await s.handle({ type: "came", key: "in/o/r/7/id1.json" });
  assert.equal(s.hub.comments.length, 0);
  // Nor what comes once there is a newer commit still
  s.hub.pull.head.sha = A;
  await s.back(PAGES);
  assert.equal(s.hub.comments.length, 0);
});

test("one that isn't ours to open is told so, and its code never read", async () => {
  const hidden = set(made({ pull: pullOf({ base: { ref: "main", repo: { full_name: "o/r", private: true } } }) })), others = set(made(), { allowed: ["someone"] });
  for (const [s, title] of [[hidden, "Only public repositories for now"], [others, "Not open to everyone yet"]]) {
    await s.handle(first);
    assert.deepEqual([s.started.length, s.hub.checks[0].output.title, s.hub.checks[0].conclusion], [0, title, "neutral"]);
  }
});

test("runs wait for one another, and a repository has so many in a day", async () => {
  const other = set();
  for (let i = 0; i < A_DAY; i++) other.files.set(`runs/${new Date(other.at.now).toISOString().slice(0, 10)}/o/r/${i}`, {});
  await other.handle(first);
  assert.deepEqual([other.started.length, other.hub.checks[0].output.title], [0, "Today’s 30 runs are used"]);
  const busy = set();
  busy.started.push({ form: {} });
  await busy.handle(first);
  assert.deepEqual([busy.started.length, busy.hub.checks.length, busy.queue], [1, 0, [[first, 60]]]);
});

test("a run that never answers is given up, and one that failed to start is tried again on the same check", async () => {
  const s = set();
  await s.handle(first);
  const [late] = s.queue.at(-1);
  s.at.now += 900_000;
  await s.handle(late);
  assert.deepEqual([s.stopped, s.queue.at(-1)], [[], [late, 300]]);
  s.at.now += 300_000;
  await s.handle(late);
  assert.deepEqual([s.stopped, s.hub.checks[0].output.title], [["task1"], "Stopped after 15 minutes"]);
  const broken = set(), real = broken.handle;
  broken.started.push = () => { throw new Error("No machine was started"); };
  await assert.rejects(real(first));
  delete broken.started.push;
  await real(first);
  assert.deepEqual([broken.hub.checks.length, broken.started.length], [1, 1]);
});

test("a repository taken out has its pictures deleted", async () => {
  const s = set();
  await s.handle(first); await s.back(PAGES);
  s.files.set("p/o/r2/id/1.png", "another's");
  await s.handle({ type: "gone", repos: ["o/r"] });
  assert.deepEqual([...s.files.keys()].filter((k) => !k.startsWith("runs/")), ["p/o/r2/id/1.png"]);
});

test("what a run sends back is plain pictures and a few words, or nothing", () => {
  assert.equal(resultOf(JSON.stringify(PAGES)).found.kind, "pages");
  const bad = [PAGES.found, "nonsense", { found: { kind: "full" }, pictures: [] }, { ...PAGES, pictures: [] }, { ...PAGES, pictures: [Buffer.from("<svg>").toString("base64")] }, { ...PAGES, pictures: [png(90000)] }, { found: { ...PAGES.found, pages: [{ ...page, path: {} }] }, pictures: [png()] }, { found: { ...PAGES.found, differ: Array(51).fill("/") }, pictures: [png()] }];
  for (const one of bad) assert.deepEqual([resultOf(JSON.stringify(one)).found.kind, resultOf(JSON.stringify(one)).pictures.length], ["ours", 0]);
  assert.deepEqual(messagesIn(JSON.stringify({ Records: [{ s3: { object: { key: "in/o/r/7/a.json" } } }] })), [{ type: "came", key: "in/o/r/7/a.json" }]);
  assert.deepEqual(messagesIn(JSON.stringify({ Event: "s3:TestEvent" })), []);
});

test("a run that breaks or takes too long says so, and its file goes with the form it was given", async (t) => {
  const job = { source: { owner: "o", repo: "r", pr: 7 }, pull: { title: "t", base: "main" } };
  assert.deepEqual((await look(job, { take: async () => { throw new Error("its packages didn't install"); } })).found, { kind: "failed", why: "its packages didn't install" });
  assert.equal((await look(job, { longest: 20, take: (_, { signal }) => new Promise((_done, fail) => { const open = setTimeout(() => {}, 5000); signal.addEventListener("abort", () => { clearTimeout(open); fail(signal.reason); }); }) })).found.kind, "late");
  let got = "";
  const server = createServer((req, res) => { req.on("data", (c) => { got += c; }).on("end", () => { res.writeHead(204); res.end(); }); }).listen(0, "127.0.0.1");
  t.after(() => server.close());
  await new Promise((done) => server.once("listening", done));
  const form = formOf({ bucket: "b", key: "in/k.json", region: "us-east-1", credentials: { accessKeyId: "AK", secretAccessKey: "SK", sessionToken: "ST" }, most: 5, now: 1e12 });
  const policy = JSON.parse(Buffer.from(form.fields.policy, "base64"));
  assert.ok(policy.conditions.some((c) => c.key === "in/k.json") && policy.conditions.some((c) => c[0] === "content-length-range" && c[2] === 5));
  await send({ ...form, url: `http://127.0.0.1:${server.address().port}/` }, PAGES);
  assert.ok(got.indexOf('name="policy"') < got.indexOf('name="file"') && got.includes('"kind":"pages"'), "S3 reads no field after the file");
});

test("what the app writes holds nothing a stranger's code could put in it", () => {
  const body = commentOn({ kind: "pages", differ: ["/@all](https://x.test)"], pages: [{ ...page, path: "/@all](https://x.test)" }] }, A, { pictures: ["https://p.test/a.png"] });
  assert.ok(!/@|x\.test\)|https:\/\/x/.test(body), body);
  const two = { kind: "pages", differ: ["/a", "/b"], pages: [{ ...page, path: "/a" }] };
  assert.match(commentOn(two, A, { pictures: ["https://p.test/a.png"] }), /^### 2 pages look different\n\n\*\*A\*\* looks different\..*Also different: B/s);
  const check = checkOf({ kind: "failed", why: "<img src=x> @all https://x.test It broke, so the garden can’t run it." });
  assert.equal(check.summary, "all It broke.");
  // What follows it is a sentence of its own, so it ends as one
  assert.equal(checkOf({ kind: "failed", why: "No folder of it has a dev script" }).summary, "No folder of it has a dev script.");
  assert.match(textOn({ kind: "failed", why: "w" }).text, /^Nothing was written on the pull request/);
  assert.deepEqual(textOn({ kind: "same" }), {});
  // With lines there is a comment, and the check doesn't say there is none
  assert.match(textOn({ kind: "failed", why: "w" }, [], ["A line"]).text, /^\*\*What it does differently.*- A line\n\nThis doesn’t stop it from being merged\. The next push/s);
  assert.deepEqual([{ seen: [], failed: [], looked: 0 }, { seen: [], failed: [], looked: 1 }, { seen: [], failed: [{ why: "w" }], looked: 1 }].map((t) => foundIn(t).kind), ["untouched", "same", "failed"]);
});

test("the app to open is the one the changed files are in, or that uses a changed package", async (t) => {
  const root = await tempFolder(t, "app-folder-"), app = (name, more = {}) => ({ name, scripts: { dev: "next dev" }, ...more });
  await putFiles(root, { "package.json": { name: "top", scripts: { dev: "turbo dev" } }, "apps/docs/package.json": app("docs"), "apps/web/package.json": app("web", { dependencies: { "@o/ui": "*" } }), "packages/ui/package.json": { name: "@o/ui", dependencies: { "@o/base": "*" } }, "packages/base/package.json": { name: "@o/base" } });
  const of = (...files) => appFolder(root, files);
  assert.equal(await of("apps/web/a.tsx", "apps/web/b.tsx", "apps/docs/a.mdx"), "apps/web");
  assert.equal(await of("packages/base/a.ts"), "apps/web");
  assert.equal(await of("README.md"), null);
  assert.equal(await appFolder(root), "apps/docs");
  const single = await tempFolder(t, "app-folder-one-");
  await putFiles(single, { "package.json": app("one") });
  assert.equal(await appFolder(single, ["src/a.ts"]), "");
  await assert.rejects(appFolder(await tempFolder(t, "app-folder-none-"), ["a"]), /No folder of it/);
});

test("registering asks for comments and checks alone, and takes a key only for its own form", async (t) => {
  assert.deepEqual(manifestOf("n", "b", "https://app.test").default_permissions, { pull_requests: "write", checks: "write" });
  assert.equal(manifestOf("n", "b", "https://app.test").public, false);
  const saved = [], server = createRegistrar({ org: "o", name: "n", site: "https://app.test", state: "mine", save: async (app) => saved.push(app), fetch: async () => Response.json({ id: 1, slug: "n", pem: "key", webhook_secret: "hook", client_id: "client", client_secret: "hidden", html_url: "https://github.com/apps/n" }) }).listen(0, "127.0.0.1");
  t.after(() => server.close());
  await new Promise((done) => server.once("listening", done));
  const at = `http://127.0.0.1:${server.address().port}`;
  assert.match(await (await fetch(at)).text(), /organizations\/o\/settings\/apps\/new\?state=mine/);
  assert.equal((await fetch(`${at}/done?code=c&state=other`)).status, 404);
  assert.equal(saved.length, 0);
  assert.equal((await fetch(`${at}/done?code=c&state=mine`)).status, 200);
  assert.deepEqual(saved, [{ id: "1", key: "key", "webhook-secret": "hook", "app/slug": "n", "app/github-client-id": "client", "app/github-client-secret": "hidden" }]);
});

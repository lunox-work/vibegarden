// A copy of the person's sign-in renewed, and one that ran out (F7): a
// renewal of the same session throws away nothing its predecessor
// pictured, and a copy that ran out is said so as it does, before any page
// is taken again.
// Spec: docs/specs/2026-12-18-sign-in-that-holds-design.md (F7)
import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "node:http";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createGarden } from "../src/garden.mjs";
import { saveBorrowed } from "../src/signin.mjs";
import { pageIn } from "../src/pages.mjs";
import { createSigninLog, followSaved } from "../src/signin-report.mjs";
import { DUE_MS, DUE_SAID_MS, ranOutAt } from "../src/no-refresh.mjs";
import { tempFolder } from "./fixtures/folder.mjs";

const APP = {
  "package.json": JSON.stringify({ dependencies: { "react-router-dom": "6", vite: "5" } }),
  "src/App.tsx": 'import { Routes, Route } from "react-router-dom";\nimport A from "./pages/A";\nimport B from "./pages/B";\nexport const App = () => (<Routes>\n  <Route path="/" element={<A />} />\n  <Route path="/pricing" element={<B />} />\n</Routes>);\n',
  "src/pages/A.tsx": "export default function A() { return null; }\n",
  "src/pages/B.tsx": "export default function B() { return null; }\n",
};
const b64u = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
// Supabase's session as its client keeps it, for one person's one session,
// ending at ends (ms)
const copy = (url, ends, n = 1) => ({ cookies: [], origins: [{ origin: url, localStorage: [{ name: "sb-127-auth-token", value: JSON.stringify({ access_token: `${b64u({ alg: "HS256" })}.${b64u({ sub: "u1", session_id: "s1", exp: Math.floor(ends / 1000), n })}.sig`, refresh_token: "", expires_at: Math.floor(ends / 1000), user: { id: "u1" } }) }] }] });
const wait = async (ok, ms = 4000) => { for (const end = Date.now() + ms; !ok() && Date.now() < end;) await new Promise((r) => setTimeout(r, 10)); return ok(); };

async function garden(t, takePictures, more = {}) {
  const root = await tempFolder(t, "renewal");
  for (const [path, text] of Object.entries(APP)) { await mkdir(join(root, "app", path, ".."), { recursive: true }); await writeFile(join(root, "app", path), text); }
  const server = createServer((req, res) => res.end("ok"));
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  const url = `http://127.0.0.1:${server.address().port}`;
  const was = process.env.VIBEGARDEN_SESSIONS;
  process.env.VIBEGARDEN_SESSIONS = join(root, "sessions");
  t.after(() => { if (was === undefined) delete process.env.VIBEGARDEN_SESSIONS; else process.env.VIBEGARDEN_SESSIONS = was; });
  const repo = join(root, "app"), out = join(root, "out");
  const g = createGarden({ repo, out, appUrl: url, pictures: true, takePictures, throttleMs: 0, sketches: false, ...more });
  t.after(() => g.close());
  return { g, repo, url };
}
// A visitor is stopped at /pricing; every other page pictured. Member's
// pages wait for hold() to let them go, while one is wanted
function pictures(calls, { hold = null } = {}) {
  return async ({ targets, out, onPicture, onProgress }) => {
    calls.push(targets.map((x) => `${x.role} ${x.path}`));
    await mkdir(join(out, "shots"), { recursive: true });
    onProgress(0, targets.length, "pages");
    if (hold && targets.some((x) => x.role === "member")) await hold();
    for (const [i, x] of targets.entries()) {
      if (x.role === "guest" && x.path === "/pricing") { onPicture({ role: x.role, path: x.path, status: "gate", screen: "a1b2c3", at: new Date().toISOString() }); continue; }
      const shot = `shots/live-${x.role}-${i}-${calls.length}-desktop.png`;
      await writeFile(join(out, shot), "png");
      onPicture({ role: x.role, path: x.path, status: "captured", at: new Date().toISOString(), url: `http://localhost${x.url}`, screenshot: shot, heading: null, summary: "", profiles: { desktop: shot }, outcomes: { desktop: { status: "captured" } }, links: [] });
      onProgress(i + 1, targets.length, "pages");
    }
  };
}
const memberCalls = (calls) => calls.filter((c) => c.some((x) => x.startsWith("member ")));

test("a copy renewed for the same session while its pages are taken: the lane goes on, and what it took stays", async (t) => {
  const calls = [];
  let release = null, holding = false;
  const hold = () => new Promise((done) => { holding = true; release = () => { holding = false; done(); }; });
  const { g, repo, url } = await garden(t, pictures(calls, { hold }));
  await g.start();
  await wait(() => !g.picturing && pageIn(g.graph, "guest", "/pricing")?.status);
  await saveBorrowed(repo, "member", copy(url, Date.now() + 600_000, 1));
  await g.signedIn();
  assert.ok(await wait(() => holding), "member's lane under way");
  // The person's page renews the session: a newer copy of it, saved
  await saveBorrowed(repo, "member", copy(url, Date.now() + 900_000, 2));
  await g.signedIn({ renewed: "member" });
  release();
  await wait(() => pageIn(g.graph, "member", "/")?.status === "observed");
  await g.picturing;
  assert.equal(pageIn(g.graph, "member", "/").status, "observed", "what the lane took with the copy before is kept");
  assert.equal(memberCalls(calls).length, 1, "the lane wasn't begun again");
  assert.equal(g.graph.roles.find((r) => r.name === "member").signin, "ok");

  // Renewed again with nothing under way: nothing is taken again, and the
  // pages stay as they are meanwhile
  await saveBorrowed(repo, "member", copy(url, Date.now() + 1_200_000, 3));
  await g.signedIn({ renewed: "member" });
  assert.equal(pageIn(g.graph, "member", "/").status, "observed");
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(memberCalls(calls).length, 1);
});

test("a page observed stays observed while it is taken again, and is still asked for where its lane is cut", async (t) => {
  const calls = [];
  let release = null, holding = false, holdNext = false;
  const hold = () => (holdNext ? new Promise((done) => { holding = true; release = () => { holding = false; done(); }; }) : Promise.resolve());
  const { g, repo, url } = await garden(t, pictures(calls, { hold }));
  await g.start();
  await wait(() => !g.picturing && pageIn(g.graph, "guest", "/pricing")?.status);
  await saveBorrowed(repo, "member", copy(url, Date.now() + 600_000, 1));
  await g.signedIn();
  await wait(() => pageIn(g.graph, "member", "/")?.status === "observed" && !g.picturing);
  holdNext = true;
  assert.equal(g.retakePages(["member /", "member /pricing"]), 2);
  assert.ok(await wait(() => holding));
  assert.equal(pageIn(g.graph, "member", "/").status, "observed", "what it saw stays while it is taken again");
  // A new sign-in cuts the lane: the pages are asked for again with it
  await saveBorrowed(repo, "member", copy(url, Date.now() + 900_000, 9));
  holdNext = false;
  await g.signedIn();
  release();
  await wait(() => memberCalls(calls).length >= 3 && !g.picturing);
  assert.deepEqual(memberCalls(calls).at(-1), ["member /", "member /pricing"], "taken with the new one");
  assert.equal(pageIn(g.graph, "member", "/").status, "observed");
});

test("a new sign-in while the pages are taken: the lane begins again with it, as before", async (t) => {
  const calls = [];
  let release = null, holding = false;
  const hold = () => new Promise((done) => { holding = true; release = () => { holding = false; done(); }; });
  const { g, repo, url } = await garden(t, pictures(calls, { hold }));
  await g.start();
  await wait(() => !g.picturing && pageIn(g.graph, "guest", "/pricing")?.status);
  await saveBorrowed(repo, "member", copy(url, Date.now() + 600_000, 1));
  await g.signedIn();
  assert.ok(await wait(() => holding));
  await saveBorrowed(repo, "member", copy(url, Date.now() + 900_000, 2));
  await g.signedIn();
  release();
  await wait(() => memberCalls(calls).length === 2 && holding);
  release?.();
  await wait(() => pageIn(g.graph, "member", "/")?.status === "observed");
  assert.equal(memberCalls(calls).length, 2, "taken again with the new one");
});

test("a copy is said to have run out as it does, with no page taken again, and in again once a newer one comes", async (t) => {
  assert.equal(ranOutAt(null), null);
  assert.equal(ranOutAt(1_000_000), 1_000_000 - DUE_MS + DUE_SAID_MS, "a while after it falls due, for the person's page to renew it");
  assert.ok(DUE_SAID_MS < DUE_MS, "never past its end");
  const calls = [], log = createSigninLog();
  const { g, repo, url } = await garden(t, pictures(calls), { signinLog: log });
  const follow = followSaved(log);
  g.subscribe((s) => follow(s.graph, g.pictures ?? new Map()));
  await g.start();
  await wait(() => !g.picturing && pageIn(g.graph, "guest", "/pricing")?.status);
  // Said to run out 3 s from now
  await saveBorrowed(repo, "member", copy(url, Date.now() + DUE_MS - DUE_SAID_MS + 3000));
  await g.signedIn();
  const member = () => g.graph.roles.find((r) => r.name === "member");
  assert.equal(member().signin, "ok");
  assert.ok(await wait(() => pageIn(g.graph, "member", "/")?.status === "observed" && !g.picturing, 2500), "pictured while it holds");
  const before = calls.length;
  assert.ok(await wait(() => member().signin === "out", 8000), "out as it runs out, by itself");
  assert.equal(member().due, true);
  assert.equal(calls.length, before, "with no page taken again");
  assert.equal(pageIn(g.graph, "member", "/").status, "observed", "what it pictured while it held stays as it was");
  await wait(() => log.view().tries.at(-1)?.outcome === "ran out", 1000);
  assert.deepEqual([log.view().tries.at(-1).outcome, log.view().tries.at(-1).reason], ["ran out", "ran-out"]);
  // A newer one handed over: in again
  await saveBorrowed(repo, "member", copy(url, Date.now() + 600_000, 2));
  await g.signedIn();
  assert.ok(await wait(() => member().signin === "ok"));
  assert.equal(member().due, undefined);
});

test("a renewal of the same session is kept with no check, the copy live or said to have run out; another session is checked", async (t) => {
  const { TAKE_HEADER, createTake } = await import("../src/host/take.mjs");
  const root = await tempFolder(t, "renewal-take");
  const was = process.env.VIBEGARDEN_SESSIONS;
  process.env.VIBEGARDEN_SESSIONS = join(root, "sessions");
  t.after(() => { if (was === undefined) delete process.env.VIBEGARDEN_SESSIONS; else process.env.VIBEGARDEN_SESSIONS = was; });
  const url = "http://localhost:5173", repo = join(root, "code", "app"), opened = [], renewed = [];
  const member = { name: "member", kind: "account", signin: "ok", borrowed: true }, roles = [{ name: "guest", kind: "account" }, member];
  const take = createTake({ repo, opens: async (state) => { opened.push(state); return true; }, garden: { graph: { roles }, state: { scan: { roles } }, borrowAim: () => ({ who: "member", paths: ["/home"] }), appAddress: async () => url, signedIn: async (o = {}) => { renewed.push(o.renewed ?? null); } } });
  const storage = (state) => Object.fromEntries(state.origins[0].localStorage.map((e) => [e.name, e.value]));
  const offer = (state) => take.respond({ method: "POST", action: "take", origin: url, header: (name) => ({ [TAKE_HEADER]: take.token, "content-type": "application/json" })[name], text: JSON.stringify({ storage: storage(state), seen: [] }) });
  await saveBorrowed(repo, "member", copy(url, Date.now() + 600_000, 1));
  assert.equal((await offer(copy(url, Date.now() + 900_000, 2))).body.renewed, true, "live: renewed");
  Object.assign(member, { signin: "demo", due: true, ranOut: true });
  assert.equal((await offer(copy(url, Date.now() + 1_200_000, 3))).body.renewed, true, "said to have run out: renewed all the same");
  assert.deepEqual([opened.length, renewed], [0, ["member", "member"]], "no browser opened for either");
  // Another person's session: judged as any new sign-in
  delete member.due;
  const other = copy(url, Date.now() + 1_500_000, 4);
  other.origins[0].localStorage[0].value = other.origins[0].localStorage[0].value.replace(/"access_token":"[^"]+"/, `"access_token":"${b64u({ alg: "HS256" })}.${b64u({ sub: "u2", session_id: "s9", exp: Math.floor(Date.now() / 1000) + 1500 })}.sig"`);
  Object.assign(member, { signin: "ok" });
  assert.equal((await offer(other)).body.renewed, undefined);
  assert.equal(opened.length, 1, "checked in a browser");
});

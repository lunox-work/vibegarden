// Pages that came or went with a change, opened in the version that has them,
// and pages frozen before their data was in (src/visual-history.mjs)
import assert from "node:assert/strict";
import { test } from "node:test";
import { scanRepository } from "../src/scan.mjs";
import { site } from "./fixtures/change-site.mjs";
import { ASIDE, FIRST_PAGES } from "../src/visual-history.mjs";

// The routes as the scan reads them, and a page that answers where it has no
// route as missing() does
const routes = (...paths) => `import { Route } from "react-router-dom";\nexport default () => <>${paths.map((path) => `<Route path="${path}" element={<b />} />`).join("")}</>;`;
const answering = (missing, ...paths) => `const here = ${JSON.stringify(paths)};
if (location.pathname === "/broken") throw new Error("Broken");
if (here.includes(location.pathname)) document.body.innerHTML = "<h1>Page " + location.pathname + "</h1>";
else { ${missing} }`;
const ROUTER = { "package.json": { scripts: { dev: "vite" }, devDependencies: { vite: "5" }, dependencies: { "react-router-dom": "7" } } };

test("a page whose route came or went with the change is new or gone however it looks without one, and one that only fails to open never is", async (t) => {
  for (const missing of ["", 'location.replace("/");', 'document.body.innerHTML = "<h1>Not found</h1>";']) {
    const { open, api, entry } = await site(t, { ...ROUTER, "src/App.tsx": routes("/", "/broken", "/old"), "src/main.js": answering(missing, "/", "/old") },
      { "src/App.tsx": routes("/", "/broken", "/orders"), "src/main.js": answering(missing, "/", "/orders") });
    entry.byPage = { "/": [], "/orders": [], "/broken": [] };
    // Compared beforehand: each page the change has in Visitor's journey, and one it removed
    await api.prefetch({ graph: { roles: [{ name: "guest" }], nodes: ["/", "/orders", "/broken"].map((path) => ({ type: "page", role: "guest", path })) }, changes: [entry], role: "guest", full: true });
    assert.deepEqual(api.comparisons.pages, { c: { guest: { "/": "same", "/orders": "new", "/broken": "none", "/old": "gone" } } }, missing);
    assert.deepEqual(api.comparisons.why, { c: { guest: { "/broken": "This version showed a blank page." } } });
    const orders = await open("/orders", "guest");
    assert.equal(orders.kind, "new", missing);
    assert.deepEqual(orders.before, { reason: "Didn’t exist yet", absent: true });
    assert.match(orders.after.html ?? orders.after.reason, /Page \/orders/);
    // In no tree today, so in no change but by its route
    const old = await open("/old", "guest");
    assert.equal(old.kind, "gone", missing);
    assert.match(old.before.html ?? old.before.reason, /Page \/old/);
    assert.deepEqual(old.after, { reason: "No longer a page", absent: true });
    const broken = await open("/broken", "guest");
    assert.deepEqual([broken.kind, broken.before.reason], [undefined, "This version showed a blank page."]);
    assert.deepEqual(await open("/never", "guest"), {});
    assert.deepEqual(api.comparisons.pages, { c: { guest: { "/": "same", "/orders": "new", "/broken": "none", "/old": "gone" } } });
  }
});

test("of the pages a change removed that no tree has today, a few are compared beforehand and the rest when they are opened", async (t) => {
  const old = Array.from({ length: ASIDE + 3 }, (_, i) => `/old${i + 1}`);
  const { open, api, entry } = await site(t, { ...ROUTER, "src/App.tsx": routes("/", ...old), "src/main.js": answering("", "/", ...old) }, { "src/App.tsx": routes("/"), "src/main.js": answering("", "/") });
  entry.byPage = { "/": [] };
  await api.prefetch({ graph: { roles: [{ name: "guest" }], nodes: [{ type: "page", role: "guest", path: "/" }] }, changes: [entry], role: "guest", full: true });
  assert.equal(ASIDE, 4);
  // The few it keeps and "/" are one over the first pages (FIRST_PAGES), and a
  // page or two over is compared with them; those past the few are compared
  // when opened
  assert.equal(FIRST_PAGES, 4);
  assert.deepEqual(api.comparisons.pages, { c: { guest: { "/": "same", ...Object.fromEntries(old.slice(0, ASIDE).map((path) => [path, "gone"])) } } });
  assert.equal(api.comparisons.later, undefined);
  assert.deepEqual(api.comparisons.prefetch, { c: { state: "done", why: null } });
  const last = await open(old.at(-1), "guest");
  assert.equal(last.kind, "gone");
  assert.match(last.before.html ?? last.before.reason, /Page \/old7/);
});

test("a page still waiting for its data is never said to be the same", async (t) => {
  const { createServer } = await import("node:http");
  const backend = createServer((req, res) => {
    res.setHeader("access-control-allow-origin", "*");
    // One that has begun to answer isn't waited for. The other never does, so
    // a slow machine sees what a fast one does
    if (req.url === "/stream") { res.writeHead(200, { "content-type": "text/plain" }); res.write("Begun"); }
  }).listen(0, "127.0.0.1");
  await new Promise((done) => backend.once("listening", done));
  t.after(() => { backend.closeAllConnections(); backend.close(); });
  const page = (word) => `document.body.innerHTML = "<h1>Loading</h1>";
await fetch("http://127.0.0.1:${backend.address().port}" + (location.pathname === "/orders" ? "/stream" : "/slow")).then((r) => r.text());
document.body.innerHTML = "<h1>${word}</h1>";`;
  const { open } = await site(t, { "src/main.js": page("Old") }, { "src/main.js": page("New") });
  const slow = await open("/", "guest");
  assert.match(slow.before.html ?? slow.before.reason, /Loading/);
  assert.equal(slow.alike, "unsure");
  assert.equal((await open("/orders", "guest")).alike, "same");
});

test("a limit changed in a helper is on the page that reaches it, which opens with both sides and no outline; a cache's age is nowhere", async (t) => {
  const limits = (mb, age) => `export const MAX_UPLOAD_SIZE = ${mb} * 1024 * 1024;\nexport const CACHE_AGE = ${age};\n`;
  const app = {
    ...ROUTER, "src/main.js": answering("", "/", "/upload"), "src/limits.ts": limits(10, 60),
    "src/App.tsx": `import { Route } from "react-router-dom";\nimport Upload from "./Upload";\nimport Home from "./Home";\nexport default () => <><Route path="/" element={<Home />} /><Route path="/upload" element={<Upload />} /></>;`,
    "src/check.ts": 'import { MAX_UPLOAD_SIZE } from "./limits";\nexport const check = (file: File) => { if (file.size > MAX_UPLOAD_SIZE) throw new Error("Too large"); };\n',
    "src/Upload.tsx": 'import { check } from "./check";\nexport default () => <input type="file" onChange={(e) => check(e.target.files[0])} />;',
    "src/Home.tsx": 'import { CACHE_AGE } from "./limits";\nexport default () => { if (Date.now() - last > CACHE_AGE) load(); return <p>Home</p>; };',
  };
  let repo, scan = null;
  const made = await site(t, app, { "src/limits.ts": limits(100, 600) }, () => ({ scan: () => scan }));
  ({ repo } = made);
  scan = await scanRepository(repo);
  const { open, api, entry } = made, rule = { name: "Max upload size", before: "10 MB", after: "100 MB" };
  Object.assign(entry, { byPage: {}, files: [{ path: "src/limits.ts" }] });
  const said = ({ name, before, after }) => ({ name, before, after });
  // No page of its own, so nothing compares it beforehand: opened, it is said
  assert.deepEqual(api.comparisons, { going: false, pages: {}, why: {}, words: {}, rules: {} });
  const { kind, rules, boxes, alike, before, after } = await open("/upload", "guest");
  const { rules: listed, ...rest } = api.comparisons;
  assert.deepEqual(rest, { going: false, pages: { c: { guest: { "/upload": "rule" } } }, why: {}, words: {} });
  assert.deepEqual(listed.c.map((r) => ({ ...said(r), pages: r.pages, kind: r.kind, file: r.file })), [{ ...rule, pages: ["/upload"], kind: "limit", file: "src/check.ts" }]);
  // Its code is where its value is written, in each version
  assert.deepEqual([listed.c[0].code.before.text, listed.c[0].code.after.text], ["export const MAX_UPLOAD_SIZE = 10 * 1024 * 1024;", "export const MAX_UPLOAD_SIZE = 100 * 1024 * 1024;"]);
  assert.deepEqual([kind, rules.map(said), boxes, alike], ["rule", [rule], [], "same"]);
  assert.equal(rules[0].pins, undefined, "a limit is on no part of the page");
  assert.match((before.html ?? before.reason) + (after.html ?? after.reason), /Page \/upload.*Page \/upload/s);
  assert.deepEqual(await open("/", "guest"), {});
});

test("a page with a rule changed that looks the same, but wasn't seen whole, is said to be both", async (t) => {
  // Its list is read through a POST, which is stopped
  const app = {
    ...ROUTER, "src/main.js": 'fetch("/rpc/list", { method: "POST" }).catch(() => null).then(() => { document.body.innerHTML = "<h1>Upload</h1>"; });', "src/limits.ts": "export const MAX_UPLOAD_SIZE = 10 * 1024 * 1024;\n",
    "src/App.tsx": `import { Route } from "react-router-dom";\nimport Upload from "./Upload";\nexport default () => <Route path="/upload" element={<Upload />} />;`,
    "src/Upload.tsx": 'import { MAX_UPLOAD_SIZE } from "./limits";\nexport default () => <input type="file" onChange={(e) => { if (e.target.files[0].size > MAX_UPLOAD_SIZE) throw new Error("Too large"); }} />;',
  };
  let scan = null;
  const made = await site(t, app, { "src/limits.ts": "export const MAX_UPLOAD_SIZE = 100 * 1024 * 1024;\n" }, () => ({ scan: () => scan }));
  scan = await scanRepository(made.repo);
  Object.assign(made.entry, { byPage: {}, files: [{ path: "src/limits.ts" }] });
  const { kind, alike } = await made.open("/upload", "guest"), { pages, partly } = made.api.comparisons;
  assert.deepEqual([kind, alike], ["rule", "unsure"]);
  assert.deepEqual([pages.c.guest, partly], [{ "/upload": "rule" }, { c: { guest: { "/upload": true } } }]);
});

test("a field's rule is pinned on the field in both pages, where its label is the rule's", async (t) => {
  const form = (n) => `export default () => <form><label htmlFor="name">Full name</label><input id="name" maxLength={${n}} /><button type="submit">Send</button></form>;`;
  const shown = 'if (location.pathname === "/signup") document.body.innerHTML = \'<form><h1>Sign up</h1><label for="name">Full name</label><input id="name"><button>Send</button></form>\'; else document.body.innerHTML = "<h1>Home</h1>";';
  const app = {
    ...ROUTER, "src/main.js": shown, "src/Signup.tsx": form(40),
    "src/App.tsx": `import { Route } from "react-router-dom";\nimport Signup from "./Signup";\nexport default () => <><Route path="/" element={<b />} /><Route path="/signup" element={<Signup />} /></>;`,
  };
  let scan = null;
  const made = await site(t, app, { "src/Signup.tsx": form(60) }, () => ({ scan: () => scan }));
  scan = await scanRepository(made.repo);
  Object.assign(made.entry, { byPage: {}, files: [{ path: "src/Signup.tsx" }] });
  const { kind, rules } = await made.open("/signup", "guest");
  assert.equal(kind, "rule");
  assert.deepEqual(rules.map(({ name, before, after }) => `${name}: ${before} → ${after}`), ["Full name max length: 40 → 60"]);
  const { pins } = rules[0];
  assert.ok(pins, "pinned");
  for (const box of [pins.before, pins.after]) assert.ok(box.length === 4 && box[2] > 20 && box[3] > 5, String(box));
  assert.deepEqual(pins.before, pins.after, "the same field, in the same place");
});

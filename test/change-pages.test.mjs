// Pages that came or went with a change, opened in the version that has them,
// and pages frozen before their data was in (src/visual-history.mjs)
import assert from "node:assert/strict";
import { test } from "node:test";
import { scanRepository } from "../src/scan.mjs";
import { site } from "./fixtures/change-site.mjs";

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
    await api.index({ roles: [{ name: "guest" }], nodes: ["/", "/orders", "/broken"].map((path) => ({ type: "page", role: "guest", path })) });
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
  await api.index({ roles: [{ name: "guest" }], nodes: ["/", "/upload"].map((path) => ({ type: "page", role: "guest", path })) });
  assert.deepEqual(api.comparisons, { going: false, pages: { c: { guest: { "/upload": "rule" } } }, words: {}, rules: { c: [{ ...rule, pages: ["/upload"] }] } });
  const { kind, rules, boxes, alike, before, after } = await open("/upload", "guest");
  assert.deepEqual([kind, rules, boxes, alike], ["rule", [rule], [], "same"]);
  assert.match((before.html ?? before.reason) + (after.html ?? after.reason), /Page \/upload.*Page \/upload/s);
  assert.deepEqual(await open("/", "guest"), {});
});

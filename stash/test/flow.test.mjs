import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, mkdir, writeFile, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import { spawn } from "node:child_process";

test("source candidates and observed browser transitions retain distinct evidence", async (t) => {
  const temp = await mkdtemp(join(tmpdir(), "vibegarden-test-"));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const repo = join(temp, "sample");
  await mkdir(join(repo, "src"), { recursive: true });
  await writeFile(join(repo, "src", "routes.ts"), 'export const paths = { home: "/", about: "/about", private: "/private", editor: "/editor", old: "/old", gone: "/gone", stale: "/stale" };\n');
  const server = createServer((req, res) => {
    res.setHeader("content-type", "text/html; charset=utf-8");
    const path = new URL(req.url, "http://localhost").pathname;
    if (path === "/about") res.end('<h1>About</h1><a href="/">Home</a>');
    // Loads with a tab already selected: still a page, not an interface state
    else if (path === "/editor") res.end('<h1>Editor</h1><div role="tablist"><button role="tab" aria-selected="true">Write</button><button role="tab" aria-selected="false">Preview</button></div>');
    // An old address the app moves on the client, as single-page apps do
    else if (path === "/old") res.end('<script>history.replaceState(null, "", "/about")</script><h1>About</h1><a href="/">Home</a>');
    // A server error page renders, but the page it stands in for never opened
    else if (path === "/gone") { res.statusCode = 404; res.end('<h1>Not found</h1><a href="/">Home</a>'); }
    else if (path === "/private") res.end('<h1>Sign in</h1><p>Sign in with your Google account.</p><button>Continue with Google</button>');
    // A single-page app's own not-found screen, answered with 200
    else if (path !== "/") res.end(`<h1>Page not found</h1><a href="/">Home</a><small>${path === "/stale" ? "dev badge 1" : ""}</small>`);
    else res.end('<h1>Home</h1><a href="/about">About</a><button aria-expanded="false" onclick="this.setAttribute(\'aria-expanded\',\'true\');document.getElementById(\'dialog\').hidden=false">Details</button><div id="dialog" role="dialog" hidden>More details</div>');
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const port = server.address().port;
  const out = join(temp, "out");
  // The agent's tests, and the user's own file that overrides one of them
  await mkdir(out, { recursive: true });
  const scn = (id, page, over) => ({ id, page, role: "guest", kind: "happy", title: id, writes: false, steps: [{ goto: page }], expect: [{ visible: { role: "heading", name: "Home" } }], ...over });
  await writeFile(join(out, "tests.generated.json"), JSON.stringify({ version: 1, pages: { "/about": { type: "static" } }, tests: [
    scn("home.happy", "/"),
    scn("about.happy", "/about", { expect: [{ visible: { text: "Nothing like this" } }] }),
  ] }));
  const userFile = join(temp, "my-tests.json");
  await writeFile(userFile, JSON.stringify({ version: 1, tests: [
    scn("about.happy", "/about", { title: "About opens", expect: [{ visible: { role: "heading", name: "About" } }] }),
    scn("about.paste", "/about", { kind: "custom", label: "Paste", writes: true }),
  ] }));
  const child = spawn(process.execPath, [join(process.cwd(), "bin/vibegarden.mjs"), "test", repo, "--url", `http://127.0.0.1:${port}`, "--out", out, "--max-pages", "10", "--tests", userFile], { stdio: ["ignore", "pipe", "pipe"] });
  let stdout = "", stderr = "";
  child.stdout.on("data", (c) => { stdout += c; });
  child.stderr.on("data", (c) => { stderr += c; });
  const code = await new Promise((resolve) => child.on("close", resolve));
  assert.equal(code, 0, stderr || stdout);
  const graph = JSON.parse(await readFile(join(out, "flow.json"), "utf8"));
  const paths = graph.nodes.filter((n) => n.role === "guest" && n.type === "page");
  assert.ok(paths.some((n) => n.path === "/" && n.status === "observed"));
  assert.ok(paths.some((n) => n.path === "/about" && n.status === "observed"));
  assert.ok(paths.some((n) => n.path === "/private" && n.status === "blocked"));
  assert.ok(paths.some((n) => n.path === "/editor" && n.status === "observed"));
  const gone = paths.find((n) => n.path === "/gone");
  assert.deepEqual([gone.status, gone.reason], ["source-only", "Answered HTTP 404"]);
  const stale = paths.find((n) => n.path === "/stale");
  assert.deepEqual([stale.status, stale.reason], ["source-only", "Showed the app's not-found page"]);
  const old = paths.find((n) => n.path === "/old"), about = paths.find((n) => n.path === "/about");
  assert.deepEqual([old.status, old.reason], ["observed", "Redirects to /about"]);
  assert.ok(graph.edges.some((e) => e.from === old.id && e.to === about.id && e.action === "Redirect"));
  assert.ok(graph.edges.some((e) => e.status === "observed" && e.action === "About"));
  // States are no longer drawn; they stay in crawl.json for the agent
  assert.ok(!graph.nodes.some((n) => n.type === "state"));
  const crawl = JSON.parse(await readFile(join(out, "crawl.json"), "utf8"));
  assert.ok(crawl.runs.some((r) => r.nodes.some((n) => n.type === "state" && /details/i.test(n.label))));
  assert.ok(!JSON.stringify(crawl).includes("storageState"));
  const leaf = (id) => graph.nodes.find((n) => n.test === id);
  assert.deepEqual([leaf("home.happy").status, leaf("home.happy").source], ["passed", "generated"]);
  assert.deepEqual([leaf("about.happy").status, leaf("about.happy").source, leaf("about.happy").label], ["passed", "user", "About opens"]);
  assert.deepEqual([leaf("about.paste").status, leaf("about.paste").reason], ["not-run", "Didn't run: it saves data, and saving was off"]);
  // The summary speaks the viewer's words; progress goes to stderr
  assert.match(stdout, /Tests: 2 work · 0 broken · \d+ pending/);
  assert.match(stdout, /Journeys: Visitor/);
  assert.match(stderr, /Reading the code…\nFinding tests…\nReading test results…\nOpening pages · Visitor \(\d+\)…\nOpening pages at tablet and phone sizes \(\d+\)…\nRunning tests 2\/2…/);
  assert.equal(graph.out, await realpath(out), "flow.json knows its own folder, for absolute paths in prompts");
  assert.equal(graph.run.full, true);
  const aboutLeaf = leaf("about.happy");
  assert.deepEqual(aboutLeaf.visits.map(({ path }) => path), ["/about"]);
  assert.ok(aboutLeaf.clip.video.startsWith("clips/"));
  assert.ok((await readFile(join(out, aboutLeaf.clip.video))).length > 0);
  assert.match(await readFile(join(out, aboutLeaf.clip.captions), "utf8"), /^WEBVTT/);
  assert.equal(leaf("about.paste").clip, null);
  assert.equal(graph.roles.find((r) => r.name === "guest").label, "Visitor");
  assert.match(await readFile(join(out, "COVERAGE.md"), "utf8"), /## Test coverage/);
  const html = await readFile(join(out, "index.html"), "utf8");
  assert.match(html, /Sitemap of the app, drawn as a tree/);
  assert.ok(!html.includes("storageState"));
});

test("the crawl sits behind the tests' guard: a click that saves is dropped and counted, an unlisted host named", async (t) => {
  const { exploreRole } = await import("../src/explore.mjs");
  const temp = await mkdtemp(join(tmpdir(), "vibegarden-crawl-guard-"));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const log = [];
  const server = createServer((req, res) => {
    log.push(`${req.method} ${req.headers.host.split(":")[0]} ${new URL(req.url, "http://x").pathname}`);
    if (req.method !== "GET") return res.writeHead(200, { "access-control-allow-origin": "*" }).end("{}");
    res.setHeader("content-type", "text/html; charset=utf-8");
    // "Details" looks safe to the crawl, but its click saves three ways
    res.end(`<h1>Home</h1><button aria-expanded="false" id="d">Details</button><div id="more" hidden>More</div><script>
      d.onclick = () => { d.setAttribute("aria-expanded", "true"); more.hidden = false; const p = location.port, post = (u) => fetch(u, { method: "POST", mode: "no-cors", body: "{}" }).catch(() => {});
        post("/api/visits"); post("http://api.localhost:" + p + "/rest/v1/views"); post("http://other.localhost:" + p + "/rest/v1/notes"); };
    </script>`);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => new Promise((r) => server.close(r)));
  const watch = { blocked: [], uncovered: new Set() };
  const run = await exploreRole({ baseUrl: `http://127.0.0.1:${server.address().port}/`, role: "guest", out: temp, routes: [], maxPages: 3, settings: { writeHosts: ["api.localhost"] }, watch });
  assert.ok(run.nodes.some((n) => n.type === "state"), "the crawl still opened Details");
  await new Promise((r) => setTimeout(r, 300));
  assert.deepEqual(watch.blocked.map((b) => `${b.method} ${b.path}${b.host ? ` on ${b.host}` : ""}`).sort(), ["POST /api/visits", "POST /rest/v1/views on api.localhost"]);
  assert.deepEqual([...watch.uncovered], ["other.localhost"]);
  assert.deepEqual(log.filter((l) => !l.startsWith("GET")), ["POST other.localhost /rest/v1/notes"], "only the unlisted host's save left the browser");
});

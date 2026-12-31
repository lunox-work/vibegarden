// The live garden's own pictures: which pages get one, how a picture
// changes its page, the pass in the garden (with a stand-in browser), and
// the pass itself in a real browser against a small local app
import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "node:http";
import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, readdir, readFile, rm, stat, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createGarden } from "../src/garden.mjs";
import { readDemo } from "../src/demo/read.mjs";
import { appContext, walk } from "../src/routes/files.mjs";
import { launchBrowser } from "../src/browser.mjs";
import { addView, pageIn, pageNodes } from "../src/pages.mjs";
import { oldShape } from "./fixtures/old-shape.mjs";
import { saveBorrowed, savedRoles } from "../src/signin.mjs";
import { createSigninLog } from "../src/signin-report.mjs";
import { browserDrawn, previewTakes } from "../src/stand-in-plan.mjs";
import { ERROR_PAGE, PICTURES_FILE, PICTURES_STAGE, applyPictures, borrowAim, brokenOf, dropShots, keyless, noAnswer, pictureKey, readPictures, sketchKey, takePictures, wantedPictures, wantedSketches, withParts } from "../src/pictures.mjs";

const at = (s) => new Date(Date.UTC(2026, 11, 10, 12, 0, s)).toISOString();
const pageNode = (path, extra = {}) => ({ id: `route:guest:${path}`, type: "page", role: "guest", path, label: path, status: "source-only", reason: null, evidence: [{ kind: "source", file: "src/App.tsx" }], ...extra });
const graphOf = (...nodes) => ({ roles: [{ name: "guest", kind: "account" }], nodes, edges: [] });
const pics = (...entries) => new Map(entries.map((e) => [pictureKey(e.role ?? "guest", e.path), { role: "guest", ...e }]));
const captured = (path, extra = {}) => ({ path, status: "captured", at: at(10), url: `http://localhost:5210${path}`, screenshot: `shots/live-guest-${path.length}-desktop.png`, heading: null, summary: "", profiles: {}, outcomes: {}, links: [], ...extra });

test("a picture opens its page: observed, with the picture as its browser evidence", () => {
  const g = applyPictures(graphOf(pageNode("/"), pageNode("/pricing"), pageNode("/admin"), pageNode("/old"), pageNode("/gone"), pageNode("/new")), pics(
    captured("/"), captured("/pricing", { heading: "Plans" }),
    { path: "/admin", status: "gate", at: at(10) },
    { path: "/old", status: "redirected", landed: "/pricing", at: at(10) },
    { path: "/gone", status: "failed", reason: "Answered HTTP 404", at: at(10) },
  ));
  const by = Object.fromEntries(oldShape(g).nodes.map((n) => [n.path, n]));
  assert.equal(by["/"].status, "observed");
  assert.deepEqual(by["/"].evidence.map((e) => e.kind), ["source", "browser"]);
  assert.equal(by["/"].evidence[1].screenshot, "shots/live-guest-1-desktop.png");
  assert.equal(by["/"].label, "/", "Home keeps its name");
  assert.deepEqual([by["/pricing"].label, by["/pricing"].heading], ["/pricing", "Plans"], "it keeps the name the code gave it, the heading it showed beside it");
  assert.equal("heading" in by["/admin"], false, "no heading where no picture was taken");
  assert.deepEqual([by["/admin"].status, by["/admin"].reason], ["blocked", "Sign-in gate"]);
  assert.deepEqual([by["/old"].status, by["/old"].reason, by["/old"].evidence.length], ["blocked", "Went to /pricing instead", 1], "sent elsewhere: no picture, so pending");
  assert.deepEqual([by["/gone"].status, by["/gone"].reason], ["source-only", "Answered HTTP 404"]);
  assert.equal(by["/new"].status, "source-only", "no picture, still pending");
  assert.equal(g.baseUrl, "http://localhost:5210");
});

test("links between pictured pages are edges, and a page is reached by clicking from where a visit starts", () => {
  const g = applyPictures(graphOf(
    pageNode("/"), pageNode("/pricing"), pageNode("/settings"), pageNode("/settings/billing"), pageNode("/hidden"),
    pageNode("/admin"), pageNode("/new"), pageNode("/projects/:id"),
  ), pics(
    captured("/", { links: ["/pricing", "/admin", "/new", "/projects/:id", "/nowhere"] }),
    captured("/pricing", { links: ["/", "/settings/billing"] }),
    captured("/settings", { links: ["/settings/billing"] }), // pictured, nothing links to it
    captured("/settings/billing"),
    captured("/hidden"),
    { path: "/admin", status: "gate", at: at(10) },
    captured("/projects/:id", { url: "http://localhost:5210/projects/3" }),
  ));
  const flat = oldShape(g), by = Object.fromEntries(flat.nodes.map((n) => [n.path, n]));
  const id = (path) => by[path].id;
  assert.deepEqual(flat.edges.filter((e) => e.from === id("/")).map((e) => by[Object.keys(by).find((k) => by[k].id === e.to)].path), ["/pricing", "/admin", "/new", "/projects/:id"], "a link to a route the app hasn't got is left out");
  assert.ok(g.edges.every((e) => e.action === "link" && e.role === "guest" && e.status === "observed"));
  assert.deepEqual(by["/"].reach, { from: null }, "a visit starts at Home");
  assert.deepEqual(by["/pricing"].reach, { from: id("/") });
  assert.deepEqual(by["/projects/:id"].reach, { from: id("/") });
  assert.deepEqual(by["/settings/billing"].reach, { from: id("/pricing") }, "reached from another branch: its parent isn't reachable");
  assert.equal(by["/settings"].reach, null, "pictured, but only by its address");
  assert.equal(by["/hidden"].reach, null);
  assert.equal(by["/admin"].reach, null, "linked, but the browser was stopped there");
  assert.equal(by["/new"].reach, null, "linked, but never opened");
});

test("a page's tree parent is its way in when it links there; a visit starts where Home sends it", () => {
  const g = applyPictures(graphOf(pageNode("/"), pageNode("/home"), pageNode("/docs"), pageNode("/docs/api"), pageNode("/blog")), pics(
    { path: "/", status: "redirected", landed: "/home", at: at(10) },
    captured("/home", { links: ["/blog", "/docs", "/docs/api"] }),
    captured("/docs", { links: ["/docs/api"] }),
    captured("/docs/api"),
    captured("/blog", { links: ["/docs/api"] }),
  ));
  const by = Object.fromEntries(oldShape(g).nodes.map((n) => [n.path, n]));
  assert.equal(by["/"].reach, null);
  assert.deepEqual(by["/home"].reach, { from: null });
  assert.deepEqual(by["/docs/api"].reach, { from: by["/docs"].id }, "its parent on the tree links to it");
});

test("a picture kept before links were is taken again", () => {
  const g = graphOf(pageNode("/"), pageNode("/gate"));
  const old = captured("/");
  delete old.links;
  assert.deepEqual(wantedPictures(g, pics(old, { path: "/gate", status: "gate", at: at(10) })).map((t) => t.path), ["/"]);
});

test("a visitor's page stopped or sent on before the screen it was shown was kept is taken again", () => {
  const kept = pics(captured("/"), { path: "/gate", status: "gate", at: at(10) }, { path: "/away", status: "redirected", landed: "/login", at: at(10) }, { path: "/new", status: "gate", screen: "a1b2c3d4e5f6", at: at(10) }, { role: "member", path: "/m", status: "gate", at: at(10) });
  assert.deepEqual(keyless(kept), [pictureKey("guest", "/gate"), pictureKey("guest", "/away")]);
  const g = graphOf(pageNode("/"), pageNode("/gate"), pageNode("/away"), pageNode("/new"));
  assert.deepEqual(wantedPictures(g, kept, { again: new Set(keyless(kept)) }).map((t) => t.path).sort(), ["/away", "/gate"], "once, as the garden starts");
});

test("a signed-in user's page stopped at sign-in before its sign-in was saved is taken again", () => {
  const member = (path) => pageNode(path, { id: `route:member:${path}`, role: "member" });
  const g = { roles: [{ name: "guest", kind: "account" }, { name: "member", kind: "account" }], edges: [], nodes: [member("/m"), member("/n")] };
  const p = new Map([
    [pictureKey("member", "/m"), { role: "member", path: "/m", status: "gate", at: at(10) }],
    [pictureKey("member", "/n"), { role: "member", ...captured("/n") }],
  ]);
  const wanted = (sessionAt) => wantedPictures(g, p, { roles: ["member"], sessionAt }).map((t) => t.path);
  assert.deepEqual(wanted({}), []);
  assert.deepEqual(wanted({ member: Date.parse(at(5)) }), [], "a sign-in older than the stop changes nothing");
  assert.deepEqual(wanted({ member: Date.parse(at(20)) }), ["/m"], "one saved since: the stop is tried again, the picture kept");
});

test("this browser's sign-in goes to the first signed-in user while it has none, a copy, or one that ran out, judged by pages a visitor is stopped at, never the sign-in page", () => {
  const graph = (signin, extra = {}) => ({ roles: [{ name: "guest", kind: "account" }, { name: "member", kind: "account", signin, ...extra }], nodes: [], edges: [] });
  const p = new Map([
    [pictureKey("guest", "/auth"), { role: "guest", path: "/auth", status: "gate", at: at(10) }],
    [pictureKey("guest", "/dashboard"), { role: "guest", path: "/dashboard", status: "redirected", landed: "/auth", at: at(10) }],
    [pictureKey("guest", "/projects/:id"), { role: "guest", path: "/projects/:id", status: "redirected", landed: "/auth", at: at(10) }],
  ]);
  assert.deepEqual(borrowAim(graph("none"), p), { who: "member", paths: ["/dashboard"], kept: ["/dashboard"], seen: {} });
  assert.deepEqual(borrowAim(graph("out"), p), { who: "member", paths: ["/dashboard"], kept: ["/dashboard"], seen: {} }, "its own sign-in ran out");
  assert.deepEqual(borrowAim(graph("ok", { borrowed: true }), p), { who: "member", paths: ["/dashboard"], kept: ["/dashboard"], seen: {} });
  assert.equal(borrowAim(graph("ok"), p), null, "one made in a window of its own that gets in is the person's");
  assert.equal(borrowAim(graph("none"), new Map([[pictureKey("guest", "/auth"), { role: "guest", path: "/auth", status: "gate", at: at(10) }]])), null, "the sign-in page alone judges nothing");
  // The screen a visitor was shown there goes with each page, where it was kept
  p.set(pictureKey("guest", "/dashboard"), { ...p.get(pictureKey("guest", "/dashboard")), screen: "a1b2c3d4e5f6" });
  p.set(pictureKey("guest", "/billing"), { role: "guest", path: "/billing", status: "gate", at: at(10) });
  assert.deepEqual(borrowAim(graph("none"), p), { who: "member", paths: ["/billing", "/dashboard"], kept: ["/billing", "/dashboard"], seen: { "/dashboard": "a1b2c3d4e5f6" } }, "one taken before keys were kept has none, and is judged by the rule alone");
});

test("a page that asks everyone to sign in judges nothing alone: a visitor sent there from a page is judged by that page first, and pages named for an error come last", () => {
  const graph = { roles: [{ name: "guest", kind: "account" }, { name: "member", kind: "account", signin: "none" }], nodes: [], edges: [] };
  // /dashboard and /settings send a visitor to /401, which says "please
  // log in" to everyone (a gate by the wider rule alone)
  const p = new Map([
    [pictureKey("guest", "/401"), { role: "guest", path: "/401", status: "gate", screen: "k401", at: at(10) }],
    [pictureKey("guest", "/dashboard"), { role: "guest", path: "/dashboard", status: "redirected", landed: "/401", screen: "k401", at: at(10) }],
    [pictureKey("guest", "/settings"), { role: "guest", path: "/settings", status: "redirected", landed: "/401", screen: "k401", at: at(10) }],
    // Sent somewhere that isn't stopped: the app working as built
    [pictureKey("guest", "/old"), { role: "guest", path: "/old", status: "redirected", landed: "/pricing", screen: "kp", at: at(10) }],
    [pictureKey("guest", "/pricing"), { role: "guest", ...captured("/pricing") }],
  ]);
  assert.deepEqual(borrowAim(graph, p), { who: "member", paths: ["/dashboard", "/settings", "/401"], kept: ["/401", "/dashboard", "/settings"], seen: { "/401": "k401", "/dashboard": "k401", "/settings": "k401" } });
  assert.deepEqual(borrowAim(graph, new Map([...p].filter(([k]) => !k.endsWith("/401")))), null, "where it landed wasn't pictured: nothing says it stopped");
  for (const path of ["/401", "/403", "/unauthorized", "/errors/forbidden", "/access-denied", "/not-authorized"]) assert.ok(ERROR_PAGE.test(path), path);
  for (const path of ["/errands", "/denials-report", "/4011", "/dashboard"]) assert.ok(!ERROR_PAGE.test(path), path);
});

test("another signed-in user takes this browser's sign-in by name, judged by its own pages: stopped ones, then its area's, then the rest, never a pattern or the sign-in page", () => {
  const page = (role, path) => ({ type: "page", role, path });
  const graph = (signin, extra = {}) => ({
    roles: [{ name: "guest", kind: "account" }, { name: "member", kind: "account", signin: "ok" }, { name: "owner", kind: "context", user: "member" }, { name: "admin", kind: "account", signin, ...extra }],
    nodes: [page("member", "/"), page("member", "/dashboard"), ...["/", "/dashboard", "/login", "/admin/users", "/admin", "/admin/:id"].map((p) => page("admin", p))],
    edges: [],
  });
  assert.deepEqual(borrowAim(graph("none"), new Map(), "admin"), { who: "admin", paths: ["/admin", "/admin/users", "/", "/dashboard"], kept: [], seen: {} });
  const stopped = new Map([[pictureKey("admin", "/dashboard"), { role: "admin", path: "/dashboard", status: "redirected", landed: "/login", at: at(10) }]]);
  assert.deepEqual(borrowAim(graph("out"), stopped, "admin").paths, ["/dashboard", "/admin", "/admin/users", "/"], "its own pages stopped at sign-in first");
  assert.equal(borrowAim(graph("ok"), new Map(), "admin"), null, "one made in a window of its own is the person's");
  assert.equal(borrowAim(graph("none"), new Map(), "owner"), null, "a state of a user has no sign-in of its own");
  assert.equal(borrowAim(graph("none"), new Map(), "nobody"), null);
  assert.equal(borrowAim(graph("none"), new Map()), null, "with no who, the first signed-in user's, as before");
});

test("a pattern page that failed for what may pass is tried again at the address a link gave it", () => {
  const g = graphOf(pageNode("/"), pageNode("/projects/:id"));
  const failed = { path: "/projects/:id", status: "failed", reason: "page.goto: Timeout", retry: true, url: "http://localhost:5210/projects/3", at: at(10) };
  assert.deepEqual(wantedPictures(g, pics(captured("/"), failed)).map((t) => [t.path, t.url]), [["/projects/:id", "/projects/3"]]);
  assert.deepEqual(wantedPictures(g, pics(captured("/"), { ...failed, tries: 3 })), [], "after its last try it waits for Try again");
});

test("a heading never names a page: not a long one, not an empty list's message, and never over a name already shown", () => {
  const nodes = () => graphOf(pageNode("/a", { label: "Basket" }), pageNode("/b", { label: "Sign up" }), pageNode("/c", { label: "Gather" }), pageNode("/things/:id", { label: "Thing" }));
  const bare = applyPictures(nodes(), new Map());
  const long = "Get a place of your own for everything you gather, free for the first month";
  const g = applyPictures(nodes(), pics(captured("/a", { heading: "There is nothing in your basket yet" }), captured("/b", { heading: long }), captured("/c", { heading: "Gather" }), captured("/things/:id", { heading: "The blue one", url: "http://localhost:5210/things/7" })));
  assert.deepEqual(oldShape(g).nodes.map((n) => n.label), oldShape(bare).nodes.map((n) => n.label), "every name as on the tree before any picture");
  assert.deepEqual(oldShape(g).nodes.map((n) => n.heading), ["There is nothing in your basket yet", long, "Gather", "The blue one"], "what each showed is kept beside it");
  // The picture goes (its sign-in ran out, it is taken again): the same name
  const later = applyPictures(nodes(), pics({ path: "/a", status: "gate", at: at(30) }));
  assert.deepEqual([oldShape(later).nodes[0].label, oldShape(later).nodes[0].heading], ["Basket", undefined]);
});

test("a heading an address that doesn't exist showed too is not kept as the page's", () => {
  const g = applyPictures(graphOf(pageNode("/a"), pageNode("/b")), pics(captured("/a", { heading: "Tidak ditemukan", anywhere: true }), captured("/b", { heading: "Harga" })));
  assert.deepEqual(oldShape(g).nodes.map((n) => [n.label, n.heading, n.status]), [["/a", undefined, "observed"], ["/b", "Harga", "observed"]], "still opened: only its heading is held back");
});

test("a page the garden tried and couldn't open is broken, with why; never a Visitor's page for want of a sign-in", () => {
  const member = (path, extra = {}) => pageNode(path, { id: `route:member:${path}`, role: "member", ...extra });
  const g = applyPictures({ roles: [{ name: "guest", kind: "account" }, { name: "member", kind: "account" }], edges: [], nodes: [
    pageNode("/"), pageNode("/admin"), pageNode("/profile"), pageNode("/settings"), pageNode("/home"), pageNode("/gone"), pageNode("/later"), pageNode("/down"),
    member("/admin"), member("/profile"), member("/billing"), member("/down"),
  ] }, pics(
    captured("/"),
    { path: "/admin", status: "redirected", landed: "/login", signin: true, at: at(1) },
    { path: "/profile", status: "gate", at: at(1) },
    // Kept before the browser looked for a password field: told by its address
    { path: "/settings", status: "redirected", landed: "/auth/sign-in", at: at(1) },
    { path: "/home", status: "redirected", landed: "/", at: at(1) },
    { path: "/gone", status: "failed", reason: "Answered HTTP 404", at: at(1) },
    { path: "/down", status: "failed", reason: "Answered HTTP 500", at: at(1) },
    { role: "member", ...captured("/admin") },
    { role: "member", path: "/profile", status: "redirected", landed: "/", at: at(1) },
    { role: "member", path: "/billing", status: "gate", at: at(1) },
    { role: "member", ...captured("/down") },
  ));
  const of = (role, path) => oldShape(g).nodes.find((n) => n.role === role && n.path === path).broken;
  assert.equal(of("guest", "/"), null);
  assert.equal(of("guest", "/admin"), null, "a visitor is sent to sign in: the app as built");
  assert.equal(of("guest", "/profile"), null, "a gate for a visitor is the app as built");
  assert.equal(of("guest", "/settings"), null);
  assert.equal(of("guest", "/home"), null, "a redirect elsewhere is the app working: it stays on the tree");
  assert.deepEqual(of("guest", "/gone"), { why: "failed", reason: "Answered HTTP 404" });
  assert.equal(of("guest", "/down"), null, "a member opened it: nothing to mend for a visitor");
  assert.equal(of("guest", "/later"), null, "not tried yet");
  assert.equal(of("member", "/profile"), null);
  assert.equal(g.roles[1].signin, "ok", "Member's sign-in got into /admin");
  assert.deepEqual(of("member", "/billing"), { why: "signin", reason: "Sign-in gate" }, "this account gets into the rest and not into this page");
  // Worked out again with every application of the pictures
  brokenOf(g, new Map());
  assert.equal(of("guest", "/gone"), null);
});

test("a signed-in user's journey says whether it has a sign-in: none, one that ran out, or one that gets in", () => {
  const member = (path) => pageNode(path, { id: `route:member:${path}`, role: "member" });
  const graph = () => ({ roles: [{ name: "guest", kind: "account" }, { name: "member", kind: "account" }, { name: "admin", kind: "account" }, { name: "owner", kind: "context" }], edges: [], nodes: [
    pageNode("/"), pageNode("/account"), pageNode("/billing"), member("/"), member("/account"), member("/billing"),
    pageNode("/admin", { id: "route:admin:/admin", role: "admin" }),
  ] });
  const signin = (g) => Object.fromEntries(g.roles.map((r) => [r.name, r.signin]));
  const broken = (g, path) => oldShape(g).nodes.find((n) => n.role === "member" && n.path === path).broken ?? null;
  const visitor = [captured("/"), { path: "/account", status: "gate", at: at(1) }, { path: "/billing", status: "redirected", landed: "/login", signin: true, at: at(1) }];
  const m = (entry) => ({ role: "member", ...entry });

  // Visitor has no sign-in to have, and a state of a user isn't pictured, so neither says
  assert.deepEqual(signin(applyPictures(graph(), new Map(), { saved: new Set() })), { guest: undefined, member: "none", admin: "none", owner: undefined });
  assert.deepEqual(signin(applyPictures(graph(), pics(...visitor), { saved: new Set(["member"]) })), { guest: undefined, member: "ok", admin: "none", owner: undefined }, "saved, not tried yet");

  const in1 = applyPictures(graph(), pics(...visitor, m(captured("/")), m(captured("/account")), m({ path: "/billing", status: "gate", at: at(2) })), { saved: new Set(["member"]) });
  assert.equal(signin(in1).member, "ok", "it opened a page a visitor couldn't");
  assert.deepEqual(broken(in1, "/billing"), { why: "signin", reason: "Sign-in gate" });

  const out1 = applyPictures(graph(), pics(...visitor, m(captured("/")), m({ path: "/account", status: "gate", at: at(2) })), { saved: new Set(["member"]) });
  assert.equal(signin(out1).member, "out", "stopped at sign-in, and it opened nothing a visitor couldn't");
  assert.equal(broken(out1, "/account"), null, "the journey's trouble, not the page's: it stays on the tree");

  const out2 = applyPictures(graph(), pics(...visitor, m(captured("/account")), m({ path: "/billing", status: "gate", opened: true, at: at(2) })), { saved: new Set(["member"]) });
  assert.equal(signin(out2).member, "out", "a page it opened before is stopped at sign-in now");
  assert.equal(broken(out2, "/billing"), null);

  // Without the saved names, a journey with a picture had a sign-in
  assert.deepEqual(signin(applyPictures(graph(), pics(...visitor, m(captured("/account"))))), { guest: undefined, member: "ok", admin: "none", owner: undefined });
});

test("wanted: pages with no picture, or whose code changed after their picture", () => {
  const g = graphOf(
    pageNode("/"), // no picture
    pageNode("/fresh", { lastChange: { at: at(5) } }), // pictured after its change
    pageNode("/stale", { lastChange: { at: at(30) } }), // changed after its picture
    pageNode("/behind", { behind: { at: at(30) } }), // the code behind it changed
    pageNode("/items/:id"), // a pattern, no address known
    pageNode("/projects/:id"), // a pattern pictured before
    { ...pageNode("/m"), role: "member" }, // not a journey asked for
  );
  const wanted = wantedPictures(g, pics(captured("/fresh"), captured("/stale"), captured("/behind"), captured("/projects/:id", { url: "http://localhost:5210/projects/3", lastChange: null, at: at(1) })));
  assert.deepEqual(wanted.map((t) => [t.path, t.url]), [["/", "/"], ["/stale", "/stale"], ["/behind", "/behind"], ["/items/:id", null]]);
  assert.equal(wantedPictures(g, new Map(), { max: 2 }).length, 2);
  // The journeys are pictured side by side: the cap is each journey's, so a
  // big Visitor tree never leaves Member's without pictures
  assert.deepEqual(wantedPictures(g, new Map(), { roles: ["guest", "member"], max: 2 }).map((t) => `${t.role} ${t.path}`), ["guest /", "guest /stale", "member /m"], "Home, then the page changed last");
});

test("wanted for shared code: a picture older than the code its page shows but doesn't own, after the pages wanted for their own", () => {
  const g = graphOf(
    pageNode("/", { lastChange: { at: at(1) } }),
    pageNode("/about", { lastChange: { at: at(30) } }), // its own code changed
    pageNode("/pricing", { lastChange: { at: at(1) } }),
    pageNode("/terms", { lastChange: { at: at(1) } }),
  );
  const shared = new Map([["/", { at: at(20) }], ["/pricing", { at: at(20) }], ["/terms", { at: at(5) }]]);
  const p = pics(captured("/"), captured("/about"), captured("/pricing"), captured("/terms"));
  assert.deepEqual(wantedPictures(g, p, { shared }).map((t) => t.path), ["/about", "/", "/pricing"], "own changes first; /terms was pictured after its shared change");
  assert.deepEqual(wantedPictures(g, p).map((t) => t.path), ["/about"], "without shared dates, as before");
  assert.deepEqual(wantedPictures(g, p, { shared, max: 2 }).map((t) => t.path), ["/about", "/"], "the cap keeps own changes first");
});

test("a pattern page's address: its own picture's, else another journey's, else the person's own browsing", () => {
  const member = (path) => pageNode(path, { id: `route:member:${path}`, role: "member" });
  const g = { roles: [{ name: "guest", kind: "account" }, { name: "member", kind: "account" }], edges: [], nodes: [pageNode("/events/:id"), member("/events/:id"), pageNode("/teams/:slug"), member("/teams/:slug")] };
  const p = new Map([[pictureKey("member", "/events/:id"), { role: "member", ...captured("/events/:id", { url: "http://localhost:5210/events/42" }) }]]);
  const addresses = new Map([["/teams/:slug", "/teams/blue"], ["/events/:id", "/events/7"]]);
  const wanted = wantedPictures(g, p, { roles: ["guest", "member"], addresses }).map((t) => `${t.role} ${t.path} ${t.url}`);
  assert.deepEqual(wanted, ["guest /events/:id /events/42", "guest /teams/:slug /teams/blue", "member /teams/:slug /teams/blue"]);
});

// A stand-in browser: every target captured, each with a small file
function fakeBrowser(calls) {
  return async ({ targets, out, onPicture, onProgress }) => {
    calls.push(targets.map((t) => t.path));
    await mkdir(join(out, "shots"), { recursive: true });
    onProgress(0, targets.length, "pages");
    for (const [i, t] of targets.entries()) {
      const shot = `shots/live-${t.role}-${i}-desktop.png`;
      await writeFile(join(out, shot), "png");
      onPicture({ role: t.role, path: t.path, status: "captured", at: new Date().toISOString(), url: `http://localhost${t.url}`, screenshot: shot, heading: null, summary: "", profiles: { desktop: shot }, outcomes: { desktop: { status: "captured" } }, links: [] });
      onProgress(i + 1, targets.length, "pages");
    }
  };
}
async function appServer(t) {
  const server = createServer((req, res) => res.end("ok"));
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  return `http://127.0.0.1:${server.address().port}`;
}
async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), "vibegarden-pictures-"));
  // A garden still writing as the test ends: removed once it stops
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }));
  const files = {
    "package.json": JSON.stringify({ dependencies: { "react-router-dom": "6", vite: "5" } }),
    "src/App.tsx": 'import { Routes, Route } from "react-router-dom";\nimport A from "./pages/A";\nimport B from "./pages/B";\nexport const App = () => (<Routes>\n  <Route path="/" element={<A />} />\n  <Route path="/pricing" element={<B />} />\n</Routes>);\n',
    "src/pages/A.tsx": "export default function A() { return null; }\n",
    "src/pages/B.tsx": "export default function B() { return null; }\n",
  };
  for (const [path, content] of Object.entries(files)) {
    await mkdir(join(root, "app", path, ".."), { recursive: true });
    await writeFile(join(root, "app", path), content);
  }
  return { repo: join(root, "app"), out: join(root, "out") };
}
const settle = async (g) => {
  for (let i = 0; i < 200 && !g.picturing; i++) await new Promise((r) => setTimeout(r, 5));
  await g.picturing;
};

test("the garden draws the tree first, then streams each picture in, and keeps them for next time", async (t) => {
  const { repo, out } = await fixture(t);
  const url = await appServer(t);
  const calls = [], seen = [];
  const g = createGarden({ repo, out, appUrl: url, pictures: true, takePictures: fakeBrowser(calls), throttleMs: 0 });
  t.after(() => g.close());
  const lanes = [], taking = [];
  g.subscribe((s) => seen.push({ stage: s.stage, observed: oldShape(s.graph).nodes.filter((n) => n.type === "page" && n.status === "observed").length }));
  g.subscribe((s) => { const f = s.graph.roles[0].filling; lanes.push(`${f.state} ${f.done} of ${f.of}`); taking.push(s.picturing?.role ?? null); });
  const first = await g.start();
  assert.ok(oldShape(first).nodes.filter((n) => n.type === "page").every((n) => n.status === "source-only"), "the tree is drawn before any picture");
  await settle(g);
  assert.deepEqual(calls, [["/", "/pricing"]]);
  assert.ok(seen.some((s) => s.stage === "Taking pictures of the pages… 1 of 2" && s.observed === 1), "pictures arrive one at a time, with a progress line");
  assert.deepEqual(seen.at(-1), { stage: null, observed: 2 });
  assert.equal(g.stage, null);
  // Visitor's journey says where its lane is, from waiting its turn to done
  assert.deepEqual(lanes.filter((at, i) => at !== lanes[i - 1]), ["queued 0 of 0", "taking 0 of 2", "taking 1 of 2", "taking 2 of 2", "done 2 of 2"]);
  assert.deepEqual(taking.filter((at, i) => at !== taking[i - 1]), [null, "guest", null], "the lane in hand is named, and nothing between passes");
  assert.equal(oldShape(g.graph).nodes.some((n) => "coming" in n), false);
  assert.deepEqual([g.firstLeafed, g.leafed], [true, true]);
  const kept = JSON.parse(await readFile(join(out, PICTURES_FILE), "utf8"));
  assert.deepEqual(kept.pages.map((p) => [p.path, p.status]), [["/", "captured"], ["/pricing", "captured"]]);

  // A restarted dev server: the pictures are there at once, none retaken
  const again = [];
  const g2 = createGarden({ repo, out, appUrl: url, pictures: true, takePictures: fakeBrowser(again), throttleMs: 0 });
  t.after(() => g2.close());
  const restarted = await g2.start();
  assert.equal(oldShape(restarted).nodes.filter((n) => n.type === "page" && n.status === "observed").length, 2);
  await settle(g2);
  assert.deepEqual(again, []);
});

test("no pictures without a local app answering, or with pictures off", async (t) => {
  const { repo, out } = await fixture(t);
  const calls = [];
  const down = createGarden({ repo, out, appUrl: "http://127.0.0.1:9", pictures: true, takePictures: fakeBrowser(calls), throttleMs: 0, pictureRetryMs: 60000 });
  t.after(() => down.close());
  await down.start();
  await settle(down);
  // Pending, with nothing on its way: no journey says it is waiting its turn
  assert.equal(down.graph.roles.some((r) => r.filling), false);
  assert.deepEqual([down.firstLeafed, down.leafed], [false, false]);
  const remote = createGarden({ repo, out, appUrl: "https://example.com", pictures: true, takePictures: fakeBrowser(calls), throttleMs: 0 });
  t.after(() => remote.close());
  await remote.start();
  await settle(remote);
  const off = createGarden({ repo, out, appUrl: await appServer(t), pictures: false, takePictures: fakeBrowser(calls), throttleMs: 0 });
  t.after(() => off.close());
  await off.start();
  await settle(off);
  assert.equal(off.graph.roles.some((r) => r.filling), false, "nor where pictures are off");
  assert.equal(off.retryJourney("guest"), false);
  assert.deepEqual(calls, []);
});

test("a host's first address starts the pictures when the garden had none", async (t) => {
  const { repo, out } = await fixture(t);
  const calls = [];
  const g = createGarden({ repo, out, pictures: true, takePictures: fakeBrowser(calls), throttleMs: 0 });
  t.after(() => g.close());
  await g.start();
  await settle(g);
  assert.deepEqual(calls, []);
  g.appAt(await appServer(t));
  await settle(g);
  assert.deepEqual(calls, [["/", "/pricing"]]);
});

test("an edited page is pictured again; the others keep theirs", async (t) => {
  const { repo, out } = await fixture(t);
  const git = (...args) => execFileSync("git", args, { cwd: repo, stdio: "ignore" });
  git("init", "-q"); git("add", "."); git("-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-qm", "first");
  const calls = [];
  const g = createGarden({ repo, out, appUrl: await appServer(t), pictures: true, takePictures: fakeBrowser(calls), throttleMs: 0, pictureDelayMs: 0 });
  t.after(() => g.close());
  await g.start();
  await settle(g);
  assert.deepEqual(calls, [["/", "/pricing"]]);
  await new Promise((r) => setTimeout(r, 20));
  await writeFile(join(repo, "src/pages/B.tsx"), "export default function B() { return 'Plans'; }\n");
  await g.changed([join(repo, "src/pages/B.tsx")]);
  await settle(g);
  assert.deepEqual(calls, [["/", "/pricing"], ["/pricing"]]);
});

test("an edit to the app's frame retakes every page, after the edited page's own", async (t) => {
  const { repo, out } = await fixture(t);
  const git = (...args) => execFileSync("git", args, { cwd: repo, stdio: "ignore" });
  git("init", "-q"); git("add", "."); git("-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-qm", "first");
  const calls = [];
  const g = createGarden({ repo, out, appUrl: await appServer(t), pictures: true, takePictures: fakeBrowser(calls), throttleMs: 0, pictureDelayMs: 0 });
  t.after(() => g.close());
  await g.start();
  await settle(g);
  await new Promise((r) => setTimeout(r, 20));
  // App.tsx imports both pages: a header there is on every page
  await writeFile(join(repo, "src/App.tsx"), (await readFile(join(repo, "src/App.tsx"), "utf8")) + "// a header\n");
  await g.changed([join(repo, "src/App.tsx")]);
  await settle(g);
  assert.deepEqual(calls, [["/", "/pricing"], ["/", "/pricing"]]);
  // Both at once: Pricing's own page and the frame; Pricing goes first
  await new Promise((r) => setTimeout(r, 20));
  await writeFile(join(repo, "src/App.tsx"), (await readFile(join(repo, "src/App.tsx"), "utf8")) + "// a footer\n");
  await new Promise((r) => setTimeout(r, 20));
  await writeFile(join(repo, "src/pages/B.tsx"), "export default function B() { return 'Plans'; }\n");
  await g.changed([join(repo, "src/App.tsx"), join(repo, "src/pages/B.tsx")]);
  await settle(g);
  assert.deepEqual(calls.at(-1), ["/pricing", "/"]);
});

test("an address the person's browser opened fills a pattern page no picture has one for, and is kept", async (t) => {
  const { repo, out } = await fixture(t);
  await writeFile(join(repo, "src/App.tsx"), 'import { Routes, Route } from "react-router-dom";\nimport A from "./pages/A";\nimport B from "./pages/B";\nexport const App = () => (<Routes>\n  <Route path="/" element={<A />} />\n  <Route path="/events/:id" element={<B />} />\n</Routes>);\n');
  // As the real browser does: a page with no address waits for one
  const calls = [], fake = fakeBrowser([]);
  const takePictures = (o) => { const targets = o.targets.filter((t) => t.url); calls.push(targets.map((t) => t.url)); return fake({ ...o, targets }); };
  const g = createGarden({ repo, out, appUrl: await appServer(t), pictures: true, takePictures, throttleMs: 0, pictureDelayMs: 0 });
  t.after(() => g.close());
  await g.start();
  await settle(g);
  assert.deepEqual(calls, [["/"]], "the pattern page has no address yet");
  assert.equal(g.seenPath("/"), false, "a plain page needs none");
  assert.equal(g.seenPath("/nowhere/1"), false, "not a page of the tree");
  assert.equal(g.seenPath("/events/42?token=x"), false, "never a query");
  assert.equal(g.seenPath("/events/42/"), true);
  await settle(g);
  assert.deepEqual(calls.at(-1), ["/events/42"]);
  assert.equal(g.seenPath("/events/43"), false, "a picture has its address now");
  assert.deepEqual(JSON.parse(await readFile(join(out, "addresses.json"), "utf8")), { "/events/:id": "/events/42" });
});

test("a link one journey followed gives the same pattern page its address in another, in the next pass", async (t) => {
  const { repo, out } = await fixture(t);
  await writeFile(join(repo, "src/App.tsx"), 'import { Routes, Route } from "react-router-dom";\nimport A from "./pages/A";\nimport B from "./pages/B";\nexport const App = () => (<Routes>\n  <Route path="/" element={<A />} />\n  <Route path="/events/:id" element={<B />} />\n</Routes>);\n');
  const was = process.env.VIBEGARDEN_SESSIONS;
  process.env.VIBEGARDEN_SESSIONS = join(out, "..", "sessions");
  t.after(() => { if (was === undefined) delete process.env.VIBEGARDEN_SESSIONS; else process.env.VIBEGARDEN_SESSIONS = was; });
  await mkdir(join(out, "..", "sessions", "app"), { recursive: true });
  await writeFile(join(out, "..", "sessions", "app", "member.json"), JSON.stringify({ cookies: [], origins: [] }));
  // Member's home links to an event; Visitor's doesn't
  const calls = [], fake = fakeBrowser([]);
  const takePictures = (o) => {
    const targets = o.targets.map((t) => (t.role === "member" && !t.url ? { ...t, url: "/events/42" } : t)).filter((t) => t.url);
    calls.push(targets.map((t) => `${t.role} ${t.url}`));
    return fake({ ...o, targets });
  };
  const g = createGarden({ repo, out, appUrl: await appServer(t), pictures: true, takePictures, throttleMs: 0, pictureDelayMs: 0 });
  t.after(() => g.close());
  await g.start();
  await settle(g);
  for (let i = 0; i < 200 && calls.length < 2; i++) await new Promise((r) => setTimeout(r, 5));
  await settle(g);
  // A lane each, Visitor's first; then Visitor's again for the address Member's found
  assert.deepEqual(calls, [["guest /"], ["member /", "member /events/42"], ["guest /events/42"]]);
});

// A small app: a home page linking to a record and About, a moved address,
// a page behind a sign-in, one that's gone, and a beacon that tries to save
test("a visitor stopped at sign-in makes Member a journey that needs one; a saved sign-in pictures it, and one that runs out is said", async (t) => {
  const { repo, out } = await fixture(t);
  const url = await appServer(t);
  const was = process.env.VIBEGARDEN_SESSIONS;
  process.env.VIBEGARDEN_SESSIONS = join(out, "..", "sessions");
  t.after(() => { if (was === undefined) delete process.env.VIBEGARDEN_SESSIONS; else process.env.VIBEGARDEN_SESSIONS = was; });
  // A visitor is sent to sign in at /pricing; a member gets in, until the sign-in runs out
  const calls = [], capture = fakeBrowser([]);
  let ranOut = false;
  const takePictures = async (opts) => {
    calls.push(opts.targets.map((t) => `${t.role} ${t.path}`));
    const sent = opts.targets.filter((t) => t.path === "/pricing" && (t.role === "guest" || ranOut));
    for (const t of sent) opts.onPicture({ role: t.role, path: t.path, status: "redirected", landed: "/login", signin: true, at: new Date().toISOString() });
    await capture({ ...opts, targets: opts.targets.filter((t) => !sent.includes(t)) });
  };
  const g = createGarden({ repo, out, appUrl: url, pictures: true, takePictures, throttleMs: 0, sketches: false });
  t.after(() => g.close());
  await g.start();
  assert.deepEqual(g.graph.roles.map((r) => r.name), ["guest"], "no sign-in in the code, and none seen yet");
  await settle(g);
  const page = (role, path) => oldShape(g.graph).nodes.find((n) => n.type === "page" && n.role === role && n.path === path);
  const journey = (name) => g.graph.roles.find((r) => r.name === name);
  assert.equal(page("guest", "/pricing").status, "blocked");
  assert.equal(page("guest", "/pricing").broken, null, "the app as built for a visitor: it stays on the tree");
  assert.equal(journey("member")?.signin, "none", "a visitor was sent to sign in, so someone signs in");
  assert.equal(page("member", "/pricing").status, "source-only");
  assert.equal(journey("member").filling.state, "needs-signin", "and says so, in the same pass: nothing opens its pages");
  assert.deepEqual(calls, [["guest /", "guest /pricing"]], "nothing is opened as Member without a sign-in");

  // The garden's Sign in saved Member's sign-in
  await mkdir(join(out, "..", "sessions", "app"), { recursive: true });
  await writeFile(join(out, "..", "sessions", "app", "member.json"), JSON.stringify({ cookies: [], origins: [] }));
  await g.signedIn();
  for (let i = 0; i < 200 && calls.length < 2; i++) await new Promise((r) => setTimeout(r, 5));
  await settle(g);
  assert.deepEqual(calls[1], ["member /", "member /pricing"]);
  assert.equal(page("member", "/pricing").status, "observed");
  assert.equal(journey("member").signin, "ok");

  // The sign-in ran out: the page it opened before is stopped at sign-in
  ranOut = true;
  assert.equal(g.retakePages([pictureKey("member", "/pricing")]), 1);
  await settle(g);
  assert.equal(journey("member").signin, "out");
  assert.equal(page("member", "/pricing").broken, null, "the journey's trouble: nothing falls");
  assert.equal(JSON.parse(await readFile(join(out, PICTURES_FILE), "utf8")).pages.find((p) => p.role === "member" && p.path === "/pricing").opened, true, "kept for the next start");

  // Signed in again: what was stopped at sign-in is taken again
  ranOut = false;
  await g.signedIn();
  await settle(g);
  assert.deepEqual(calls.at(-1), ["member /pricing"]);
  assert.equal(journey("member").signin, "ok");

  // Another person's sign-in in its place: every page is opened as them, those
  // the first saw too. The same person's again asks for nothing more
  const as = async (sub, exp) => {
    const token = `e30.${Buffer.from(JSON.stringify({ sub, exp })).toString("base64url")}.x`;
    await writeFile(join(out, "..", "sessions", "app", "member.json"), JSON.stringify({ cookies: [], origins: [{ origin: url, localStorage: [{ name: "sb-x-auth-token", value: JSON.stringify({ access_token: token }) }] }] }));
    const n = calls.length;
    await g.signedIn();
    await settle(g);
    return calls.slice(n).flat();
  };
  await as("ana", 1);
  assert.deepEqual((await as("ben", 1)).sort(), ["member /", "member /pricing"]);
  assert.deepEqual(await as("ben", 2), []);

  // Signed out, then another person: nothing the last one saw stands as theirs
  await rm(join(out, "..", "sessions", "app", "member.json"));
  await g.signedIn();
  await settle(g);
  assert.equal(page("member", "/pricing").status, "observed", "what was seen stays while nobody is signed in");
  const n = calls.length, seen = [], stop = g.subscribe((s) => { const p = s.graph?.nodes.find((x) => x.path === "/pricing")?.views.member; if (p && s.graph.roles.find((r) => r.name === "member").signin !== "none") seen.push([calls.length > n, p.status]); });
  assert.deepEqual((await as("cam", 1)).sort(), ["member /", "member /pricing"]);
  stop?.();
  assert.ok(seen.every(([opened, status]) => opened || status !== "observed"), "pending until it is opened as them");
  // The same person again, after a sign-out: their pages are theirs still
  const file = join(out, "..", "sessions", "app", "member.json"), held = await readFile(file, "utf8");
  await rm(file);
  await g.signedIn();
  await writeFile(file, held);
  const m = calls.length;
  await g.signedIn();
  await settle(g);
  assert.deepEqual(calls.slice(m).flat(), []);
  // Another person's saved under the same name by a terminal, which tells
  // the garden nothing: seen on disk
  const last = calls.length;
  await writeFile(file, held.replace(/e30\.[\w-]+\.x/, `e30.${Buffer.from(JSON.stringify({ sub: "dan", exp: 1 })).toString("base64url")}.x`));
  for (let i = 0; i < 60 && calls.length === last; i++) await new Promise((r) => setTimeout(r, 50));
  await settle(g);
  assert.deepEqual(calls.slice(last).flat().sort(), ["member /", "member /pricing"]);

  // Try again: the page alone, taken again
  assert.equal(g.retakePages([pictureKey("member", "/pricing"), "member /nowhere"]), 1);
  await settle(g);
  assert.deepEqual(calls.at(-1), ["member /pricing"]);
});

test("a page taken again on request (Try again, a sign-in) leaves none of its old picture's files behind", async (t) => {
  const { repo, out } = await fixture(t);
  const url = await appServer(t);
  // A stand-in browser naming each picture afresh, as the real one does
  let n = 0;
  const take = async ({ targets, out, onPicture, onProgress }) => {
    await mkdir(join(out, "shots"), { recursive: true });
    onProgress(0, targets.length, "pages");
    for (const [i, t] of targets.entries()) {
      const shot = `shots/live-${t.role}-${n++}-desktop.jpg`;
      await writeFile(join(out, shot), "jpg");
      onPicture({ role: t.role, path: t.path, status: "captured", at: new Date().toISOString(), url: `http://localhost${t.url}`, screenshot: shot, heading: null, summary: "", profiles: { desktop: shot }, outcomes: { desktop: { status: "captured" } }, links: [] });
      onProgress(i + 1, targets.length, "pages");
    }
  };
  const g = createGarden({ repo, out, appUrl: url, pictures: true, takePictures: take, throttleMs: 0 });
  t.after(() => g.close());
  await g.start();
  await settle(g);
  const files = async () => (await readdir(join(out, "shots"))).sort();
  assert.deepEqual(await files(), ["live-guest-0-desktop.jpg", "live-guest-1-desktop.jpg"]);
  assert.equal(g.retakePages([pictureKey("guest", "/pricing")]), 1);
  await settle(g);
  const named = (await readPictures(out)).get(pictureKey("guest", "/pricing")).screenshot;
  assert.equal(named, "shots/live-guest-2-desktop.jpg");
  for (let i = 0; i < 100 && (await files()).length > 2; i++) await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(await files(), ["live-guest-0-desktop.jpg", "live-guest-2-desktop.jpg"], "the picture it replaced went");
});

// This browser's sign-in copied before the garden judged it honestly: judged
// again as the next garden starts, before its pictures are laid on the tree
async function keptCopy(t) {
  const { repo, out } = await fixture(t);
  const url = await appServer(t);
  const was = process.env.VIBEGARDEN_SESSIONS;
  process.env.VIBEGARDEN_SESSIONS = join(out, "..", "sessions");
  t.after(() => { if (was === undefined) delete process.env.VIBEGARDEN_SESSIONS; else process.env.VIBEGARDEN_SESSIONS = was; });
  // A visitor is stopped at /pricing; whatever Member holds, its pages are pictured
  const capture = fakeBrowser([]), calls = [];
  const takePictures = async (opts) => {
    calls.push(opts.targets.map((x) => `${x.role} ${x.path}`));
    const stopped = opts.targets.filter((x) => x.role === "guest" && x.path === "/pricing");
    for (const x of stopped) opts.onPicture({ role: x.role, path: x.path, status: "gate", screen: "a1b2c3d4e5f6", at: new Date().toISOString() });
    await capture({ ...opts, targets: opts.targets.filter((x) => !stopped.includes(x)) });
  };
  const first = createGarden({ repo, out, appUrl: url, pictures: true, takePictures, throttleMs: 0, sketches: false });
  await first.start();
  await settle(first);
  await saveBorrowed(repo, "member", { cookies: [], origins: [{ origin: url, localStorage: [{ name: "cache:list", value: "[1]" }] }] });
  await first.signedIn();
  await settle(first);
  assert.equal(pageIn(first.graph, "member", "/").status, "observed", "pictured with the copy, as before");
  first.close();
  calls.length = 0;
  return { repo, out, url, takePictures, calls };
}

test("a copy of this browser's sign-in that fails when the garden starts again is let go: its pages go back to pending, and the log says why", async (t) => {
  const { repo, out, url, takePictures, calls } = await keptCopy(t);
  const judged = [], log = createSigninLog();
  let judge;
  const verdict = new Promise((done) => { judge = done; });
  const g = createGarden({ repo, out, appUrl: url, pictures: true, takePictures, throttleMs: 0, sketches: false, signinLog: log, judgeBorrowed: (asked) => { judged.push(asked); return verdict; } });
  t.after(() => g.close());
  await g.start();
  const page = (role, path) => pageIn(g.graph, role, path);
  for (let i = 0; i < 400 && !judged.length; i++) await new Promise((r) => setTimeout(r, 5));
  assert.equal(judged.length, 1);
  assert.deepEqual([judged[0].who, judged[0].aim.paths, judged[0].aim.seen], ["member", ["/pricing"], { "/pricing": "a1b2c3d4e5f6" }], "judged by a page a visitor is stopped at, and the screen a visitor was shown there");
  assert.equal(judged[0].file, join(out, "..", "sessions", "app", "member.json"));
  assert.notEqual(page("member", "/")?.status, "observed", "its pictures wait for the answer");
  judge(false);
  await settle(g);
  for (let i = 0; i < 400 && g.graph.roles.find((r) => r.name === "member")?.signin !== "none"; i++) await new Promise((r) => setTimeout(r, 5));
  assert.equal(g.graph.roles.find((r) => r.name === "member").signin, "none", "the journey needs a sign-in again");
  assert.notEqual(page("member", "/")?.status, "observed");
  assert.deepEqual(await savedRoles(repo), [], "the copy is gone");
  assert.ok(!(await readPictures(out)).has(pictureKey("member", "/")), "and what it pictured");
  assert.ok(!calls.flat().some((c) => c.startsWith("member ")), "no page was opened with it");
  assert.deepEqual(log.view().tries.map((x) => [x.who, x.way, x.state, x.outcome, x.why]), [["member", "browser", "no", "forgotten", "it never held a sign-in"]]);
});

test("a copy that still gets in when the garden starts again keeps its pictures; one made in the window isn't judged", async (t) => {
  const { repo, out, url, takePictures } = await keptCopy(t);
  const judged = [];
  const g = createGarden({ repo, out, appUrl: url, pictures: true, takePictures, throttleMs: 0, sketches: false, judgeBorrowed: async (asked) => { judged.push(asked.who); return true; } });
  t.after(() => g.close());
  await g.start();
  await settle(g);
  for (let i = 0; i < 400 && pageIn(g.graph, "member", "/")?.status !== "observed"; i++) await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(judged, ["member"]);
  assert.equal(pageIn(g.graph, "member", "/").status, "observed");
  assert.equal(g.graph.roles.find((r) => r.name === "member").borrowed, true);
  g.close();
  // The person's own, made in the window: left alone
  await rm(join(out, "..", "sessions", "app", "member.borrowed"));
  const again = createGarden({ repo, out, appUrl: url, pictures: true, takePictures, throttleMs: 0, sketches: false, judgeBorrowed: async (asked) => { judged.push(asked.who); return false; } });
  t.after(() => again.close());
  await again.start();
  await settle(again);
  assert.deepEqual(judged, ["member"]);
  assert.equal(pageIn(again.graph, "member", "/").status, "observed");
});

test("a sign-in saved outside the garden (a terminal, a reset) is picked up with no click", async (t) => {
  const { repo, out } = await fixture(t);
  const url = await appServer(t);
  const was = process.env.VIBEGARDEN_SESSIONS;
  process.env.VIBEGARDEN_SESSIONS = join(out, "..", "sessions");
  t.after(() => { if (was === undefined) delete process.env.VIBEGARDEN_SESSIONS; else process.env.VIBEGARDEN_SESSIONS = was; });
  const calls = [], capture = fakeBrowser([]);
  const takePictures = async (opts) => {
    calls.push(opts.targets.map((t) => `${t.role} ${t.path}`));
    const sent = opts.targets.filter((t) => t.path === "/pricing" && t.role === "guest");
    for (const t of sent) opts.onPicture({ role: t.role, path: t.path, status: "redirected", landed: "/login", signin: true, at: new Date().toISOString() });
    await capture({ ...opts, targets: opts.targets.filter((t) => !sent.includes(t)) });
  };
  const g = createGarden({ repo, out, appUrl: url, pictures: true, takePictures, throttleMs: 0, sessionsPollMs: 20, sketches: false });
  t.after(() => g.close());
  await g.start();
  await settle(g);
  const journey = (name) => g.graph.roles.find((r) => r.name === name);
  assert.equal(journey("member")?.signin, "none");

  // vibegarden signin member, in a terminal: nothing tells the garden
  await mkdir(join(out, "..", "sessions", "app"), { recursive: true });
  await writeFile(join(out, "..", "sessions", "app", "member.json"), JSON.stringify({ cookies: [], origins: [] }));
  for (let i = 0; i < 400 && calls.length < 2; i++) await new Promise((r) => setTimeout(r, 5));
  await settle(g);
  assert.deepEqual(calls[1], ["member /", "member /pricing"], "Member's pages are pictured");
  assert.equal(journey("member").signin, "ok");

  // Removed: the journey needs a sign-in again
  await rm(join(out, "..", "sessions", "app", "member.json"));
  for (let i = 0; i < 400 && journey("member")?.signin !== "none"; i++) await new Promise((r) => setTimeout(r, 5));
  assert.equal(journey("member").signin, "none");
});

test("a picture that failed for what may pass is tried again by itself, pending meanwhile, and falls only after its last try", async (t) => {
  const { repo, out } = await fixture(t);
  const url = await appServer(t);
  const calls = [], capture = fakeBrowser([]);
  let downFor = 2;
  const takePictures = async (opts) => {
    calls.push(opts.targets.map((t) => t.path));
    const failing = downFor-- > 0 ? opts.targets.filter((t) => t.path === "/pricing") : [];
    for (const t of failing) opts.onPicture({ role: t.role, path: t.path, status: "failed", reason: "page.goto: net::ERR_CONNECTION_REFUSED", url: new URL(t.url, opts.baseUrl).href, retry: true, at: new Date().toISOString() });
    await capture({ ...opts, targets: opts.targets.filter((t) => !failing.includes(t)) });
  };
  // Long enough that the page is seen pending between tries on a busy machine
  const g = createGarden({ repo, out, appUrl: url, pictures: true, takePictures, throttleMs: 0, pictureRetryMs: 1000 });
  t.after(() => g.close());
  await g.start();
  // The first pass, and no other: the next is a second away. In it the page
  // that didn't load is taken once more straight after the lane
  for (let i = 0; i < 400 && !calls.length; i++) await new Promise((r) => setTimeout(r, 5));
  while (g.picturing) await g.picturing;
  const pricing = () => oldShape(g.graph).nodes.find((n) => n.type === "page" && n.path === "/pricing");
  assert.deepEqual(calls, [["/", "/pricing"], ["/pricing"]]);
  assert.deepEqual(g.graph.roles[0].filling, { state: "done", done: 1, of: 2 }, "only the page that answered is counted as done");
  assert.equal(pricing().status, "source-only");
  assert.equal(pricing().broken, null, "it will be tried again: pending, not on the ground");
  for (let i = 0; i < 1200 && pricing().status !== "observed"; i++) await new Promise((r) => setTimeout(r, 5));
  assert.equal(pricing().status, "observed", "the third try opened it");
  assert.deepEqual(calls, [["/", "/pricing"], ["/pricing"], ["/pricing"]]);
  assert.deepEqual(g.graph.roles[0].filling, { state: "done", done: 1, of: 1 });

  // Always down: it falls after its last try, for the person's Try again
  downFor = Infinity;
  g.retakePages([pictureKey("guest", "/pricing")]);
  for (let i = 0; i < 1200 && !pricing().broken; i++) await new Promise((r) => setTimeout(r, 5));
  assert.equal(pricing().broken?.why, "failed");
  await settle(g);
  assert.equal(calls.length, 6, "tried three times, then left");
});

test("a change to the code gives every failed page one more try", async (t) => {
  const { repo, out } = await fixture(t);
  const url = await appServer(t);
  const calls = [], capture = fakeBrowser([]);
  let broken = true;
  const takePictures = async (opts) => {
    calls.push(opts.targets.map((t) => t.path));
    const failing = broken ? opts.targets.filter((t) => t.path === "/pricing") : [];
    for (const t of failing) opts.onPicture({ role: t.role, path: t.path, status: "failed", reason: "Showed the app's not-found page", at: new Date().toISOString() });
    await capture({ ...opts, targets: opts.targets.filter((t) => !failing.includes(t)) });
  };
  const g = createGarden({ repo, out, appUrl: url, pictures: true, takePictures, throttleMs: 0, pictureDelayMs: 0 });
  t.after(() => g.close());
  await g.start();
  await settle(g);
  const pricing = () => oldShape(g.graph).nodes.find((n) => n.type === "page" && n.path === "/pricing");
  assert.equal(pricing().broken?.why, "failed", "not a failure that passes by itself: on the ground");
  // A fix in a file no page owns
  broken = false;
  await writeFile(join(repo, "src/App.tsx"), `${await readFile(join(repo, "src/App.tsx"), "utf8")}// fixed\n`);
  await g.changed([join(repo, "src/App.tsx")]);
  await settle(g);
  assert.deepEqual(calls.at(-1), ["/pricing"]);
  assert.equal(pricing().status, "observed");
});

test("an app with more pages than one pass takes is pictured whole, pass after pass, with no edit", async (t) => {
  const { repo, out } = await fixture(t);
  const paths = Array.from({ length: 130 }, (_, i) => (i ? `/p${i}` : "/"));
  await writeFile(join(repo, "src/App.tsx"), `import { Routes, Route } from "react-router-dom";\nimport A from "./pages/A";\nexport const App = () => (<Routes>\n${paths.map((p) => `  <Route path="${p}" element={<A />} />`).join("\n")}\n</Routes>);\n`);
  const calls = [];
  const g = createGarden({ repo, out, appUrl: await appServer(t), pictures: true, takePictures: fakeBrowser(calls), throttleMs: 0, pictureDelayMs: 0 });
  t.after(() => g.close());
  await g.start();
  for (let i = 0; i < 200 && oldShape(g.graph).nodes.some((n) => n.type === "page" && n.status !== "observed"); i++) await new Promise((r) => setTimeout(r, 20));
  assert.equal(oldShape(g.graph).nodes.filter((n) => n.type === "page" && n.status === "observed").length, 130);
  assert.deepEqual(calls.map((c) => c.length), [60, 60, 10], "60 a pass, each taking pages no pass took before");
});

// An app that writes a file in its own folder each time a page is asked for
// (a SQLite database, a log), with one page that fails: each retake writes
// the file, and the write must not retake the page again
async function writingApp(t, { ignored, expected, lateMs = 0 }) {
  const { repo, out } = await fixture(t);
  if (ignored) {
    await writeFile(join(repo, ".gitignore"), "data/\n");
    execFileSync("git", ["-C", repo, "init", "-q"]);
  }
  await mkdir(join(repo, "data"), { recursive: true });
  const url = await appServer(t), capture = fakeBrowser([]);
  let tries = 0, g;
  const takePictures = async (opts) => {
    const failing = opts.targets.filter((t) => t.path === "/pricing");
    for (const t of failing) {
      tries++;
      await writeFile(join(repo, "data/dev.db"), `row ${tries}\n`, { flag: "a" });
      g.changed([join(repo, "data/dev.db")]);
      opts.onPicture({ role: t.role, path: t.path, status: "failed", reason: "Showed the app's not-found page", at: new Date().toISOString() });
    }
    await capture({ ...opts, targets: opts.targets.filter((t) => !failing.includes(t)) });
    if (failing.length) await new Promise((r) => setTimeout(r, lateMs));
  };
  g = createGarden({ repo, out, appUrl: url, pictures: true, takePictures, throttleMs: 0, pictureDelayMs: 0 });
  t.after(() => g.close());
  await g.start();
  await settle(g);
  const before = tries;
  // One edit to code no page owns: every failed page gets a try
  await writeFile(join(repo, "src/App.tsx"), `${await readFile(join(repo, "src/App.tsx"), "utf8")}// edited\n`);
  await g.changed([join(repo, "src/App.tsx")]);
  // Until the tries expected have come, however slowly a busy machine
  // takes them, then until no page has been retaken for over a second, so
  // one too many is seen too
  for (const until = Date.now() + 20000; tries - before < expected && Date.now() < until;) await new Promise((r) => setTimeout(r, 50));
  for (let last = -1, quiet = 0, until = Date.now() + 10000; quiet < 3 && Date.now() < until;) {
    await new Promise((r) => setTimeout(r, 400));
    [quiet, last] = tries === last ? [quiet + 1, last] : [0, tries];
  }
  return tries - before;
}

test("a file git ignores that the app writes as it serves is no change: a failing page isn't retaken for it", async (t) => {
  assert.equal(await writingApp(t, { ignored: true, expected: 1 }), 1, "the edit's one try, and none for the writes");
});

test("a failing page is retaken for a change elsewhere at most three times while it fails the same way", async (t) => {
  assert.equal(await writingApp(t, { ignored: false, expected: 3 }), 3);
});

test("two changes seen by one retake count as one", async (t) => {
  // The write is heard while its pass still runs, so the edit comes before the retake
  assert.equal(await writingApp(t, { ignored: false, expected: 3, lateMs: 300 }), 3);
});

test("in a real browser: a copy that is due waits a moment for the person's page to hand over a renewed one, and one never renewed ran out", { timeout: 90000 }, async (t) => {
  const html = (body) => `<!doctype html><html><head><title>t</title></head><body>${body}</body></html>`;
  const server = createServer((req, res) => { res.writeHead(200, { "content-type": "text/html" }); res.end(html("<h1>Your account</h1><p>Signed in.</p>")); });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const out = await mkdtemp(join(tmpdir(), "vibegarden-pictures-out-"));
  t.after(() => rm(out, { recursive: true, force: true }));
  const file = join(out, "member.json");
  const copy = (secs, token) => writeFile(file, JSON.stringify({ cookies: [], origins: [{ origin: baseUrl, localStorage: [{ name: "sb-a-auth-token", value: JSON.stringify({ access_token: token, refresh_token: "", expires_at: Math.floor(Date.now() / 1000) + secs }) }] }] }));
  const take = () => takePictures({ baseUrl, targets: [{ role: "member", path: "/account", url: "/account" }], out, routes: [{ path: "/account" }], sessions: { member: file }, borrowed: ["member"] });
  // Due (within 90 s of its end): the person's page renews just after, and
  // the newer copy is what the pages are taken with
  await copy(60, "t1");
  const handed = setTimeout(() => copy(3600, "t2"), 1500);
  t.after(() => clearTimeout(handed));
  const started = Date.now();
  const got = await take();
  assert.deepEqual(got.map((e) => [e.status, !!e.expired]), [["captured", false]]);
  assert.ok(Date.now() - started < 20000, "taken once the newer one came");
  // Never renewed and past its end: no wait, and it ran out
  await copy(-5, "t3");
  const late = await take();
  assert.deepEqual(late.map((e) => [e.status, !!e.expired]), [["captured", true]]);
});

test("in a real browser: a copy that falls due while its page is taken waits for the person's renewal, and the page stays the user's (F7)", { timeout: 90000 }, async (t) => {
  const html = (body) => `<!doctype html><html><head><title>t</title></head><body>${body}</body></html>`;
  // A slow page: the copy falls due while it loads
  const server = createServer((req, res) => { setTimeout(() => { res.writeHead(200, { "content-type": "text/html" }); res.end(html("<h1>Your account</h1><p>Signed in.</p>")); }, 2500); });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const out = await mkdtemp(join(tmpdir(), "vibegarden-pictures-out-"));
  t.after(() => rm(out, { recursive: true, force: true }));
  const file = join(out, "member.json");
  const copy = (secs, token) => writeFile(file, JSON.stringify({ cookies: [], origins: [{ origin: baseUrl, localStorage: [{ name: "sb-a-auth-token", value: JSON.stringify({ access_token: token, refresh_token: "", expires_at: Math.floor(Date.now() / 1000) + secs }) }] }] }));
  // Due in a second; the person's page hands a renewed one over a few
  // seconds later, once the page was taken
  await copy(92, "t1");
  const handed = setTimeout(() => copy(3600, "t2"), 5000);
  t.after(() => clearTimeout(handed));
  const started = Date.now();
  const got = await takePictures({ baseUrl, targets: [{ role: "member", path: "/account", url: "/account" }], out, routes: [{ path: "/account" }], sessions: { member: file }, borrowed: ["member"] });
  assert.deepEqual(got.map((e) => [e.status, !!e.expired]), [["captured", false]]);
  assert.ok(Date.now() - started < 25000, "kept once the newer one came");
});

test("in a real browser: a page that sends the browser to a sign-in form says so", { timeout: 60000 }, async (t) => {
  const html = (body) => `<!doctype html><html><head><title>t</title></head><body>${body}</body></html>`;
  const server = createServer((req, res) => {
    if (req.url === "/profile") { res.writeHead(302, { location: "/login" }); res.end(); return; }
    res.writeHead(200, { "content-type": "text/html" });
    res.end(req.url === "/login" ? html('<h1>Sign in</h1><input type="email"><input type="password">') : html("<h1>Home</h1>"));
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  const out = await mkdtemp(join(tmpdir(), "vibegarden-pictures-out-"));
  t.after(() => rm(out, { recursive: true, force: true }));
  const got = await takePictures({ baseUrl: `http://127.0.0.1:${server.address().port}`, targets: [{ role: "guest", path: "/profile", url: "/profile" }], out, routes: [{ path: "/profile" }, { path: "/login" }] });
  assert.deepEqual(got.map((e) => [e.status, e.landed, e.signin]), [["redirected", "/login", true]]);
});

test("in a real browser: a visitor shown only a spinner under the app's bar has seen no page, and one with words or a picture of its own has", { timeout: 60000 }, async (t) => {
  const html = (body) => `<!doctype html><html><head><title>t</title><style>@keyframes s{to{transform:rotate(1turn)}}.spin{animation:s 1s linear infinite}</style></head><body><header><a href="/">Shop</a> <a href="/login">Sign in</a></header>${body}</body></html>`;
  const ring = '<svg class="spin" width="40" height="40" viewBox="0 0 40 40"><circle cx="20" cy="20" r="16" stroke="red" fill="none"/></svg>';
  const pages = { "/profile": `<main>${ring}</main>`, "/orders": `<main><h1>Orders</h1>${ring}</main>`, "/gallery": '<main><img src="data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%22600%22 height=%22400%22/%3E" width="600" height="400"></main>' };
  const server = createServer((req, res) => { res.writeHead(200, { "content-type": "text/html" }); res.end(html(pages[req.url] ?? "<main><h1>Home</h1></main>")); });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  const out = await mkdtemp(join(tmpdir(), "vibegarden-pictures-out-"));
  t.after(() => rm(out, { recursive: true, force: true }));
  const paths = Object.keys(pages);
  const got = await takePictures({ baseUrl: `http://127.0.0.1:${server.address().port}`, targets: paths.map((path) => ({ role: "guest", path, url: path })), out, routes: paths.map((path) => ({ path })) });
  assert.deepEqual(Object.fromEntries(got.map((e) => [e.path, [e.status, !!e.waiting]])), { "/profile": ["captured", true], "/orders": ["captured", false], "/gallery": ["captured", false] });
});

test("in a real browser: a page that checks its session after it rendered and sends a visitor to sign in is not pictured", { timeout: 60000 }, async (t) => {
  const html = (body) => `<!doctype html><html><head><title>t</title></head><body>${body}</body></html>`;
  const signIn = '<h1>Sign in</h1><input type="email"><input type="password">';
  const server = createServer((req, res) => {
    res.writeHead(200, { "content-type": "text/html" });
    const page = {
      // Rendered, then sent away 400 ms later: a full load and a history move
      "/friends": html(`<h1>Friends</h1><script>setTimeout(() => location.assign("/login"), 400)</script>`),
      "/games": html(`<h1>Games</h1><script>setTimeout(() => { history.replaceState(null, "", "/login"); document.body.innerHTML = ${JSON.stringify(signIn)}; }, 400)</script>`),
      "/login": html(signIn),
    }[req.url];
    res.end(page ?? html("<h1>Home</h1>"));
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  const out = await mkdtemp(join(tmpdir(), "vibegarden-pictures-out-"));
  t.after(() => rm(out, { recursive: true, force: true }));
  const targets = ["/friends", "/games", "/"].map((path) => ({ role: "guest", path, url: path }));
  const got = await takePictures({ baseUrl: `http://127.0.0.1:${server.address().port}`, targets, out, routes: [{ path: "/" }, { path: "/friends" }, { path: "/games" }, { path: "/login" }] });
  const by = Object.fromEntries(got.map((e) => [e.path, e]));
  assert.deepEqual([by["/friends"].status, by["/friends"].landed, by["/friends"].signin], ["redirected", "/login", true]);
  assert.deepEqual([by["/games"].status, by["/games"].landed, by["/games"].signin], ["redirected", "/login", true]);
  assert.equal(by["/"].status, "captured", "a page that stays is pictured");
  assert.deepEqual((await readdir(join(out, "shots"))).filter((f) => f.endsWith(".jpg")).length, 1, "no picture kept of a page that left");
});

test("in a real browser: a page of a few fixed words asking to log in stops a visitor and a signed-in user alike, and each keeps the screen it was shown", { timeout: 60000 }, async (t) => {
  const html = (body) => `<!doctype html><html><head><title>t</title></head><body>${body}</body></html>`;
  // No password field and no provider's button: words alone
  const server = createServer((req, res) => {
    res.writeHead(200, { "content-type": "text/html" });
    res.end(req.url === "/locked" ? html('<h1>Not here</h1><p>Please log in with the right account to see this page.</p><a href="/">Back to Home</a>') : html("<h1>Home</h1>"));
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  const out = await mkdtemp(join(tmpdir(), "vibegarden-pictures-out-"));
  t.after(() => rm(out, { recursive: true, force: true }));
  const targets = ["guest", "member"].map((role) => ({ role, path: "/locked", url: "/locked" }));
  const got = await takePictures({ baseUrl: `http://127.0.0.1:${server.address().port}`, targets, out, routes: [{ path: "/" }, { path: "/locked" }] });
  const by = Object.fromEntries(got.map((e) => [e.role, e]));
  assert.deepEqual([by.guest.status, by.member.status], ["gate", "gate"], "the signed-in user's picture is no more opened than the visitor's");
  assert.match(by.guest.screen, /^[0-9a-f]{12}$/, "the screen a visitor was shown is kept");
  assert.equal(by.member.screen, by.guest.screen);
  assert.deepEqual((await readdir(join(out, "shots")).catch(() => [])).filter((f) => f.endsWith(".jpg")), [], "no picture kept of either");
});

function smallApp(t) {
  const posts = [];
  const html = (body) => `<!doctype html><html><head><title>t</title></head><body>${body}</body></html>`;
  const server = createServer((req, res) => {
    if (req.method !== "GET") { posts.push(`${req.method} ${req.url}`); res.end("{}"); return; }
    const page = {
      "/": html('<h1>Home</h1><a href="/items/7">Item</a> <a href="/about">About</a>'),
      "/about": html('<h1>About us</h1><script>fetch("/api/visits", { method: "POST" })</script>'),
      "/items/7": html("<h1>Item seven</h1>"),
      "/admin": html("<h1>Welcome back</h1><button>Continue with Google</button>"),
    }[req.url];
    if (req.url === "/old") { res.writeHead(302, { location: "/about" }); res.end(); return; }
    if (!page) { res.writeHead(404, { "content-type": "text/html" }); res.end(html("<h1>Not found</h1>")); return; }
    res.writeHead(200, { "content-type": "text/html" });
    res.end(page);
  });
  t.after(() => server.close());
  return new Promise((done) => server.listen(0, "127.0.0.1", () => done({ url: `http://127.0.0.1:${server.address().port}`, posts })));
}

// A small app whose pages answer slowly, counting how many are asked for at once
async function slowApp(t, slow = {}) {
  const html = (body) => `<!doctype html><html><head><title>t</title></head><body>${body}</body></html>`;
  const seen = { now: 0, most: 0 };
  const server = createServer((req, res) => {
    const send = (body) => { res.writeHead(200, { "content-type": "text/html" }); res.end(html(body)); };
    const wait = slow[req.url];
    if (wait == null && req.url !== "/") { res.writeHead(404, { "content-type": "text/html" }); res.end(html("<h1>Not found</h1>")); return; }
    seen.most = Math.max(seen.most, ++seen.now);
    setTimeout(() => { seen.now--; send(`<h1>${req.url}</h1>`); }, wait ?? 0);
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  const out = await mkdtemp(join(tmpdir(), "vibegarden-pictures-out-"));
  t.after(() => rm(out, { recursive: true, force: true }));
  return { url: `http://127.0.0.1:${server.address().port}`, out, seen };
}

test("in a real browser: the journeys are pictured side by side, each in its own context", { timeout: 120000 }, async (t) => {
  // Slow enough to outlast the not-found looks and Member's pages, which
  // share the pass's tabs with it, on a busy machine
  const { url, out } = await slowApp(t, { "/slow": 6000, "/fast": 0 });
  const targets = [{ role: "guest", path: "/slow", url: "/slow" }, { role: "member", path: "/", url: "/" }, { role: "member", path: "/fast", url: "/fast" }];
  const got = [], taking = [], progress = [];
  await takePictures({
    baseUrl: url, targets, out, routes: [{ path: "/" }, { path: "/slow" }, { path: "/fast" }],
    onPicture: (e) => got.push(`${e.role} ${e.path} ${e.status}`), onTaking: ({ role, path }) => taking.push(`${role} ${path}`), onProgress: (...p) => progress.push(p.join(" ")),
  });
  assert.deepEqual(got.slice(0, 2).sort(), ["member / captured", "member /fast captured"], "Member's tree grows while Visitor's slow page is still loading");
  assert.equal(got[2], "guest /slow captured");
  assert.deepEqual(taking.slice(0, 3).sort(), ["guest /slow", "member /", "member /fast"], "both journeys, and both of Member's pages, start at once");
  assert.ok(taking.includes("member null") && taking.includes("guest null"), "each tab says when it is done");
  assert.deepEqual(progress, ["0 3 pages", "1 3 pages", "2 3 pages", "3 3 pages"], "one count across the journeys");
});

test("in a real browser: a journey's branches are pictured at once, never more pages than the pass allows", { timeout: 120000 }, async (t) => {
  const slow = { "/a": 800, "/b": 800, "/c": 800, "/d": 800, "/e": 800, "/f": 800 };
  const paths = Object.keys(slow);
  const targets = paths.map((path) => ({ role: "guest", path, url: path }));
  const routes = paths.map((path) => ({ path }));
  const wide = await slowApp(t, slow);
  const got = await takePictures({ baseUrl: wide.url, targets, out: wide.out, routes, pagesAtOnce: 3 });
  assert.deepEqual(got.map((e) => e.status), paths.map(() => "captured"));
  assert.equal(wide.seen.most, 3, "three pages asked for at once, and no more");
  const narrow = await slowApp(t, slow);
  await takePictures({ baseUrl: narrow.url, targets: targets.slice(0, 3), out: narrow.out, routes, pagesAtOnce: 1 });
  assert.equal(narrow.seen.most, 1, "one at a time when the pass allows one");
});

test("in a real browser: each page at desktop size, a pattern page by a link, and nothing counted that wasn't seen", { timeout: 120000 }, async (t) => {
  const { url, posts } = await smallApp(t);
  const out = await mkdtemp(join(tmpdir(), "vibegarden-pictures-out-"));
  t.after(() => rm(out, { recursive: true, force: true }));
  const paths = ["/", "/about", "/items/:id", "/old", "/admin", "/gone"];
  const targets = paths.map((path) => ({ role: "guest", path, url: path.includes(":") ? null : path }));
  const got = [], progress = [];
  await takePictures({ baseUrl: url, targets, out, routes: paths.map((path) => ({ path })), onPicture: (e) => got.push(structuredClone(e)), onProgress: (...p) => progress.push(p.join(" ")) });
  // The pattern page joins the count once Home's link gives it an address;
  // the pages are pictured side by side, so the count moves in any order
  assert.equal(progress[0], "0 5 pages");
  assert.equal(progress.at(-1), "6 6 pages", "one pass, at desktop: tablet and phone are the live frame's");
  assert.deepEqual(progress.slice(1).map((p) => Number(p.split(" ")[0])), [1, 2, 3, 4, 5, 6]);
  const last = new Map(got.map((e) => [e.path, e]));
  assert.deepEqual(paths.map((p) => last.get(p)?.status), ["captured", "captured", "captured", "redirected", "gate", "failed"]);
  assert.equal(last.get("/items/:id").url, `${url}/items/7`);
  assert.equal(last.get("/about").heading, "About us");
  assert.equal(last.get("/old").landed, "/about");
  assert.equal(last.get("/old").signin, undefined, "sent to a page with no password field");
  assert.equal(last.get("/gone").reason, "Answered HTTP 404");
  assert.deepEqual(last.get("/").links, ["/about", "/items/:id"], "each picture keeps the routes its page links to");
  assert.deepEqual(last.get("/about").links, []);
  for (const p of ["/", "/about", "/items/:id"]) {
    const e = last.get(p);
    assert.deepEqual(Object.keys(e.profiles), ["desktop"], p);
    for (const shot of Object.values(e.profiles)) {
      assert.match(shot, /^shots\/live-guest-.*\.jpg$/, "a JPEG");
      const bytes = await readFile(join(out, shot));
      assert.deepEqual([...bytes.subarray(0, 3)], [0xff, 0xd8, 0xff], `${shot} is a JPEG inside too`);
    }
    // Its parts are a file beside it, never inside the entry
    assert.equal(e.elements, undefined, p);
    assert.equal(e.parts.desktop, e.screenshot.replace(/\.jpg$/, ".parts.json"), p);
    assert.ok(Array.isArray(JSON.parse(await readFile(join(out, e.parts.desktop), "utf8")).items), p);
  }
  assert.equal(got.length, paths.length, "each page once");
  assert.deepEqual(posts, [], "the writes guard dropped the beacon");
  const read = await readPictures(out);
  assert.equal(read.size, 0, "nothing kept until the garden writes it");
});

// An app that answers every address with 200 and draws what it has for one
// it doesn't know itself, as a single-page app does
async function everyAddressApp(t, pages, unknown) {
  const html = (body) => `<!doctype html><html><head><title>t</title></head><body>${body}</body></html>`;
  const server = createServer((req, res) => { res.writeHead(200, { "content-type": "text/html" }); res.end(html(pages[req.url] ?? unknown)); });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  const out = await mkdtemp(join(tmpdir(), "vibegarden-pictures-out-"));
  t.after(() => rm(out, { recursive: true, force: true }));
  return { url: `http://127.0.0.1:${server.address().port}`, out };
}

test("in a real browser: a not-found screen in another language names no page after it, and a real page keeps its own heading", { timeout: 120000 }, async (t) => {
  const { url, out } = await everyAddressApp(t, { "/": '<h1>Beranda</h1><a href="/harga">Harga</a>', "/harga": "<h1>Daftar harga</h1><p>Tiga paket.</p>" }, "<h1>Halaman tidak ditemukan</h1><p>Kembali ke beranda.</p>");
  const paths = ["/", "/harga", "/hilang"];
  const got = await takePictures({ baseUrl: url, targets: paths.map((path) => ({ role: "guest", path, url: path })), out, routes: paths.map((path) => ({ path })) });
  const by = Object.fromEntries(got.map((e) => [e.path, e]));
  // No English words say it is a not-found screen, so the page still counts
  // as opened: only its name is held back
  assert.deepEqual(paths.map((p) => by[p].status), ["captured", "captured", "captured"]);
  assert.deepEqual([by["/harga"].heading, by["/harga"].anywhere], ["Daftar harga", undefined]);
  assert.deepEqual([by["/hilang"].heading, by["/hilang"].anywhere], ["Halaman tidak ditemukan", true], "kept as seen, and marked as what any unknown address shows");
  const g = applyPictures(graphOf(...paths.map((path) => pageNode(path))), new Map(got.map((e) => [pictureKey(e.role, e.path), e])));
  const heading = Object.fromEntries(oldShape(g).nodes.map((n) => [n.path, [n.label, n.heading]]));
  assert.deepEqual(heading, { "/": ["/", "Beranda"], "/harga": ["/harga", "Daftar harga"], "/hilang": ["/hilang", undefined] }, "every page keeps its name, and the one that showed the not-found screen has no heading of it");
});

test("in a real browser: an app that answers unknown addresses with its home page fails none of its pages", { timeout: 120000 }, async (t) => {
  const home = '<h1>Acme</h1><a href="/about">About</a>';
  const { url, out } = await everyAddressApp(t, { "/": home, "/about": "<h1>About us</h1>" }, home);
  const paths = ["/", "/about", "/start"];
  const got = await takePictures({ baseUrl: url, targets: paths.map((path) => ({ role: "guest", path, url: path })), out, routes: paths.map((path) => ({ path })) });
  const by = Object.fromEntries(got.map((e) => [e.path, e]));
  assert.deepEqual(paths.map((p) => [by[p].status, by[p].reason]), [["captured", undefined], ["captured", undefined], ["captured", undefined]], "the home page for an unknown address is no not-found screen");
  assert.deepEqual([by["/about"].heading, by["/about"].anywhere], ["About us", undefined]);
  assert.equal(by["/start"].anywhere, true, "a page that shows what unknown addresses show isn't named after it");
  const g = applyPictures(graphOf(...paths.map((path) => pageNode(path))), new Map(got.map((e) => [pictureKey(e.role, e.path), e])));
  assert.deepEqual(oldShape(g).nodes.map((n) => [n.path, n.status, n.label, n.heading]), [["/", "observed", "/", undefined], ["/about", "observed", "/about", "About us"], ["/start", "observed", "/start", undefined]]);
});

test("in a real browser: a browser handed to the pass is used and left open, with none of the pass's contexts", { timeout: 120000 }, async (t) => {
  const { url, out } = await slowApp(t, { "/a": 0, "/b": 0 });
  const browser = await launchBrowser({ installs: false });
  t.after(() => browser.close().catch(() => {}));
  let launched = 0;
  const targets = [{ role: "guest", path: "/a", url: "/a" }, { role: "member", path: "/b", url: "/b" }];
  const got = await takePictures({ baseUrl: url, targets, out, routes: [{ path: "/a" }, { path: "/b" }], browser, launch: () => { launched++; return launchBrowser({ installs: false }); } });
  assert.deepEqual(got.map((e) => `${e.role} ${e.path} ${e.status}`).sort(), ["guest /a captured", "member /b captured"]);
  assert.equal(launched, 0, "no browser of its own");
  assert.equal(browser.isConnected(), true, "left open for its owner");
  assert.equal(browser.contexts().length, 0, "each journey's context is closed");
  // And again in the same browser
  const again = await takePictures({ baseUrl: url, targets: targets.slice(0, 1), out, routes: [{ path: "/a" }], browser });
  assert.deepEqual(again.map((e) => e.status), ["captured"]);
  assert.equal(browser.contexts().length, 0);
});

test("in a real browser: a pass stopped by its signal takes no new page, closes its contexts and resolves with what it had", { timeout: 120000 }, async (t) => {
  const { url, out, seen } = await slowApp(t, { "/a": 0, "/b": 20000, "/c": 20000, "/d": 0 });
  const browser = await launchBrowser({ installs: false });
  t.after(() => browser.close().catch(() => {}));
  const stop = new AbortController(), pictured = [];
  const paths = ["/a", "/b", "/c", "/d"];
  const targets = [...paths.map((path) => ({ role: "guest", path, url: path })), { role: "member", path: "/c", url: "/c" }];
  let stoppedAt = 0;
  const got = await takePictures({
    baseUrl: url, targets, out, routes: paths.map((path) => ({ path })), browser, signal: stop.signal, pagesAtOnce: 3,
    // Stopped while /b and /c are still loading, with /d never begun
    onPicture: (e) => { pictured.push(`${e.role} ${e.path} ${e.status}`); stoppedAt = Date.now(); setTimeout(() => stop.abort(), 300); },
  });
  assert.ok(Date.now() - stoppedAt < 12000, "it ends without waiting for the pages still loading");
  assert.deepEqual(got.map((e) => `${e.role} ${e.path} ${e.status}`), ["guest /a captured"], "what it had, and nothing said of a page it was stopped under");
  assert.deepEqual(pictured, ["guest /a captured"]);
  assert.equal(browser.isConnected(), true);
  assert.equal(browser.contexts().length, 0, "no context left");
  assert.deepEqual((await readdir(join(out, "shots"))).filter((f) => f.endsWith(".jpg")).length, 1);
  const asked = seen.most;
  // A signal already aborted: nothing is opened at all
  assert.deepEqual(await takePictures({ baseUrl: url, targets, out, browser, signal: stop.signal, launch: () => { throw new Error("no browser is launched"); } }), []);
  assert.equal(seen.most, asked);
  assert.equal(browser.contexts().length, 0);
});

test("the stage text: every journey's pages, or one user's", () => {
  assert.equal(PICTURES_STAGE(3, 8), "Taking pictures of the pages… 3 of 8");
  assert.equal(PICTURES_STAGE(3, 13, "Member"), "Taking pictures of Member’s pages… 3 of 13");
  assert.equal(PICTURES_STAGE(0, 2, null), "Taking pictures of the pages… 0 of 2");
});

test("a save to a host in settings.writeHosts is never sent while a picture is taken; a read through POST is", { timeout: 120000 }, async (t) => {
  // *.localhost reaches this server without DNS but isn't a local address to
  // the guard, so it stands in for a hosted backend such as Supabase
  const log = [];
  const server = createServer((req, res) => {
    const host = req.headers.host.split(":")[0], path = new URL(req.url, "http://x").pathname;
    if (req.method !== "GET") { log.push(`${req.method} ${host} ${path}`); res.writeHead(200, { "access-control-allow-origin": "*" }); res.end("{}"); return; }
    if (path !== "/") { res.writeHead(404, { "content-type": "text/html" }); res.end("<h1>Not found</h1>"); return; }
    res.setHeader("content-type", "text/html");
    res.end(`<!doctype html><title>Hosted</title><h1>Hosted</h1><script>
      const send = (host, path) => fetch("http://" + host + ":" + location.port + path, { method: "POST", mode: "no-cors", body: "{}" }).catch(() => {});
      send("api.localhost", "/rest/v1/views"); send("api.localhost", "/auth/v1/token"); send("other.localhost", "/rest/v1/notes");
    </script>`);
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  const out = await mkdtemp(join(tmpdir(), "vibegarden-pictures-hosted-"));
  t.after(() => rm(out, { recursive: true, force: true }));
  const got = await takePictures({ baseUrl: `http://127.0.0.1:${server.address().port}`, targets: [{ role: "guest", path: "/", url: "/" }], out, settings: { writeHosts: ["API.localhost"], reads: ["POST /auth/v1/token"] } });
  assert.equal(got[0].status, "captured");
  assert.ok(!log.includes("POST api.localhost /rest/v1/views"), `the listed host's save was dropped at every size (${log.join(", ")})`);
  assert.ok(log.includes("POST api.localhost /auth/v1/token"), "a request named in settings.reads goes through");
  assert.ok(log.includes("POST other.localhost /rest/v1/notes"), "a host the guard doesn't cover isn't stopped");
});

test("the app's own Supabase is guarded with no setting: a save to it is never sent, a renewal still is, another host isn't stopped", { timeout: 120000 }, async (t) => {
  const log = [];
  const server = createServer((req, res) => {
    const host = req.headers.host.split(":")[0], url = new URL(req.url, "http://x");
    if (req.method !== "GET") { log.push(`${req.method} ${host} ${url.pathname}${url.search}`); res.writeHead(200, { "access-control-allow-origin": "*" }); res.end("{}"); return; }
    if (url.pathname !== "/") { res.writeHead(404, { "content-type": "text/html" }); res.end("<h1>Not found</h1>"); return; }
    res.setHeader("content-type", "text/html");
    res.end(`<!doctype html><title>Own</title><h1>Own</h1><script>
      const send = (host, path) => fetch("http://" + host + ":" + location.port + path, { method: "POST", mode: "no-cors", body: "{}" }).catch(() => {});
      send("db.localhost", "/rest/v1/visits"); send("db.localhost", "/functions/v1/count"); send("db.localhost", "/auth/v1/token?grant_type=refresh_token"); send("other.localhost", "/rest/v1/notes");
    </script>`);
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  const out = await mkdtemp(join(tmpdir(), "vibegarden-pictures-own-"));
  t.after(() => rm(out, { recursive: true, force: true }));
  const got = await takePictures({ baseUrl: `http://127.0.0.1:${server.address().port}`, targets: [{ role: "guest", path: "/", url: "/" }], out, settings: { ownHosts: ["db.localhost"] } });
  assert.equal(got[0].status, "captured");
  assert.ok(!log.some((l) => /db\.localhost \/(?:rest|functions)/.test(l)), `its saves were dropped (${log.join(", ")})`);
  assert.ok(log.includes("POST db.localhost /auth/v1/token?grant_type=refresh_token"), "a renewal goes through, as before: a copy's is dropped by dropRenewals");
  assert.ok(log.includes("POST other.localhost /rest/v1/notes"), "a host the guard doesn't cover isn't stopped");
});

test("in a real browser: a page is pictured once it is quiet, waiting for what it still loads but not for a connection it keeps open", { timeout: 120000 }, async (t) => {
  const html = (body) => `<!doctype html><html><head><title>t</title></head><body>${body}</body></html>`;
  const streams = new Set();
  const server = createServer((req, res) => {
    // Kept open: an event stream, by EventSource and by fetch
    if (req.url === "/live" || req.url === "/answer") { res.writeHead(200, { "content-type": "text/event-stream" }); res.write("data: hi\n\n"); streams.add(res); return; }
    if (req.url === "/api/slow") { setTimeout(() => { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ text: "Loaded late" })); }, 700); return; }
    res.writeHead(200, { "content-type": "text/html" });
    if (req.url === "/streaming") res.end(html('<h1>Streaming</h1><script>new EventSource("/live"); fetch("/answer").then((r) => r.body.getReader().read());</script>'));
    else if (req.url === "/slow") res.end(html('<h1>Slow</h1><p id="p">Loading</p><script>fetch("/api/slow").then((r) => r.json()).then((d) => { document.getElementById("p").textContent = d.text; });</script>'));
    else res.end(html("<h1>Home</h1>"));
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => { for (const s of streams) s.destroy(); server.close(); });
  const out = await mkdtemp(join(tmpdir(), "vibegarden-pictures-quiet-"));
  t.after(() => rm(out, { recursive: true, force: true }));
  const took = {}, began = {};
  const got = await takePictures({
    baseUrl: `http://127.0.0.1:${server.address().port}`, out, routes: [{ path: "/slow" }, { path: "/plain" }, { path: "/streaming" }], pagesAtOnce: 1,
    targets: ["/slow", "/plain", "/streaming"].map((path) => ({ role: "guest", path, url: path })),
    onTaking: ({ path }) => { if (path) began[path] = Date.now(); }, onPicture: (e) => { took[e.path] = Date.now() - began[e.path]; },
  });
  const by = Object.fromEntries(got.map((e) => [e.path, e]));
  assert.equal(by["/streaming"].status, "captured");
  // Against a page with none of them, since a busy computer is slow at both
  assert.ok(took["/streaming"] < took["/plain"] + 1000, `the open connections don't hold the picture to the 2 s limit (${took["/streaming"]} ms, ${took["/plain"]} without them)`);
  assert.match(by["/slow"].summary, /Loaded late/, "a request still loading is waited for");
});

test("parts kept inside an older pictures.json move to files of their own, and a saved file reads them back in", async (t) => {
  const out = await mkdtemp(join(tmpdir(), "vibegarden-pictures-parts-"));
  t.after(() => rm(out, { recursive: true, force: true }));
  await mkdir(join(out, "shots"));
  const map = { viewport: [1280, 800], items: [{ box: [0, 0, 10, 10], kind: "Button", name: "Go" }] };
  await writeFile(join(out, "shots/live-guest-1-a-desktop.png"), "png");
  await writeFile(join(out, "shots/old-home.png"), "png");
  await writeFile(join(out, PICTURES_FILE), JSON.stringify({ version: 1, pages: [
    captured("/", { screenshot: "shots/live-guest-1-a-desktop.png", profiles: { desktop: "shots/live-guest-1-a-desktop.png" }, elements: { desktop: map } }),
    captured("/old", { screenshot: "shots/old-home.png", profiles: { desktop: "shots/old-home.png" }, elements: { desktop: map } }),
  ].map((p) => ({ role: "guest", ...p })) }));
  const read = await readPictures(out);
  const home = read.get(pictureKey("guest", "/"));
  assert.equal(home.elements, undefined, "out of the entry");
  assert.deepEqual(home.parts, { desktop: "shots/live-guest-1-a-desktop.parts.json" });
  assert.deepEqual(JSON.parse(await readFile(join(out, home.parts.desktop), "utf8")), map);
  assert.deepEqual(read.get(pictureKey("guest", "/old")).elements, { desktop: map }, "a picture that isn't the garden's own keeps its parts inside");

  // The live graph names the file; a saved one carries the parts, in a copy
  const graph = applyPictures(graphOf(pageNode("/"), pageNode("/old")), read);
  const ev = (g, path) => oldShape(g).nodes.find((n) => n.path === path).evidence.find((e) => e.kind === "browser");
  assert.deepEqual([ev(graph, "/").parts, ev(graph, "/").elements], [{ desktop: "shots/live-guest-1-a-desktop.parts.json" }, undefined]);
  const saved = await withParts(graph, out);
  assert.deepEqual([ev(saved, "/").parts, ev(saved, "/").elements], [undefined, { desktop: map }]);
  assert.deepEqual(ev(saved, "/old").elements, { desktop: map });
  assert.equal(ev(graph, "/").elements, undefined, "the live graph is left as it was");

  // A picture taken again takes its parts file with it
  await dropShots(out, home, { ...home, screenshot: "shots/live-guest-1-b-desktop.jpg", profiles: { desktop: "shots/live-guest-1-b-desktop.jpg" }, parts: {} });
  await assert.rejects(stat(join(out, "shots/live-guest-1-a-desktop.parts.json")));
  await assert.rejects(stat(join(out, "shots/live-guest-1-a-desktop.png")));
});

test("addresses guessed from the code: tried in turn, one that opens the page is kept, one that doesn't leaves no trace", async (t) => {
  const { addressesInCode } = await import("../src/code-addresses.mjs");
  const { repo, out } = await fixture(t);
  await writeFile(join(repo, "src/App.tsx"), 'import { Routes, Route, Link } from "react-router-dom";\nimport A from "./pages/A";\nimport B from "./pages/B";\nexport const App = () => (<Routes>\n  <Route path="/" element={<A />} />\n  <Route path="/events/:id" element={<B />} />\n  <Route path="/blog/:slug" element={<B />} />\n</Routes>);\n');
  await writeFile(join(repo, "src/pages/A.tsx"), 'const demo = ["/events/gone", "/events/42", "/events/7", "/events/8", "/api/events/1", "/events/9.png"];\nexport default function A() { return null; }\n');
  await mkdir(join(repo, "content", "blog"), { recursive: true });
  await writeFile(join(repo, "content", "blog", "hello-world.md"), "# Hello\n");
  await writeFile(join(repo, "content", "blog", "index.md"), "# Blog\n");
  const { scanRepository } = await import("../src/scan.mjs");
  const found = await addressesInCode(await scanRepository(repo));
  assert.deepEqual(found.get("/events/:id"), ["/events/gone", "/events/42", "/events/7"], "the first three spelled in the code");
  assert.deepEqual(found.get("/blog/:slug"), ["/blog/hello-world"], "a content file in the route's folder");

  // /events/gone isn't there: the app's not-found page
  // and the app is too busy for /events/42 the first time
  const calls = [], fake = fakeBrowser([]);
  let busy = true;
  const takePictures = async (o) => {
    calls.push(o.targets.filter((x) => x.url).map((x) => `${x.url}${x.guess ? " (guess)" : ""}`));
    const gone = o.targets.filter((x) => x.url === "/events/gone");
    for (const x of gone) o.onPicture({ role: x.role, path: x.path, status: "failed", reason: "Showed the app's not-found page", url: "http://localhost/events/gone", at: new Date().toISOString() });
    const late = busy ? o.targets.filter((x) => x.url === "/events/42") : [];
    for (const x of late) { busy = false; o.onPicture({ role: x.role, path: x.path, status: "failed", reason: "page.goto: Timeout 15000ms exceeded.", retry: true, at: new Date().toISOString() }); }
    await fake({ ...o, targets: o.targets.filter((x) => x.url && !gone.includes(x) && !late.includes(x)) });
  };
  const g = createGarden({ repo, out, appUrl: await appServer(t), pictures: true, takePictures, throttleMs: 0, pictureDelayMs: 0 });
  t.after(() => g.close());
  await g.start();
  for (let i = 0; i < 400 && calls.length < 3; i++) await new Promise((r) => setTimeout(r, 5));
  await settle(g);
  assert.deepEqual(calls, [["/", "/blog/hello-world (guess)", "/events/gone (guess)"], ["/events/42 (guess)"], ["/events/42 (guess)"]], "one that ran out of time once more");
  const page = (path) => oldShape(g.graph).nodes.find((n) => n.type === "page" && n.path === path);
  assert.equal(page("/events/:id").status, "observed", "the guess that opened it");
  assert.equal(page("/events/:id").broken ?? null, null, "the one that didn't left nothing behind");
  assert.ok(!JSON.parse(await readFile(join(out, PICTURES_FILE), "utf8")).pages.some((p) => /gone/.test(p.url ?? "")));
});

// ---- Sketches: a signed-in user's page drawn without a sign-in ----
// Spec: docs/specs/2026-12-14-sketch-without-signin-design.md

const sketchGraph = () => ({ roles: [{ name: "guest", kind: "account" }, { name: "member", kind: "account" }, { name: "owner", kind: "context" }], edges: [], nodes: [
  pageNode("/"), pageNode("/account"),
  pageNode("/", { id: "route:member:/", role: "member" }), pageNode("/account", { id: "route:member:/account", role: "member" }), pageNode("/projects/:id", { id: "route:member:/projects/:id", role: "member" }),
  pageNode("/account", { id: "route:owner:/account", role: "owner" }),
] });
const sketched = (role, path, extra = {}) => ({ role, path, status: "sketch", at: at(20), url: `http://localhost:5210${path}`, screenshot: `shots/sketch-${role}-${path.length}-desktop.jpg`, heading: "Your account", summary: "", ...extra });
const withSketches = (map, ...entries) => { for (const e of entries) map.set(sketchKey(e.role, e.path), e); return map; };

// A dietitian's demo login is let in and sent on from a patient's pages:
// none of them is one a sign-in as a dietitian would open
test("another user's page a demo login was sent on from is not one that needs a sign-in, nor counted against it", () => {
  const roles = ["guest", "nutri", "patient"], paths = ["/nutri", "/patient", "/reports", "/welcome"];
  const graph = { roles: roles.map((name) => ({ name, kind: "account" })), edges: [], nodes: roles.flatMap((role) => paths.map((path) => pageNode(path, { id: `route:${role}:${path}`, role }))) };
  const sent = (role, path, landed) => sketched(role, path, { screenshot: null, landed, reason: `Went to ${landed} instead` });
  const g = applyPictures(graph, withSketches(pics(...paths.map((path) => ({ path, status: "gate", at: at(1) }))),
    sketched("nutri", "/nutri"), sent("nutri", "/patient", "/nutri"), sent("nutri", "/reports", "/nutri"), sent("nutri", "/welcome", "/login"),
    sent("patient", "/nutri", "/patient"), sketched("patient", "/patient"), sent("patient", "/reports", "/patient"), sketched("patient", "/welcome")), { saved: new Set(), demos: new Set() });
  const doors = (role) => oldShape(g).nodes.filter((n) => n.role === role && n.door).map((n) => n.path);
  assert.deepEqual([doors("nutri"), doors("patient")], [["/patient"], ["/nutri"]], "not one nobody opened, nor one it was sent to sign in from");
  const demo = (role) => { const d = g.roles.find((r) => r.name === role).demo; return [d.state, d.opened, d.of]; };
  assert.deepEqual([demo("nutri"), demo("patient")], [["ready", 1, 3], ["ready", 2, 3]]);
});

test("a sketch never opens its page: it stays pending, with its reason, no vein and no reach, and its journey still needs a sign-in", () => {
  const visitor = [captured("/", { links: ["/account"] }), { path: "/account", status: "gate", at: at(1) }];
  const g = applyPictures(sketchGraph(), withSketches(pics(...visitor), sketched("member", "/account"), sketched("member", "/", { screenshot: null, reason: "Went to /login instead" })), { saved: new Set() });
  const member = (path) => oldShape(g).nodes.find((n) => n.role === "member" && n.path === path);
  assert.equal(g.roles.find((r) => r.name === "member").signin, "none", "a sketch says nothing about a sign-in");
  assert.deepEqual([member("/account").status, member("/account").reason, member("/account").evidence.map((e) => e.kind)], ["source-only", null, ["source"]]);
  assert.deepEqual(member("/account").sketch, { screenshot: "shots/sketch-member-8-desktop.jpg", at: at(20), heading: "Your account" });
  assert.equal(member("/account").label, "/account", "a sketch's heading names nothing");
  assert.equal(member("/").sketch, undefined, "tried, but it didn't open at its own address: no sketch");
  assert.equal(member("/account").reach, null);
  assert.deepEqual(g.edges.filter((e) => e.role === "member"), []);
  assert.equal(member("/account").broken, null);

  // With no saved names, a journey with a picture had a sign-in; a sketch isn't one
  assert.equal(applyPictures(sketchGraph(), withSketches(pics(...visitor), sketched("member", "/account"))).roles.find((r) => r.name === "member").signin, "none");
});

test("a journey whose sign-in gets in shows no sketch: its pages are pictured for real", () => {
  const map = withSketches(pics(captured("/"), { role: "member", ...captured("/") }), sketched("member", "/account"));
  const g = applyPictures(sketchGraph(), map, { saved: new Set(["member"]) });
  assert.equal(g.roles.find((r) => r.name === "member").signin, "ok");
  assert.equal(oldShape(g).nodes.find((n) => n.role === "member" && n.path === "/account").sketch, undefined);
});

test("wanted sketches: the pages of an account journey that needs a sign-in, never a state of a user, again once the code changes", () => {
  const g = applyPictures(sketchGraph(), pics(captured("/"), captured("/projects/:id", { url: "http://localhost:5210/projects/7" })), { saved: new Set() });
  assert.deepEqual(wantedSketches(g, new Map()).map((t) => [t.role, t.path, t.url, t.sketch]), [["member", "/", "/", true], ["member", "/account", "/account", true], ["member", "/projects/:id", null, true]], "a pattern page waits for an address");
  const known = pics(captured("/"), captured("/projects/:id", { url: "http://localhost:5210/projects/7" }));
  assert.equal(wantedSketches(g, known).find((t) => t.path === "/projects/:id").url, "/projects/7", "a pattern page at the address a picture of it was taken at");

  const done = withSketches(new Map(), sketched("member", "/"), sketched("member", "/account", { screenshot: null, reason: "Went to /login instead" }));
  assert.deepEqual(wantedSketches(g, done).map((t) => t.path), ["/projects/:id"], "a page tried is not tried again, with or without a sketch");
  pageNodes(g).find((n) => n.path === "/account").lastChange = { at: at(30) };
  assert.deepEqual(wantedSketches(g, done).map((t) => t.path), ["/account", "/projects/:id"], "its code changed after its sketch");

  const signed = applyPictures(sketchGraph(), pics({ role: "member", ...captured("/") }), { saved: new Set(["member"]) });
  assert.deepEqual(wantedSketches(signed, new Map()), [], "a journey with a sign-in that gets in is pictured for real");
});

test("a sketch is kept beside the journey's real picture of the page, under a key of its own, and dropped with its file", async (t) => {
  const out = await mkdtemp(join(tmpdir(), "vibegarden-pictures-out-"));
  t.after(() => rm(out, { recursive: true, force: true }));
  await mkdir(join(out, "shots"), { recursive: true });
  const gate = { role: "member", path: "/account", status: "gate", at: at(1) };
  const sketch = sketched("member", "/account"), gone = sketched("member", "/", { screenshot: "shots/sketch-member-gone-desktop.jpg" });
  await writeFile(join(out, sketch.screenshot), "jpg");
  await writeFile(join(out, PICTURES_FILE), JSON.stringify({ version: 1, pages: [gate, sketch, gone] }));
  const read = await readPictures(out);
  assert.deepEqual([...read.keys()].sort(), [pictureKey("member", "/account"), sketchKey("member", "/account")], "a sketch whose file is gone is dropped");
  await dropShots(out, sketch, null);
  await assert.rejects(stat(join(out, sketch.screenshot)), "its file goes with it");
});

// A Vite-like app: every page is the same shell, whose script asks the
// app's sign-in hook and sends a visitor to /login
function signinApp(t) {
  const hits = [];
  const shell = '<!doctype html><html><head><title>t</title></head><body><div id="root"></div><script type="module" src="/src/main.js"></script></body></html>';
  const files = {
    "/src/main.js": 'import { useAuth } from "/src/hooks/useAuth.js?t=1";\nconst { user, role } = useAuth();\nconst root = document.getElementById("root");\nif (!user) location.replace("/login");\nelse if (location.pathname === "/admin" && role !== "admin") root.innerHTML = "<p>Admins only</p>";\nelse root.innerHTML = `<h1>${location.pathname === "/admin" ? "Admin" : location.pathname.startsWith("/projects/") ? "Project 7" : "Your account"}</h1><p>${user.email}</p><a href="/projects/7">A project</a>`;\n',
    "/src/hooks/useAuth.js": 'export const KEY = "sb-auth-token";\nexport function useAuth() { return { user: JSON.parse(localStorage.getItem(KEY) ?? "null"), role: null }; }\n',
  };
  const server = createServer((req, res) => {
    const path = new URL(req.url, "http://x").pathname;
    hits.push(req.url);
    if (files[path]) { res.writeHead(200, { "content-type": "text/javascript" }); res.end(files[path]); return; }
    res.writeHead(200, { "content-type": "text/html" });
    res.end(path === "/login" ? '<!doctype html><html><body><h1>Sign in</h1><input type="email"><input type="password"></body></html>' : shell);
  });
  t.after(() => server.close());
  return new Promise((done) => server.listen(0, "127.0.0.1", () => done({ url: `http://127.0.0.1:${server.address().port}`, hits })));
}

test("in a real browser: a sketch answers the app's sign-in hook in its own context alone, and keeps a picture only of a page that opened at its own address", { timeout: 120000 }, async (t) => {
  const app = await signinApp(t);
  const out = await mkdtemp(join(tmpdir(), "vibegarden-pictures-out-"));
  t.after(() => rm(out, { recursive: true, force: true }));
  const repo = join(out, "app");
  await mkdir(join(repo, "src/hooks"), { recursive: true });
  await writeFile(join(repo, "package.json"), JSON.stringify({ devDependencies: { vite: "6" } }));
  await writeFile(join(repo, "src/hooks/useAuth.js"), 'export const KEY = "sb-auth-token";\nexport function useAuth() { return { user: JSON.parse(localStorage.getItem(KEY) ?? "null"), role: null }; }\n');
  await writeFile(join(repo, "src/admin.js"), 'export const allowed = (role) => role === "admin" || role === "user";\n');
  const files = await walk(repo), demo = await readDemo(appContext(repo, files), files.filter((f) => /\.js$/.test(f)));
  assert.equal(demo.standIn.hook, "useAuth");
  const got = await takePictures({
    baseUrl: app.url, out, demo, journeys: ["guest", "member", "admin"],
    routes: [{ path: "/account" }, { path: "/admin" }, { path: "/login" }, { path: "/projects/:id" }],
    targets: [
      { role: "guest", path: "/account", url: "/account" },
      { role: "member", path: "/account", url: "/account", sketch: true, kept: true },
      { role: "member", path: "/admin", url: "/admin", sketch: true },
      { role: "member", path: "/projects/:id", url: null, sketch: true },
      { role: "admin", path: "/admin", url: "/admin", sketch: true, kept: true },
    ],
  });
  const by = Object.fromEntries(got.map((e) => [`${e.role} ${e.path}`, e]));
  assert.deepEqual([by["guest /account"].status, by["guest /account"].landed], ["redirected", "/login"], "the visitor's context has no stand-in");
  assert.deepEqual([by["member /account"].status, by["member /account"].heading], ["sketch", "Your account"]);
  assert.match(by["member /account"].screenshot, /^shots\/sketch-member-[\w-]+-desktop\.jpg$/);
  await stat(join(out, by["member /account"].screenshot));
  assert.deepEqual(by["member /account"].links, ["/projects/:id"], "its links are kept for a journey shown with its demo login");
  assert.equal(by["member /projects/:id"].status, "sketch", "a pattern page gets its address from a sketch's link");
  assert.equal(by["member /projects/:id"].url, `${app.url}/projects/7`);
  assert.deepEqual([by["member /admin"].status, by["member /admin"].reason, by["member /admin"].screenshot], ["sketch", "Said this user may not open it", undefined], "Member is given the role no journey is named for: the app's own answer, and no picture of it");
  assert.deepEqual([by["admin /admin"].status, by["admin /admin"].heading], ["sketch", "Admin"]);
  assert.ok(app.hits.includes("/src/hooks/useAuth.js?vibegarden-real"), "the stand-in passes on the real module's other exports");
});

test("in a real browser: a list has sample rows and says so, a page that breaks on one has none, and each keeps the picture of the way that opened it", { timeout: 120000 }, async (t) => {
  const main = `const at = location.pathname, root = document.getElementById("root");
if (!localStorage.getItem("sb-app-auth-token")) location.replace("/login");
else if (at === "/account") root.innerHTML = "<h1>Your account</h1><p>All you have here, in one place</p>";
else {
  const rows = await (await fetch("/rest/v1" + at + "?select=*")).json();
  root.innerHTML = "<h1>" + at.slice(1) + "</h1>" + (rows.map((r) => "<p>" + (at === "/reports" ? r.title.split(": ")[1].trim() : r.title) + "</p>").join("") || "<p>Nothing here yet</p>");
}`;
  const server = createServer((req, res) => {
    const path = new URL(req.url, "http://x").pathname, [type, body] = path.startsWith("/rest/") ? ["application/json", "[]"] : path === "/main.js" ? ["text/javascript", main]
      : ["text/html", path === "/login" ? '<!doctype html><h1>Sign in</h1><input type="email"><input type="password">' : '<!doctype html><title>t</title><div id="root"></div><script type="module" src="/main.js"></script>'];
    res.writeHead(200, { "content-type": type }); res.end(body);
  });
  t.after(() => server.close());
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const url = `http://127.0.0.1:${server.address().port}`, out = await mkdtemp(join(tmpdir(), "vibegarden-pictures-out-")), repo = join(out, "app");
  t.after(() => rm(out, { recursive: true, force: true }));
  await mkdir(join(repo, "supabase/migrations"), { recursive: true });
  await mkdir(join(repo, "src"));
  await writeFile(join(repo, "package.json"), JSON.stringify({ dependencies: { "@supabase/supabase-js": "2" }, devDependencies: { vite: "6" } }));
  await writeFile(join(repo, "src/client.ts"), `import { createClient } from "@supabase/supabase-js";\nexport const supabase = createClient("${url}", "anon");\n`);
  await writeFile(join(repo, "supabase/migrations/1.sql"), "create table public.orders (id uuid primary key, title text not null);\ncreate table public.reports (id uuid primary key, title text not null);\n");
  const files = await walk(repo), demo = await readDemo(appContext(repo, files), files.filter((f) => /\.ts$/.test(f)));
  const paths = ["/account", "/orders", "/reports"], got = await takePictures({ baseUrl: url, out, demo, journeys: ["guest", "member"], routes: paths.map((path) => ({ path })), targets: paths.map((path) => ({ role: "member", path, url: path, sketch: true, kept: true })) });
  const by = Object.fromEntries(got.map((e) => [e.path, e])), shown = async (path) => readFile(join(out, by[path].parts.desktop), "utf8");
  assert.deepEqual(paths.map((p) => [by[p].way, by[p].samples ?? false]), [["samples", false], ["samples", true], ["answers", false]]);
  assert.match(await shown("/orders"), /Sample order 3/, "not the picture a later way took");
  assert.match(await shown("/reports"), /Nothing here yet/);
  assert.equal((await readdir(join(out, "shots"))).filter((f) => f.endsWith(".jpg")).length, 3, "and no other way's is left");
});

test("the garden sketches a journey that needs a sign-in after the real pictures, and drops each sketch once a sign-in pictures its page", async (t) => {
  const { repo, out } = await fixture(t);
  await writeFile(join(repo, "src/useAuth.tsx"), 'import { createContext, useContext } from "react";\nimport { supabase } from "./supabase";\nconst Ctx = createContext({ user: null, loading: true });\nsupabase.auth.getSession();\nexport const useAuth = () => useContext(Ctx);\n');
  await writeFile(join(repo, "src/pages/B.tsx"), 'import { useAuth } from "../useAuth";\nexport default function B() { const { user } = useAuth(); return user; }\n');
  const url = await appServer(t);
  const was = process.env.VIBEGARDEN_SESSIONS;
  process.env.VIBEGARDEN_SESSIONS = join(out, "..", "sessions");
  t.after(() => { if (was === undefined) delete process.env.VIBEGARDEN_SESSIONS; else process.env.VIBEGARDEN_SESSIONS = was; });
  const calls = [], capture = fakeBrowser([]);
  const takePictures = async (opts) => {
    calls.push({ targets: opts.targets.map((t) => `${t.sketch ? "sketch " : ""}${t.role} ${t.path}`), standIn: opts.demo?.standIn?.url ?? null });
    // A visitor is sent to sign in at /pricing
    for (const t of opts.targets.filter((t) => t.role === "guest" && t.path === "/pricing")) opts.onPicture({ role: t.role, path: t.path, status: "redirected", landed: "/login", signin: true, at: new Date().toISOString() });
    for (const t of opts.targets.filter((t) => t.sketch)) {
      const shot = `shots/sketch-${t.role}-${t.path.length}-desktop.jpg`;
      await mkdir(join(out, "shots"), { recursive: true });
      await writeFile(join(out, shot), "jpg");
      opts.onPicture({ role: t.role, path: t.path, status: "sketch", at: new Date().toISOString(), url: `http://localhost${t.url}`, screenshot: shot, heading: "Plans", summary: "" });
    }
    await capture({ ...opts, targets: opts.targets.filter((t) => !t.sketch && !(t.role === "guest" && t.path === "/pricing")) });
  };
  const g = createGarden({ repo, out, appUrl: url, pictures: true, takePictures, throttleMs: 0 });
  t.after(() => g.close());
  await g.start();
  await settle(g);
  // The code signs someone in, so Member is there from the start: the first pass sketches it, in a lane of its own
  // after Visitor's, the page a visitor was kept out of first. Nothing of a demo login is read for Visitor's lane
  const page = (role, path) => oldShape(g.graph).nodes.find((n) => n.type === "page" && n.role === role && n.path === path);
  assert.deepEqual(calls, [{ targets: ["guest /", "guest /pricing"], standIn: null }, { targets: ["sketch member /pricing", "sketch member /"], standIn: "/src/useAuth.tsx" }]);
  assert.equal(g.graph.roles.find((r) => r.name === "member").filling.state, "done", "a demo login opened its pages");
  // It opened a page, so it is used with no click, drawn as a demo login's
  assert.equal(g.graph.roles.find((r) => r.name === "member").signin, "demo", "on by default");
  assert.equal(page("member", "/pricing").evidence.at(-1).demo, true);
  const kept = JSON.parse(await readFile(join(out, PICTURES_FILE), "utf8")).pages;
  assert.deepEqual(kept.filter((p) => p.role === "member").map((p) => [p.path, p.status]), [["/", "sketch"], ["/pricing", "sketch"]]);

  // Signed in: the real pictures come in, and the sketches go with their files
  await mkdir(join(out, "..", "sessions", "app"), { recursive: true });
  await writeFile(join(out, "..", "sessions", "app", "member.json"), JSON.stringify({ cookies: [], origins: [] }));
  const n = calls.length;
  await g.signedIn();
  for (let i = 0; i < 200 && calls.length === n; i++) await new Promise((r) => setTimeout(r, 5));
  await settle(g);
  assert.deepEqual(calls.at(-1).targets, ["member /", "member /pricing"], "no sketch for a journey whose sign-in gets in");
  assert.equal(page("member", "/pricing").status, "observed");
  assert.equal(page("member", "/pricing").sketch, undefined);
  await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(JSON.parse(await readFile(join(out, PICTURES_FILE), "utf8")).pages.filter((p) => p.status === "sketch"), []);
  await assert.rejects(stat(join(out, "shots/sketch-member-8-desktop.jpg")));
});

test("VIBEGARDEN_SKETCH=0: no demo login is tried, and none is offered", async (t) => {
  for (const sketches of [true, false]) {
    const { repo, out } = await fixture(t);
    await writeFile(join(repo, "src/useAuth.tsx"), 'import { createContext, useContext } from "react";\nconst Ctx = createContext({ user: null });\nsupabase.auth.getSession();\nexport const useAuth = () => useContext(Ctx);\n');
    const url = await appServer(t);
    const calls = [];
    const g = createGarden({ repo, out, appUrl: url, pictures: true, sketches, takePictures: async (opts) => { const n = opts.targets.filter((t) => t.sketch).length; calls.push(n); if (n) assert.equal(opts.apart, true); await fakeBrowser([])(opts); }, throttleMs: 0, configRoles: [{ name: "member" }] });
    t.after(() => g.close());
    await g.start();
    await settle(g);
    assert.equal(g.graph.roles.find((r) => r.name === "member").signin, "none");
    assert.equal(calls.some((n) => n > 0), sketches);
    assert.equal(!!g.graph.roles.find((r) => r.name === "member").demo, sketches);
  }
});

// A builder's preview (src/host/core.mjs)
test("sketches: \"browser\" takes a demo login where the app's pages are drawn in the browser alone, or are TanStack Start's, its server told nothing made up, and never offers a copy of the app", async (t) => {
  for (const [deps, drawn] of [[{ vite: "6" }, true], [{ vite: "6", express: "5" }, true], [{ vite: "6", "@tanstack/react-start": "1" }, false], [{ vite: "6", "@sveltejs/kit": "2" }, false], [{ next: "15" }, false], [{ react: "18" }, false]]) assert.equal(browserDrawn({ dependencies: deps }), drawn, JSON.stringify(deps));
  assert.equal(browserDrawn(null), false, "a package.json that can't be read isn't known to be");
  for (const [deps, taken] of [[{ vite: "6" }, true], [{ vite: "6", "@tanstack/react-start": "1" }, true], [{ vite: "6", "@tanstack/solid-start": "1" }, true], [{ "@tanstack/react-start": "1" }, false], [{ vite: "6", "@sveltejs/kit": "2" }, false], [{ next: "15" }, false]]) assert.equal(previewTakes({ dependencies: deps }), taken, JSON.stringify(deps));
  for (const [deps, tried] of [[{ vite: "6" }, true], [{ vite: "6", "@tanstack/react-start": "1" }, true], [{ vite: "6", "@sveltejs/kit": "2" }, false]]) {
    const { repo, out } = await fixture(t);
    await writeFile(join(repo, "package.json"), JSON.stringify({ name: "app", scripts: { dev: "vite" }, dependencies: { react: "18", "react-router-dom": "6", ...deps } }));
    await writeFile(join(repo, "src/useAuth.tsx"), 'import { createContext, useContext } from "react";\nconst Ctx = createContext({ user: null });\nsupabase.auth.getSession();\nexport const useAuth = () => useContext(Ctx);\n');
    const url = await appServer(t), calls = [];
    const g = createGarden({ repo, out, appUrl: url, pictures: true, sketches: "browser", takePictures: async (opts) => { const n = opts.targets.filter((t) => t.sketch).length; calls.push(n); if (n) assert.equal(opts.apart, true); await fakeBrowser([])(opts); }, throttleMs: 0, configRoles: [{ name: "member" }] });
    t.after(() => g.close());
    await g.start();
    await settle(g);
    const { demo } = g.graph.roles.find((r) => r.name === "member");
    assert.equal(calls.some((n) => n > 0), tried, JSON.stringify(deps));
    assert.equal(!!demo, tried, JSON.stringify(deps));
    assert.ok(!["copy", "making"].includes(demo?.state), "no private copy of the app is offered");
    assert.equal(g.demosApart, true, "nor of a before and after's");
    assert.equal(g.demoWaysFor("member", "/pricing").length > 0, tried, `a before and after goes by the same rule: ${JSON.stringify(deps)}`);
  }
});

// ---- Lanes: Visitor first and alone, then each journey by itself ----

// Long enough for a busy machine: it returns as soon as the check holds
const waitFor = async (check, ms = 20000) => {
  for (const end = Date.now() + ms; Date.now() < end;) { if (await check()) return true; await new Promise((r) => setTimeout(r, 10)); }
  return !!(await check());
};
// Saved sign-ins for the fixture's app, each a journey of its own
async function signedInAs(t, out, ...names) {
  const was = process.env.VIBEGARDEN_SESSIONS, dir = join(out, "..", "sessions", "app");
  process.env.VIBEGARDEN_SESSIONS = join(out, "..", "sessions");
  t.after(() => { if (was === undefined) delete process.env.VIBEGARDEN_SESSIONS; else process.env.VIBEGARDEN_SESSIONS = was; });
  await mkdir(dir, { recursive: true });
  for (const name of names) await writeFile(join(dir, `${name}.json`), JSON.stringify({ cookies: [], origins: [] }));
  return (name) => join(dir, `${name}.json`);
}
// A stand-in browser that says what each lane was called with. how[role]:
// "hang" never ends; "held" ends when the lane's signal does, as the real
// one; a function is called in its place; else every target is captured
function laneBrowser() {
  const calls = [], capture = fakeBrowser([]), how = {};
  const take = async (opts) => {
    const role = opts.targets[0].role;
    const call = { role, targets: opts.targets.map((t) => `${t.sketch ? "sketch " : ""}${t.role} ${t.path}`), signal: opts.signal, browser: typeof opts.browser, at: Date.now() };
    calls.push(call);
    const way = typeof how[role] === "function" ? how[role](opts, calls.filter((c) => c.role === role).length) : how[role];
    if (way === "hang") return new Promise(() => {});
    if (way === "held") return new Promise((done) => opts.signal.addEventListener("abort", () => done([]), { once: true }));
    if (way !== undefined && way !== null) return way;
    return capture(opts);
  };
  return { take, calls, how };
}
const lane = (g, name) => g.graph.roles.find((r) => r.name === name)?.filling;
const seenOf = (g, name) => oldShape(g.graph).nodes.filter((n) => n.type === "page" && n.role === name).map((n) => `${n.path} ${n.status}`);
const quiet = async (g) => { while (g.picturing) await g.picturing; };

test("lanes: Visitor's pictures are in, and what waits for them may begin, while Member's lane hangs", async (t) => {
  const { repo, out } = await fixture(t);
  await signedInAs(t, out, "member");
  const { take, calls, how } = laneBrowser();
  how.member = "hang";
  const g = createGarden({ repo, out, appUrl: await appServer(t), pictures: true, sketches: false, takePictures: take, throttleMs: 0 });
  t.after(() => g.close());
  await g.start();
  assert.ok(await waitFor(() => calls.length === 2), "Member's lane began");
  assert.deepEqual(calls.map((c) => c.targets), [["guest /", "guest /pricing"], ["member /", "member /pricing"]], "one call a lane, Visitor's first and alone");
  assert.ok(calls.every((c) => c.browser === "function" && c.signal instanceof AbortSignal), "each on the garden's one browser, with a signal of its own");
  assert.notEqual(calls[0].signal, calls[1].signal);
  assert.deepEqual(seenOf(g, "guest"), ["/ observed", "/pricing observed"]);
  assert.deepEqual([g.firstLeafed, g.leafed, !!g.picturing], [true, false, true]);
  assert.deepEqual([lane(g, "guest"), lane(g, "member")], [{ state: "done", done: 2, of: 2 }, { state: "taking", done: 0, of: 2 }]);
  let last = null;
  g.subscribe((s) => { last = s.picturing; });
  assert.deepEqual({ role: last.role, done: last.done, total: last.total }, { role: "member", done: 0, total: 2 }, "the lane in hand is Member's, with its own count");
});

test("lanes: each journey goes from waiting its turn to done, and the footer names whose pages are being taken", async (t) => {
  const { repo, out } = await fixture(t);
  await signedInAs(t, out, "member");
  const { take, calls } = laneBrowser();
  const g = createGarden({ repo, out, appUrl: await appServer(t), pictures: true, sketches: false, takePictures: take, throttleMs: 0 });
  t.after(() => g.close());
  const states = { guest: [], member: [] }, stages = new Set(), hands = [];
  g.subscribe((s) => {
    for (const r of s.graph.roles) if (states[r.name].at(-1) !== r.filling.state) states[r.name].push(r.filling.state);
    stages.add(s.stage);
    if (hands.at(-1) !== (s.picturing?.role ?? null)) hands.push(s.picturing?.role ?? null);
  });
  await g.start();
  assert.ok(await waitFor(() => g.leafed && !g.picturing));
  assert.deepEqual(states, { guest: ["queued", "taking", "done"], member: ["queued", "taking", "done"] });
  assert.deepEqual(hands, [null, "guest", "member", null], "never nothing in hand between two lanes of a pass");
  assert.ok(stages.has(PICTURES_STAGE(1, 2)), "Visitor's lane counts its own pages");
  assert.ok(stages.has("Taking pictures of Member’s pages… 1 of 2"), "and Member's its own, by name");
  assert.deepEqual(calls.map((c) => c.role), ["guest", "member"]);
  assert.deepEqual(seenOf(g, "member"), ["/ observed", "/pricing observed"]);
});

test("lanes: a demo login that is never read doesn't hold Visitor's first picture, and stops its own journey alone", async (t) => {
  const { repo, out } = await fixture(t);
  await signedInAs(t, out);
  await writeFile(join(repo, "src/useAuth.tsx"), 'import { createContext, useContext } from "react";\nimport { supabase } from "./supabase";\nconst Ctx = createContext({ user: null, loading: true });\nsupabase.auth.getSession();\nexport const useAuth = () => useContext(Ctx);\n');
  await writeFile(join(repo, "src/pages/B.tsx"), 'import { useAuth } from "../useAuth";\nexport default function B() { return useAuth().user; }\n');
  const { take, calls, how } = laneBrowser();
  // A sketch, as the real browser would give it
  how.member = async (opts) => { for (const x of opts.targets) opts.onPicture({ role: x.role, path: x.path, status: "sketch", at: new Date().toISOString(), url: `http://localhost${x.url}`, heading: "Plans", summary: "", reason: "Went to /login instead" }); };
  let held = true;
  // Member named in the settings: no page stops a visitor here, and a user
  // only the code's sign-in library names would be the same as Visitor
  const g = createGarden({ repo, out, configRoles: [{ name: "member" }], appUrl: await appServer(t), pictures: true, takePictures: take, throttleMs: 0, laneMs: 400, readDemoLogin: (...read) => (held ? new Promise(() => {}) : readDemo(...read)) });
  t.after(() => g.close());
  // As a stream hears it (src/host/core.mjs): a graph is sent once, as it
  // was when it was first seen, and never again for what was written on it
  const sent = new WeakMap();
  let heard = null;
  g.subscribe((s) => {
    if (!s.graph) return;
    if (!sent.has(s.graph)) sent.set(s.graph, Object.fromEntries(s.graph.roles.map((r) => [r.name, r.filling?.state])));
    heard = sent.get(s.graph);
  });
  const began = Date.now();
  await g.start();
  assert.equal(lane(g, "member").state, "queued", "Member is on the first tree, waiting its turn");
  assert.ok(await waitFor(() => g.firstLeafed));
  assert.ok(Date.now() - began < 350 || lane(g, "member").state === "queued", "Visitor's lane ended while the demo login was still being read");
  assert.deepEqual(seenOf(g, "guest"), ["/ observed", "/pricing observed"]);
  assert.deepEqual(calls.map((c) => c.role), ["guest"]);
  // Its own time ran out: stopped, with why, and the pass ended
  assert.ok(await waitFor(() => g.leafed && !g.picturing));
  assert.deepEqual(lane(g, "member"), { state: "stopped", done: 0, of: 0, why: "It took too long, so the garden stopped." });
  assert.deepEqual(seenOf(g, "member"), ["/ source-only", "/pricing source-only"], "its pages stay pending");
  assert.deepEqual(heard, { guest: "done", member: "stopped" }, "a lane that stopped with no picture taken is heard of all the same");
  // Try again reads it afresh
  held = false;
  assert.equal(g.retryJourney("member"), true);
  assert.ok(await waitFor(() => calls.length === 2));
  await quiet(g);
  assert.deepEqual(calls[1].targets, ["sketch member /", "sketch member /pricing"]);
  assert.equal(lane(g, "member").state, "needs-signin", "the demo login opened nothing: the person is asked to sign in");
});

// An app whose pages sit under a layout-only _authenticated folder, with
// sign-in pages of its own (/sign-in, /sign-in-2), where no page stops a
// visitor. Visitor's pictures of the sign-in pages ask, as a sign-in page
// does. Member joins once Visitor's are done, the same as Visitor: no
// Sign in, no demo login, none of its pages opened.
// Spec: docs/specs/2026-12-20-no-false-signin-design.md
test("lanes: a user no page asks a sign-in of is the same as Visitor once Visitor's pictures are done, and asks again once a page stops a visitor", async (t) => {
  const { repo, out } = await fixture(t);
  await signedInAs(t, out);
  const route = (path) => `import { createFileRoute } from "@tanstack/react-router";\nexport const Route = createFileRoute("${path}")({ component: () => null });\n`;
  await rm(join(repo, "src"), { recursive: true });
  for (const [path, text] of Object.entries({
    "package.json": JSON.stringify({ dependencies: { "@tanstack/react-router": "1", react: "19", vite: "7" } }),
    "src/routes/__root.tsx": 'import { createRootRoute, Outlet } from "@tanstack/react-router";\nexport const Route = createRootRoute({ component: () => <Outlet /> });\n',
    "src/routes/_authenticated/route.tsx": 'import { createFileRoute, Outlet } from "@tanstack/react-router";\nexport const Route = createFileRoute("/_authenticated")({ component: () => <div><Outlet /></div> });\n',
    "src/routes/_authenticated/index.tsx": route("/_authenticated/"),
    "src/routes/_authenticated/tasks/index.tsx": route("/_authenticated/tasks/"),
    "src/routes/(auth)/sign-in.tsx": route("/(auth)/sign-in"),
    "src/routes/(auth)/sign-in-2.tsx": route("/(auth)/sign-in-2"),
  })) { await mkdir(join(repo, path, ".."), { recursive: true }); await writeFile(join(repo, path), text); }
  const { take, calls, how } = laneBrowser();
  let stopTasks = false;
  how.guest = async (opts) => {
    for (const x of opts.targets) {
      const shot = `shots/live-guest-${x.path.length}-desktop.png`;
      await mkdir(join(out, "shots"), { recursive: true });
      await writeFile(join(out, shot), "png");
      if (stopTasks && x.path === "/tasks") opts.onPicture({ role: "guest", path: x.path, status: "redirected", landed: "/sign-in", signin: true, at: new Date().toISOString(), url: `http://localhost${x.url}` });
      else opts.onPicture({ ...captured(x.path), role: "guest", screenshot: shot, at: new Date().toISOString(), ...(x.path.startsWith("/sign-in") ? { asks: true, screen: "form" } : {}) });
    }
  };
  const g = createGarden({ repo, out, appUrl: await appServer(t), pictures: true, takePictures: take, throttleMs: 0, laneMs: 2000 });
  t.after(() => g.close());
  await g.start();
  assert.deepEqual(g.graph.roles.map((r) => r.name), ["guest"], "nobody but Visitor before Visitor's pictures");
  assert.ok(await waitFor(() => g.leafed && !g.picturing));
  await quiet(g);
  const member = g.graph.roles.find((r) => r.name === "member");
  assert.deepEqual([member?.signin, member?.state, lane(g, "member")?.state], ["visitor", "Same as Visitor", "done"]);
  assert.equal(member.demo, undefined, "no demo login");
  assert.deepEqual(calls.map((c) => c.role), ["guest"], "nothing opened as Member");
  assert.ok(seenOf(g, "member").every((s) => s.endsWith(" source-only")), "its pages stay pending");
  // /tasks, taken again, now sends a visitor to sign in
  stopTasks = true;
  assert.equal(g.retakePages([pictureKey("guest", "/tasks")]), 1);
  assert.ok(await waitFor(() => g.graph.roles.find((r) => r.name === "member")?.signin === "none", 5000), "the ask comes back");
  await quiet(g);
  assert.equal(lane(g, "member").state, "needs-signin");
});

test("lanes: a signed-in user's page still loading when its time was up is tried again, and only the last try is held against the sign-in", async (t) => {
  for (const [slow, end, state] of [[1, "ok", ["/ observed", "/pricing observed"]], [9, "out", ["/ source-only", "/pricing source-only"]]]) {
    const { repo, out } = await fixture(t);
    await signedInAs(t, out, "member");
    const { take, calls, how } = laneBrowser(), said = [];
    how.member = (opts, n) => (n > slow ? null : Promise.all(opts.targets.map((x) => opts.onPicture({ ...captured(x.path), role: "member", waiting: true, screenshot: `shots/live-member-${n}-desktop.png` }))));
    const g = createGarden({ repo, out, appUrl: await appServer(t), pictures: true, sketches: false, takePictures: take, throttleMs: 0, pictureRetryMs: 30 });
    t.after(() => g.close());
    g.subscribe((s) => { const m = s.graph?.roles.find((r) => r.name === "member"); if (m && calls.some((c) => c.role === "member")) said.push(m.signin); });
    await g.start();
    const tries = Math.min(slow + 1, 3);
    assert.ok(await waitFor(() => calls.filter((c) => c.role === "member").length === tries && !g.picturing), `taken ${tries} times`);
    await quiet(g);
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(calls.filter((c) => c.role === "member").length, tries, "and no more");
    assert.equal(g.graph.roles.find((r) => r.name === "member").signin, end);
    assert.deepEqual(seenOf(g, "member"), state);
    if (end === "ok") assert.ok(!said.includes("out"), "never said to be out meanwhile");
  }
});

test("lanes: a slow one that still brings pages in is not stopped", async (t) => {
  const { repo, out } = await fixture(t);
  await signedInAs(t, out, "member");
  const { take, how } = laneBrowser();
  how.member = async (opts) => { for (const x of opts.targets) { await new Promise((r) => setTimeout(r, 700)); if (opts.signal.aborted) return; opts.onPicture({ ...captured(x.path), role: "member" }); } };
  const g = createGarden({ repo, out, appUrl: await appServer(t), pictures: true, sketches: false, takePictures: take, throttleMs: 0, laneMs: 1100 });
  t.after(() => g.close());
  await g.start();
  assert.ok(await waitFor(() => g.leafed && !g.picturing));
  assert.deepEqual([lane(g, "member").state, ...seenOf(g, "member")], ["done", "/ observed", "/pricing observed"], "1.4 s in all, never 1.1 s with nothing new");
});

test("lanes: one past its deadline is stopped and says why, the next still runs, and it runs again when asked", async (t) => {
  const { repo, out } = await fixture(t);
  await signedInAs(t, out, "editor", "member");
  const { take, calls, how } = laneBrowser();
  how.editor = "hang";
  const g = createGarden({ repo, out, appUrl: await appServer(t), pictures: true, sketches: false, takePictures: take, throttleMs: 0, laneMs: 200 });
  t.after(() => g.close());
  await g.start();
  assert.ok(await waitFor(() => g.leafed && !g.picturing));
  assert.deepEqual(calls.map((c) => c.role), ["guest", "editor", "member"], "in the tree's order, and Member's lane wasn't held up");
  assert.deepEqual(lane(g, "editor"), { state: "stopped", done: 0, of: 2, why: "It took too long, so the garden stopped." });
  assert.equal(calls[1].signal.aborted, true, "ended by its signal");
  assert.deepEqual([calls[0].signal.aborted, calls[2].signal.aborted], [false, false]);
  assert.deepEqual(seenOf(g, "editor"), ["/ source-only", "/pricing source-only"], "what it didn't reach stays pending");
  assert.deepEqual([lane(g, "member").state, ...seenOf(g, "member")], ["done", "/ observed", "/pricing observed"]);
  assert.ok(calls[2].at - calls[1].at < 3000, "the next lane began as soon as the deadline passed");
  // Stopped is stopped: nothing tries it again by itself
  await new Promise((r) => setTimeout(r, 500));
  assert.equal(calls.length, 3);

  // Try again on one of its pages: the lane has its turn and its whole time again
  assert.equal(g.retakePages([pictureKey("editor", "/")]), 1);
  assert.equal(lane(g, "editor").state, "queued");
  assert.ok(await waitFor(() => calls.length === 4));
  assert.equal(lane(g, "editor").state, "taking");
  await quiet(g);
  assert.deepEqual([calls[3].role, lane(g, "editor").state], ["editor", "stopped"]);

  // Try again on the journey: no page of it has a picture to ask for
  how.editor = null;
  assert.equal(g.retryJourney("nobody"), false);
  assert.equal(g.retryJourney("editor"), true);
  assert.equal(lane(g, "editor").state, "queued");
  await quiet(g);
  assert.ok(await waitFor(() => lane(g, "editor").state === "done"));
  assert.deepEqual(seenOf(g, "editor"), ["/ observed", "/pricing observed"]);
  assert.deepEqual(calls.map((c) => c.role), ["guest", "editor", "member", "editor", "editor"]);
});

test("lanes: one that fails the same way three times running stops with that reason; the others never wait for it", async (t) => {
  const { repo, out } = await fixture(t);
  await signedInAs(t, out, "editor", "member");
  const { take, calls, how } = laneBrowser();
  how.editor = () => Promise.reject(new Error("browserContext.newPage: Target page, context or browser has been closed\n    at somewhere"));
  const g = createGarden({ repo, out, appUrl: await appServer(t), pictures: true, sketches: false, takePictures: take, throttleMs: 0, pictureRetryMs: 40 });
  t.after(() => g.close());
  await g.start();
  assert.ok(await waitFor(() => calls.length >= 3));
  assert.deepEqual(calls.slice(0, 3).map((c) => c.role), ["guest", "editor", "member"], "Member's lane follows the failed one at once");
  assert.ok(await waitFor(() => lane(g, "editor").state === "stopped"));
  await quiet(g);
  assert.deepEqual(lane(g, "editor"), { state: "stopped", done: 0, of: 2, why: "browserContext.newPage: Target page, context or browser has been closed" });
  assert.deepEqual(calls.map((c) => c.role), ["guest", "editor", "member", "editor", "editor"], "tried three times, each after a hold, then left");
  assert.ok(g.timeline.steps.some((s) => s.id === "hold"), "the hold is inside the retry");
  assert.deepEqual([lane(g, "guest").state, lane(g, "member").state], ["done", "done"]);
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(calls.length, 5);
  // Asked again, and it works now: the count began again
  how.editor = null;
  assert.equal(g.retryJourney("editor"), true);
  assert.ok(await waitFor(() => lane(g, "editor").state === "done"));
});

test("lanes: one that failed is tried again when the lanes after it outlast its hold", async (t) => {
  const { repo, out } = await fixture(t);
  await signedInAs(t, out, "editor", "member");
  const { take, calls, how } = laneBrowser();
  const capture = fakeBrowser([]);
  how.editor = () => Promise.reject(new Error("browserContext.newPage: Target page, context or browser has been closed"));
  // Member's lane, after Editor's, takes far longer than the hold
  how.member = async (opts) => { await new Promise((r) => setTimeout(r, 300)); await capture(opts); };
  const g = createGarden({ repo, out, appUrl: await appServer(t), pictures: true, sketches: false, takePictures: take, throttleMs: 0, pictureRetryMs: 40 });
  t.after(() => g.close());
  await g.start();
  assert.ok(await waitFor(() => lane(g, "editor").state === "stopped"), "Editor's lane is tried again, not left as it was");
  await quiet(g);
  assert.deepEqual(calls.map((c) => c.role), ["guest", "editor", "member", "editor", "editor"]);
  assert.deepEqual([lane(g, "guest").state, lane(g, "member").state], ["done", "done"]);
});

test("lanes: a sign-in saved for Member starts Member's lane again and no other", async (t) => {
  const { repo, out } = await fixture(t);
  const file = await signedInAs(t, out, "editor", "member");
  const { take, calls, how } = laneBrowser();
  // Member's first lane is still going when its sign-in is saved again
  how.member = (opts, n) => (n === 1 ? "held" : null);
  const g = createGarden({ repo, out, appUrl: await appServer(t), pictures: true, sketches: false, takePictures: take, throttleMs: 0, sessionsPollMs: 60000 });
  t.after(() => g.close());
  await g.start();
  assert.ok(await waitFor(() => calls.length === 3 && lane(g, "member")?.state === "taking"));
  assert.deepEqual(calls.map((c) => c.role), ["guest", "editor", "member"]);
  const later = new Date(Date.now() + 5000);
  await writeFile(file("member"), JSON.stringify({ cookies: [], origins: [] }));
  await utimes(file("member"), later, later);
  await g.signedIn();
  assert.equal(calls[2].signal.aborted, true, "the lane taken with the old sign-in ended");
  assert.ok(await waitFor(() => g.leafed && !g.picturing && lane(g, "member").state === "done"));
  assert.deepEqual(calls.map((c) => c.role), ["guest", "editor", "member", "member"], "Member's again, with the new one; Visitor's and Editor's were left alone");
  assert.deepEqual([calls[0].signal.aborted, calls[1].signal.aborted], [false, false]);
  assert.deepEqual(seenOf(g, "member"), ["/ observed", "/pricing observed"]);
  assert.deepEqual([lane(g, "guest").state, lane(g, "editor").state], ["done", "done"]);
});

test("lanes: a page of Visitor's that didn't load is taken once more straight after its lane, and a later try holds no journey not yet tried", async (t) => {
  const { repo, out } = await fixture(t);
  await signedInAs(t, out, "member");
  const { take, calls, how } = laneBrowser();
  const capture = fakeBrowser([]);
  how.guest = async (opts) => {
    const failing = opts.targets.filter((x) => x.path === "/pricing");
    for (const x of failing) opts.onPicture({ role: x.role, path: x.path, status: "failed", reason: "page.goto: net::ERR_CONNECTION_REFUSED", url: new URL(x.url, opts.baseUrl).href, retry: true, at: new Date().toISOString() });
    await capture({ ...opts, targets: opts.targets.filter((x) => !failing.includes(x)) });
  };
  // A hold far longer than the test: only a retry waits for it
  const g = createGarden({ repo, out, appUrl: await appServer(t), pictures: true, sketches: false, takePictures: take, throttleMs: 0, pictureRetryMs: 60000 });
  t.after(() => g.close());
  await g.start();
  assert.ok(await waitFor(() => g.leafed && !g.picturing, 5000), "the whole pass ended well inside the hold");
  assert.deepEqual(calls.map((c) => c.targets), [["guest /", "guest /pricing"], ["guest /pricing"], ["member /", "member /pricing"]], "Visitor's failed page once more, before Member's first go");
  assert.ok(calls[2].at - calls[0].at < 3000);
  assert.deepEqual(lane(g, "guest"), { state: "done", done: 1, of: 2 }, "a page that didn't answer isn't counted as done");
  assert.deepEqual(seenOf(g, "member"), ["/ observed", "/pricing observed"]);
  assert.deepEqual(seenOf(g, "guest"), ["/ observed", "/pricing source-only"], "pending until its next try");
  const steps = g.timeline.steps.map((s) => s.id);
  assert.ok(steps.lastIndexOf("hold") > steps.lastIndexOf("desktop"), "the hold comes after every lane's first go");
});

// ---- The app stops answering ----

// An app that can be stopped and started again at the same address
async function stoppableApp(t) {
  let server = null, port = 0;
  const start = async () => {
    server = createServer((req, res) => res.end("ok"));
    await new Promise((done) => server.listen(port, "127.0.0.1", done));
    port = server.address().port;
  };
  const stop = async () => { const s = server; server = null; if (!s) return; s.closeAllConnections?.(); await new Promise((done) => s.close(done)); };
  await start();
  t.after(stop);
  return { url: `http://127.0.0.1:${port}`, start, stop };
}
const REFUSED = "page.goto: net::ERR_CONNECTION_REFUSED at http://127.0.0.1/";
// The fixture's app with a page a visitor is stopped at, so a demo login is
// judged by it, and a Member who needs a sign-in
async function gatedFixture(t) {
  const { repo, out } = await fixture(t);
  await signedInAs(t, out);
  await writeFile(join(repo, "src/useAuth.tsx"), 'import { createContext, useContext } from "react";\nimport { supabase } from "./supabase";\nconst Ctx = createContext({ user: null, loading: true });\nsupabase.auth.getSession();\nexport const useAuth = () => useContext(Ctx);\n');
  await writeFile(join(repo, "src/pages/B.tsx"), 'import { useAuth } from "../useAuth";\nexport default function B() { return useAuth().user; }\n');
  const browser = laneBrowser(), capture = fakeBrowser([]);
  browser.how.guest = async (opts) => {
    const kept = opts.targets.filter((x) => x.path === "/pricing");
    for (const x of kept) opts.onPicture({ role: x.role, path: x.path, status: "gate", at: new Date().toISOString() });
    await capture({ ...opts, targets: opts.targets.filter((x) => !kept.includes(x)) });
  };
  return { repo, out, ...browser };
}
const sketchOf = (x, extra) => ({ role: x.role, path: x.path, status: "sketch", at: new Date().toISOString(), url: `http://localhost${x.url}`, heading: null, summary: "", ...extra });
const memberOf = (g) => g.graph.roles.find((r) => r.name === "member");
const sketchesKept = (g) => [...g.pictures.keys()].filter((key) => key.startsWith("sketch ")).sort();

test("the app stops during a journey's pages: nothing is held against its demo login, the lane is cut, and it runs again once the app answers", async (t) => {
  const { repo, out, take, calls, how } = await gatedFixture(t);
  const app = await stoppableApp(t);
  // The app goes as Member's lane begins: every page ends refused
  how.member = async (opts, n) => {
    if (n === 1) { await app.stop(); for (const x of opts.targets) opts.onPicture(sketchOf(x, { reason: REFUSED, retry: true })); return; }
    await mkdir(join(out, "shots"), { recursive: true });
    for (const x of opts.targets) {
      const shot = `shots/sketch-member-${x.path.length}-desktop.jpg`;
      if (x.path === "/pricing") await writeFile(join(out, shot), "jpg");
      opts.onPicture(sketchOf(x, x.path === "/pricing" ? { screenshot: shot, way: "session" } : { reason: "Went to /login instead" }));
    }
  };
  const g = createGarden({ repo, out, appUrl: app.url, pictures: true, takePictures: take, throttleMs: 0, pictureRetryMs: 60000 });
  t.after(() => g.close());
  await g.start();
  assert.ok(await waitFor(() => calls.length === 2));
  await quiet(g);
  assert.deepEqual(calls.map((c) => c.role), ["guest", "member"]);
  assert.deepEqual(sketchesKept(g), [], "a page the app never answered for is no try, and nothing is kept of it");
  assert.equal(memberOf(g).demo.state, "trying", "no verdict on the demo login from pages that got no answer");
  assert.equal(g.graph.roles.some((r) => r.filling), false, "no journey says where its pictures are while the app isn't answering");
  assert.equal(calls[1].signal.aborted, true, "the lane was cut there");
  assert.ok(g.log.some((l) => /stopped answering/.test(l.text)));
  assert.deepEqual([g.firstLeafed, g.leafed], [true, false]);
  assert.deepEqual(seenOf(g, "guest"), ["/ observed", "/pricing blocked"], "what the browser did see stays");
  const kept = JSON.parse(await readFile(join(out, PICTURES_FILE), "utf8"));
  assert.equal(kept.pages.some((p) => p.status === "sketch"), false, "nor is it saved for next time");

  // Still down: saying it is back changes nothing but another ask
  g.appBack();
  await new Promise((r) => setTimeout(r, 50));
  await quiet(g);
  assert.equal(calls.length, 2);
  assert.equal(g.graph.roles.some((r) => r.filling), false);

  // It answers again, and the host says so: Member's lane has its turn again,
  // well inside the garden's own hold
  await app.start();
  g.appBack();
  assert.ok(await waitFor(() => calls.length === 3));
  await quiet(g);
  assert.deepEqual(calls.map((c) => c.role), ["guest", "member", "member"], "Visitor's pictures were kept, Member's were taken afresh");
  assert.deepEqual(calls[2].targets, calls[1].targets);
  assert.deepEqual(sketchesKept(g), ["sketch member /", "sketch member /pricing"]);
  assert.deepEqual([memberOf(g).demo.state, memberOf(g).signin], ["ready", "demo"], "judged by what the app answered");
  assert.ok(lane(g, "member"), "and every journey says where it is again");
});

test("while the app isn't answering, with a demo login still to try, it is asked once a hold and never in a loop", async (t) => {
  const { repo, out, take, calls, how } = await gatedFixture(t);
  const app = await stoppableApp(t);
  how.member = async (opts, n) => {
    if (n === 1) { await app.stop(); for (const x of opts.targets) opts.onPicture(sketchOf(x, { reason: REFUSED, retry: true })); return; }
    for (const x of opts.targets) opts.onPicture(sketchOf(x, { reason: "Went to /login instead" }));
  };
  const g = createGarden({ repo, out, appUrl: app.url, pictures: true, takePictures: take, throttleMs: 0, pictureRetryMs: 400 });
  t.after(() => g.close());
  const asks = () => g.log.filter((l) => /isn't answering/.test(l.text)).length;
  await g.start();
  assert.ok(await waitFor(() => calls.length === 2));
  await quiet(g);
  assert.equal(g.lanesPending, true, "Member's lane is still owed: nothing that waits for the lanes begins");
  // Member's sketches are still wanted, and the app is gone: the next ask is
  // a hold away
  await new Promise((r) => setTimeout(r, 150));
  await quiet(g);
  assert.equal(asks(), 0, "not asked again at once");
  assert.equal(calls.length, 2);
  // One ask each hold
  await new Promise((r) => setTimeout(r, 1000));
  await quiet(g);
  assert.ok(asks() >= 1 && asks() <= 4, `asked ${asks()} times in 1.15 s of a 0.4 s hold`);
  assert.equal(g.lanesPending, true);
  await app.start();
  assert.ok(await waitFor(() => calls.length === 3 && g.leafed && !g.picturing), "the garden's own hold finds it again");
  assert.equal(g.lanesPending, false);
});

test("a host that says the app is gone cuts the lane in hand, which runs again when it says the app is back", async (t) => {
  const { repo, out } = await fixture(t);
  await signedInAs(t, out, "member");
  const { take, calls, how } = laneBrowser();
  how.member = (opts, n) => (n === 1 ? "held" : null);
  const g = createGarden({ repo, out, appUrl: await appServer(t), pictures: true, sketches: false, takePictures: take, throttleMs: 0, pictureRetryMs: 60000 });
  t.after(() => g.close());
  await g.start();
  assert.ok(await waitFor(() => calls.length === 2 && lane(g, "member")?.state === "taking"));
  g.appGone();
  assert.equal(calls[1].signal.aborted, true);
  assert.equal(g.graph.roles.some((r) => r.filling), false, "said at once: nothing is on its way");
  await quiet(g);
  assert.deepEqual(seenOf(g, "member"), ["/ source-only", "/pricing source-only"], "pending, with nothing said against them");
  assert.equal(calls.length, 2, "nothing is tried while the app is gone");
  g.appBack();
  assert.ok(await waitFor(() => g.leafed && !g.picturing && lane(g, "member")?.state === "done"));
  assert.deepEqual(calls.map((c) => c.role), ["guest", "member", "member"]);
  assert.deepEqual(seenOf(g, "member"), ["/ observed", "/pricing observed"]);
  assert.deepEqual(lane(g, "guest"), { state: "done", done: 2, of: 2 });
});

test("pages kept from while the app wasn't answering are tried afresh by the next garden, and say nothing of a demo login meanwhile", async (t) => {
  const { repo, out, take, calls, how } = await gatedFixture(t);
  await mkdir(out, { recursive: true });
  const old = new Date(Date.now() - 60000).toISOString();
  await writeFile(join(out, PICTURES_FILE), JSON.stringify({ version: 1, pages: [
    { role: "member", path: "/", status: "sketch", reason: REFUSED, url: "http://localhost/", at: old },
    { role: "member", path: "/pricing", status: "sketch", reason: REFUSED, url: "http://localhost/pricing", at: old },
    { role: "guest", path: "/", status: "failed", reason: REFUSED, retry: true, tries: 3, url: "http://localhost/", at: old },
  ] }));
  how.member = async (opts) => { for (const x of opts.targets) opts.onPicture(sketchOf(x, { reason: "Went to /login instead" })); };
  const g = createGarden({ repo, out, appUrl: await appServer(t), pictures: true, takePictures: take, throttleMs: 0 });
  t.after(() => g.close());
  const first = await g.treeDone();
  assert.equal(first.roles.find((r) => r.name === "member")?.demo?.state ?? "trying", "trying", "the first tree holds nothing against it");
  assert.equal(oldShape(first).nodes.some((n) => n.broken), false, "and no page lies on the ground for an app that was down");
  await g.start();
  assert.ok(await waitFor(() => g.leafed && !g.picturing));
  assert.deepEqual(calls.map((c) => c.targets), [["guest /", "guest /pricing"], ["sketch member /pricing", "sketch member /"]]);
});

test("a page a demo login opened that doesn't load on a later try keeps what was seen there", async (t) => {
  const { repo, out, take, calls, how } = await gatedFixture(t);
  how.member = async (opts) => {
    await mkdir(join(out, "shots"), { recursive: true });
    for (const x of opts.targets) {
      const shot = `shots/sketch-member-${x.path.length}-desktop.jpg`;
      await writeFile(join(out, shot), "jpg");
      opts.onPicture(sketchOf(x, { screenshot: shot, way: "session" }));
    }
    // And once more, on a machine too busy to load it in time
    for (const x of opts.targets) opts.onPicture(sketchOf(x, { reason: "page.goto: Timeout 15000ms exceeded.", retry: true }));
  };
  const g = createGarden({ repo, out, appUrl: await appServer(t), pictures: true, takePictures: take, throttleMs: 0 });
  t.after(() => g.close());
  await g.start();
  assert.ok(await waitFor(() => g.leafed && !g.picturing));
  assert.equal(calls.length, 2);
  assert.deepEqual([memberOf(g).signin, memberOf(g).demo.state, memberOf(g).demo.opened], ["demo", "ready", 1]);
  assert.deepEqual(seenOf(g, "member"), ["/ observed", "/pricing observed"], "nothing a browser saw is taken back for a page that didn't load");
});

test("where its pictures are: on the first tree once the app's address is known, and on none while the app isn't answering", async (t) => {
  const { repo, out } = await fixture(t);
  const held = { release: null }, dates = new Promise((release) => { held.release = release; });
  t.after(() => held.release());
  const readDates = async () => { await dates; return { pages: new Map(), behind: new Map(), shared: new Map() }; };
  // The address comes from the host, before the tree: every journey is
  // waiting its turn on the first tree, though no picture can begin yet
  const late = createGarden({ repo, out, pictures: true, takePictures: fakeBrowser([]), throttleMs: 0, readDates });
  t.after(() => late.close());
  late.appAt(await appServer(t));
  assert.deepEqual((await late.treeDone()).roles.map((r) => r.filling?.state), ["queued"]);
  // And one that comes after it is said with no wait for what else is read
  const later = createGarden({ repo, out: join(out, "..", "out-later"), pictures: true, takePictures: fakeBrowser([]), throttleMs: 0, readDates });
  t.after(() => later.close());
  assert.deepEqual((await later.treeDone()).roles.map((r) => r.filling?.state), [undefined]);
  later.appAt(await appServer(t));
  assert.deepEqual(later.graph.roles.map((r) => r.filling?.state), ["queued"]);
  // An app that doesn't answer: found out beside the reading of the code,
  // long before the pictures would have asked
  const down = createGarden({ repo, out: join(out, "..", "out-down"), appUrl: "http://127.0.0.1:9", pictures: true, takePictures: fakeBrowser([]), throttleMs: 0, readDates, pictureRetryMs: 60000 });
  t.after(() => down.close());
  await down.treeDone();
  assert.ok(await waitFor(() => !down.graph.roles.some((r) => r.filling), 3000), "nothing is waiting its turn, while the dates are still being read");
});

// ---- What a demo login is judged by ----

const judged = (pictures, more = {}) => applyPictures(sketchGraph(), pictures, { saved: new Set(), demos: new Set(), ...more });

test("a demo login is never judged by a page the app gave no answer for, and such a page is wanted again", () => {
  const visitor = () => pics(captured("/"), { path: "/account", status: "gate", at: at(1) });
  const refused = (path) => sketched("member", path, { screenshot: null, reason: "page.goto: net::ERR_CONNECTION_REFUSED at http://localhost:5210" + path, retry: true });
  const none = judged(withSketches(visitor(), refused("/"), refused("/account")));
  assert.deepEqual(none.roles[1].demo, { state: "trying", opened: 0, of: 2 }, "not stuck: nothing was tried");
  assert.deepEqual(wantedSketches(none, withSketches(visitor(), refused("/"), refused("/account"))).filter((t) => t.url).map((t) => t.path).sort(), ["/", "/account"], "each is still to be tried");
  // The same pages, answered: sent to sign in is a try, and a verdict
  const sent = withSketches(visitor(), sketched("member", "/", { screenshot: null, reason: "Went to /login instead" }), sketched("member", "/account", { screenshot: null, reason: "Went to /login instead" }));
  assert.deepEqual(judged(sent).roles[1].demo, { state: "stuck", opened: 0, of: 2, why: "Went to /login instead" });
  // A garden beside an app whose server checks: the ask names vibegarden init
  assert.equal(judged(sent, { inside: true }).roles[1].demo.init, true);
  assert.equal(judged(withSketches(visitor(), refused("/"), refused("/account")), { inside: true }).roles[1].demo.init, undefined, "only once none got in");
  // A page that timed out is a try like any other: only no answer at all isn't
  const slow = withSketches(visitor(), sketched("member", "/account", { screenshot: null, reason: "page.goto: Timeout 15000ms exceeded.", retry: true }), sketched("member", "/", { screenshot: null, reason: "Went to /login instead" }));
  assert.equal(judged(slow).roles[1].demo.state, "stuck");
});

test("a demo login with no page it could be tried on says so once Visitor's pictures are done, never trying for ever", () => {
  // Visitor opens / and /account: Member's own page is a pattern no
  // picture has an address for, so its demo login has nothing to open
  const open = () => pics(captured("/"), captured("/account"));
  assert.equal(judged(open()).roles[1].demo.state, "trying", "while Visitor's pictures may still give it one");
  assert.deepEqual(judged(open(), { settled: true }).roles[1].demo, { state: "none", opened: 0, of: 1, why: "no page of theirs has an address to open yet" });
  // Its pages a visitor opens may be sketched, and say nothing of it; its
  // own one, with no address, comes last, so it holds no place before them
  assert.deepEqual(wantedSketches(judged(open(), { settled: true }), open()).map((t) => [t.path, t.url]), [["/", "/"], ["/account", "/account"], ["/projects/:id", null]]);
  assert.equal(judged(open(), { settled: true }).roles[1].signin, "none", "it still needs a sign-in");
  // A page that comes to have an address (another journey's picture) is
  // tried: worked out on each build
  const known = open();
  known.set(pictureKey("admin", "/projects/:id"), { role: "admin", ...captured("/projects/:id", { url: "http://localhost:5210/projects/7" }) });
  assert.equal(judged(known, { settled: true }).roles[1].demo.state, "trying");
  // A visitor opens every page of theirs: nothing to judge one by
  const all = open();
  all.set(pictureKey("guest", "/projects/:id"), captured("/projects/:id", { url: "http://localhost:5210/projects/7" }));
  assert.deepEqual(judged(all, { settled: true }).roles[1].demo, { state: "none", opened: 0, of: 0, why: "a visitor opens every page of theirs" });
  // Visitor's page that will be tried again may still be Member's own
  const again = pics(captured("/"), { path: "/account", status: "failed", reason: "page.goto: Timeout 15000ms exceeded.", url: "http://localhost:5210/account", retry: true, tries: 1, at: at(1) });
  assert.equal(judged(again, { settled: true }).roles[1].demo.state, "trying");
  // The journey's page limit: a page past it is never tried, so what was
  // tried is the verdict, not a wait for the rest
  const kept = withSketches(pics({ path: "/", status: "gate", at: at(1) }, { path: "/account", status: "gate", at: at(1) }), sketched("member", "/", { screenshot: null, reason: "Went to /login instead" }));
  assert.equal(judged(kept, { settled: true }).roles[1].demo.state, "trying", "no limit: /account is still to be tried");
  assert.deepEqual(judged(kept, { settled: true, limit: 1 }).roles[1].demo, { state: "stuck", opened: 0, of: 3, why: "Went to /login instead" });
});

test("a journey no demo login gets into is asked nothing new: only a page whose code changed since is tried again", () => {
  const visitor = () => pics(captured("/"), { path: "/account", status: "gate", at: at(1) });
  const turned = () => withSketches(visitor(), sketched("member", "/", { screenshot: null, reason: "Went to /login instead" }), sketched("member", "/account", { screenshot: null, reason: "Went to /login instead" }));
  // Another journey's picture gives the pattern page an address meanwhile
  const known = withSketches(turned());
  known.set(pictureKey("guest", "/projects/:id"), { role: "guest", ...captured("/projects/:id", { url: "http://localhost:5210/projects/7" }) });
  const g = judged(known);
  assert.equal(g.roles[1].demo.state, "stuck");
  assert.deepEqual(wantedSketches(g, known), [], "the page that came to have an address is left alone");
  assert.equal(wantedSketches(judged(known, { demos: null }), known).length, 1, "where no demo login is judged, it is tried as before");
  pageNodes(g).find((n) => n.path === "/account").lastChange = { at: at(40) };
  assert.deepEqual(wantedSketches(g, known).map((t) => t.path), ["/account"], "its code changed: it may open now");
  // While it isn't known whether one gets in, every page is still tried
  const trying = withSketches(visitor(), sketched("member", "/", { screenshot: null, reason: "Went to /login instead" }));
  assert.equal(judged(trying).roles[1].demo.state, "trying");
  assert.deepEqual(wantedSketches(judged(trying), trying).map((t) => t.path), ["/account", "/projects/:id"]);
});

test("a page a visitor's browser couldn't load yet says nothing of a demo login that opened it", () => {
  // Visitor's /account timed out and will be tried again; the demo login
  // opened it. It may be a page anyone can open: no verdict until it is known
  const failed = (extra = {}) => ({ path: "/account", status: "failed", reason: "page.goto: Timeout 15000ms exceeded.", url: "http://localhost:5210/account", retry: true, tries: 1, at: at(1), ...extra });
  const early = withSketches(pics(captured("/"), failed()), sketched("member", "/"), sketched("member", "/account"));
  assert.deepEqual([judged(early).roles[1].signin, judged(early).roles[1].demo.state], ["none", "trying"], "not shown as opened on the strength of it");
  // Visitor's next try opens it: anyone can, so the demo login opened nothing of its own
  const open = withSketches(pics(captured("/"), captured("/account")), sketched("member", "/"), sketched("member", "/account"));
  assert.deepEqual([judged(open).roles[1].signin, judged(open).roles[1].demo.state], ["none", "trying"], "the same answer as before: nothing shown is taken back");
  // Or it is out of tries: a visitor can't open it, and the demo login did
  const out = withSketches(pics(captured("/"), failed({ tries: 3 })), sketched("member", "/"), sketched("member", "/account"));
  assert.deepEqual([judged(out).roles[1].signin, judged(out).roles[1].demo.state], ["demo", "ready"]);
  const kept = withSketches(pics(captured("/"), { path: "/account", status: "gate", at: at(1) }), sketched("member", "/"), sketched("member", "/account"));
  assert.deepEqual([judged(kept).roles[1].signin, judged(kept).roles[1].demo.state], ["demo", "ready"]);
});

test("in a real browser: an app that stops as its pages are taken leaves nothing said against them, and they are pictured once it is back", { timeout: 180000 }, async (t) => {
  const { repo, out } = await fixture(t);
  const app = await stoppableApp(t);
  // Refused, as the browser says it
  await mkdir(out, { recursive: true });
  await app.stop();
  const refused = await takePictures({ baseUrl: app.url, targets: [{ role: "guest", path: "/", url: "/" }], out, routes: [{ path: "/" }] });
  assert.deepEqual([refused[0].status, refused[0].retry, noAnswer(refused[0])], ["failed", true, true], refused[0].reason);
  assert.equal(noAnswer({ status: "failed", reason: "page.goto: Timeout 15000ms exceeded.", retry: true }), false, "a page that was slow did get its try");
  assert.equal(noAnswer({ status: "failed", reason: "Answered HTTP 500", retry: true }), false);
  await app.start();

  // In the garden: the app goes just as Visitor's lane begins
  let calls = 0;
  const take = async (opts) => { if (++calls === 1) await app.stop(); return takePictures(opts); };
  const g = createGarden({ repo, out, appUrl: app.url, pictures: true, sketches: false, takePictures: take, throttleMs: 0, pictureRetryMs: 600000 });
  t.after(() => g.close());
  await g.start();
  assert.ok(await waitFor(() => calls === 1, 60000));
  await quiet(g);
  assert.deepEqual([...g.pictures.keys()], [], "no page is kept as failed");
  assert.equal(oldShape(g.graph).nodes.some((n) => n.broken), false);
  assert.equal(g.graph.roles.some((r) => r.filling), false);
  assert.deepEqual([g.firstLeafed, g.leafed], [false, false], "Visitor's pictures aren't called in");
  await app.start();
  g.appBack();
  assert.ok(await waitFor(() => g.firstLeafed && !g.picturing, 90000));
  assert.equal(calls, 2);
  assert.deepEqual([...g.pictures.values()].map((p) => [p.path, p.status]).sort(), [["/", "captured"], ["/pricing", "captured"]]);
  assert.deepEqual(lane(g, "guest"), { state: "done", done: 2, of: 2 });
});

// Spec: docs/specs/2026-12-18-one-node-per-page-design.md
test("a page a signed-in account was sent away from, which someone else opened, is theirs; one nobody opened stays a gap", () => {
  const node = (path) => {
    const page = { id: `route:${path}`, type: "page", path, label: path, evidence: [{ kind: "source", file: "src/App.tsx" }], views: {} };
    for (const role of ["guest", "client", "recruiter", "candidate"]) addView(page, role, { status: "source-only", reason: null });
    return page;
  };
  const graph = {
    version: 2,
    roles: [{ name: "guest", kind: "account" }, { name: "client", kind: "account" }, { name: "recruiter", kind: "account" }, { name: "candidate", kind: "account" }],
    nodes: [node("/"), node("/jobs"), node("/lonely")], edges: [],
  };
  const sent = (role, path, landed) => ({ role, path, status: "redirected", landed, at: at(10) });
  const g = applyPictures(graph, new Map([
    [pictureKey("recruiter", "/jobs"), { ...captured("/jobs"), role: "recruiter" }],
    [pictureKey("client", "/jobs"), sent("client", "/jobs", "/")],
    [pictureKey("candidate", "/jobs"), sent("candidate", "/jobs", "/")],
    // Candidate's sign-in doesn't get in: stopped at sign-in, nothing opened
    [pictureKey("candidate", "/"), { ...sent("candidate", "/", "/login"), signin: true }],
    [pictureKey("guest", "/jobs"), { ...sent("guest", "/jobs", "/login"), signin: true }],
    [pictureKey("client", "/lonely"), sent("client", "/lonely", "/")],
  ]));
  const jobs = g.nodes.find((n) => n.path === "/jobs").views;
  assert.deepEqual(jobs.client.not, { by: "browser", landed: "/", for: ["recruiter"] });
  assert.equal(jobs.candidate.not, undefined, "a journey still needing its sign-in says nothing yet");
  assert.equal(jobs.guest.not, undefined, "a visitor sent to sign in is a gate, not someone else's page");
  assert.equal(g.nodes.find((n) => n.path === "/lonely").views.client.not, undefined, "nobody opened it: a gap, drawn pending");
  // The browser looks again: what it saw may change
  assert.ok(wantedPictures(g, new Map(), { roles: ["client"] }).some((w) => w.path === "/jobs"));
});

test("in a real browser: a GraphQL address the settings say only reads takes its questions and none of its saves", { timeout: 90000 }, async (t) => {
  const { guardWrites } = await import(process.env.VIBEGARDEN_TEST_GUARD ?? "../src/guard.mjs"), { launchBrowser } = await import("../src/browser.mjs");
  const heard = [];
  const server = createServer((req, res) => { let body = ""; req.on("data", (c) => (body += c)); req.on("end", () => { if (req.method === "POST") heard.push(/name="file"/.test(body) ? "upload" : /mutation/.test(body) ? "save" : "question"); res.writeHead(200, { "content-type": req.method === "POST" ? "application/json" : "text/html" }); res.end(req.method === "POST" ? "{}" : "<!doctype html><title>t</title>"); }); });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  const browser = await launchBrowser({ installs: false });
  t.after(() => browser.close());
  const context = await browser.newContext(), blocked = [];
  await guardWrites(context, { reads: ["POST /graphql"] }, { blocked });
  const page = await context.newPage();
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.evaluate(async () => {
    const send = (body, headers = { "content-type": "application/json" }) => fetch("/graphql", { method: "POST", body, headers }).then(() => {}, () => {});
    await send(JSON.stringify({ query: "query Notes { notes { id } }" }));
    await send(JSON.stringify({ query: "mutation Seen { markSeen { id } }" }));
    await send(JSON.stringify([{ query: "{ me { id } }" }, { query: "mutation { visit }" }]));
    const form = new FormData();
    form.append("operations", JSON.stringify({ query: "mutation ($f: Upload!) { put(file: $f) }" }));
    form.append("file", new Blob(["x"]), "x.txt");
    await send(form, {});
  });
  assert.deepEqual(heard, ["question"]);
  assert.deepEqual(blocked.map((b) => `${b.method} ${b.path}`), ["POST /graphql", "POST /graphql", "POST /graphql"]);
});

test("a page the app serves only with a slash at its end gets its picture, and one it doesn't have gets none", async (t) => {
  const server = createServer((req, res) => {
    const body = { "/": "<h1>Home</h1>", "/about/": "<h1>About us</h1><p>Who we are.</p>" }[req.url];
    res.writeHead(body ? 200 : 404, { "content-type": "text/html" });
    res.end(`<!doctype html><title>x</title>${body ?? "<h1>404</h1><p>Not found</p>"}`);
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const out = await mkdtemp(join(tmpdir(), "vg-slashed-"));
  t.after(async () => { server.close(); await rm(out, { recursive: true, force: true }); });
  const paths = ["/", "/about", "/gone"];
  const got = await takePictures({ baseUrl: `http://127.0.0.1:${server.address().port}`, targets: paths.map((path) => ({ role: "guest", path, url: path })), out, routes: paths.map((path) => ({ path })) });
  const by = Object.fromEntries([...(got instanceof Map ? got.values() : got)].map((p) => [p.path, p]));
  assert.equal(by["/about"].status, "captured");
  assert.equal(by["/about"].heading, "About us");
  assert.equal(by["/gone"].status, "failed");
});

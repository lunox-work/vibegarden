// A language at the front of an address is the page itself (src/locale.mjs)
import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "node:http";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isLocale, localesInCode, sameUnderLocale, withoutLocale } from "../src/locale.mjs";
import { takePictures } from "../src/pictures.mjs";
import { tempFolder } from "./fixtures/folder.mjs";

test("a language tag of a known language is a locale; a word is not", () => {
  for (const tag of ["en", "fr", "de", "id", "en-US", "pt_BR", "zh-Hant", "es-419", "pt-br"]) assert.equal(isLocale(tag), true, tag);
  for (const word of ["me", "go", "ai", "api", "app", "new", "us", "my", "dashboard", "", "e", "en-", "EN-US-x"]) assert.equal(isLocale(word), false, word);
  // One the code lists, whatever it looks like
  assert.equal(isLocale("my", ["en", "my"]), true);
  assert.equal(isLocale("gb", ["gb"]), true);
});

test("an address without its language: the page it stands for", () => {
  assert.equal(withoutLocale("/en/dashboard"), "/dashboard");
  assert.equal(withoutLocale("/en"), "/");
  assert.equal(withoutLocale("/en-US/settings/"), "/settings");
  assert.equal(withoutLocale("/dashboard"), "/dashboard");
  assert.equal(withoutLocale("/my/orders"), "/my/orders");
  assert.equal(withoutLocale("/"), "/");
});

test("the same page under a language: put in front, or taken off for the default one", () => {
  assert.equal(sameUnderLocale("/en/dashboard", "/dashboard"), true);
  assert.equal(sameUnderLocale("/en", "/"), true);
  assert.equal(sameUnderLocale("/dashboard", "/en/dashboard"), true, "the default language has none in front");
  assert.equal(sameUnderLocale("/fr/dashboard", "/en/dashboard"), true, "sent on to the visitor's own");
  // Being sent away is still being sent away, under a language or not
  assert.equal(sameUnderLocale("/en/login", "/dashboard"), false);
  assert.equal(sameUnderLocale("/login", "/dashboard"), false);
  assert.equal(sameUnderLocale("/dashboard", "/dashboard"), false, "not a move at all");
  assert.equal(sameUnderLocale("/me/dashboard", "/dashboard"), false, "not a language");
  assert.equal(sameUnderLocale("/xx/dashboard", "/dashboard", ["xx"]), true, "one the code lists");
});

test("the locales an app's code lists: next.config's i18n, next-intl's routing, an i18n config", async (t) => {
  const files = {
    "next.config.js": "module.exports = { i18n: { locales: ['en-US', 'fr'], defaultLocale: 'en-US' } };\n",
    "src/i18n/routing.ts": 'import { defineRouting } from "next-intl/routing";\nexport const routing = defineRouting({ locales: ["en", "de", "my"], defaultLocale: "en" });\n',
    "src/lib/locales.ts": "export const locales = ['en', 'id'] as const;\n",
    // Not a file where locales are listed: a page's own array
    "src/app/page.tsx": 'const languages = ["xx"];\nexport default function Page() { return null; }\n',
  };
  const dir = await tempFolder(t, "locale");
  for (const [path, text] of Object.entries(files)) { await mkdir(join(dir, path, ".."), { recursive: true }); await writeFile(join(dir, path), text); }
  const scan = { ctx: { files: Object.keys(files), read: async (f) => (await import("node:fs/promises")).readFile(join(dir, f), "utf8") } };
  assert.deepEqual(await localesInCode(scan), ["en-US", "fr", "en", "de", "my", "id"]);
  assert.deepEqual(await localesInCode({}), []);
});

test("in a real browser: a page sent on to its language is pictured as itself; a visitor sent to sign in under one is stopped", { timeout: 60000 }, async (t) => {
  const html = (body) => `<!doctype html><html><head><title>t</title></head><body>${body}</body></html>`;
  const server = createServer((req, res) => {
    const path = req.url.split("?")[0];
    // Every address without a language is sent on to English, as next-intl does
    if (!/^\/en(?:\/|$)/.test(path)) { res.writeHead(307, { location: `/en${path === "/" ? "" : path}` }); res.end(); return; }
    if (path === "/en/dashboard") { res.writeHead(307, { location: "/en/login?next=%2Fen%2Fdashboard" }); res.end(); return; }
    res.writeHead(200, { "content-type": "text/html" });
    res.end(path === "/en/login" ? html('<h1>Sign in</h1><input type="email"><input type="password">') : html(`<h1>${path === "/en" ? "Home" : "Pricing"}</h1><p>The app that does the thing.</p>`));
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  const out = await mkdtemp(join(tmpdir(), "vibegarden-locale-out-"));
  t.after(() => rm(out, { recursive: true, force: true }));
  const targets = ["/", "/pricing", "/dashboard"].map((path) => ({ role: "guest", path, url: path }));
  const got = await takePictures({ baseUrl: `http://127.0.0.1:${server.address().port}`, targets, out, routes: [{ path: "/" }, { path: "/pricing" }, { path: "/dashboard" }, { path: "/login" }] });
  const by = Object.fromEntries(got.map((e) => [e.path, [e.status, e.landed ?? null, !!e.signin]]));
  assert.deepEqual(by["/"], ["captured", null, false], "Home at /en is Home");
  assert.deepEqual(by["/pricing"], ["captured", null, false], "Pricing at /en/pricing is Pricing");
  assert.deepEqual(by["/dashboard"], ["redirected", "/en/login", true], "sent to sign in, under a language: stopped");
});

test("a page under a language folder (/:locale/dashboard) is given an address in the first language the code lists, else English", async () => {
  const { addressesInCode } = await import("../src/code-addresses.mjs");
  const routes = [{ path: "/:locale" }, { path: "/:locale/dashboard" }, { path: "/:locale/posts/:id" }, { path: "/:lang/settings/team" }];
  const files = { "src/i18n/routing.ts": 'export const routing = defineRouting({ locales: ["de", "en"], defaultLocale: "en" });\n' };
  const read = async (f) => files[f] ?? null;
  const listed = await addressesInCode({ routes, ctx: { files: Object.keys(files), read } });
  assert.deepEqual([...listed].sort(), [["/:lang/settings/team", ["/de/settings/team"]], ["/:locale", ["/de"]], ["/:locale/dashboard", ["/de/dashboard"]]]);
  // A link to /buttons is no address of the home page in a language called "buttons"
  files["src/nav.tsx"] = '<a href="/buttons">Buttons</a><a href="/en">English</a>';
  assert.deepEqual((await addressesInCode({ routes, ctx: { files: Object.keys(files), read } })).get("/:locale"), ["/en", "/de"]);
  const english = await addressesInCode({ routes, ctx: { files: [], read } });
  assert.deepEqual(english.get("/:locale/dashboard"), ["/en/dashboard"]);
  assert.equal(english.has("/:locale/posts/:id"), false, "another part to fill: no guess");
});

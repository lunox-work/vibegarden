// The app's own icon, read from its code for the tag on the trunk
process.env.VIBEGARDEN_PICTURES ??= "0";
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { linkedIcons, readIcon } from "../src/icon.mjs";
import { createGarden } from "../src/garden.mjs";
import { tempFolder } from "./fixtures/folder.mjs";

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"/>';
const dataOf = (type, text) => `data:${type};base64,${Buffer.from(text).toString("base64")}`;

test("of what a page links, a drawing first, then the largest picture, an .ico last", () => {
  const html = `<link rel="icon" href="/favicon.ico" sizes="any">
    <link rel="icon" type="image/png" sizes="48x48" href="/favicon-48.png">
    <link rel=apple-touch-icon href='/touch.png'>
    <link rel="stylesheet" href="/app.css"><!-- <link rel="icon" href="/old.svg"> -->
    <link href="/logo.svg" rel="shortcut icon">`;
  assert.deepEqual(linkedIcons(html), ["/logo.svg", "/touch.png", "/favicon-48.png", "/favicon.ico"]);
});

test("a Vite app's linked favicon comes from its public folder, as a data address", async (t) => {
  const root = await tempFolder(t, "icon", {
    "index.html": '<head><link rel="icon" type="image/svg+xml" href="/vite.svg?v=2" /></head>',
    "public/vite.svg": SVG,
    "public/favicon.ico": "not this one",
  });
  assert.equal(await readIcon(root), dataOf("image/svg+xml", SVG));
});

test("with nothing linked, the files frameworks serve by name; none, no icon", async (t) => {
  const next = await tempFolder(t, "icon", { "app/icon.svg": SVG, "public/favicon.ico": "ico" });
  assert.equal(await readIcon(next), dataOf("image/svg+xml", SVG));
  const plain = await tempFolder(t, "icon", { "public/favicon.ico": "ico" });
  assert.equal(await readIcon(plain), dataOf("image/x-icon", "ico"));
  assert.equal(await readIcon(await tempFolder(t, "icon", { "src/main.ts": "" })), null);
});

test("a link out of the app's folder, to the web, or to a file too large is passed over", async (t) => {
  const root = await tempFolder(t, "icon", {
    "app/index.html": '<link rel="icon" href="../../secret.png"><link rel="icon" href="https://cdn.example/x.png"><link rel="icon" href="/big.png"><link rel="icon" href="/ok.png">',
    "secret.png": "outside",
    "app/public/big.png": "x".repeat(41 * 1024),
    "app/public/ok.png": "small",
  });
  assert.equal(await readIcon(join(root, "app")), dataOf("image/png", "small"));
});

test("a big icon is copied beside the pictures under its content's name, and goes when the app drops it", async (t) => {
  const { putFiles } = await import("./fixtures/folder.mjs");
  const big = "x".repeat(41 * 1024), link = (href) => `<link rel="icon" href="${href}">`;
  const root = await tempFolder(t, "icon", { "index.html": link("/big.png"), "public/big.png": big, "public/favicon.ico": "a starter's", "public/huge.png": "x".repeat(2 * 1024 * 1024 + 1) });
  const out = await tempFolder(t, "icon-out", { "shots/live-guest-1.jpg": "a picture" });
  const icon = await readIcon(root, { out });
  assert.match(icon, /^shots\/icon-[0-9a-f]{12}\.png$/, "what the page links wins over a smaller file served by name");
  assert.equal(await readFile(join(out, icon), "utf8"), big);
  assert.equal(await readIcon(root, { out }), icon, "the same icon, the same file");
  assert.equal((await readdir(join(out, "shots"))).length, 2);
  await putFiles(root, { "public/small.png": "small", "index.html": link("/big.png") + link("/small.png") });
  assert.equal(await readIcon(root, { out }), dataOf("image/png", "small"), "a small one beside it travels in the graph");
  assert.deepEqual(await readdir(join(out, "shots")), ["live-guest-1.jpg"], "the copy goes, the pictures stay");
  await putFiles(root, { "index.html": link("/huge.png") });
  assert.equal(await readIcon(root, { out }), dataOf("image/x-icon", "a starter's"), "one over 2 MB is passed over");
});

test("a Next.js app's icon file wins over its metadata, and its metadata over the starter's favicon", async (t) => {
  const files = {
    "app/layout.tsx": 'export const metadata = { icons: { icon: [{ url: "/small.png", sizes: "16x16" }, { url: "/mark.svg" }], apple: "/apple.png" } };',
    "public/mark.svg": SVG, "public/small.png": "small", "app/favicon.ico": "starter",
  };
  assert.equal(await readIcon(await tempFolder(t, "icon", files)), dataOf("image/svg+xml", SVG));
  assert.equal(await readIcon(await tempFolder(t, "icon", { ...files, "app/icon.png": "own" })), dataOf("image/png", "own"));
});

test("a TanStack Start app's icon is the one its root route links", async (t) => {
  const root = await tempFolder(t, "icon", {
    "src/routes/__root.tsx": 'import { createRootRoute } from "@tanstack/react-router";\nimport css from "../styles.css?url";\nexport const Route = createRootRoute({ head: () => ({ links: [{ rel: "stylesheet", href: css }, { rel: "icon", href: "/mark.svg" }] }) });\n',
    "public/mark.svg": SVG,
    "public/favicon.ico": "not this one",
  });
  assert.equal(await readIcon(root), dataOf("image/svg+xml", SVG));
});

test("the garden carries the app's icon on its graph", async (t) => {
  const root = await tempFolder(t, "icon", {
    "package.json": { dependencies: { "react-router-dom": "6", vite: "5" } },
    "src/App.tsx": 'import { Routes, Route } from "react-router-dom";\nexport const App = () => (<Routes><Route path="/" element={null} /></Routes>);\n',
    "index.html": '<link rel="icon" href="/favicon.svg">',
    "public/favicon.svg": SVG,
  });
  const g = createGarden({ repo: root, out: join(root, "..", `out-${Math.random().toString(36).slice(2)}`), throttleMs: 0 });
  t.after(() => g.close());
  const graph = await g.start();
  assert.equal(graph.icon, dataOf("image/svg+xml", SVG));
});

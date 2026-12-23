// The app's own name, read from its code for the trunk tag and the tab
process.env.VIBEGARDEN_PICTURES ??= "0";
import assert from "node:assert/strict";
import { test } from "node:test";
import { join } from "node:path";
import { readAppName, titleName } from "../src/app-name.mjs";
import { createGarden } from "../src/garden.mjs";
import { renderHtml } from "../src/render.mjs";
import { tempFolder } from "./fixtures/folder.mjs";

const nameOf = async (t, files) => readAppName(await tempFolder(t, "name", files));

test("each source gives way to the one before it: a page's names, the manifest, the title, package.json", async (t) => {
  const files = {
    "index.html": `<title>Titled - what it does</title>
      <meta property="og:site_name" content="Open Shop"><meta content="Apple" name="apple-mobile-web-app-title"><meta name="application-name" content="Tom &amp; Co">`,
    "public/manifest.json": { name: "Manifest Long", short_name: "Manifest" },
    "package.json": { name: "@acme/packaged" },
  };
  const drop = (text) => { files["index.html"] = files["index.html"].replace(text, ""); };
  assert.equal(await nameOf(t, files), "Tom & Co");
  drop('<meta name="application-name" content="Tom &amp; Co">');
  assert.equal(await nameOf(t, files), "Apple");
  drop('<meta content="Apple" name="apple-mobile-web-app-title">');
  assert.equal(await nameOf(t, files), "Open Shop");
  drop('<meta property="og:site_name" content="Open Shop">');
  assert.equal(await nameOf(t, files), "Manifest");
  delete files["public/manifest.json"];
  assert.equal(await nameOf(t, files), "Titled");
  delete files["index.html"];
  assert.equal(await nameOf(t, files), "packaged");
  assert.equal(await nameOf(t, { "src/main.ts": "" }), null, "nothing names it: the garden shows its folder");
});

test("the app's part of a title: the package's name, else the first part, never a sentence", () => {
  assert.equal(titleName("Acme - Invoices for small teams"), "Acme");
  assert.equal(titleName("Invoices for small teams | Acmé App", "acme-app"), "Acmé App");
  assert.equal(titleName("Home | Acme"), "Acme", "a page's name isn't the app's");
  assert.equal(titleName("Acme: invoices"), "Acme");
  assert.equal(titleName("Re-Use"), "Re-Use", "a hyphen inside a name parts nothing");
  assert.equal(titleName("The simplest way to send invoices to your customers"), null);
});

test("a starter's name, a slot a build fills in and a tag commented out are no names", async (t) => {
  for (const title of ["Vite + React + TS", "Create Next App", "Lovable App", "%VITE_APP_TITLE%", "<%= title %>"]) {
    assert.equal(await nameOf(t, { "index.html": `<title>${title}</title>`, "package.json": { name: "shop" } }), "shop", title);
  }
  assert.equal(await nameOf(t, { "package.json": { name: "vite_react_shadcn_ts" } }), null);
  assert.equal(await nameOf(t, { "package.json": { name: "@acme/web" } }), null, "a workspace's folder");
  assert.equal(await nameOf(t, { "index.html": '<!-- <meta name="application-name" content="Old"> --><title>New</title>' }), "New");
});

test("a broken or hostile file is passed over: a manifest out of the app's folder, package.json that isn't JSON", async (t) => {
  const root = await tempFolder(t, "name", {
    "secret.json": { name: "Outside" },
    "app/index.html": '<link rel="manifest" href="../secret.json"><link rel="manifest" href="https://cdn.example/m.json">',
    "app/package.json": "{ nope",
  });
  assert.equal(await readAppName(join(root, "app")), null);
});

test("a Next.js app is named by its root layout's metadata, through the file's own consts", async (t) => {
  const layout = (metadata, before = "") => ({ "app/layout.tsx": `import type { Metadata } from "next";\nimport { site } from "./site";\n${before}\nexport const metadata: Metadata = ${metadata};\nexport default function Layout({ children }) { return <html><body>{children}</body></html>; }\n`, "package.json": { name: "packaged" } });
  assert.equal(await nameOf(t, layout('{ applicationName: APP.name, title: "Other" }', 'const APP = { name: "Acme" } as const;')), "Acme");
  assert.equal(await nameOf(t, layout('{ openGraph: { siteName: "Acme Site" } } satisfies Metadata')), "Acme Site");
  assert.equal(await nameOf(t, layout('{ title: { default: "Invoices made easy", template: "%s | Acme" } }')), "Acme", "a template holds the name alone");
  assert.equal(await nameOf(t, layout("{ title: `${NAME} - Invoices` }", 'const NAME = "Acme";')), "Acme");
  assert.equal(await nameOf(t, layout("{ title: site.name }")), "packaged", "a value from another file isn't guessed");
  assert.equal(await nameOf(t, layout("loop", "const loop = again;\nconst again = loop;")), "packaged");
});

test("a TanStack Start app, which has no index.html, is named by its root route's head", async (t) => {
  const route = (head, make = "createRootRoute(") => ({ "src/routes/__root.tsx": `import { createRootRoute } from "@tanstack/react-router";\nconst NAME = "Acme";\nexport const Route = ${make}{ head: ${head}, component: Root });\nfunction Root() { return <html><body /></html>; }\n`, "package.json": { name: "tanstack_start_ts" } });
  assert.equal(await nameOf(t, route('() => ({ meta: [{ charSet: "utf-8" }, { title: "Acme - Invoices" }, { name: "description", content: "Other" }] })')), "Acme");
  assert.equal(await nameOf(t, route('() => ({ meta: [{ title: "Home" }, { property: "og:site_name", content: NAME }] })', "createRootRouteWithContext<{ user: string }>()(")), "Acme");
  assert.equal(await nameOf(t, route('() => { return { meta: [{ title: `${NAME} | Invoices` }], links: [{ rel: "stylesheet", href: css }] }; }')), "Acme");
  assert.equal(await nameOf(t, route('() => ({ meta: [{ title: "Lovable App" }] })')), null, "a starter's name is none");
  assert.equal(await nameOf(t, route("() => made()")), null, "nor one worked out as the app runs");
});

test("the garden carries the name beside its folder's, read again when the code changes, and the tab shows it", async (t) => {
  const { writeFile } = await import("node:fs/promises");
  const root = await tempFolder(t, "name", {
    "package.json": { name: "shop", dependencies: { "react-router-dom": "6", vite: "5" } },
    "src/App.tsx": 'import { Routes, Route } from "react-router-dom";\nexport const App = () => (<Routes><Route path="/" element={null} /></Routes>);\n',
    "index.html": "<title>Acme &lt;3</title>",
  });
  const g = createGarden({ repo: root, name: "folder", out: join(root, "..", `out-${Math.random().toString(36).slice(2)}`), throttleMs: 0 });
  t.after(() => g.close());
  const graph = await g.start();
  assert.deepEqual([graph.name, graph.title], ["folder", "Acme <3"], "name stays the folder's: saved notes are kept by it");
  assert.match(renderHtml(graph), /<title>Acme &lt;3 · Vibegarden<\/title>/);
  assert.match(renderHtml({ ...graph, title: undefined }), /<title>folder · Vibegarden<\/title>/);
  await writeFile(join(root, "index.html"), "<title>Beta</title>");
  assert.equal((await g.changed(["index.html"])).title, "Beta");
});

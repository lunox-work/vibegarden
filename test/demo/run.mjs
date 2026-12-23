// npm run test:demo [-- app…]: a demo login (src/demo/) on each app in
// apps.mjs, or on the ones named, through the real garden: the app served
// by its own Vite with its own libraries, against a backend that knows
// nobody. Each must be kept shut to a visitor, offer a demo login once one
// works, open what that user may open, keep a member out of the admin's
// page, and send the backend nothing: no write, and never the made-up
// account's token.
//
// Not in npm test: the libraries come from the registry, once, into
// out/demo/packages (no install scripts), or from
// VIBEGARDEN_DEMO_PACKAGES, a folder that has them already. The TanStack
// Start app (start.mjs) has its own, in out/demo/start-packages.
// The runner itself is tryApp in test/corpus/open.mjs, which the corpus
// shares.
// Spec: docs/specs/2026-12-17-demo-login-design.md
import { spawnSync } from "node:child_process";
import { access, mkdir, realpath, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { tryApp } from "../corpus/open.mjs";
import { APPS } from "./apps.mjs";
import { serveStart, START, START_PACKAGES } from "./start.mjs";

const PACKAGES = ["@apollo/client@3", "@auth0/auth0-react@2", "@base44/sdk@0.8", "@clerk/clerk-react@5", "@clerk/react@6", "@supabase/supabase-js@2", "@tanstack/react-query@5", "@trpc/client@11", "@trpc/react-query@11", "@trpc/server@11", "@urql/core@5", "@vitejs/plugin-react@4", "axios@1", "better-auth@1", "firebase@13", "js-cookie@3", "jwt-decode@4", "pinia@4", "pocketbase@0.29", "react@18", "react-dom@18", "react-router-dom@6", "superjson@2", "vite@6", "vue@3", "vue-router@4", "wouter@3", "zustand@5"];
const there = (path) => access(path).then(() => true, () => false);

async function packages(wanted, dir) {
  // All of them, so one added to the list since is installed too
  const names = wanted.map((p) => p.slice(0, p.lastIndexOf("@")));
  if (!(await Promise.all(names.map((n) => there(join(dir, "node_modules", n))))).every(Boolean)) {
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "package.json"), JSON.stringify({ name: "demo-packages", private: true }));
    console.log("Installing the test apps' libraries (once)…");
    const out = spawnSync("npm", ["install", "--ignore-scripts", "--no-audit", "--no-fund", ...wanted], { cwd: dir, stdio: "inherit" });
    if (out.status !== 0) throw new Error(`npm install exited with ${out.status}`);
  }
  return realpath(join(dir, "node_modules"));
}

if (process.argv[1] && await realpath(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const named = process.argv.slice(2), all = [...APPS, START], apps = named.length ? all.filter((a) => named.includes(a.name)) : all;
  const out = (name) => fileURLToPath(new URL(`../../out/demo/${name}`, import.meta.url));
  const modules = apps.some((a) => a !== START) ? await packages(PACKAGES, resolve(process.env.VIBEGARDEN_DEMO_PACKAGES ?? out("packages"))) : null;
  const optionsOf = async (app) => {
    if (app !== START) return { modules };
    const own = await packages(START_PACKAGES, out("start-packages"));
    return { modules: own, serve: serveStart(own), gardenOptions: { sketches: "browser" } };
  };
  let failed = 0;
  for (const app of apps) {
    const t = Date.now(), got = await optionsOf(app).then((options) => tryApp(app, options)).catch((error) => ({ wrong: [error.message], ways: {} }));
    if (got.wrong.length) failed++;
    console.log(`${got.wrong.length ? "✖" : "✔"} ${app.name} (${((Date.now() - t) / 1000).toFixed(0)} s; ${Object.entries(got.ways).map(([role, w]) => `${role} ${w.join("+")}`).join(", ") || "no way in"})`);
    for (const w of got.wrong) console.log(`    ${w}`);
  }
  console.log(`\n${apps.length - failed} of ${apps.length} apps as expected`);
  process.exit(failed ? 1 : 0);
}

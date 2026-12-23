// The made-up app bench-turns.mjs times: supabase-lists of the demo-login apps
// (test/demo/apps.mjs), pages for anyone and pages behind a sign-in, with a
// week of commits. The same files, dates and authors every time, so its
// commits are the same ones wherever it is made with the same backend address
import { execFileSync } from "node:child_process";
import { access, mkdir, readFile, realpath, symlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { APPS } from "../test/demo/apps.mjs";

// [what the commit says, its file, what goes, what comes]. The last shows
// nothing: a comparison has to find that out too
const COMMITS = [
  ["Say more on the home page", "src/pages/Home.tsx", "<h1>Home page</h1>", "<h1>Home page</h1><p>Every order in one place.</p>"],
  ["Orders say when they are paid", "src/pages/Orders.tsx", "<p>{o.status} ·", "<p><strong>{o.status}</strong> · due today ·"],
  ["A calmer sign-in", "src/pages/Login.tsx", "Welcome back", "Sign in to your orders"],
  ["Settings have a section for email", "src/pages/Settings.tsx", "<h1>Settings page</h1>", "<h1>Settings page</h1><section><h2>Email</h2><p>Weekly summary</p></section>"],
  ["The dashboard counts what is open", "src/pages/Dashboard.tsx", "<h1>Dashboard page</h1>", "<h1>Dashboard page</h1><p>3 orders are open</p>"],
  ["Tidy the orders page", "src/pages/Orders.tsx", "if (!orders) return", "if (orders === null) return"],
];

// Its packages, installed once into out/bench/packages (no install scripts)
const PACKAGES = { "@supabase/supabase-js": "2", "@vitejs/plugin-react": "4", react: "18", "react-dom": "18", "react-router-dom": "6", vite: "6" };
export async function packages(dir = fileURLToPath(new URL("../out/bench/packages", import.meta.url))) {
  const all = Object.keys(PACKAGES).map((name) => access(join(dir, "node_modules", name)));
  if (!await Promise.all(all).then(() => true, () => false)) {
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "package.json"), JSON.stringify({ name: "bench-packages", private: true, dependencies: PACKAGES }));
    console.log("Installing the made-up app’s packages (once)…");
    execFileSync("npm", ["install", "--ignore-scripts", "--no-audit", "--no-fund"], { cwd: dir, stdio: "ignore" });
  }
  return realpath(join(dir, "node_modules"));
}

// dir: a folder that isn't there yet. modules: packages() above. api: a backend that knows nobody
export async function makeApp({ dir, modules, api }) {
  const { files } = APPS.find((one) => one.name === "supabase-lists");
  const put = async (path, text) => { await mkdir(dirname(join(dir, path)), { recursive: true }); await writeFile(join(dir, path), text); };
  for (const [path, text] of Object.entries(files)) await put(path, text.replaceAll("{{API}}", api));
  const pkg = JSON.parse(files["package.json"]);
  await put("package.json", `${JSON.stringify({ ...pkg, scripts: { dev: "vite" }, devDependencies: { ...pkg.devDependencies, "@vitejs/plugin-react": "4" } }, null, 2)}\n`);
  await put("vite.config.js", 'import react from "@vitejs/plugin-react";\nexport default { plugins: [react()] };\n');
  await put(".gitignore", "node_modules\n");
  await symlink(modules, join(dir, "node_modules"));
  let day = 1;
  const git = (...args) => {
    const at = `2026-11-0${day}T09:00:00Z`;
    execFileSync("git", ["-C", dir, "-c", "user.name=Bench", "-c", "user.email=bench@example.test", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", ...args], { stdio: "ignore", env: { ...process.env, GIT_AUTHOR_DATE: at, GIT_COMMITTER_DATE: at } });
  };
  git("init", "-q", "-b", "main");
  git("add", "."); git("commit", "-qm", "An app of orders");
  for (const [says, path, goes, comes] of COMMITS) {
    const text = await readFile(join(dir, path), "utf8");
    if (!text.includes(goes)) throw new Error(`${path} no longer has “${goes}”: change COMMITS in scripts/bench-app.mjs with it`);
    await put(path, text.replace(goes, () => comes));
    day++;
    git("add", "."); git("commit", "-qm", says);
  }
  return dir;
}

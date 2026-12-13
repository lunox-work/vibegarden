// A small app for the end-to-end run (test/e2e.test.mjs): its code, routed
// with React Router and committed to git, written into a throwaway folder,
// and a server that answers its pages as plain HTML. This repository
// carries no other project's code, so the test makes its own.
// - Home links to Pricing, Blog and Log in; Pricing links to Blog
// - /dashboard and /dashboard/team send a visitor without a session to /login
// - /login is a form with an email and a password; posting it sets the
//   session cookie and goes back where the browser was going
// - /changelog opens, and nothing links to it
// - /broken answers HTTP 500
// Spec: docs/specs/2026-12-13-e2e-ci-design.md
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { putFiles } from "./folder.mjs";

export const E2E_PAGES = {
  "/": { title: "Home", links: ["/pricing", "/blog", "/login"] },
  "/pricing": { title: "Pricing", links: ["/blog"] },
  "/blog": { title: "Blog", links: ["/"] },
  "/dashboard": { title: "Dashboard", links: ["/dashboard/team"], signedIn: true },
  "/dashboard/team": { title: "Team", links: ["/dashboard"], signedIn: true },
  "/changelog": { title: "Changelog", links: ["/"] },
  "/broken": { title: "Broken", links: [] },
  "/login": { title: "Log in", links: ["/"] },
};
export const E2E_PASSWORD = "garden-e2e";
const SESSION = "e2e-session=member";

const app = (paths) => [
  'import { Routes, Route } from "react-router-dom";',
  ...paths.map((p, i) => `import P${i} from "./pages/P${i}";`),
  "export const App = () => (<Routes>",
  ...paths.map((p, i) => `  <Route path="${p}" element={<P${i} />} />`),
  "</Routes>);",
  "",
].join("\n");

// The app's code in root, committed, so each page has a last change
export async function writeE2eApp(root) {
  const paths = Object.keys(E2E_PAGES);
  await putFiles(root, {
    "package.json": { name: "e2e-app", private: true, type: "module", dependencies: { react: "18", "react-router-dom": "6" }, devDependencies: { vite: "6" } },
    "src/App.tsx": app(paths),
    ...Object.fromEntries(paths.map((p, i) => [`src/pages/P${i}.tsx`, `export default function P${i}() { return <h1>${E2E_PAGES[p].title}</h1>; }\n`])),
  });
  const git = (...args) => execFileSync("git", args, { cwd: root, stdio: "ignore" });
  git("init", "-q");
  git("add", ".");
  git("-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-qm", "The app");
}

const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body><main>${body}</main></body></html>`;
const nav = (links) => `<nav>${links.map((to) => `<a href="${to}">${E2E_PAGES[to]?.title ?? to}</a>`).join(" ")}</nav>`;
const signedIn = (req) => (req.headers.cookie ?? "").split(/;\s*/).includes(SESSION);

// Serves the app on a free port of 127.0.0.1; resolves with its origin
export async function serveE2eApp(t) {
  const server = createServer((req, res) => {
    const url = new URL(req.url, "http://localhost"), path = url.pathname.replace(/\/+$/, "") || "/";
    const html = (status, body, headers = {}) => { res.writeHead(status, { "content-type": "text/html; charset=utf-8", ...headers }); res.end(body); };
    if (path === "/login" && req.method === "POST") {
      let body = "";
      req.on("data", (c) => { body += c; });
      req.on("end", () => {
        const form = new URLSearchParams(body), to = url.searchParams.get("redirect") || "/";
        if (form.get("password") !== E2E_PASSWORD) return html(401, page("Log in", "<h1>Log in</h1><p>Wrong password.</p>"));
        res.writeHead(303, { location: to.startsWith("/") && !to.startsWith("//") ? to : "/", "set-cookie": `${SESSION}; Path=/; HttpOnly; SameSite=Lax` });
        res.end();
      });
      return;
    }
    const known = E2E_PAGES[path];
    if (!known) return html(404, page("Not found", "<h1>Not found</h1>"));
    if (path === "/broken") return html(500, page("Error", "<h1>Something went wrong</h1>"));
    if (known.signedIn && !signedIn(req)) { res.writeHead(302, { location: `/login?redirect=${encodeURIComponent(path)}` }); res.end(); return; }
    if (path === "/login") {
      const to = url.searchParams.get("redirect") ?? "/";
      return html(200, page("Log in", `<h1>Log in</h1><form method="post" action="/login?redirect=${encodeURIComponent(to)}"><label>Email <input type="email" name="email"></label><label>Password <input type="password" name="password"></label><button type="submit">Log in</button></form>${nav(known.links)}`));
    }
    return html(200, page(known.title, `<h1>${known.title}</h1><p>The ${known.title.toLowerCase()} page.</p>${nav(known.links)}`));
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => new Promise((done) => { server.closeAllConnections?.(); server.close(() => done()); }));
  return `http://127.0.0.1:${server.address().port}`;
}

// What a person does in the sign-in window: types the email and password
// and logs in
export async function typeSignin(page) {
  await page.locator("input[type=password]").waitFor({ timeout: 10000 });
  await page.fill("input[type=email]", "member@example.com");
  await page.fill("input[type=password]", E2E_PASSWORD);
  await page.click("button[type=submit]");
}

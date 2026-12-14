// What the apps in test/apps answer at run time. Each app's code (what the
// scan reads) is written by the app's own file; its pages are served from a
// table of routes, so the code and what the browser sees come from one list.
//
// A route: { path, title, links, need, status, redirect, gate }
// - path: "/blog/:slug" style; a pattern page is served at any address it
//   matches, and opened at one a pictured page links to
// - links: the addresses it links to
// - need: "member" (any signed-in account) or "admin"; a visitor is sent to
//   sign in. A signed-in account that isn't an admin sees the app's own
//   "not an admin" screen at an admin page
// - status: an HTTP error the page answers with (500, 404)
// - redirect: where the page always sends the browser
// - gate: with need, a visitor sees a provider sign-in on the page itself
//   ("Continue with Google") instead of being sent away
//
// Two kinds of app:
// - serveSite: a server that answers every page as HTML, with the session in
//   a cookie, and a session endpoint when the app has one
// - spaFiles: a single-page app for Vite, which keeps its session in the
//   browser's storage (as Supabase does) and moves the browser itself
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { routeMatcher } from "../../src/routes/paths.mjs";
import { putFiles } from "../fixtures/folder.mjs";

export const PASSWORD = "garden-apps";
// An email starting with admin signs in as an admin
export const emailOf = (who) => `${who}@example.com`;
const whoOf = (email) => (/^admin/i.test(email ?? "") ? "admin" : "member");

// The app's code into root, committed, so each page has a last change
export async function writeApp(root, files) {
  await putFiles(root, files);
  const git = (...args) => execFileSync("git", args, { cwd: root, stdio: "ignore" });
  git("init", "-q");
  git("add", ".");
  git("-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-qm", "The app");
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const matcherOf = (routes) => {
  const exact = new Map(routes.filter((r) => !r.path.includes(":")).map((r) => [r.path, r]));
  const patterns = routes.filter((r) => r.path.includes(":")).map((r) => [routeMatcher(r.path), r]);
  return (path) => exact.get(path) ?? patterns.find(([re]) => re.test(path))?.[1] ?? null;
};
const titleOf = (route, routes, to) => routes.find((r) => r.path === to)?.title ?? to.split("/").filter(Boolean).at(-1) ?? "Home";
const htmlPage = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title></head><body><main>${body}</main></body></html>`;
const navOf = (route, routes) => `<nav>${(route.links ?? []).map((to) => `<a href="${esc(to)}">${esc(titleOf(route, routes, to))}</a>`).join(" ")}</nav>`;
const form = (action) => `<form method="post" action="${esc(action)}"><label>Email <input type="email" name="email"></label><label>Password <input type="password" name="password"></label><button type="submit">Sign in</button></form>`;
const GATE = '<p>Sign in to see your invitations.</p><button type="button">Continue with Google</button>';
const NOT_ADMIN = "<h1>Not allowed</h1><p>You aren't an admin.</p>";

// site: { routes, signin: "/login", away: where a signed-in account is sent
// from the sign-in page (or null to show it), session: the session
// endpoint's path, or null }. Serves on a free port of 127.0.0.1; resolves
// with its origin
export async function serveSite(t, { routes, signin, away = null, session = null }) {
  const find = matcherOf(routes);
  const COOKIE = "apps-session";
  const server = createServer((req, res) => {
    const url = new URL(req.url, "http://localhost"), path = url.pathname.replace(/\/+$/, "") || "/";
    const who = (req.headers.cookie ?? "").split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1) ?? null;
    const html = (status, title, body, headers = {}) => { res.writeHead(status, { "content-type": "text/html; charset=utf-8", ...headers }); res.end(htmlPage(title, body)); };
    const go = (to) => { res.writeHead(302, { location: to }); res.end(); };
    if (session && path === session) {
      res.writeHead(who ? 200 : 401, { "content-type": "application/json" });
      res.end(JSON.stringify(who ? { user: { id: `${who}-1`, email: emailOf(who) } } : null));
      return;
    }
    if (path === signin && req.method === "POST") {
      let body = "";
      req.on("data", (c) => { body += c; });
      req.on("end", () => {
        const sent = new URLSearchParams(body), to = url.searchParams.get("redirect") || "/";
        if (sent.get("password") !== PASSWORD) return html(401, "Sign in", `<h1>Sign in</h1><p>Wrong password.</p>${form(req.url)}`);
        res.writeHead(303, { location: to.startsWith("/") && !to.startsWith("//") ? to : "/", "set-cookie": `${COOKIE}=${whoOf(sent.get("email"))}; Path=/; HttpOnly; SameSite=Lax` });
        res.end();
      });
      return;
    }
    const route = find(path);
    if (!route) return html(404, "Not found", "<h1>Page not found</h1>");
    if (route.redirect) return go(route.redirect);
    if (route.status >= 400) return html(route.status, "Error", "<h1>Something went wrong</h1>");
    if (route.path === signin) {
      if (who && away) return go(away);
      const to = url.searchParams.get("redirect") ?? "/";
      return html(200, route.title, `<h1>${esc(route.title)}</h1>${form(`${signin}?redirect=${encodeURIComponent(to)}`)}${navOf(route, routes)}`);
    }
    if (route.need && !who) {
      if (route.gate) return html(200, route.title, `<h1>${esc(route.title)}</h1>${GATE}`);
      return go(`${signin}?redirect=${encodeURIComponent(path)}`);
    }
    if (route.need === "admin" && who !== "admin") return html(200, "Not allowed", NOT_ADMIN);
    return html(200, route.title, `<h1>${esc(route.title)}</h1><p>The ${esc(route.title.toLowerCase())} page.</p>${navOf(route, routes)}`);
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => new Promise((done) => { server.closeAllConnections?.(); server.close(() => done()); }));
  return `http://127.0.0.1:${server.address().port}`;
}

// A single-page app's files for Vite: index.html and src/main.js, which
// draws each route in the browser. The session is kept in localStorage under
// a Supabase-like key; a visitor at a signed-in page is moved to the sign-in
// page with history.replaceState, as a client router does (a `late` route
// draws first and sends it 400 ms later). An address no
// route matches shows the app's own not-found screen, with HTTP 200.
// site: { routes, signin, away }
export function spaFiles({ routes, signin, away = null }) {
  const table = routes.map(({ path, title, links = [], need = null, redirect = null, late = false }) => ({ path, title, links, need, redirect, late, re: path.includes(":") ? routeMatcher(path).source : null }));
  const main = `// The app in the browser: a route table and a small client router
const ROUTES = ${JSON.stringify(table)};
const SIGNIN = ${JSON.stringify(signin)}, AWAY = ${JSON.stringify(away)};
const KEY = "sb-apps-auth-token";
const NOT_ADMIN = ${JSON.stringify(NOT_ADMIN)};
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const session = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
const find = (path) => ROUTES.find((r) => !r.re && r.path === path) ?? ROUTES.find((r) => r.re && new RegExp(r.re).test(path));
const titleOf = (to) => ROUTES.find((r) => r.path === to)?.title ?? to.split("/").filter(Boolean).at(-1) ?? "Home";
const root = document.getElementById("root");
function go(to, replace = false) { history[replace ? "replaceState" : "pushState"](null, "", to); draw(); }
function draw() {
  const path = location.pathname.replace(/\\/+$/, "") || "/", user = session()?.user ?? null;
  const route = find(path);
  document.title = route?.title ?? "Not found";
  if (!route) { root.innerHTML = "<h1>404</h1><p>Oops! Page not found</p>"; return; }
  if (route.redirect) return go(route.redirect, true);
  if (route.path === SIGNIN) {
    if (user && AWAY) return go(AWAY, true);
    root.innerHTML = '<h1>' + esc(route.title) + '</h1><form><label>Email <input type="email" name="email"></label><label>Password <input type="password" name="password"></label><button type="submit">Sign in</button></form>';
    root.querySelector("form").addEventListener("submit", (e) => {
      e.preventDefault();
      const email = e.target.email.value;
      if (e.target.password.value !== ${JSON.stringify(PASSWORD)}) return;
      localStorage.setItem(KEY, JSON.stringify({ access_token: "local", user: { id: email, email, role: /^admin/i.test(email) ? "admin" : "member" } }));
      go(new URLSearchParams(location.search).get("redirect") || AWAY || "/", true);
    });
    return;
  }
  // A page that checks the session only once it has drawn (late), as an
  // effect after the first render does: drawn, then sent to sign in
  if (route.need && !user && route.late) {
    root.innerHTML = '<h1>' + esc(route.title) + '</h1>';
    setTimeout(() => { if (!session()?.user && (location.pathname.replace(/\\/+$/, "") || "/") === path) go(SIGNIN + "?redirect=" + encodeURIComponent(path), true); }, 400);
    return;
  }
  if (route.need && !user) return go(SIGNIN + "?redirect=" + encodeURIComponent(path), true);
  if (route.need === "admin" && user.role !== "admin") { root.innerHTML = NOT_ADMIN; return; }
  root.innerHTML = '<h1>' + esc(route.title) + '</h1><p>The ' + esc(route.title.toLowerCase()) + ' page.</p><nav>' + route.links.map((to) => '<a href="' + esc(to) + '">' + esc(titleOf(to)) + '</a>').join(" ") + '</nav>';
}
document.addEventListener("click", (e) => {
  const a = e.target.closest("a[href^='/']");
  if (!a || e.metaKey || e.ctrlKey) return;
  e.preventDefault();
  go(a.getAttribute("href"));
});
addEventListener("popstate", draw);
draw();
`;
  return {
    "index.html": '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>App</title></head><body><div id="root"></div><script type="module" src="/src/main.js"></script></body></html>\n',
    "src/main.js": main,
  };
}

// What a person does in a sign-in window: types an email and the password
// and signs in, as who
export async function typeSignin(page, who) {
  await page.locator("input[type=password]").waitFor({ timeout: 15000 });
  await page.fill("input[type=email]", emailOf(who));
  await page.fill("input[type=password]", PASSWORD);
  await page.click("button[type=submit]");
}

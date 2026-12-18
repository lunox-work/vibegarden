// 5. A larger product in a pnpm monorepo: the web app in apps/web, routed
// with TanStack Router's file routes, an API in apps/api and a shared UI
// package. Two dozen pages, nested four deep, with pages by id in the
// signed-in app and under billing; a labs area nothing links to, with a
// page under it; a page the server no longer has (HTTP 404); a status page
// that moved to the changelog; an invitation that offers a provider sign-in
// on the page itself; and a staff area, which only a staff account opens.
import { serveSite, writeApp } from "./site.mjs";

const routes = [
  { path: "/", title: "Home", links: ["/features", "/pricing", "/changelog", "/sign-in", "/app"] },
  { path: "/features", title: "Features", links: ["/features/automations", "/features/reports"] },
  { path: "/features/automations", title: "Automations", links: ["/features"] },
  { path: "/features/reports", title: "Reports", links: ["/features"] },
  { path: "/pricing", title: "Pricing", links: ["/sign-up"] },
  { path: "/changelog", title: "Changelog", links: ["/changelog/2-0"] },
  { path: "/changelog/:version", title: "A release", links: ["/changelog"] },
  { path: "/labs", title: "Labs", links: ["/labs/experiments"] },
  { path: "/labs/experiments", title: "Experiments", links: ["/labs"] },
  { path: "/legacy", title: "Legacy", status: 404 },
  { path: "/status", title: "Status", redirect: "/changelog" },
  { path: "/sign-in", title: "Sign in", links: ["/sign-up"] },
  { path: "/sign-up", title: "Sign up", links: ["/sign-in"] },
  { path: "/invite", title: "Invitation", links: ["/app"], need: "member", gate: true },
  { path: "/app", title: "Overview", links: ["/app/inbox", "/app/reports", "/settings"], need: "member" },
  { path: "/app/inbox", title: "Inbox", links: ["/app/inbox/t-1"], need: "member" },
  { path: "/app/inbox/:threadId", title: "A thread", links: ["/app/inbox"], need: "member" },
  { path: "/app/reports", title: "Reports", links: ["/app"], need: "member" },
  { path: "/settings", title: "Settings", links: ["/settings/profile", "/settings/billing"], need: "member" },
  { path: "/settings/profile", title: "Profile", links: ["/settings"], need: "member" },
  { path: "/settings/billing", title: "Billing", links: ["/settings/billing/invoices/inv-7"], need: "member" },
  { path: "/settings/billing/invoices/:invoiceId", title: "An invoice", links: ["/settings/billing"], need: "member" },
  { path: "/staff", title: "Staff", links: ["/staff/queue"], need: "admin" },
  { path: "/staff/queue", title: "Queue", links: ["/staff"], need: "admin" },
];

// TanStack's spelling: $param, and a flat file name with dots
const tanstackPath = (path) => path.replace(/:(\w+)/g, "$$$1");
const fileOf = (path) => (path === "/" ? "index" : path.slice(1).replace(/:(\w+)/g, "$$$1").replaceAll("/", "."));
const routeFile = (r) => `import { createFileRoute } from "@tanstack/react-router";\nimport { Page } from "@acme/ui";\nexport const Route = createFileRoute("${tanstackPath(r.path)}")({ component: () => <Page title="${r.title}" /> });\n`;

export default {
  name: "monorepo",
  title: "Monorepo product",
  stack: "pnpm workspace, TanStack Router file routes in apps/web, an API and a UI package",
  host: "proxy",
  async write(root) {
    await writeApp(root, {
      "package.json": { name: "acme", private: true },
      "pnpm-workspace.yaml": "packages:\n  - apps/*\n  - packages/*\n",
      "apps/api/package.json": { name: "@acme/api", private: true, dependencies: { express: "4" } },
      "apps/api/src/server.ts": 'import express from "express";\nconst app = express();\napp.get("/api/threads", (req, res) => res.json([]));\napp.get("/api/invoices/:id", (req, res) => res.json({}));\napp.listen(4000);\n',
      "apps/web/package.json": { name: "@acme/web", private: true, type: "module", dependencies: { react: "19", "react-dom": "19", "@tanstack/react-router": "1", "@acme/ui": "workspace:*" }, devDependencies: { vite: "6" } },
      "apps/web/src/routes/__root.tsx": 'import { createRootRoute, Outlet } from "@tanstack/react-router";\nexport const Route = createRootRoute({ component: () => <Outlet /> });\n',
      ...Object.fromEntries(routes.map((r) => [`apps/web/src/routes/${fileOf(r.path)}.tsx`, routeFile(r)])),
      "apps/web/src/lib/session.ts": 'export function useSession() { return fetch("/api/auth/session").then((r) => r.json()); }\n',
      "packages/ui/package.json": { name: "@acme/ui", private: true, main: "src/index.tsx" },
      "packages/ui/src/index.tsx": "export const Page = ({ title }) => <main><h1>{title}</h1></main>;\n",
    });
  },
  serve: (t) => serveSite(t, { routes, signin: "/sign-in" }),
  signins: [{ who: "member", path: "/app" }],
  // The staff area is on Staff's tree alone, pending there: no staff sign-in
  expected: {
    guest: {
      opened: ["/", "/changelog", "/changelog/:version", "/features", "/features/automations", "/features/reports", "/pricing", "/sign-in", "/sign-up"],
      pending: ["/app", "/app/inbox", "/app/inbox/:threadId", "/app/reports", "/invite", "/settings", "/settings/billing", "/settings/billing/invoices/:invoiceId", "/settings/profile", "/status"],
      fallen: { "/legacy": "failed" },
      sapling: ["/labs", "/labs/experiments"],
    },
    member: {
      // Member can open /invite by address. No link leads to it, but
      // Visitor's sign-in gate keeps it on the one tree
      opened: ["/", "/app", "/app/inbox", "/app/inbox/:threadId", "/app/reports", "/changelog", "/changelog/:version", "/features", "/features/automations", "/features/reports", "/invite", "/pricing", "/settings", "/settings/billing", "/settings/billing/invoices/:invoiceId", "/settings/profile", "/sign-in", "/sign-up"],
      pending: ["/status"],
      fallen: { "/legacy": "failed" },
      sapling: ["/labs", "/labs/experiments"],
    },
    staff: {
      opened: [],
      pending: ["/", "/app", "/app/inbox", "/app/inbox/:threadId", "/app/reports", "/changelog", "/changelog/:version", "/features", "/features/automations", "/features/reports", "/invite", "/pricing", "/settings", "/settings/billing", "/settings/billing/invoices/:invoiceId", "/settings/profile", "/sign-in", "/sign-up", "/staff", "/staff/queue", "/status"],
      // Staff has no browser observations yet. What lies on the ground is
      // the one tree's: still pending, on the sapling and the fallen piece
      fallen: { "/legacy": "under" },
      sapling: ["/labs", "/labs/experiments"],
    },
  },
};

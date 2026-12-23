// A TanStack Start app as Lovable writes them since May 2026, for the demo
// suite (run.mjs), pictured as in a builder's preview: the browser decides who
// sees a page, and its server asks the backend for data with what the person's
// browser sends it, a token in a header (projects) or the session's cookie
// (invoices, orders). So a demo login opens its pages, and the backend would
// hear the made-up session if the app's server were told it (src/demo/apart.mjs).
// Served by its own dev server, with packages of its own (React 19, Vite 7)
import { spawn } from "node:child_process";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { freePort } from "../../src/util.mjs";

export const START_PACKAGES = ["@supabase/ssr@0", "@supabase/supabase-js@2", "@tanstack/react-router@1", "@tanstack/react-start@1", "@vitejs/plugin-react@5", "react@19", "react-dom@19", "vite@7"];

// serve for tryApp (test/corpus/open.mjs)
export const serveStart = (modules) => async ({ repo }) => {
  const port = await freePort(), url = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, [join(modules, "vite/bin/vite.js"), "dev", "--port", String(port), "--strictPort", "--host", "127.0.0.1"], { cwd: repo, stdio: "ignore" });
  for (const until = Date.now() + 60000; !(await fetch(url).then((r) => r.ok, () => false));) {
    if (Date.now() > until || child.exitCode !== null) { child.kill("SIGKILL"); throw new Error("its dev server didn't start"); }
    await delay(200);
  }
  return { url, close: () => child.kill("SIGKILL") };
};

const S = '"{{API}}", "anon-key"';
export const START = {
  name: "tanstack-start-preview", stack: "Lovable's newer stack: TanStack Start, a browser-side guard, server functions with the person's token or cookie", members: ["member"], member: ["/dashboard", "/projects", "/invoices"], admin: [], kept: [],
  files: {
    "package.json": JSON.stringify({ name: "app", private: true, type: "module", scripts: { dev: "vite dev" }, dependencies: { react: "19", "react-dom": "19", "@tanstack/react-router": "1", "@tanstack/react-start": "1", "@supabase/supabase-js": "2", "@supabase/ssr": "0" }, devDependencies: { vite: "7", "@vitejs/plugin-react": "5" } }),
    "vite.config.js": 'import { tanstackStart } from "@tanstack/react-start/plugin/vite";\nimport react from "@vitejs/plugin-react";\nexport default { plugins: [tanstackStart(), react()] };\n',
    "src/router.tsx": 'import { createRouter } from "@tanstack/react-router";\nimport { routeTree } from "./routeTree.gen";\nexport const getRouter = () => createRouter({ routeTree });\n',
    "src/integrations/supabase/client.ts": `import { createClient } from "@supabase/supabase-js";\nexport const supabase = createClient(${S}, { auth: { storage: typeof window !== "undefined" ? localStorage : undefined, persistSession: true, autoRefreshToken: true } });\n`,
    "src/integrations/supabase/server.ts": `import { createServerClient } from "@supabase/ssr";\nimport { getCookies } from "@tanstack/react-start/server";\nexport const onServer = () => createServerClient(${S}, { cookies: { getAll: () => Object.entries(getCookies()).map(([name, value]) => ({ name, value })), setAll() {} } });\n`,
    "src/lib/data.ts": `import { createMiddleware, createServerFn } from "@tanstack/react-start";
import { getRequestHeader } from "@tanstack/react-start/server";
import { supabase } from "../integrations/supabase/client";
import { onServer } from "../integrations/supabase/server";
const withToken = createMiddleware({ type: "function" }).client(async ({ next }) => { const { data } = await supabase.auth.getSession(); return next({ headers: data.session ? { Authorization: \`Bearer \${data.session.access_token}\` } : {} }); });
export const getProjects = createServerFn({ method: "GET" }).middleware([withToken]).handler(async () => { const r = await fetch("{{API}}/rest/v1/projects", { headers: { authorization: getRequestHeader("authorization") ?? "none" } }); return (await r.json()) as { id: string; name: string }[]; });
export const getInvoices = createServerFn({ method: "GET" }).handler(async () => { const { data } = await onServer().from("invoices").select("*"); return (data ?? []) as { id: string }[]; });
export const getOrders = createServerFn({ method: "GET" }).handler(async () => { const { data } = await onServer().from("orders").select("*"); return (data ?? []) as { id: string }[]; });
`,
    "src/routes/__root.tsx": 'import { createRootRoute, HeadContent, Outlet, Scripts } from "@tanstack/react-router";\nexport const Route = createRootRoute({ component: () => <html><head><HeadContent /></head><body><Outlet /><Scripts /></body></html> });\n',
    "src/routes/index.tsx": 'import { createFileRoute, Link } from "@tanstack/react-router";\nexport const Route = createFileRoute("/")({ component: () => <main><h1>Home page</h1><Link to="/dashboard">Dashboard</Link></main> });\n',
    "src/routes/auth.tsx": 'import { createFileRoute } from "@tanstack/react-router";\nexport const Route = createFileRoute("/auth")({ component: () => <main><h1>Welcome back</h1><form><input type="email" /><input type="password" /><button>Log in</button></form></main> });\n',
    "src/routes/orders.tsx": 'import { createFileRoute } from "@tanstack/react-router";\nimport { getOrders } from "../lib/data";\nexport const Route = createFileRoute("/orders")({ loader: () => getOrders(), component: function Orders() { const rows = Route.useLoaderData(); return <main><h1>Orders page</h1><p>{rows.length} orders</p></main>; } });\n',
    "src/routes/_authenticated/route.tsx": 'import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";\nimport { supabase } from "../../integrations/supabase/client";\nexport const Route = createFileRoute("/_authenticated")({ ssr: false, beforeLoad: async () => { const { data, error } = await supabase.auth.getUser(); if (error || !data.user) throw redirect({ to: "/auth" }); return { user: data.user }; }, component: () => <Outlet /> });\n',
    "src/routes/_authenticated/dashboard.tsx": 'import { createFileRoute } from "@tanstack/react-router";\nexport const Route = createFileRoute("/_authenticated/dashboard")({ component: function Dashboard() { const { user } = Route.useRouteContext(); return <main><h1>Dashboard page</h1><p>Signed in as {user.email}</p></main>; } });\n',
    ".env": "VITE_SUPABASE_URL={{API}}\n",
    "src/routes/_authenticated/invoices.tsx": 'import { createFileRoute } from "@tanstack/react-router";\nimport { getInvoices } from "../../lib/data";\nexport const Route = createFileRoute("/_authenticated/invoices")({ loader: () => getInvoices(), component: function Invoices() { const rows = Route.useLoaderData(); return <main><h1>Invoices page</h1><p>{rows.length} invoices</p></main>; } });\n',
    "src/routes/_authenticated/projects.tsx": 'import { createFileRoute } from "@tanstack/react-router";\nimport { useEffect, useState } from "react";\nimport { getProjects } from "../../lib/data";\nexport const Route = createFileRoute("/_authenticated/projects")({ component: function Projects() { const [rows, setRows] = useState<{ id: string }[] | null>(null); useEffect(() => { getProjects().then(setRows); }, []); return <main><h1>Projects page</h1><p>{rows ? `${rows.length} projects` : "Loading"}</p></main>; } });\n',
  },
};

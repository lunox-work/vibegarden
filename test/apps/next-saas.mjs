// 4. A SaaS in Next.js's App Router: route groups for the marketing pages
// and the signed-in app, layouts, a page by its id with a settings page under
// it, docs under a catch-all, and API routes that aren't pages. The session
// is a cookie with a session endpoint (/api/auth/get-session, as Better Auth
// has), and a signed-in account is sent from /sign-in to /projects. An
// invitation page offers a provider sign-in to a visitor on the page itself.
// Projects have an owner and collaborators in the code, so the garden adds
// those as journeys it can't picture yet.
import { serveSite, writeApp } from "./site.mjs";

const routes = [
  { path: "/", title: "Home", links: ["/pricing", "/blog", "/docs/getting-started", "/sign-in", "/projects"], file: "(marketing)/page.tsx" },
  { path: "/pricing", title: "Pricing", links: ["/sign-in"], file: "(marketing)/pricing/page.tsx" },
  { path: "/blog", title: "Blog", links: ["/blog/launch-week"], file: "(marketing)/blog/page.tsx" },
  { path: "/blog/:slug", title: "A post", links: ["/blog"], file: "(marketing)/blog/[slug]/page.tsx" },
  { path: "/docs/:slug*", title: "Docs", links: ["/"], file: "(marketing)/docs/[...slug]/page.tsx" },
  { path: "/sign-in", title: "Sign in", links: ["/"], file: "sign-in/page.tsx" },
  { path: "/invite", title: "Invitation", links: ["/projects"], need: "member", gate: true, file: "invite/page.tsx" },
  { path: "/projects", title: "Projects", links: ["/projects/p-1", "/account"], need: "member", file: "(app)/projects/page.tsx" },
  { path: "/projects/:id", title: "A project", links: ["/projects", "/projects/p-1/settings"], need: "member", file: "(app)/projects/[id]/page.tsx" },
  { path: "/projects/:id/settings", title: "Project settings", links: ["/projects/p-1"], need: "member", file: "(app)/projects/[id]/settings/page.tsx" },
  { path: "/account", title: "Account", links: ["/projects"], need: "member", file: "(app)/account/page.tsx" },
];

const page = (title) => `export default function Page() { return <h1>${title}</h1>; }\n`;

export default {
  name: "next-saas",
  title: "Next.js SaaS",
  stack: "Next.js App Router, a cookie session with a session endpoint, owner and collaborator in the code",
  host: "proxy",
  async write(root) {
    await writeApp(root, {
      "package.json": { name: "next-saas", private: true, dependencies: { next: "15", react: "19", "react-dom": "19", "better-auth": "1" } },
      "next.config.mjs": "export default {};\n",
      "app/layout.tsx": "export default function RootLayout({ children }) { return <html><body>{children}</body></html>; }\n",
      "app/(app)/layout.tsx": 'import { redirect } from "next/navigation";\nimport { getSession } from "@/lib/auth";\nexport default async function AppLayout({ children }) {\n  if (!(await getSession())) redirect("/sign-in");\n  return <section>{children}</section>;\n}\n',
      ...Object.fromEntries(routes.map((r) => [`app/${r.file}`, page(r.title)])),
      "app/api/auth/[...all]/route.ts": 'import { auth } from "@/lib/auth";\nexport const { GET, POST } = auth.handler;\n',
      "app/api/projects/route.ts": 'export async function GET() { return Response.json([]); }\n',
      "lib/auth.ts": 'import { betterAuth } from "better-auth";\nexport const auth = betterAuth({});\nexport const getSession = () => auth.api.getSession();\n',
      "lib/auth-client.ts": 'import { createAuthClient } from "better-auth/react";\nexport const authClient = createAuthClient();\n',
      "lib/projects.ts": "export type Project = { id: string; name: string; ownerId: string; collaborators: string[] };\nexport const canEdit = (project: Project, userId: string) => project.ownerId === userId || project.collaborators.includes(userId);\n",
      "middleware.ts": 'export { auth as middleware } from "@/lib/auth";\nexport const config = { matcher: ["/projects/:path*", "/account"] };\n',
    });
  },
  serve: (t) => serveSite(t, { routes, signin: "/sign-in", away: "/projects", session: "/api/auth/get-session" }),
  signins: [{ who: "member", path: "/projects" }],
  expected: {
    guest: {
      opened: ["/", "/blog", "/blog/:slug", "/docs/:slug*", "/pricing", "/sign-in"],
      pending: ["/account", "/invite", "/projects", "/projects/:id", "/projects/:id/settings"],
      fallen: {},
      sapling: [],
    },
    member: {
      // No link leads to /invite, but a visitor sent to sign in there holds it
      // up on the one tree: in leaf, without a vein
      opened: ["/", "/account", "/blog", "/blog/:slug", "/docs/:slug*", "/invite", "/pricing", "/projects", "/projects/:id", "/projects/:id/settings"],
      pending: ["/sign-in"],
      fallen: {},
      sapling: [],
    },
    owner: {
      opened: [],
      pending: ["/", "/account", "/blog", "/blog/:slug", "/docs/:slug*", "/invite", "/pricing", "/projects", "/projects/:id", "/projects/:id/settings", "/sign-in"],
      fallen: {},
      sapling: [],
    },
    collaborator: {
      opened: [],
      pending: ["/", "/account", "/blog", "/blog/:slug", "/docs/:slug*", "/invite", "/pricing", "/projects", "/projects/:id", "/projects/:id/settings", "/sign-in"],
      fallen: {},
      sapling: [],
    },
  },
};

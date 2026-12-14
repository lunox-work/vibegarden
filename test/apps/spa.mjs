// 3. A single-page app as an app builder (Lovable) makes it: Vite, React
// Router in code, a Supabase-style session kept in the browser's storage,
// with the garden inside the app through the Vite plugin. The browser is
// moved by the app itself: a visitor at a signed-in page is sent to /auth,
// a signed-in account at /auth to /dashboard, and /old-pricing to /pricing;
// /friends draws first and sends a visitor away 400 ms later.
// An address no route matches shows the app's own not-found screen. An
// admin area, which only an admin's sign-in opens.
import { spaFiles, writeApp } from "./site.mjs";

const routes = [
  { path: "/", title: "Home", links: ["/features", "/pricing", "/blog", "/auth", "/dashboard"], component: "Index" },
  { path: "/features", title: "Features", links: ["/pricing"], component: "Features" },
  { path: "/pricing", title: "Pricing", links: ["/auth"], component: "Pricing" },
  { path: "/old-pricing", title: "Old pricing", redirect: "/pricing", component: "OldPricing" },
  { path: "/blog", title: "Blog", links: ["/blog/first-post"], component: "Blog" },
  { path: "/blog/:slug", title: "A post", links: ["/blog"], component: "Post" },
  { path: "/auth", title: "Sign in", component: "Auth" },
  { path: "/dashboard", title: "Dashboard", links: ["/projects/42", "/settings", "/friends", "/admin"], need: "member", component: "Dashboard" },
  { path: "/projects/:id", title: "A project", links: ["/dashboard"], need: "member", component: "Project" },
  { path: "/settings", title: "Settings", links: ["/dashboard"], need: "member", component: "Settings" },
  // Checks the session only after it has drawn: a visitor sees it a moment
  { path: "/friends", title: "Friends", links: ["/dashboard"], need: "member", late: true, component: "Friends" },
  { path: "/admin", title: "Admin", links: ["/admin/users"], need: "admin", component: "Admin" },
  { path: "/admin/users", title: "Users", links: ["/admin"], need: "admin", component: "AdminUsers" },
];

const app = [
  'import { BrowserRouter, Routes, Route } from "react-router-dom";',
  ...routes.map((r) => `import ${r.component} from "./pages/${r.component}";`),
  'import NotFound from "./pages/NotFound";',
  "const App = () => (",
  "  <BrowserRouter>",
  "    <Routes>",
  ...routes.map((r) => `      <Route path="${r.path}" element={<${r.component} />} />`),
  '      <Route path="*" element={<NotFound />} />',
  "    </Routes>",
  "  </BrowserRouter>",
  ");",
  "export default App;",
  "",
].join("\n");

export default {
  name: "spa",
  title: "App-builder SPA",
  stack: "Vite and React Router, a session in the browser's storage, the garden in the app",
  host: "vite",
  async write(root) {
    await writeApp(root, {
      "package.json": { name: "spa", private: true, type: "module", dependencies: { react: "18", "react-dom": "18", "react-router-dom": "6", "@supabase/supabase-js": "2" }, devDependencies: { vite: "6" } },
      "src/App.tsx": app,
      ...Object.fromEntries([...routes.map((r) => [r.component, r.title]), ["NotFound", "Page not found"]].map(([c, title]) => [`src/pages/${c}.tsx`, `export default function ${c}() { return <h1>${title}</h1>; }\n`])),
      "src/integrations/supabase/client.ts": 'import { createClient } from "@supabase/supabase-js";\nexport const supabase = createClient("http://127.0.0.1:54321", "anon");\n',
      "src/hooks/useSession.ts": 'import { useEffect, useState } from "react";\nimport { supabase } from "../integrations/supabase/client";\nexport function useSession() {\n  const [session, setSession] = useState(null);\n  useEffect(() => { supabase.auth.getSession().then(({ data }) => setSession(data.session)); }, []);\n  return session;\n}\n',
      ...spaFiles({ routes, signin: "/auth", away: "/dashboard" }),
    });
  },
  signins: [{ who: "member", path: "/dashboard" }, { who: "admin", path: "/admin" }],
  // The garden is in the app, so the browser the person is signed in with
  // is the garden's too: Member's sign-in is taken from it, with no click
  borrows: { who: "member", path: "/dashboard" },
  // Then, told not to use it, the garden shows the app's own sign-in over
  // itself, and takes the sign-in made there
  sheets: true,
  // A redirect anywhere but a sign-in is the app working as built: pending,
  // with where it went. The Visitor's signed-in pages are pending once
  // Member opens them. The admin area is on Admin's tree alone
  expected: {
    guest: {
      opened: ["/", "/auth", "/blog", "/blog/:slug", "/features", "/pricing"],
      pending: ["/dashboard", "/friends", "/old-pricing", "/projects/:id", "/settings"],
      fallen: {},
      sapling: [],
    },
    member: {
      opened: ["/", "/blog", "/blog/:slug", "/dashboard", "/features", "/friends", "/pricing", "/projects/:id", "/settings"],
      pending: ["/auth", "/old-pricing"],
      fallen: {},
      sapling: [],
    },
    admin: {
      opened: ["/", "/admin", "/admin/users", "/blog", "/blog/:slug", "/dashboard", "/features", "/friends", "/pricing", "/projects/:id", "/settings"],
      pending: ["/auth", "/old-pricing"],
      fallen: {},
      sapling: [],
    },
  },
};

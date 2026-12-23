// Small apps that sign people in the ways app builders and coding agents
// write it, each with the real library: what a demo login is tried on
// (test/demo/run.mjs, npm run test:demo). Every one has pages a visitor is
// sent away from and, where it knows roles, an admin's page a member is
// kept out of. members: the kinds of people its code tells apart, each a
// journey in Member's place. {{API}} is the address of a backend that knows nobody.
// Spec: docs/specs/2026-12-17-demo-login-design.md
const html = '<!doctype html><html><head><title>App</title></head><body><div id="root"></div><script type="module" src="/src/main.tsx"></script></body></html>\n';
const main = (wrap = "<App />", imports = "") => `import { createRoot } from "react-dom/client";\nimport App from "./App";\n${imports}\ncreateRoot(document.getElementById("root")!).render(${wrap});\n`;
const page = (name, body = "") => `export default function ${name}() { ${body} return <main><h1>${name} page</h1><a href="/settings">Settings</a></main>; }\n`;
const LOGIN = 'export default function Login() { return <main><h1>Welcome back</h1><form><input type="email" /><input type="password" /><button>Log in</button></form></main>; }\n';
const pages = { "src/pages/Home.tsx": page("Home"), "src/pages/Login.tsx": LOGIN, "src/pages/Dashboard.tsx": page("Dashboard"), "src/pages/Settings.tsx": page("Settings"), "src/pages/Admin.tsx": page("Admin") };
const imports = ["Home", "Login", "Dashboard", "Settings", "Admin"].map((n) => `import ${n} from "./pages/${n}";`).join("\n");
const react = (dependencies) => JSON.stringify({ name: "app", private: true, type: "module", dependencies: { react: "18", "react-dom": "18", "react-router-dom": "6", ...dependencies }, devDependencies: { vite: "6" } });
// The usual routes, the signed-in ones inside guard, the admin's in admin
const routed = (guard, admin, { before = "", top = "", extra = "" } = {}) => `import { BrowserRouter, Routes, Route, Navigate, Outlet, useNavigate, useLocation } from "react-router-dom";
${imports}
${before}
export default function App() {
  ${top}
  return <BrowserRouter><Routes>
    <Route path="/" element={<Home />} />
    <Route path="/login" element={<Login />} />
    <Route path="/home" element={<Navigate to="/" replace />} />
    <Route path="/dashboard" element={<${guard}><Dashboard /></${guard}>} />
    <Route path="/settings" element={<${guard}><Settings /></${guard}>} />
    <Route path="/admin" element={<${admin}><Admin /></${admin}>} />
    ${extra}
  </Routes></BrowserRouter>;
}
`;
const supabase = { "src/integrations/supabase/client.ts": 'import { createClient } from "@supabase/supabase-js";\nimport type { Database } from "./types";\nexport const supabase = createClient<Database>("{{API}}", "anon-key", { auth: { storage: localStorage, persistSession: true, autoRefreshToken: true } });\n' };
const table = (name, columns, relationships = "[]") => `${name}: { Row: { ${columns} }; Insert: {}; Update: {}; Relationships: ${relationships} }`;
const database = (tables, { enums = "", functions = "" } = {}) => `export type Json = string | number | boolean | null;\nexport type Database = { public: { Tables: { ${tables.join("; ")} }; Views: {}; Functions: { ${functions} }; Enums: { ${enums} }; CompositeTypes: {} } };\nexport type Tables<T extends keyof Database["public"]["Tables"]> = Database["public"]["Tables"][T]["Row"];\n`;
const EVERY = ["/dashboard", "/settings"];
const app = (name, stack, files, more = {}) => ({ name, stack, files: { "index.html": html, "src/main.tsx": main(), ...pages, ...files }, member: EVERY, admin: [...EVERY, "/admin"], kept: ["/admin"], ...more });

export const APPS = [
  app("supabase-profile", "Lovable: a Supabase context with a profile, onboarding, a role under another name, guards that don't wait for the profile", {
    "package.json": react({ "@supabase/supabase-js": "2" }), ...supabase,
    "src/integrations/supabase/types.ts": database([table("profiles", 'id: string; email: string; full_name: string | null; user_type: string; focus_area: string | null; city: string | null; onboarding_completed: boolean | null; created_at: string')]),
    "src/contexts/AuthContext.tsx": `import React, { createContext, useContext, useEffect, useState } from "react";
import { User, Session } from "@supabase/supabase-js";
import { supabase } from "../integrations/supabase/client";
interface Profile { id: string; email: string; full_name?: string; user_type: "client" | "coach" | "admin"; focus_area?: string; onboarding_completed: boolean }
interface AuthContextType { user: User | null; session: Session | null; profile: Profile | null; loading: boolean; profileLoading: boolean; signOut: () => Promise<void>; updateProfile: (p: Partial<Profile>) => Promise<{ error: Error | null }> }
const AuthContext = createContext<AuthContextType | undefined>(undefined);
export const useAuth = () => { const c = useContext(AuthContext); if (!c) throw new Error("useAuth must be used within an AuthProvider"); return c; };
export const AuthProvider = ({ children }: { children: React.ReactNode }) => {
  const [user, setUser] = useState<User | null>(null), [session, setSession] = useState<Session | null>(null), [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true), [profileLoading, setProfileLoading] = useState(false);
  const fetchProfile = async (id: string) => { setProfileLoading(true); const { data } = await supabase.from("profiles").select("*").eq("id", id).single(); setProfile(data as Profile); setProfileLoading(false); };
  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_e, s) => { setSession(s); setUser(s?.user ?? null); setLoading(false); if (s?.user) setTimeout(() => fetchProfile(s.user.id), 0); });
    return () => subscription.unsubscribe();
  }, []);
  return <AuthContext.Provider value={{ user, session, profile, loading, profileLoading, signOut: async () => {}, updateProfile: async () => ({ error: null }) }}>{children}</AuthContext.Provider>;
};
`,
    "src/main.tsx": main("<AuthProvider><App /></AuthProvider>", 'import { AuthProvider } from "./contexts/AuthContext";'),
    "src/App.tsx": routed("Client", "AdminRoute", { before: `import { useAuth } from "./contexts/AuthContext";
const Client = ({ children }: any) => { const { profile, loading } = useAuth(); if (loading) return null; if (!profile) return <Navigate to="/login" replace />; if (!profile.onboarding_completed) return <Navigate to="/login?step=1" replace />; return children; };
const AdminRoute = ({ children }: any) => { const { profile, loading } = useAuth(); if (loading) return null; if (!profile) return <Navigate to="/login" replace />; if (profile.user_type !== "admin") return <Navigate to="/" replace />; return children; };` }),
  }, { members: ["client", "coach"] }),
  app("supabase-roles-table", "Lovable: a user_roles table read through a has_role function, SQL migrations and no generated types", {
    "package.json": react({ "@supabase/supabase-js": "2" }), ...supabase, "src/integrations/supabase/types.ts": "export type Database = any;\n",
    "supabase/migrations/001.sql": "create type public.app_role as enum ('admin', 'moderator', 'user');\ncreate table public.profiles (id uuid primary key references auth.users(id) on delete cascade, display_name text, is_approved boolean not null default false, created_at timestamptz not null default now());\ncreate table public.user_roles (id uuid primary key default gen_random_uuid(), user_id uuid references auth.users(id) not null, role app_role not null, unique (user_id, role));\ncreate function public.has_role(_user_id uuid, _role app_role) returns boolean as $$ select true $$ language sql;\n",
    "src/hooks/useAuth.ts": `import { useEffect, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "../integrations/supabase/client";
export function useAuth() {
  const [user, setUser] = useState<User | null>(null); const [isAdmin, setIsAdmin] = useState(false); const [approved, setApproved] = useState(false); const [loading, setLoading] = useState(true);
  useEffect(() => { (async () => {
    const { data: { session } } = await supabase.auth.getSession();
    setUser(session?.user ?? null);
    if (session?.user) {
      const { data } = await supabase.rpc("has_role", { _user_id: session.user.id, _role: "admin" });
      setIsAdmin(!!data);
      const { data: profile } = await supabase.from("profiles").select("is_approved").eq("id", session.user.id).maybeSingle();
      setApproved(!!profile?.is_approved);
    }
    setLoading(false);
  })(); }, []);
  return { user, isAdmin, approved, loading };
}
`,
    "src/App.tsx": routed("Guard", "AdminGuard", { before: 'import { useAuth } from "./hooks/useAuth";\nconst Guard = ({ children }: any) => { const { user, approved, loading } = useAuth(); if (loading) return <p>Loading…</p>; return user && approved ? children : <Navigate to="/login" />; };\nconst AdminGuard = ({ children }: any) => { const { user, isAdmin, loading } = useAuth(); if (loading) return <p>Loading…</p>; return user && isAdmin ? children : <Navigate to="/login" />; };' }),
  }),
  app("supabase-roles-query", "Lovable: the role read from user_roles with a filter on it, in each guard", {
    "package.json": react({ "@supabase/supabase-js": "2" }), ...supabase,
    "src/integrations/supabase/types.ts": database([table("user_roles", 'id: string; user_id: string; role: Database["public"]["Enums"]["app_role"]'), table("profiles", "id: string; user_id: string; full_name: string | null")], { enums: 'app_role: "admin" | "user"' }),
    "src/App.tsx": routed("Guard", "AdminGuard", { before: `import { useEffect, useState } from "react";
import { supabase } from "./integrations/supabase/client";
const check = (role: string | null) => ({ children }: any) => {
  const [ok, setOk] = useState<boolean | null>(null);
  useEffect(() => { supabase.auth.getUser().then(async ({ data: { user } }) => {
    if (!user) return setOk(false);
    if (!role) return setOk(true);
    const { data } = await supabase.from("user_roles").select("role").eq("user_id", user.id).eq("role", role as any).maybeSingle();
    setOk(!!data);
  }); }, []);
  if (ok === null) return null;
  return ok ? children : <Navigate to="/login" replace />;
};
const Guard = check(null), AdminGuard = check("admin");` }),
  }),
  app("supabase-lists", "Lovable: orders in a list of cards with a page each, a page that breaks on a row, and a ban that shuts a person out", {
    "package.json": react({ "@supabase/supabase-js": "2" }), ...supabase,
    "src/integrations/supabase/types.ts": database([
      table("orders", 'id: string; user_id: string; title: string; total: number; status: Database["public"]["Enums"]["order_status"]; created_at: string'),
      table("order_items", "id: number; order_id: string; name: string; quantity: number", '[{ foreignKeyName: "order_items_order_id_fkey"; columns: ["order_id"]; isOneToOne: false; referencedRelation: "orders"; referencedColumns: ["id"] }]'),
      table("reports", "id: string; title: string"), table("user_bans", "id: string; user_id: string; reason: string"), table("user_roles", 'id: string; user_id: string; role: Database["public"]["Enums"]["app_role"]'),
    ], { enums: 'app_role: "admin" | "user"; order_status: "paid" | "pending" | "refunded"' }),
    "src/pages/Orders.tsx": `import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "../integrations/supabase/client";
export default function Orders() {
  const [orders, setOrders] = useState<any[] | null>(null);
  useEffect(() => { supabase.from("orders").select("*, order_items(name, quantity)").order("created_at", { ascending: false }).then(({ data }) => setOrders(data ?? [])); }, []);
  if (!orders) return <p>Loading…</p>;
  return <main><h1>Orders page</h1>{orders.length ? orders.map((o) => <article key={o.id}><h2><Link to={"/orders/" + o.id}>{o.title}</Link></h2><p>{o.status} · {o.total.toFixed(2)} · {o.order_items.length} items</p></article>) : <p>No orders yet</p>}</main>;
}
`,
    "src/pages/Order.tsx": `import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { supabase } from "../integrations/supabase/client";
export default function Order() {
  const { id } = useParams(), [order, setOrder] = useState<any>(null);
  useEffect(() => { supabase.from("orders").select("*").eq("id", id!).single().then(({ data }) => setOrder(data)); }, [id]);
  return order ? <main><h1>Order: {order.title}</h1><p>{order.status}</p></main> : <p>Loading…</p>;
}
`,
    // Its titles hold more than their type says: a made-up one breaks it
    "src/pages/Reports.tsx": `import { useEffect, useState } from "react";
import { supabase } from "../integrations/supabase/client";
const quarter = (title: string) => title.split(": ")[1].trim();
export default function Reports() {
  const [reports, setReports] = useState<any[] | null>(null);
  useEffect(() => { supabase.from("reports").select("*").then(({ data }) => setReports(data ?? [])); }, []);
  if (!reports) return <p>Loading…</p>;
  return <main><h1>Reports page</h1>{reports.map((r) => <p key={r.id}>{quarter(r.title)}</p>)}{!reports.length && <p>No reports yet</p>}</main>;
}
`,
    "src/App.tsx": routed("Guard", "AdminGuard", { before: `import { useEffect, useState } from "react";
import { supabase } from "./integrations/supabase/client";
import Orders from "./pages/Orders";
import Order from "./pages/Order";
import Reports from "./pages/Reports";
const check = (role: string | null) => ({ children }: any) => {
  const [ok, setOk] = useState<boolean | null>(null);
  useEffect(() => { supabase.auth.getUser().then(async ({ data: { user } }) => {
    if (!user) return setOk(false);
    const { data: bans } = await supabase.from("user_bans").select("id").eq("user_id", user.id);
    if (bans?.length) return setOk(false);
    if (!role) return setOk(true);
    const { data } = await supabase.from("user_roles").select("role").eq("user_id", user.id).eq("role", role as any);
    setOk(!!data?.length);
  }); }, []);
  if (ok === null) return null;
  return ok ? children : <Navigate to="/login" replace />;
};
const Guard = check(null), AdminGuard = check("admin");`, extra: '<Route path="/orders" element={<Guard><Orders /></Guard>} />\n    <Route path="/orders/:id" element={<Guard><Order /></Guard>} />\n    <Route path="/reports" element={<Guard><Reports /></Guard>} />' }),
  }, { member: [...EVERY, "/orders", "/orders/:id", "/reports"], admin: [...EVERY, "/orders", "/orders/:id", "/reports", "/admin"] }),
  app("supabase-refusal-own-words", "Lovable: anyone signed in gets in, and the team's page itself says no to all but the admin, in the app's own language", {
    "package.json": react({ "@supabase/supabase-js": "2" }), ...supabase,
    "src/integrations/supabase/types.ts": database([table("user_roles", 'id: string; user_id: string; role: Database["public"]["Enums"]["app_role"]')], { enums: 'app_role: "admin" | "user"' }),
    "src/App.tsx": routed("Guard", "Guard", { before: `import { useEffect, useState } from "react";
import { supabase } from "./integrations/supabase/client";
function Guard({ children }: any) {
  const [ok, setOk] = useState<boolean | null>(null);
  useEffect(() => { supabase.auth.getUser().then(({ data: { user } }) => setOk(!!user)); }, []);
  if (ok === null) return null;
  return ok ? children : <Navigate to="/login" replace />;
}
function Team() {
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null);
  useEffect(() => { supabase.auth.getUser().then(async ({ data: { user } }) => {
    if (!user) return setIsAdmin(false);
    const { data } = await supabase.from("user_roles").select("role").eq("user_id", user.id).eq("role", "admin").maybeSingle();
    setIsAdmin(!!data);
  }); }, []);
  if (isAdmin === null) return null;
  if (!isAdmin) return <div className="p-8">Esta área é exclusiva para administradores da empresa.</div>;
  return <main><h1>Team page</h1></main>;
}`, extra: '<Route path="/team" element={<Guard><Team /></Guard>} />' }),
  }, { admin: [...EVERY, "/admin", "/team"], kept: ["/admin", "/team"] }),
  app("supabase-in-pages", "Cursor: no hook at all, each page asks Supabase and its tables for itself", {
    "package.json": react({ "@supabase/supabase-js": "2" }), ...supabase,
    "src/integrations/supabase/types.ts": database([table("organizations", "id: string; name: string; plan: string"), table("members", "id: number; user_id: string; organization_id: string; role: string", '[{ foreignKeyName: "m"; columns: ["organization_id"]; isOneToOne: false; referencedRelation: "organizations"; referencedColumns: ["id"] }]'), table("projects", "id: string; organization_id: string; title: string")]),
    ...Object.fromEntries(["Dashboard", "Settings", "Admin"].map((n) => [`src/pages/${n}.tsx`, `import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "../integrations/supabase/client";
export default function ${n}() {
  const navigate = useNavigate(); const [org, setOrg] = useState<any>(null); const [projects, setProjects] = useState<any[]>([]);
  useEffect(() => { (async () => {
    const { data: { user }, error } = await supabase.auth.getUser();
    if (error || !user) return navigate("/login");
    const { data: member } = await supabase.from("members").select("role, organization:organizations(id, name, plan)").eq("user_id", user.id).single();
    if (!member?.organization) return navigate("/login?org=none");
    if (${n === "Admin"} && member.role !== "admin") return navigate("/dashboard");
    setOrg(member.organization);
    const { data } = await supabase.from("projects").select("*").eq("organization_id", (member.organization as any).id).order("title");
    setProjects(data!.map((p) => p));
  })(); }, []);
  if (!org) return <p>Loading…</p>;
  return <main><h1>${n} of {org.name.toUpperCase()}</h1><p>{projects.length} projects</p></main>;
}
`])),
    "src/App.tsx": routed("Open", "Open", { before: "const Open = ({ children }: any) => children;" }),
  }),
  app("supabase-gate-in-place", "Bolt: a gate that asks for a sign-in in the page's place, with no form and no redirect", {
    "package.json": react({ "@supabase/supabase-js": "2" }), ...supabase, "src/integrations/supabase/types.ts": "export type Database = any;\n",
    "src/App.tsx": routed("AuthGate", "AuthGate", { before: `import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "./integrations/supabase/client";
function AuthGate({ children }: any) {
  const [state, setState] = useState<"loading" | "in" | "out">("loading");
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setState(data.session ? "in" : "out"));
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_e, s) => setState(s ? "in" : "out"));
    return () => subscription.unsubscribe();
  }, []);
  if (state === "loading") return <p>Preparing your workspace…</p>;
  if (state === "out") return <main><h2>Your own workspace</h2><p>Sign in to save your watchlist and keep your settings wherever you are.</p><Link to="/login">Sign in or create account</Link></main>;
  return children;
}` }),
  }, { admin: [], kept: [] }),
  app("supabase-zustand", "Bolt: a Zustand store that loads the session, an is_admin column, a paid plan", {
    "package.json": react({ "@supabase/supabase-js": "2", zustand: "5" }), ...supabase, "src/integrations/supabase/types.ts": "export type Database = any;\n",
    "src/types.ts": 'export interface Profile { id: string; email: string; is_admin: boolean; subscription_status: "active" | "inactive" | "trialing"; credits: number }\n',
    "src/store/authStore.ts": `import { create } from "zustand";
import { supabase } from "../integrations/supabase/client";
import type { Profile } from "../types";
interface AuthState { user: any; profile: Profile | null; initialized: boolean; initialize: () => Promise<void>; signOut: () => Promise<void> }
export const useAuthStore = create<AuthState>((set) => ({
  user: null, profile: null, initialized: false,
  initialize: async () => {
    const { data: { session } } = await supabase.auth.getSession();
    const { data: profile } = session ? await supabase.from("profiles").select("*").eq("id", session.user.id).maybeSingle() : { data: null };
    set({ user: session?.user ?? null, profile, initialized: true });
  },
  signOut: async () => { await supabase.auth.signOut(); set({ user: null, profile: null }); },
}));
`,
    "src/App.tsx": routed("Guard", "AdminGuard", { top: "const initialize = useAuthStore((s) => s.initialize); useEffect(() => { initialize(); }, []);", before: 'import { useEffect } from "react";\nimport { useAuthStore } from "./store/authStore";\nconst Guard = ({ children }: any) => { const { user, profile, initialized } = useAuthStore(); if (!initialized) return <p>Loading…</p>; return user && profile && profile.subscription_status !== "inactive" && profile.credits > 0 ? children : <Navigate to="/login" />; };\nconst AdminGuard = ({ children }: any) => { const { profile, initialized } = useAuthStore(); if (!initialized) return <p>Loading…</p>; return profile?.is_admin ? children : <Navigate to="/login" />; };' }),
  }),
  app("firebase-profile", "Firebase: an account, then its document in Firestore for the role", {
    "package.json": react({ firebase: "12" }),
    "src/firebase.ts": 'import { initializeApp } from "firebase/app";\nimport { getAuth } from "firebase/auth";\nimport { getFirestore } from "firebase/firestore";\nconst app = initializeApp({ apiKey: "demo-key", authDomain: "x.firebaseapp.com", projectId: "demo-project" });\nexport const auth = getAuth(app);\nexport const db = getFirestore(app);\n',
    "src/AuthContext.tsx": `import { createContext, useContext, useEffect, useState } from "react";
import { onAuthStateChanged, type User } from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";
import { auth, db } from "./firebase";
interface UserProfile { uid: string; displayName: string; role: "admin" | "customer"; onboardingComplete: boolean; createdAt: any }
const AuthContext = createContext<{ user: User | null; profile: UserProfile | null; loading: boolean }>({ user: null, profile: null, loading: true });
export function AuthProvider({ children }: any) {
  const [user, setUser] = useState<User | null>(null), [profile, setProfile] = useState<UserProfile | null>(null), [loading, setLoading] = useState(true);
  useEffect(() => onAuthStateChanged(auth, async (u) => {
    if (u) { const snap = await getDoc(doc(db, "users", u.uid)); if (snap.exists()) setProfile(snap.data() as UserProfile); }
    setUser(u); setLoading(false);
  }), []);
  return <AuthContext.Provider value={{ user, profile, loading }}>{!loading && children}</AuthContext.Provider>;
}
export const useAuth = () => useContext(AuthContext);
`,
    "src/main.tsx": main("<AuthProvider><App /></AuthProvider>", 'import { AuthProvider } from "./AuthContext";'),
    "src/App.tsx": routed("Guard", "AdminGuard", { before: 'import { useAuth } from "./AuthContext";\nconst Guard = ({ children }: any) => { const { user, profile } = useAuth(); return user && profile?.onboardingComplete ? children : <Navigate to="/login" />; };\nconst AdminGuard = ({ children }: any) => { const { profile } = useAuth(); return profile?.role === "admin" ? children : <Navigate to="/login" />; };' }),
  }),
  app("firebase-live", "Firebase: no context, custom claims for the admin, a live query in the page", {
    "package.json": react({ firebase: "12" }),
    "src/firebase.ts": 'import { initializeApp } from "firebase/app";\nimport { getAuth } from "firebase/auth";\nimport { getFirestore } from "firebase/firestore";\nconst app = initializeApp({ apiKey: "demo-key", authDomain: "x.firebaseapp.com", projectId: "demo-project" });\nexport const auth = getAuth(app);\nexport const db = getFirestore(app);\n',
    "src/pages/Dashboard.tsx": `import { useEffect, useState } from "react";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { auth, db } from "../firebase";
export default function Dashboard() {
  const [posts, setPosts] = useState<any[] | null>(null);
  useEffect(() => onSnapshot(query(collection(db, "posts"), where("uid", "==", auth.currentUser!.uid)), (s) => setPosts(s.docs.map((d) => d.data()))), []);
  return posts ? <main><h1>Dashboard page</h1><p>{posts.length} posts</p></main> : <p>Loading…</p>;
}
`,
    "src/App.tsx": routed("Guard", "AdminGuard", { before: `import { useEffect, useState } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { auth } from "./firebase";
const check = (admin: boolean) => ({ children }: any) => {
  const [ok, setOk] = useState<boolean | null>(null);
  useEffect(() => onAuthStateChanged(auth, async (u) => { if (!u) return setOk(false); const { claims } = await u.getIdTokenResult(); setOk(!admin || claims.admin === true); }), []);
  return ok === null ? <p>Loading…</p> : ok ? children : <Navigate to="/login" />;
};
const Guard = check(false), AdminGuard = check(true);` }),
  }),
  app("clerk", "Clerk: SignedIn and SignedOut, the role in the account's public metadata", {
    "package.json": react({ "@clerk/clerk-react": "5" }),
    "src/main.tsx": main('<ClerkProvider publishableKey={"pk_test_" + btoa("demo.clerk.accounts.dev$")} clerkJSUrl="{{API}}/npm/@clerk/clerk-js@5/dist/clerk.browser.js"><App /></ClerkProvider>', 'import { ClerkProvider } from "@clerk/clerk-react";'),
    "src/App.tsx": routed("Guard", "AdminGuard", { before: 'import { SignedIn, SignedOut, useUser, useAuth, UserButton } from "@clerk/clerk-react";\nconst Guard = ({ children }: any) => <><SignedIn><UserButton />{children}</SignedIn><SignedOut><Navigate to="/login" /></SignedOut></>;\nconst AdminGuard = ({ children }: any) => { const { user, isLoaded } = useUser(); const { isSignedIn } = useAuth(); if (!isLoaded) return <p>Loading…</p>; return isSignedIn && user?.publicMetadata.role === "admin" ? children : <Navigate to="/login" />; };' }),
  }),
  app("clerk-core-3", "Clerk's current React library: Show, its UI in a second script, the role in the account's public metadata", {
    "package.json": react({ "@clerk/react": "6" }),
    "src/main.tsx": main('<ClerkProvider publishableKey={"pk_test_" + btoa("demo.clerk.accounts.dev$")}><App /></ClerkProvider>', 'import { ClerkProvider } from "@clerk/react";'),
    "src/App.tsx": routed("Guard", "AdminGuard", { before: 'import { Show, useUser, useAuth, UserButton } from "@clerk/react";\nconst Guard = ({ children }: any) => { const { isLoaded, isSignedIn } = useAuth(); if (!isLoaded) return <p>Checking access…</p>; return isSignedIn ? <><Show when="signed-in"><UserButton />{children}</Show></> : <Navigate to="/login" />; };\nconst AdminGuard = ({ children }: any) => { const { user, isLoaded } = useUser(); if (!isLoaded) return <p>Checking access…</p>; return user?.publicMetadata.role === "admin" ? children : <Navigate to="/login" />; };' }),
  }),
  app("auth0", "Auth0: its React library, signed in silently", {
    "package.json": react({ "@auth0/auth0-react": "2" }), ".env": "VITE_AUTH0_DOMAIN=demo-app.us.auth0.com\nVITE_AUTH0_CLIENT_ID=abcdefghijklmnopqrstuvwxyz012345\n",
    "src/main.tsx": main("<Auth0Provider domain={import.meta.env.VITE_AUTH0_DOMAIN} clientId={import.meta.env.VITE_AUTH0_CLIENT_ID} authorizationParams={{ redirect_uri: window.location.origin }}><App /></Auth0Provider>", 'import { Auth0Provider } from "@auth0/auth0-react";'),
    "src/App.tsx": routed("Guard", "Guard", { before: 'import { useAuth0 } from "@auth0/auth0-react";\nconst Guard = ({ children }: any) => { const { isAuthenticated, isLoading } = useAuth0(); if (isLoading) return <p>Loading…</p>; return isAuthenticated ? children : <Navigate to="/login" />; };' }),
  }, { member: [...EVERY, "/admin"], kept: [] }),
  app("replit-query", "Replit: Wouter, React Query and a server session, the user's table in Drizzle", {
    "package.json": react({ wouter: "3", "@tanstack/react-query": "5", "drizzle-orm": "0.40" }),
    "shared/schema.ts": 'import { pgTable, varchar, boolean, text, timestamp } from "drizzle-orm/pg-core";\nexport const users = pgTable("users", { id: varchar("id").primaryKey(), email: varchar("email").unique(), firstName: varchar("first_name"), isAdmin: boolean("is_admin").default(false), hasCompletedOnboarding: boolean("has_completed_onboarding").default(false), plan: text("plan", { enum: ["free", "pro"] }).default("free"), createdAt: timestamp("created_at").defaultNow() });\nexport type User = typeof users.$inferSelect;\nexport type Project = { id: number; name: string };\n',
    "src/hooks/useAuth.ts": 'import { useQuery } from "@tanstack/react-query";\nimport type { User } from "../../shared/schema";\nexport function useAuth() {\n  const { data: user, isLoading } = useQuery<User | null>({ queryKey: ["/api/auth/user"], retry: false, queryFn: async () => { const r = await fetch("/api/auth/user", { credentials: "include" }); if (r.status === 401) return null; return r.json(); } });\n  return { user, isLoading, isAuthenticated: !!user };\n}\n',
    "src/main.tsx": main("<QueryClientProvider client={new QueryClient()}><App /></QueryClientProvider>", 'import { QueryClient, QueryClientProvider } from "@tanstack/react-query";'),
    "src/pages/Dashboard.tsx": 'import { useQuery } from "@tanstack/react-query";\nimport { useLocation } from "wouter";\nimport type { Project } from "../../shared/schema";\nexport default function Dashboard() {\n  const [, go] = useLocation();\n  const { data, error } = useQuery<Project[]>({ queryKey: ["/api/projects"], retry: false, queryFn: async () => { const r = await fetch("/api/projects"); if (!r.ok) throw new Error(String(r.status)); return r.json(); } });\n  if (error?.message === "401") { window.location.href = "/login"; return null; }\n  return <main><h1>Dashboard page</h1>{data?.map((p) => <p key={p.id}>{p.name}</p>)}</main>;\n}\n',
    "src/App.tsx": `import { Switch, Route, Redirect } from "wouter";
${imports}
import { useAuth } from "./hooks/useAuth";
export default function App() {
  const { user, isLoading, isAuthenticated } = useAuth();
  if (isLoading) return <p>Loading…</p>;
  if (!isAuthenticated) return <Switch><Route path="/" component={Home} /><Route path="/login" component={Login} /><Route><Redirect to="/login" /></Route></Switch>;
  if (!user!.hasCompletedOnboarding) return <h1>Tell us about you</h1>;
  return <Switch><Route path="/" component={Home} /><Route path="/dashboard" component={Dashboard} /><Route path="/settings" component={Settings} />{user!.isAdmin && <Route path="/admin" component={Admin} />}<Route><h1>404 Page Not Found</h1></Route></Switch>;
}
`,
  }),
  app("jwt-axios", "Claude Code: a token in the browser, Axios, and any 401 sends the person to sign in", {
    "package.json": react({ axios: "1" }),
    "src/lib/api.ts": 'import axios from "axios";\nexport const TOKEN_KEY = "access_token";\nexport const api = axios.create({ baseURL: "{{API}}/v1" });\napi.interceptors.request.use((c) => { const t = localStorage.getItem(TOKEN_KEY); if (t) c.headers.Authorization = `Bearer ${t}`; return c; });\napi.interceptors.response.use((r) => r, (e) => { if (e.response?.status === 401) { localStorage.removeItem(TOKEN_KEY); window.location.href = "/login"; } return Promise.reject(e); });\n',
    "src/context/AuthContext.tsx": `import { createContext, useContext, useEffect, useState } from "react";
import { api, TOKEN_KEY } from "../lib/api";
export type User = { id: number; email: string; role: "ADMIN" | "USER"; emailVerified: boolean };
type Auth = { user: User | null; isLoading: boolean; login: (e: string, p: string) => Promise<void>; logout: () => void };
export const AuthContext = createContext<Auth>(null as any);
export function AuthProvider({ children }: any) {
  const [user, setUser] = useState<User | null>(null), [isLoading, setIsLoading] = useState(true);
  useEffect(() => { if (!localStorage.getItem(TOKEN_KEY)) { setIsLoading(false); return; } api.get("/users/me").then(({ data }) => setUser(data.user ?? data)).catch(() => setUser(null)).finally(() => setIsLoading(false)); }, []);
  return <AuthContext.Provider value={{ user, isLoading, login: async () => {}, logout: () => setUser(null) }}>{children}</AuthContext.Provider>;
}
export default AuthProvider;
`,
    "src/main.tsx": main("<AuthProvider><App /></AuthProvider>", 'import AuthProvider from "./context/AuthContext";'),
    "src/pages/Dashboard.tsx": 'import { useEffect, useState } from "react";\nimport { api } from "../lib/api";\nexport default function Dashboard() { const [items, setItems] = useState<any[]>([]); useEffect(() => { api.get("/invoices").then((r) => setItems(r.data)); }, []); return <main><h1>Dashboard page</h1>{items.map((i) => <p key={i.id}>{i.id}</p>)}</main>; }\n',
    "src/App.tsx": routed("Guard", "AdminGuard", { before: 'import { useContext } from "react";\nimport { AuthContext } from "./context/AuthContext";\nconst Guard = ({ children }: any) => { const { user, isLoading } = useContext(AuthContext); if (isLoading) return <p>Loading…</p>; return user?.emailVerified ? children : <Navigate to="/login" />; };\nconst AdminGuard = ({ children }: any) => { const { user, isLoading } = useContext(AuthContext); if (isLoading) return <p>Loading…</p>; return user?.role === "ADMIN" ? children : <Navigate to="/login" />; };' }),
  }),
  app("storage-only", "A prototype: the user kept in the browser and nowhere else", {
    "package.json": react({}),
    "src/App.tsx": routed("Guard", "AdminGuard", { before: 'const current = () => { const raw = localStorage.getItem("currentUser"); return raw ? JSON.parse(raw) : null; };\nconst Guard = ({ children }: any) => (current() ? children : <Navigate to="/login" />);\nconst AdminGuard = ({ children }: any) => (current()?.role === "admin" ? children : <Navigate to="/login" />);' }),
  }),
  app("zustand-persist", "A store kept in the browser, with a role in capitals", {
    "package.json": react({ zustand: "5" }),
    "src/store.ts": 'import { create } from "zustand";\nimport { persist } from "zustand/middleware";\nexport enum Role { Admin = "ADMIN", Customer = "CUSTOMER" }\ninterface AuthState { user: { id: string; name: string; role: Role } | null; token: string | null; isAuthenticated: boolean; logout: () => void }\nexport const useStore = create<AuthState>()(persist((set) => ({ user: null, token: null, isAuthenticated: false, logout: () => set({ user: null, token: null, isAuthenticated: false }) }), { name: "auth-storage" }));\n',
    "src/App.tsx": routed("Guard", "AdminGuard", { before: 'import { useStore, Role } from "./store";\nconst Guard = ({ children }: any) => { const { isAuthenticated, token } = useStore(); return isAuthenticated && token ? children : <Navigate to="/login" />; };\nconst AdminGuard = ({ children }: any) => { const user = useStore((s) => s.user); return user?.role === Role.Admin ? children : <Navigate to="/login" />; };' }),
  }),
  app("cookie-jwt", "A token in a cookie, read in the browser for the role", {
    "package.json": react({ "js-cookie": "3", "jwt-decode": "4" }),
    "src/App.tsx": routed("Guard", "AdminGuard", { before: 'import Cookies from "js-cookie";\nimport { jwtDecode } from "jwt-decode";\nconst claims = (): any => { const t = Cookies.get("token"); if (!t) return null; const c: any = jwtDecode(t); return c.exp * 1000 > Date.now() ? c : null; };\nconst Guard = ({ children }: any) => (claims() ? children : <Navigate to="/login" />);\nconst AdminGuard = ({ children }: any) => (claims()?.role === "admin" ? children : <Navigate to="/login" />);' }),
  }),
  app("better-auth", "Better Auth: its React client against the app's own server", {
    "package.json": react({ "better-auth": "1" }),
    "src/lib/auth-client.ts": 'import { createAuthClient } from "better-auth/react";\nexport const authClient = createAuthClient();\nexport const { useSession, signOut } = authClient;\n',
    "src/App.tsx": routed("Guard", "AdminGuard", { before: 'import { useSession } from "./lib/auth-client";\nconst Guard = ({ children }: any) => { const { data, isPending } = useSession(); if (isPending) return <p>Loading…</p>; return data ? children : <Navigate to="/login" />; };\nconst AdminGuard = ({ children }: any) => { const { data, isPending } = useSession(); if (isPending) return <p>Loading…</p>; return (data?.user as any)?.role === "admin" ? children : <Navigate to="/login" />; };' }),
  }),
  app("paywall", "A paid app: the plan comes from an edge function, the team from a list", {
    "package.json": react({ "@supabase/supabase-js": "2" }), ...supabase,
    "src/integrations/supabase/types.ts": database([table("team_members", "team_id: string; user_id: string; status: string"), table("teams", "id: string; name: string; is_suspended: boolean")]),
    "src/App.tsx": routed("Guard", "Guard", { before: `import { useEffect, useState } from "react";
import { supabase } from "./integrations/supabase/client";
const Guard = ({ children }: any) => {
  const [to, setTo] = useState<string | null>(null);
  useEffect(() => { (async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return setTo("/login");
    const { data: plan } = await supabase.functions.invoke("check-subscription", { headers: { Authorization: "Bearer " + session.access_token } });
    if (!plan?.subscribed) return setTo("/login?pay=1");
    const { data: teams } = await supabase.from("team_members").select("team_id, status").eq("user_id", session.user.id);
    if (!teams?.length || teams[0].status !== "active") return setTo("/login?team=none");
    const { data: team } = await supabase.from("teams").select("*").eq("id", teams[0].team_id).single();
    setTo(!team || team.is_suspended ? "/login?team=off" : "ok");
  })(); }, []);
  return to === null ? <p>Loading…</p> : to === "ok" ? children : <Navigate to={to} />;
};` }),
  }, { member: [...EVERY, "/admin"], kept: [] }),
  app("trpc", "Manus: tRPC with SuperJSON, the person from auth.me", {
    "package.json": react({ "@trpc/client": "11", superjson: "2" }),
    "src/App.tsx": routed("Guard", "AdminGuard", { before: `import { useEffect, useState } from "react";
import { createTRPCClient, httpBatchLink } from "@trpc/client";
import superjson from "superjson";
const trpc: any = createTRPCClient<any>({ links: [httpBatchLink({ url: "/api/trpc", transformer: superjson } as any)] });
const check = (role: string | null) => ({ children }: any) => {
  const [me, setMe] = useState<any>(undefined);
  useEffect(() => { Promise.all([trpc.auth.me.query(), trpc.projects.list.query()]).then(([m, list]: any) => setMe(m && list.length >= 0 ? m : null)).catch(() => setMe(null)); }, []);
  if (me === undefined) return <p>Loading…</p>;
  return me && (!role || me.role === role) ? children : <Navigate to="/login" />;
};
const Guard = check(null), AdminGuard = check("admin");` }),
  }),
  app("apollo", "GraphQL with Apollo: a token kept in the browser, the person from a me query with a fragment, a dashboard that reads lists, pages of a list and figures", {
    "package.json": react({ "@apollo/client": "3", graphql: "16" }),
    "src/apollo.ts": `import { ApolloClient, InMemoryCache, createHttpLink, gql } from "@apollo/client";
import { setContext } from "@apollo/client/link/context";
const auth = setContext((_, { headers }) => ({ headers: { ...headers, authorization: localStorage.getItem("token") ? \`Bearer \${localStorage.getItem("token")}\` : "" } }));
export const client = new ApolloClient({ link: auth.concat(createHttpLink({ uri: "{{API}}/graphql" })), cache: new InMemoryCache() });
export const ME = gql\`query Me { me { ...Person workspaces { id name } } } fragment Person on User { id email fullName role }\`;
export const DASHBOARD = gql\`query Dashboard($first: Int = 10) { projects { id title owner { id fullName } } ordersConnection(first: $first) { edges { node { id total } cursor } pageInfo { hasNextPage endCursor } totalCount } dashboardStats { revenue activeUsers } }\`;
`,
    "src/types.ts": 'export enum Role { Admin = "ADMIN", Member = "MEMBER" }\nexport interface User { id: string; email: string; fullName: string; role: Role }\n',
    "src/pages/Dashboard.tsx": `import { useQuery } from "@apollo/client";
import { DASHBOARD } from "../apollo";
export default function Dashboard() {
  const { data, loading, error } = useQuery(DASHBOARD);
  if (loading) return <p>Loading…</p>;
  if (error) throw error;
  return <main><h1>Dashboard page</h1><p>Revenue {data.dashboardStats.revenue.toFixed(2)}</p>{data.projects.map((p: any) => <p key={p.id}>{p.title} {p.owner.fullName}</p>)}<p>{data.ordersConnection.totalCount} orders{data.ordersConnection.pageInfo.hasNextPage ? ", more" : ""}</p></main>;
}
`,
    "src/App.tsx": routed("Guard", "AdminGuard", { before: `import { ApolloProvider, useQuery } from "@apollo/client";
import { client, ME } from "./apollo";
import { Role, User } from "./types";
const check = (role: Role | null) => ({ children }: any) => {
  const { data, loading } = useQuery<{ me: User & { workspaces: { id: string; name: string }[] } }>(ME, { skip: !localStorage.getItem("token") });
  if (loading) return <p>Loading…</p>;
  return data?.me && data.me.workspaces[0].name && (!role || data.me.role === role) ? children : <Navigate to="/login" />;
};
const Guard = check(null), AdminGuard = check(Role.Admin);` }),
    "src/main.tsx": main("<ApolloProvider client={client}><App /></ApolloProvider>", 'import { ApolloProvider } from "@apollo/client";\nimport { client } from "./apollo";'),
  }),
  app("urql", "GraphQL with urql, Hasura's way: the person's row by their id, a union for who is signed in", {
    "package.json": react({ "@urql/core": "5", graphql: "16" }),
    "src/App.tsx": routed("Guard", "AdminGuard", { before: `import { useEffect, useState } from "react";
import { createClient, fetchExchange, gql } from "@urql/core";
const client = createClient({ url: "{{API}}/v1/graphql", exchanges: [fetchExchange], preferGetMethod: false, fetchOptions: () => ({ headers: { authorization: \`Bearer \${localStorage.getItem("access_token")}\` } }) });
const VIEWER = gql\`{ viewer { __typename ... on Account { id email } ... on AuthError { message } } }\`;
const ROW = gql\`query Row($id: uuid!) { users_by_pk(id: $id) { id role } users(where: { id: { _eq: $id } }) { id role } }\`;
const check = (role: "admin" | null) => ({ children }: any) => {
  const [me, setMe] = useState<any>(undefined);
  useEffect(() => { (async () => {
    if (!localStorage.getItem("access_token")) return setMe(null);
    const { data } = await client.query(VIEWER, {}).toPromise();
    if (data?.viewer?.__typename !== "Account") return setMe(null);
    const row = await client.query(ROW, { id: data.viewer.id }).toPromise();
    setMe(row.data?.users_by_pk && row.data.users[0].id === data.viewer.id ? row.data.users_by_pk : null);
  })(); }, []);
  if (me === undefined) return <p>Loading…</p>;
  return me && (!role || me.role === role) ? children : <Navigate to="/login" />;
};
const Guard = check(null), AdminGuard = check("admin");` }),
  }),
  app("pocketbase", "PocketBase: its own store in the browser", {
    "package.json": react({ pocketbase: "0.26" }),
    "src/App.tsx": routed("Guard", "AdminGuard", { before: 'import PocketBase from "pocketbase";\nconst pb = new PocketBase("{{API}}");\nconst Guard = ({ children }: any) => (pb.authStore.isValid ? children : <Navigate to="/login" />);\nconst AdminGuard = ({ children }: any) => (pb.authStore.isValid && pb.authStore.record?.role === "admin" ? children : <Navigate to="/login" />);' }),
  }),
  app("base44", "Base44: its own client and User entity", {
    "package.json": react({ "@base44/sdk": "0.8" }),
    "src/App.tsx": routed("Guard", "AdminGuard", { before: `import { useEffect, useState } from "react";
import { createClient } from "@base44/sdk";
const base44: any = createClient({ appId: "demo", serverUrl: "{{API}}", requiresAuth: false } as any);
const check = (role: string | null) => ({ children }: any) => {
  const [me, setMe] = useState<any>(undefined);
  useEffect(() => { base44.auth.me().then(setMe, () => setMe(null)); }, []);
  if (me === undefined) return <p>Loading…</p>;
  return me && (!role || me.role === role) ? children : <Navigate to="/login" />;
};
const Guard = check(null), AdminGuard = check("admin");` }),
  }),
  {
    name: "vue-supabase", stack: "Vue: a Pinia store and a guard on the router", member: EVERY, admin: [...EVERY, "/admin"], kept: ["/admin"],
    files: {
      "package.json": JSON.stringify({ name: "app", private: true, type: "module", dependencies: { vue: "3", "vue-router": "4", "@supabase/supabase-js": "2" }, devDependencies: { vite: "6" } }),
      "index.html": html.replace("main.tsx", "main.ts"),
      "src/integrations/supabase/types.ts": database([table("profiles", 'id: string; role: "admin" | "member"; banned: boolean')]), ...supabase,
      "src/main.ts": `import { createApp, h } from "vue";
import { createRouter, createWebHistory, RouterView } from "vue-router";
import { supabase } from "./integrations/supabase/client";
const page = (name: string) => ({ render: () => h("main", [h("h1", name + " page")]) });
const Login = { render: () => h("main", [h("h1", "Welcome back"), h("input", { type: "password" })]) };
const router = createRouter({ history: createWebHistory(), routes: [
  { path: "/", component: page("Home") },
  { path: "/login", component: Login },
  { path: "/home", redirect: "/" },
  { path: "/dashboard", component: page("Dashboard"), meta: { auth: true } },
  { path: "/settings", component: page("Settings"), meta: { auth: true } },
  { path: "/admin", component: page("Admin"), meta: { auth: true, admin: true } },
] });
router.beforeEach(async (to) => {
  if (!to.meta.auth) return true;
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return "/login";
  const { data: profile } = await supabase.from("profiles").select("role, banned").eq("id", user.id).single();
  if (!profile || profile.banned) return "/login";
  return !to.meta.admin || profile.role === "admin" ? true : "/login";
});
createApp({ render: () => h(RouterView) }).use(router).mount("#root");
`,
    },
  },
];

// The app's sign-in hook, found from the code, and the module a sketch's
// browser is handed in its place (src/stand-in.mjs)
import assert from "node:assert/strict";
import { test } from "node:test";
import { appContext, walk } from "../src/routes/files.mjs";
import { isSource } from "../src/source-files.mjs";
import { STAND_IN_USER, readStandIn, roleFor, roleValuesIn, standInModule } from "../src/stand-in.mjs";
import { tempFolder } from "./fixtures/folder.mjs";

const VITE_APP = { "package.json": { dependencies: { react: "18", "@supabase/supabase-js": "2" }, devDependencies: { vite: "5" } } };
async function standInOf(t, files) {
  const root = await tempFolder(t, "stand-in", { ...VITE_APP, ...files });
  const all = await walk(root);
  return readStandIn(appContext(root, all), all.filter(isSource));
}
// The module with its re-export of the real file left out, loaded as it is
const load = (text) => import(`data:text/javascript,${encodeURIComponent(text.replace(/^export \* from .*$/m, ""))}`);

// A context with a default, a provider passing a useMemo,
// and a role compared with "admin" and typed as "admin" | "user"
const CONTEXT_HOOK = `import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { supabase } from "@/lib/supabase";
type Role = "admin" | "user" | null;
const AuthContext = createContext<{ user: unknown; session: unknown; role: Role; loading: boolean }>({ user: null, session: null, role: null, loading: true });
export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState(null);
  supabase.auth.onAuthStateChange((_e, next) => setSession(next));
  const value = useMemo(() => ({ user: session?.user ?? null, session, role: null, loading: false, refresh: () => {} }), [session]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
export function useAuth() {
  return useContext(AuthContext);
}
`;

test("a context's hook: its object's keys, the roles the app compares with, and its address in the dev server", async (t) => {
  const s = await standInOf(t, {
    "src/hooks/useAuth.tsx": CONTEXT_HOOK,
    "src/pages/Admin.tsx": 'import { useAuth } from "@/hooks/useAuth";\nexport default function Admin() { const { role } = useAuth(); if (role !== "admin") return null; return <h1>Admin</h1>; }\n',
    "src/pages/Profile.tsx": 'import { useAuth } from "@/hooks/useAuth";\nexport default function Profile() { const { user } = useAuth(); return <h1>{user?.email}</h1>; }\n',
  });
  assert.equal(s.file, "src/hooks/useAuth.tsx");
  assert.equal(s.url, "/src/hooks/useAuth.tsx");
  assert.equal(s.hook, "useAuth");
  assert.deepEqual(s.exports, ["AuthProvider", "useAuth"]);
  assert.equal(s.shape.kind, "object");
  assert.deepEqual(Object.keys(s.shape.keys), ["user", "session", "role", "loading", "refresh"], "the default's keys, then the provider's");
  assert.deepEqual(s.roleValues, ["admin", "user"]);

  const journeys = ["guest", "member", "admin"];
  const admin = await load(standInModule(s, "admin", journeys));
  assert.deepEqual(admin.useAuth().user, STAND_IN_USER);
  assert.equal(admin.useAuth().session.user.email, "someone@example.test");
  assert.equal(admin.useAuth().role, "admin");
  assert.equal(admin.useAuth().loading, false);
  assert.equal(typeof admin.useAuth().refresh, "function", "a function in the provider's value stays callable");
  assert.equal(admin.AuthProvider({ children: "the app" }), "the app", "the provider only passes its children through");
  assert.equal((await load(standInModule(s, "member", journeys))).useAuth().role, "user", "Member: the value no journey is named for");

  const text = standInModule(s, "member", journeys);
  assert.match(text, /^export \* from "\/src\/hooks\/useAuth\.tsx\?vibegarden-real";$/m, "every other export is the real one");
  assert.doesNotMatch(text, /^import /m, "it imports nothing from Vite's dependency cache");
});

test("a hook that keeps the session in state is answered with the session; useUser with the user", async (t) => {
  const s = await standInOf(t, {
    "src/integrations/supabase/client.ts": 'import { createClient } from "@supabase/supabase-js";\nexport const supabase = createClient("http://127.0.0.1:54321", "anon");\n',
    "src/hooks/useSession.ts": 'import { useEffect, useState } from "react";\nimport { supabase } from "../integrations/supabase/client";\nexport function useSession() {\n  const [session, setSession] = useState(null);\n  useEffect(() => { supabase.auth.getSession().then(({ data }) => setSession(data.session)); }, []);\n  return session;\n}\n',
  });
  assert.deepEqual([s.hook, s.shape.kind, s.roleValues], ["useSession", "direct", []]);
  const m = await load(standInModule(s, "member", ["guest", "member"]));
  assert.equal(m.useSession().user.id, STAND_IN_USER.id);
  assert.equal(m.useSession().access_token, "", "no token: the backend answers as it answers a visitor");

  const u = await standInOf(t, {
    "src/lib/auth.ts": 'import { useState } from "react";\nimport { getAuth, onAuthStateChanged } from "firebase/auth";\nexport const useUser = () => {\n  const [user, setUser] = useState(null);\n  onAuthStateChanged(getAuth(), setUser);\n  return user;\n};\n',
  });
  assert.equal((await load(standInModule(u, "member"))).useUser().email, "someone@example.test");
});

test("a hook that builds its object itself", async (t) => {
  const s = await standInOf(t, {
    "src/hooks/useAuth.ts": 'import { useState } from "react";\nimport { supabase } from "@/lib/supabase";\nexport function useAuth() {\n  const [user, setUser] = useState(null);\n  const [isLoading, setLoading] = useState(true);\n  supabase.auth.getUser().then(({ data }) => { setUser(data.user); setLoading(false); });\n  return { user, isLoading, isAuthenticated: !!user, signOut: () => supabase.auth.signOut() };\n}\n',
  });
  const value = (await load(standInModule(s, "member"))).useAuth();
  assert.deepEqual([value.user.id, value.isLoading, value.isAuthenticated, typeof value.signOut], [STAND_IN_USER.id, false, true, "function"]);
  assert.equal("role" in value, false, "no role the app doesn't have");
});

test("no stand-in: a hook that reads no sign-in, a library's hook passed on, an app that isn't served by Vite, a test's mock", async (t) => {
  assert.equal(await standInOf(t, { "src/hooks/useAuth.ts": "export function useAuth() { return { user: null }; }\n" }), null, "no sign-in source in its file");
  assert.equal(await standInOf(t, { "src/auth.ts": 'export { useUser, useSession } from "@clerk/clerk-react";\n' }), null, "nothing in the app's own code to answer");
  const next = await tempFolder(t, "stand-in-next", { "package.json": { dependencies: { next: "15" } }, "lib/auth.tsx": CONTEXT_HOOK });
  const all = await walk(next);
  assert.equal(await readStandIn(appContext(next, all), all.filter(isSource)), null, "not a Vite app");
  assert.equal(await standInOf(t, { "src/test/authMock.tsx": CONTEXT_HOOK }), null, "a test's file is not the app's hook");
});

test("with two hooks, the one the app calls most", async (t) => {
  const s = await standInOf(t, {
    "src/hooks/useAuth.tsx": CONTEXT_HOOK,
    "src/old/useSession.ts": 'import { useState } from "react";\nimport { supabase } from "@/lib/supabase";\nexport function useSession() {\n  const [session] = useState(supabase.auth.getSession());\n  return session;\n}\n',
    "src/pages/A.tsx": "useAuth(); useAuth();\n",
    "src/pages/B.tsx": "useSession();\n",
  });
  assert.equal(s.hook, "useAuth");
});

test("a journey's role: its own name when the app compares one with it, else the value no journey is named for", () => {
  assert.equal(roleFor("admin", ["admin", "user"], ["guest", "member", "admin"]), "admin");
  assert.equal(roleFor("member", ["admin", "user"], ["guest", "member", "admin"]), "user");
  assert.equal(roleFor("member", ["admin", "editor", "viewer"], ["guest", "member", "admin"]), "editor", "more than one left: the first");
  assert.equal(roleFor("member", ["admin", "editor", "user"], ["guest", "member", "admin"]), "user");
  assert.equal(roleFor("member", [], ["guest", "member"]), null);
  assert.deepEqual(roleValuesIn(['if (role === "admin") {}', '"editor" !== profile.role', "type UserRole = 'owner' | 'viewer' | null", 'role: "authenticated"']), ["admin", "editor", "owner", "viewer"]);
});

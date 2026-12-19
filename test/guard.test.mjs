// The app's own Supabase is guarded from writes with no setting (F2): a
// hosted project's address, and the hosts its .env files or code name
import assert from "node:assert/strict";
import { test } from "node:test";
import { HOSTED_SUPABASE, guardOf, readSupabaseHosts, supabaseHostsIn } from "../src/guard.mjs";

test("a hosted Supabase project's own address, and nothing like it", () => {
  for (const host of ["abcdefghijklmnopqrst.supabase.co", "ABCDEFGHIJKLMNOPQRST.supabase.co", "abcdefghijklmnopqrst.supabase.in"]) assert.ok(HOSTED_SUPABASE.test(host), host);
  for (const host of ["supabase.co", "api.supabase.com", "abc.supabase.co", "abcdefghijklmnopqrst.supabase.co.evil.test", "x.abcdefghijklmnopqrst.supabase.co"]) assert.ok(!HOSTED_SUPABASE.test(host), host);
});

test("the Supabase an app names: its .env's SUPABASE…URL, else a project address in its code; never a local one", () => {
  assert.deepEqual(supabaseHostsIn({ env: { VITE_SUPABASE_URL: "https://db.example.test", NEXT_PUBLIC_SUPABASE_ANON_KEY: "x", SUPABASE_URL: "http://127.0.0.1:54321" } }), ["db.example.test"]);
  assert.deepEqual(supabaseHostsIn({ code: 'createClient("https://abcdefghijklmnopqrst.supabase.co", key); fetch("https://other.test/x")' }), ["abcdefghijklmnopqrst.supabase.co"]);
  assert.deepEqual(supabaseHostsIn({ env: { SUPABASE_URL: "not a url" } }), []);
});

test("read from the app: .env files (never an example's) and the code, only where its packages name Supabase", async () => {
  const files = {
    "package.json": JSON.stringify({ dependencies: { "@supabase/ssr": "1" } }),
    ".env.local": "NEXT_PUBLIC_SUPABASE_URL=https://db.example.test\nSECRET=never-read-into-a-host\n",
    ".env.example": "NEXT_PUBLIC_SUPABASE_URL=https://example-only.test\n",
    "src/a.ts": 'export const url = "https://abcdefghijklmnopqrst.supabase.co";',
    "src/b.ts": "export const nothing = 1;",
  };
  const ctx = (f) => ({ files: Object.keys(f), read: async (file) => f[file] ?? null });
  assert.deepEqual(await readSupabaseHosts(ctx(files), ["src/a.ts", "src/b.ts"]), ["abcdefghijklmnopqrst.supabase.co", "db.example.test"]);
  assert.deepEqual(await readSupabaseHosts(ctx({ ...files, "package.json": "{}" }), ["src/a.ts"]), [], "no Supabase in its packages");
  assert.deepEqual(await readSupabaseHosts(null), []);
});

test("what the browser is guarded by: reads, writeHosts and the app's own", () => {
  assert.deepEqual(guardOf({ reads: ["POST /graphql"], writeHosts: ["a.test"], ownHosts: ["b.test"], timezone: "UTC" }), { reads: ["POST /graphql"], writeHosts: ["a.test"], ownHosts: ["b.test"] });
  assert.deepEqual(guardOf(), { reads: [], writeHosts: [], ownHosts: [] });
});

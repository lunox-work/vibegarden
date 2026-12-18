// Tier 0: what Vibegarden reads of an app from its files alone (the scan,
// the app's profile, the demo login's read and whether its server can answer
// for one). Runs nothing of the app's. Also the filter: an app goes on to
// tier 1 only when a sign-in library and a page behind a check were read.
import { readAppProfile } from "../../src/app-profile.mjs";
import { readDemo } from "../../src/demo/read.mjs";
import { scanRepository } from "../../src/scan.mjs";
import { planStandIn } from "../../src/stand-in-plan.mjs";
import { standInServer } from "../../src/stand-in-server.mjs";

// The grid's columns and rows, from the profile's words
export function libraryOf(signin) {
  const s = String(signin ?? "");
  if (!s) return "none";
  if (/Supabase/.test(s)) return "supabase";
  if (/Firebase/.test(s)) return "firebase";
  if (/Clerk/.test(s)) return "clerk";
  if (/Auth\.js/.test(s)) return "authjs";
  if (/Better Auth/.test(s)) return "better-auth";
  if (/Lucia|iron-session|Passport|its own session|a cookie another server sets/.test(s)) return "own-session";
  if (/Bearer|its own/.test(s)) return "own-token";
  return "other";
}
export function rowOf(framework, renders) {
  const f = String(framework ?? "");
  if (/^Next\.js/.test(f)) return "next";
  if (/^(?:SvelteKit|Nuxt|React Router|Remix|TanStack Start|Astro)/.test(f)) return "framework";
  if (/^Vite/.test(f) && /browser/.test(String(renders ?? ""))) return "vite";
  return "other";
}
export const LIBRARIES = ["supabase", "firebase", "clerk", "authjs", "better-auth", "own-session", "own-token", "other", "none"];
export const ROWS = ["vite", "next", "framework", "other"];

// A route wrapped in a guard where the router names it (<ProtectedRoute>)
const GUARD = /<(?:\w*(?:Protected|Private|Guard|RequireAuth|Authenticated|AuthRoute|SignedIn|RequireUser|AuthLayout)\w*)\b/;
// Pages whose own files, or a layout or middleware above them, send a
// visitor to sign in, by the places the profile found that do, or whose
// route the router wraps in a guard
async function behindACheck(scan, places) {
  const files = new Set(places.map((w) => w.replace(/:\d+$/, "")));
  const guards = [...files].filter((f) => /(?:^|\/)(?:middleware|proxy|hooks\.server)\.[jt]s$/.test(f));
  const layouts = [...files].filter((f) => /(?:^|\/)(?:\+?layout|_layout|_app|root)\.[jt]sx?$/.test(f)).map((f) => f.replace(/[^/]*$/, ""));
  const prefix = scan.app ? `${scan.app}/` : "", texts = new Map();
  const near = async (e) => {
    if (!e?.file || !e.line) return false;
    const file = e.file.startsWith(prefix) ? e.file.slice(prefix.length) : e.file;
    if (!texts.has(file)) texts.set(file, ((await scan.ctx.read(file)) ?? "").split("\n"));
    return GUARD.test(texts.get(file).slice(Math.max(0, e.line - 3), e.line + 2).join("\n"));
  };
  let n = 0;
  for (const r of scan.routes) {
    if (r.path === "/") continue;
    const own = [...(r.files ?? []), ...(r.evidence ?? []).map((e) => e.file)].filter(Boolean);
    if (guards.length > 0 || own.some((f) => files.has(f) || layouts.some((dir) => f.startsWith(dir)))) n++;
    else for (const e of r.evidence ?? []) if (await near(e)) { n++; break; }
  }
  return n;
}

// { app, read, pass, why, ms }
export async function readApp(dir, entry) {
  const t = Date.now();
  const scan = await scanRepository(dir, { app: entry.app ?? null });
  const profile = await readAppProfile({ repo: dir, scan });
  const line = (id) => profile.lines.find((l) => l.id === id) ?? { value: null, where: [] };
  const demo = await readDemo(scan.ctx, scan.sources).catch(() => null);
  const plan = await planStandIn({ scan, state: standInServer(null, { make: false }) }).catch(() => null);
  const app = { framework: line("framework").value, renders: line("rendered").value, library: line("signin").value, checked: line("checks").value, database: line("database").value, backend: line("backend").value, door: line("door").value };
  const people = scan.roles.filter((r) => r.kind === "account" && r.name !== "guest").map((r) => r.name);
  const behind = await behindACheck(scan, line("checks").where ?? []);
  const read = { pages: scan.routes.length, behindACheck: behind, people, plan: plan?.server ? "server" : plan ? "browser" : null, planWhy: plan?.why ?? null, uses: demo ? Object.keys(demo.uses).filter((k) => demo.uses[k]) : [] };
  const cell = { library: libraryOf(app.library), row: rowOf(app.framework, app.renders) };
  // A check the profile's words missed still leaves a signed-in user read
  // from the code: tier 1 says whether a visitor is stopped anywhere
  const why = !app.library ? "no sign-in library read" : !behind && !app.checked && !people.length ? "no page behind a check read" : null;
  const result = { app, cell, read, pass: !why, why, ms: Date.now() - t };
  // The scan itself, for what runs the app next; never saved
  Object.defineProperty(result, "scan", { value: scan, enumerable: false });
  return result;
}

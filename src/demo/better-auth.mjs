// A Better Auth server in another repository, stood in for in a copy of the
// app (src/demo/copy.mjs). The app here has Better Auth's client and no
// server of its own: its pages ask an address its settings give (the
// client's baseURL, a fetch of /get-session on its server) who is signed in.
// In the copy those settings name the copy's own answering server instead,
// which says the made-up person is, by the session cookie the copy made for
// them, as it answers Clerk's API: Better Auth's own answer to get-session,
// and an organization's where the client asks for one. Nothing reaches the
// real server, and the pages stay sketches.
//
// - betterAuthElsewhere(ctx, sources): the settings to point there, each
//   with the path its value had, and the cookie the app looks for
// - betterAuthAnswer(request, stood): what that server says, or null
// Spec: docs/specs/2026-12-18-sign-in-that-holds-design.md (F4)
import { DEMO_EMAIL, DEMO_ID, DEMO_NAME, demoId, demoPerson } from "./account.mjs";
import { answerOrganization } from "./services.mjs";

const PAST = "2026-01-01T00:00:00.000Z", FUTURE = "2099-01-01T00:00:00.000Z";
const SETTING = /\b(?:process\.env|import\.meta\.env)\.([A-Z][A-Z0-9_]*)|\bprocess\.env\[["']([A-Z][A-Z0-9_]*)["']\]/g;
const settingsIn = (text) => [...(text ?? "").matchAll(SETTING)].map((m) => m[1] ?? m[2]);

// { names: Map(setting → path), cookie } where the app is a client of a
// Better Auth server it hasn't, else { names: empty, cookie: null }
export async function betterAuthElsewhere(ctx, sources) {
  const none = { names: new Map(), cookie: null };
  const pkg = JSON.parse(await ctx.read("package.json").catch(() => null) ?? "{}") ?? {};
  if (!("better-auth" in { ...pkg.dependencies, ...pkg.devDependencies })) return none;
  const texts = new Map();
  for (const file of sources) { const text = await ctx.read(file); if (text && /better-auth|get-session|createAuthClient/.test(text)) texts.set(file, text); }
  // Its own server: the address is its own
  if ([...texts.values()].some((t) => /\bbetterAuth\s*\(/.test(t))) return none;
  const found = new Set();
  for (const [file, text] of texts) {
    // The client's address: a setting, or a name given one in that file or another
    for (const call of text.matchAll(/\bcreateAuthClient\s*(?:<[^>]*>)?\s*\(\s*\{([\s\S]{0,600}?)\}\s*\)/g)) {
      const base = /\bbaseURL\s*(?::\s*([^,}\n]+))?/.exec(call[1]);
      if (!base) continue;
      const expression = base[1] ?? "baseURL";
      for (const name of settingsIn(expression)) found.add(name);
      for (const name of /^\s*[A-Za-z_$][\w$]*\s*$/.test(expression) ? [expression.trim()] : []) {
        const given = new RegExp(`\\b${name.replace(/\$/g, "\\$")}\\s*[:=]\\s*([^;\\n]+)`);
        for (const other of [text, ...[...texts].filter(([f]) => f !== file).map(([, t]) => t)]) { const m = given.exec(other); if (m && settingsIn(m[1]).length) { for (const s of settingsIn(m[1])) found.add(s); break; } }
      }
    }
    // The app's server asking that address itself: fetch(`${X}/get-session`)
    for (const line of text.split("\n")) if (/get-session|\/api\/auth\b/.test(line)) for (const name of settingsIn(line)) found.add(name);
  }
  if (!found.size) return none;
  // Each keeps the path its example value has (…/api/auth), so what the
  // code puts after it lands where the answers are
  const examples = {};
  for (const file of (ctx.files ?? []).filter((f) => /(?:^|\/)\.env(?:\.[\w.]+)?$/.test(f) && !f.includes("/")).sort()) {
    for (const m of ((await ctx.read(file)) ?? "").matchAll(/^\s*(?:export\s+)?([A-Z][A-Z0-9_]*)\s*=[ \t]*(.*)$/gm)) examples[m[1]] ??= m[2].trim().replace(/^(["'])(.*)\1.*$/, "$2");
  }
  const pathOf = (name) => { try { const p = new URL(examples[name]).pathname.replace(/\/+$/, ""); return p === "/" ? "" : p; } catch { return ""; } };
  const prefix = [...texts.values()].map((t) => /\bcookiePrefix\s*:\s*["'`]([\w-]+)["'`]/.exec(t)?.[1]).find(Boolean) ?? "better-auth";
  return { names: new Map([...found].map((name) => [name, pathOf(name)])), cookie: `${prefix}.session_token` };
}

// The session cookie for each made-up person: their token, signed as
// Better Auth signs it (the copy's answering server reads only the token)
export const sessionToken = (who) => `vibegarden-demo-session-${who.journey.replace(/[^\w-]/g, "")}`;

// What the stood-in server says: { status, body, headers } or null.
// request: { method, path, origin, cookie }; stood: { cookie, whos, shapes }
export function betterAuthAnswer({ method, path, origin, cookie }, { cookie: name, whos, shapes }) {
  // The garden's browser asks from the copy's own address
  const cors = origin && /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(origin) ? { "access-control-allow-origin": origin, "access-control-allow-credentials": "true", "access-control-allow-headers": "content-type, authorization, x-requested-with", "access-control-allow-methods": "GET, POST, OPTIONS", vary: "origin" } : {};
  if (method === "OPTIONS") return { status: 204, body: null, headers: cors };
  const held = (cookie ?? "").split(/;\s*/).map((c) => c.split("=")).find(([k]) => k === name)?.slice(1).join("=");
  const token = held ? decodeURIComponent(held).split(".")[0] : null, who = whos.find((w) => sessionToken(w) === token) ?? null;
  // Nobody is null itself, as Better Auth says it
  if (/\/get-session\/?$/.test(path)) return who ? { status: 200, body: session(who, shapes), headers: cors } : { status: 200, text: "null", headers: cors };
  if (/\/sign-out\/?$/.test(path)) return { status: 200, body: { success: true }, headers: cors };
  const org = who ? answerOrganization(path, who) : null;
  if (org) return { ...org, headers: { ...(org.headers ?? {}), ...cors } };
  return null;
}

// Better Auth's own answer to get-session, for the made-up person
function session(who, shapes) {
  const person = demoPerson(who, shapes), token = sessionToken(who);
  return {
    session: { id: demoId(`session ${who.journey}`), token, userId: DEMO_ID, expiresAt: FUTURE, createdAt: PAST, updatedAt: PAST, ipAddress: null, userAgent: null, activeOrganizationId: demoId("organization") },
    user: { ...person, id: DEMO_ID, name: DEMO_NAME, email: DEMO_EMAIL, emailVerified: true, image: null, createdAt: PAST, updatedAt: PAST, role: who.role, banned: false },
  };
}

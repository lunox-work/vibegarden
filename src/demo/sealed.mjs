// Sessions a copy of the app (src/demo/copy.mjs) can sign or seal itself:
// the app keeps who is signed in in a cookie it signs or seals with a secret
// it reads from its settings, and in a copy every setting is made up by us.
// So, for each made-up person, the copy makes that cookie with the secret
// it gave the app, good in the copy and nowhere else. From the code:
//
// - iron-session: the cookie its options name (cookieName), sealed as
//   iron-session 7 to 9 seal it, with the secret its password names
// - the settings a secret is read from, wherever the code signs or checks a
//   session with one (jose, jsonwebtoken, iron-session, an Auth.js or Better
//   Auth secret): each is given the copy's secret, whatever its name
// - Auth.js's session cookie, where the app names its own
//
// A secret written in the code itself is left alone: it may be the app's
// real one, and a copy only signs with secrets it chose.
// Spec: docs/specs/2026-12-18-sign-in-that-holds-design.md (E6)
import { createCipheriv, createHash, createHmac, pbkdf2Sync } from "node:crypto";
import { DEMO_EMAIL, DEMO_ID, DEMO_NAME, demoPerson } from "./account.mjs";

const ENV = String.raw`(?:process\.env\.(\w+)|process\.env\[["'](\w+)["']\]|import\.meta\.env\.(\w+)|\benv\.(\w+))`;
const envOf = (m, at) => m[at] ?? m[at + 1] ?? m[at + 2] ?? m[at + 3] ?? null;
// Where a setting is a secret a session is signed or checked with
const SECRETS = [
  new RegExp(String.raw`TextEncoder\(\)\.encode\(\s*${ENV}`, "g"),
  new RegExp(String.raw`\b(?:jwt|jsonwebtoken|jose)\.(?:sign|verify|decode)\(\s*[^,()]+(?:\([^()]*\))?\s*,\s*${ENV}`, "g"),
  new RegExp(String.raw`createSecretKey\(\s*(?:Buffer\.from\()?\s*${ENV}`, "g"),
  new RegExp(String.raw`\b(?:password|secret|jwtSecret|sessionSecret|signingKey)\s*:\s*${ENV}`, "g"),
];

// What the code says of the sessions it signs itself: { iron: [{ cookie }],
// secrets: [setting names], authjsCookie: name or null }
export async function readSealed(ctx, sources) {
  const iron = new Map(), secrets = new Set(), constants = new Map();
  let authjsCookie = null;
  const texts = [];
  for (const file of sources) {
    const text = await ctx.read(file);
    if (!text) continue;
    texts.push(text);
    for (const m of text.matchAll(/\b(?:export\s+)?const\s+([A-Za-z_$][\w$]*)\s*=\s*(["'`])([^"'`$\n]+)\2/g)) constants.set(m[1], m[3]);
  }
  for (const text of texts) {
    for (const re of SECRETS) for (const m of text.matchAll(re)) { const name = envOf(m, 1); if (name) secrets.add(name); }
    if (/iron-session|getIronSession|sealData|unsealData|withIronSession/.test(text)) {
      // { password: process.env.X, cookieName: "…" }, in either order
      for (const m of text.matchAll(/\bcookieName\s*:\s*(?:(["'`])([^"'`$\n]+)\1|([A-Za-z_$][\w$]*)\b(?!\s*[.(]))/g)) {
        const cookie = m[2] ?? constants.get(m[3]);
        if (cookie) iron.set(cookie, { cookie });
      }
    }
    // NextAuth({ cookies: { sessionToken: { name: "…" } } })
    const named = /sessionToken\s*:\s*\{\s*name\s*:\s*(?:(["'`])([^"'`$\n]+)\1|([A-Za-z_$][\w$]*))/.exec(text);
    if (named) authjsCookie = named[2] ?? constants.get(named[3]) ?? authjsCookie;
  }
  return { iron: [...iron.values()], secrets: [...secrets].sort(), authjsCookie };
}

// What the made-up person's session holds, under the names apps give it:
// the person, their id, and that they are signed in until far off. me: the
// person as the copy's database has them, where it has one
export function sessionPayload(who, shapes, me = null) {
  const person = { ...demoPerson(who, shapes), ...(me ? { id: me.id, email: me.email } : {}) }, id = me?.id ?? person.id ?? DEMO_ID;
  return {
    ...person, id, sub: String(id), userId: id, email: me?.email ?? person.email ?? DEMO_EMAIL, name: person.name ?? DEMO_NAME, role: who.role, isAdmin: who.admin,
    user: person, isLoggedIn: true, loggedIn: true, isAuthenticated: true,
    expires: "2099-01-01T00:00:00.000Z", expiresAt: "2099-01-01T00:00:00.000Z", iat: 1767225600, exp: 4070908800,
  };
}
// The same with who they are alone, and none of their profile, for a
// cookie the whole one would make longer than a browser keeps (COOKIE_MOST
// in src/demo/copy.mjs)
const WHO = new Set(["id", "_id", "uid", "sub", "userId", "user_id", "email", "email_verified", "emailVerified", "name", "role", "user_role", "userRole", "roles", "permissions", "isAdmin", "is_admin", "admin", "isLoggedIn", "loggedIn", "isAuthenticated", "expires", "expiresAt", "iat", "exp"]);
export const leanPayload = (payload) => Object.fromEntries(Object.entries(payload).filter(([key]) => WHO.has(key)));

// iron-session's seal (Fe26.2, version 2): AES-256-CBC, then an HMAC-SHA256,
// each key PBKDF2-SHA1 of the password with a salt of its own, once. The
// salts and the vector are fixed, as nothing it hides is real; no time of
// ending, so no clock is read
export function ironSeal(data, password, id = "1") {
  const fixed = (what) => createHash("sha256").update(`vibegarden ${what}`).digest("hex");
  const b64 = (b) => Buffer.from(b).toString("base64url");
  const salt = fixed("iron encryption"), iv = createHash("md5").update("vibegarden iron iv").digest();
  const key = pbkdf2Sync(password, salt, 1, 32, "sha1"), cipher = createCipheriv("aes-256-cbc", key, iv);
  const sealed = Buffer.concat([cipher.update(JSON.stringify(data)), cipher.final()]);
  const base = `Fe26.2*${id}*${salt}*${b64(iv)}*${b64(sealed)}*`;
  const macSalt = fixed("iron integrity"), mac = createHmac("sha256", pbkdf2Sync(password, macSalt, 1, 32, "sha1")).update(base).digest();
  return `${base}*${macSalt}*${b64(mac)}~2`;
}

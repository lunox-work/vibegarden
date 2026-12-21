// A copy of the person's sign-in holds no refresh token, in any shape it
// comes in, and keeps the access token, its end and the user (F2)
import assert from "node:assert/strict";
import { test } from "node:test";
import { DUE_MS, copyEnds, withoutRefresh } from "../src/no-refresh.mjs";
import { borrowedState } from "../src/signin.mjs";

const b64 = (v) => Buffer.from(JSON.stringify(v)).toString("base64url");
const jwt = (claims) => `${b64({ alg: "HS256" })}.${b64(claims)}.sig`;
const END = 1_900_000_000;
const SESSION = { access_token: jwt({ sub: "u1", exp: END }), token_type: "bearer", expires_in: 3600, expires_at: END, refresh_token: "r3fr3sh-person", user: { id: "u1", email: "a@b.test" } };
const APP = "http://localhost:3000";
const cookie = (name, value, more = {}) => ({ name, value, domain: "localhost", path: "/", expires: -1, httpOnly: false, secure: false, sameSite: "Lax", ...more });
const state = (cookies = [], localStorage = [], indexedDB = null) => ({ cookies, origins: localStorage.length || indexedDB ? [{ origin: APP, localStorage, ...(indexedDB ? { indexedDB } : {}) }] : [] });
const never = (s) => assert.ok(!JSON.stringify(s).includes("r3fr3sh"), "no refresh token anywhere");
// @supabase/ssr's reading: the whole cookie, else .0, .1, … joined
const ssrRead = (cookies, name) => {
  const whole = cookies.find((c) => c.name === name);
  const text = whole ? whole.value : cookies.filter((c) => c.name.startsWith(`${name}.`)).sort((a, b) => Number(a.name.split(".").pop()) - Number(b.name.split(".").pop())).map((c) => c.value).join("");
  return JSON.parse(text.startsWith("base64-") ? Buffer.from(text.slice(7), "base64url").toString() : /%7B/i.test(text.slice(0, 3)) ? decodeURIComponent(text) : text);
};

test("Supabase in localStorage: the refresh token is emptied, its key kept, the access token, end and user kept", () => {
  const { state: out, dropped } = withoutRefresh(state([], [{ name: "sb-abc-auth-token", value: JSON.stringify(SESSION) }, { name: "theme", value: "dark" }]));
  never(out);
  const kept = JSON.parse(out.origins[0].localStorage[0].value);
  assert.equal(kept.refresh_token, "", "the key stays: Supabase's client throws away a session without one");
  assert.equal(kept.access_token, SESSION.access_token);
  assert.equal(kept.expires_at, END);
  assert.deepEqual(kept.user, SESSION.user);
  assert.equal(out.origins[0].localStorage[1].value, "dark");
  assert.deepEqual(dropped, ["sb-abc-auth-token"]);
});

test("generic JSON: refresh_token and refreshToken at any depth, and the provider's, emptied", () => {
  const value = JSON.stringify({ auth: { tokens: { accessToken: "a", refreshToken: "r3fr3sh-1" } }, provider_refresh_token: "r3fr3sh-2", provider_token: "p" });
  const { state: out } = withoutRefresh(state([], [{ name: "app-auth", value }]));
  never(out);
  const kept = JSON.parse(out.origins[0].localStorage[0].value);
  assert.equal(kept.auth.tokens.accessToken, "a");
  assert.equal(kept.provider_token, "p");
});

test("a key or cookie whose whole job is a refresh token goes, by its name", () => {
  const { state: out, dropped } = withoutRefresh(state([cookie("sb-refresh-token", "r3fr3sh-c", { httpOnly: true }), cookie("sb-access-token", "a"), cookie("__refresh_xyz", "r3fr3sh-clerk")], [{ name: "refreshToken", value: "r3fr3sh-k" }, { name: "accessToken", value: "a" }]));
  never(out);
  assert.deepEqual(out.cookies.map((c) => c.name), ["sb-access-token"]);
  assert.deepEqual(out.origins[0].localStorage.map((e) => e.name), ["accessToken"]);
  assert.deepEqual(dropped.sort(), ["__refresh_xyz", "refreshToken", "sb-refresh-token"]);
});

test("Supabase SSR's cookie, whole, base64- prefixed or URI encoded: emptied, written back the same way", () => {
  for (const value of [`base64-${b64(SESSION)}`, encodeURIComponent(JSON.stringify(SESSION)), JSON.stringify(SESSION)]) {
    const { state: out } = withoutRefresh(state([cookie("sb-abc-auth-token", value), cookie("other", "1")]));
    never(out);
    assert.deepEqual(out.cookies.map((c) => c.name), ["sb-abc-auth-token", "other"]);
    assert.equal(out.cookies[0].value.startsWith("base64-"), value.startsWith("base64-"));
    const kept = ssrRead(out.cookies, "sb-abc-auth-token");
    assert.equal(kept.refresh_token, "");
    assert.equal(kept.access_token, SESSION.access_token);
  }
});

test("Supabase SSR's cookie split in .0, .1: put together, emptied, split again where it is still long, with its attributes", () => {
  const big = { ...SESSION, user: { ...SESSION.user, user_metadata: { bio: "x".repeat(5000) } } };
  const whole = `base64-${b64(big)}`;
  const parts = [whole.slice(0, 3180), whole.slice(3180, 6360), whole.slice(6360)].map((v, i) => cookie(`sb-abc-auth-token.${i}`, v, { httpOnly: true, expires: 99 }));
  // Out of order, as a Cookie header may give them
  const { state: out, dropped } = withoutRefresh(state([cookie("a", "1"), parts[2], parts[0], parts[1], cookie("z", "2")]));
  never(out);
  assert.deepEqual(dropped, ["sb-abc-auth-token"]);
  const chunks = out.cookies.filter((c) => c.name.startsWith("sb-abc"));
  assert.ok(chunks.length >= 2 && chunks.every((c) => c.value.length <= 3180 && c.httpOnly && c.expires === 99), "split again, each under the limit, its attributes kept");
  assert.deepEqual(out.cookies.map((c) => c.name)[0], "a");
  assert.equal(out.cookies.at(-1).name, "z");
  const kept = ssrRead(out.cookies, "sb-abc-auth-token");
  assert.equal(kept.refresh_token, "");
  assert.equal(kept.user.user_metadata.bio.length, 5000);
  // Short enough now for one: one, under its own name
  const small = `base64-${b64(SESSION)}`;
  const two = [small.slice(0, 100), small.slice(100)].map((v, i) => cookie(`sb-abc-auth-token.${i}`, v));
  const { state: one } = withoutRefresh(state(two));
  assert.deepEqual(one.cookies.map((c) => c.name), ["sb-abc-auth-token"]);
  assert.equal(ssrRead(one.cookies, "sb-abc-auth-token").refresh_token, "");
});

test("an older Supabase cookie, an array: the refresh token and the provider's emptied", () => {
  const { state: out } = withoutRefresh(state([cookie("sb-abc-auth-token", JSON.stringify([SESSION.access_token, "r3fr3sh-a", "pt", "r3fr3sh-p", null]))]));
  never(out);
  const kept = JSON.parse(out.cookies[0].value);
  assert.deepEqual(kept, [SESSION.access_token, "", "pt", "", null]);
  assert.equal(copyEnds(out), END * 1000, "its end read from the access token");
});

test("Firebase in IndexedDB: stsTokenManager's refresh token emptied, the access token and its end kept", () => {
  const user = { uid: "u1", email: "a@b.test", stsTokenManager: { refreshToken: "r3fr3sh-f", accessToken: "a", expirationTime: 1_900_000_000_000 } };
  const db = [{ name: "firebaseLocalStorageDb", version: 1, stores: [{ name: "firebaseLocalStorage", keyPath: "fbase_key", autoIncrement: false, indexes: [], records: [{ value: { fbase_key: "firebase:authUser:k:[DEFAULT]", value: user } }] }] }];
  const given = state([], [], db);
  const { state: out, dropped } = withoutRefresh(given);
  never(out);
  assert.equal(given.origins[0].indexedDB[0].stores[0].records[0].value.value.stsTokenManager.refreshToken, "r3fr3sh-f", "what was given isn't changed");
  const kept = out.origins[0].indexedDB[0].stores[0].records[0].value.value.stsTokenManager;
  assert.deepEqual(kept, { refreshToken: "", accessToken: "a", expirationTime: 1_900_000_000_000 });
  assert.deepEqual(dropped, ["firebaseLocalStorageDb"]);
  assert.equal(copyEnds(out), 1_900_000_000_000);
});

test("an opaque session cookie is the session itself: Auth.js's and Better Auth's are kept as they are", () => {
  const given = state([cookie("authjs.session-token", "eyJhbGciOiJkaXIiLCJlbmMiOiJBMjU2Q0JDLUhTNTEyIn0..abc.def.ghi", { httpOnly: true }), cookie("better-auth.session_token", "tok.sig", { httpOnly: true }), cookie("next-auth.csrf-token", "x")]);
  const { state: out, dropped } = withoutRefresh(given);
  assert.deepEqual(out, given);
  assert.deepEqual(dropped, []);
  assert.equal(copyEnds(out), null, "no end it says");
});

test("the copy taken from the person's browser holds no refresh token, from its cookies or its storage", () => {
  const copy = borrowedState({ app: APP, cookie: `sb-abc-auth-token=base64-${b64(SESSION)}; theme=dark`, seen: ["sb-abc-auth-token", "theme"], storage: { "sb-abc-auth-token": JSON.stringify(SESSION) } });
  never(copy);
  assert.equal(ssrRead(copy.cookies, "sb-abc-auth-token").access_token, SESSION.access_token);
  assert.equal(copyEnds(copy), END * 1000);
});

test("its end: the earliest a session in it says, beside an access token", () => {
  const later = { ...SESSION, expires_at: END + 100 };
  assert.equal(copyEnds(state([cookie("sb-x-auth-token", JSON.stringify(later))], [{ name: "sb-y-auth-token", value: JSON.stringify(SESSION) }])), END * 1000);
  assert.equal(copyEnds(state([], [{ name: "prefs", value: JSON.stringify({ expiresAt: 5 }) }])), null, "an end with no access token beside it says nothing");
});

test("a kept copy that is due ran out: judged neither in nor never signed in, as a garden starts", async (t) => {
  const { tempFolder } = await import("./fixtures/folder.mjs");
  const { judgeBorrowed } = await import("../src/signin.mjs");
  const due = { ...SESSION, refresh_token: "", expires_at: Math.floor(Date.now() / 1000) + 30 };
  const root = await tempFolder(t, "due-copy", { "member.json": state([], [{ name: "sb-abc-auth-token", value: JSON.stringify(due) }]) });
  const chromium = { launch: () => { throw new Error("no browser is opened for it"); } };
  assert.equal(await judgeBorrowed({ file: `${root}/member.json`, aim: { paths: ["/home"] }, app: APP, chromium }), null);
});

test("Clerk's session cookie, a JWT of a minute, ends at its end, due then and not 90 s before", () => {
  const jwt = (exp) => `e30.${Buffer.from(JSON.stringify({ sub: "u-1", exp })).toString("base64url")}.sig`;
  const exp = Math.floor(Date.now() / 1000) + 60;
  const state = (value, name = "__session") => ({ cookies: [{ name, value, domain: "localhost", path: "/" }, { name: "__client_uat", value: "1", domain: "localhost", path: "/" }], origins: [] });
  assert.equal(copyEnds(state(jwt(exp))), exp * 1000 + DUE_MS, "shifted so that due falls at its end");
  assert.equal(copyEnds(state(jwt(exp), "__session_Ab12")), exp * 1000 + DUE_MS, "a session of another instance");
  assert.equal(copyEnds(state("not-a-jwt")), null, "no end it says");
  assert.equal(copyEnds(state(jwt(exp), "csrf_token")), null, "another cookie's JWT says nothing");
  assert.equal(copyEnds(state(jwt(exp))) - DUE_MS > Date.now(), true, "a fresh copy is not due");
  assert.equal(copyEnds(state(jwt(Math.floor(Date.now() / 1000) - 5))) - DUE_MS <= Date.now(), true, "one past its end is");
});

test("a session kept behind a cookie no script reads (Auth.js, Better Auth) ends where the cookie does", () => {
  const at = Math.floor(Date.now() / 1000) + 3600;
  const state = (name, expires) => ({ cookies: [{ name, value: "x", domain: "localhost", path: "/", expires, httpOnly: true }], origins: [] });
  for (const name of ["authjs.session-token", "__Secure-authjs.session-token", "next-auth.session-token", "authjs.session-token.0", "better-auth.session_token"]) assert.equal(copyEnds(state(name, at)), at * 1000, name);
  assert.equal(copyEnds(state("authjs.session-token", -1)), null, "a session cookie of the browser's: no end");
  assert.equal(copyEnds(state("theme", at)), null, "another cookie's end says nothing");
});

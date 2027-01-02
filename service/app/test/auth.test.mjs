// The sign-in on a real Postgres (PGlite), with Google and GitHub made up
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { after, before, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { getMigrations } from "better-auth/db/migration";
import pg from "pg";
import { createAuth, gitHubOf } from "../server/auth.mjs";

const SITE = "https://app.test", real = globalThis.fetch, part = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
let lite, server, database, auth, person;
before(async () => {
  lite = await PGlite.create();
  server = new PGLiteSocketServer({ db: lite, port: 0, host: "127.0.0.1" });
  await server.start();
  database = new pg.Pool({ connectionString: `postgres://postgres@${server.getServerConn()}/postgres`, max: 1 });
  const github = async (url) => Response.json(String(url).endsWith("/user") ? { id: 77, login: "ada", avatar_url: "https://avatars.githubusercontent.com/u/77" } : {});
  auth = createAuth({ database, site: SITE, secret: "Zx81-kq0vT7Rw2mLp9sYc4NhJ6uB3eDfGa5", google: { clientId: "google", clientSecret: "g" }, github: { clientId: "github", clientSecret: "h" }, fetch: github });
  await (await getMigrations(auth.options)).runMigrations();
  globalThis.fetch = async (url) => {
    const at = String(url?.url ?? url);
    if (at.startsWith("https://oauth2.googleapis.com/token")) return Response.json({ access_token: "google-token", token_type: "Bearer", expires_in: 3600, id_token: `${part({ alg: "none" })}.${part({ iss: "https://accounts.google.com", aud: "google", sub: person.sub, email: person.email, email_verified: person.verified, name: "Ada", exp: Math.floor(Date.now() / 1000) + 3600, iat: Math.floor(Date.now() / 1000) })}.x` });
    if (at.startsWith("https://github.com/login/oauth/access_token")) return Response.json({ access_token: "github-token", token_type: "bearer", scope: "" });
    throw new Error(`not made up: ${at}`);
  };
});
after(async () => { globalThis.fetch = real; await database.end(); await server.stop(); await lite.close(); });

// A browser: it keeps cookies and sends our address along
function browser() {
  const jar = new Map();
  return async (method, path, body) => {
    const answer = await auth.handler(new Request(`${SITE}/api/auth${path}`, { method, headers: { origin: SITE, "content-type": "application/json", cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; ") }, ...(body ? { body: JSON.stringify(body) } : {}) }));
    for (const line of answer.headers.getSetCookie()) { const [, name, value] = /^([^=]+)=([^;]*)/.exec(line); if (/max-age=0/i.test(line)) jar.delete(name); else jar.set(name, value); }
    return { status: answer.status, to: answer.headers.get("location"), json: await answer.json().catch(() => null), headers: new Headers({ cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; ") }), lines: answer.headers.getSetCookie() };
  };
}
async function enter(go, provider, path) {
  const { json } = await go("POST", path, { provider, callbackURL: "/start", errorCallbackURL: "/start" });
  return go("GET", `/callback/${provider}?code=c&state=${new URL(json.url).searchParams.get("state")}`);
}

test("Google lets a person in, and GitHub is connected inside, its token kept encrypted", async () => {
  person = { sub: "1", email: "ada@app.test", verified: true };
  const go = browser(), came = await enter(go, "google", "/sign-in/social");
  assert.match(came.to, /\/start$/);
  assert.ok(came.lines.some((l) => /session_token=.*HttpOnly.*SameSite=Lax/i.test(l) && /Secure/.test(l)));
  const { url } = (await go("POST", "/link-social", { provider: "github", callbackURL: "/start" })).json;
  assert.equal(new URL(url).searchParams.get("scope") || "", "");
  const linked = await enter(go, "github", "/link-social");
  assert.match(linked.to, /\/start$/);
  const hub = gitHubOf(auth);
  assert.equal(await hub.tokenOf(linked.headers), "github-token");
  const { rows } = await database.query('select id, "providerId", "accessToken" from account order by 2');
  assert.deepEqual(rows.map((r) => r.providerId), ["github", "google"]);
  assert.ok(rows.every((r) => !/-token$/.test(r.accessToken)));
  // Their name stays Google's, and Google can't be taken away
  assert.equal((await auth.api.getSession({ headers: linked.headers })).user.name, "Ada");
  for (const { id } of rows) assert.equal((await go("POST", "/unlink-account", { accountId: id })).status, 404);
  await hub.disconnect(linked.headers);
  assert.equal(await hub.tokenOf(linked.headers), null);
  assert.deepEqual((await database.query('select "providerId" from account')).rows, [{ providerId: "google" }]);
});

test("GitHub alone lets nobody in, nor does an address Google hasn't verified", async () => {
  assert.equal((await browser()("POST", "/sign-in/social", { provider: "github", callbackURL: "/" })).status, 403);
  person = { sub: "2", email: "eve@app.test", verified: false };
  const came = await enter(browser(), "google", "/sign-in/social");
  assert.match(came.to, /error=/);
  assert.equal((await database.query("select count(*)::int n from \"user\" where email = 'eve@app.test'")).rows[0].n, 0);
  assert.notEqual((await browser()("POST", "/sign-up/email", { email: "eve@app.test", password: "a long password", name: "Eve" })).status, 200);
});

test("deleting an account leaves nothing of it", async () => {
  person = { sub: "3", email: "lee@app.test", verified: true };
  const go = browser(); await enter(go, "google", "/sign-in/social");
  assert.equal((await go("POST", "/delete-user", {})).status, 200);
  const { rows: [left] } = await database.query(`select (select count(*)::int from "user" where email = 'lee@app.test') people, (select count(*)::int from account where "accountId" = '3') accounts`);
  assert.deepEqual(left, { people: 0, accounts: 0 });
});

const BUILT = new URL("../dist/server/index.mjs", import.meta.url);
test("the function hands out its pages, nothing beside them, and says when sign-in isn't set up", { skip: !existsSync(BUILT) && "npm run build first" }, async () => {
  process.env.SITE = SITE;
  const { handler } = await import(BUILT), get = (rawPath, method = "GET") => handler({ rawPath, rawQueryString: "", headers: {}, requestContext: { http: { method } } });
  const home = await get("/repositories"), html = Buffer.from(home.body, "base64").toString();
  assert.equal(home.statusCode, 200); assert.match(html, /<div id="root">/); assert.match(home.headers["content-security-policy"], /default-src 'self'/);
  const script = await get(/src="(\/assets\/[^"]+\.js)"/.exec(html)[1]);
  assert.equal(script.headers["content-type"], "text/javascript"); assert.match(script.headers["cache-control"], /immutable/);
  for (const path of ["/../server/index.mjs", "/%2e%2e/server/index.mjs", "/nothing.js", "/%"]) assert.ok([404, 200].includes((await get(path)).statusCode) && !Buffer.from((await get(path)).body, "base64").toString().includes("createAuth"), path);
  assert.equal((await get("/", "POST")).statusCode, 405);
});

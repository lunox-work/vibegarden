// The app on AWS: its pages, its sign-in and what they ask for, in one
// function. The pages are files beside it. Invoked by hand with
// { "migrate": true }, it makes the sign-in's tables; nobody else can send that.
// Spec: docs/specs/2027-01-01-github-app-design.md
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { getMigrations } from "better-auth/db/migration";
import pg from "pg";
import { createCloud } from "../../front/cloud.mjs";
import { createApi } from "./api.mjs";
import { createAuth, gitHubOf } from "./auth.mjs";

const { AWS_REGION: region, BUCKET: bucket, QUEUE: queue, SITE: site, ALLOWED = "", SECRETS: secrets } = process.env;
const PAGES = fileURLToPath(new URL("../client/", import.meta.url)), TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".png": "image/png" };
const SAFE = { "strict-transport-security": "max-age=31536000", "x-content-type-options": "nosniff", "referrer-policy": "strict-origin-when-cross-origin", "x-frame-options": "DENY", "content-security-policy": "default-src 'self'; img-src 'self' data: https://*.googleusercontent.com https://avatars.githubusercontent.com; style-src 'self' 'unsafe-inline'; font-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'" };

let made = null;
const app = () => (made ??= (async () => {
  const { GetParametersByPathCommand, SSMClient } = await import("@aws-sdk/client-ssm"), kept = {};
  const client = new SSMClient({ region });
  for (let NextToken; ;) { const page = await client.send(new GetParametersByPathCommand({ Path: `${secrets}/app`, WithDecryption: true, NextToken })); for (const { Name, Value } of page.Parameters) kept[Name.split("/").at(-1)] = Value; if (!(NextToken = page.NextToken)) break; }
  const need = (name) => { if (!kept[name]) throw Object.assign(new Error(`${secrets}/app/${name} isn't there`), { unset: true }); return kept[name]; };
  const auth = createAuth({ database: new pg.Pool({ connectionString: need("database-url"), max: 2, idleTimeoutMillis: 30_000 }), site, secret: need("session-secret"), google: { clientId: need("google-client-id"), clientSecret: need("google-client-secret") }, github: { clientId: need("github-client-id"), clientSecret: need("github-client-secret") } });
  const api = createApi({ session: (headers) => auth.api.getSession({ headers }), ...gitHubOf(auth), files: await createCloud({ region, bucket, queue }), site, slug: need("slug"), allowed: ALLOWED.toLowerCase().split(",") });
  return { auth, api };
})().catch((error) => { made = null; throw error; }));

async function page(path) {
  const file = normalize(join(PAGES, path)), asset = file.startsWith(PAGES) && extname(file) ? await readFile(file).catch(() => null) : null;
  if (extname(path) && !asset) return { statusCode: 404, headers: { "content-type": "text/plain", ...SAFE }, body: "Nothing is here.\n" };
  const body = asset ?? await readFile(join(PAGES, "index.html"));
  return { statusCode: 200, headers: { "content-type": TYPES[asset ? extname(file) : ".html"] ?? "application/octet-stream", "cache-control": path.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache", ...SAFE }, body: body.toString("base64"), isBase64Encoded: true };
}

export async function handler(event) {
  if (event.migrate === true && !event.requestContext) {
    const { toBeCreated, toBeAdded, runMigrations } = await getMigrations((await app()).auth.options);
    await runMigrations();
    return { made: toBeCreated.map((t) => t.table), added: toBeAdded.map((t) => t.table) };
  }
  const { rawPath, rawQueryString, headers, cookies, body, isBase64Encoded, requestContext: { http: { method } } } = event;
  if (!rawPath.startsWith("/api/")) return method === "GET" || method === "HEAD" ? page(rawPath) : { statusCode: 405, headers: SAFE, body: "" };
  let answer;
  try {
    const request = new Request(`${site}${rawPath}${rawQueryString ? `?${rawQueryString}` : ""}`, { method, headers: { ...headers, ...(cookies ? { cookie: cookies.join("; ") } : {}) }, ...(body ? { body: Buffer.from(body, isBase64Encoded ? "base64" : "utf8") } : {}) });
    const { auth, api } = await app();
    answer = await (rawPath.startsWith("/api/auth/") ? auth.handler(request) : api(request));
  } catch (error) {
    console.error(error.message);
    answer = new Response(JSON.stringify({ message: error.unset ? "Sign-in isn't set up yet" : "Something went wrong on our side" }), { status: error.unset ? 503 : 500, headers: { "content-type": "application/json" } });
  }
  const { "set-cookie": _, ...rest } = Object.fromEntries(answer.headers);
  return { statusCode: answer.status, headers: { ...rest, ...SAFE }, cookies: answer.headers.getSetCookie(), body: await answer.text() };
}

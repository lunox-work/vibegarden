// GitHub, as the app. Signs in as the app with its private key, and for a
// repository with a token of its installation, which lasts an hour.
// Spec: docs/specs/2027-01-01-github-app-design.md
import { createSign } from "node:crypto";
import { again } from "../../scripts/showcase/source.mjs";

const API = "https://api.github.com", part = (value) => Buffer.from(typeof value === "string" ? value : JSON.stringify(value)).toString("base64url");
export function appToken({ id, key }, now = Date.now()) {
  // A minute back, for a clock that is ahead of GitHub's; ten minutes is its most
  const s = Math.floor(now / 1000), said = `${part({ alg: "RS256", typ: "JWT" })}.${part({ iat: s - 60, exp: s + 540, iss: String(id) })}`;
  return `${said}.${createSign("RSA-SHA256").update(said).sign(key, "base64url")}`;
}

export function createGitHub(app, { fetch = globalThis.fetch, now = Date.now } = {}) {
  const held = new Map();
  async function ask(token, path, { method = "GET", body } = {}) {
    const answer = await again(() => fetch(path.startsWith(API) ? path : `${API}/${path}`, { method, signal: AbortSignal.timeout(30_000), headers: { accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "vibegarden-app", authorization: `Bearer ${token}`, ...(body ? { "content-type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) }), { times: method === "GET" ? 3 : 1 }); // what is written never twice
    if (!answer.ok) throw Object.assign(new Error(`GitHub said ${answer.status} to ${method} ${path.split("?")[0]}: ${String((await answer.json().catch(() => null))?.message ?? "").slice(0, 200)}`), { status: answer.status });
    return answer.status === 204 ? null : { json: await answer.json(), next: /<([^>]+)>; rel="next"/.exec(answer.headers?.get?.("link") ?? "")?.[1] ?? null };
  }
  const asker = (token) => {
    const one = async (path, options) => (await ask(await token(), path, options))?.json ?? null;
    // Every page of a list. key: where the list stands in the answer
    one.all = async (path, key) => {
      const list = [];
      for (let at = `${path}${path.includes("?") ? "&" : "?"}per_page=100`; at;) { const { json, next } = await ask(await token(), at); list.push(...(key ? json[key] : json)); at = next; }
      return list;
    };
    return one;
  };
  const asApp = asker(async () => appToken(app, now()));
  return {
    app: asApp,
    at: (installation) => asker(async () => {
      let token = held.get(installation);
      if (!token || token.ends - now() < 5 * 60_000) {
        const made = await asApp(`app/installations/${installation}/access_tokens`, { method: "POST" });
        held.set(installation, token = { token: made.token, ends: Date.parse(made.expires_at) });
      }
      return token.token;
    }),
  };
}

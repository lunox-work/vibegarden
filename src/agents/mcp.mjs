import { randomUUID } from "node:crypto";
import { optionalImport } from "../optional.mjs";

// Loaded only when a Lovable or Replit request is sent (actions.mjs imports
// this file on demand); installed then if this machine doesn't have it
const [{ Client }, { StreamableHTTPClientTransport }, { UnauthorizedError }] = await Promise.all([
  optionalImport("@modelcontextprotocol/sdk/client/index.js"),
  optionalImport("@modelcontextprotocol/sdk/client/streamableHttp.js"),
  optionalImport("@modelcontextprotocol/sdk/client/auth.js"),
]);

export const MCP_TARGETS = {
  lovable: { url: "https://mcp.lovable.dev", name: "Lovable" },
  replit: { url: "https://mcp.replit.com/server/mcp", name: "Replit" },
};

function authorization(callback) {
  let credentials, savedTokens, verifier, discovery;
  return {
    redirectUrl: callback,
    clientMetadata: {
      client_name: "Vibegarden",
      redirect_uris: [callback],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    },
    requestState: null,
    link: null,
    state() { return this.requestState ??= randomUUID(); },
    clientInformation: () => credentials,
    saveClientInformation: (value) => { credentials = value; },
    tokens: () => savedTokens,
    saveTokens: (value) => { savedTokens = value; },
    saveCodeVerifier: (value) => { verifier = value; },
    codeVerifier: () => verifier,
    discoveryState: () => discovery,
    saveDiscoveryState: (value) => { discovery = value; },
    redirectToAuthorization(url) { this.link = url.href; },
    invalidateCredentials(scope) {
      if (scope === "all" || scope === "client") credentials = undefined;
      if (scope === "all" || scope === "tokens") savedTokens = undefined;
      if (scope === "all" || scope === "verifier") verifier = undefined;
      if (scope === "all" || scope === "discovery") discovery = undefined;
    },
  };
}

export function connectMcp(target, callback) {
  const provider = authorization(callback);
  const transport = () => new StreamableHTTPClientTransport(new URL(target.url), {
    authProvider: provider,
    fetch: (url, options) => fetch(url, {
      ...options,
      signal: options?.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(2 * 60 * 1000)]) : AbortSignal.timeout(2 * 60 * 1000),
    }),
  });
  let client, pending, connecting, deadline = 0;

  async function open() {
    const session = new Client({ name: "vibegarden", version: "0.1.0" });
    const connection = transport();
    session.onclose = () => { if (client === session) client = null; };
    pending = null;
    provider.requestState = randomUUID();
    provider.link = null;
    try {
      await session.connect(connection);
      client = session;
      return { connected: true };
    } catch (error) {
      await session.close().catch(() => {});
      if (!(error instanceof UnauthorizedError) || !provider.link) throw error;
      pending = connection;
      deadline = Date.now() + 10 * 60 * 1000;
      return { connected: false, url: provider.link };
    }
  }

  return {
    get connected() { return !!client; },
    connect() {
      if (client) return Promise.resolve({ connected: true });
      if (pending && Date.now() < deadline) return Promise.resolve({ connected: false, url: provider.link });
      connecting ??= open().finally(() => { connecting = null; });
      return connecting;
    },
    async finish(params) {
      const state = params.get("state"), code = params.get("code");
      if (!pending || !state || state !== provider.requestState || Date.now() >= deadline) return false;
      const connection = pending;
      pending = null;
      if (!code) return false;
      await connection.finishAuth(code);
      return (await this.connect()).connected;
    },
    async call(name, args, options) {
      if (!client) throw new Error(`Connect ${target.name} first.`);
      const current = client;
      const result = await current.callTool({ name, arguments: args }, undefined, options).catch(async (error) => {
        if (error instanceof UnauthorizedError || provider.link) {
          client = null;
          pending = null;
          provider.invalidateCredentials("tokens");
          await current.close().catch(() => {});
          throw new Error(`Reconnect ${target.name} to continue.`);
        }
        throw error;
      });
      const text = result.content?.filter((item) => item.type === "text").map((item) => item.text).join("\n") ?? "";
      if (result.isError) throw new Error(text || `${target.name} refused the request.`);
      if (result.structuredContent) return result.structuredContent;
      try { return JSON.parse(text); } catch { return text; }
    },
    close() { return client?.close(); },
  };
}

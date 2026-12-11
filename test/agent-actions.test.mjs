// No background pictures here: pictures.test.mjs covers them
process.env.VIBEGARDEN_PICTURES ??= "0";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "node:http";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHost } from "../src/host/core.mjs";
import { providerTarget, runProvider } from "../src/agents/providers.mjs";
import { connectMcp } from "../src/agents/mcp.mjs";
import { launchBrowser } from "../src/browser.mjs";

const origin = "http://localhost:5173";

test("only the enabled garden and its own page token can dispatch agent requests", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "vibegarden-actions-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const disabled = createHost({ repo: root, agentOptions: null });
  const host = createHost({ repo: root, agentOptions: {} });
  t.after(() => { disabled.close(); host.close(); });
  const htmlPage = await host.handleWeb(new Request(`${origin}/vibegarden/`), { address: "::1" });
  const html = await htmlPage.text();
  const token = html.match(/"agents":\{"url":"\/vibegarden\/agent","token":"([^"]+)"/)?.[1];
  assert.ok(token);
  const submit = (headers, body = '{"action":"unknown"}') => new Request(`${origin}/vibegarden/agent`, {
    method: "POST", headers: { origin, "Content-Type": "application/json", "X-Vibegarden-Token": token, ...headers }, body,
  });
  assert.equal((await disabled.handleWeb(submit({}))).status, 405);
  assert.equal((await host.handleWeb(submit({ origin: "http://example.org" }))).status, 403);
  assert.equal((await host.handleWeb(submit({ "X-Vibegarden-Token": "" }))).status, 403);
  assert.equal((await host.handleWeb(submit({ host: "example.org" }))).status, 403);
  assert.equal((await host.handleWeb(submit({}), { address: "192.168.0.15" })).status, 403);
  assert.equal((await host.handleWeb(submit({ "Content-Type": "text/plain" }))).status, 415);
  assert.equal((await host.handleWeb(submit({}, '"'+ "a".repeat(50000) + '"'))).status, 413);
  assert.equal((await host.handleWeb(submit({}, 'invalid'))).status, 400);
  assert.equal((await host.handleWeb(submit({}))).status, 400);
});

test("provider adapters change only the selected existing project and preserve Bolt's manual handoff", async () => {
  assert.equal(providerTarget("lovable", "https://lovable.dev/projects/project-123?ignored"), "project-123");
  assert.equal(providerTarget("bolt", "https://bolt.new/~/test-project"), "https://bolt.new/~/test-project");
  assert.throws(() => providerTarget("bolt", "https://bolt.new.example.org/~/test-project"), /Bolt project URL/);
  assert.throws(() => providerTarget("replit", "https://public-app.replit.app"), /Replit project URL/);
  const calls = [];
  const connection = {
    async call(name, args) {
      calls.push([name, args]);
      return {
        send_message: { message_id: "msg", summary: "Updated" },
        get_diff: { diff: "+new line" },
        search_apps: { apps: [{ replId: "repl-123" }] },
        update_app_using_prompt: { summary: "Agent started" },
      }[name];
    },
  };
  const prompt = "Fix the greeting.", signal = new AbortController().signal;
  const shared = { connection, prompt, signal, progress() {} };
  const lovable = await runProvider({ ...shared, provider: "lovable", target: "project-123" });
  assert.equal(lovable.diff, "+new line");
  assert.deepEqual(calls.splice(0), [
    ["send_message", { project_id: "project-123", message: prompt, wait: false }],
    ["get_diff", { project_id: "project-123", message_id: "msg" }],
  ]);
  const editor = "https://replit.com/@owner/my-app";
  const replit = await runProvider({ ...shared, provider: "replit", target: editor });
  assert.equal(replit.submitted, true);
  assert.deepEqual(calls, [["search_apps", { url: editor }], ["update_app_using_prompt", { replId: "repl-123", changeDescription: prompt }]]);
});

test("the live browser can send a reviewed request, read progress and rerun the same local check", async (t) => {
  const repo = await mkdtemp(join(tmpdir(), "vibegarden-agent-app-"));
  const out = await mkdtemp(join(tmpdir(), "vibegarden-agent-output-"));
  t.after(() => Promise.all([repo, out].map((dir) => rm(dir, { recursive: true, force: true }))));
  await mkdir(join(repo, ".vibegarden"));
  await writeFile(join(repo, ".vibegarden", "tests.json"), JSON.stringify({ tests: [{
    id: "home.ready", page: "/", role: "guest", kind: "happy", title: "Greeting is ready", writes: false,
    steps: [{ goto: "/" }], expect: [{ visible: { role: "heading", name: "Ready" } }],
  }] }));

  let fixed = false;
  const prompts = [];
  const host = createHost({ repo, out, agentOptions: {
    async run({ prompt, progress }) {
      prompts.push(prompt);
      progress("Editing the greeting.");
      fixed = true;
      return { summary: "Updated the greeting.", diff: "+Ready" };
    },
  } });
  const server = createServer((req, res) => {
    if (!host.handleNode(req, res)) res.writeHead(200, { "content-type": "text/html" }).end(`<h1>${fixed ? "Ready" : "Not ready yet"}</h1>`);
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => { host.close(); server.closeAllConnections(); server.close(); });
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/vibegarden/`);
  await page.locator("#outline button").filter({ hasText: "Home" }).click();
  // Details waits behind its button in a replay
  await page.locator("#detailsToggle").click();
  await page.getByRole("button", { name: "Ask an agent" }).waitFor({ timeout: 5000 });
  await page.locator('#detail .sc-row[data-id$=":home.ready"]').click({ timeout: 5000 });
  await page.getByRole("button", { name: "Ask an agent" }).click();
  await page.getByLabel("What should change?").fill("Make the greeting ready.");
  await page.getByRole("button", { name: "Review request" }).click();
  const review = page.getByLabel("Request for the agent");
  await review.waitFor({ timeout: 5000 });
  const preview = await review.inputValue();
  assert.match(preview, /Greeting is ready \(home.ready\)/);
  assert.match(preview, /Make the greeting ready/);
  assert.deepEqual(prompts, []);
  await page.getByRole("button", { name: "Send to Claude Code" }).click();
  await page.getByText("Updated the greeting.").waitFor({ timeout: 5000 });
  assert.deepEqual(prompts, [preview]);
  await page.getByText("The test works.", { exact: true }).waitFor({ timeout: 25000 });
  assert.equal(host.garden.graph.nodes.find((node) => node.test === "home.ready")?.status, "passed");
  await page.waitForFunction(() => document.querySelector("#nWorks")?.textContent === "1", null, { timeout: 5000 });
  await page.getByRole("button", { name: "New request" }).click();
  await page.getByRole("button", { name: "Review request" }).waitFor({ timeout: 5000 });
  assert.deepEqual(errors, []);
});

test("MCP sign-in registers a loopback client, checks OAuth state and calls the provider after authorization", async (t) => {
  let base, registered, exchanged;
  const calls = [];
  const reply = (res, object, status = 200) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(object));
  const server = createServer(async (req, res) => {
    if (req.url === "/.well-known/oauth-protected-resource/mcp") {
      return reply(res, { resource: `${base}/mcp`, authorization_servers: [base] });
    }
    if (req.url === "/.well-known/oauth-authorization-server") {
      return reply(res, {
        issuer: base, authorization_endpoint: `${base}/authorize`, token_endpoint: `${base}/token`,
        registration_endpoint: `${base}/register`, response_types_supported: ["code"],
        token_endpoint_auth_methods_supported: ["none"], code_challenge_methods_supported: ["S256"],
      });
    }
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks).toString();
    if (req.url === "/register") {
      registered = JSON.parse(body);
      return reply(res, { ...registered, client_id: "fixture-client" });
    }
    if (req.url === "/token") {
      exchanged = new URLSearchParams(body);
      return reply(res, { access_token: "fixture-token", token_type: "Bearer" });
    }
    if (req.url !== "/mcp") return res.writeHead(404).end();
    if (req.headers.authorization !== "Bearer fixture-token") {
      return res.writeHead(401, { "www-authenticate": `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource/mcp"` }).end();
    }
    if (req.method !== "POST") return res.writeHead(405).end();
    const request = JSON.parse(body);
    if (!Object.hasOwn(request, "id")) return res.writeHead(202).end();
    const result = request.method === "initialize"
      ? { protocolVersion: request.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "fixture", version: "1" } }
      : { content: [{ type: "text", text: JSON.stringify({ summary: "accepted" }) }] };
    if (request.method === "tools/call") calls.push(request.params);
    return reply(res, { jsonrpc: "2.0", id: request.id, result });
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  base = `http://127.0.0.1:${server.address().port}`;
  const callback = `${base}/vibegarden/agent/callback/lovable`;
  const connection = connectMcp({ url: `${base}/mcp`, name: "fixture" }, callback);
  t.after(async () => { await connection.close(); server.closeAllConnections(); server.close(); });
  const authorization = await connection.connect();
  assert.equal(authorization.connected, false);
  const signIn = new URL(authorization.url);
  assert.equal(signIn.pathname, "/authorize");
  assert.equal(signIn.searchParams.get("redirect_uri"), callback);
  assert.deepEqual(registered.redirect_uris, [callback]);
  assert.equal(await connection.finish(new URLSearchParams({ state: "wrong", code: "unused" })), false);
  assert.equal(exchanged, undefined);
  const finish = new URLSearchParams({ state: signIn.searchParams.get("state"), code: "one-time-code" });
  assert.equal(await connection.finish(finish), true);
  assert.equal(exchanged.get("code"), "one-time-code");
  assert.ok(exchanged.get("code_verifier"));
  assert.equal(await connection.finish(finish), false);
  assert.deepEqual(await connection.call("update", { id: "existing-app" }), { summary: "accepted" });
  assert.equal(calls[0].arguments.id, "existing-app");
});

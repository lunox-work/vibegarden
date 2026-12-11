import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PROVIDER_NAMES, providerTarget, runProvider } from "./providers.mjs";
import { promptContext } from "../prompts.mjs";
import { NOTE_LIMIT, cleanNote, notesPrompt } from "../notes.mjs";

const recent = 20;
const short = (value, max = 8000) => typeof value === "string" ? value.slice(0, max) : "";
const remote = (provider) => provider === "lovable" || provider === "replit";
const savedMedia = /^((history\/)?clips|shots)\/[\w.-]+$/;

async function taskPrompt({ garden, node, request, out, provider }) {
  const page = node.type === "page" ? node : garden.graph.nodes.find((item) => item.id === node.page);
  const role = garden.graph.roles.find((item) => item.name === node.role);
  const references = new Set([...(page?.evidence ?? []), ...(node.evidence ?? [])]
    .filter((item) => item.file).map((item) => `${item.file}:${item.line ?? 1}`));
  const lines = [
    request,
    "",
    `Page: ${page?.label ?? node.label} (${node.path ?? page?.path})`,
    ...(garden.graph.source?.app ? [`App folder: ${garden.graph.source.app}`] : []),
    ...(role?.label ? [`Journey: ${role.label}`] : []),
    ...(references.size ? [`Source: ${[...references].slice(0, 12).join(", ")}`] : []),
  ];
  if (node.type === "test") {
    let example = node;
    if (out && provider === "claude") {
      const previous = await readFile(join(out, "flow.json"), "utf8").then(JSON.parse, () => null).catch(() => null);
      const current = garden.graph.source;
      if (previous?.source?.root === current?.root && previous?.source?.app === current?.app) {
        example = previous.nodes?.find((item) => item.id === node.id && item.path === node.path) ?? node;
      }
    }
    lines.push(`Test: ${node.fullTitle ?? node.label} (${node.test ?? node.id})`);
    if (example.broken?.saw) lines.push(`What we saw: ${example.broken.saw}`);
    if (example.expect?.length) lines.push("What we checked:", ...example.expect.slice(0, 20).map((item) => `- ${item.text}`));
    if (example.steps?.length) lines.push("Steps:", ...example.steps.slice(0, 20).map((item) => `- ${item.text}`));
    if (provider === "claude" && out) {
      for (const [name, file] of [["Clip", example.clip?.video], ["Screenshot", example.steps?.map((step) => step.screenshot).filter(Boolean).at(-1)]]) {
        if (savedMedia.test(file ?? "")) lines.push(`${name} from the saved report: ${join(out, file)}`);
      }
    }
    lines.push("Preserve the existing test and what it checks.");
  }
  lines.push("Make the requested change in the selected project. Keep the work in development for review.");
  return short(lines.join("\n"), 14000);
}

// Notes on parts of page pictures: each on a page in this garden, cleaned
// as the viewer cleans them, into the same request the viewer copies. Only
// pictures in this garden's output folder are named for a local agent
function notesTask({ garden, notes, out, provider }) {
  if (!Array.isArray(notes) || !notes.length || notes.length > NOTE_LIMIT) return { error: `Pin between 1 and ${NOTE_LIMIT} notes.` };
  const pages = new Set(garden.graph.nodes.filter((n) => n.type === "page").map((n) => n.id));
  const clean = notes.map(cleanNote);
  if (clean.some((n) => !n || !pages.has(n.node))) return { error: "A note's page isn't in this garden any more. Pin it again." };
  const local = provider === "claude" && out;
  const graph = { ...garden.graph, out: local ? out : "" };
  const context = promptContext(graph);
  const lines = [notesPrompt(context, clean.map((n) => (local ? n : { ...n, shot: null })), { at: garden.graph.generatedAt })];
  if (garden.graph.source?.app) lines.push("", `App folder: ${garden.graph.source.app}`);
  lines.push("", "Make the requested changes in the selected project. Keep the work in development for review.");
  return { prompt: short(lines.join("\n"), 14000), nodeId: clean[0].node };
}

function testFor(garden, node) {
  if (node.type !== "test" || node.role !== "guest" || !["user", "generated"].includes(node.source)) return null;
  const suite = garden.state.testSet;
  const test = suite?.tests?.find((entry) => entry.id === node.test && entry.role === node.role && !entry.writes);
  return test ? structuredClone({ test, settings: suite.settings ?? {} }) : null;
}

export function createAgentActions({ garden, repo, app, out, run = runProvider, connect, verify, appUrl }) {
  const token = randomUUID();
  const sessions = new Map();
  const jobs = new Map();
  const pending = new Map();
  const abort = new AbortController();
  let active = null;

  async function session(provider, origin) {
    const key = `${provider} ${origin}`;
    let connection = sessions.get(key);
    if (connection) return connection;
    const { connectMcp, MCP_TARGETS } = await import("./mcp.mjs");
    connection = sessions.get(key);
    if (!connection) {
      connection = (connect ?? connectMcp)(MCP_TARGETS[provider], `${origin}/vibegarden/agent/callback/${provider}`);
      sessions.set(key, connection);
    }
    return connection;
  }

  function save(map, key, value) {
    map.set(key, value);
    if (map.size > recent) map.delete(map.keys().next().value);
  }

  function view(job) {
    const { origin, check, nodeId, ...result } = job;
    return { ...result, canVerify: !!check };
  }

  async function finishJob(job, draft, connection) {
    try {
      const result = await run({
        provider: draft.provider, target: draft.target, prompt: draft.prompt, cwd: repo, scope: app ?? ".",
        signal: abort.signal, connection, progress: (text) => { job.progress = short(text, 1600); },
      });
      job.summary = short(result.summary);
      job.diff = short(result.diff, 30000);
      job.editor = result.editor;
      job.status = result.submitted ? "submitted" : "finished";
      if (job.status === "finished" && job.check) {
        const checked = await recheck(job, job.origin, true);
        if (checked.error) job.verification = { status: "not-run", reason: checked.error };
      }
    } catch (error) {
      job.status = "failed";
      job.summary = short(error.message) || "The agent couldn't finish.";
    } finally {
      active = null;
    }
  }

  async function recheck(job, origin, holdActive = false) {
    const { check } = job;
    const url = appUrl?.() ?? origin;
    const current = garden.graph.nodes.find((node) => node.id === job.nodeId);
    if (!current || JSON.stringify(testFor(garden, current)) !== JSON.stringify(check)) {
      return { error: "This test changed since the request. Start a new request to check its current definition." };
    }
    job.verification = { status: "running" };
    active = job.id;
    let temp;
    try {
      temp = await mkdtemp(join(tmpdir(), "vibegarden-check-"));
      const runTests = verify ?? (await import("../tests/run.mjs")).runTests;
      const [result] = await runTests({ baseUrl: url, tests: [check.test], settings: check.settings, out: temp, retry: false });
      const { status, reason } = result;
      const fresh = garden.graph.nodes.find((node) => node.id === job.nodeId);
      if (!fresh || JSON.stringify(testFor(garden, fresh)) !== JSON.stringify(check)) {
        job.verification = { status: "not-run", reason: "The test changed during verification." };
      } else {
        job.verification = { status, reason: short(reason ?? result.broken?.saw, 1200) };
        if (status === "passed" || status === "failed") await garden.act("record-check", { check, result });
      }
    } catch {
      job.verification = { status: "not-run", reason: "Couldn't run this test against the local app." };
    } finally {
      if (temp) await rm(temp, { recursive: true, force: true }).catch(() => {});
      if (!holdActive) active = null;
    }
    return view(job);
  }

  async function execute(input, origin) {
    if (!input || typeof input !== "object") return { error: "Vibegarden expected a request." };
    const { action, provider, id } = input;
    if (action === "connect" && remote(provider)) return (await session(provider, origin)).connect();
    if (action === "prepare" && input.notes !== undefined) {
      if (!Object.hasOwn(PROVIDER_NAMES, provider)) return { error: "Choose an agent." };
      const task = notesTask({ garden, notes: input.notes, out, provider });
      if (task.error) return task;
      const target = providerTarget(provider, short(input.target, 500).trim());
      const draft = { id: randomUUID(), provider, target, origin, nodeId: task.nodeId, check: null, prompt: task.prompt, expires: Date.now() + 15 * 60 * 1000 };
      save(pending, draft.id, draft);
      return { id: draft.id, target, prompt: draft.prompt, canVerify: false };
    }
    if (action === "prepare") {
      if (!Object.hasOwn(PROVIDER_NAMES, provider)) return { error: "Choose an agent." };
      const request = short(input.request, 4000).trim();
      const node = garden.graph?.nodes.find((item) => item.id === input.node);
      if (!request || !node || !["page", "test"].includes(node.type)) return { error: "Choose a page or test and describe the change." };
      const target = providerTarget(provider, short(input.target, 500).trim());
      const draft = {
        id: randomUUID(), provider, target, origin, nodeId: node.id,
        check: provider === "claude" ? testFor(garden, node) : null,
        prompt: await taskPrompt({ garden, node, request, out, provider }), expires: Date.now() + 15 * 60 * 1000,
      };
      save(pending, draft.id, draft);
      return { id: draft.id, target, prompt: draft.prompt, canVerify: !!draft.check };
    }
    if (action === "start") {
      const existing = jobs.get(id);
      if (existing?.origin === origin) return view(existing);
      const draft = pending.get(id);
      if (!draft || draft.origin !== origin || Date.now() >= draft.expires || draft.provider === "bolt") return { error: "Review the request before sending it." };
      let connection;
      if (remote(draft.provider)) {
        connection = await session(draft.provider, origin);
        if (!connection.connected) return { error: `Connect ${PROVIDER_NAMES[draft.provider]} first.` };
      }
      if (active) return { error: "Another agent or test is still running in this garden." };
      if (pending.get(id) !== draft) return jobs.has(id) ? view(jobs.get(id)) : { error: "Review a new request." };
      const node = garden.graph?.nodes.find((item) => item.id === draft.nodeId);
      if (!node || (draft.check && JSON.stringify(testFor(garden, node)) !== JSON.stringify(draft.check))) {
        return { error: "That page or test changed. Review a new request." };
      }
      pending.delete(id);
      const job = {
        id, origin, provider: draft.provider, nodeId: node.id, status: "running",
        check: draft.check,
      };
      active = job.id;
      save(jobs, id, job);
      void finishJob(job, draft, connection);
      return view(job);
    }
    const job = jobs.get(id);
    if (!job || job.origin !== origin) return { error: "This request isn't in the current garden session." };
    if (action === "status") return view(job);
    if (action === "verify" && job.status === "finished" && job.check && !active) return recheck(job, origin);
    return { error: "This action isn't available for the current request." };
  }

  return {
    token,
    async execute(input, origin) {
      try { return await execute(input, origin); }
      catch (error) { return { error: short(error.message, 1200) || "Vibegarden couldn't complete the request." }; }
    },
    async callback(provider, url) {
      if (!remote(provider)) return false;
      try { return (await sessions.get(`${provider} ${url.origin}`)?.finish(url.searchParams)) ?? false; }
      catch { return false; }
    },
    close() {
      abort.abort();
      for (const connection of sessions.values()) Promise.resolve(connection.close()).catch(() => {});
    },
  };
}

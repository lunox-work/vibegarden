import { randomUUID } from "node:crypto";
import { PROVIDER_NAMES, providerTarget, runProvider } from "./providers.mjs";
import { NOTE_LIMIT, cleanNote, notesPrompt, promptContext } from "../notes.mjs";
import { nodeOf, pageById, pageIn } from "../pages.mjs";

const recent = 20;
const short = (value, max = 8000) => typeof value === "string" ? value.slice(0, max) : "";
const remote = (provider) => provider === "lovable" || provider === "replit";

function taskPrompt({ garden, node, request }) {
  const role = garden.graph.roles.find((item) => item.name === node.role);
  const references = new Set((nodeOf(node).evidence ?? []).filter((item) => item.file).map((item) => `${item.file}:${item.line ?? 1}`));
  const lines = [
    request,
    "",
    `Page: ${node.label} (${node.path})`,
    ...(garden.graph.source?.app ? [`App folder: ${garden.graph.source.app}`] : []),
    ...(role?.label ? [`Journey: ${role.label}`] : []),
    ...(references.size ? [`Source: ${[...references].slice(0, 12).join(", ")}`] : []),
    "Make the requested change in the selected project. Keep the work in development for review.",
  ];
  return short(lines.join("\n"), 14000);
}

// Notes on parts of page pictures: each on a page in this garden, cleaned
// as the viewer cleans them, into the same request the viewer copies. Only
// pictures in this garden's output folder are named for a local agent
function notesTask({ garden, notes, out, provider }) {
  if (!Array.isArray(notes) || !notes.length || notes.length > NOTE_LIMIT) return { error: `Pin between 1 and ${NOTE_LIMIT} notes.` };
  const clean = notes.map(cleanNote);
  if (clean.some((n) => !n || !pageById(garden.graph, n.node))) return { error: "A note's page isn't in this garden any more. Pin it again." };
  const local = provider === "claude" && out;
  const graph = { ...garden.graph, out: local ? out : "" };
  const context = promptContext(graph);
  const lines = [notesPrompt(context, clean.map((n) => (local ? n : { ...n, shot: null })), { at: garden.graph.generatedAt })];
  if (garden.graph.source?.app) lines.push("", `App folder: ${garden.graph.source.app}`);
  lines.push("", "Make the requested changes in the selected project. Keep the work in development for review.");
  return { prompt: short(lines.join("\n"), 14000), nodeId: clean[0].node };
}

export function createAgentActions({ garden, repo, app, out, run = runProvider, connect }) {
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
    const { origin, nodeId, ...result } = job;
    return result;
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
    } catch (error) {
      job.status = "failed";
      job.summary = short(error.message) || "The agent couldn't finish.";
    } finally {
      active = null;
    }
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
      const draft = { id: randomUUID(), provider, target, origin, nodeId: task.nodeId, prompt: task.prompt, expires: Date.now() + 15 * 60 * 1000 };
      save(pending, draft.id, draft);
      return { id: draft.id, target, prompt: draft.prompt };
    }
    if (action === "prepare") {
      if (!Object.hasOwn(PROVIDER_NAMES, provider)) return { error: "Choose an agent." };
      const request = short(input.request, 4000).trim();
      // The page as the journey it was asked from sees it
      const found = pageById(garden.graph, input.node), asked = typeof input.role === "string" ? input.role : found?.role;
      const node = found && ((asked && pageIn(garden.graph, asked, found.page.path)) || found.page);
      if (!request || !node) return { error: "Choose a page and describe the change." };
      const target = providerTarget(provider, short(input.target, 500).trim());
      const draft = { id: randomUUID(), provider, target, origin, nodeId: node.id, prompt: taskPrompt({ garden, node, request }), expires: Date.now() + 15 * 60 * 1000 };
      save(pending, draft.id, draft);
      return { id: draft.id, target, prompt: draft.prompt };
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
      if (active) return { error: "Another agent is still running in this garden." };
      if (pending.get(id) !== draft) return jobs.has(id) ? view(jobs.get(id)) : { error: "Review a new request." };
      const node = pageById(garden.graph, draft.nodeId)?.page;
      if (!node) return { error: "That page changed. Review a new request." };
      pending.delete(id);
      const job = { id, origin, provider: draft.provider, nodeId: node.id, status: "running" };
      active = job.id;
      save(jobs, id, job);
      void finishJob(job, draft, connection);
      return view(job);
    }
    const job = jobs.get(id);
    if (!job || job.origin !== origin) return { error: "This request isn't in the current garden session." };
    if (action === "status") return view(job);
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

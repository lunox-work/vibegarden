import { setTimeout as delay } from "node:timers/promises";
import { runClaude } from "./claude.mjs";

export const PROVIDER_NAMES = { claude: "Claude Code", lovable: "Lovable", replit: "Replit", bolt: "Bolt" };
const idPattern = /^[a-z0-9][a-z0-9_-]{0,79}$/i;

function targetId(provider, target) {
  if (idPattern.test(target)) return target;
  let url;
  try { url = new URL(target); } catch { return null; }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
  if (provider === "lovable" && url.hostname === "lovable.dev") {
    const id = /^\/projects\/([^/]+)\/?$/.exec(url.pathname)?.[1];
    return idPattern.test(id ?? "") ? id : null;
  }
  if (provider === "replit" && url.hostname === "replit.com" && /^\/@[^/]+\/[^/]+\/?$/.test(url.pathname)) return url.origin + url.pathname;
  if (provider === "bolt" && url.hostname === "bolt.new" && /^\/~\/[^/]+\/?$/.test(url.pathname)) return url.origin + url.pathname;
  return null;
}

export function providerTarget(provider, raw) {
  if (provider === "claude") return null;
  const target = targetId(provider, raw);
  if (!target || (provider === "bolt" && !target.startsWith("https://"))) {
    throw new Error(`Enter the ${PROVIDER_NAMES[provider]} project URL${provider === "bolt" ? "" : " or ID"}.`);
  }
  return target;
}

const summaryOf = (value) => typeof value === "string" ? value : [value?.summary, value?.response, value?.message, value?.content, value?.text].find((str) => typeof str === "string") ?? "";
const dataOf = (value) => value?.data ?? value;

export async function runProvider({ provider, target, prompt, cwd, scope, connection, progress, signal, claude = runClaude }) {
  if (provider === "claude") return claude({ cwd, scope, prompt, signal, progress });
  const call = (method, args) => connection.call(method, args, {
    signal, timeout: 10 * 60 * 1000, resetTimeoutOnProgress: true, maxTotalTimeout: 10 * 60 * 1000,
    onprogress: ({ message }) => { if (message) progress(message); },
  }).then(dataOf);
  if (provider === "lovable") {
    const editor = `https://lovable.dev/projects/${target}`;
    const args = { project_id: target, message: prompt, wait: false };
    let result = await call("send_message", args);
    const messageId = result?.message_id ?? result?.message?.id ?? result?.id;
    const threadId = result?.thread_id;
    if (!messageId) {
      return { submitted: true, editor, summary: summaryOf(result) || "Open Lovable to follow the request." };
    }
    const waiting = new Set(["pending", "queued", "running", "in_progress", "processing"]);
    const until = Date.now() + 8 * 60 * 1000;
    while (waiting.has(result?.status) && Date.now() < until) {
      progress("Lovable is working…");
      await delay(2000, undefined, { signal });
      result = await call("get_message", {
        project_id: target, message_id: messageId, ...(threadId ? { thread_id: threadId } : {}), wait_seconds: 25,
      });
    }
    if (waiting.has(result?.status) || ["awaiting_input", "paused"].includes(result?.status)) {
      return { editor, submitted: true, summary: summaryOf(result) || "Open Lovable to continue this request." };
    }
    if (["failed", "error", "cancelled", "canceled", "stopped"].includes(result?.status)) {
      throw new Error(summaryOf(result) || "Lovable stopped this request. Open the project for details.");
    }
    const response = await call("get_diff", { project_id: target, message_id: messageId }).catch(() => null);
    return {
      summary: summaryOf(result) || "Lovable returned a response. Open the project to review it.",
      diff: typeof response === "string" ? response : response?.diff,
      editor,
    };
  }
  let replId = target;
  const editor = target.startsWith("https://") ? target : null;
  if (editor) {
    const result = await call("search_apps", { url: editor });
    const apps = Array.isArray(result) ? result : result?.apps ?? result?.results ?? [result];
    if (apps.length !== 1) throw new Error("Choose the exact Replit editor URL or enter its app ID.");
    replId = apps[0]?.replId ?? apps[0]?.id;
    if (!idPattern.test(replId ?? "")) throw new Error("Replit couldn't identify that app.");
  }
  const result = await call("update_app_using_prompt", { replId, changeDescription: prompt });
  return {
    summary: summaryOf(result) || "Replit accepted the request. Open the app to follow the update.",
    editor,
    submitted: true,
  };
}

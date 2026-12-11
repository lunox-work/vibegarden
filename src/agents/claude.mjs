import { spawn, execFile } from "node:child_process";
import { createInterface } from "node:readline";
import { promisify } from "node:util";

const exec = promisify(execFile);
const editTools = "Read,Glob,Grep,Edit,Write";

export async function runClaude({ cwd, scope, prompt, signal, progress }) {
  const child = spawn("claude", [
    "-p", "--output-format", "stream-json", "--verbose",
    "--tools", editTools, "--permission-mode", "acceptEdits",
    "--strict-mcp-config", "--disallowedTools", "mcp__*",
  ], { cwd, signal: AbortSignal.any([signal, AbortSignal.timeout(15 * 60 * 1000)]), stdio: ["pipe", "pipe", "ignore"] });
  const closed = new Promise((done, fail) => {
    child.once("error", (error) => fail(error.code === "ENOENT"
      ? new Error("Install Claude Code and start Vibegarden from a terminal that can run claude.")
      : error));
    child.once("close", done);
  });
  child.stdin.on("error", () => {});
  child.stdin.end(prompt);
  let result = null;
  const lines = createInterface({ input: child.stdout });
  lines.on("line", (line) => {
    let event;
    try { event = JSON.parse(line); } catch { return; }
    if (event.type === "assistant") {
      const text = event.message?.content?.filter((part) => part.type === "text").map((part) => part.text).join("\n");
      if (text) progress(text);
    } else if (event.type === "result") result = event;
  });
  const status = await closed;
  if (status !== 0 || result?.is_error || !result) {
    throw new Error(result?.result || "Claude Code ended before returning a result. Check its sign-in in your terminal.");
  }
  const summary = result.result || "Claude Code finished.";
  const diff = await exec("git", ["diff", "--no-ext-diff", "--no-color", "HEAD", "--", scope], { cwd, maxBuffer: 1024 * 1024, signal })
    .then(({ stdout }) => stdout.slice(0, 30000), () => "");
  const untracked = await exec("git", ["ls-files", "--others", "--exclude-standard", "--", scope], { cwd, signal }).then(({ stdout }) => stdout.trim(), () => "");
  return { summary, diff: [diff, untracked && `Untracked files in this checkout:\n${untracked}`].filter(Boolean).join("\n") };
}

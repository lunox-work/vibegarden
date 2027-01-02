// Asks the model, through Claude Code and the sign-in of whoever runs this: on
// AWS the token a person made with `claude setup-token`, here their own. That
// sign-in may be used for its owner's repositories alone (see "Whose" in the
// spec): anybody else's need a key of the API.
// Spec: docs/specs/2027-01-01-github-app-design.md
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { MODEL, SCHEMA, SYSTEM } from "./lines.mjs";

// No tools, none of the person's or a project's own settings, nothing kept
const ARGS = ["-p", "--model", MODEL, "--effort", "medium", "--tools", "", "--safe-mode", "--strict-mcp-config", "--no-session-persistence", "--output-format", "json", "--json-schema", JSON.stringify(SCHEMA), "--system-prompt", SYSTEM];
// It is given nothing else of ours: not AWS's keys, which a function has in its environment
const bare = (env, token) => ({ ...Object.fromEntries(["PATH", "HOME", "USER", "LANG", "TMPDIR"].filter((name) => env[name]).map((name) => [name, env[name]])), DISABLE_AUTOUPDATER: "1", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1", ...(token ? { CLAUDE_CODE_OAUTH_TOKEN: token } : {}) });

// What it answered, held to the schema. Throws where it gave no answer
export async function askModel(prompt, { token = null, ms = 180_000, command = "claude", env = process.env } = {}) {
  const child = spawn(command, ARGS, { cwd: tmpdir(), env: bare(env, token), stdio: ["pipe", "pipe", "pipe"], signal: AbortSignal.timeout(ms) });
  let out = "", err = "";
  child.stdout.on("data", (c) => { out += c; });
  child.stderr.on("data", (c) => { err = (err + c).slice(-2000); });
  child.stdin.on("error", () => {});
  child.stdin.end(prompt);
  await new Promise((done, fail) => {
    child.once("error", (error) => fail(error.code === "ENOENT" ? new Error("Claude Code isn't installed") : error.name === "AbortError" ? new Error("The model took too long to answer") : error));
    child.once("close", done);
  });
  let said = null;
  try { said = JSON.parse(out); } catch { /* it ended before it answered */ }
  if (!said?.structured_output || said.is_error) throw new Error(`The model gave no answer: ${String(said?.result || err.trim() || "Claude Code ended early").split("\n")[0].slice(0, 300)}`);
  return said.structured_output;
}

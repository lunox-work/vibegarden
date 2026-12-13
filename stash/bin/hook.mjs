#!/usr/bin/env node
// Claude Code runs this for the hooks `vibegarden init` writes into
// .claude/settings.json: `hook.mjs <prompt|edit|stop> [--app <folder>]`, with
// the event's JSON on stdin. The decisions are in src/hooks.mjs. It is never
// in the way by accident: any error ends with exit 0 and no output
import { runHook } from "../src/hooks.mjs";

const [event, flag, app] = process.argv.slice(2);
try {
  let text = "";
  for await (const chunk of process.stdin) text += chunk;
  const answer = await runHook(event, JSON.parse(text || "{}"), { app: flag === "--app" ? app : null });
  if (answer) process.stdout.write(JSON.stringify(answer) + "\n");
} catch {}
process.exitCode = 0;

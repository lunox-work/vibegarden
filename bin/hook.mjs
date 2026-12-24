#!/usr/bin/env node
// Run by the Claude Code hooks `vibegarden init` writes (src/init.mjs):
//   turn-start   before a prompt: notes how the app's files stand
//   turn-end     as the turn ends: one line to the person where it changed
//                something they can look at on the tree
//   listen       beside an open session: waits for what the person sends it
//                from the garden, and hands it over by exiting with 2
//                (docs/specs/2026-12-24-send-to-agent-design.md)
// The first two never block, never speak to the agent and always exit 0, and
// listen exits 0 unless the person sent something: any error is silence. The verbs 0.5.0's hooks used (prompt, edit, bash, stop; set aside
// in stash/) answer nothing, until init replaces those hooks.
// Spec: docs/specs/2026-12-23-change-hook-design.md
const GIVE_UP_MS = Number(process.env.VIBEGARDEN_HOOK_MS) || 12000;
const [verb, ...args] = process.argv.slice(2);
const quit = () => process.exit(0);
process.on("uncaughtException", quit);
process.on("unhandledRejection", quit);

async function read() {
  let text = "";
  for await (const chunk of process.stdin) text += chunk;
  return JSON.parse(text);
}
if (verb === "listen" && process.env.VIBEGARDEN_HOOK !== "0") {
  let said = null;
  try {
    const input = await read(), at = args.indexOf("--app"), app = at >= 0 ? args[at + 1] ?? null : null;
    const [{ repoOf }, { defaultOut }, { inboxIn, listen }] = await Promise.all([import("../src/turn-start.mjs"), import("../src/suite-paths.mjs"), import("../src/inbox.mjs")]);
    const repo = await repoOf(process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd());
    if (repo) said = await listen({ input, dir: inboxIn(defaultOut(repo, app)) });
  } catch { /* nothing to hand over */ }
  if (said) { await new Promise((done) => { process.stderr.write(said, done); }); process.exit(2); }
}
if (["turn-start", "turn-end"].includes(verb) && process.env.VIBEGARDEN_HOOK !== "0") {
  setTimeout(quit, GIVE_UP_MS).unref();
  try {
    // The TypeScript parser read ready compiled from the second turn on
    const { enableCompileCache } = await import("node:module");
    enableCompileCache?.();
    const input = await read(), at = args.indexOf("--app"), app = at >= 0 ? args[at + 1] ?? null : null;
    const dir = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
    if (verb === "turn-start") {
      const { turnStart } = await import("../src/turn-start.mjs");
      await turnStart({ input, dir, app });
    } else {
      const { turnEnd } = await import("../src/turn-end.mjs");
      const find = async (where) => (await import("../src/garden-address.mjs")).gardenAddress({ ...where, dir });
      const line = await turnEnd({ input, dir, app, find });
      if (line) await new Promise((done) => { process.stdout.write(`${JSON.stringify({ systemMessage: line })}\n`, done); });
    }
  } catch { /* the person's turn matters more than this line */ }
}
quit();

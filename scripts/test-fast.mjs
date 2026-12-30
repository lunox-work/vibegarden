// npm run test:unit: every test file but the slow ones named here. A new file
// is in it without being listed; name it here only when it takes more than a few
// seconds. npm test and CI run them all.
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const SLOW = `
  agent-actions backend-view bar-view bubble change-capture change-copy
  change-deadline change-elements change-index change-pages change-replay
  change-versions changes-view contracts corpus-forms demo-apart dev-signin
  dev-tools e2e festive hosts kept-browser live-frame logic-view new-year
  page-history-view pictures point render shots showcase signin signin-idb
  signin-session-storage sketch-view sql-view stand-in-server time-machine
  traffic turn viewer-waits visual-history
`.trim().split(/\s+/);

const root = fileURLToPath(new URL("..", import.meta.url));
const all = readdirSync(new URL("../test/", import.meta.url)).filter((f) => f.endsWith(".test.mjs")).map((f) => f.slice(0, -".test.mjs".length)).sort();
const gone = SLOW.filter((name) => !all.includes(name));
if (gone.length) {
  console.error(`scripts/test-fast.mjs names tests that aren't in test/: ${gone.join(", ")}`);
  process.exit(1);
}
const files = all.filter((name) => !SLOW.includes(name)).map((name) => `test/${name}.test.mjs`);
const { status, error } = spawnSync(process.execPath, ["--import", "./test/fixtures/own-sessions.mjs", "--test", ...process.argv.slice(2), ...files], { cwd: root, stdio: "inherit" });
if (error) throw error;
process.exit(status ?? 1);

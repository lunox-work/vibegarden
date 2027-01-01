// Loaded before every test file (--import in package.json): the saved
// sign-ins, and the owner files beside them (homeName in
// src/suite-paths.mjs), go to a folder of this process's own, never the
// person's ~/.vibegarden/.sessions. A test that sets VIBEGARDEN_SESSIONS
// itself puts this one back when it ends
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

if (!process.env.VIBEGARDEN_SESSIONS) {
  const dir = mkdtempSync(join(tmpdir(), "vibegarden-test-sessions-"));
  process.env.VIBEGARDEN_SESSIONS = dir;
  process.on("exit", () => rmSync(dir, { recursive: true, force: true }));
}

// An app in these tests is one its person set up: the garden has its prompts
// and .env files (src/allowed.mjs). test/allowed.test.mjs is of the others
process.env.VIBEGARDEN_PROMPTS ??= "1";
process.env.VIBEGARDEN_OLD_ENV ??= "1";

// The viewer's tests are of the ordinary tree, whatever the day they run
// (src/viewer/festive.js); test/festive.test.mjs is Christmas's own
process.env.VIBEGARDEN_CHRISTMAS ??= "0";
process.env.VIBEGARDEN_LUNAR_NEW_YEAR ??= "0";

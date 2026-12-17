// npm run test:apps [-- app…]: Vibegarden's whole run on the six apps in
// test/apps, or on the ones named (brochure, starter, spa, next-saas,
// monorepo, server), then their report (scripts/apps-report.mjs). Exits with the
// run's code. Spec: docs/specs/2026-12-13-apps-ci-design.md
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const env = { ...process.env, ...(process.argv.length > 2 ? { VIBEGARDEN_APPS: process.argv.slice(2).join(" ") } : {}) };
const run = spawnSync(process.execPath, ["--test", "--test-reporter=spec", here("../test/apps/apps.test.mjs")], { stdio: "inherit", env });
spawnSync(process.execPath, [here("apps-report.mjs")], { stdio: "inherit", env });
process.exit(run.status ?? 1);

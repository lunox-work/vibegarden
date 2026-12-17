// Vibegarden's whole run on six small apps, simplest first, each built by
// its own file here and checked by test/apps/run.mjs. Outside `npm test`:
// run with `npm run test:apps`, as CI does in a job of its own. Names after
// it run those apps alone: `npm run test:apps -- spa monorepo`.
// Spec: docs/specs/2026-12-13-apps-ci-design.md
import { before, after, test } from "node:test";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { REPORTS, runApp } from "./run.mjs";
import brochure from "./brochure.mjs";
import starter from "./starter.mjs";
import spa from "./spa.mjs";
import nextSaas from "./next-saas.mjs";
import monorepo from "./monorepo.mjs";
import server from "./server.mjs";

export const APPS = [brochure, starter, spa, nextSaas, monorepo, server];
const only = (process.env.VIBEGARDEN_APPS ?? "").split(/[\s,]+/).filter(Boolean);

// One run at a time in a reports folder: two would remove each other's
// files. A lock left by a run that has ended is taken over
const LOCK = join(REPORTS, ".running");
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };
before(async () => {
  await mkdir(REPORTS, { recursive: true });
  const holder = Number(await readFile(LOCK, "utf8").catch(() => ""));
  if (holder && holder !== process.pid && alive(holder)) throw new Error(`Another run of the apps (process ${holder}) is writing to ${REPORTS}. Wait for it, or set VIBEGARDEN_APPS_OUT to another folder.`);
  await writeFile(LOCK, String(process.pid));
});
after(() => rm(LOCK, { force: true }));

for (const app of APPS) {
  test(`${app.title}: ${app.stack}`, { skip: only.length > 0 && !only.includes(app.name), timeout: 20 * 60000 }, (t) => runApp(t, app));
}

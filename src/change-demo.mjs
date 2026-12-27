// A demo login (src/demo/) for one version of the app, before or after a
// change: what that version's own code says of its account, the ways its
// pages are tried in, and, where its server checks who is signed in, what
// it is run with so that everything it asks is made up.
// Spec: docs/specs/2026-12-17-demo-login-design.md
import { readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { furnish, inCopy, isHeld } from "./demo/copy.mjs";
import { waysOf } from "./demo/open.mjs";
import { readDemo } from "./demo/read.mjs";
import { appContext, walk } from "./routes/files.mjs";
import { isSource } from "./source-files.mjs";

// Not a demo login's way: none can get in there, so only the person's own
// sign-in is tried (demoWaysFor in src/garden.mjs)
export const PERSON_ALONE = "signin";
// Those of a version run with made-up settings, beside the ones in the
// browser: with sample rows in a database of its own (src/demo/database.mjs),
// and with its lists empty, for a page that breaks on one. Each of the two is
// a start of its own, so nothing a page reads changes under it
export const COPY = "copy", COPY_INSIDE = "copy inside", COPY_ROWS = "copy rows", COPY_ROWS_INSIDE = "copy rows inside";
const WAYS = new Map([...waysOf({ standIn: true, samples: true }), { name: COPY, copy: true }, { name: COPY_INSIDE, copy: true, inside: true }, { name: COPY_ROWS, copy: true, rows: true }, { name: COPY_ROWS_INSIDE, copy: true, rows: true, inside: true }].map((way) => [way.name, way]));
export const wayNamed = (name) => WAYS.get(name) ?? null;

// Read once a start, and only for a signed-in user's page. Its .env files
// may be links to the app's own, which walk() leaves out
export function readVersion(dir) {
  let reading = null;
  return () => (reading ??= (async () => {
    const files = await walk(dir), env = (await readdir(dir).catch(() => [])).filter((name) => /^\.env(?:\.|$)/.test(name) && !files.includes(name));
    const ctx = appContext(dir, [...files, ...env]), sources = files.filter(isSource);
    return { ctx, sources, demo: await readDemo(ctx, sources) };
  })().catch(() => null));
}

// For withChangeCopy: the version read, then every .env file, key and
// database in its folder taken away (a link alone, never what it leads to)
// before anything of its own runs (its database's push, src/demo/database.mjs)
// and its server starts with made-up settings. Its database is made from
// that version's own declarations, so an old version never meets today's
export const furnishWith = (journeys, { samples = false } = {}) => async ({ dir, copy, home, url, framework }) => {
  const read = await readVersion(dir)();
  if (!read) throw new Error("This version’s code couldn’t be read for a demo login.");
  const clear = async () => {
    for (const folder of new Set([copy, dir])) for (const name of await readdir(folder)) if (isHeld(name)) await rm(join(folder, name), { recursive: true, force: true });
    for (const file of await walk(copy)) if (isHeld(file.split("/").at(-1))) await rm(join(copy, file), { force: true });
  };
  const furnished = await furnish({ dir, home, url, framework, ctx: read.ctx, sources: read.sources, demo: read.demo, journeys, samples, clear });
  return { ...furnished, demo: inCopy(read.demo, furnished) };
};

// A dev script that starts its own database (docker compose up, supabase
// start, a local Postgres such as pglite-server) beside the app: the corpus
// gives the app the copy's kind of database (src/demo/database.mjs, D2's:
// PGlite on a free port, its tables from the app's migrations or its ORM's
// push) in its place, points the app's settings at it, and runs the rest of
// the dev script without the part that started one.
// Spec: docs/specs/2026-12-18-sign-in-that-holds-design.md, F1
import { DEMO_SECRET } from "../../src/demo/copy.mjs";
import { databaseOf, databaseWords, makeDatabase } from "../../src/demo/database.mjs";
import { readDemo } from "../../src/demo/read.mjs";

// What starts a database, in a command
export const STARTS_DATABASE = /(?:^|[\s;&|(])(?:docker(?:-compose|\s+compose)(?:\s+-\S+(?:\s+[^-\s]\S*)?)*\s+up\b|supabase\s+start\b|pglite-server\b|pg_ctl\b[^;&|]*\bstart\b|postgres\s+-D\b|prisma\s+dev\b|turso\s+dev\b)/;

// A glob of npm-run-all's (dev:*) as a pattern: * within a part, ** across
const globOf = (name) => new RegExp(`^${name.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*\*/g, "\0").replace(/\*/g, "[^:]*").replace(/\0/g, ".*")}$`);
// The words of a command line, quotes kept together
const wordsOf = (line) => [...line.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3]);
const quote = (word) => (/^[\w@%+=:,./*-]+$/.test(word) ? word : `'${word.replace(/'/g, "'\\''")}'`);

// Whether a script, or one it runs by name, starts a database
function starts(scripts, line, seen = new Set()) {
  if (STARTS_DATABASE.test(line)) return true;
  const run = /^(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?([\w:.-]+)\s*$/.exec(line.trim());
  if (run && scripts[run[1]] != null && !seen.has(run[1])) { seen.add(run[1]); return starts(scripts, scripts[run[1]], seen); }
  return false;
}

// The dev script with the part that starts a database left out:
// { script, dropped } or null where it starts none, or where nothing of it
// would be left. Reads run-p, npm-run-all and concurrently, whose parts run
// side by side, and commands joined by && or ; that run one after another
export function withoutDatabase(pkg) {
  const scripts = pkg?.scripts ?? {}, dev = scripts.dev;
  if (!dev) return null;
  const dropped = [];
  // Side by side: run-p a b, npm-run-all -p|--parallel a b
  const side = /^(run-p|npm-run-all)\s+(.*)$/.exec(dev.trim());
  if (side) {
    const words = wordsOf(side[2]), kept = [];
    for (const word of words) {
      if (word.startsWith("-")) { kept.push(word); continue; }
      const names = Object.keys(scripts).filter((n) => globOf(word).test(n));
      const db = names.filter((n) => starts(scripts, scripts[n]));
      if (!db.length) { kept.push(word); continue; }
      dropped.push(...db);
      // A glob that took in the database's script: the rest of what it named
      kept.push(...names.filter((n) => !db.includes(n)));
    }
    const left = kept.filter((w) => !w.startsWith("-"));
    if (!dropped.length || !left.length) return null;
    // One left needs nothing to run it beside another
    return { script: left.length === 1 && scripts[left[0]] != null ? `npm run ${quote(left[0])}` : `${side[1]} ${kept.map(quote).join(" ")}`, dropped };
  }
  // Side by side: concurrently "a" "b"
  const together = /^concurrently\s+(.*)$/.exec(dev.trim());
  if (together) {
    const words = wordsOf(together[1]), kept = [];
    for (let i = 0; i < words.length; i++) {
      const word = words[i];
      // Its own options, and the value of one that takes one (-n, --names)
      if (word.startsWith("-")) { kept.push(word); if (/^(?:-[nNcpPs]|--names|--prefix-colors|--prefix|--success|--kill-signal|--restart-tries|--max-processes)$/.test(word) && i + 1 < words.length) kept.push(words[++i]); continue; }
      if (starts(scripts, word)) dropped.push(word); else kept.push(word);
    }
    const left = kept.filter((w) => !w.startsWith("-"));
    if (!dropped.length || !left.length) return null;
    return { script: left.length === 1 ? left[0] : `concurrently ${kept.map(quote).join(" ")}`, dropped };
  }
  // One after another: docker compose up -d && next dev
  const parts = dev.split(/\s*(&&|;)\s*/), kept = [];
  for (let i = 0; i < parts.length; i += 2) {
    if (starts(scripts, parts[i])) dropped.push(parts[i]);
    else kept.push(parts[i]);
  }
  if (!dropped.length || !kept.length) return null;
  return { script: kept.join(" && "), dropped };
}

// The database in its place, for an app whose dev script starts one:
// { env, said, close } (env: the app's settings that point at it), or
// { said } where none could be made (the app runs on, its address nowhere)
export async function databaseFor({ dir, scan, home }) {
  const found = await databaseOf(scan.ctx).catch(() => null);
  if (!found) return { said: "no database its code declares" };
  const demo = await readDemo(scan.ctx, scan.sources).catch(() => null);
  if (!demo) return { said: "its people couldn't be read from its code" };
  const env = { PATH: process.env.PATH, HOME: home, TMPDIR: process.env.TMPDIR ?? "/tmp", NODE_ENV: "development" };
  try {
    const made = await makeDatabase({ dir, home, ctx: scan.ctx, sources: scan.sources, shapes: demo.shapes, journeys: ["guest", "member"], env, secret: DEMO_SECRET, found });
    if (!made) return { said: "no database its code declares" };
    // Only what points at the database: the rest of the run's settings stay its own
    const pointed = Object.fromEntries(Object.entries(made.env).filter(([name]) => !(name in env)));
    return { env: pointed, said: databaseWords(made), close: made.close };
  } catch (error) { return { said: `none made: ${String(error?.message ?? error).split("\n")[0].slice(0, 200)}` }; }
}

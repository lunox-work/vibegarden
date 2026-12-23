// Where this app's garden answers, for the line a Claude Code turn ends with
// (src/turn-end.mjs): the local servers working in the app's folder, then the
// ports its setup and a bare `vibegarden` use, each asked which app its garden
// is of (status.json's `garden`). Quick, and never another app's
import { existsSync } from "node:fs";
import { readFile, realpath } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import { listeners } from "./host/listeners.mjs";
import { configuredPort, originOf, setUpInside } from "./host/app-ports.mjs";
import { gardenId } from "./suite-paths.mjs";
import { writeWhole } from "./util.mjs";

const ASK_MS = 1500, OWN_PORT = 5199;
// The garden's app at an origin, "slow" where a server took the connection
// and didn't answer in time (Next builds the garden's route on the first
// request), or null
const askedAt = (origin) => fetch(`${origin}/vibegarden/status.json`, { signal: AbortSignal.timeout(ASK_MS) })
  .then(async (answer) => (answer.ok ? (await answer.json()).garden ?? null : null))
  .catch((error) => (error?.name === "TimeoutError" ? "slow" : null));

const within = (path, home) => path === home || path.startsWith(home + sep);
// What brings the garden up where none answers. In an app init set up it is
// in the app's own dev server; beside any other, a bare vibegarden
async function commandFor({ at, repo, folder, inside }) {
  const into = folder ? `cd ${/[^\w./@-]/.test(folder) ? `"${folder}"` : folder} && ` : "";
  const dev = inside && await readFile(join(at, "package.json"), "utf8").then((s) => JSON.parse(s).scripts?.dev, () => null);
  if (!dev) return `${into}npx vibegarden`;
  const has = (name) => [at, repo].some((dir) => existsSync(join(dir, name)));
  const run = has("pnpm-lock.yaml") ? "pnpm dev" : has("yarn.lock") ? "yarn dev" : has("bun.lock") || has("bun.lockb") ? "bun run dev" : "npm run dev";
  return `${into}${run}, then open /vibegarden`;
}
// servers() stands in for listeners in tests. kept: a file with where it
// answered last, asked first: finding every local server takes a second or
// more on a busy machine
export async function gardenAddress({ repo, app = null, dir = repo, servers = listeners, kept = null }) {
  const at = app ? join(repo, app) : resolve(repo);
  const ids = await Promise.all([gardenId(repo, app), gardenId(repo, null)]);
  const last = kept && await readFile(kept, "utf8").then((s) => s.trim(), () => null);
  if (last && /^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\]):\d+$/.test(last) && ids.includes(await askedAt(last))) return { origin: last, command: null };
  const [home, appHome] = await Promise.all([repo, at].map((path) => realpath(path).catch(() => path)));
  const [list, named, inside] = await Promise.all([servers(), configuredPort(at).catch(() => null), setUpInside(at)]);
  const own = (list ?? []).filter((s) => s.cwd && (within(s.cwd, home) || (s.cwd !== "/" && within(home, s.cwd) && /vibegarden/.test(s.command ?? ""))));
  const origins = [...new Set([...own.map((s) => originOf(s.port, own, list)), ...[named, OWN_PORT].filter(Boolean).map((port) => `http://localhost:${port}`)])].slice(0, 24);
  const said = await Promise.all(origins.map(async (origin) => ({ origin, id: await askedAt(origin) })));
  const found = said.find((s) => ids.includes(s.id))
    ?? (inside ? said.find((s) => s.id === "slow" && own.some((o) => within(o.cwd, appHome) && s.origin.endsWith(`:${o.port}`))) : null);
  if (kept && found) await writeWhole(kept, `${found.origin}\n`).catch(() => {});
  return { origin: found?.origin ?? null, command: found ? null : await commandFor({ at, repo, inside, folder: app && resolve(dir) !== resolve(at) ? app : null }) };
}

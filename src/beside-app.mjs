// The server that stands beside an app in one repository: apps/api by
// apps/web, server/ by client/. What of the repository is no web app of its
// own and holds a server, its data or what it takes, read as today's files
// (src/change-code.mjs says what a change did there).
// Spec: docs/specs/2026-12-23-backend-changes-design.md
import { posix } from "node:path";
import { appContext, ignoredIn, walk } from "./routes/files.mjs";
import { tsconfigAliases } from "./routes/imports.mjs";

const WEB = /^(?:next|vite|nuxt|@sveltejs\/kit|astro|@remix-run\/dev|@react-router\/dev|react-scripts|gatsby|expo|react-native|electron|@angular\/core)$/;
const SERVES = /^(?:express|fastify|hono|elysia|koa|restify|@hapi\/hapi|@nestjs\/core|@trpc\/server|graphql-yoga|@apollo\/server|apollo-server(?:-\w+)?|firebase-functions|prisma|@prisma\/client|drizzle-orm|mongoose|typeorm|sequelize|knex|pg|mysql2?|mongodb|better-sqlite3|convex|zod|yup|valibot|joi)$/;
// Data kept in a folder of the repository's own, whichever package it is in
const DATA = /(?:^|\/)(?:supabase|prisma|drizzle|migrations|convex)\//;

// { ctx, owns }: the files beside the app (paths from the repository's root),
// and whether one that is there no longer, or wasn't yet, was among them; null
// where there are none. app: its folder, never the root
export async function besideContext(repo, app) {
  const root = appContext(repo, await walk(repo, { skip: await ignoredIn(repo) })), packages = [];
  for (const file of root.files) if (posix.basename(file) === "package.json") {
    let of = null;
    try { of = JSON.parse((await root.read(file)) ?? ""); } catch { continue; }
    const names = Object.keys({ ...of?.dependencies, ...of?.devDependencies }), dir = posix.dirname(file);
    packages.push({ dir: dir === "." ? "" : dir, name: typeof of?.name === "string" ? of.name : null, web: names.some((n) => WEB.test(n)), serves: names.some((n) => SERVES.test(n)) });
  }
  // The deepest package a file is in is its own
  packages.sort((a, b) => b.dir.length - a.dir.length);
  const within = (file, dir) => !dir || file.startsWith(`${dir}/`), ownerOf = (file) => packages.find((p) => within(file, p.dir));
  const owns = (file) => {
    if (within(file, app)) return false;
    const owner = ownerOf(file);
    return !owner?.web && Boolean(owner?.serves || DATA.test(file));
  };
  const files = root.files.filter(owns);
  if (!files.length) return null;
  const ctx = appContext(repo, files), served = packages.filter((p) => p.serves && !p.web), aliases = [];
  // One package brings in another by its name
  for (const { dir, name } of packages) if (name && dir && !within(`${dir}/`, app)) aliases.push({ prefix: name, exact: true, targets: [`${dir}/src/index`, `${dir}/index`] }, { prefix: `${name}/`, exact: false, targets: [`${dir}/src/`, `${dir}/`] });
  // Its own short names, where only one package can have meant them
  if (served.length === 1) for (const alias of await tsconfigAliases((file) => root.read(served[0].dir ? `${served[0].dir}/${file}` : file))) aliases.push({ ...alias, targets: alias.targets.map((t) => (served[0].dir ? `${served[0].dir}/${t}` : t)) });
  ctx.aliases = aliases.sort((a, b) => b.prefix.length - a.prefix.length);
  return { ctx, owns };
}

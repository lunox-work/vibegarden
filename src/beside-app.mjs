// The server that stands beside an app in one repository: apps/api by
// apps/web, server/ by client/. What of the repository is no web app of its
// own and holds a server, its data or what it takes, read as today's files
// (src/change-code.mjs says what a change did there).
// Spec: docs/specs/2026-12-23-backend-changes-design.md
import { appContext, ignoredIn, walk } from "./routes/files.mjs";
import { tsconfigAliases } from "./routes/imports.mjs";
import { inFolder, packagesIn } from "./routes/packages.mjs";

const WEB = /^(?:next|vite|nuxt|@sveltejs\/kit|astro|@remix-run\/dev|@react-router\/dev|react-scripts|gatsby|expo|react-native|electron|@angular\/core)$/;
const SERVES = /^(?:express|fastify|hono|elysia|koa|restify|@hapi\/hapi|@nestjs\/core|@trpc\/server|graphql-yoga|@apollo\/server|apollo-server(?:-\w+)?|firebase-functions|prisma|@prisma\/client|drizzle-orm|mongoose|typeorm|sequelize|knex|pg|mysql2?|mongodb|better-sqlite3|convex|zod|yup|valibot|joi)$/;
// Data kept in a folder of the repository's own, whichever package it is in
const DATA = /(?:^|\/)(?:supabase|prisma|drizzle|migrations|convex)\//;

const namesOf = (json) => Object.keys({ ...json.dependencies, ...json.devDependencies });
const serves = ({ json }) => namesOf(json).some((n) => SERVES.test(n)), isWeb = ({ json }) => namesOf(json).some((n) => WEB.test(n));
// Whether a file of the repository is of a server or data beside the app.
// packages: every one of the repository, the deepest first (packagesIn)
export function besideOwner(packages, app) {
  const told = packages.map((p) => ({ dir: p.dir, web: isWeb(p), serves: serves(p) }));
  return (file) => {
    if (inFolder(file, app)) return false;
    const owner = told.find((p) => inFolder(file, p.dir));
    return !owner?.web && Boolean(owner?.serves || DATA.test(file));
  };
}

// { ctx, owns }: the files beside the app (paths from the repository's root),
// and whether one that is there no longer, or wasn't yet, was among them; null
// where there are none. app: its folder, never the root. taken(file): whether
// the app's own reading has it (a package it imports): told there, not here
export async function besideContext(repo, app, taken = () => false) {
  const root = appContext(repo, await walk(repo, { skip: await ignoredIn(repo) })), packages = await packagesIn(root.files, root.read);
  const beside = besideOwner(packages, app), owns = (file) => beside(file) && !taken(file);
  const files = root.files.filter(owns);
  if (!files.length) return null;
  const ctx = appContext(repo, files), served = packages.filter((p) => serves(p) && !isWeb(p)), aliases = [];
  // One package brings in another by its name
  for (const { dir, name } of packages) if (name && dir && !inFolder(`${dir}/`, app)) aliases.push({ prefix: name, exact: true, targets: [`${dir}/src/index`, `${dir}/index`] }, { prefix: `${name}/`, exact: false, targets: [`${dir}/src/`, `${dir}/`] });
  // Its own short names, where only one package can have meant them
  if (served.length === 1) for (const alias of await tsconfigAliases((file) => root.read(served[0].dir ? `${served[0].dir}/${file}` : file))) aliases.push({ ...alias, targets: alias.targets.map((t) => (served[0].dir ? `${served[0].dir}/${t}` : t)) });
  ctx.aliases = aliases.sort((a, b) => b.prefix.length - a.prefix.length);
  return { ctx, owns };
}

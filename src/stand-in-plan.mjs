// How this app's signed-in pages can be sketched with nobody signed in,
// from how it signs people in, where it checks that, and where its data is.
// Asked once for each reading of the code, before the first sketch.
//
// Gives { hook, server, own, people, supabase, undone, by, how, why }:
//   hook      the app's sign-in hook, swapped in the browser (src/stand-in.mjs)
//   server    the dev server's state, when its own requests can be answered
//             for (src/stand-in-server.mjs); null with why otherwise
//   own       what the app's own sign-in functions return (src/stand-in-own.mjs)
//   people    what each journey's person is: { recruiter: { persona: … } }
//   undone    whether all a page saves as it is drawn is undone or never sent
//   by        a print of all this: a sketch made another way is made again
// possible is false when none of it would do
import { createHash } from "node:crypto";
import { isSource } from "./source-files.mjs";
import { UNDONE } from "./stand-in-db.mjs";
import { ownNamesIn, readOwn } from "./stand-in-own.mjs";
import { databaseIsLocal } from "./stand-in-server.mjs";

const LIBRARIES = [["next-auth", "Auth.js"], ["@auth/sveltekit", "Auth.js"], ["better-auth", "Better Auth"], ["@supabase/ssr", "Supabase"], ["@supabase/supabase-js", "Supabase"], ["@clerk/nextjs", "Clerk"], ["@clerk/clerk-react", "Clerk"]];
// Packages a page's writes could go out through, that can't be undone
const OTHERS = [["mongodb", "MongoDB"], ["mongoose", "MongoDB"], ["mysql2", "MySQL"], ["mysql", "MySQL"], ["@neondatabase/serverless", "Neon"], ["@vercel/postgres", "Postgres"], ["@aws-sdk/client-dynamodb", "DynamoDB"], ["firebase-admin", "Firestore"], ["typeorm", "TypeORM"], ["sequelize", "Sequelize"], ["knex", "Knex"], ["@libsql/client", "SQLite"], ["@planetscale/database", "MySQL"]];
const PRISMA_ADAPTERS = /^@prisma\/adapter-/;

export async function planStandIn({ scan, state = null, read = readOwn }) {
  const { ctx } = scan;
  let pkg = {};
  try { pkg = JSON.parse(await ctx.read("package.json") ?? "{}"); } catch { /* none */ }
  const deps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
  const library = LIBRARIES.find(([name]) => deps.includes(name)) ?? null, supabase = deps.some((d) => d.startsWith("@supabase/"));
  const people = Object.fromEntries(scan.roles.filter((r) => r.fields).map((r) => [r.name, r.fields]));
  // Member too, always: one can join later, when a visitor is seen stopped,
  // and a journey the code doesn't name stands for an ordinary person
  people.member ??= Object.values(people)[0] ?? {};
  const others = OTHERS.filter(([name]) => deps.includes(name)), databases = deps.filter((d) => UNDONE.has(d) || PRISMA_ADAPTERS.test(d));
  // A database whose writes can't be undone: only this machine's own
  const far = others.length > 0 && !databaseIsLocal(state?.env?.() ?? process.env);
  let server = state, why = null;
  if (far) { server = null; why = `its data is in ${others[0][1]}, on another machine: what a page saves there as it is drawn couldn't be undone`; }
  let own = {};
  if (state && !library) {
    const files = [];
    for (const f of ctx.files.filter(isSource)) { const text = await ctx.read(f); if (text && ownNamesIn(text).length) files.push(f); }
    own = await read({ dir: ctx.root, files, people });
  }
  const functions = Object.keys(own), hook = scan.standIn ?? null;
  // In the browser alone: a hook, or a library whose answers go through it
  const possible = !!(hook || functions.length || library);
  if (!possible) why = state ? "how the app knows who is signed in wasn't found in its code" : "Vibegarden isn't part of the app's dev server, and its sign-in is its own";
  else if (!state && !hook) why = "Vibegarden isn't part of the app's dev server, so only what the browser asks can be answered";
  const how = functions.length ? `the app's own ${functions.map((k) => k.split("#")[1]).slice(0, 2).join(" and ")}` : library ? library[1] : hook ? `the app's ${hook.hook}` : null;
  const by = createHash("sha1").update(JSON.stringify([!!server, hook?.file, functions, people, library?.[0]])).digest("hex").slice(0, 10);
  return { possible, hook, server, own, people, supabase, undone: !!server && !others.length, databases, by, how, why };
}

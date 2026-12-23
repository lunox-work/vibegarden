// Whether the app's own dev server can answer for a demo login (src/demo/),
// from how it signs people in, where it checks that, and where its data is:
// what opens a page whose sign-in is checked on the server with no private
// copy of the app. Asked once for each reading of the code, before the first
// demo login.
//
// Gives { server, own, people, undone, draws, databases, by, how, why }:
//   server    the dev server's state, when its own requests can be answered
//             for (src/stand-in-server.mjs); null with why otherwise
//   own       what the app's own sign-in functions return (src/stand-in-own.mjs)
//   people    what each journey's person is: { recruiter: { persona: … } }
//   undone    whether all a page saves as it is drawn is undone or never sent
//   draws     whether the pages are drawn on the server
//   by        a print of all this: a page opened another way is opened again
//   inside    the garden is beside the app, whose server draws its pages, and
//             init could put it inside its dev server (Vite, Next.js): the
//             only place what that server checks could be answered
import { createHash } from "node:crypto";
import { isSource } from "./source-files.mjs";
import { UNDONE } from "./stand-in-db.mjs";
import { ownNamesIn, readOwn } from "./stand-in-own.mjs";
import { databaseIsLocal } from "./stand-in-server.mjs";

const LIBRARIES = [["next-auth", "Auth.js"], ["@auth/sveltekit", "Auth.js"], ["better-auth", "Better Auth"], ["@supabase/ssr", "Supabase"], ["@supabase/supabase-js", "Supabase"], ["@clerk/nextjs", "Clerk"], ["@clerk/clerk-react", "Clerk"]];
// Packages a page's writes could go out through, that can't be undone
const OTHERS = [["mongodb", "MongoDB"], ["mongoose", "MongoDB"], ["mysql2", "MySQL"], ["mysql", "MySQL"], ["@neondatabase/serverless", "Neon"], ["@vercel/postgres", "Postgres"], ["@aws-sdk/client-dynamodb", "DynamoDB"], ["firebase-admin", "Firestore"], ["typeorm", "TypeORM"], ["sequelize", "Sequelize"], ["knex", "Knex"], ["@libsql/client", "SQLite"], ["@planetscale/database", "MySQL"]];
const PRISMA_ADAPTERS = /^@prisma\/adapter-/;
const DRAWS = new Set(["next", "@sveltejs/kit", "@tanstack/react-start", "@tanstack/solid-start", "@react-router/dev", "@remix-run/dev", "nuxt", "astro"]);

// Whether an app's pages are drawn in the browser alone: a Vite app with no
// framework whose own server draws them, or checks who is signed in as it
// does. A page's own request carries the made-up cookies (forward in
// src/demo/answer.mjs takes them off its requests for data alone), so a
// server that draws the page could pass them on to its backend, or draw it
// over its data; one that sends the same file to everyone does neither.
// Not known is no
const ALSO_DRAWS = ["@tanstack/start", "@solidjs/start", "@analogjs/platform", "@builder.io/qwik-city", "@qwik.dev/router", "vike", "vite-plugin-ssr", "vinxi", "waku", "@redwoodjs/vite", "rwsdk"];
export function browserDrawn(pkg) {
  const deps = Object.keys({ ...pkg?.dependencies, ...pkg?.devDependencies });
  return deps.includes("vite") && !deps.some((d) => DRAWS.has(d) || ALSO_DRAWS.includes(d));
}

// Whether a builder's preview takes a demo login for an app (sketches:
// "browser" in src/garden.mjs), its server told nothing made up
// (src/demo/apart.mjs): one drawn in the browser alone, and TanStack Start's,
// whose usual guard is the browser's too (Lovable's apps since May 2026). Its
// server draws each page as for a visitor, and the browser takes it from
// there. Where the server itself decides who sees a page (Next.js,
// SvelteKit), that would open nothing
export function previewTakes(pkg) {
  const deps = Object.keys({ ...pkg?.dependencies, ...pkg?.devDependencies });
  return browserDrawn(pkg) || (deps.includes("vite") && deps.some((d) => d === "@tanstack/react-start" || d === "@tanstack/solid-start"));
}

export const NOT_INSIDE = "Vibegarden isn't part of the app's dev server, so what that checks can't be answered";

export async function planStandIn({ scan, state = null, read = readOwn }) {
  const { ctx } = scan;
  let pkg = {};
  try { pkg = JSON.parse(await ctx.read("package.json") ?? "{}"); } catch { /* none */ }
  const deps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
  const library = LIBRARIES.find(([name]) => deps.includes(name)) ?? null;
  const people = Object.fromEntries(scan.roles.filter((r) => r.fields).map((r) => [r.name, r.fields]));
  // Member too, always: one can join later, when a visitor is seen stopped,
  // and a journey the code doesn't name stands for an ordinary person
  people.member ??= Object.values(people)[0] ?? {};
  const others = OTHERS.filter(([name]) => deps.includes(name)), databases = deps.filter((d) => UNDONE.has(d) || PRISMA_ADAPTERS.test(d));
  // A database whose writes can't be undone: only this machine's own
  const far = others.length > 0 && !databaseIsLocal(state?.env?.() ?? process.env);
  let why = !state ? NOT_INSIDE
    : far ? `its data is in ${others[0][1]}, on another machine: what a page saves there as it is drawn couldn't be undone` : null;
  let own = {};
  if (state && !library && !far) {
    const files = [];
    for (const f of ctx.files.filter(isSource)) { const text = await ctx.read(f); if (text && ownNamesIn(text).length) files.push(f); }
    own = await read({ dir: ctx.root, files, people });
  }
  const functions = Object.keys(own);
  if (!why && !library && !functions.length) why = "how the app's server knows who is signed in wasn't found in its code";
  const server = why ? null : state;
  const how = functions.length ? `the app's own ${functions.map((k) => k.split("#")[1]).slice(0, 2).join(" and ")}` : library?.[1] ?? null;
  const draws = deps.some((d) => DRAWS.has(d));
  // samples: such a page made before lists had sample rows is made again
  const by = createHash("sha1").update(JSON.stringify([!!server, functions, people, library?.[0], ...(!draws && library?.[1] === "Supabase" ? ["samples"] : [])])).digest("hex").slice(0, 10);
  return { server, own, people, undone: !!server && !others.length, draws, databases, by, how, why, inside: !state && draws && deps.some((d) => d === "next" || d === "vite") };
}

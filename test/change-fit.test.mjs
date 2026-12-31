// What a version's dev script starts (src/change-fit.mjs), told from the
// script alone, before anything is run
import assert from "node:assert/strict";
import { test } from "node:test";
import { devOf } from "../src/change-fit.mjs";

const of = (dev) => devOf({ scripts: { dev } });

test("a dev script is told by the command it runs, whatever it sets for it first", () => {
  for (const [dev, framework] of [
    ["vite", "vite"], ["vite dev --host", "vite"], ["next dev --turbopack", "next"], ["astro dev", "astro"],
    ["PORT=3000 next dev", "next"], ["NODE_OPTIONS='--max-old-space-size=4096 --inspect' next dev", "next"], ['A=1 B="two words" vite', "vite"],
    ["cross-env INIT_CWD=$PWD next dev", "next"], ["env FORCE_COLOR=1 vite", "vite"],
    ["dotenv -e .env.local -- next dev", "next"], ["dotenv -- vite", "vite"], ["dotenvx run -- next dev", "next"],
    // React Router's and Remix's own commands are Vite with its options
    ["react-router dev", "vite"], ["remix vite:dev", "vite"],
    ["nuxt dev", "nuxt"], ["nuxi dev --port 4000", "nuxt"], ["PORT=3000 nuxt dev", "nuxt"],
  ]) assert.equal(of(dev), framework, dev);
});

test("a script that runs anything else first, or something else altogether, is none", () => {
  for (const dev of ["prisma migrate deploy && next dev", "npm run seed; vite", "A=$(whoami) next dev", 'A="$(whoami)" next dev', "A=`whoami` next dev", "node server.js", "nextra dev", "react-router build", "nuxt build", "nuxt", "tsx watch server.ts", ""]) assert.equal(of(dev), undefined, dev);
  for (const pkg of [null, {}, { scripts: {} }, { scripts: { dev: 1 } }]) assert.equal(devOf(pkg), undefined);
});

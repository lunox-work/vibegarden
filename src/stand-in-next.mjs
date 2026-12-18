// What withVibegarden (src/host/next-config.cjs) adds to a Next config in
// development: the loader on the app's own files, for whichever of
// Turbopack and webpack runs, and the garden's requests told apart
import { createRequire } from "node:module";
import { join } from "node:path";
import { SIGNIN_PATH } from "./signin-words.mjs";
import { standInServer, watchRequests } from "./stand-in-server.mjs";
import { MENTIONS } from "./stand-in-transform.mjs";
import { nextLikeSixteen } from "./util.mjs";

// Middleware that turns a garden's request away to the sign-in page lets it
// through instead. It may run in a sandbox the stand-in can't reach (Next's
// edge), or look for a cookie of the app's own; whatever else it does, such
// as a language put in the address, stays as it is
function passMiddleware(dir, state) {
  const { default: Server } = createRequire(join(dir, "package.json"))("next/dist/server/next-server");
  const run = Server.prototype.runMiddleware;
  if (typeof run !== "function" || run.vibegarden) return;
  Server.prototype.runMiddleware = async function (...args) {
    const result = await run.apply(this, args), response = state.as() && result?.response, to = response && response.status >= 300 && response.status < 400 ? response.headers.get("location") : null;
    if (!to || !SIGNIN_PATH.test(new URL(to, "http://localhost").pathname)) return result;
    return { ...result, response: new Response(null, { headers: { "x-middleware-next": "1" } }) };
  };
  Server.prototype.runMiddleware.vibegarden = true;
}

export function nextVersion(dir) {
  try { return createRequire(join(dir, "package.json"))("next/package.json").version.split(".").map(Number); } catch { return [0, 0]; }
}
export async function prepareNext(config, { dir, loader }) {
  const [major, minor] = nextVersion(dir), state = standInServer("next");
  watchRequests(state);
  try { passMiddleware(dir, state); } catch { /* a Next laid out another way: its middleware decides */ }
  const next = { ...config }, use = { loader, options: { dir } };
  // Both bundlers are told: which one runs isn't always known here
  const at = major > 15 || (major === 15 && minor >= 3) ? "top" : process.env.TURBOPACK ? "experimental" : null;
  if (at) {
    const had = at === "top" ? config.turbopack : config.experimental?.turbo, rules = { ...had?.rules }, turbo = { ...had, rules };
    // 15.6, which came out only as canaries of 16, takes 16's rules
    if (nextLikeSixteen([major, minor])) {
      // A rule of the app's own for the same files is left alone
      for (const ext of ["ts", "tsx", "js", "jsx", "mjs"]) rules[`*.${ext}`] ??= { condition: { all: [{ not: "foreign" }, { content: MENTIONS }] }, loaders: [use] };
    } else {
      // Next 15 names a condition, then gives it a rule. By what a file
      // says, never every file: its own loader runner is one too. And never
      // for the edge, where it can run no loader at all
      turbo.conditions = { ...had?.conditions, "#vibegarden": { path: /\.[cm]?[jt]sx?$/, content: MENTIONS } };
      rules["#vibegarden"] = { foreign: false, "edge-light": false, default: { loaders: [use] } };
    }
    if (at === "top") next.turbopack = turbo;
    else next.experimental = { ...config.experimental, turbo };
  }
  next.webpack = (c, options) => {
    const made = config.webpack?.(c, options) ?? c;
    made.module.rules.push({ test: /\.[cm]?[jt]sx?$/, exclude: /node_modules/, enforce: "pre", use: [use] });
    return made;
  };
  // Next has read the app's .env files into the environment by now
  Object.assign(state, { version: [major, minor], env: () => process.env });
  return next;
}

// A made-up person signed in, for the garden's own requests alone, inside
// the app's dev server: how a page whose sign-in is checked on the server
// opens as a demo login (src/demo/open.mjs, the way server).
//
// The dev server (the Vite plugin, or withVibegarden in next.config) holds
// one state on globalThis: a key made for this run, and which person each
// request is for. The garden's browser carries the key in a cookie of the
// app's own address (standInCookie). A request with it, from this machine,
// runs with that person as as(), which the app's sign-in library then
// answers with (src/stand-in-wrap.mjs, put in front of it by
// src/stand-in-transform.mjs); the cookie is taken off first, so the app
// never sees it. Everyone else's requests run as they always did.
//
// What such a request saves is undone or never sent (src/stand-in-db.mjs,
// supabaseAnswer). Where it can't be, and the database isn't this
// machine's, the state says why (off) and nobody is stood in for.
// Only in a dev server: nothing here is in a build.
// Spec: docs/specs/2026-12-17-lunox-tab-design.md
import { AsyncLocalStorage } from "node:async_hooks";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { Server } from "node:http";
import { databaseWrap } from "./stand-in-db.mjs";
import { standInWrap } from "./stand-in-wrap.mjs";
import { LOCAL_HOSTS } from "./util.mjs";

const STATE = Symbol.for("vibegarden.stand-in");
export const STAND_IN_COOKIE = "__vibegarden_as";

// The state of this process's dev server, made once. how: "next" or "vite"
export function standInServer(how, { make = true } = {}) {
  if (globalThis[STATE]?.run || !make) return globalThis[STATE]?.run ? globalThis[STATE] : null;
  const people = new AsyncLocalStorage(), guarded = new Set(), own = {};
  const as = () => people.getStore()?.as ?? null, dry = () => !!people.getStore();
  const key = randomBytes(24).toString("hex");
  const state = {
    how, guarded, own, as, dry,
    run: (who, work) => people.run(who, work),
    ...standInWrap({ as, dry, own, database: databaseWrap({ dry, guarded }) }),
    // { as: { who, fields } } for someone made up; { as: null } for the
    // garden's browser with a real sign-in, whose saves are undone too
    cookie: (who) => `${key}.${Buffer.from(JSON.stringify(who)).toString("base64url")}`,
    read(header) {
      const said = new RegExp(`(?:^|;\\s*)${STAND_IN_COOKIE}=([0-9a-f]+)\\.([\\w-]+)`).exec(header ?? "");
      if (!said || said[1].length !== key.length || !timingSafeEqual(Buffer.from(said[1]), Buffer.from(key))) return null;
      try { return JSON.parse(Buffer.from(said[2], "base64url")); } catch { return null; }
    },
  };
  return (globalThis[STATE] = state);
}
const LOOPBACK = /^(?:127\.|::1$|::ffff:127\.)/;
const without = (header) => header.split(/;\s*/).filter((c) => !c.startsWith(`${STAND_IN_COOKIE}=`)).join("; ");

// Runs handle for a request, as whoever its cookie says
export function runAs(state, req, handle) {
  const header = req.headers?.cookie;
  if (!header?.includes(STAND_IN_COOKIE)) return handle();
  const who = LOOPBACK.test(req.socket?.remoteAddress ?? "") ? state.read(header) : null, rest = without(header);
  if (rest) req.headers.cookie = rest; else delete req.headers.cookie;
  for (let i = 0; i < (req.rawHeaders?.length ?? 0); i += 2) if (req.rawHeaders[i].toLowerCase() === "cookie") { if (rest) req.rawHeaders[i + 1] = rest; else { req.rawHeaders.splice(i, 2); i -= 2; } }
  return who ? state.run(who, handle) : handle();
}
// Every request of this process's servers, for a framework that gives no
// place to stand in front of it (Next)
export function watchRequests(state) {
  if (Server.prototype.emit[STATE]) return;
  const emit = Server.prototype.emit;
  Server.prototype.emit = function (event, ...args) {
    return event === "request" ? runAs(state, args[0], () => emit.call(this, event, ...args)) : emit.call(this, event, ...args);
  };
  Server.prototype.emit[STATE] = true;
}

// Whether every database address the app's environment holds is this
// machine's. Only the hosts are looked at, and nothing is kept
const DATABASE_URL = /^(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|redis|rediss|libsql|prisma(?:\+postgres)?|sqlserver|cockroachdb):\/\//i;
export function databaseIsLocal(env) {
  return Object.values(env).every((value) => {
    if (typeof value !== "string" || !DATABASE_URL.test(value)) return true;
    const hosts = value.replace(/^[^:]+:\/\//, "").split(/[/?]/)[0].split("@").at(-1).split(",");
    return hosts.every((h) => { const name = h.replace(/:\d+$/, "").replace(/^\[|\]$/g, "").toLowerCase(); return !name || LOCAL_HOSTS.has(name) || LOCAL_HOSTS.has(`[${name}]`); });
  });
}

// Nothing the garden's own requests do to the app's database stays: every
// statement of such a request runs in a transaction that is rolled back, so
// a page that saves as it is drawn (a first visit's profile row) still gets
// its answer. For Postgres through pg, postgres or Drizzle, and for Prisma.
// Requests of anyone else's go to the same client, untouched.
//
// databaseWrap({ dry, guarded }): dry() is true for a garden's request;
// guarded hears the name of each client it stands behind
import { AsyncResource } from "node:async_hooks";

export const DATABASE_LIBS = {
  pg: ["default", "Pool", "Client"],
  postgres: ["default"],
  "drizzle-orm/node-postgres": ["drizzle"],
  "drizzle-orm/postgres-js": ["drizzle"],
  "@prisma/client": ["PrismaClient"],
};
// What the app's data can be in, by whether its writes can be undone
export const UNDONE = new Set(["pg", "postgres", "@prisma/client"]);

const MARK = Symbol.for("vibegarden.rolled-back");
class RolledBack extends Error { constructor(value) { super("rolled back"); this.value = value; } }
const undo = async (begin, work) => {
  try { await begin(async (tx) => { throw new RolledBack(await work(tx)); }); }
  catch (error) { if (error instanceof RolledBack) return error.value; throw error; }
};
const word = (q) => /^\s*(?:--[^\n]*\n\s*)*(\w+)/.exec(typeof q === "string" ? q : q?.text ?? "")?.[1]?.toLowerCase();

export function databaseWrap({ dry, guarded = new Set() }) {
  // pg: a statement goes between BEGIN and ROLLBACK, one after another on
  // each client; the app's own COMMIT becomes a ROLLBACK
  function guardClient(client) {
    if (!client || client[MARK] || typeof client.query !== "function") return client;
    const query = client.query;
    let open = false, last = Promise.resolve();
    Object.defineProperty(client, MARK, { value: true });
    const sql = (q) => (typeof q === "string" ? q : q?.text ?? "");
    client.query = function (...args) {
      // Someone else's: never in a transaction a garden's request left open
      if (!dry()) { if (open) { open = false; query.call(this, "ROLLBACK").catch(() => {}); } return query.apply(this, args); }
      const heard = typeof args.at(-1) === "function" ? args.pop() : null, send = (...x) => query.apply(this, x);
      const first = word(args[0]), ends = first === "commit" || first === "end" || (first === "rollback" && !/\bto\b/i.test(sql(args[0])));
      const run = async () => {
        if (first === "begin" || first === "start") { open = true; return send(...args); }
        if (ends) { open = false; return send("ROLLBACK"); }
        // A cursor or a stream is no promise: it reads on in what is open
        if (open || typeof args[0]?.submit === "function") return send(...args);
        await send("BEGIN");
        try { return await send(...args); } finally { await send("ROLLBACK").catch(() => {}); }
      };
      const said = typeof args[0]?.submit === "function" ? send(...args) : last.then(run);
      if (typeof said?.then !== "function") return said;
      last = said.then(() => {}, () => {});
      if (!heard) return said;
      const back = AsyncResource.bind(heard);
      said.then((r) => back(null, r), (error) => back(error));
      return undefined;
    };
    return client;
  }
  function guardPool(pool) {
    if (!pool || pool[MARK]) return pool;
    Object.defineProperty(pool, MARK, { value: true });
    guarded.add("pg");
    pool.on?.("connect", guardClient);
    // A client handed over once another's request lets it go is handed over
    // in that one's context: back to the one that asked, or a person's own
    // save would be taken for the garden's
    const connect = pool.connect;
    pool.connect = function (...args) { return connect.apply(this, args.map((x) => (typeof x === "function" ? AsyncResource.bind(x) : x))); };
    return pool;
  }
  const made = (Real, guard) => new Proxy(Real, { construct: (T, args, self) => guard(Reflect.construct(T, args, self === undefined ? T : self)) });

  // postgres (postgres.js): a query is sent once it is awaited, so that is
  // when it goes into a transaction of its own
  function guardSql(sql) {
    guarded.add("postgres");
    const later = (query, again) => new Proxy(query, {
      get(q, k) {
        if (k === "then" || k === "catch" || k === "finally") { const run = () => undo((fn) => sql.begin(fn), (tx) => again(tx)); let p = null; return (...x) => (p ??= run())[k](...x); }
        if (k === "values" || k === "raw" || k === "simple" || k === "execute") return () => later(q, (tx) => { const t = again(tx); return k === "execute" ? t : t[k](); });
        const v = Reflect.get(q, k, q);
        return typeof v === "function" ? v.bind(q) : v;
      },
    });
    return new Proxy(sql, {
      apply(real, self, args) {
        const q = Reflect.apply(real, self, args);
        // sql("name") and sql({…}) are parts of a query, not one
        return dry() && args[0]?.raw ? later(q, (tx) => tx(...args)) : q;
      },
      get(real, k) {
        if (dry() && k === "unsafe") return (...args) => later(real.unsafe(...args), (tx) => tx.unsafe(...args));
        if (dry() && k === "begin") return (...args) => undo((fn) => real.begin(...args.slice(0, -1), fn), args.at(-1));
        return Reflect.get(real, k, real);
      },
    });
  }

  // Prisma: a write, or SQL of the app's own, in a transaction of its own
  const READS = /^(?:find|count|aggregate|groupBy)/;
  function guardPrisma(client) {
    if (!client || client[MARK]) return client;
    guarded.add("@prisma/client");
    const inTx = (work) => undo((fn) => client.$transaction(fn, { timeout: 15000 }), work);
    return new Proxy(client, {
      get(real, k) {
        if (k === MARK) return true;
        const v = Reflect.get(real, k, real);
        if (typeof k !== "string" || !dry()) return typeof v === "function" ? v.bind(real) : v;
        if (k === "$transaction") return (work, options) => (typeof work === "function" ? undo((fn) => real.$transaction(fn, options), work) : Promise.all(work));
        if (/^\$(?:execute|query)Raw/.test(k)) return (...args) => inTx((tx) => tx[k](...args));
        if (k === "$extends") return (...args) => guardPrisma(real.$extends(...args));
        if (k.startsWith("$") || k.startsWith("_") || !v || typeof v !== "object") return typeof v === "function" ? v.bind(real) : v;
        return new Proxy(v, { get: (model, op) => { const f = model[op]; return typeof f !== "function" || typeof op !== "string" || READS.test(op) ? (typeof f === "function" ? f.bind(model) : f) : (...args) => inTx((tx) => tx[k][op](...args)); } });
      },
    });
  }
  const drizzle = (real) => Object.assign((...args) => {
    const db = real(...args), client = db?.$client ?? null;
    if (client && typeof client.connect === "function" && typeof client.query === "function") { if (typeof client.on === "function" && "totalCount" in client) guardPool(client); else { guarded.add("pg"); guardClient(client); } }
    // postgres.js made by Drizzle itself: the session holds the client
    else if (typeof client === "function" && typeof args[0] !== "function") { const sql = guardSql(client); for (const s of [db.session, db._?.session].filter(Boolean)) if (s.client === client) s.client = sql; }
    return db;
  }, real);

  const wraps = {
    pg: {
      Pool: (P) => made(P, guardPool), Client: (K) => made(K, (c) => { guarded.add("pg"); return guardClient(c); }),
      default: (pg) => new Proxy(pg, { get: (t, k) => (k === "Pool" ? made(t.Pool, guardPool) : k === "Client" ? made(t.Client, (c) => { guarded.add("pg"); return guardClient(c); }) : t[k]) }),
    },
    postgres: { default: (real) => Object.assign((...args) => guardSql(real(...args)), real) },
    "drizzle-orm/node-postgres": { drizzle }, "drizzle-orm/postgres-js": { drizzle },
    "@prisma/client": { PrismaClient: (P) => made(P, guardPrisma) },
  };
  return (lib, name, real) => wraps[lib]?.[name]?.(real) ?? null;
}

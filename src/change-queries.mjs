// What a call that reads or saves data asks for, part by part: whose rows,
// in what order, how many, and which fields it saves. Two versions of one
// query are held against each other by these, so that a change says "now reads
// projects only where “user id” is their own", and not only that it changed.
// Read as each library writes it (Supabase, Prisma, Drizzle, Firestore,
// Mongoose, Knex); a part that isn't written out is left out, never guessed.
// Pure. Spec: docs/specs/2026-12-23-backend-changes-design.md
import ts from "typescript";
import { hidden } from "./change-secrets.mjs";

const K = ts.SyntaxKind;
export const bare = (node) => { while (node && (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isNonNullExpression(node) || ts.isAwaitExpression(node) || ts.isSatisfiesExpression(node))) node = node.expression; return node; };
export const textOf = (node) => { node = bare(node); return node && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) ? node.text : null; };
export const nameOf = (node) => (ts.isIdentifier(node) ? node.text : ts.isPropertyAccessExpression(node) ? node.name.text : "");
export const keyOf = (p) => (p.name && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) ? p.name.text : null);
// A table's or field's name as code has it, said: calendarShares is "calendar shares"
export const said = (name) => name.replace(/([a-z\d])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2").replace(/[_.-]+/g, " ").trim().toLowerCase();

// The names a call goes through, first to last, and each call's arguments:
// supabase.from("x").delete() is [supabase, from(…), delete(…)]
export function chainOf(node) {
  const out = [];
  for (let at = bare(node), args = null; at;) {
    if (ts.isCallExpression(at)) { args = at.arguments; at = bare(at.expression); continue; }
    if (ts.isPropertyAccessExpression(at)) { out.unshift({ name: at.name.text, args }); at = bare(at.expression); args = null; continue; }
    out.unshift({ name: ts.isIdentifier(at) ? at.text : null, args });
    break;
  }
  return out;
}
const PRISMA = { findMany: "read", findUnique: "read", findFirst: "read", findUniqueOrThrow: "read", findFirstOrThrow: "read", count: "read", aggregate: "read", groupBy: "read", create: "add", createMany: "add", createManyAndReturn: "add", update: "change", updateMany: "change", upsert: "save", delete: "delete", deleteMany: "delete" };
const SUPABASE = { insert: "add", upsert: "save", update: "change", delete: "delete" }, DRIZZLE = { insert: "add", update: "change", delete: "delete" };
const FIRESTORE = { addDoc: "add", setDoc: "save", updateDoc: "change", deleteDoc: "delete", getDoc: "read", getDocs: "read", onSnapshot: "read", getCountFromServer: "read" };
const MONGOOSE = { find: "read", findOne: "read", findById: "read", countDocuments: "read", create: "add", insertMany: "add", updateOne: "change", updateMany: "change", findByIdAndUpdate: "change", findOneAndUpdate: "change", deleteOne: "delete", deleteMany: "delete", findByIdAndDelete: "delete", findOneAndDelete: "delete" };
const KEPT = { get: "read", hgetall: "read", hget: "read", smembers: "read", lrange: "read", zrange: "read", set: "save", hset: "save", sadd: "save", lpush: "save", rpush: "save", zadd: "save", del: "delete", hdel: "delete", srem: "delete" };
const COMPAT = { get: "read", onSnapshot: "read", add: "add", set: "save", update: "change", delete: "delete" }, NATIVE = { find: "read", findOne: "read", countDocuments: "read", insertOne: "add", insertMany: "add", updateOne: "change", updateMany: "change", findOneAndUpdate: "change", deleteOne: "delete", deleteMany: "delete" };
const KNEX = { insert: "add", update: "change", del: "delete", delete: "delete", select: "read", first: "read", where: "read" };
// import { shares as sharesTable }: what a name was where it is written; and
// which names are a database's models, by the folder they come from
const brought = new WeakMap();
function broughtIn(source) {
  if (!brought.has(source)) {
    const named = new Map(), models = new Set();
    for (const s of source.statements) if (ts.isImportDeclaration(s) && s.importClause) {
      const { name, namedBindings: many } = s.importClause, from = ts.isStringLiteral(s.moduleSpecifier) ? s.moduleSpecifier.text : "", kept = /(?:^|\/)(?:models?|schemas?)(?:\/|$)|\.model$/i.test(from);
      if (name && kept) models.add(name.text);
      if (many && ts.isNamedImports(many)) for (const e of many.elements) { if (e.propertyName) named.set(e.name.text, e.propertyName.text); if (kept) models.add(e.name.text); }
    }
    for (const s of source.statements) if (ts.isVariableStatement(s)) for (const d of s.declarationList.declarations) if (ts.isIdentifier(d.name) && d.initializer && /^(?:mongoose\.)?models?\b[\s\S]*\bmodel\b|^(?:mongoose\.)?model(?:<[^>]*>)?\(/.test(d.initializer.getText(source))) models.add(d.name.text);
    brought.set(source, { named, models });
  }
  return brought.get(source);
}
const firstName = (node) => { const name = nameOf(node); return ts.isIdentifier(node) ? broughtIn(node.getSourceFile()).named.get(name) ?? name : name; };
const CLIENT = /^(?:db|database|prisma|tx|trx|knex|\w*prisma|prisma(?:db|client)|\w+db)$/i, GIVES_CLIENT = /^(?:get|use|create|make|connect)(?:db|database|prisma|drizzle)$/i;
// collection(db, "users"), doc(db, "users", id), query(collection(…), …)
function kept(node) {
  node = bare(node);
  if (!node) return null;
  if (ts.isIdentifier(node)) { const from = heldBy(node); return from && from !== node ? kept(from) : null; }
  if (!ts.isCallExpression(node)) return null;
  const name = nameOf(node.expression), names = node.arguments.map(textOf);
  if (name === "query") { const of = kept(node.arguments[0]); return of && { ...of, asks: [...of.asks, ...node.arguments.slice(1)] }; }
  if (name === "doc" && names[1] === null) { const of = kept(node.arguments[0]); return of; }
  // The last collection of a path: users/{id}/notes
  const at = names.reduce((last, text, i) => (i > 0 && i % 2 === 1 && text ? i : last), -1);
  return /^(?:collection|doc|collectionGroup)$/.test(name) && at > 0 ? { table: names[at].split("/").filter(Boolean).at(names[at].includes("/") && name === "doc" ? 0 : -1), asks: [] } : null;
}
// const q = query(…), in the function the name is used in or at the file's top
function heldBy(node) {
  for (let at = node.parent; at; at = at.parent) if (ts.isBlock(at) || ts.isSourceFile(at)) for (const s of at.statements) if (ts.isVariableStatement(s)) for (const d of s.declarationList.declarations) if (ts.isIdentifier(d.name) && d.name.text === node.text && d.initializer) return d.initializer;
  return null;
}

// What a chain of calls does to which table: { verb, table, how, … } or null
// Convex's: ctx.db.insert("tasks", { … }), ctx.db.query("tasks").withIndex(…),
// ctx.db.patch(args.id, { … }), whose table is its id's: args: { id: v.id("tasks") }
const CONVEX = { insert: "add", patch: "change", replace: "change", delete: "delete", query: "read" };
function convexOf(chain) {
  if (chain[0].name !== "ctx" || chain[1]?.name !== "db" || !chain[2]?.args || !Object.hasOwn(CONVEX, chain[2].name)) return null;
  const { name, args } = chain[2], first = textOf(args[0]), table = first ?? idOf(args[0]), given = args.slice(first === null ? 1 : name === "insert" ? 1 : 2)[0];
  return table ? { verb: CONVEX[name], table, how: "convex", given, rest: chain.slice(3) } : null;
}
function idOf(node, deep = 0) {
  node = bare(node);
  if (!node || deep > 3) return null;
  if (ts.isAsExpression(node)) return /Id<["'](\w+)["']>/.exec(node.type.getText())?.[1] ?? idOf(node.expression, deep + 1);
  if (ts.isIdentifier(node)) { const from = heldBy(node); if (from) return idOf(from, deep + 1); }
  // doc._id, of const doc = await ctx.db.query("tasks").first()
  if (ts.isPropertyAccessExpression(node) && node.name.text === "_id" && ts.isIdentifier(node.expression)) { let from = bare(heldBy(node.expression)); if (from && ts.isAwaitExpression(from)) from = bare(from.expression); const chain = from && ts.isCallExpression(from) ? chainOf(from) : []; return chain[0]?.name === "ctx" ? (chain[2]?.name === "get" ? idOf(chain[2].args?.[0], deep + 1) : convexOf(chain)?.table ?? null) : null; }
  const name = ts.isPropertyAccessExpression(node) ? node.name.text : ts.isIdentifier(node) ? node.text : null;
  for (let at = node.parent; name && at; at = at.parent) if (ts.isObjectLiteralExpression(at)) { const args = at.properties.find((p) => ts.isPropertyAssignment(p) && keyOf(p) === "args"), one = args && members(args.initializer).find((p) => keyOf(p) === name); if (one) return /\bv\.id\(\s*["'](\w+)["']/.exec(one.getText())?.[1] ?? null; }
  return null;
}
// SQL written as text, for a call or a tag that runs it: prepare("DELETE FROM
// todos …"), sql`select … from todos`: what it does and to which table
const RUNS = /^(?:prepare|query|execute|exec|raw|unsafe|sql|all|get|run|one|many|none|any|\$queryRaw|\$executeRaw|\$queryRawUnsafe|\$executeRawUnsafe)$/;
export function sqlIn(node) {
  const tag = ts.isTaggedTemplateExpression(node), by = tag ? node.tag : ts.isCallExpression(node) ? node.expression : null, of = tag ? node.template : by && node.arguments[0] && bare(node.arguments[0]);
  if (!by || !of || !RUNS.test(nameOf(by) ?? "") || !(ts.isStringLiteralLike(of) || ts.isTemplateExpression(of))) return null;
  const text = of.getText().slice(1, -1).replace(/\\n/g, " ").replace(/--[^\n]*/g, "").trim();
  const m = /^(?:insert\s+(or\s+replace\s+)?into|update(?=\s+\S+\s+set\b)|delete\s+from|select\b[\s\S]*?\sfrom)\s+["`[\\]*(?:\w+["`\]\\]*\.["`[\\]*)?([a-z_]\w*)/i.exec(text);
  if (!m) return null;
  const verb = /^i/i.test(text) ? (m[1] || /\bon\s+conflict\b[\s\S]*\bdo\s+update\b|\bon\s+duplicate\s+key\b/i.test(text) ? "save" : "add") : /^u/i.test(text) ? "change" : /^d/i.test(text) ? "delete" : "read";
  return { verb, table: m[2] };
}
export function dataOf(node) {
  let chain = chainOf(node);
  if (chain[0].name === "ctx" && chain[1]?.name === "db" && Object.hasOwn(CONVEX, chain[2]?.name ?? "")) return convexOf(chain);
  const from = chain.findIndex((c) => c.name === "from" && c.args), table = from > 0 && chain[from - 1].name !== "storage" ? textOf(chain[from].args[0]) : null;
  if (table) { const does = chain.slice(from + 1).find((c) => c.args && SUPABASE[c.name]); return does ? { verb: SUPABASE[does.name], table, how: "supabase", rest: chain.slice(from + 1), does } : chain.slice(from + 1).some((c) => c.args && c.name === "select") ? { verb: "read", table, how: "supabase", rest: chain.slice(from + 1) } : null; }
  if (chain.length === 1 && chain[0].args && Object.hasOwn(FIRESTORE, chain[0].name ?? "")) { const of = kept(chain[0].args[0]); return of && { verb: FIRESTORE[chain[0].name], table: of.table, how: "firestore", asks: of.asks, given: chain[0].args[1] }; }
  if (chain[0].name && chain[1]?.args && Object.hasOwn(MONGOOSE, chain[1].name) && broughtIn(node.getSourceFile()).models.has(chain[0].name)) return { verb: MONGOOSE[chain[1].name], table: chain[0].name, how: "mongoose", does: chain[1], rest: chain.slice(2) };
  // kv.get(`wishlist-${userId}`): by what its keys are called
  if (chain.length >= 2 && /^(?:kv|redis|redisClient)$/i.test(chain[0].name ?? "") && chain[1].args && Object.hasOwn(KEPT, chain[1].name) && /@vercel\/kv|@upstash\/redis|ioredis|["']redis["']/.test(node.getSourceFile().text)) {
    let key = bare(chain[1].args[0]);
    while (key && ts.isBinaryExpression(key)) key = bare(key.left);
    const text = key && ts.isTemplateExpression(key) ? key.head.text : textOf(key), name = /^[a-z][a-z_ -]*[a-z]/i.exec(text ?? "")?.[0];
    return { verb: KEPT[chain[1].name], table: name ?? "the key store", how: "kv", rest: [] };
  }
  // db.collection("users").where("team", "==", id).get(), as Firestore had it
  // first, and db.collection("users").updateOne({ … }), MongoDB's own
  const kept1 = chain.findLastIndex((c, i) => i > 0 && c.name === "collection" && c.args?.length === 1), of1 = kept1 > 0 ? bare(chain[kept1].args[0]) : null, called = of1 && (textOf(of1) ?? (ts.isPropertyAccessExpression(of1) && /^[A-Z]/.test(of1.name.text) ? of1.name.text.toLowerCase() : null));
  if (called) {
    const rest = chain.slice(kept1 + 1), does = rest.find((c) => c.args && (Object.hasOwn(NATIVE, c.name) || Object.hasOwn(COMPAT, c.name)));
    return does ? { verb: NATIVE[does.name] ?? COMPAT[does.name], table: called, how: Object.hasOwn(NATIVE, does.name) ? "mongoose" : "knex", rest, does } : null;
  }
  // db("users").where({ email }).first()
  const named = chain[0].args?.length === 1 && CLIENT.test(chain[0].name ?? "") ? textOf(chain[0].args[0]) : null;
  if (named) { const does = chain.slice(1).find((c) => c.args && KNEX[c.name] && KNEX[c.name] !== "read") ?? chain.slice(1).find((c) => c.args && KNEX[c.name]); return does ? { verb: KNEX[does.name], table: named, how: "knex", rest: chain.slice(1), does } : null; }
  // ctx.db.project.delete(…), getDb().project.delete(…)
  if (chain[1] && !chain[1].args && !chain[0].args && !CLIENT.test(chain[0].name ?? "") && CLIENT.test(chain[1].name)) chain = chain.slice(1);
  if (!CLIENT.test(chain[0].name ?? "") && !(chain[0].args && GIVES_CLIENT.test(chain[0].name ?? ""))) return null;
  if (chain.length === 3 && !chain[1].args && chain[2].args && Object.hasOwn(PRISMA, chain[2].name)) return { verb: PRISMA[chain[2].name], table: chain[1].name, how: "prisma", given: chain[2].args[0] };
  if (chain[1]?.name === "query" && chain[3]?.args && /^find(?:Many|First)$/.test(chain[3].name)) return { verb: "read", table: chain[2].name, how: "prisma", given: chain[3].args[0] };
  const at = chain.findIndex((c) => c.name === "from" && c.args), given = chain[1]?.args?.length ? bare(chain[1].args[0]) : null, name = given && (ts.isIdentifier(given) || ts.isPropertyAccessExpression(given)) ? firstName(given) : null;
  if (name && Object.hasOwn(DRIZZLE, chain[1].name)) return { verb: DRIZZLE[chain[1].name], table: name, how: "drizzle", rest: chain.slice(2) };
  const of = chain[1]?.name?.startsWith("select") && at > 0 ? bare(chain[at].args[0]) : null;
  return of && (ts.isIdentifier(of) || ts.isPropertyAccessExpression(of)) ? { verb: "read", table: firstName(of), how: "drizzle", rest: chain.slice(at + 1) } : null;
}

// ---- A value, as far as it says something ----
const OWN = /(?:^|\.)(?:(?:current_?)?(?:user|session|viewer|me|auth|account|profile)(?:\.user|\.data)?\.(?:id|_id|uid|sub|userId|email)|identity\.(?:subject|tokenIdentifier)|(?:current_?|auth_?|session_?)?user_?id|uid)$/i;
const pathOf = (node) => { const out = []; for (node = bare(node); node; node = bare(node.expression)) { if (ts.isPropertyAccessExpression(node)) { out.unshift(node.name.text); continue; } if (ts.isIdentifier(node)) { out.unshift(node.text); return out; } return null; } return null; };
// Whether it is who is signed in: user.id, session.user.id
export const isOwn = (node) => {
  const path = pathOf(node);
  if (!path || !OWN.test(path.join("."))) return false;
  if (/^(?:session|auth)$/i.test(path[0])) return true;
  // transaction.userId is whoever it is of, unless it is read from the sign-in
  const whose = path.length > 1 && /^(?:user_?id|uid)$/i.test(path.at(-1)) && !/^(?:ctx|context|c|req|request|locals|state|data|claims|payload|token|decoded|identity|(?:current)?(?:session|auth\w*|user|viewer|me|account|profile))$/i.test(path.at(-2));
  // By where its name comes from: the sign-in, and no request, list or prop
  const root = (function first(n) { n = bare(n); return ts.isPropertyAccessExpression(n) ? first(n.expression) : n; })(node);
  for (let at = root.parent; at; at = at.parent) {
    if (ts.isFunctionLike(at)) { for (const p of at.parameters) if (givesName(p.name, root.text)) return path.length === 1 || whose ? false : !ts.isCallExpression(at.parent); continue; }
    if (!ts.isBlock(at) && !ts.isSourceFile(at)) continue;
    for (const s of at.statements) if (ts.isVariableStatement(s)) for (const d of s.declarationList.declarations) if (d.initializer && givesName(d.name, root.text)) return SIGNED_IN.test(d.initializer.getText()) || (/^(?:await\s+)?(?:\w+\.)*(?:user|session|auth)\b/i.test(d.initializer.getText()) && !/\(/.test(d.initializer.getText()));
  }
  return path.length > 1 && !whose;
};
const SIGNED_IN = /\b(?:auth|getAuth|currentUser|getUser|useUser|useAuth\w*|useSession|getSession|getServerSession|getServerAuthSession|verifySession|validateRequest|requireUser\w*|requireAuth\w*|getCurrentUser|getUserId|requireUserId|getUserSession|getSignedIn\w*|getUserIdentity|getAuthUserId)\(|\bidentity\.(?:subject|tokenIdentifier)\b|\bsession\b|\bauth\./;
const givesName = (name, text) => (ts.isIdentifier(name) ? name.text === text : name.elements?.some((e) => e.name && givesName(e.name, text)) ?? false);
// "own", "=draft", ".first name" (a part of something), "now", or "" where
// only the running app knows
function valueIn(node) {
  node = bare(node);
  if (!node) return "";
  const text = textOf(node);
  if (text !== null) return text.length <= 40 && !/[\n|;]/.test(text) && hidden(`value: "${text}"`) === `value: "${text}"` ? `=${/^[A-Z][A-Z\d_]+$/.test(text) ? text.toLowerCase() : text}` : "";
  if (ts.isNumericLiteral(node)) return `=${node.text}`;
  if (ts.isPrefixUnaryExpression(node) && node.operator === K.MinusToken && ts.isNumericLiteral(node.operand)) return `=-${node.operand.text}`;
  // name.trim(): the same one, tidied
  if (ts.isCallExpression(node) && !node.arguments.length && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === "trim") return valueIn(node.expression.expression);
  if (node.kind === K.TrueKeyword) return "=yes";
  if (node.kind === K.FalseKeyword) return "=no";
  if (node.kind === K.NullKeyword) return "=nothing";
  if (/^(?:new Date\(\)(?:\.toISOString\(\))?|Date\.now\(\)|serverTimestamp\(\)|sql`now\(\)`|["'`]now\(\)["'`])$/.test(node.getText())) return "now";
  if (ts.isArrayLiteralExpression(node) && node.elements.length && node.elements.length <= 5) { const all = node.elements.map(valueIn); return all.every((v) => v.startsWith("=")) ? `=${all.map((v) => v.slice(1)).sort().join(", ")}` : ""; }
  const path = pathOf(node);
  if (!path) return "";
  if (isOwn(node)) return "own";
  // Role.OWNER, and "OWNER" or "owner" written out
  if (path.length === 2 && /^[A-Z]/.test(path[0]) && /^[A-Z][A-Z\d_]*$/.test(path[1])) return `=${path[1].toLowerCase()}`;
  return path.length > 1 ? `.${said(path.at(-1))}` : "";
}
const OPS = { eq: "is", equals: "is", "==": "is", is: "is", neq: "not", ne: "not", not: "not", "!=": "not", gt: "over", ">": "over", gte: "from", ">=": "from", lt: "under", "<": "under", lte: "upto", "<=": "upto", in: "in", inArray: "in", array_contains: "has", "array-contains": "has", contains: "has", overlaps: "has", has: "has", like: "like", ilike: "like", startsWith: "like", search: "like", $ne: "not", $gt: "over", $gte: "from", $lt: "under", $lte: "upto", $in: "in", $regex: "like", isNull: "is" };
const members = (node) => { node = bare(node); if (node && ts.isIdentifier(node)) node = bare(heldBy(node)) ?? node; return node && ts.isObjectLiteralExpression(node) ? node.properties : []; };
// { userId, status: { in: [...] }, AND: [...] } as Prisma and Mongoose write it
function asked(node, add, before = "") {
  // findOne(filter), put together elsewhere: whatever it asks for
  const given = bare(node);
  if (!before && given && !ts.isObjectLiteralExpression(given) && !(ts.isIdentifier(given) && ts.isObjectLiteralExpression(bare(heldBy(given)) ?? given))) { add("*", "any", ""); return; }
  for (const p of members(node)) {
    const key = keyOf(p);
    // date: day ? { lte: day } : undefined: asked for, or not
    const some = ts.isPropertyAssignment(p) ? bare(p.initializer) : null;
    if (some && ts.isConditionalExpression(some) && [some.whenTrue, some.whenFalse].some((n) => /^(?:undefined|\{\s*\})$/.test(n.getText()))) { add("*", "any", ""); continue; }
    if (!key) continue;
    const of = ts.isPropertyAssignment(p) ? bare(p.initializer) : p.name;
    if (/^(?:AND|\$and)$/.test(key)) { for (const one of ts.isArrayLiteralExpression(of) ? of.elements : [of]) asked(one, add, before); continue; }
    if (/^(?:OR|NOT|\$or|\$nor)$/.test(key)) { add(before ? `${before}` : "one of several things", "any", ""); continue; }
    // classId_userId: { classId, userId }: Prisma's name for the two together
    if (key.includes("_") && ts.isObjectLiteralExpression(of) && of.properties.map(keyOf).join("_") === key) { asked(of, add, before); continue; }
    const field = said(before && key === "id" ? `${before} id` : before ? `${before} ${key}` : key);
    if (!ts.isObjectLiteralExpression(of)) { add(field, "is", valueIn(of)); continue; }
    for (const q of of.properties) { const op = keyOf(q); if (op && Object.hasOwn(OPS, op)) add(field, OPS[op], valueIn(ts.isPropertyAssignment(q) ? q.initializer : q.name)); else if (op && !/^(?:mode|\$options)$/.test(op)) asked(of, add, /^(?:some|is|every)$/.test(op) ? field : field); }
  }
}
// and(eq(projects.userId, user.id), gt(…)), as Drizzle writes it
function drizzled(node, add) {
  node = bare(node);
  if (node && ts.isArrowFunction(node) && !ts.isBlock(node.body)) node = bare(node.body);
  if (!node || !ts.isCallExpression(node)) return;
  const name = nameOf(node.expression), [of, value] = node.arguments;
  if (name === "and") { for (const one of node.arguments) drizzled(one, add); return; }
  if (name === "or") { add("one of several things", "any", ""); return; }
  const field = of && pathOf(of);
  if (Object.hasOwn(OPS, name) && field) add(said(field.at(-1)), OPS[name], name === "isNull" ? "=nothing" : valueIn(value));
}
const down = (node) => /desc|-1|false/i.test(node?.getText() ?? "");
// [{ field, value }] a save writes; a spread or a name handed on whole gives none
function saved(node, add) {
  node = bare(node);
  if (node && ts.isArrayLiteralExpression(node)) node = node.elements.length === 1 ? bare(node.elements[0]) : null;
  if (!node) return;
  // const payload = done ? { … } : { … }; payload.completed_at = …
  if (ts.isIdentifier(node)) {
    const from = bare(heldBy(node)), both = from && ts.isConditionalExpression(from) ? [from.whenTrue, from.whenFalse].map(bare) : [from], all = new Map(), put = (field, value) => all.set(field, all.has(field) && all.get(field) !== value ? "" : value);
    if (!from || !both.every((of) => of && ts.isObjectLiteralExpression(of))) { add("*", ""); return; }
    for (const of of both) saved(of, put);
    let within = node.parent;
    while (within.parent && !ts.isFunctionLike(within)) within = within.parent;
    (function walk(n) { if (ts.isBinaryExpression(n) && n.operatorToken.kind === K.EqualsToken && ts.isPropertyAccessExpression(n.left) && ts.isIdentifier(n.left.expression) && n.left.expression.text === node.text) put(said(n.left.name.text), valueIn(n.right)); ts.forEachChild(n, walk); })(within);
    for (const [field, value] of all) add(field, value);
    return;
  }
  for (const p of members(node)) { if (ts.isSpreadAssignment(p)) { const of = bare(p.expression), from = ts.isIdentifier(of) ? bare(heldBy(of)) : of; if (from && ts.isObjectLiteralExpression(from)) saved(from, add); else add("*", ""); continue; } const key = keyOf(p); if (/^\$(?:set|inc|push|pull|pullAll|addToSet|unset|setOnInsert)$/.test(key ?? "")) { saved(p.initializer, add); continue; } if (key?.startsWith("$")) { add("*", ""); continue; } if (key) add(said(key), ts.isPropertyAssignment(p) ? valueIn(p.initializer) : ""); }
}

// A query in one line, for a set: "query read|projects|by user id is own|…",
// its parts in one order whatever the code's. null where it does nothing known
export function queryIn(node, data = dataOf(node)) {
  if (!data) return null;
  const parts = new Set(), by = (field, op, value) => parts.add(`by ${field}\t${op}\t${value}`), sorted = [], order = (field, last) => sorted.push(`${field}\t${last ? "down" : "up"}`), most = (n) => { const of = valueIn(n); if (/^=\d+$/.test(of)) parts.add(`most ${of.slice(1)}`); }, set = (field, value) => parts.add(`set ${field}\t${value}`);
  const { how, verb, rest = [], given, does } = data, option = (name) => { const p = members(given).find((x) => keyOf(x) === name); return p && ts.isPropertyAssignment(p) ? p.initializer : null; };
  if (how === "prisma") {
    const where = option("where"), sorts = option("orderBy");
    if (where) { if (members(where).length) asked(where, by); else drizzled(where, by); }
    // What it brings along, where only some of it
    for (const also of ["include", "with", "select"]) for (const p of members(option(also))) if (ts.isPropertyAssignment(p) && keyOf(p)) { const inner = members(p.initializer).find((x) => keyOf(x) === "where"); if (inner && ts.isPropertyAssignment(inner)) asked(inner.initializer, by, keyOf(p)); }
    for (const one of sorts ? (ts.isArrayLiteralExpression(bare(sorts)) ? bare(sorts).elements : [sorts]) : []) for (const p of members(one)) if (keyOf(p) && ts.isPropertyAssignment(p)) order(said(keyOf(p)), down(p.initializer));
    for (const name of ["take", "limit"]) if (option(name)) most(option(name));
    for (const name of ["data", "create", "update"]) if (option(name)) saved(option(name), set);
  } else if (how === "convex") {
    if (verb !== "read") { if (given) saved(given, set); }
    // (q) => q.eq("userId", userId), q.eq(q.field("done"), false)
    else for (const { name, args } of rest) {
      if (!args) continue;
      if (/^(?:withIndex|filter)$/.test(name)) { const does = bare(args.at(-1)); if (does && ts.isArrowFunction(does)) (function walk(n) { if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression)) { const as = { eq: "is", neq: "not", gt: "over", gte: "from", lt: "under", lte: "upto" }[n.expression.name.text], [a, b] = n.arguments, field = a && (textOf(a) ?? (ts.isCallExpression(bare(a)) && nameOf(bare(a).expression) === "field" ? textOf(bare(a).arguments[0]) : null)); if (n.expression.name.text === "or") { by("one of several things", "any", ""); return; } if (as && field && b) by(said(field), as, valueIn(b)); } ts.forEachChild(n, walk); })(does.body); }
      else if (name === "order") order("created at", textOf(args[0]) === "desc"); else if (name === "take") most(args[0]);
    }
  } else if (how === "firestore") {
    for (const one of data.asks) { const call = bare(one); if (!ts.isCallExpression(call)) continue; const [a, b, c] = call.arguments, name = nameOf(call.expression); if (name === "where" && textOf(a) && OPS[textOf(b)]) by(said(textOf(a)), OPS[textOf(b)], valueIn(c)); if (name === "orderBy" && textOf(a)) order(said(textOf(a)), down(b)); if (name === "limit") most(a); }
    if (verb !== "read" && given) saved(given, set);
  } else if (how === "mongoose") {
    const args = [...does.args], byId = /ById/.test(does.name);
    if (byId) by("id", "is", valueIn(args.shift())); else if (verb !== "add") asked(args.shift(), by);
    if (verb === "add" || verb === "change") saved(args.shift(), set);
  } else {
    if (does?.args[0] && verb !== "read") saved(does.args[0], set);
    for (const { name, args } of rest) {
      if (!args) continue;
      const [a, b, c] = args;
      if (how === "drizzle" && name === "where") drizzled(a, by);
      else if (how === "drizzle" && /^(?:set|values)$/.test(name)) saved(a, set);
      else if (name === "orderBy" && how === "drizzle") for (const one of args) { const call = bare(one), field = pathOf(ts.isCallExpression(call) ? call.arguments[0] : call); if (field) order(said(field.at(-1)), ts.isCallExpression(call) && nameOf(call.expression) === "desc"); }
      else if (/^(?:order|orderBy)$/.test(name) && textOf(a)) order(said(textOf(a)), how === "supabase" ? /ascending\s*:\s*false/.test(b?.getText() ?? "") : down(b));
      else if (name === "limit") most(a);
      else if (name === "match" || (how === "knex" && /^(?:where|andWhere)$/.test(name) && !textOf(a))) asked(a, by);
      else if (how === "knex" && /^(?:where|andWhere)$/.test(name)) { if (c) by(said(textOf(a)), OPS[textOf(b)] ?? "any", valueIn(c)); else by(said(textOf(a)), "is", valueIn(b)); }
      else if (how === "supabase" && name === "not" && textOf(a)) by(said(textOf(a)), "not", valueIn(c));
      else if (how === "supabase" && name === "or") by("one of several things", "any", "");
      else if (how === "supabase" && Object.hasOwn(OPS, name) && textOf(a)) by(said(textOf(a)), OPS[name], valueIn(b));
    }
    for (const { name, args } of rest) if (args && /^(?:sort)$/.test(name)) for (const p of members(args[0])) if (keyOf(p)) order(said(keyOf(p)), down(p.initializer));
  }
  // By the first, then the next: as one, in their order
  if (sorted.length) parts.add(`order ${sorted.join("\n")}`);
  return `query ${[`${verb}|${said(data.table)}`, ...[...parts].sort()].join("|")}`;
}

// const user = await User.findOne(…); user.phone = phone; await user.save(),
// and new User({…}).save(): what a document kept that way is given
export function savedDoc(node) {
  if (!ts.isPropertyAccessExpression(node.expression) || node.expression.name.text !== "save" || !broughtIn(node.getSourceFile()).models.size) return [];
  const on = bare(node.expression.expression), from = on && ts.isIdentifier(on) ? bare(heldBy(on)) : on, { models } = broughtIn(node.getSourceFile());
  if (!from) return [];
  const parts = new Set(), set = (field, value) => parts.add(`set ${field}\t${value}`), told = (verb, table) => [`${verb} ${said(table)}`, `query ${[`${verb}|${said(table)}`, ...[...parts].sort()].join("|")}`];
  if (ts.isNewExpression(from) && models.has(nameOf(from.expression))) { if (from.arguments?.[0]) saved(from.arguments[0], set); return told("add", nameOf(from.expression)); }
  const data = ts.isCallExpression(from) ? dataOf(from) : null;
  if (data?.how !== "mongoose" || data.verb !== "read") return [];
  let within = node.parent;
  while (within && !ts.isFunctionLike(within)) within = within.parent;
  (function walk(n) { if (ts.isBinaryExpression(n) && n.operatorToken.kind === K.EqualsToken && ts.isPropertyAccessExpression(n.left) && ts.isIdentifier(n.left.expression) && n.left.expression.text === on.text) set(said(n.left.name.text), valueIn(n.right)); ts.forEachChild(n, walk); })(within ?? node);
  return told("change", data.table);
}

// ---- In words ----
const DOES = { read: "reads", add: "adds", change: "changes", save: "saves", delete: "deletes" }, q = (field) => `“${field}”`;
const and = (list) => (list.length < 2 ? list.join("") : `${list.slice(0, -1).join(", ")} and ${list.at(-1)}`);
const some = (list, most = 3) => and(list.length > most ? [...list.slice(0, most - 1), `${list.length - most + 1} more`] : list);
function asksFor(part) {
  const [field, op, value] = part.split("\t"), of = value.startsWith("=") ? (/^=-?[\d.]+$|^=(?:yes|no|nothing)$/.test(value) ? value.slice(1) : `“${value.slice(1)}”`) : value === "now" ? "the time now" : value === "own" ? "their own" : null;
  if (op === "any") return field === "one of several things" ? "one of several things is so" : `${q(field)} is one of several`;
  const verbs = { is: "is", not: "isn’t", over: "is over", from: "is at least", under: "is under", upto: "is at most", in: "is one of", has: "has", like: "matches" };
  return of && op !== "like" ? `${q(field)} ${verbs[op]} ${of}` : `${q(field)} ${{ is: "matches", not: "doesn’t match", in: "is one of those given", has: "has what is given", over: "is over what is given", from: "is at least what is given", under: "is under what is given", upto: "is at most what is given" }[op] ?? "matches"}`;
}
const read = (fact) => { const [head, table, ...parts] = fact.slice(6).split("|"); return { verb: head, table, parts }; };
const of = (parts, kind) => parts.filter((p) => p.startsWith(`${kind} `)).map((p) => p.slice(kind.length + 1));
const sorts = (all) => all.split("\n").map(sortSaid).join(", then ");
export const sortSaid = (part) => { const [field, way] = part.split("\t"); if (way === "up" && /\b(?:order|position|index|rank|sort|sequence)$/.test(field)) return q(field); if (/^(?:is|has|was) /.test(field)) return `${q(field)}, those that ${way === "up" ? "aren’t" : "are"} first`; return `${q(field)}, ${/\b(?:at|date|time|day|created|updated|timestamp)$/.test(field) ? (way === "down" ? "newest first" : "oldest first") : /\b(?:name|title|email|label)$/.test(field) ? (way === "down" ? "Z to A" : "A to Z") : way === "down" ? "highest first" : "lowest first"}`; };
const gives = (value) => (value.startsWith("=") ? (/^=-?[\d.]+$|^=(?:yes|no|nothing)$/.test(value) ? value.slice(1) : `“${value.slice(1)}”`) : value === "now" ? "the time now" : value === "own" ? "their own" : value.startsWith(".") ? `the ${value.slice(1)}` : null);
// What one query does otherwise than another of the same table and kind
function between(was, now) {
  const { verb, table } = now, out = [], kinds = (x, y) => (kind) => of(x.parts, kind).filter((p) => !of(y.parts, kind).includes(p)), more = kinds(now, was), less = kinds(was, now);
  const loose = [was, now].some((one) => of(one.parts, "by").some((p) => p.startsWith("*\t"))), [by, no] = loose ? [[], []] : [more("by"), less("by")];
  // Asked for alike, of another thing given: the words can't tell them apart
  const alike = by.length && no.length && some(by.map(asksFor)) === some(no.map(asksFor));
  if (alike) ; else if (by.length && no.length) out.push(`now ${DOES[verb]} ${table} where ${some(by.map(asksFor))}, no longer where ${some(no.map(asksFor))}`);
  else if (by.length) out.push(`now ${DOES[verb]} ${table} only where ${some(by.map(asksFor))}`);
  else if (no.length) out.push(`now ${DOES[verb]} ${table} without asking that ${some(no.map(asksFor))}`);
  const [set, unset] = [more("set"), less("set")].map((all) => new Map(all.map((p) => p.split("\t"))));
  const both = [...set.keys()].filter((f) => unset.has(f)), told = both.filter((f) => gives(set.get(f)) || (gives(unset.get(f)) && !unset.get(f).startsWith(".")));
  // One handed on whole ({ ...values }) may hold any of them
  const open = (one) => of(one.parts, "set").some((p) => p.startsWith("*\t")), named = (f) => f !== "*";
  // { ...values, updatedAt: Date.now() }: set here now, whatever they hold
  const extra = [...set.keys()].filter((f) => !unset.has(f) && named(f) && (!open(was) || /^(?:=|now$)/.test(set.get(f)))), gone = open(now) ? [] : [...unset.keys()].filter((f) => !set.has(f) && named(f));
  if (told.length) out.push(`now saves ${some(told.map((f) => { const [a, b] = [gives(unset.get(f)), gives(set.get(f))]; return `${q(f)} as ${b === "their own" ? "their own id" : b ?? "something else"}${a ? `, not ${a}` : ""}`; }), 2)} in ${table}`);
  if (extra.length) out.push(`now also saves ${some(extra.map((f) => (/^=|^now$/.test(set.get(f)) ? `${q(f)} as ${gives(set.get(f))}` : q(f))))} in ${table}`);
  if (gone.length) out.push(`no longer saves ${some(gone.map(q))} in ${table}`);
  const [order, had] = [more("order"), less("order")];
  if (order.length) out.push(`now sorts ${table} by ${order.map(sorts).join(", then ")}${had.length ? `, not ${had.map(sorts).join(", then ")}` : ""}`);
  else if (had.length) out.push(`no longer sorts ${table} by ${had.map(sorts).join(", then ")}`);
  const [most, was0] = [more("most")[0], less("most")[0]];
  if (most) out.push(`now reads ${was0 ? `${most} ${table} at most, not ${was0}` : `${most} ${table} at most`}`);
  else if (was0) out.push(`no longer stops at ${was0} ${table}`);
  return out;
}
// A query its code didn't have, of a table it already reads or saves
function onceMore({ verb, table, parts }) {
  const [by, set, order] = ["by", "set", "order"].map((kind) => of(parts, kind).filter((p) => kind !== "by" || !p.startsWith("*"))), where = by.length ? ` where ${some(by.map(asksFor))}` : "";
  if (set.some((p) => !p.startsWith("*"))) return [`now also ${DOES[verb]} ${{ add: "to ", save: "to " }[verb] ?? ""}${table}${where}, saving ${some(set.filter((p) => !p.startsWith("*")).map((p) => q(p.split("\t")[0])))}`];
  return where || order.length ? [`now also ${DOES[verb]} ${{ delete: "from " }[verb] ?? ""}${table}${where}${order.length ? `${where ? "," : ""} by ${order.map(sorts).join(", then ")}` : ""}`] : [];
}
// Whether all that a new query of a table reads or changes is one's own
export const ownAlone = (facts, verb, table) => { const all = facts.filter((f) => f.startsWith("query ")).map(read).filter((one) => one.verb === verb && one.table === table); return all.length > 0 && all.every(({ parts }) => parts.some((p) => /^by .*\tis\town$/.test(p))); };
// What the queries of one version and not the other say, in words. bases:
// "read projects" and such that came or went whole, told in other words
export function queriesSaid(gains, losses) {
  const whole = new Set([...gains, ...losses].filter((f) => /^(?:read|add|change|save|delete) /.test(f))), mine = (facts) => facts.filter((f) => f.startsWith("query ")).map(read).filter(({ verb, table }) => !whole.has(`${verb} ${table}`));
  const now = mine(gains), was = mine(losses), out = [], key = ({ verb, table }) => `${verb}|${table}`;
  // One of each is the same query, asked otherwise; one alone is one more.
  // Two that changed can't be told apart
  for (const one of now) {
    const [mates, olds] = [now, was].map((all) => all.filter((x) => key(x) === key(one)));
    if (olds.length === 1 && mates.length === 1) out.push(...between(olds[0], one));
    else if (!olds.length && one.parts.length && mates[0] === one) out.push(...onceMore(one));
  }
  return out;
}

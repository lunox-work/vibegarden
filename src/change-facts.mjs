// What a piece of server code can do that a person using the app may meet,
// where the code spells it out: refuse (status 401), read or save a table,
// ask another service, send someone to another page. A change's line says
// those one version has and the other hasn't ("can now delete from projects");
// whatever isn't spelled out is no fact, and the line opens on its code.
// Pure: which code a version reaches is src/change-code.mjs's to say.
// Spec: docs/specs/2026-12-23-backend-changes-design.md
import ts from "typescript";

const ANSWERS = { 400: "that isn’t right", 401: "sign in first", 402: "pay first", 403: "not allowed", 404: "not found", 409: "already there", 413: "too large", 422: "that isn’t right", 429: "too many requests", 503: "not available now" };
const TRPC = { UNAUTHORIZED: 401, FORBIDDEN: 403, NOT_FOUND: 404, CONFLICT: 409, BAD_REQUEST: 400, TOO_MANY_REQUESTS: 429, PAYLOAD_TOO_LARGE: 413 };
// One word that says enough by itself
const REFUSES = /^(?:unauthori[sz]ed|unauthenticated|forbidden)[.!]?$/i;
const bare = (node) => { while (node && (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isNonNullExpression(node) || ts.isAwaitExpression(node) || ts.isSatisfiesExpression(node))) node = node.expression; return node; };
const textOf = (node) => { node = bare(node); return node && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) ? node.text : null; };
const codeOf = (node) => { node = bare(node); return node && ts.isNumericLiteral(node) && Object.hasOwn(ANSWERS, node.text) ? node.text : null; };
const nameOf = (node) => (ts.isIdentifier(node) ? node.text : ts.isPropertyAccessExpression(node) ? node.name.text : "");
const keyOf = (p) => (p.name && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) ? p.name.text : null);

// The names a call goes through, first to last, and each call's arguments:
// supabase.from("x").delete() is [supabase, from(…), delete(…)]
function chainOf(node) {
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
// A table's name as code has it, said: calendarShares is "calendar shares"
const tableSaid = (name) => name.replace(/([a-z\d])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").trim().toLowerCase();
// import { shares as sharesTable }: what a name was where it is written
const aliases = new WeakMap();
function firstName(node) {
  const name = nameOf(node), source = node.getSourceFile();
  if (!ts.isIdentifier(node)) return name;
  if (!aliases.has(source)) aliases.set(source, new Map(source.statements.flatMap((s) => (ts.isImportDeclaration(s) && s.importClause?.namedBindings && ts.isNamedImports(s.importClause.namedBindings) ? s.importClause.namedBindings.elements.filter((e) => e.propertyName).map((e) => [e.name.text, e.propertyName.text]) : []))));
  return aliases.get(source).get(name) ?? name;
}
const CLIENT = /^(?:db|database|prisma|tx|trx)$/i, GIVES_CLIENT = /^(?:get|use|create|make|connect)(?:db|database|prisma|drizzle)$/i;
// What a chain of calls does to which table: [verb, table] or null
function dataOf(chain) {
  const from = chain.findIndex((c) => c.name === "from" && c.args);
  const table = from > 0 && chain[from - 1].name !== "storage" ? textOf(chain[from].args[0]) : null;
  if (table) { const verb = chain.slice(from + 1).map((c) => (c.args ? SUPABASE[c.name] : null)).find(Boolean); return verb ? [verb, table] : chain.slice(from + 1).some((c) => c.args && c.name === "select") ? ["read", table] : null; }
  // ctx.db.project.delete(…), getDb().project.delete(…)
  if (chain[1] && !chain[1].args && !chain[0].args && !CLIENT.test(chain[0].name ?? "") && CLIENT.test(chain[1].name)) chain = chain.slice(1);
  if (!CLIENT.test(chain[0].name ?? "") && !(chain[0].args && GIVES_CLIENT.test(chain[0].name ?? ""))) return null;
  if (chain.length === 3 && !chain[1].args && chain[2].args && Object.hasOwn(PRISMA, chain[2].name)) return [PRISMA[chain[2].name], chain[1].name];
  if (chain[1]?.name === "query" && chain[3]?.args && /^find(?:Many|First)$/.test(chain[3].name)) return ["read", chain[2].name];
  const given = chain[1]?.args?.length ? bare(chain[1].args[0]) : null, name = given && (ts.isIdentifier(given) || ts.isPropertyAccessExpression(given)) ? firstName(given) : null;
  if (name && Object.hasOwn(DRIZZLE, chain[1].name)) return [DRIZZLE[chain[1].name], name];
  const of = chain[1]?.name?.startsWith("select") && from > 0 ? bare(chain[from].args[0]) : null;
  return of && (ts.isIdentifier(of) || ts.isPropertyAccessExpression(of)) ? ["read", firstName(of)] : null;
}
// The service an address written out is at, never one on this computer
function hostIn(node) {
  node = bare(node);
  if (node && ts.isNewExpression(node) && nameOf(node.expression) === "URL") node = bare(node.arguments?.[0]);
  const said = node && ts.isTemplateExpression(node) ? node.head.text : textOf(node), found = /^https?:\/\/([a-z\d-]+(?:\.[a-z\d-]+)+)(?=[/:?#]|$)/i.exec(said ?? "");
  // `https://api.x.com${path}`: the name may go on
  return found && !/^(?:127\.|0\.0|.*\.(?:local|test|example)$)/.test(found[1]) && !(ts.isTemplateExpression(node) && found[0] === said && !/^[/?#]/.test(node.templateSpans[0].literal.text) && !/\.(?:com|dev|io|org|net|co|ai|app)$/.test(found[1])) ? found[1].toLowerCase() : null;
}
const ASKS = /^(?:fetch|\$fetch|ofetch|ky|got|axios)$/;
// Response.json(body, { status }), c.json(body, 401); createError({ statusCode }), error(404)
const REPLY = /^(?:json|text|html|body|Response|NextResponse)$/, FAILS = /^(?:error|fail|createError|HTTPException)$/;

// What some packages' calls do, by how they are written
const DOES = [[/\b(?:emails|sgMail|mailer|mail|resend|postmark)\.(?:send|sendEmail)$|\.sendMail$/i, "send an email"], [/\bmessages\.create$/, "send a message", /twilio/i], [/\bcheckout\.sessions\.create$/, "start a payment"], [/\brefunds\.create$/, "refund a payment"], [/\bsubscriptions\.(?:cancel|del)$/, "cancel a subscription"]];

// "kind value" of everything some code spells out. skip: nodes left out
export function factsIn(root, skip = null, out = new Set()) {
  const said = (node) => { const words = textOf(node)?.trim(); if (words && words.length <= 80 && (/ /.test(words) || REFUSES.test(words))) out.add(`stop ${words}`); };
  (function walk(node) {
    if (skip?.has(node)) return;
    if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
      const name = nameOf(node.expression), args = node.arguments ?? [], add = (code) => { if (code) out.add(`answer ${code}`); };
      const statusIn = (arg) => { arg = bare(arg); if (arg && ts.isObjectLiteralExpression(arg)) for (const p of arg.properties) if (ts.isPropertyAssignment(p) && /^status(?:Code)?$/.test(keyOf(p) ?? "")) add(codeOf(p.initializer)); };
      if (REPLY.test(name)) { statusIn(args[1]); add(codeOf(args[1])); }
      if (FAILS.test(name) && ts.isIdentifier(node.expression)) { statusIn(args[0]); add(codeOf(args[0])); }
      if (/^(?:status|sendStatus|code)$/.test(name) && ts.isPropertyAccessExpression(node.expression) && args.length === 1) add(codeOf(args[0]));
      if (ts.isCallExpression(node)) {
        const chain = chainOf(node), asks = ASKS.test(chain[0].name ?? "") ? chain.map((c) => c.args?.[0]).find(Boolean) : null, host = asks && hostIn(asks);
        if (host) out.add(`ask ${host}`);
        const data = !(ts.isPropertyAccessExpression(node.parent) && ts.isCallExpression(node.parent.parent)) ? dataOf(chain) : null;
        if (data) out.add(`${data[0]} ${tableSaid(data[1])}`);
        const way = chain.map((c) => c.name ?? "").join("."), does = DOES.find(([re, , from]) => re.test(way) && (!from || from.test(node.getSourceFile().text)));
        if (does) out.add(`does ${does[1]}`);
        if (/^(?:permanentR|r)edirect$/.test(name)) {
          const to = bare(args[0]), path = to && ts.isNewExpression(to) && nameOf(to.expression) === "URL" ? textOf(to.arguments?.[0]) : textOf(to);
          if (path?.startsWith("/")) out.add(`send ${path}`);
        }
      }
    }
    // case "invoice.paid": and event.type === "invoice.paid", what a webhook acts on
    const event = ts.isCaseClause(node) ? (/\b(?:type|event|eventType)$/.test(node.parent.parent.expression.getText()) ? textOf(node.expression) : null) : ts.isBinaryExpression(node) && /^={2,3}$/.test(node.operatorToken.getText()) && /\b(?:event|evt)\w*\.type$/.test(node.left.getText()) ? textOf(node.right) : null;
    if (event && /^[a-z_]+(?:\.[a-z_]+)+$/.test(event)) out.add(`hear ${event}`);
    // throw new Error("Upgrade to add more"), and an action's { error: "…" }
    const stops = ts.isThrowStatement(node) ? bare(node.expression) : null;
    if (stops && ts.isNewExpression(stops) && nameOf(stops.expression) === "TRPCError") {
      const of = bare(stops.arguments?.[0]), code = of && ts.isObjectLiteralExpression(of) ? of.properties.find((p) => ts.isPropertyAssignment(p) && keyOf(p) === "code") : null, answer = code && TRPC[textOf(code.initializer) ?? ""];
      if (answer) out.add(`answer ${answer}`);
    } else if (stops && ts.isNewExpression(stops) && /Error$/.test(nameOf(stops.expression))) said(stops.arguments?.[0]);
    // return { statusCode: 401 }, as Netlify's functions and Lambda answer
    if (ts.isReturnStatement(node) && node.expression) {
      const of = bare(node.expression);
      if (ts.isObjectLiteralExpression(of)) for (const p of of.properties) if (ts.isPropertyAssignment(p)) {
        const code = keyOf(p) === "statusCode" ? codeOf(p.initializer) : null;
        if (code) out.add(`answer ${code}`);
        if (keyOf(p) === "error") said(p.initializer);
      }
    }
    ts.forEachChild(node, walk);
  })(root);
  return out;
}

// Every text and number some code writes out, for a fact may only be told
// another way: status: HTTP.UNAUTHORIZED, fetch(API_URL). A table's name in
// a call that reads or saves it is that call's
export function writtenIn(root, skip = null, out = new Set()) {
  (function walk(node) {
    if (skip?.has(node)) return;
    if (ts.isStringLiteralLike(node) || ts.isNumericLiteral(node) || ts.isTemplateHead(node)) { if (!(ts.isCallExpression(node.parent) && nameOf(node.parent.expression) === "from")) out.add(node.text.trim()); }
    ts.forEachChild(node, walk);
  })(root);
  return out;
}
export function stillWritten(fact, written) {
  const at = fact.indexOf(" "), kind = fact.slice(0, at), what = fact.slice(at + 1);
  if (kind === "answer" || kind === "stop" || kind === "send" || kind === "hear") return written.has(what);
  if (["does", "open", "guard", "look"].includes(kind)) return false;
  return [...written].some((text) => (kind === "ask" ? text.toLowerCase().includes(what) : tableSaid(text) === what));
}

// ---- In words ----
const and = (list) => (list.length < 2 ? list.join("") : `${list.slice(0, -1).join(", ")} and ${list.at(-1)}`);
// What a person may lose by comes first
const VERBS = [["answer", "answer"], ["stop", "stop with"], ["send", "send people to"], ["open", "let anyone open"], ["guard", "ask first at"], ["look", "look out for"], ["does", ""], ["hear", "act on"], ["delete", "delete from"], ["change", "change"], ["save", "save to"], ["add", "add to"], ["ask", "contact"], ["read", "read"]];
const MOST = 2;
function clause(facts) {
  const said = [];
  for (const [kind, words] of VERBS) {
    const of = facts.filter((f) => f.startsWith(`${kind} `)).map((f) => f.slice(kind.length + 1));
    if (of.length) said.push([words, and((of.length > 3 ? [...of.slice(0, 2), `${of.length - 2} more`] : of).map((v) => (kind === "answer" && ANSWERS[v] ? `“${ANSWERS[v]}” (${v})` : kind === "stop" || kind === "hear" ? `“${v}”` : v)))]);
  }
  // "add to and read projects", of one table
  const [a, b] = said;
  return b && a[1] === b[1] ? `${a[0]} and ${b[0]} ${a[1]}` : and(said.slice(0, MOST).map((of) => of.join(" ").trim()));
}
// "can now answer “sign in first” (401), can no longer delete from projects"
export function factsSaid({ state, gains = [], losses = [] }) {
  // Of something new, what it does: that it can refuse is no news
  const more = clause(state === "new" ? gains.filter((f) => !/^(?:answer|stop) /.test(f)) : gains), less = clause(losses);
  return [...(more ? [state === "new" ? `can ${more}` : `can now ${more}`] : []), ...(less && state === "changed" ? [`can no longer ${less}`] : [])].join(", ");
}

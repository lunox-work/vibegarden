// What a piece of server code can do that a person using the app may meet,
// where the code spells it out: refuse (status 401), read or save a table,
// ask another service, send someone to another page. A change's line says
// those one version has and the other hasn't ("can now delete from projects");
// whatever isn't spelled out is no fact, and the line opens on its code.
// Pure: which code a version reaches is src/change-code.mjs's to say.
// Spec: docs/specs/2026-12-23-backend-changes-design.md
import ts from "typescript";
import { bare, chainOf, dataOf, keyOf, isOwn, nameOf, queriesSaid, queryIn, said as tableSaid, textOf } from "./change-queries.mjs";

const ANSWERS = { 400: "that isn’t right", 401: "sign in first", 402: "pay first", 403: "not allowed", 404: "not found", 409: "already there", 413: "too large", 422: "that isn’t right", 429: "too many requests", 503: "not available now" };
const TRPC = { UNAUTHORIZED: 401, FORBIDDEN: 403, NOT_FOUND: 404, CONFLICT: 409, BAD_REQUEST: 400, TOO_MANY_REQUESTS: 429, PAYLOAD_TOO_LARGE: 413 };
// One word that says enough by itself
const REFUSES = /^(?:unauthori[sz]ed|unauthenticated|forbidden)[.!]?$/i;
const codeOf = (node) => { node = bare(node); return node && ts.isNumericLiteral(node) && Object.hasOwn(ANSWERS, node.text) ? node.text : null; };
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

// What a page's own code asks of a sign-in, a file bucket or the app's server
const SIGNS = { signUp: "sign people up", createUserWithEmailAndPassword: "sign people up", signInWithPassword: "sign people in with a password", signInWithEmailAndPassword: "sign people in with a password", signInWithOtp: "sign people in with an emailed code or link", sendSignInLinkToEmail: "sign people in with an emailed code or link", signInAnonymously: "let people in without an account", resetPasswordForEmail: "send a password reset email", sendPasswordResetEmail: "send a password reset email", forgetPassword: "send a password reset email", requestPasswordReset: "send a password reset email", updatePassword: "change a password", changePassword: "change a password", confirmPasswordReset: "change a password", sendEmailVerification: "send an email to confirm an address", deleteUser: "delete an account", signOut: "sign people out" };
const PROVIDERS = { GoogleAuthProvider: "Google", GithubAuthProvider: "GitHub", FacebookAuthProvider: "Facebook", TwitterAuthProvider: "Twitter" };
function clientDoes(node, chain, out) {
  const last = chain.at(-1), { name } = last, first = bare(last.args?.[0]), option = (of, key) => { of = bare(of); const p = of && ts.isObjectLiteralExpression(of) ? of.properties.find((x) => keyOf(x) === key) : null; return p && ts.isPropertyAssignment(p) ? p.initializer : null; };
  if (!last.args) return;
  const auth = chain.some((c, i) => i < chain.length - 1 && /auth/i.test(c.name ?? "")) || (chain.length === 1 && /@?firebase\/auth|next-auth|better-auth|auth-client/.test(node.getSourceFile().text));
  if (auth && Object.hasOwn(SIGNS, name)) out.add(`does ${SIGNS[name]}`);
  if (auth && name === "updateUser" && option(first, "password")) out.add("does change a password");
  // signIn("google"), signInWithOAuth({ provider: "google" }), signIn.social({ provider })
  const social = auth || chain[0].name === "signIn" ? (name === "signIn" ? textOf(first) : /^(?:signInWithOAuth|social|linkSocial)$/.test(name) ? textOf(option(first, "provider")) : null) : null;
  if (social && /^[a-z]+$/.test(social) && !/^(?:credentials|email)$/.test(social)) out.add(`does sign people in with ${social.replace(/^./, (c) => c.toUpperCase()).replace("Github", "GitHub")}`);
  if (/^signInWith(?:Popup|Redirect)$/.test(name)) for (const [made, words] of Object.entries(PROVIDERS)) if (new RegExp(`new ${made}\\(`).test(node.getSourceFile().text)) out.add(`does sign people in with ${words}`);
  const at = chain.findIndex((c) => c.name === "from" && c.args), bucket = at > 0 && chain[at - 1].name === "storage" ? textOf(chain[at].args[0]) ?? "storage" : null;
  if (bucket && /^(?:upload|uploadToSignedUrl)$/.test(name)) out.add(`does upload files to ${bucket}`);
  if (bucket && name === "remove") out.add(`does delete files from ${bucket}`);
  if (/^uploadBytes(?:Resumable)?$/.test(name)) out.add("does upload files");
  if (name === "setItem" && chain.at(-2)?.name === "localStorage" && textOf(first)) out.add(`keep ${tableSaid(textOf(first))}`);
  // fetch("/api/x", { method: "POST" }), axios.post("/api/x"): what is sent, never what is only read
  const sends = /^(?:post|put|patch|delete)$/i.test(name) && chain.length > 1 ? name : ASKS.test(name) || /^(?:apiRequest|apiFetch)$/.test(name) ? textOf(option(last.args[1], "method")) : null;
  const head = first && ts.isTemplateExpression(first) ? `${first.head.text}…` : textOf(first), to = head && /^\/(?!\/)[\w\-/.…]*/.exec(head)?.[0];
  if (sends && !/^get$/i.test(sends) && to && to.length > 1) out.add(`call ${/^delete$/i.test(sends) ? "delete through" : "send to"} ${to}`);
}
// if (!user.firstName) throw …: what has to be there for it to go on
const SIGNED = /\b(?:user|session|signed in|logged in|authenticated|user id|uid|token|auth|current user|viewer)$/;
function needsOf(node, out) {
  if (!ts.isIfStatement(node)) return;
  const last = ts.isBlock(node.thenStatement) ? node.thenStatement.statements.at(-1) : node.thenStatement;
  if (!last || !(ts.isThrowStatement(last) || (ts.isReturnStatement(last) && last.expression && /\b4\d\d\b|error|unauthor|forbidden|invalid|success\s*:\s*false/i.test(last.expression.getText())))) return;
  (function each(n) {
    n = bare(n);
    if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.BarBarToken) { each(n.left); each(n.right); return; }
    const none = ts.isBinaryExpression(n) && /^={2,3}$/.test(n.operatorToken.getText()) && /^(?:null|undefined|""|'')$/.test(n.right.getText()) ? n.left : ts.isPrefixUnaryExpression(n) && n.operator === ts.SyntaxKind.ExclamationToken ? n.operand : null, of = none && bare(none);
    if (!of || !(ts.isIdentifier(of) || ts.isPropertyAccessExpression(of)) || isOwn(of)) return;
    const words = tableSaid(nameOf(of));
    if (/[a-z]{2}/.test(words) && !SIGNED.test(words) && !/^(?:ok|success|is |has |can )|\b(?:response|result|res|data|valid)$/.test(words)) out.add(`need ${words}`);
  })(node.expression);
}

// "kind value" of everything some code spells out. skip: nodes left out
export function factsIn(root, skip = null, out = new Set()) {
  const said = (node) => { const words = textOf(node)?.trim(); if (words && words.length <= 80 && (/ /.test(words) || REFUSES.test(words))) out.add(`stop ${words}`); else if (node && !words) out.add("unsaid stop"); };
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
        const data = !(ts.isPropertyAccessExpression(node.parent) && ts.isCallExpression(node.parent.parent)) ? dataOf(node) : null;
        if (data) { out.add(`${data.verb} ${tableSaid(data.table)}`); out.add(queryIn(node, data)); }
        clientDoes(node, chain, out);
        const way = chain.map((c) => c.name ?? "").join("."), does = DOES.find(([re, , from]) => re.test(way) && (!from || from.test(node.getSourceFile().text)));
        if (does) out.add(`does ${does[1]}`);
        if (/^(?:permanentR|r)edirect$/.test(name)) {
          const to = bare(args[0]), path = to && ts.isNewExpression(to) && nameOf(to.expression) === "URL" ? textOf(to.arguments?.[0]) : textOf(to);
          if (path?.startsWith("/")) out.add(`send ${path}`);
        }
      }
    }
    needsOf(node, out);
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
  if (["does", "open", "guard", "look", "query", "need", "call", "keep"].includes(kind)) return false;
  return [...written].some((text) => (kind === "ask" ? text.toLowerCase().includes(what) : tableSaid(text) === what));
}

// ---- In words ----
const and = (list) => (list.length < 2 ? list.join("") : `${list.slice(0, -1).join(", ")} and ${list.at(-1)}`);
// What a person may lose by comes first
const VERBS = [["answer", "answer"], ["stop", "stop with"], ["send", "send people to"], ["open", "let anyone open"], ["guard", "ask first at"], ["look", "look out for"], ["does", ""], ["call", ""], ["keep", "remember in this browser"], ["hear", "act on"], ["delete", "delete from"], ["change", "change"], ["save", "save to"], ["add", "add to"], ["ask", "contact"], ["read", "read"]];
const MOST = 2, MOST_SAID = 3;
function clause(facts) {
  const said = [];
  for (const [kind, words] of VERBS) {
    const of = facts.filter((f) => f.startsWith(`${kind} `)).map((f) => f.slice(kind.length + 1));
    if (of.length) said.push([words, and((of.length > 3 ? [...of.slice(0, 2), `${of.length - 2} more`] : of).map((v) => (kind === "answer" && ANSWERS[v] ? `“${ANSWERS[v]}” (${v})` : ["stop", "hear", "keep"].includes(kind) ? `“${v}”` : v)))]);
  }
  // "add to and read projects", of one table
  const [a, b] = said;
  return b && a[1] === b[1] ? `${a[0]} and ${b[0]} ${a[1]}` : and(said.slice(0, MOST).map((of) => of.join(" ").trim()));
}
// "can now answer “sign in first” (401), can no longer delete from projects"
export function factsSaid({ state, gains = [], losses = [] }) {
  // Of something new, what it does: that it can refuse is no news
  const more = clause(state === "new" ? gains.filter((f) => !/^(?:answer|stop) /.test(f)) : gains), less = clause(losses);
  const needs = (facts) => { const told = facts.filter((f) => f.startsWith("stop ")).join(" ").toLowerCase(), of = facts.filter((f) => f.startsWith("need ") && !told.includes(f.slice(5))).map((f) => `“${f.slice(5)}”`); return of.length ? and(of.length > 3 ? [...of.slice(0, 2), `${of.length - 2} more`] : of) : null; }, [needed, dropped] = state === "changed" ? [needs(gains), needs(losses)] : [];
  // How what it reads and saves is another comes after what it can do at all
  const other = state === "changed" ? queriesSaid(gains, losses) : [];
  return [...(more ? [state === "new" ? `can ${more}` : `can now ${more}`] : []), ...(less && state === "changed" ? [`can no longer ${less}`] : []), ...(needed ? [`now stops without ${needed}`] : []), ...(dropped ? [`no longer stops without ${dropped}`] : []), ...other.slice(0, MOST_SAID), ...(other.length > MOST_SAID ? [`and ${other.length - MOST_SAID} more`] : [])].join(", ");
}

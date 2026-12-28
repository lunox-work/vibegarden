// What a piece of server code can do that a person using the app may meet,
// where the code spells it out: refuse (status 401), read or save a table,
// ask another service, send someone to another page. A change's line says
// those one version has and the other hasn't ("can now delete from projects");
// whatever isn't spelled out is no fact, and the line says only that it changed.
// Pure: which code a version reaches is src/change-code.mjs's to say.
// Spec: docs/specs/2026-12-23-backend-changes-design.md
import ts from "typescript";
import { controlsIn } from "./change-controls.mjs";
import { bare, chainOf, dataOf, keyOf, isOwn, nameOf, ownAlone, queriesSaid, queryIn, savedDoc, said as tableSaid, sortSaid, sqlIn, textOf } from "./change-queries.mjs";

const ANSWERS = { 400: "that isn’t right", 401: "sign in first", 402: "pay first", 403: "not allowed", 404: "not found", 409: "already there", 413: "too large", 422: "that isn’t right", 429: "too many requests", 503: "not available now" };
const TRPC = { UNAUTHORIZED: 401, FORBIDDEN: 403, NOT_FOUND: 404, CONFLICT: 409, BAD_REQUEST: 400, TOO_MANY_REQUESTS: 429, PAYLOAD_TOO_LARGE: 413 };
// One word that says enough by itself
const REFUSES = /^(?:unauthori[sz]ed|unauthenticated|forbidden)[.!]?$/i;
// StatusCodes.UNAUTHORIZED, HttpStatus.NOT_FOUND
const NAMED = { BAD_REQUEST: "400", UNAUTHORIZED: "401", PAYMENT_REQUIRED: "402", FORBIDDEN: "403", NOT_FOUND: "404", CONFLICT: "409", UNPROCESSABLE_ENTITY: "422", TOO_MANY_REQUESTS: "429", SERVICE_UNAVAILABLE: "503" };
const codeOf = (node) => { node = bare(node); if (node && ts.isPropertyAccessExpression(node) && /status|http/i.test(node.expression.getText())) return NAMED[node.name.text] ?? null; return node && ts.isNumericLiteral(node) && Object.hasOwn(ANSWERS, node.text) ? node.text : null; };
// The service an address written out is at, never one on this computer
function hostIn(node) {
  node = bare(node);
  if (node && ts.isNewExpression(node) && nameOf(node.expression) === "URL") node = bare(node.arguments?.[0]);
  const said = node && ts.isTemplateExpression(node) ? node.head.text : textOf(node), found = /^https?:\/\/([a-z\d-]+(?:\.[a-z\d-]+)+)(?=[/:?#]|$)/i.exec(said ?? "");
  // `https://api.x.com${path}`: the name may go on
  return found && !/^(?:127\.|0\.0|.*\.(?:local|test|example)$)/.test(found[1]) && !(ts.isTemplateExpression(node) && found[0] === said && !/^[/?#]/.test(node.templateSpans[0].literal.text) && !/\.(?:com|dev|io|org|net|co|ai|app)$/.test(found[1])) ? found[1].toLowerCase() : null;
}
const ASKS = /^(?:fetch|\$fetch|useFetch|useLazyFetch|ofetch|ky|got|axios)$/;
// Response.json(body, { status }), c.json(body, 401); createError({ statusCode }), error(404)
const REPLY = /^(?:json|text|html|body|Response|NextResponse)$/, FAILS = /^(?:error|fail|createError|HTTPException)$/;

// What some packages' calls do, by how they are written
const DOES = [[/\b(?:emails|sgMail|mailer|mail|resend|postmark)\.(?:send|sendEmail)$|\.sendMail$/i, "send an email"], [/\bmessages\.create$/, "send a message", /twilio/i], [/\bcheckout\.sessions\.create$/, "start a payment"], [/\brefunds\.create$/, "refund a payment"], [/\bsubscriptions\.(?:cancel|del)$/, "cancel a subscription"], [/\bbillingPortal\.sessions\.create$/, "open the billing page"],
  [/^emailjs\.send(?:Form)?$/, "send an email"], [/^(?:generateText|streamText|generateObject|streamObject)$|\bchat\.completions\.(?:create|parse|stream)$|\bresponses\.create$|\bmessages\.stream$|\breplicate\.run$|\bgenerateContent(?:Stream)?$/, "ask an AI model", /from\s+["'](?:ai|openai|@anthropic-ai\/|@google\/|@ai-sdk\/|replicate|groq-sdk)|require\(["'](?:openai|replicate)/], [/\bmessages\.(?:create|parse)$/, "ask an AI model", /@anthropic-ai\//], [/\bimages\.generate$/, "make an image with AI", /openai/],
  [/\bsendNotification$/, "send a notification", /web-push/], [/\b(?:updateUserMetadata|updateUser)$/, "change a person’s account", /@clerk\//], [/\bdeleteUser$/, "delete a person’s account", /@clerk\/|supabase|firebase/],
  [/\bgetUserMedia$|\bdecodeFrom(?:Constraints|VideoDevice)$/, "use the microphone", /\baudio\s*:\s*(?:true|\{)/], [/\bgetUserMedia$|\bdecodeFrom(?:Constraints|VideoDevice)$/, "use the camera", /\bvideo\s*:\s*(?:true|\{)|decodeFrom/], [/^navigator\.geolocation\.(?:getCurrentPosition|watchPosition)$/, "ask where somebody is"], [/^Notification\.requestPermission$/, "ask to send notifications"], [/^navigator\.clipboard\.write(?:Text)?$|^Clipboard\.setString(?:Async)?$/, "copy to the clipboard"], [/^Sentry\.capture(?:Exception|Message|RequestError)$/, "report errors to Sentry"], [/^ai\.(?:generate|generateStream|definePrompt)$/, "ask an AI model", /genkit/], [/^navigator\.share$/, "share through the device"], [/^window\.print$/, "print"]];

// What a page's own code asks of a sign-in, a file bucket or the app's server
const SIGNS = { signUp: "sign people up", createUserWithEmailAndPassword: "sign people up", signInWithPassword: "sign people in with a password", signInWithEmailAndPassword: "sign people in with a password", signInWithOtp: "sign people in with an emailed code or link", sendSignInLinkToEmail: "sign people in with an emailed code or link", signInAnonymously: "let people in without an account", resetPasswordForEmail: "send a password reset email", sendPasswordResetEmail: "send a password reset email", forgetPassword: "send a password reset email", requestPasswordReset: "send a password reset email", updatePassword: "change a password", changePassword: "change a password", confirmPasswordReset: "change a password", sendEmailVerification: "send an email to confirm an address", deleteUser: "delete an account", signOut: "sign people out" };
const PROVIDERS = { GoogleAuthProvider: "Google", GithubAuthProvider: "GitHub", FacebookAuthProvider: "Facebook", TwitterAuthProvider: "Twitter" };
// `${process.env.APP_URL}/api/orders`: the app's own address, before the path
const based = (of) => /(?:url|base|host|origin|domain|api)$/i.test(of.templateSpans[0].expression.getText()) && of.templateSpans[0].literal.text.startsWith("/");
const isFn = (n) => ts.isArrowFunction(n) || ts.isFunctionExpression(n);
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
  // app.delete("/notes/:id", async (c) => …) is what answers there
  const answers = last.args.length > 1 && isFn(bare(last.args.at(-1)));
  const sends = answers ? null : /^(?:post|put|patch|delete)$/i.test(name) && chain.length > 1 ? name : ASKS.test(name) || /^(?:apiRequest|apiFetch)$/.test(name) ? textOf(option(last.args[1], "method")) : null;
  const spelled = (of) => (of && ts.isTemplateExpression(of) ? (/^$|^https?:\/\/localhost:\d*$/.test(of.head.text) && based(of) ? of.templateSpans[0].literal.text + of.templateSpans.slice(1).map((span) => `…${span.literal.text}`).join("") : of.head.text + of.templateSpans.map((span) => `…${span.literal.text}`).join("")) : textOf(of)), to = /^\/(?!\/)[\w\-/.…]*/.exec(spelled(first) ?? "")?.[0];
  // useChat({ api: "/api/chat" }), useCompletion(…): what is written is sent there
  const chats = /^use(?:Chat|Completion|Object)$/.test(name) ? option(first, "api") : null, at2 = chats && spelled(bare(chats));
  if (at2?.startsWith("/")) out.add(`call send to ${at2}`);
  // One asked for with GET there: sent another way later, it is no news (sureOf)
  if (!answers && ASKS.test(name) && (!sends || /^get$/i.test(sends)) && !option(last.args[1], "method") && to && to.length > 1) out.add(`unsaid asks ${to}`);
  if (sends && !/^get$/i.test(sends) && to && to.length > 1) out.add(`call ${/^delete$/i.test(sends) ? "delete through" : "send to"} ${to}`);
}
// if (!user.firstName) throw …: what has to be there for it to go on
const SIGNED = /\b(?:user|session|signed in|logged in|authenticated|user id|uid|token|auth|current user|viewer)$/;
function needsOf(node, out) {
  if (!ts.isIfStatement(node)) return;
  const last = ts.isBlock(node.thenStatement) ? node.thenStatement.statements.at(-1) : node.thenStatement;
  const leaves = last && (ts.isThrowStatement(last) || ts.isReturnStatement(last) || (ts.isExpressionStatement(last) && ts.isCallExpression(last.expression) && /^(?:permanentR|r)edirect$|^notFound$|^redirectTo/.test(nameOf(last.expression.expression))));
  if (!leaves) return;
  // It leaves some other way than by refusing: no news where it now refuses
  const loud = ts.isThrowStatement(last) || (ts.isReturnStatement(last) && last.expression && /\b[45]\d\d\b|error|unauthor|forbidden|invalid|success\s*:\s*false/i.test(last.expression.getText()));
  if (!loud) { const quiet = new Set(); refusedBy(node.expression, quiet); for (const f of quiet) out.add(f.startsWith("unsaid ") ? f : `unsaid ${f}`); return; }
  refusedBy(node.expression, out);
}
function refusedBy(expression, out) {
  (function each(n) {
    n = bare(n);
    if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.BarBarToken) { each(n.left); each(n.right); return; }
    // !a && !b: it stops for the two together, and for neither alone
    if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) { (function names(m) { m = bare(m); if (ts.isBinaryExpression(m)) { names(m.left); names(m.right); } else if (ts.isPrefixUnaryExpression(m)) names(m.operand); else if (ts.isIdentifier(m) || ts.isPropertyAccessExpression(m)) for (const kind of ["need", "bar"]) out.add(`unsaid ${kind} ${tableSaid(nameOf(m))}`); })(n); return; }
    // if (!(await isTeamAdmin(…))) …: what is asked, by its name
    const asks = ts.isPrefixUnaryExpression(n) && n.operator === ts.SyntaxKind.ExclamationToken && ts.isCallExpression(bare(n.operand)) ? nameOf(bare(n.operand).expression) : "";
    if (/^(?:is|has|can|may|check|verify)[A-Z]\w{3,}/.test(asks) && !/valid|Array|Finite|Integer|Safe|NaN/i.test(asks)) { out.add(`check ${tableSaid(asks).replace(/^(?:check|verify) /, "")}`); return; }
    // if (invitationExists) …
    if (ts.isIdentifier(n) && /(?:^(?:existing|already|has|is)[A-Z]|Exists?$|Taken$|Existing\w*$)/.test(n.text) && !/valid|error|loading|aborted/i.test(n.text)) { out.add(`bar ${tableSaid(n.text)}`); return; }
    const none = ts.isBinaryExpression(n) && /^={2,3}$/.test(n.operatorToken.getText()) && /^(?:null|undefined|""|'')$/.test(n.right.getText()) ? n.left : ts.isPrefixUnaryExpression(n) && n.operator === ts.SyntaxKind.ExclamationToken ? n.operand : null, of = none && bare(none);
    if (!of || !(ts.isIdentifier(of) || ts.isPropertyAccessExpression(of)) || isOwn(of)) return;
    const words = tableSaid(nameOf(of));
    if (/[a-z]{2}/.test(words) && !SIGNED.test(words) && !/^(?:ok|success|allowed|passed|granted|is |has |can )|\b(?:response|result|res|data|valid)$/.test(words)) out.add(`need ${words}`);
  })(expression);
}
// await requireRole("admin"), throwIfNotAllowed(member, "team", "delete"): asked
// by a call alone. That somebody is signed in is told by its own line
const ASKS_ALONE = /^(?:require|ensure|assert|authorize|throwIfNot|throwUnless|checkIs|enforce)([A-Z]\w*)$/;
function asksAlone(node, out) {
  const call = bare(node.expression), name = call && ts.isCallExpression(call) ? nameOf(call.expression) : "", of = ASKS_ALONE.exec(name)?.[1];
  if (!of || /^(?:Auth\w*|User|Session|SignedIn|LoggedIn|Token|Jwt|Env|Defined|Equal|True|Ok|Valid\w*|Never)$/.test(of) || /\b(?:node:)?assert\b/.test(name)) return;
  const words = call.arguments.map(textOf).filter((text) => text && /^[\w:.\- ]{2,30}$/.test(text));
  out.add(`check ${[tableSaid(of), ...words.map(tableSaid)].join(" ")}`);
}
// The names a part of the code goes on for, where that part does something
const AI_FROM = /from\s+["'](?:ai|openai|genkit|@genkit-ai\/[\w-]+|replicate|groq-sdk|@?langchain[\w/-]*|@ai-sdk\/[\w-]+|@anthropic-ai\/[\w-]+|@google\/[\w-]+)/;
function gatedBy(node, out) {
  // const list = isMember && user ? await get() : null: asked so, and no claim
  const picks = ts.isConditionalExpression(node), then = picks ? node.whenTrue : node.thenStatement, put = (fact) => out.add(picks ? `unsaid ${fact}` : fact);
  const body = then.getText(), last = ts.isBlock(then) ? then.statements.at(-1) : then;
  if (!last || ts.isReturnStatement(last) || ts.isThrowStatement(last) || !/\bawait\b|\.(?:update|save|delete|insert|create|send|mutate)\(/.test(body)) return;
  (function each(n) {
    n = bare(n);
    if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) { each(n.left); each(n.right); return; }
    const no = ts.isPrefixUnaryExpression(n) && n.operator === ts.SyntaxKind.ExclamationToken, of = no ? bare(n.operand) : n;
    if ((ts.isIdentifier(of) || ts.isPropertyAccessExpression(of)) && /^(?:is|has|can|allow|enable|should|must)[A-Z]/.test(nameOf(of)) && !/loading|pending|open|mounted|error|valid/i.test(nameOf(of))) { put(`gate ${no ? "not " : ""}“${tableSaid(nameOf(of))}”`); return; }
    if (ts.isBinaryExpression(n) && /^={2,3}$/.test(n.operatorToken.getText())) { const [a, text] = [bare(n.left), textOf(n.right)]; if (text && /^[\w -]{2,30}$/.test(text) && (ts.isIdentifier(a) || ts.isPropertyAccessExpression(a)) && !/method|type|key|event/i.test(nameOf(a))) put(`gate “${tableSaid(nameOf(a))}” is “${text}”`); }
  })(picks ? node.condition : node.expression);
}
// price × quantity: what is worked out of sums a person sees or pays
const SUMS = /\b(?:price|prices|amount|total|subtotal|qty|quantity|cost|tax|vat|discount|fee|fees|balance|rate|score|points|credits|calories|percent|percentage|hours|units|seats|budget|revenue|salary)\b/;
function worksOut(node, out) {
  const sign = { [ts.SyntaxKind.AsteriskToken]: "×", [ts.SyntaxKind.SlashToken]: "÷", [ts.SyntaxKind.MinusToken]: "−", [ts.SyntaxKind.PlusToken]: "+" }[node.operatorToken?.kind];
  if (!sign || (node.parent && ts.isBinaryExpression(node.parent))) return;
  const side = (n) => { n = bare(n); if (ts.isBinaryExpression(n) && /^[+-]$/.test(n.operatorToken.getText()) && ts.isNumericLiteral(bare(n.right))) { const of = side(n.left); return of && `(${of} ${n.operatorToken.getText() === "+" ? "+" : "−"} ${bare(n.right).text})`; } return ts.isNumericLiteral(n) ? n.text : ts.isIdentifier(n) || ts.isPropertyAccessExpression(n) ? tableSaid(nameOf(n)) : null; }, [a, b] = [side(node.left), side(node.right)];
  if (!a || !b || a === b || ![a, b].some((x) => SUMS.test(x)) || [a, b].some((x) => /\b(?:index|width|height|size|length|page|ms)\b/.test(x)) || (sign === "+" && [a, b].some((x) => !SUMS.test(x))) || (/^[×÷]$/.test(sign) && [a, b].includes("100") && [a, b].some((x) => /amount|price|total|cost/.test(x)))) return;
  out.add(`math ${a} ${sign} ${b}`);
}
// items.filter((x) => x.format === format), of a choice held in state
const states = new WeakMap();
function statesOf(source) {
  if (!states.has(source)) states.set(source, new Set([...source.text.matchAll(/\bconst\s*\[\s*(\w+)\s*,[^\]]*\]\s*=\s*(?:React\.)?useState\b/g)].map((m) => m[1])));
  return states.get(source);
}
function narrows(node, out) {
  if (nameOf(node.expression) !== "filter" || !ts.isPropertyAccessExpression(node.expression)) return;
  const fn = node.arguments[0] && bare(node.arguments[0]), held = statesOf(node.getSourceFile());
  if (!fn || !(ts.isArrowFunction(fn) || ts.isFunctionExpression(fn)) || !fn.parameters[0] || !ts.isIdentifier(fn.parameters[0].name) || !held.size) return;
  const one = fn.parameters[0].name.text, within = (n, test) => { let found = null; (function walk(m) { if (found) return; found = test(m); if (!found) ts.forEachChild(m, walk); })(n); return found; };
  const field = (n) => within(n, (m) => (ts.isPropertyAccessExpression(m) && ts.isIdentifier(m.expression) && m.expression.text === one && !(ts.isCallExpression(m.parent) && m.parent.expression === m) ? m.name.text : null)), state = (n) => within(n, (m) => (ts.isIdentifier(m) && held.has(m.text) && !(ts.isPropertyAccessExpression(m.parent) && m.parent.name === m) ? m.text : null));
  (function walk(m) {
    if (ts.isBinaryExpression(m) && /^[!=]==?$/.test(m.operatorToken.getText())) { const f = field(m.left) ?? field(m.right); if (f && (state(m.left) || state(m.right))) out.add(`filter ${tableSaid(f)}`); return; }
    // x.title.toLowerCase().includes(search.toLowerCase())
    if (ts.isCallExpression(m) && nameOf(m.expression) === "includes" && ts.isPropertyAccessExpression(m.expression) && m.arguments[0]) { const f = field(m.expression.expression), g = field(m.arguments[0]); const by = state(m.arguments[0]); if (f && by) out.add(`${/toLowerCase|toLocaleLowerCase/.test(m.getText()) || /search|query|term|keyword|text|^q$/i.test(by) ? "search" : "filter"} ${tableSaid(f)}`); else if (g && state(m.expression.expression)) out.add(`filter ${tableSaid(g)}`); return; }
    ts.forEachChild(m, walk);
  })(fn.body);
}
// tasks.filter((t) => t.flagged && t.status !== "dropped"): which of a list,
// where each thing asked of one is written out
function picks(node, out) {
  if (nameOf(node.expression) !== "filter" || !ts.isPropertyAccessExpression(node.expression)) return;
  const fn = node.arguments[0] && bare(node.arguments[0]), param = fn && ts.isArrowFunction(fn) ? fn.parameters[0]?.name : null, what = tableSaid(nameOf(bare(node.expression.expression)));
  if (!param || !ts.isIdentifier(param) || !/[a-z]{3}s$/.test(what)) return;
  const own = (n) => { n = bare(n); return ts.isPropertyAccessExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === param.text ? tableSaid(n.name.text) : null; };
  const last = ts.isBlock(fn.body) ? (fn.body.statements.length === 1 && ts.isReturnStatement(fn.body.statements[0]) ? fn.body.statements[0].expression : null) : fn.body, terms = [];
  const read = last && (function each(n) {
    n = bare(n);
    if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) return each(n.left) && each(n.right);
    const no = ts.isPrefixUnaryExpression(n) && n.operator === ts.SyntaxKind.ExclamationToken, field = own(no ? n.operand : n);
    if (field) { terms.push(`“${field}” is${no ? " not" : ""} set`); return true; }
    if (!ts.isBinaryExpression(n) || !/^[!=]==?$/.test(n.operatorToken.getText()) || !own(n.left)) return false;
    const not = n.operatorToken.getText().startsWith("!"), value = textOf(n.right), kind = bare(n.right).kind;
    if (kind === ts.SyntaxKind.NullKeyword || bare(n.right).getText() === "undefined") terms.push(`“${own(n.left)}” is${not ? "" : " not"} set`);
    else if (value && value.length <= 30 && !/[\t|]/.test(value)) terms.push(`“${own(n.left)}” ${not ? "isn’t" : "is"} “${value}”`);
    else return false;
    return true;
  })(last);
  if (read && terms.length > 1) out.add(`pick ${what}\t${[...new Set(terms)].sort().join("\t")}`);
  else if (!read) out.add("unsaid pick");
}
// cookies().set("session", token, { httpOnly: true, secure: true })
const COOKIE = { httpOnly: ["hidden from scripts", "readable by scripts"], secure: ["sent over HTTPS only", "sent over HTTP too"] };
function cookieIn(node, out) {
  if (!/^(?:set|cookie|setCookie)$/.test(nameOf(node.expression)) || node.arguments.length > 4) return;
  const given = node.arguments.map((arg) => bare(arg)).filter((arg) => ts.isObjectLiteralExpression(arg)).at(-1), props = new Map((given?.properties ?? []).filter(ts.isPropertyAssignment).map((p) => [keyOf(p), bare(p.initializer)]));
  // Cookies.set(headers, KEY, token): a helper of the app's own may set how
  if (!given && node.arguments.length > 2 && ts.isPropertyAccessExpression(node.expression) && /cookie/i.test(node.expression.expression.getText())) out.add("unsaid cookie");
  if (![...props.keys()].some((k) => /^(?:httpOnly|sameSite)$/.test(k))) return;
  const name = textOf(node.arguments[0]) ?? textOf(props.get("name")), of = name ? `“${name}”` : "it sets";
  for (const [key, [yes, no]] of Object.entries(COOKIE)) { const v = props.get(key); if (v) { if (v.kind === ts.SyntaxKind.TrueKeyword) out.add(`cookie ${of}\t${yes}`); else if (v.kind === ts.SyntaxKind.FalseKeyword) out.add(`cookie ${of}\t${no}`); } }
  const same = textOf(props.get("sameSite"))?.toLowerCase();
  if (same) out.add(`cookie ${of}\t${{ strict: "never sent from other sites", lax: "sent from other sites only by a link", none: "sent from other sites" }[same] ?? same}`);
}

// xs.sort((a, b) => b.price - a.price), sortBy(xs, "name"), .sort({ date: -1 }):
// what a list is put in order by, and which end comes first
function sorts(node, out) {
  const name = nameOf(node.expression), on = ts.isPropertyAccessExpression(node.expression), args = node.arguments;
  if (!/^(?:sort|toSorted|sortBy|orderBy)$/.test(name) || (/^(?:sort|toSorted)$/.test(name) && !on)) return;
  const put = (field, down) => out.add(`sort ${tableSaid(field)}\t${down ? "down" : "up"}`), unread = () => out.add("unsaid sort");
  // _.sortBy(xs, "name"), orderBy(xs, ["date"], ["desc"]), chain(xs).sortBy("name")
  if (name === "sortBy" || name === "orderBy") {
    const at = args.findIndex((arg) => { arg = bare(arg); return textOf(arg) || (ts.isArrayLiteralExpression(arg) && arg.elements.length && arg.elements.every(textOf)) || (ts.isArrowFunction(arg) && ts.isPropertyAccessExpression(bare(arg.body))); });
    // One of a database's own is its query's to say
    if (at < 0 || dataOf(node)) return unread();
    const all = (arg) => { arg = bare(arg); return !arg ? [] : ts.isArrayLiteralExpression(arg) ? arg.elements.map(textOf) : ts.isArrowFunction(arg) ? [nameOf(bare(arg.body))] : [textOf(arg)]; }, ways = name === "orderBy" ? all(args[at + 1]) : [];
    if (ways.some((way) => way === null)) return unread();
    const [field] = all(args[at]);
    return field ? put(field, /^desc/i.test(ways[0] ?? "")) : unread();
  }
  const by = bare(args[0]);
  if (!by) return;
  if (ts.isObjectLiteralExpression(by)) {
    if (dataOf(node)) return;
    for (const p of by.properties) { const way = ts.isPropertyAssignment(p) ? bare(p.initializer).getText().replace(/["']/g, "") : null; if (keyOf(p) && /^(?:-?1|asc(?:ending)?|desc(?:ending)?)$/i.test(way ?? "")) put(keyOf(p), /^(?:-1|desc)/i.test(way)); else unread(); }
    return;
  }
  if (!(ts.isArrowFunction(by) || ts.isFunctionExpression(by)) || by.parameters.length !== 2) return unread();
  const [one, two] = by.parameters.map((p) => p.name.getText()), locals = new Map(), found = [];
  // The field of one of the two that some code reads, by its own name
  const fieldOf = (n, of) => { let got = null; (function walk(m) { if (got) return; if (ts.isIdentifier(m) && locals.has(m.text) && !(ts.isPropertyAccessExpression(m.parent) && m.parent.name === m)) { walk(locals.get(m.text)); return; } if (ts.isPropertyAccessExpression(m)) { let root = m, path = []; while (ts.isPropertyAccessExpression(root)) { path.unshift(root.name.text); root = bare(root.expression); } if (ts.isIdentifier(root) && root.text === of) { got = ts.isCallExpression(m.parent) && m.parent.expression === m ? path.slice(0, -1).at(-1) : path.at(-1); return; } } ts.forEachChild(m, walk); })(n); return got; };
  // Up where the first of the two stands first
  const held = (x, y, flip = false) => { const [a, b, c, d] = [fieldOf(x, one), fieldOf(y, two), fieldOf(x, two), fieldOf(y, one)]; if (a && a === b && !c && !d) return found.push([a, flip]); if (c && c === d && !a && !b) return found.push([c, !flip]); return found.push(null); };
  (function read(n) {
    n = bare(n);
    if (!n) return found.push(null);
    if (ts.isBlock(n)) {
      const last = n.statements.at(-1), rest = n.statements.slice(0, -1);
      for (const s of rest) if (ts.isVariableStatement(s)) for (const d of s.declarationList.declarations) if (ts.isIdentifier(d.name) && d.initializer) locals.set(d.name.text, d.initializer);
      const tests = rest.filter((s) => !ts.isVariableStatement(s));
      // if (a.x < b.x) return -1; if (a.x > b.x) return 1; return 0
      if (tests.length) { const [first] = tests, then = ts.isIfStatement(first) ? (ts.isBlock(first.thenStatement) ? first.thenStatement.statements[0] : first.thenStatement) : null; if (tests.length > 2 || !then || !ts.isReturnStatement(then) || !then.expression) return found.push(null); return compared(first.expression, then.expression); }
      return last && ts.isReturnStatement(last) ? read(last.expression) : found.push(null);
    }
    // a.order - b.order || a.name.localeCompare(b.name): by the first before all
    if (ts.isBinaryExpression(n) && /^(?:\|\||\?\?)$/.test(n.operatorToken.getText())) return read(n.left);
    if (ts.isPrefixUnaryExpression(n) && n.operator === ts.SyntaxKind.MinusToken) { read(n.operand); const last = found.at(-1); if (last) last[1] = !last[1]; return; }
    if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.MinusToken) return held(n.left, n.right);
    if (ts.isConditionalExpression(n)) return compared(n.condition, n.whenTrue);
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && /^(?:localeCompare|diff|compare|compareTo)$/.test(n.expression.name.text)) return n.arguments.length > 1 && n.expression.name.text === "compare" ? held(n.arguments[0], n.arguments[1]) : held(n.expression.expression, n.arguments[0]);
    if (ts.isCallExpression(n) && /^compare(?:Asc|Desc)$/.test(nameOf(n.expression)) && n.arguments.length === 2) return held(n.arguments[0], n.arguments[1], nameOf(n.expression) === "compareDesc");
    found.push(null);
  })(by.body);
  function compared(test, then) {
    test = bare(test); const way = bare(then).getText().replace(/\s/g, ""), sign = ts.isBinaryExpression(test) ? test.operatorToken.getText() : "";
    if (!/^[<>]=?$/.test(sign) || !/^-?1$/.test(way)) return found.push(null);
    return held(test.left, test.right, sign.startsWith("<") !== (way === "-1"));
  }
  if (found.length === 1 && found[0]) put(...found[0]); else unread();
}
// { _page: page, _limit: 10 }, .skip(…).take(…), .range(from, to), useInfiniteQuery
const PAGED = "paged yes";
function paged(node, out) {
  if (ts.isObjectLiteralExpression(node)) { const keys = node.properties.map((p) => keyOf(p) ?? "").filter(Boolean); if (keys.some((k) => /^(?:_?page|page(?:Number|Index|Param)|skip|offset|cursor|pageToken)$/i.test(k)) && keys.some((k) => /^(?:_?limit|_?per_?page|page_?size|take|size)$/i.test(k)) && ts.isCallExpression(node.parent)) out.add(PAGED); return; }
  const name = nameOf(node.expression);
  if (/^use(?:Suspense)?InfiniteQuery$|^usePaginatedQuery$|^useSWRInfinite$/.test(name)) out.add(PAGED);
  else if (ts.isPropertyAccessExpression(node.expression) && !(ts.isPropertyAccessExpression(node.parent) && ts.isCallExpression(node.parent.parent))) { const all = chainOf(node).filter((c) => c.args).map((c) => c.name); if ((all.includes("skip") || all.includes("offset")) && (all.includes("limit") || all.includes("take"))) out.add(PAGED); else if (all.includes("range") && all.includes("from") && all.includes("select")) out.add(PAGED); }
}
// updateTicket(id, { status: "closed" }): a value it always sends, told only
// where the same call sent another
function gives(node, out) {
  const name = nameOf(node.expression);
  if (!/^(?:update|mutate|save|submit|post|put|patch|edit|change|send|create|add)/i.test(name) || dataOf(node)) return;
  for (const arg of node.arguments) { const of = bare(arg); if (of && ts.isObjectLiteralExpression(of)) for (const p of of.properties) { const value = ts.isPropertyAssignment(p) ? textOf(p.initializer) : null; if (value && keyOf(p) && /^[\w -]{2,30}$/.test(value) && !/^(?:method|class|className|variant|title|description|message|label|name|id|key|url|path|type)$/i.test(keyOf(p))) out.add(`gives ${name}.${tableSaid(keyOf(p))}\t${value}`); } }
}

// useMutation(api.documents.create), trpc.folders.update.useMutation(): what
// the app's own server is asked to do, by the name it has there
// z.object({ amount: z.number() }), yup.object(…): what is checked of what is
// given. A schema written elsewhere may check any of it
function checks(node, out) {
  if (ts.isIdentifier(node)) { if (/[a-z]Schema$|^schema$/.test(node.text) && ts.isImportSpecifier(node.parent) && !node.parent.isTypeOnly && !node.parent.parent.parent.isTypeOnly) out.add("unsaid checks"); return; }
  if (!/^(?:strict|loose)?[oO]bject$/.test(nameOf(node.expression)) || !ts.isPropertyAccessExpression(node.expression) || !/^(?:z|zod|yup|Yup|v|t)$/.test(node.expression.expression.getText())) return;
  for (let up = node.parent; up; up = up.parent) { if (ts.isCallExpression(up) && /^(?:object|output|returns|array)$/.test(nameOf(up.expression))) return; if (ts.isPropertyAssignment(up) && /^output(?:Schema)?$/.test(keyOf(up) ?? "")) return; if (ts.isVariableDeclaration(up) && /(?:Output|Response|Result)(?:Schema)?$/.test(up.name.getText())) return; }
  // The shape an AI model is asked for or to answer in
  if (AI_FROM.test(node.getSourceFile().text)) { out.add("unsaid checks"); return; }
  const given = bare(node.arguments[0]);
  if (given && ts.isObjectLiteralExpression(given)) for (const p of given.properties) if (keyOf(p)) out.add(`checks ${tableSaid(keyOf(p))}`); else out.add("unsaid checks");
}
const TAKES_ONE = /^(?:create|update|delete|remove|add|archive|restore|save|send|publish|unpublish|invite|cancel|edit|rename|duplicate|move|reorder|submit|approve|reject|join|leave|follow|unfollow|like|unlike)$/;
function mutates(node, chain) {
  const last = chain.at(-1), given = bare(last.args?.[0]), from = last.name !== "useMutation" ? null : chain.length > 2 ? chain.slice(1, -1) : given ? chainOf(given).filter((c) => c.name !== "mutationOptions").slice(1) : null;
  if (!from || !from.length || from.some((c) => !c.name) || (chain.length < 3 && !/^(?:api|trpc|internal)$/.test(chainOf(given)[0].name ?? ""))) return null;
  const [router, verb] = [from.at(-2)?.name, from.at(-1).name], words = tableSaid(verb);
  return / /.test(words) ? words : router && TAKES_ONE.test(verb) ? `${words} ${tableSaid(router)}` : `run “${from.map((c) => tableSaid(c.name)).join(", ")}” on the server`;
}
// const X_URL = "https://x.com/me", at the top of the file or of the part it is in
function writtenAt(node) {
  for (let up = node.parent; up; up = up.parent) if (ts.isBlock(up)) for (const s of up.statements) if (ts.isVariableStatement(s) && s.declarationList.flags & ts.NodeFlags.Const) for (const d of s.declarationList.declarations) if (ts.isIdentifier(d.name) && d.name.text === node.text) return d.initializer && (textOf(d.initializer) || ts.isConditionalExpression(bare(d.initializer))) ? d.initializer : null;
  for (const s of node.getSourceFile().statements) if (ts.isVariableStatement(s) && s.declarationList.flags & ts.NodeFlags.Const) for (const d of s.declarationList.declarations) if (ts.isIdentifier(d.name) && d.name.text === node.text && d.initializer && textOf(d.initializer)) return d.initializer;
  return null;
}
// href="/stats", and { label: "Stats", href: "/stats" } of a menu
function linked(node, out) {
  const put = (value) => { value = bare(value); if (value && ts.isIdentifier(value)) value = bare(writtenAt(value) ?? value);
    // href={user ? "/projects" : "/login"}: both of them
    if (value && ts.isConditionalExpression(value)) { put(value.whenTrue); put(value.whenFalse); return; }
    const text = textOf(value), to = /^\/(?!\/)[\w\-/]{2,}$/.test(text ?? "") && !/\.\w{2,4}$/.test(text) ? text : hostIn(value); if (to) out.add(`link ${to}`); };
  if (ts.isJsxAttribute(node) && /^(?:href|to)$/.test(node.name.getText()) && node.initializer && !/^(?:link|Navigate|Redirect)$/.test(node.parent.parent.tagName.getText())) put(ts.isJsxExpression(node.initializer) ? node.initializer.expression : node.initializer);
  if (ts.isObjectLiteralExpression(node)) { const at = (re) => node.properties.find((p) => ts.isPropertyAssignment(p) && re.test(keyOf(p) ?? "")); if (at(/^(?:label|title|name|text)$/) && at(/^(?:href|to|url)$/)) put(at(/^(?:href|to|url)$/).initializer); }
  // <fetcher.Form method="post" action="/api/elements">
  if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && /(?:^|\.)[Ff]orm$/.test(node.tagName.getText())) {
    const of = (name) => { const p = node.attributes.properties.find((x) => ts.isJsxAttribute(x) && x.name.getText() === name)?.initializer; return p ? textOf(ts.isJsxExpression(p) ? p.expression : p) : null; }, to = of("action");
    if (/^(?:post|put|patch|delete)$/i.test(of("method") ?? "") && /^\/(?!\/)[\w\-/]+$/.test(to ?? "")) out.add(`call ${/^delete$/i.test(of("method")) ? "delete through" : "send to"} ${to}`);
  }
}

// The words that only say a status over again
const SAME = { 400: /^bad request$/i, 401: /^(?:unauthori[sz]ed|unauthenticated)$/i, 403: /^forbidden$/i, 404: /^not found$/i, 405: /^method not allowed$/i, 500: /^(?:internal(?: server)? error)$/i };
// "kind value" of everything some code spells out. skip: nodes left out
const read = new WeakMap();
export function factsIn(root, skip = null, out = new Set()) {
  // Asked of the same code by its line, its part and all that reaches it
  let had = read.get(root);
  if (!had || had.skip !== skip) read.set(root, had = { skip, facts: allIn(root, skip, new Set()) });
  for (const f of had.facts) out.add(f);
  // "Not found", beside its own answer of 404
  for (const [code, words] of Object.entries(SAME)) if (out.has(`answer ${code}`)) for (const f of [...out]) if (f.startsWith("stop ") && words.test(f.slice(5))) out.delete(f);
  return out;
}
// try { throw new Error("patch failed") } catch { toast("…") }: words nobody
// meets, where the catch does nothing with what it caught but log it
function caughtHere(node) {
  for (let at = node, up = node.parent; up && !ts.isFunctionLike(up); at = up, up = up.parent) {
    if (!ts.isTryStatement(up) || up.tryBlock !== at || !up.catchClause) continue;
    const { variableDeclaration: caught, block } = up.catchClause, name = caught?.name;
    let kept = Boolean(name && !ts.isIdentifier(name));
    (function walk(n) {
      if (kept || (ts.isCallExpression(n) && /^(?:console|log|logger|Sentry)\b/.test(n.expression.getText()))) return;
      if (ts.isThrowStatement(n) || (name && ts.isIdentifier(n) && n.text === name.text && !(ts.isPropertyAccessExpression(n.parent) && n.parent.name === n))) kept = true; else ts.forEachChild(n, walk);
    })(block);
    return !kept;
  }
  return false;
}
function allIn(root, skip, out) {
  const said = (node) => { const words = textOf(node)?.trim(); if (words && node && caughtHere(node)) out.add(`unsaid stop ${words}`); else if (words && REFUSES.test(words)) out.add(`stop ${words.replace(/[.!]$/, "")}`); else if (words && words.length <= 80 && / /.test(words)) out.add(`stop ${words}`); else if (node && !words) out.add("unsaid stop"); };
  (function walk(node) {
    if (skip?.has(node)) return;
    if (ts.isTaggedTemplateExpression(node)) { const text = sqlIn(node); if (text) out.add(`${text.verb} ${tableSaid(text.table)}`).add(`unsaid more ${tableSaid(text.table)}`).add(`unsaid query ${text.verb}|${tableSaid(text.table)}`); }
    if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
      const name = nameOf(node.expression), args = node.arguments ?? [], add = (code) => { if (code) out.add(`answer ${code}`); };
      const statusIn = (arg) => { arg = bare(arg); if (arg && ts.isObjectLiteralExpression(arg)) for (const p of arg.properties) if (ts.isPropertyAssignment(p) && /^status(?:Code)?$/.test(keyOf(p) ?? "")) add(codeOf(p.initializer)); };
      if (REPLY.test(name)) { statusIn(args[1]); add(codeOf(args[1])); }
      // return sendError(event, 401, "No user"): a refusal by a helper of its own
      if (/error|fail|reject|deny|refuse|abort/i.test(name) && !FAILS.test(name) && ts.isIdentifier(node.expression) && args.length > 1) for (const arg of args) add(codeOf(arg));
      if (FAILS.test(name) && ts.isIdentifier(node.expression)) { statusIn(args[0]); add(codeOf(args[0])); }
      if (/^(?:status|sendStatus|code)$/.test(name) && ts.isPropertyAccessExpression(node.expression) && args.length === 1) add(codeOf(args[0]));
      if (ts.isCallExpression(node)) {
        const chain = chainOf(node), asks = ASKS.test(chain[0].name ?? "") ? chain.map((c) => c.args?.[0]).find(Boolean) : null, host = asks && hostIn(asks);
        if (host) out.add(`ask ${host}`);
        const data = !(ts.isPropertyAccessExpression(node.parent) && ts.isCallExpression(node.parent.parent)) ? dataOf(node) : null;
        if (data) { out.add(`${data.verb} ${tableSaid(data.table)}`); const asks = queryIn(node, data); out.add(asks);
          // What one of several things lets in may be what another asks for alone
          if (/^query read\|/.test(asks ?? "") && asks.includes("|by one of several things")) out.add(`unsaid more ${tableSaid(data.table)}`); }
        // What it adds or changes, it may read back: insert(…).returning()
        if (data && data.verb !== "read" && chain.some((c) => /^(?:returning|select)$/.test(c.name ?? ""))) out.add(`unsaid read ${tableSaid(data.table)}`);
        const text = sqlIn(node);
        if (text) out.add(`${text.verb} ${tableSaid(text.table)}`).add(`unsaid more ${tableSaid(text.table)}`).add(`unsaid query ${text.verb}|${tableSaid(text.table)}`);
        // from("tasks").select("title, list:lists!inner(name)"): lists are read too
        if (data?.how === "supabase") for (const c of data.rest) if (c.name === "select") for (const m of (textOf(c.args?.[0]) ?? "").matchAll(/([a-z_]\w*)(?:!\w+)*\s*\(/gi)) if (!/^(?:count|sum|avg|min|max)$/.test(m[1])) out.add(`unsaid read ${tableSaid(m[1])}`);
        clientDoes(node, chain, out);
        const asked = mutates(node, chain);
        if (asked) out.add(`does ${asked}`);
        const way = chain.map((c) => c.name ?? "").join("."), does = DOES.filter(([re, , from]) => re.test(way) && (!from || from.test(node.getSourceFile().text)));
        for (const one of does) out.add(`does ${one[1]}`);
        if (/^(?:permanentR|r)edirect$/.test(name)) {
          // Without what it carries along: ?redirect=… is told by its rule
          const to = bare(args[0]), at = to && ts.isNewExpression(to) && nameOf(to.expression) === "URL" ? bare(to.arguments?.[0]) : to, path = at && ts.isTemplateExpression(at) ? (at.head.text.includes("?") ? at.head.text : null) : textOf(at);
          if (path?.startsWith("/")) out.add(`send ${path.replace(/[?#].*$/, "") || "/"}`);
        }
      }
    }
    needsOf(node, out);
    linked(node, out);
    controlsIn(node, out);
    if (ts.isIdentifier(node) || ts.isCallExpression(node)) checks(node, out);
    if (ts.isExpressionStatement(node)) asksAlone(node, out);
    if (ts.isBinaryExpression(node)) worksOut(node, out);
    if (ts.isObjectLiteralExpression(node) || ts.isCallExpression(node)) paged(node, out);
    if (ts.isCallExpression(node)) { narrows(node, out); picks(node, out); sorts(node, out); gives(node, out); cookieIn(node, out); for (const f of savedDoc(node)) out.add(f); }
    // Resend({ from }), one of the ways to sign in: it sends the link itself
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && /^(?:Resend|Email|EmailProvider|Nodemailer|Sendgrid|Postmark|Mailgun)$/.test(node.expression.text) && /from\s+["'](?:next-auth|@auth)\//.test(node.getSourceFile().text)) out.add("does send an email");
    // Read by the package itself
    if (ts.isImportDeclaration(node) && /^@supabase\/auth-helpers-/.test(node.moduleSpecifier.text)) for (const key of ["URL", "ANON_KEY"]) out.add(`unsaid env NEXT_PUBLIC_SUPABASE_${key}`);
    // tls: { rejectUnauthorized: false }
    if (ts.isPropertyAssignment(node) && keyOf(node) === "rejectUnauthorized" && node.initializer.kind === ts.SyntaxKind.FalseKeyword) out.add("does trust any certificate");
    // new ChatOpenAI({ modelName: "gpt-4o" }): which model answers
    if (ts.isPropertyAssignment(node) && /^(?:model|modelName|modelId|model_name)$/.test(keyOf(node) ?? "") && AI_FROM.test(node.getSourceFile().text)) { const of = textOf(node.initializer); if (of && /^[\w./:@-]{3,60}$/.test(of)) out.add(`model ${of}`); else if (!of) out.add("unsaid model"); }
    // formData.get("priceId"), const { name } = await req.json()
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === "get" && /^(?:formData|data|form)$|(?:^|\.)searchParams$/.test(node.expression.expression.getText()) && textOf(node.arguments[0]) && /formdata|searchparams/i.test(node.getSourceFile().text)) out.add(`takes ${tableSaid(textOf(node.arguments[0]))}`);
    if (ts.isVariableDeclaration(node) && node.initializer && /^(?:await\s+)?\w*req(?:uest)?\.(?:json\(\)|body)$|^JSON\.parse\(\w*(?:req|event)\w*\.body\)$/.test(node.initializer.getText())) {
      if (ts.isObjectBindingPattern(node.name)) { let within = node.parent; while (within.parent && !ts.isFunctionLike(within)) within = within.parent; const text = within.getText(); for (const e of node.name.elements) { const name = ts.isIdentifier(e.name) ? e.name.text : null; if (e.dotDotDotToken) out.add("unsaid takes"); else if (name && text.split(new RegExp(`(?<![\\w$])${name.replace(/\$/g, "\\$")}(?![\\w$])`)).length > 2) out.add(`takes ${tableSaid(e.propertyName?.getText() ?? name)}`); } }
      else out.add("unsaid takes");
    }
    // e.key === "Escape"; a dialog of a package answers it by itself
    if (ts.isBinaryExpression(node) && /^={2,3}$/.test(node.operatorToken.getText()) && /\.(?:key|code)$/.test(node.left.getText()) && textOf(node.right) === "Escape") out.add("does act on the Escape key");
    // useKeyPress("Escape", close)
    else if (ts.isStringLiteral(node) && /^esc(?:ape)?$/i.test(node.text)) out.add(ts.isCallExpression(node.parent) && /key|shortcut/i.test(nameOf(node.parent.expression)) ? "does act on the Escape key" : "unsaid does act on the Escape key");
    else if (ts.isIdentifier(node) && /^(?:Dialog|AlertDialog|Modal|Sheet|Drawer|Popover|DropdownMenu|Combobox|Select|Command)$/.test(node.text)) out.add("unsaid does act on the Escape key");
    // if (user && canChangeEmail) await …: what it goes on only for
    if (ts.isIfStatement(node) || ts.isConditionalExpression(node)) gatedBy(node, out);
    // case "DELETE": and req.method === "DELETE", of a handler for them all
    const method = ts.isCaseClause(node) && /\bmethod$/.test(node.parent.parent.expression.getText()) ? textOf(node.expression) : ts.isBinaryExpression(node) && /^={2,3}$/.test(node.operatorToken.getText()) && /\breq(?:uest)?\.method$/.test(node.left.getText()) ? textOf(node.right) : null;
    if (/^(?:GET|POST|PUT|PATCH|DELETE)$/.test(method ?? "")) out.add(`method ${method}`);
    // <input type="file" accept="image/*">, <input name="portion">
    if ((ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) && /^(?:input|select|textarea|Input|Select|Textarea|TextArea)$/.test(node.tagName.getText())) {
      const has = (key) => { const p = node.attributes.properties.find((x) => ts.isJsxAttribute(x) && x.name.getText() === key)?.initializer; return p ? textOf(ts.isJsxExpression(p) ? p.expression : p) : null; }, takes = has("accept");
      if (has("type") === "file") out.add(`does take ${/^image\//.test(takes ?? "") ? "a picture" : /^video\//.test(takes ?? "") ? "a video" : "a file"}`);
      else if (/^[a-z][\w-]*$/i.test(has("name") ?? "")) out.add(`field ${tableSaid(has("name"))}`);
      // name={`phone-${i}`}: as many of them as there are
      else { const many = /^\s*name=\{`([a-z]\w*)[-_.[]*\$\{/im.exec(node.attributes.getText()); if (many) out.add(`unsaid field ${tableSaid(many[1])}`); }
    } else if (ts.isJsxAttribute(node) && node.name.getText() === "name" && node.initializer) {
      // A field of the app's own making: the same one, drawn by a part
      const of = textOf(ts.isJsxExpression(node.initializer) ? node.initializer.expression : node.initializer);
      if (of) out.add(`unsaid field ${tableSaid(of)}`);
    }
    // Asked through a package this doesn't know the calls of
    if (ts.isImportDeclaration(node) || (ts.isCallExpression(node) && /^(?:invoke|call|run|stream|generate|predict|complete|createCompletion|createChatCompletion)$/.test(nameOf(node.expression)))) { if (/from\s+["'](?:@?langchain|openai|replicate|cohere|@huggingface|@google\/|@anthropic-ai)/.test(node.getSourceFile().text)) out.add("unsaid does ask an AI model"); }
    // "Cache-Control": "private, no-store", and .set("Cache-Control", …)
    const header = ts.isPropertyAssignment(node) ? [keyOf(node), textOf(node.initializer)] : ts.isCallExpression(node) && /^(?:set|setHeader|append|header)$/.test(nameOf(node.expression)) ? [textOf(node.arguments[0]), textOf(node.arguments[1])] : null;
    // { key: "X-Frame-Options", value: "DENY" }, of an app's settings
    if (ts.isObjectLiteralExpression(node) && node.properties.length === 2) { const [key, value] = ["key", "value"].map((name) => textOf(node.properties.find((p) => ts.isPropertyAssignment(p) && keyOf(p) === name)?.initializer)); if (key && /^(?:x-|strict-transport|referrer-|permissions-|content-security|cache-control|access-control)/i.test(key)) out.add(value && value.length <= 60 ? `header ${key}\t${value}` : `header ${key}\t`); }
    if (header?.[0] && header[1] && /^(?:cache-control|access-control-allow-origin|content-security-policy|x-frame-options|content-disposition|x-robots-tag)$/i.test(header[0]) && header[1].length <= 60) out.add(`header ${header[0]}\t${header[1]}`);
    // process.env.X, import.meta.env.X
    if (ts.isPropertyAccessExpression(node) && /^[A-Z][A-Z\d_]{2,}$/.test(node.name.text) && /^(?:process\.env|import\.meta\.env|env)$/.test(node.expression.getText()) && node.name.text !== "NODE_ENV") out.add(`env ${node.name.text}`);
    // case "invoice.paid": and event.type === "invoice.paid", what a webhook acts on
    const event = ts.isCaseClause(node) ? (/\b(?:type|event|eventType)$/.test(node.parent.parent.expression.getText()) ? textOf(node.expression) : null) : ts.isBinaryExpression(node) && /^={2,3}$/.test(node.operatorToken.getText()) && /\b(?:event|evt)\w*\.type$/.test(node.left.getText()) ? textOf(node.right) : null;
    if (event && /^[a-z_]+(?:\.[a-z_]+)+$/.test(event)) out.add(`hear ${event}`);
    // throw new Error("Upgrade to add more"), and an action's { error: "…" }
    const stops = ts.isThrowStatement(node) ? bare(node.expression) : null;
    // throw new Response("Invalid token", { status: 403 })
    if (stops && ts.isNewExpression(stops) && nameOf(stops.expression) === "Response") { const words = textOf(stops.arguments?.[0])?.trim(); if (words && / /.test(words) && words.length <= 80) out.add(`stop ${words.replace(/[.!]$/, "")}`); }
    else if (stops && ts.isNewExpression(stops) && nameOf(stops.expression) === "TRPCError") {
      const of = bare(stops.arguments?.[0]), code = of && ts.isObjectLiteralExpression(of) ? of.properties.find((p) => ts.isPropertyAssignment(p) && keyOf(p) === "code") : null, answer = code && TRPC[textOf(code.initializer) ?? ""];
      if (answer) out.add(`answer ${answer}`);
    } else if (stops && ts.isNewExpression(stops) && /(?:Error|Exception)$/.test(nameOf(stops.expression))) {
      // new ApiError(403, "Members only"): its status, and its words
      const [first, second] = stops.arguments ?? [], status = codeOf(first);
      if (status) out.add(`answer ${status}`);
      if (!(status && REFUSES.test(textOf(second)?.trim() ?? ""))) said(status || ts.isNumericLiteral(bare(first) ?? node) ? second : first);
    }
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
    if (ts.isStringLiteralLike(node) || ts.isNumericLiteral(node) || ts.isTemplateHead(node)) { if (ts.isTemplateHead(node)) out.add(`${node.text}…`); if (!(ts.isCallExpression(node.parent) && /^(?:from|revalidateTag|updateTag|cacheTag|unstable_cacheTag)$/.test(nameOf(node.parent.expression)))) out.add(node.text.trim()); }
    ts.forEachChild(node, walk);
  })(root);
  return out;
}
export function stillWritten(fact, written) {
  const at = fact.indexOf(" "), kind = fact.slice(0, at), what = fact.slice(at + 1);
  if (kind === "link") return [...written].some((text) => text === what || text.includes(`//${what}`) || (what.startsWith("/") && text.startsWith(`${what}?`)));
  if (kind === "answer" || kind === "stop" || kind === "send" || kind === "hear") return written.has(what) || (kind === "stop" && [...written].some((text) => text.length > 12 && text.endsWith("…") && what.startsWith(text.slice(0, -1))));
  if (["does", "open", "guard", "look", "query", "need", "call", "keep", "check", "bar", "header", "env", "math", "filter", "search", "cookie", "method", "field", "apart", "model", "takes", "gate", "pick", "press", "fill", "cut", "leads", "with", "sort", "gives", "paged", "checks"].includes(kind)) return false;
  return [...written].some((text) => (kind === "ask" ? text.toLowerCase().includes(what) : tableSaid(text) === what));
}

// ---- In words ----
const and = (list) => (list.length < 2 ? list.join("") : `${list.slice(0, -1).join(", ")} and ${list.at(-1)}`);
// What a person may lose by comes first
const VERBS = [["answer", "answer"], ["stop", "stop with"], ["send", "send people to"], ["open", "let anyone open"], ["guard", "ask first at"], ["look", "look out for"], ["does", ""], ["call", ""], ["keep", "remember in this browser"], ["hear", "act on"], ["delete", "delete from"], ["change", "change"], ["save", "save to"], ["add", "add to"], ["ask", "contact"], ["read", "read"], ["pick", "pick out"]];
const pickSaid = (of) => { const [what, ...terms] = of.split("\t"); return `${what} where ${and(terms.length > 3 ? [...terms.slice(0, 2), `${terms.length - 2} more things are so`] : terms)}`; };
// Where a press ends (src/change-clicks.mjs): "go to /lists/…", "open the
// login modal", in the words of the rest otherwise
function endsSaid(facts) {
  const own = [], rest = [];
  for (const f of facts) { const at = f.indexOf(" "), [kind, what] = [f.slice(0, at), f.slice(at + 1)]; if (kind === "sure") own.unshift("ask to be sure first"); else if (kind === "go") own.push(`go to ${what === "/" ? "the first page" : what}`); else if (kind === "shows") own.push(`open the ${what}`); else if (kind === "offers") own.push(`offer “${what}” after it`); else rest.push(f); }
  const words = clause(rest, "changed"), all = [...(words ? [words] : []), ...own];
  return and(all.slice(0, 3));
}
// The control something is led to by, as a line has it and as what sets it off:
// null of one with no name, which may be any on a part that has more
export function ledBy(of) {
  const own = { it: "pressing it", form: "sending its form", opening: "opening it" }[of], name = `“${of.slice(of.indexOf(" ") + 1)}”`;
  return own ? { said: own, when: of === "it" ? null : own } : { said: name, when: `${of.startsWith("field ") ? "filling in" : "pressing"} ${name}` };
}
const MOST = 2, MOST_SAID = 3;
function clause(facts, state) {
  const said = [];
  for (const [kind, words] of VERBS) {
    const of = facts.filter((f) => f.startsWith(`${kind} `)).map((f) => f.slice(kind.length + 1));
    if (of.length) said.push([words, and((of.length > 3 ? [...of.slice(0, 2), `${of.length - 2} more`] : of).map((v) => (kind !== "answer" && state === "new" && ownAlone(facts, kind, v) ? `${v} (their own)` : kind === "answer" && ANSWERS[v] ? `“${ANSWERS[v]}” (${v})` : ["stop", "hear", "keep"].includes(kind) ? `“${v}”` : kind === "pick" ? pickSaid(v) : v)))]);
  }
  // "add to and read projects", of one table
  const [a, b] = said;
  return b && a[1] === b[1] ? `${a[0]} and ${b[0]} ${a[1]}` : and(said.slice(0, MOST).map((of) => of.join(" ").trim()));
}
// "can now answer “sign in first” (401), can no longer delete from projects"
export function factsSaid({ state, gains = [], losses = [] }) {
  // Of something new, what it does: that it can refuse is no news
  const does = gains.some((f) => /^(?:leads|with) /.test(f)), unpicked = (facts) => facts.filter((f) => !f.startsWith("pick ") && !(does && f.startsWith("read "))), more = clause(state === "new" ? gains.filter((f) => !/^(?:answer|stop) /.test(f)) : unpicked(gains), state), less = clause(unpicked(losses), state);
  const needs = (facts) => { const told = facts.filter((f) => f.startsWith("stop ")).join(" ").toLowerCase(), of = facts.filter((f) => f.startsWith("need ") && !told.includes(f.slice(5))).map((f) => `“${f.slice(5)}”`); return of.length ? and(of.length > 3 ? [...of.slice(0, 2), `${of.length - 2} more`] : of) : null; }, [needed, dropped] = state === "changed" ? [needs(gains), needs(losses)] : [];
  // How what it reads and saves is another comes after what it can do at all
  const other = state === "changed" ? queriesSaid(gains, losses) : [], only = (kind) => [gains, losses].map((facts) => facts.filter((f) => f.startsWith(`${kind} `)).map((f) => `“${f.slice(kind.length + 1)}”`)), [asks, asked] = only("check"), [bars, barred] = only("bar");
  let lately = null;
  if (state === "changed") {
    if (barred.length) other.unshift(`no longer stops when ${and(barred)}`);
    if (bars.length) other.unshift(`now stops when ${and(bars)}`);
    if (asks.length || asked.length) other.unshift(asks.length && asked.length ? `now asks ${and(asks)} first, not ${and(asked)}` : asks.length ? `now asks ${and(asks)} first` : `no longer asks ${and(asked)} first`);
    // What it works out, narrows by, takes and sets
    const [math, sums] = only("math"), [filters, unfiltered] = only("filter"), [finds, unfound] = only("search"), [takes, took] = only("method"), [fields, lost] = only("field");
    if (math.length) other.push(`now works out ${and(math)}${sums.length ? `, not ${and(sums)}` : ""}`); else if (sums.length) other.push(`no longer works out ${and(sums)}`);
    if (filters.length) other.push(`can now be narrowed by ${and(filters)}`); if (unfiltered.length) other.push(`can no longer be narrowed by ${and(unfiltered)}`);
    // The same list, by other things than before
    const lists = [gains, losses].map((facts) => new Map(facts.filter((f) => f.startsWith("pick ")).map((f) => [f.slice(5).split("\t")[0], f.slice(5)])));
    for (const [what, of] of lists[0]) { const had = lists[1].get(what); other.push(`now picks out ${pickSaid(of)}${had ? `, not where ${pickSaid(had).slice(what.length + 7)}` : ""}`); }
    for (const [what, of] of lists[1]) if (!lists[0].has(what)) other.push(`no longer picks out ${pickSaid(of)}`);
    if (finds.length) other.push(`can now be searched by ${and(finds)}`); if (unfound.length) other.push(`can no longer be searched by ${and(unfound)}`);
    const plain = (list) => and(list.map((f) => f.slice(1, -1))), few = (list) => and(list.length > 4 ? [...list.slice(0, 3), `${list.length - 3} more`] : list);
    const [given] = only("takes"), [models, model] = only("model"), bareOf = (kind) => [gains, losses].map((facts) => facts.filter((f) => f.startsWith(`${kind} `)).map((f) => f.slice(kind.length + 1))), [gates, open] = bareOf("gate");
    if (models.length) other.unshift(`now uses the model ${and(models)}${model.length ? `, not ${and(model)}` : ""}`);
    // Said where nothing says what becomes of it
    lately = given.length ? `now takes ${few(given)}` : null;
    // Where it does what it did, and only for some now
    if (!more && !less && gates.length) other.push(`does part of it only when ${and(gates)}${open.length ? `, not when ${and(open)}` : ""}`); else if (!more && !less && open.length) other.push(`does part of it whether or not ${and(open)}`);
    const [order, had0] = bareOf("sort").map((all) => and((all.length > 3 ? all.slice(0, 3) : all).map(sortSaid)));
    if (order) other.push(`now sorts by ${order}${had0 ? `, not by ${had0}` : ""}`); else if (had0) other.push(`no longer sorts by ${had0}`);
    const gave = new Map(bareOf("gives")[1].map((f) => f.split("\t")));
    for (const f of bareOf("gives")[0]) { const [of, value] = f.split("\t"), key = of.slice(of.indexOf(".") + 1); if (gave.has(of)) other.unshift(`now sends “${key}” as “${value}”, not “${gave.get(of)}”`); }
    const [checked, loose] = only("checks");
    if (checked.length) other.unshift(`now checks ${few(checked)} before it goes on`); else if (loose.length) other.unshift(`no longer checks ${few(loose)}`);
    const [pages, whole] = bareOf("paged");
    if (pages.length) other.push("now loads a page at a time"); else if (whole.length) other.push("no longer loads a page at a time");
    if (takes.length) other.push(`now takes ${plain(takes)} requests`); if (took.length) other.push(`no longer takes ${plain(took)} requests`);
    const [leads, led] = [gains, losses].map((facts) => facts.filter((f) => f.startsWith("link ")).map((f) => f.slice(5)).sort());
    if (leads.length) other.push(`now links to ${few(leads)}`); if (led.length) other.push(`no longer links to ${few(led)}`);
    const [firsts, cuts] = bareOf("cut").map((all) => new Map(all.map((f) => f.split("\t"))));
    for (const [what, most] of firsts) other.push(`now takes only the first ${most} of its ${what}${cuts.has(what) ? `, not ${cuts.get(what)}` : ""}`);
    for (const [what, most] of cuts) if (!firsts.has(what)) other.push(`no longer takes only the first ${most} of its ${what}`);
    if (fields.length) other.push(`now also sends ${few(fields)}`); if (lost.length) other.push(`no longer sends ${few(lost)}`);
    const jar = (facts) => { const by = new Map(); for (const f of facts) if (f.startsWith("cookie ")) { const [name, how] = f.slice(7).split("\t"); by.set(name, [...by.get(name) ?? [], how]); } return by; };
    for (const [name, how] of jar(gains)) other.push(`the cookie ${name} is now ${and(how)}`);
    for (const [name, how] of jar(losses)) if (!jar(gains).has(name)) other.push(`the cookie ${name} is no longer ${and(how)}`);
    const [heads, had] = ["header"].flatMap((k) => [gains, losses].map((facts) => facts.filter((f) => f.startsWith(`${k} `)).map((f) => f.slice(k.length + 1).split("\t"))));
    for (const [name, value] of heads) other.push(`now answers with ${name}${value ? ` “${value}”` : ""}${had.some(([n]) => n === name) ? `, not “${had.find(([n]) => n === name)[1]}”` : ""}`);
    for (const [name] of had) if (!heads.some(([n]) => n === name)) other.push(`no longer answers with ${name}`);
  }
  // What pressing, sending or filling in one of its controls leads to
  if (state === "changed") {
    const led = (facts) => { const by = new Map(); for (const f of facts) if (f.startsWith("leads ")) { const [of, end] = f.slice(6).split("\t"); by.set(of, [...by.get(of) ?? [], end]); } return by; }, [to, from] = [led(gains), led(losses)];
    const same = new Map();
    for (const of of new Set([...to.keys(), ...from.keys()])) { const [x, y] = [to, from].map((by) => (by.has(of) ? endsSaid(by.get(of)) : "")), way = [x && `can now ${x}`, y && `can no longer ${y}`].filter(Boolean).join(" and "); same.set(way, [...same.get(way) ?? [], of]); }
    const ways = [...same].map(([way, of]) => `${and((of.length > 3 ? of.slice(0, 2) : of).map((one) => ledBy(one).said).concat(of.length > 3 ? [`${of.length - 2} more`] : []))} ${way}`);
    other.unshift(...ways);
  }
  // What is new to press or fill in, with what it is for
  const uses = new Map(), told = new Set();
  for (const f of gains) if (f.startsWith("with ")) { const [of, end] = f.slice(5).split("\t"); uses.set(of, [...uses.get(of) ?? [], end]); }
  const whys = new Map(), fresh = [];
  for (const [of, ends] of uses) { const why = endsSaid(ends); if (!why) continue; const kind = of.slice(0, of.indexOf(" ")), key = `${kind}\t${why}`; whys.set(key, [...whys.get(key) ?? [], of.slice(kind.length + 1)]); told.add(`${kind} ${of.slice(kind.length + 1).toLowerCase()}`); }
  for (const [key, names] of whys) { const [kind, why] = key.split("\t"), all = names.map((n) => `“${n}”`); fresh.push(`${state === "new" ? "has" : "now has"} the ${kind}${all.length > 1 ? "s" : ""} ${and(all.length > 4 ? [...all.slice(0, 3), `${all.length - 3} more`] : all)}, to ${why}`); }
  other.unshift(...fresh);
  const plainly = (f) => !told.has(`${f.startsWith("press ") ? "button" : "field"} ${f.slice(f.indexOf(" ") + 1).split("\t")[0].toLowerCase()}`);
  // What is newly there to press and fill in, and what went
  const onIt = (facts, kind) => { const all = [...new Set(facts.filter((f) => f.startsWith(`${kind} `)).map((f) => `“${f.slice(kind.length + 1).split("\t")[0]}”`))]; return all.length ? `${kind === "press" ? "button" : "field"}${all.length > 1 ? "s" : ""} ${and(all.length > 4 ? [...all.slice(0, 3), `${all.length - 3} more`] : all)}` : null; };
  // As many as went have come: they may be the same ones, in other words
  const many = (facts, kind) => facts.filter((f) => f.startsWith(`${kind} `)).length, kinds = ["press", "fill"].filter((kind) => state === "new" || many(gains, kind) !== many(losses, kind));
  const [came, went] = [gains.filter(plainly), losses].map((facts) => kinds.map((kind) => onIt(facts, kind)).filter(Boolean));
  if (came.length) other.push(state === "new" ? `has the ${and(came)}` : `now has the ${and(came)}`);
  if (went.length && state === "changed") other.push(`no longer has the ${and(went)}`);
  // A check that had let everyone in: what it leaves open is no news, but
  // that it now asks everywhere else is
  const apart = gains.filter((f) => f.startsWith("apart ")).map((f) => f.slice(6));
  const out = state === "new" ? gains.filter((f) => f.startsWith("link ")).map((f) => f.slice(5)) : [];
  if (out.length) other.push(`links to ${and(out.length > 3 ? [...out.slice(0, 2), `${out.length - 2} more`] : out)}`);
  if (apart.length) other.unshift(`${state === "new" ? "asks" : "now asks"} people to sign in first${apart.some(Boolean) ? ", except at " : ""}${and(apart.length > 4 ? [...apart.slice(0, 3), `${apart.length - 3} more`] : apart)}`);
  // A setting it reads is said where nothing says more of it
  const [envs, unread] = only("env");
  if (lately && !more && !less && !needed && !dropped && !other.length) other.push(lately);
  if (!more && !less && !needed && !dropped && !other.length && state === "changed") { if (envs.length) other.push(`now reads the setting${envs.length > 1 ? "s" : ""} ${and(envs)}`); else if (unread.length) other.push(`no longer reads the setting${unread.length > 1 ? "s" : ""} ${and(unread)}`); }
  return [...(more ? [state === "new" ? `can ${more}` : `can now ${more}`] : []), ...(less && state === "changed" ? [`can no longer ${less}`] : []), ...(needed ? [`now stops without ${needed}`] : []), ...(dropped ? [`no longer stops without ${dropped}`] : []), ...other.slice(0, MOST_SAID), ...(other.length > MOST_SAID ? [`and ${other.length - MOST_SAID} more`] : [])].join(", ");
}

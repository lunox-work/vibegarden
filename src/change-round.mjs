// For whom a rule of the code holds, and what sets it off: read from what is
// spelled out round it in its own function, with nothing guessed. A role, a
// plan, paying or being signed in, asked in an "if", a "? :", an "&&" or an
// early return before it; the press of a named button, the sending of a named
// form, or one method of an address.
//
// At most one of each is said. Where more than one is asked, or one that
// can't be read, there is none: a line that says too little is true, and one
// that names the wrong people isn't. So "not settled" is what this answers
// when it answers nothing, never "everyone".
// Spec: docs/specs/2026-12-26-change-lines-design.md
import ts from "typescript";
import { tidy, wordsOn } from "./change-controls.mjs";
import { factsIn } from "./change-facts.mjs";
import { bare, chainOf, nameOf, said, textOf } from "./change-queries.mjs";
import { capital, squash } from "./util.mjs";

const K = ts.SyntaxKind;
// Whoever is there, by the names apps have for them. A bare "user" may be
// one in a list or one a form looked up, so where it comes from is asked too
const THEM = /^(?:currentUser|session|viewer|me|user|profile|auth|claims|token|account|subscription|billing|currentMember|membership|dbUser|userData|authUser|sessionClaims)$/;
const SURELY = /^(?:currentUser|viewer|me|currentMember|authUser|sessionClaims|isSignedIn|isLoggedIn|isAuthenticated|signedIn|loggedIn)$/;
const SIGNED = /^(?:user|session|currentUser|viewer|me|authUser|userId|isSignedIn|isLoggedIn|isAuthenticated|signedIn|loggedIn)$/;
// auth(), getServerSession(…), useUser(), supabase.auth.getUser(), and never
// one somebody else is looked up by
const ASKED = /(?:^|[^\w])(?:auth|(?:get|use|current|require|verify|validate|fetch|load|ensure)\w*(?:User|Session|Auth|Viewer|Identity|UserId)|currentUser)\s*(?:<[^>]*>)?\(/, OTHERS = /\bparams\b|\bsearchParams\b|ById\b|ByEmail\b|ByUsername\b|signIn|signUp|\bbody\b|\bformData\b/;
const PLANS = /^(?:use|get|fetch|load)\w*(?:Plan|Tier|Subscription|Billing|Entitlement)\w*$/;
const ROLE = /(?:^| )(?:role|user type|access level)$/, PLAN = /(?:^| )(?:plan|tier|plan id|plan name|plan type|subscription plan|subscription tier)$/;
const FLAG = /^(?:is|can)_?(Super_?Admin|Admin|Owner|Staff|Moderator|Editor|Manager)$/i, PAID = /^(?:(?:is|has)_?(?:Pro|Premium|Paid|Plus|Subscribed|Subscriber|Subscription|ActiveSubscription)|subscribed)(?:User|Plan|Member)?$/i, ON_FREE = /^is_?Free(?:Plan|Tier|User)$/i;
// Roles with a plural people say
const PLURAL = /^(?:(?:super|org|team|project|workspace|site) )?(?:admin|owner|member|editor|viewer|manager|moderator|teacher|student|guest|customer|seller|vendor|driver|doctor|patient|employee|instructor|author|contributor|subscriber|operator|reviewer|tutor|coach|agent|collaborator)$/;
const WHOSE = /(?:^|\.)(?:user_?id|owner_?id|author_?id|created_?by(?:_?id)?|owner|author)$/i, MYSELF = /^(?:(?:\w+\.)*(?:current_?user|user|me|viewer|profile)\.(?:id|uid|sub)|current_?user_?id|user_?id)$/i;
// Words that may ask who somebody is, or which way the app was set up
const MAY_ASK = /\b(?:admins?|owners?|roles?|permi\w*|access|allow\w*|auth\w*|can|may|guard\w*|protect\w*|staff|editors?|managers?|moderators?|members?|mine|pro|paid|premium|plans?|tiers?|free|trial|user|session|viewer|account|signed|logged|subscri\w*|enabled?|features?|flags?|env|beta|demo|mode)\b/;
// What only asks whether a thing is there yet
const WAITS = /^(?:is|has)_?(?:Loading|Pending|Submitting|Fetching|Mounted|Open|Error|Ready|Saving|Empty|Loaded|Uploading|Success|Client|Valid|Dirty|Changed)\w*$/i;
// requireUser(), requireAuthAndRole(["ADMIN"]), assertAdmin(): they let nobody
// else past, by their names
const GUARDS = /^(?:require|ensure|assert|enforce)(?:Current|Valid|Active)?(?:User|Auth|Session|SignedIn|LoggedIn|Login|Authenticated|Authentication|Role)(?:AndRole|OrThrow|Session|Auth|WithRole|User)?$|^verify(?:Session|Auth)$/, FOR_ROLE = /^(?:require|ensure|assert|enforce)(Admin|Owner|Staff|Moderator)(?:User|Role|Access|Session|Auth)?$/;
// protectedProcedure.mutation(…), withAuth(async (request) => …)
const BUILT = /^(?:protected|authed|authenticated|private)(?:Procedure|Action|ActionClient|Route|Query|Mutation)$|^auth(?:Action|ActionClient|Procedure|Query|Mutation)$|^with(?:Auth|User|Session|AuthenticatedUser)$/, BUILT_ADMIN = /^admin(?:Procedure|Action|ActionClient|Query|Mutation|Route)$|^withAdmin(?:Auth)?$/;
const LEAVES = /^(?:redirect|permanentRedirect|notFound|forbidden|unauthorized|navigate)$/, EACH = /^(?:map|flatMap|filter|find|findIndex|findLast|some|every|forEach|reduce|sort|toSorted)$/;
const isFn = (n) => ts.isArrowFunction(n) || ts.isFunctionExpression(n) || ts.isFunctionDeclaration(n) || ts.isMethodDeclaration(n);
const and = (list, by = "and") => (list.length < 2 ? list.join("") : `${list.slice(0, -1).join(", ")} ${by} ${list.at(-1)}`);

// ---- In words ----
const roles = (values) => { const all = [...new Set(values.map(said))].sort(); return all.every((v) => PLURAL.test(v)) ? and(all.map((v) => `${v}s`)) : `people with the role ${and(all.map((v) => (v === "staff" ? v : `“${v}”`)), "or")}`; };
const plans = (values) => and([...new Set(values.map((v) => capital(said(v))))].sort(), "or");
function spoken({ kind, values = [], not }) {
  if (kind === "signed") return not ? "signed-out people" : "signed-in people";
  if (kind === "paid") return not ? "people who don’t pay" : "people who pay";
  if (kind === "owner") return not ? "everyone but its owner" : "its owner";
  if (kind === "role") return not ? `everyone but ${roles(values)}` : roles(values);
  return `people ${not ? "not " : ""}on ${plans(values)}`;
}
const keyOf = (one) => `${one.kind} ${!!one.not} ${[...one.values ?? []].map((v) => v.toLowerCase()).sort().join("|")}`;
// People on one plan of a table of them: PLANS[user.plan].projects
export const onRow = (by, row) => { const words = said(by.replace(/\?\./g, ".")); return /^\w[\w ]*$/.test(said(row)) ? PLAN.test(words) ? spoken({ kind: "plan", values: [row] }) : ROLE.test(words) ? spoken({ kind: "role", values: [row] }) : null : null; };

// ---- Where a name comes from ----
function namesOf(source) {
  const by = new Map(), add = (name, one) => { if (ts.isIdentifier(name)) by.set(name.text, [...by.get(name.text) ?? [], one]); else for (const e of name.elements) if (!ts.isOmittedExpression(e)) add(e.name, { ...one, picked: true }); };
  const refs = new Map();
  (function walk(node) {
    if (ts.isVariableDeclaration(node) && node.initializer) { let scope = node.parent.parent.parent; while (scope && !ts.isBlock(scope) && !ts.isSourceFile(scope)) scope = scope.parent; add(node.name, { init: node.initializer, scope, fixed: !!(node.parent.flags & ts.NodeFlags.Const) }); }
    else if (ts.isParameter(node)) add(node.name, { fn: node.parent, scope: node.parent });
    else if (ts.isIdentifier(node)) refs.set(node.text, [...refs.get(node.text) ?? [], node]);
    ts.forEachChild(node, walk);
  })(source);
  return { by, refs };
}

// source: a file's parsed code. text(node): the words a node stands for,
// where it is a constant. route: the address it answers at, or null
export function roundReader(source, { text = () => null, route = null } = {}) {
  let names = null;
  const read = (n) => squash(n.getText(source)).replace(/\?\./g, ".").replace(/!(?=\.|$)/g, "");
  const inside = (scope, node) => scope && scope.pos <= node.pos && scope.end >= node.end;
  // The nearest of that name round a node
  const boundTo = (name, node) => (names ??= namesOf(source)).by.get(name)?.filter((one) => inside(one.scope, node)).sort((a, b) => (a.scope.end - a.scope.pos) - (b.scope.end - b.scope.pos))[0] ?? null;
  const isPart = (fn) => { const held = fn.name ?? (ts.isVariableDeclaration(fn.parent) ? fn.parent.name : ts.isCallExpression(fn.parent) && ts.isVariableDeclaration(fn.parent.parent) ? fn.parent.parent.name : null); return !!held && /^[A-Z]/.test(held.getText(source)); };
  const ofEach = (fn) => ts.isCallExpression(fn.parent) && ts.isPropertyAccessExpression(fn.parent.expression) && EACH.test(fn.parent.expression.name.text);
  // Whether a name is whoever is using the app: true, or not to be told
  function them(root, node, depth = 0) {
    const from = boundTo(root, node);
    if (from?.fn) return !ofEach(from.fn) && (SURELY.test(root) || root === "session" || (THEM.test(root) && !isPart(from.fn)));
    if (!from) return SURELY.test(root) || /^(?:locals|event)$/.test(root);
    const init = read(from.init);
    if (/\buseState\b/.test(init) || OTHERS.test(init)) return false;
    if (ASKED.test(` ${init}`)) return true;
    const base = chainOf(bare(from.init))[0]?.name, next = /^(?:await )?(?:ctx|context|event|locals|req|request|c)\.(?:\w+\.)*(?:user|session|auth)\b/.test(init);
    return next || (depth < 3 && !!base && base !== root && THEM.test(base) && them(base, from.init, depth + 1)) || /\b(?:session|currentUser|auth|authUser)\.(?:user|userId|id|sub)\b/.test(init);
  }
  // Of a thing asked about: whose role or plan it is, "role", "plan" or null
  function askedOf(node) {
    node = bare(node);
    if (!ts.isIdentifier(node) && !ts.isPropertyAccessExpression(node)) return null;
    const whole = read(node);
    if (!/^[\w$.]+$/.test(whole)) return null;
    const parts = whole.replace(/^(?:ctx|context|event\.locals|locals|req|request|this|props)\./, "").split("."), words = said(parts.at(-1)), kind = ROLE.test(words) ? "role" : PLAN.test(words) ? "plan" : null;
    if (!kind) return null;
    if (parts.length > 1) return (parts.slice(0, -1).every((p) => THEM.test(p) || /^(?:user|metadata|publicMetadata|user_metadata|app_metadata|data|organization|org|workspace|team|plan)$/.test(p)) && (whole.split(".").length > parts.length || them(parts[0], node))) || (kind === "plan" && /^(?:org|organization|workspace|team|tenant|company)$/.test(parts[0]) && !ofEach(boundTo(parts[0], node)?.fn ?? { parent: source })) ? kind : null;
    // const { plan } = useSubscription(), or handed to a function that asks
    const from = boundTo(parts[0], node);
    if (!from) return null;
    if (from.fn) return kind === "plan" && !ofEach(from.fn) ? kind : null;
    const init = read(from.init), call = bare(from.init);
    if (/\buseState\b/.test(init) || OTHERS.test(init)) return null;
    if (ts.isCallExpression(call) && PLANS.test(nameOf(call.expression))) return kind;
    const root = chainOf(call)[0]?.name;
    return ASKED.test(` ${init}`) || (!!root && THEM.test(root) && them(root, from.init)) ? kind : null;
  }
  const wordsOf = (node) => { node = bare(node); const of = text(node); return of ?? (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) && /^[A-Z]/.test(node.expression.text) ? node.name.text : null); };
  const unread = { who: [], unread: true }, plain = { who: [] }, one = (who) => ({ who: [who] });
  // What is so of whoever gets past a test, where it is true or where it isn't
  function past(test, yes, depth = 0) {
    const node = bare(test);
    if (ts.isPrefixUnaryExpression(node) && node.operator === K.ExclamationToken) return past(node.operand, !yes, depth);
    if (ts.isCallExpression(node) && node.expression.getText(source) === "Boolean" && node.arguments[0]) return past(node.arguments[0], yes, depth);
    if (ts.isBinaryExpression(node)) {
      const op = node.operatorToken.kind;
      if (op === K.AmpersandAmpersandToken || op === K.BarBarToken) {
        const [a, b] = [past(node.left, yes, depth), past(node.right, yes, depth)];
        // Both are so
        if ((op === K.AmpersandAmpersandToken) === yes) return { who: [...a.who, ...b.who], unread: a.unread || b.unread };
        // One of them is: the same thing asked of each, admin or owner
        const [x, y] = [a.who[0], b.who[0]];
        if (a.unread || b.unread || a.who.length > 1 || b.who.length > 1) return unread;
        if (!x && !y) return plain;
        // if (!session || !id) … else: neither alone
        return x && y && x.kind === y.kind && !x.not && !y.not && x.values && y.values ? one({ ...x, values: [...x.values, ...y.values] }) : x && y && keyOf(x) === keyOf(y) ? a : unread;
      }
      const like = [K.EqualsEqualsEqualsToken, K.EqualsEqualsToken].includes(op), unlike = [K.ExclamationEqualsEqualsToken, K.ExclamationEqualsToken].includes(op);
      if (like || unlike) {
        const [l, r] = [node.left, node.right].map((n) => read(bare(n)));
        for (const [a, b, of] of [[node.left, node.right, r], [node.right, node.left, l]]) {
          const kind = askedOf(a), value = kind && wordsOf(b);
          if (kind && typeof value === "string" && /^[\w -]+$/.test(value)) return one({ kind, values: [value], not: like !== yes });
          if (/^(?:null|undefined)$/.test(of)) return past(a, like !== yes, depth);
        }
        if ((WHOSE.test(l) && l.includes(".") && MYSELF.test(r)) || (WHOSE.test(r) && r.includes(".") && MYSELF.test(l))) return one({ kind: "owner", not: like !== yes });
        // A status, a key pressed, a method: nothing of who
        return !MAY_ASK.test(said(`${l} ${r}`)) && (/^(?:""|''|0|-1)$/.test(r) || /(?:^|\.)(?:method|status|key|code|length)$/.test(l) || (yes ? unlike : like)) ? plain : unread;
      }
      return MAY_ASK.test(said(read(node))) ? unread : plain;
    }
    // ["admin", "owner"].includes(user.role)
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === "includes" && node.arguments.length === 1) {
      const kind = askedOf(node.arguments[0]), list = kind && text(node.expression.expression), values = typeof list === "string" ? list.split(", ") : [];
      return values.length && values.length <= 4 && values.every((v) => /^[\w -]+$/.test(v)) ? one({ kind, values, not: !yes }) : MAY_ASK.test(said(read(node))) ? unread : plain;
    }
    if (ts.isIdentifier(node) || ts.isPropertyAccessExpression(node)) {
      const whole = read(node), name = nameOf(node), [root] = whole.split("."), alone = ts.isIdentifier(node), from = boundTo(root, node), theirs = alone ? !from?.fn || isPart(from.fn) || !ofEach(from.fn) : /^(?:ctx|locals|props)$/.test(root) || (THEM.test(root) && them(root, node));
      // const isFree = plan === "free"
      if (alone && from?.init && from.fixed && !from.picked && depth < 3) { const init = bare(from.init); if (ts.isBinaryExpression(init) && ![K.QuestionQuestionToken, K.PlusToken].includes(init.operatorToken.kind) || ts.isPrefixUnaryExpression(init) || (ts.isCallExpression(init) && (nameOf(init.expression) === "Boolean" || nameOf(init.expression) === "includes"))) return past(init, yes, depth + 1); }
      const state = alone && from?.init && /\buseState\b/.test(read(from.init));
      if (theirs && !state) {
        const flag = FLAG.exec(name);
        if (flag) return one({ kind: "role", values: [said(flag[1])], not: !yes });
        if (PAID.test(name)) return one({ kind: "paid", not: !yes });
        if (ON_FREE.test(name)) return one({ kind: "plan", values: ["free"], not: !yes });
      }
      // Somebody is there: session, session.user.id
      const parts = whole.replace(/^(?:ctx|context|event\.locals|locals)\./, "").split(".");
      if (SIGNED.test(parts[0]) && parts.slice(1).every((p) => /^(?:user|id|email|sub|userId)$/.test(p)) && !state && (whole.split(".").length > parts.length || (parts[0] === "userId" ? !!from?.init && them("userId", node) : from?.fn && !SURELY.test(parts[0]) && isPart(from.fn) ? false : them(parts[0], node)))) return one({ kind: "signed", not: !yes });
      return WAITS.test(name) || !MAY_ASK.test(said(whole)) && !/^(?:is|has|can|should|enable|allow|use)[A-Z]/.test(name) ? plain : unread;
    }
    return MAY_ASK.test(said(read(node))) ? unread : plain;
  }
  // Whether nothing after it runs: it returns, throws or sends them away
  function leaves(statement) {
    const last = ts.isBlock(statement) ? statement.statements.at(-1) : statement;
    if (!last) return false;
    if (ts.isReturnStatement(last) || ts.isThrowStatement(last) || ts.isContinueStatement(last)) return true;
    if (ts.isIfStatement(last)) return !!last.elseStatement && leaves(last.thenStatement) && leaves(last.elseStatement);
    return ts.isExpressionStatement(last) && ts.isCallExpression(bare(last.expression)) && LEAVES.test(nameOf(bare(last.expression).expression));
  }
  // Whom a guard lets past, by its name and the roles written out in its call
  function guarded(name, args = []) {
    const role = FOR_ROLE.exec(name);
    if (role) return one({ kind: "role", values: [role[1].toLowerCase()] });
    if (!GUARDS.test(name)) return null;
    // requireRole("admin"), requireAuth(request): what is no list of words
    // may ask for more than being signed in
    const values = args.flatMap((arg) => { arg = bare(arg); const all = ts.isArrayLiteralExpression(arg) ? [...arg.elements] : [arg]; return all.map((n) => (ts.isStringLiteralLike(bare(n)) || (ts.isPropertyAccessExpression(bare(n)) && /^[A-Z]/.test(bare(n).getText(source))) ? wordsOf(n) : /^(?:req|request|event|c|ctx|context|headers|cookies|\w*[rR]equest)$/.test(n.getText(source)) ? null : undefined)); }).filter((v) => v !== null);
    if (values.includes(undefined)) return unread;
    if (values.length) return /Role/.test(name) && values.every((v) => /^[\w -]+$/.test(v)) ? one({ kind: "role", values }) : unread;
    return /Role$/.test(name) && !/Auth|User|Session/.test(name) ? unread : one({ kind: "signed" });
  }
  // await requireUser(), const { error } = await requireAuth()
  function guards(statement) {
    const of = ts.isExpressionStatement(statement) ? [statement.expression] : ts.isVariableStatement(statement) ? statement.declarationList.declarations.map((d) => d.initializer) : [];
    return of.flatMap((n) => { const call = n && bare(n); return call && ts.isCallExpression(call) ? guarded(nameOf(call.expression), call.arguments) ?? [] : []; });
  }
  // All that is asked before a node is come to: { who, unread }, each once
  function before(node) {
    const who = [];
    let hidden = false;
    const take = (of) => { who.push(...of.who); hidden ||= !!of.unread; };
    for (let at = node, up = at.parent; up; at = up, up = at.parent) {
      if (ts.isBinaryExpression(up) && [K.AmpersandAmpersandToken, K.BarBarToken].includes(up.operatorToken.kind)) {
        const holds = up.operatorToken.kind === K.AmpersandAmpersandToken;
        if (up.right === at) take(past(up.left, holds));
        // file.size > MAX && plan === "free", and never {full && <Panel />}
        else if (!ts.isJsxExpression(up.parent)) { const of = past(up.right, holds); if (of.who.length || (of.unread && !ts.isCallExpression(bare(up.right)))) take(of); }
      } else if (ts.isConditionalExpression(up) && up.condition !== at) take(past(up.condition, up.whenTrue === at));
      else if (ts.isIfStatement(up) && up.expression !== at) take(past(up.expression, up.thenStatement === at));
      else if (ts.isCaseClause(up) && up.expression !== at) {
        const all = up.parent.clauses, i = all.indexOf(up), kind = askedOf(up.parent.parent.expression), value = wordsOf(up.expression), before = all[i - 1];
        take(kind && typeof value === "string" && !(before && !(before.statements.length && (leaves(before.statements.at(-1)) || ts.isBreakStatement(before.statements.at(-1))))) ? one({ kind, values: [value] }) : unread);
      } else if (ts.isDefaultClause(up)) take(unread);
      else if (ts.isJsxElement(up) && /^(?:SignedIn|Authenticated|SignedOut|Unauthenticated)$/.test(up.openingElement.tagName.getText(source))) take(one({ kind: "signed", not: /Out|Un/.test(up.openingElement.tagName.getText(source)) }));
      else if (ts.isJsxElement(up) && /Guard|Require|Protected|Gate$|^Can$|Only$|^Show$|Feature|Paywall/.test(up.openingElement.tagName.getText(source))) hidden = true;
      // router.post("/notes", requireAuth, async (c) => …)
      else if (ts.isCallExpression(up) && up.expression !== at) {
        for (const { name } of chainOf(up)) if (BUILT_ADMIN.test(name ?? "")) take(one({ kind: "role", values: ["admin"] })); else if (BUILT.test(name ?? "")) take(one({ kind: "signed" }));
        for (const arg of up.arguments) { if (arg === at) break; const n = bare(arg), its = ts.isIdentifier(n) ? guarded(n.text) : ts.isCallExpression(n) ? guarded(nameOf(n.expression), n.arguments) : null; if (its) take(its); }
      }
      if (up.statements && !ts.isCaseClause(up)) for (const s of up.statements) {
        if (s === at) break;
        guards(s).forEach(take);
        if (ts.isIfStatement(s) && !s.elseStatement && leaves(s.thenStatement)) take(past(s.expression, false));
      }
    }
    return { who: [...new Map(who.map((of) => [keyOf(of), of])).values()], unread: hidden };
  }
  // The one kind of person all of it leaves, in words, or null. An admin is
  // signed in, and so is somebody on a plan
  function whoIn({ who, unread: hidden }) {
    if (hidden) return null;
    const more = who.filter((of) => of.kind !== "signed" || of.not), all = more.length ? more : who;
    return all.length === 1 ? spoken(all[0]) : null;
  }
  const written = (tag) => { const words = wordsOn(tag); return words.length === 1 ? tidy(words[0]) : null; };
  // The words of the button that sends a form, where it has the one
  function formWords(form) {
    const found = [];
    (function walk(n) { if (ts.isJsxElement(n) && /button$/i.test(n.openingElement.tagName.getText(source)) && !/\btype=["'](?:button|reset)["']/.test(n.openingElement.getText(source)) && !/\bonClick=/.test(n.openingElement.getText(source))) found.push(written(n)); ts.forEachChild(n, walk); })(form);
    return found.length === 1 ? found[0] : null;
  }
  function whenOf(node, depth = 0) {
    for (let at = node, up = at.parent; up; at = up, up = at.parent) {
      if (ts.isJsxAttribute(up)) {
        const name = up.name.getText(source), tag = up.parent.parent, kind = tag.tagName.getText(source), whole = ts.isJsxOpeningElement(tag) ? tag.parent : tag;
        if (/^on(?:Click|Press)$/.test(name) && /button$/i.test(kind)) { const words = written(whole); return words ? `pressing “${words}”` : null; }
        if (/^(?:onSubmit|action)$/.test(name) && /^(?:form|Form)$/.test(kind)) { const words = formWords(whole); return words ? `sending the form with “${words}”` : null; }
        return null;
      }
      if (!isFn(up)) continue;
      // export async function POST()
      const declared = ts.isVariableDeclaration(up.parent) ? up.parent.name : up.name, name = declared?.getText(source) ?? "";
      if (/^(?:GET|POST|PUT|PATCH|DELETE)$/.test(name)) return route ? name === "GET" ? `reading ${route}` : name === "DELETE" ? `deleting through ${route}` : `sending to ${route}` : null;
      if (ts.isCallExpression(up.parent) && /^(?:then|map|forEach|startTransition|transaction)$/.test(nameOf(up.parent.expression))) continue;
      if (ts.isJsxExpression(up.parent)) continue;
      // const handleSave = useCallback(() => …), asked for in one place alone
      const held = declared ?? (ts.isCallExpression(up.parent) && /^(?:useCallback|useEvent|useMemoizedFn)$/.test(nameOf(up.parent.expression)) && ts.isVariableDeclaration(up.parent.parent) ? up.parent.parent.name : null);
      if (!held || !ts.isIdentifier(held) || depth > 2 || /^[A-Z]|^use[A-Z]/.test(held.text)) return null;
      const used = (names ??= namesOf(source)).refs.get(held.text)?.filter((n) => n !== held && !(ts.isPropertyAccessExpression(n.parent) && n.parent.name === n) && !(ts.isArrayLiteralExpression(n.parent) && ts.isCallExpression(n.parent.parent) && /^use/.test(nameOf(n.parent.parent.expression)))) ?? [];
      return used.length === 1 ? whenOf(used[0], depth + 1) : null;
    }
    return null;
  }
  return {
    // { who, when, free }: each null where it isn't settled; free, that no
    // more is asked than being signed in
    of: (node) => { const asked = before(node); return { who: whoIn(asked), when: whenOf(node), free: !asked.unread && asked.who.every((of) => of.kind === "signed" && !of.not) }; },
    // Of one side of a "? :": the test that parts them, and all round both
    part: (test, yes, node) => { const [own, round] = [past(test, yes), before(node)]; return whoIn({ who: [...new Map([...round.who, ...own.who].map((of) => [keyOf(of), of])).values()], unread: own.unread || round.unread || !own.who.length }); },
  };
}

// Those a file's own functions do some things for: who gets as far as each
// place that does one, [null] where that isn't settled of them all. units:
// the names of the functions; facts: as src/change-facts.mjs has them
const written = (node) => textOf(node) ?? (ts.isArrayLiteralExpression(bare(node)) && bare(node).elements.every((e) => textOf(e) !== null) ? bare(node).elements.map(textOf).join(", ") : null);
export function doneFor({ source, units }, names, facts) {
  const reader = roundReader(source, { text: written }), own = units.filter((unit) => !unit.side && unit.names.some((name) => names.includes(name))), out = new Set();
  // Refusing somebody is what "sign in first" says itself
  if (facts.some((f) => /^(?:answer 401$|gate )/.test(f))) return [null];
  // ({ ctx }) => ctx.db.note.findMany()
  const short = (n) => n.parent && ts.isArrowFunction(n.parent) && n.parent.body === n && !ts.isBlock(n);
  const places = new Map(facts.map((f) => [f, []]));
  for (const { node, skip } of own) (function walk(at) {
    if (skip?.has(at)) return;
    // if (!plan) throw …: "stops without “plan”" is the whole of it
    if (ts.isIfStatement(at)) { const its = factsIn(at, skip), inside = factsIn(at.thenStatement, skip); for (const f of facts) if (f.startsWith("need ") && its.has(f) && !inside.has(f)) places.get(f).push(at); }
    const whole = short(at) || ts.isExpressionStatement(at) || ts.isVariableStatement(at) || ts.isReturnStatement(at) || ts.isThrowStatement(at);
    if (whole) { const its = factsIn(at, skip); for (const f of facts) if (its.has(f)) places.get(f).push(at); }
    // Into one that holds others, a callback of its own
    if (!whole || !facts.some((f) => places.get(f).includes(at))) { ts.forEachChild(at, walk); return; }
    let deeper = false;
    (function inner(n) { if (n !== at && (short(n) || ts.isExpressionStatement(n) || ts.isReturnStatement(n))) deeper = true; if (!deeper) ts.forEachChild(n, inner); })(at);
    if (deeper) { for (const f of facts) { const all = places.get(f); if (all.at(-1) === at) all.pop(); } ts.forEachChild(at, walk); }
  })(node);
  for (const at of places.values()) { if (!at.length) return [null]; for (const one of at) out.add(reader.of(one).who); }
  // "Sign in first" is for those signed out by itself
  return out.has("signed-out people") && facts.some((f) => /^(?:answer|stop|send) /.test(f)) ? [null] : [...out];
}

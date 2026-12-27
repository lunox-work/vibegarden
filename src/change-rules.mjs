// The rules of an app a change made another: a limit, what a form's field
// accepts, where a link leads. Read from the code of both versions with the
// TypeScript parser, for a page often doesn't print them, and said as from
// the code: no browser saw one. Nothing here reads git or opens a page.
//
// A rule is told by where it is used, not by the constant that holds it, so
// a constant renamed or moved is the same rule, and a number nobody meets (a
// cache's age, an animation's length) is none. Two that can't be told apart
// are left out: a wrong before and after is worse than none. A limit or a
// check of who somebody is that came or went is said ("none → 5") only where
// the code round it is in both versions and nothing says it moved elsewhere.
// Spec: docs/specs/2026-12-16-named-changes-design.md
import ts from "typescript";
import { hasJsx, parseCode } from "./parse-code.mjs";
import { addressOf as routeOf } from "./behind.mjs";
import { onRow, roundReader } from "./change-round.mjs";
import { capital, squash } from "./util.mjs";

const K = ts.SyntaxKind;
const ORDERED = new Map([[K.GreaterThanToken, ">"], [K.GreaterThanEqualsToken, ">="], [K.LessThanToken, "<"], [K.LessThanEqualsToken, "<="]]);
const FLIPPED = { ">": "<", ">=": "<=", "<": ">", "<=": ">=" };
// Numbers of the screen and of the machine, and not of what a person may do
const UNMET = /cache|\bttl\b|\bstale|expir|elapsed|timeout|\bdelay|interval|debounce|throttle|duration|animat|\bframe(?:s|rate)?\b|scroll|inner (?:width|height)|\bclient (?:x|y|width|height)\b|offset|viewport|\bscreen\b|breakpoint|window|\bdelta|velocity|\bretr(?:y|ies)|\bindex\b|\bidx\b|\bperformance\b|\bdate\b|\bnow\b|\btime\b|\bmoved?\b|\bdrag|swipe|\bpointer|\bmouse|\btouch|\bz index|opacity|\bport\b|\bstatus\b/i;
// "invite expiry days", "refund window days": days are a person's
// Numbers a person meets as what they get, and those of how it is drawn
const COUNTS = /\b(?:max|min|limit|free|credits?|days|weeks|months|price|fee|rate|percent|tax|discount|quota|per page|page size|allowed)\b/, LOOKS = /\b(?:widths?|heights?|size|px|colou?rs?|radius|gap|padding|margin|scale|speed|zoom|threshold|angle|font|icon|canvas|grid|row|rows|columns?|line|bar|z|version|port|seed|ms|fps|particles?|stars?|steps?|epsilon|ratio|factor|tolerance|chunk|batch|buffer|concurrency|attempts)\b(?! per page)/;
const unmet = (words) => (/ (?:days|weeks|months)(?: |$)/.test(words) ? /cache|\bttl\b|\bstale|timeout|\bdelay|interval|\bretr|chart|\bseed/.test(words) : UNMET.test(words));
const FIELD_TAG = /^(?:input|textarea|select)$|(?:Input|Textarea|TextArea|TextField|Field|Select|Upload|Uploader|Dropzone|Checkbox|Picker)$/;
const FIELD_RULES = { required: "required", min: "min", max: "max", minLength: "min length", maxLength: "max length", pattern: "pattern", accept: "file types", maxSize: "max size", minSize: "min size", maxFiles: "max files" };
const VALIDATORS = { min: "min", max: "max", minLength: "min length", maxLength: "max length", length: "length", gt: "min", gte: "min", lt: "max", lte: "max", maxSize: "max size", minSize: "min size" };
// What tells one person from another: "role", "user role", never "repo role"
const WHO = /^(?:.*\b(?:user|member|membership|account|profile|session|viewer|person|actor|auth|me|current|my|own|employee|staff|customer|metadata|subscription|billing|token|claims|jwt)\b.*\b)?(?:roles?|permissions?|plan|tier|access(?: level)?|user type)$/;
const ASKS_WHO = /^(?:has|is|require|check|assert|ensure|with)[A-Z_]?\w*(?:role|permission)s?$/i, GIVES_WHO = /^(?:allowed|required?)(?:Roles?|Permissions?)$|^(?:roles|permissions?)$/, GATE = /Guard|Require|Protected|Route|Gate|^Can$/;
// Not who somebody is: who says a line of a chat, and what a part of a page is
const NOT_WHO = /^(?:assistant|system|tool|model|button|link|dialog|tab|menu|menuitem|option|checkbox|radio|img|alert|status|presentation|none)$/, CHAT = /\b(?:messages?|msg|chat|turn)\b/;
// Names a limit or a check may live on under
const INSTEAD = {
  limit: /\b(?:limit\w*|max\w*|min|minimum|exceed\w*|too|quotas?|allow\w*|valid\w*|can)\b|\b(?:is|at) (?:full|over)\b|\bover (?:limit|quota|max)/,
  who: /\b(?:admins?|owners?|roles?|permi\w*|access|allow\w*|auth|authori[sz]\w*|can|guard\w*|protect\w*)\b|\bis member/,
  signin: /\b(?:get|fetch|load) (?:\w+ )?(?:user|session|viewer)\b|\b(?:auth\w*|sign(?:ed)? ?in|log(?:ged)? ?in|login|session|guard\w*|protect\w*|require\w*)\b/,
  given: /\b(?:required?|valid\w*|schema|resolver|parse|check\w*|missing)\b/,
  goes: /\b(?:open|href|location|navigate|redirect\w*|push|links?|router)\b/,
  asks: /\b(?:mutat\w*|request|invoke|action)\b/,
  confirm: /\bconfirm\w*|dialog|\bmodal|\bare you sure/,
};
// What may ask who somebody is, in words
const MAY_ASK = /\b(?:admins?|owners?|roles?|permi\w*|access|allow\w*|auth\w*|can|may|guard\w*|protect\w*|staff|editors?|managers?|moderators?|members?|mine|pro|paid|premium|plan|user|session|viewer|signed|logged)\b/;
// Those whose name says who may, and those that say what sets them off
const ASKS = / (?:sign-in|(?:role|permission) checked|lets in|shown to|needs a plan|works for|is off until|checked|asks? to sign in first|sends people to \S+)$|^App setting/, LED = / (?:leads to|asks|asks first|says|sends to|starts as)$|“/;
// Calls that only tell of a thing, and decide nothing by it
const TELLS = /^(?:console\.|log|track|toast|identify|analytics|posthog|gtag|set[A-Z]|use[A-Z]|String|JSON)/;
// On a field somebody fills in, a duration is what they give
const unmetField = (words) => UNMET.test(words.replace(/\bduration\b/g, ""));
const FORMATS = /^(?:email|url|uuid|datetime|date|time|ip|cuid2?|ulid|e164|emoji|jwt)$/, TYPED = /^(?:email|url|tel|number|date|time|datetime-local|month|week)$/;
// A number told by its constant's name where it is counted with, and never compared
const AMOUNT = /\b(?:rate|fee|tax|vat|price|discount|commission|deposit|trial|days|weeks|months|page size|per page|cost|percent|percentage)$/, SHARE = /\b(?:rate|fee|tax|vat|discount|commission)$/, DRAWN = /\b(?:chart|skeleton|grid|layout|padding|row|frame|sample|mock)\b/;
// Whose a thing is, held against who is there
const WHOSE = /(?:^|\.)(?:user_?id|owner_?id|author_?id|created_?by(?:_?id)?|owner|author)$/i, MYSELF = /^(?:(?:\w+\.)*(?:current_?user|user|me|viewer|profile)\.(?:id|uid|sub)|(?:current_?)?user_?id|uid)$/i;
// Somebody signed in, and where who isn't is sent
const SIGNED = /\b(?:user|session|signed in|logged in|authenticated|is auth|current user|user id)$/, TO_SIGN_IN = /log[-_ ]?in|sign[-_ ]?in|sign[-_ ]?up|\/auth\b|\bauth\s*\(/i;
const SIGNS_IN = /^(?:Protected(?:Route|Page|Layout|Area)?|Private(?:Route|Page)|Require(?:Auth\w*|User|Login|Session|SignIn)|Auth(?:Guard|Gate|Required|Wall)|LoginRequired)$/, FOR_STAFF = /^(?:Require|Protected)?(Admin|Owner|Staff|Moderator)(?:Route|Guard|Gate|Only|Area|Protected\w*)$|^Require(Admin|Owner|Staff|Moderator)$/, AWAY = /^(?:Navigate|Redirect|\w*(?:Login|SignIn|Unauthor|Forbidden|Denied|NotAllowed|NotFound|Upgrade|Paywall)\w*)$/;
const ABOUT = /^(?:string|number|array|object|date|file|coerce|bigint|mixed|set)$/;
const GOES = { navigate: 1, redirect: 1, permanentRedirect: 1, goto: 1, navigateTo: 1 };

// maxUploadSize, MAX_UPLOAD_SIZE → "max upload size"
const wordsOf = (name) => name.replace(/([a-z\d])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2").replace(/[_\-.[\]$]+/g, " ").replace(/\s+/g, " ").trim().toLowerCase();

// ---- Values written out ----
const bare = (node) => { while (node && (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isNonNullExpression(node) || ts.isSatisfiesExpression?.(node))) node = node.expression; return node; };
// A file's constants, by name: its own at any depth, unless two share a name
function declared(source) {
  const found = new Map(), twice = new Set();
  (function walk(node) {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer && node.parent.flags & ts.NodeFlags.Const) {
      if (found.has(node.name.text)) twice.add(node.name.text);
      found.set(node.name.text, node.initializer);
    }
    if (ts.isEnumDeclaration(node)) found.set(node.name.text, node);
    ts.forEachChild(node, walk);
  })(source);
  for (const name of twice) found.delete(name);
  return found;
}
function parsed(file, text) {
  const source = parseCode(text, hasJsx(file));
  const imports = new Map(), passed = [], shown = new Map();
  for (const one of source.statements) {
    if (ts.isImportDeclaration(one) && one.importClause && ts.isStringLiteral(one.moduleSpecifier)) {
      const from = one.moduleSpecifier.text, { name, namedBindings: many } = one.importClause;
      if (name) imports.set(name.text, { from, name: "default" });
      if (many && ts.isNamespaceImport(many)) imports.set(many.name.text, { from, name: "*" });
      else if (many) for (const e of many.elements) imports.set(e.name.text, { from, name: (e.propertyName ?? e.name).text });
    } else if (ts.isExportDeclaration(one) && one.moduleSpecifier && ts.isStringLiteral(one.moduleSpecifier)) {
      if (!one.exportClause) passed.push({ from: one.moduleSpecifier.text });
      else if (ts.isNamedExports(one.exportClause)) for (const e of one.exportClause.elements) shown.set(e.name.text, { from: one.moduleSpecifier.text, name: (e.propertyName ?? e.name).text });
    }
  }
  // const { maxProjects } = PLANS[plan]
  const taken = new Map();
  (function walk(node) {
    if (ts.isVariableDeclaration(node) && ts.isObjectBindingPattern(node.name) && node.initializer) for (const e of node.name.elements) if (ts.isIdentifier(e.name) && !e.dotDotDotToken) taken.set(e.name.text, { from: node.initializer, key: (e.propertyName ?? e.name).getText(source) });
    ts.forEachChild(node, walk);
  })(source);
  return { file, source, constants: declared(source), imports, passed, shown, taken };
}

// One version of the app's code: files parsed once, a constant followed to
// where it is written. text(file): its source, or null. resolve(from, name):
// the file an import names, or null
function codeOf({ text, resolve }) {
  const files = new Map();
  const at = (file) => { if (!files.has(file)) { const said = text(file); files.set(file, said === null || said === undefined ? null : parsed(file, said)); } return files.get(file); };
  function exported(file, name, depth) {
    const here = file && depth < 8 ? at(file) : null;
    if (!here) return null;
    if (here.constants.has(name)) return { here, node: here.constants.get(name) };
    const other = here.shown.get(name);
    if (other) return exported(resolve(file, other.from), other.name, depth + 1);
    for (const { from } of here.passed) { const found = exported(resolve(file, from), name, depth + 1); if (found) return found; }
    return null;
  }
  // What a name stands for, where it is a constant written out
  function meant(here, name, depth) {
    if (here.constants.has(name)) return { here, node: here.constants.get(name) };
    const from = here.imports.get(name);
    return from && from.name !== "*" && from.name !== "default" ? exported(resolve(here.file, from.from), from.name, depth) : null;
  }
  // { value, name, at }: name, the constant it is called by where it is
  // used; at, { here, node } where it is written
  function valueOf(here, given, depth = 0) {
    const node = bare(given), at = { here, node };
    if (!node || depth > 8) return null;
    if (ts.isNumericLiteral(node)) return { value: Number(node.text), at };
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return { value: node.text, at };
    if (node.kind === K.RegularExpressionLiteral) return { value: node.text, at, pattern: true };
    if (node.kind === K.TrueKeyword || node.kind === K.FalseKeyword) return { value: node.kind === K.TrueKeyword, at };
    if (ts.isPrefixUnaryExpression(node) && node.operator === K.MinusToken) { const of = valueOf(here, node.operand, depth + 1); return typeof of?.value === "number" ? { ...of, value: -of.value, ...(of.at.here === here ? { at } : {}) } : null; }
    if (ts.isBinaryExpression(node)) {
      const [a, b] = [valueOf(here, node.left, depth + 1), valueOf(here, node.right, depth + 1)];
      if (typeof a?.value !== "number" || typeof b?.value !== "number") return null;
      const value = { [K.PlusToken]: a.value + b.value, [K.MinusToken]: a.value - b.value, [K.AsteriskToken]: a.value * b.value, [K.SlashToken]: a.value / b.value, [K.AsteriskAsteriskToken]: a.value ** b.value }[node.operatorToken.kind];
      // In a sum of plain numbers and one constant, that one names it, and
      // is where it is written when it is written elsewhere
      const names = [a, b].map((side) => side.name).filter(Boolean), away = [a, b].filter((side) => side.at.here !== here);
      return Number.isFinite(value) ? { value, at: away.length === 1 ? away[0].at : at, ...(names.length === 1 ? { name: names[0], sum: true } : {}) } : null;
    }
    if (ts.isArrayLiteralExpression(node)) {
      const all = node.elements.map((e) => valueOf(here, e, depth + 1)?.value);
      return all.length && all.every((v) => typeof v === "string") ? { value: all.join(", "), at } : null;
    }
    if (ts.isIdentifier(node)) {
      if (node.text === "Infinity") return { value: Infinity, at };
      const found = meant(here, node.text, depth), of = found && valueOf(found.here, found.node, depth + 1);
      return of ? { ...of, name: node.text } : null;
    }
    // LIMITS.upload, PLANS.free.projects, and limits.upload of a module taken whole
    if (ts.isPropertyAccessExpression(node)) {
      const from = ts.isIdentifier(node.expression) ? here.imports.get(node.expression.text) : null;
      if (from?.name === "*") { const found = exported(resolve(here.file, from.from), node.name.text, depth), of = found && valueOf(found.here, found.node, depth + 1); return of && { ...of, name: node.name.text }; }
      const one = memberOf(objectOf(here, node.expression, depth), node.name.text), of = one && valueOf(one.here, one.node, depth + 1);
      const outer = ts.isPropertyAccessExpression(node.expression) ? node.expression.name.text : "";
      return of ? { ...of, name: outer && !/limit|config|setting|max|const/i.test(outer) ? `${outer}.${node.name.text}` : node.name.text } : null;
    }
    return null;
  }
  // An object or enum written out, by the name it has here
  function objectOf(here, given, depth = 0) {
    let node = bare(given);
    if (node && ts.isCallExpression(node) && node.expression.getText(here.source) === "Object.freeze") node = bare(node.arguments[0]);
    if (!node || depth > 8) return null;
    if (ts.isObjectLiteralExpression(node) || ts.isEnumDeclaration(node)) return { here, node };
    if (ts.isIdentifier(node)) { const found = meant(here, node.text, depth); return found && objectOf(found.here, found.node, depth + 1); }
    if (!ts.isPropertyAccessExpression(node)) return null;
    const from = ts.isIdentifier(node.expression) ? here.imports.get(node.expression.text) : null;
    if (from?.name === "*") { const found = exported(resolve(here.file, from.from), node.name.text, depth); return found && objectOf(found.here, found.node, depth + 1); }
    const one = memberOf(objectOf(here, node.expression, depth + 1), node.name.text);
    return one && objectOf(one.here, one.node, depth + 1);
  }
  const membersOf = (of) => (!of ? [] : [...of.node.members ?? of.node.properties].filter((p) => (ts.isPropertyAssignment(p) || ts.isEnumMember(p)) && p.initializer).map((p) => ({ name: p.name.getText(of.here.source).replace(/["']/g, ""), here: of.here, node: p.initializer })));
  const memberOf = (of, name) => membersOf(of).find((p) => p.name === name) ?? null;
  // The numbers one stands for where which of them is only known as the app
  // runs: { each: [{ of, value, at }] } by plan, { any: [100, 5] } by a
  // question, { unless: 10 } where nothing else is set
  function choicesOf(here, given, depth = 0) {
    const node = bare(given);
    if (!node || depth > 4) return null;
    const at = { here, node };
    if (ts.isIdentifier(node)) {
      const found = meant(here, node.text, depth), of = found && choicesOf(found.here, found.node, depth + 1);
      if (of) return { ...of, name: of.name ?? node.text };
      // const { maxProjects } = PLANS[plan]
      const taken = here.taken.get(node.text);
      return taken ? eachIn(pickedFrom(here, taken.from, depth + 1), taken.key) : null;
    }
    if (ts.isCallExpression(node) && /^(?:Number|parseInt|parseFloat)$/.test(node.expression.getText(here.source))) return choicesOf(here, node.arguments[0], depth + 1);
    if (ts.isConditionalExpression(node)) {
      const all = [];
      (function each(n) { n = bare(n); if (ts.isConditionalExpression(n)) { each(n.whenTrue); each(n.whenFalse); } else all.push(valueOf(here, n)?.value); })(node);
      // plan === "free" ? 20 : 100, each side by who it is for
      const parts = all.length === 2 ? [node.whenTrue, node.whenFalse].map((side, i) => ({ here, test: node.condition, yes: !i, node: side, value: all[i], at: valueOf(here, side)?.at })) : null;
      return all.length <= 6 && all.every((v) => typeof v === "number") ? { any: all, at, ...(parts ? { parts } : {}) } : null;
    }
    if (ts.isBinaryExpression(node) && [K.QuestionQuestionToken, K.BarBarToken].includes(node.operatorToken.kind)) { const picked = choicesOf(here, node.left, depth + 1); if (picked?.each) return picked; const of = valueOf(here, node.right)?.value; return (typeof of === "number" || (typeof of === "string" && /^\d+$/.test(of))) && Number(of) !== 0 ? { unless: Number(of), at } : null; }
    // LIMITS[user.plan], PLANS[plan].projects
    return ts.isPropertyAccessExpression(node) ? eachIn(pickedFrom(here, node.expression, depth + 1), node.name.text) : eachIn(pickedFrom(here, node, depth + 1), null);
  }
  function eachIn(members, key) {
    const each = (members ?? []).map((p) => { const one = key === null ? p : memberOf(objectOf(p.here, p.node), key), of = one && valueOf(one.here, one.node); return typeof of?.value === "number" ? { of: p.name, value: of.value, at: of.at, by: members.by } : null; }).filter(Boolean);
    return each.length && each.length <= 8 ? { each, ...(key === null ? {} : { name: key }) } : null;
  }
  // The members one is picked from as the app runs: PLANS[plan], under a name
  // too, and PLANS.find((p) => p.id === plan)
  function pickedFrom(here, given, depth) {
    const node = bare(given);
    if (!node || depth > 6) return null;
    if (ts.isElementAccessExpression(node)) return ts.isNumericLiteral(node.argumentExpression) ? null : Object.assign(membersOf(objectOf(here, node.expression)), { by: node.argumentExpression.getText(here.source) });
    if (ts.isIdentifier(node)) { const found = meant(here, node.text, depth); return found && pickedFrom(found.here, found.node, depth + 1); }
    if (ts.isBinaryExpression(node) && [K.QuestionQuestionToken, K.BarBarToken].includes(node.operatorToken.kind)) return pickedFrom(here, node.left, depth + 1);
    if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression) || node.expression.name.text !== "find") return null;
    const list = bare(node.expression.expression), held = list && ts.isIdentifier(list) ? meant(here, list.text, depth) : null, all = held && bare(held.node);
    if (!all || !ts.isArrayLiteralExpression(all)) return null;
    return all.elements.map((e) => { const of = objectOf(held.here, e), name = of && ["name", "title", "label", "id", "key", "slug"].map((key) => memberOf(of, key)).map((m) => m && valueOf(m.here, m.node)?.value).find((v) => typeof v === "string"); return name ? { name, here: held.here, node: e } : null; }).filter(Boolean);
  }
  // Where an address leads, each part only the app knows as "…"
  function addressOf(here, given, depth = 0) {
    const node = bare(given), whole = valueOf(here, node);
    if (!node || depth > 4) return null;
    if (typeof whole?.value === "string") return whole;
    const part = (n) => { const of = addressOf(here, n, depth + 1)?.value; return typeof of === "string" ? of : "…"; };
    if (ts.isConditionalExpression(node)) { const [a, b] = [addressOf(here, node.whenTrue, depth + 1)?.value, addressOf(here, node.whenFalse, depth + 1)?.value]; return typeof a === "string" && typeof b === "string" ? { value: a === b ? a : [a, b].sort().join(" or "), at: { here, node } } : null; }
    // navigate(from || "/dashboard")
    if (!depth && ts.isBinaryExpression(node) && [K.QuestionQuestionToken, K.BarBarToken].includes(node.operatorToken.kind)) { const to = addressOf(here, node.right, 1)?.value; return typeof to === "string" && to.startsWith("/") ? { value: `${to} unless set`, at: { here, node: node.right } } : null; }
    // href={{ pathname: "/plans" }}
    if (ts.isObjectLiteralExpression(node)) { const to = memberOf({ here, node }, "pathname"); return to && addressOf(here, to.node, depth + 1); }
    let text = null;
    if (ts.isTemplateExpression(node)) text = node.head.text + node.templateSpans.map((span) => part(span.expression) + span.literal.text).join("");
    else if (ts.isBinaryExpression(node) && node.operatorToken.kind === K.PlusToken) text = part(node.left) + part(node.right);
    if (text === null) return null;
    // The app's own address before it is no part of where it leads
    text = text.replace(/…+/g, "…").replace(/^…(?=\/)/, "");
    // ?redirect=checkout&price=…: kept where some of it is written out
    text = text.replace(/\?([^#]*….*)$/, (all, query) => (query.split("&").some((one) => !one.includes("…")) ? all : ""));
    return { value: text, at: { here, node } };
  }
  return { at, valueOf, choicesOf, objectOf, addressOf };
}

// ---- What a file limits ----
const MB = 1024 * 1024;
// The unit a constant's name gives, taken out of it
const NAMED_UNITS = [[/ (?:in )?(?:mb|megabytes?)$/, "MB"], [/ (?:in )?(?:kb|kilobytes?)$/, "KB"], [/ (?:in )?(?:gb|gigabytes?)$/, "GB"], [/ (?:in )?percent(?:age)?$/, "%"], [/ (?:in )?days$/, "days"], [/ (?:in )?hours$/, "hours"], [/ (?:in )?(?:minutes|mins)$/, "minutes"]];
const BYTES = / (?:in )?bytes$/, SIZED = /\bsize\b|bytes|byte length/, OF_FILE = /\bfiles?\b|blob|upload|image|photo|picture|video|audio|attachment|document|avatar|body|bytes|bucket/;
const number = (n) => (n === Infinity ? "unlimited" : Math.abs(n) >= 1e4 ? n.toLocaleString("en-US") : String(Math.round(n * 1000) / 1000));
function inBytes(n) {
  if (n === Infinity) return "unlimited";
  for (const [unit, by] of [["GB", 1024 ** 3], ["MB", MB], ["KB", 1024], ["GB", 1e9], ["MB", 1e6], ["KB", 1000]]) if (n >= by && Number.isInteger(n / by * 10)) return `${number(n / by)} ${unit}`;
  return `${number(n)} bytes`;
}
// The component or function a node is in, outermost and innermost: "Upload > onDrop"
function around(node) {
  const names = [];
  for (let at = node.parent; at; at = at.parent) {
    if ((ts.isFunctionDeclaration(at) || ts.isMethodDeclaration(at) || ts.isClassDeclaration(at)) && at.name) names.unshift(at.name.getText());
    else if (ts.isArrowFunction(at) || ts.isFunctionExpression(at)) {
      let held = at.parent;
      // useMutation({ onSuccess: () => … }) is what it is kept as: createProject
      if (held && ts.isPropertyAssignment(held) && /^on(?:Success|Error|Settled|Mutate)$/.test(held.name.getText()) && ts.isCallExpression(held.parent.parent)) {
        const of = held.parent.parent.parent, name = ts.isVariableDeclaration(of) ? (ts.isIdentifier(of.name) ? of.name : ts.isObjectBindingPattern(of.name) ? of.name.elements.find((e) => /^mutate(?:Async)?$/.test((e.propertyName ?? e.name).getText()))?.name : null) : null;
        if (name) names.unshift(name.getText());
        continue;
      }
      while (held && ts.isCallExpression(held) && /(?:^|\.)(?:memo|forwardRef|useCallback|useMemo|observer|query|mutation|action|handler)$/.test(held.expression.getText())) held = held.parent;
      if (held && (ts.isVariableDeclaration(held) || ts.isPropertyAssignment(held))) names.unshift(held.name.getText());
      else if (at.name) names.unshift(at.name.getText());
    }
  }
  return names;
}
// The top-level declaration a node is in, by the name src/code-reach.mjs has
// for it: a method of an object written out is one of its own
function unitOf(node) {
  let at = node, member = null;
  for (; at.parent && !ts.isSourceFile(at.parent); at = at.parent) if ((ts.isPropertyAssignment(at) || ts.isMethodDeclaration(at)) && at.parent.parent && ts.isVariableDeclaration(at.parent.parent)) member = at.name.getText();
  const name = ts.isVariableStatement(at) ? at.declarationList.declarations[0]?.name : at.name;
  return name && ts.isIdentifier(name) ? [name.text, ...(member ? [`${name.text}.${member}`] : [])] : null;
}
const inJsx = (node) => { for (let at = node.parent; at && !ts.isFunctionLike(at); at = at.parent) if (ts.isJsxExpression(at)) return true; return false; };
// Whether a comparison stops somebody: what follows returns with nothing to
// show or throws, or a button is off. One that only picks what to draw doesn't
const joined = (at, kinds = [K.AmpersandAmpersandToken, K.BarBarToken]) => { while (at.parent && (ts.isParenthesizedExpression(at.parent) || ts.isPrefixUnaryExpression(at.parent) || (ts.isBinaryExpression(at.parent) && kinds.includes(at.parent.operatorToken.kind)))) at = at.parent; return at; };
// const isFull = items.length >= 5: what holds an answer
const heldOf = (node) => { const { parent } = joined(node); return parent && ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name) ? parent.name.text : null; };
const lastOf = (then) => (ts.isBlock(then) ? then.statements.at(-1) : then);
// newErrors.password = "Too short", setPasswordError("Too short"): one that
// is taken away again refuses nothing
const ERRS = /^set\w*Err|(?:^|[a-z.])(?:[eE]rr(?:or)?s?)(?:$|[.[])/;
function faults(statement) {
  if (!ts.isExpressionStatement(statement)) return false;
  const of = statement.expression, call = ts.isCallExpression(of), to = call ? of.expression.getText() : ts.isBinaryExpression(of) && of.operatorToken.kind === K.EqualsToken ? of.left.getText() : "", given = call ? of.arguments[0] : of.right;
  return ERRS.test(to) && !/^(?:console|toast|log)/.test(to) && !(given && /^(?:null|undefined|false|""|''|\{\})$/.test(given.getText()));
}
function refuses(node, depth = 0) {
  const at = joined(node), { parent } = at;
  if (ts.isJsxExpression(parent)) return ts.isJsxAttribute(parent.parent) && /^(?:disabled|isDisabled|aria-disabled)$/.test(parent.parent.name.getText());
  // Kept under a name, and asked there
  const held = depth < 2 ? heldOf(node) : null;
  if (held) {
    let top = parent, found = false;
    while (top.parent && !ts.isFunctionLike(top) && !ts.isSourceFile(top)) top = top.parent;
    (function walk(n) { if (found) return; if (ts.isIdentifier(n) && n.text === held && n.parent !== parent && !ts.isPropertyAccessExpression(n.parent)) found = refuses(n, depth + 1); ts.forEachChild(n, walk); })(top);
    return found;
  }
  if (!ts.isIfStatement(parent) || parent.expression !== at) return false;
  const last = lastOf(parent.thenStatement);
  if (!last) return false;
  if (ts.isThrowStatement(last)) return true;
  if ((ts.isBlock(parent.thenStatement) ? [...parent.thenStatement.statements] : [last]).some(faults)) return true;
  // navigate("/plans")
  if (ts.isExpressionStatement(last)) return ts.isCallExpression(last.expression) && Object.hasOwn(GOES, last.expression.expression.getText());
  if (!ts.isReturnStatement(last)) return false;
  const given = bare(last.expression), tag = given && (ts.isJsxElement(given) ? given.openingElement : ts.isJsxSelfClosingElement(given) ? given : null);
  return tag ? AWAY.test(tag.tagName.getText()) : !(given && ts.isJsxFragment(given));
}
// Whether somebody is stopped where it is true (1) or where it isn't (-1)
function stopsWhen(node, depth = 0) {
  let sign = 1, at = node;
  const top = joined(node);
  while (at !== top) { at = at.parent; if (ts.isPrefixUnaryExpression(at) && at.operator === K.ExclamationToken) sign = -sign; }
  const held = depth < 2 ? heldOf(node) : null;
  if (!held) return sign;
  let whole = top.parent, found = 0;
  while (whole.parent && !ts.isFunctionLike(whole) && !ts.isSourceFile(whole)) whole = whole.parent;
  (function walk(n) { if (found) return; if (ts.isIdentifier(n) && n.text === held && n.parent !== top.parent && !ts.isPropertyAccessExpression(n.parent) && refuses(n, depth + 1)) found = sign * stopsWhen(n, depth + 1); ts.forEachChild(n, walk); })(whole);
  return found;
}
// Whether what follows tells somebody what they missed
const tells = (node) => { const { parent } = joined(node); return ts.isIfStatement(parent) && /(?:\btoast[\w.]*|\balert|\bset\w*(?:Err|Message|Msg)\w*|\bnotify\w*)\s*\(|err(?:or)?s?(?:\.\w+|\[[^\]]+\])\s*=[^=]/i.test(parent.thenStatement.getText()); };
// A name given to what is gone through: users.map((user) => …)
function eachOf(node, root) {
  for (let at = node.parent; at; at = at.parent) if (ts.isFunctionLike(at) && at.parameters.some((p) => (ts.isIdentifier(p.name) ? p.name.text === root : p.name.elements?.some((e) => e.name?.getText() === root)))) return ts.isCallExpression(at.parent) && ts.isPropertyAccessExpression(at.parent.expression) && /^(?:map|flatMap|filter|find|findIndex|findLast|some|every|forEach|reduce|sort)$/.test(at.parent.expression.name.text);
  return false;
}
// Only which words or looks to draw
function onlyDraws(node) {
  const { parent } = joined(node), text = (n) => ts.isStringLiteralLike(bare(n)) || ts.isTemplateExpression(bare(n)) || bare(n).kind === K.NullKeyword;
  if (parent && ts.isConditionalExpression(parent) && text(parent.whenTrue) && text(parent.whenFalse)) return true;
  for (let at = node.parent; at && !ts.isFunctionLike(at) && !ts.isJsxElement(at); at = at.parent) if (ts.isJsxAttribute(at)) return /^(?:class|className|style|variant|color)$/.test(at.name.getText());
  return false;
}
// 99 of count > 99 ? "99+" : count, and of when to say "3 days ago"
function picksWords(node) {
  const { parent } = joined(node), said = (n) => ts.isStringLiteralLike(bare(n)) || ts.isTemplateExpression(bare(n)), call = (n) => ts.isCallExpression(bare(n));
  return !!parent && ts.isConditionalExpression(parent) && (said(parent.whenTrue) || said(parent.whenFalse) || (call(parent.whenTrue) && call(parent.whenFalse)));
}
const inLoop = (node) => ts.isForStatement(node.parent) && node.parent.condition === node;

// ---- The code that holds one ----
// Where a rule's value is written, as a person reads it: the statement round
// it, at most this many lines, its indent taken off, and where the value is
const SNIP_LINES = 8;
const SNIP_STOP = new Set([K.SourceFile, K.Block, K.ModuleBlock, K.CaseBlock, K.JsxElement, K.JsxFragment, K.ClassDeclaration]);
function snippetOf({ here, node }) {
  const { source } = here, lineOf = (pos) => source.getLineAndCharacterOfPosition(pos).line;
  const span = (n) => lineOf(n.getEnd()) - lineOf(n.getStart(source)) + 1;
  let top = node;
  while (top.parent && !SNIP_STOP.has(top.parent.kind) && span(top.parent) <= SNIP_LINES) top = top.parent;
  const [from, to] = [node.getStart(source), node.getEnd()], at = lineOf(from);
  let first = lineOf(top.getStart(source)), last = lineOf(top.getEnd());
  if (last - first + 1 > SNIP_LINES) { first = Math.max(first, at - 3); last = Math.min(last, first + SNIP_LINES - 1); }
  const lines = source.text.split(/\r?\n/).slice(first, last + 1);
  const indent = Math.min(...lines.filter((l) => l.trim()).map((l) => /^\s*/.exec(l)[0].length));
  const cut = lines.map((l) => l.slice(Math.min(indent, /^\s*/.exec(l)[0].length)).trimEnd());
  // A place in the file, as a place in the lines kept
  const offset = (pos) => {
    const { line, character } = source.getLineAndCharacterOfPosition(pos);
    if (line < first) return 0;
    if (line > last) return cut.join("\n").length;
    return cut.slice(0, line - first).reduce((n, l) => n + l.length + 1, 0) + Math.min(Math.max(0, character - indent), cut[line - first].length);
  };
  return { file: here.file, line: first + 1, text: cut.join("\n"), mark: [offset(from), offset(to)] };
}

// Each { key, name, value, said, place, match, plain }: key, what tells it
// from the file's others; place, where its value is written; match, what it
// is on the page where that is certain (change-pins.mjs); plain, false for a
// pattern, which reads better as code
function rulesIn(code, file) {
  const here = code.at(file), rules = [];
  if (!here) return rules;
  const unread = rules.unread = new Set();
  // cut: what two values are the same by, where how they read isn't it
  const add = (node, what, name, given, said, { at = null, match = null, plain = true, ...more } = {}) => { const scope = around(node).join(" > "); rules.push({ key: `${scope}|${what}`, scope, what, name: capital(name), value: given, said, place: at ?? { here, node }, match, plain, within: unitOf(node), cut: given, node, ...more }); };

  // Fields asked for with nothing said, and checks a query makes itself
  const softly = rules.softly = new Set(), shows = new Set();
  const handler = (name) => wordsOf(name.replace(/^(?:handle|on)(?=[A-Z])/, ""));
  // As a person has it: (items ?? []).filter(…).length is of items,
  // text.trim().split(/\s+/).length of its words, sizeMB of what it was made of
  function countedOf(node) {
    node = bare(node);
    if (ts.isIdentifier(node) && here.constants.has(node.text)) { const from = bare(here.constants.get(node.text)); if (ts.isBinaryExpression(from) && from.operatorToken.kind === K.SlashToken && /^[\d\s*_/()e]+$/.test(from.right.getText(here.source))) return countedOf(from); return node.text; }
    if (ts.isCallExpression(node) && /^differenceIn(?:Calendar|Business)?(?:Minutes|Hours|Days|Weeks|Months|Years)$/.test(node.expression.getText(here.source)) && node.arguments.length >= 2) {
      const unit = /(Minutes|Hours|Days|Weeks|Months|Years)$/.exec(node.expression.getText(here.source))[1].toLowerCase(), [one, other] = node.arguments.map((n) => squash(n.getText(here.source))), now = (t) => /^(?:new Date\(\)|Date\.now\(\)|now|today)$/.test(t);
      return now(other) && !now(one) ? `${unit}_until_${one.replace(/^new Date\((.*)\)$/, "$1")}` : now(one) && !now(other) ? `${unit}_since_${other.replace(/^new Date\((.*)\)$/, "$1")}` : null;
    }
    if (ts.isPropertyAccessExpression(node) && node.name.text === "length") {
      let of = bare(node.expression), words = "";
      while (ts.isCallExpression(of) && ts.isPropertyAccessExpression(of.expression) && /^(?:filter|trim|split|replace|flat)$/.test(of.expression.name.text)) { if (of.expression.name.text === "split" && !/^["'`]{2}$/.test(of.arguments[0]?.getText(here.source) ?? "")) words = /\\s|^["'] ["']$/.test(of.arguments[0]?.getText(here.source) ?? "") ? "_words" : "_parts"; of = bare(of.expression.expression); }
      if (ts.isBinaryExpression(of) && ts.isArrayLiteralExpression(bare(of.right))) of = bare(of.left);
      return `${of.getText(here.source)}${words ? words : ".length"}`;
    }
    return node.getText(here.source);
  }

  // file.size > MAX_UPLOAD
  function comparison(node) {
    const sign = ORDERED.get(node.operatorToken.kind);
    if (!sign || inLoop(node)) return;
    const [a, b] = [code.valueOf(here, node.left), code.valueOf(here, node.right)];
    const left = typeof a?.value === "number", right = typeof b?.value === "number";
    // With what only the running app knows: it had a limit all the same
    if (!left && !right) for (const one of [node.left, node.right]) unread.add(`${around(node).join(" > ")}|${squash(one.getText(here.source))}`);
    if (left && right) return;
    // const left = 5 - items.length: what is left of the same limit
    for (const one of [node.left, node.right].map(bare)) { const from = ts.isIdentifier(one) ? bare(here.constants.get(one.text)) : null; if (from && ts.isBinaryExpression(from) && from.operatorToken.kind === K.MinusToken && typeof code.valueOf(here, from.left)?.value === "number") { unread.add(`${around(node).join(" > ")}|${squash(from.right.getText(here.source)).replace(/\?\./g, ".")}`); return; } }
    // A rank looked up by a role, held against another's
    if ([node.left, node.right].some((one) => /\[[^\]]*\brole\]/i.test(one.getText(here.source)))) { rules.ranked = true; return; }
    if (picksWords(node)) return;
    const some = left || right ? null : [code.choicesOf(here, node.left), code.choicesOf(here, node.right)];
    if (some && !some[0] === !some[1]) return;
    const first = left || !!some?.[0], limit = left ? a : right ? b : some[0] ?? some[1], op = first ? FLIPPED[sign] : sign;
    let of = squash(countedOf(first ? node.right : node.left) ?? "()").replace(/^\((.+?) (?:\?\?|\|\|) 0\)$/, "$1").replace(/\?\./g, "."), unit = null, file = "";
    // Divided down to megabytes before it is compared
    const divided = /\s*\/\s*(?:\(?\s*1024\s*(?:\*|\/)\s*1024\s*\)?|1048576|1e6|1_?000_?000)\s*\)?$/.exec(of);
    if (divided) { of = of.slice(0, divided.index).replace(/^\(+/, ""); unit = "MB"; }
    const kilo = divided ? null : /\s*\/\s*(?:1024|1_?000)\s*\)?$/.exec(of);
    if (kilo && SIZED.test(wordsOf(of.slice(0, kilo.index)))) { of = of.slice(0, kilo.index).replace(/^\(+/, ""); unit = "KB"; }
    if (of.length > 80 || /^[\d"'`]/.test(of)) return;
    // refine((f) => f.size <= …) of a field is about the field
    const checked = checkOf(node, rootIn(of));
    if (checked) { of = `${checked.name}${of.slice(rootIn(of).length)}`; file = checked.file ? "file" : ""; }
    // Named only "max", it says nothing the thing doesn't
    const subject = subjectOf(of), words = limit.name ? wordsOf(limit.name) : null, called = words && !/^(?:max|min|limit|maximum|minimum|max count|n|cap)$/.test(words) ? words : null;
    if ((!/^(?:minutes|hours|days|weeks|months|years) (?:until|since) /.test(subject) && unmet(`${subject} ${called ?? ""}`)) || /\(|=>|[&|?:]/.test(subject) || !/[a-z]{2}/.test(subject)) return;
    const about = `${subject} ${called ?? ""} ${file}`, name = called ?? `${subject} ${ts.isConditionalExpression(joined(node).parent) && !refuses(node) && /^[-\d]/.test(bare(joined(node).parent.whenTrue).getText(here.source)) ? "threshold" : "limit"}`;
    if (/^(?:width|height|days|hours|minutes|seconds|weeks|months)$/.test(subject) && ts.isConditionalExpression(joined(node).parent)) return;
    // > 5 and <= 5 part the same numbers, and so do > 5 and >= 6
    const over = op === ">" || op === "<=", more = { plain: !limit.pattern, op, over, sided: !!checked || refuses(node), subject: of };
    const cutOf = (value, by) => { const whole = by === "MB" ? value * MB : by === "KB" ? value * 1024 : value; return Number.isInteger(whole) ? whole + (over ? 0.5 : -0.5) : `${whole}${over ? "+" : "-"}`; };
    if (some) {
      unread.add(`${around(node).join(" > ")}|${of}`);
      if (limit.each) for (const one of limit.each) { const said = measured(`${wordsOf(one.of)} ${name}`, one.value, unit, about), whose = one.by ? onRow(one.by, one.of) : null; add(node, `${of} @${one.of}`, said.name, said.text, "limit", { at: one.at, ...(whose ? { row: whose, thing: capital(measured(name, one.value, unit, about).name) } : {}), ...more, cut: cutOf(one.value, unit), base: `${around(node).join(" > ")}|${of}` }); }
      else { const said = (limit.any ?? [limit.unless]).map((value) => measured(name, value, unit, about)), each = said.map((x) => x.text), text = limit.any ? [each.slice(0, -1).join(", "), each.at(-1)].join(" or ") : `${each[0]} unless set`; add(node, of, said[0].name, text, "limit", { at: limit.at, ...more, cut: `${[...each].sort().join("\n")}${over ? "+" : "-"}`, sided: false, parts: limit.parts?.map((part, i) => ({ ...part, said: each[i] })) }); }
      return;
    }
    const { name: thing, text } = measured(name, limit.value, unit, about, limit.sum);
    add(node, of, thing, text, "limit", {
      at: limit.at, ...more, cut: cutOf(limit.value, unit),
      // A number so small asks whether there is any: no limit, unless it was or became one
      quiet: !words && [-1, 0, 1].includes(limit.value),
    });
  }
  const rootIn = (of) => /^[A-Za-z_$][\w$]*/.exec(of)?.[0] ?? "";
  // The field a check of a schema or a form is given for, by the name its
  // value has in there: { name, file }
  function checkOf(node, root) {
    for (let at = node.parent; root && at; at = at.parent) {
      if (!ts.isFunctionLike(at) || !at.parameters.some((p) => p.name.getText(here.source) === root)) continue;
      const call = at.parent;
      if (ts.isCallExpression(call) && ts.isPropertyAccessExpression(call.expression) && /^(?:refine|superRefine|check|test)$/.test(call.expression.name.text)) {
        for (let up = call.parent; up && !ts.isFunctionLike(up); up = up.parent) if (ts.isPropertyAssignment(up)) return { name: up.name.getText(here.source).replace(/["']/g, ""), file: /\bFile\b|\bfile\(/.test(call.getText(here.source)) };
      }
      return null;
    }
    return null;
  }
  // The call round a thing is how it is counted: Number(form.price)
  function subjectOf(of) {
    return wordsOf(of.replace(/\(\)|[?!]/g, "").replace(/^(?:Number|parseInt|parseFloat|String|Math\.\w+)\((.*?)(?:,\s*10)?\)$/, "$1").replace(/\.length$/, (_, at, whole) => (/[^s]s$/.test(whole.slice(0, at)) ? "" : " length")).replace(/^(?:this|props|state|data|values|form|formData|input|e|event)\./, ""));
  }
  // user.role !== "admin", ["admin", "owner"].includes(user.role): all that
  // one function asks of one thing is one rule
  // What asks it, for an "or" is one answer: !== joined by "and" says no to
  // each, as === joined by "or" says yes
  const isNot = (node) => (ts.isBinaryExpression(node) && /^!==?$/.test(node.operatorToken.getText(here.source))) || (ts.isPrefixUnaryExpression(node.parent) && !ts.isBinaryExpression(node));
  const isUnlike = (node) => ts.isBinaryExpression(node) && /^!==?$/.test(node.operatorToken.getText(here.source));
  function who(node, of, values) {
    if (shows.has(node)) return;
    of = of.replace(/\?\./g, ".");
    const subject = subjectOf(of);
    if (of.length > 80 || !WHO.test(subject) || CHAT.test(subject) || values.some((v) => NOT_WHO.test(v)) || /\(|=>|[&|?:]/.test(subject)) return;
    // Somebody in a list, which words to draw, and who says a line of a chat
    if (eachOf(node, rootIn(of)) || onlyDraws(node) || (subject === "role" && values.length === 1 && values[0] === "user")) return;
    // One picked on the page, and not the one somebody has
    if (new RegExp(`\\[\\s*${rootIn(of).replace(/\$/g, "\\$")}\\s*,[^\\]]*\\]\\s*=\\s*(?:React\\.)?useState`).test(here.source.text)) return;
    if (/^(?:plan|tier)$/.test(subject) && !(ts.isCallExpression(node) || ts.isBinaryExpression(node) && refuses(node))) return;
    // if (role === "viewer") return null lets in any but a viewer. One sent
    // to a place of their own is not kept out
    const { parent } = joined(node), sent = ts.isIfStatement(parent) && /\b(?:navigate|redirect|push|replace)\s*\(|<(?:Navigate|Redirect)\b/.test(parent.thenStatement.getText(here.source)), stops = refuses(node), when = stops || heldOf(node) ? stopsWhen(node) : 0;
    const but = stops ? !sent && when === (isUnlike(node) ? -1 : 1) : !!heldOf(node) && /^(?:can|allow|show|may)/.test(heldOf(node)) && isUnlike(node);
    asked(node, `who ${of}`, `${subject} checked`, values, { but });
  }
  // All that is asked in one "or" is one answer: whose it is, or a role
  const answers = new Map(), valueBy = (all, but) => `${but ? "any but " : ""}${all.join(", ")}`, cutBy = (all, but) => `${but ? "not\n" : ""}${all.map((v) => v.toLowerCase()).sort().join("\n")}`;
  function asked(node, what, name, values, more = {}) {
    const scope = around(node).join(" > "), key = `${scope}|${what}`, chain = joined(node, [isNot(node) ? K.AmpersandAmpersandToken : K.BarBarToken]), before = (more.lone ? null : answers.get(chain)) ?? rules.find((rule) => rule.key === key), all = [...new Set([...before?.all ?? [], ...values])];
    if (!values.length) { unread.add(key); return; }
    if (before && !before.but !== !more.but) return;
    const cut = cutBy(all, more.but);
    if (before) Object.assign(before, { all, value: valueBy(all, more.but), cut, ...(what.startsWith("whose") ? { key, what, name: capital(name), none: more.none } : {}) });
    else { add(node, what, name, valueBy(all, more.but), "limit", { all, cut, sided: true, subject: what.replace(/^who /, ""), held: heldOf(node), ...more }); answers.set(chain, rules.at(-1)); }
  }
  // post.user_id === user.id
  // A route's method by its address, else the function's name
  const asker = (node) => { const of = around(node).at(-1) ?? "", route = /^(?:GET|POST|PUT|PATCH|DELETE)$/.test(of) ? routeOf(file) : null; return route ? `${route} ${of}` : handler(of); };
  const spoken = (node) => /["'`\w]*\b(?:401|unauthori[sz]ed|unauthenticated)\b/i.test(functionText(node)) || /\b(?:require|ensure|assert)(?:User|Auth|Session|SignedIn)\w*\(|protectedProcedure/.test(functionText(node));
  function functionText(node) { let at = node; while (at.parent && !(ts.isFunctionLike(at) && at.parent && !ts.isCallExpression(at.parent))) at = at.parent; return at.getText(here.source); }
  function whose(node) {
    if (shows.has(node)) return;
    const [a, b] = [node.left, node.right].map((n) => squash(n.getText(here.source)).replace(/[?!]/g, "")), of = WHOSE.test(a) && a.includes(".") && MYSELF.test(b) ? a : WHOSE.test(b) && b.includes(".") && MYSELF.test(a) ? b : null;
    if (!of || eachOf(node, rootIn(of)) || onlyDraws(node)) return;
    const held = heldOf(node), where = around(node).at(-1);
    if (!held && !refuses(node)) return;
    asked(node, `whose ${held ?? ""}`, held ? wordsOf(held) : `${where ? asker(node) : "page"} lets in`, ["owner"], { none: spoken(node) ? "anyone signed in" : "anyone", subject: of, sided: refuses(node) || /^can[A-Z]/.test(held ?? "") });
  }
  // if (!user.isAdmin) return <Navigate …>
  function flagged(node) {
    const name = ts.isIdentifier(node) ? node.text : node.name.text, of = /^is_?(Super_?Admin|Admin|Owner|Staff|Moderator|Editor)$/i.exec(name);
    if (!of || here.constants.has(name) || (ts.isPropertyAccessExpression(node.parent) && node.parent.name !== node) || ts.isBindingElement(node.parent) || !ts.isPrefixUnaryExpression(node.parent) || !refuses(node)) return;
    asked(node, "who flag", "role checked", [wordsOf(of[1])]);
  }
  // if (!isPro) return <Upgrade />
  const PAID = /^(?:is_?|has_?)?(Pro|Premium|Paid|Plus|Subscribed|Subscriber|Subscription|ActiveSubscription)(?:User|Plan|Member)?$/i;
  function paid(node) {
    const name = ts.isIdentifier(node) ? node.text : node.name.text, of = PAID.exec(name), from = around(node);
    if (!of || !from.length || /^(?:plus|subscription|pro)$/i.test(name) || here.constants.get(name)?.kind === K.TrueKeyword || !ts.isPrefixUnaryExpression(node.parent) || ts.isJsxExpression(joined(node).parent) || !(refuses(node) || soldTo(node))) return;
    add(node, "paid", `${handler(from.at(-1))} needs a plan`, "yes", "limit", { cut: "paid", sided: true, none: "no", as: "paid", subject: name });
  }
  // … return <UpgradeCard />
  function soldTo(node) { const { parent } = joined(node); if (!ts.isIfStatement(parent)) return false; const last = lastOf(parent.thenStatement), given = last && ts.isReturnStatement(last) ? bare(last.expression) : null, tag = given && (ts.isJsxElement(given) ? given.openingElement : ts.isJsxSelfClosingElement(given) ? given : null); return !!tag && /Upgrade|Paywall|Pricing|Subscribe|Locked|Upsell/.test(tag.tagName.getText(here.source)); }
  // {isAdmin && <Button>Delete</Button>}: who it is shown to. Of one that
  // holds nothing to press (a badge) nothing is said
  function shownTo(node) {
    const drawn = (n) => { n = bare(n); return n && (ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n) || ts.isJsxFragment(n)) ? n : null; };
    let test = null, given = null;
    if (ts.isConditionalExpression(node) && inJsx(node) && drawn(node.whenTrue) && (bare(node.whenFalse).kind === K.NullKeyword || drawn(node.whenFalse))) { test = node.condition; given = drawn(node.whenTrue); }
    else if (ts.isBinaryExpression(node) && node.operatorToken.kind === K.AmpersandAmpersandToken && inJsx(node) && drawn(node.right)) { test = node.left; given = drawn(node.right); }
    // ...(isAdmin ? [{ to: "/admin", label: "Admin" }] : []): an entry of a menu
    const entries = ts.isConditionalExpression(node) && ts.isSpreadElement(joined(node).parent) && ts.isArrayLiteralExpression(bare(node.whenTrue)) && ts.isArrayLiteralExpression(bare(node.whenFalse)) && !bare(node.whenFalse).elements.length ? new Set(bare(node.whenTrue).elements.flatMap((e) => (ts.isObjectLiteralExpression(e) ? e.properties.filter((p) => ts.isPropertyAssignment(p) && /^(?:label|title|name|text)$/.test(p.name.getText(here.source)) && ts.isStringLiteralLike(p.initializer)).map((p) => p.initializer.text) : []))) : null;
    if (entries?.size) { test = node.condition; given = node.whenTrue; }
    if (!given) return;
    const all = [], nots = [], asks = [], flags = [], kinds = [];
    (function ask(n, no) {
      n = bare(n);
      if (ts.isPrefixUnaryExpression(n) && n.operator === K.ExclamationToken) { ask(n.operand, !no); return; }
      if (ts.isBinaryExpression(n) && [K.BarBarToken, K.AmpersandAmpersandToken].includes(n.operatorToken.kind)) { ask(n.left, no); ask(n.right, no); return; }
      const name = ts.isIdentifier(n) ? n.text : ts.isPropertyAccessExpression(n) ? n.name.text : "", flag = /^(?:is|can)_?(Super_?Admin|Admin|Owner|Staff|Moderator|Editor)$/i.exec(name);
      if (flag) { (no ? nots : all).push(wordsOf(flag[1])); flags.push(name); return; }
      if (!no && PAID.test(name) && !/^(?:plus|subscription|pro)$/i.test(name)) { kinds.push("people who pay"); return; }
      if (!no && /^(?:user|session|currentUser|is(?:Signed|Logged)In|isAuthenticated|(?:signed|logged)In)$/.test(name) && !eachOf(n, name)) { kinds.push("signed-in people"); return; }
      if (no && /^(?:user|session|currentUser|is(?:Signed|Logged)In|isAuthenticated|(?:signed|logged)In)$/.test(name) && !eachOf(n, name)) { kinds.push("signed-out people"); return; }
      const unlike = isUnlike(n), out = unlike !== !!no ? nots : all;
      if (unlike || (ts.isBinaryExpression(n) && [K.EqualsEqualsEqualsToken, K.EqualsEqualsToken].includes(n.operatorToken.kind))) {
        const [a, b] = [n.left, n.right].map((x) => squash(x.getText(here.source)).replace(/[?!]/g, ""));
        if ((WHOSE.test(a) && a.includes(".") && MYSELF.test(b)) || (WHOSE.test(b) && b.includes(".") && MYSELF.test(a))) { out.push("owner"); asks.push(n); return; }
        for (const [one, other] of [[n.left, n.right], [n.right, n.left]]) { const subject = subjectOf(squash(one.getText(here.source)).replace(/\?\./g, ".")); if ((ts.isPropertyAccessExpression(bare(one)) || ts.isIdentifier(bare(one))) && WHO.test(subject) && !CHAT.test(subject) && !/\b(?:plan|tier)$/.test(subject)) { const values = textsIn(other); if (values.length && !values.some((v) => NOT_WHO.test(v))) { out.push(...values); asks.push(n); return; } } }
      }
    })(test, false);
    // Asked for a role too, that is who
    if (!all.length && !nots.length && kinds.length) all.push(kinds.includes("people who pay") ? "people who pay" : kinds[0]);
    if (all.length && nots.length) return;
    const but = nots.length > 0;
    if (but) all.push(...nots);
    if (!all.length || (test && eachOf(test, rootIn(squash(bare(test).getText(here.source)))) && !asks.length)) return;
    // <Provider client={…}><Trends /></Provider>: what is inside it
    for (let kids; ts.isJsxElement(given) && /(?:Provider|Boundary|Suspense)$/.test(given.openingElement.tagName.getText(here.source)) && (kids = given.children.filter((c) => !(ts.isJsxText(c) && !c.text.trim()))).length === 1 && (ts.isJsxElement(kids[0]) || ts.isJsxSelfClosingElement(kids[0]));) given = kids[0];
    const other = ts.isConditionalExpression(node) && drawn(node.whenFalse) ? pressedIn(node.whenFalse) : new Set(), pressed = entries?.size ? entries : new Set([...pressedIn(given)].filter((words) => !other.has(words)));
    const own = ts.isJsxElement(given) ? given.openingElement.tagName.getText(here.source) : ts.isJsxSelfClosingElement(given) ? given.tagName.getText(here.source) : "", part = /^[A-Z]\w*(?:Panel|Section|Menu|Form|Actions|Tools|Controls|Settings|Card|Table|List|Dialog|Tab|Chart|Report|Editor|Dashboard)$/.test(own) ? own : null;
    for (const n of asks) shows.add(n);
    show(test, pressed, part, [...new Set(all)], but, flags);
  }
  // Each button by itself: one of a group may be opened up alone
  function show(node, pressed, part, values, but = false, flags = []) {
    for (const words of pressed.size ? [...pressed].slice(0, 12) : part ? [part] : []) add(node, `shown ${words}`, `${pressed.size ? `“${short(words)}”` : wordsOf(words)} shown to`, valueBy(values, but), "limit", { all: values, cut: cutBy(values, but), sided: true, none: "everyone", as: "shown", subject: "", flags, present: words });
  }
  // The words of what can be pressed in it
  function pressedIn(given) {
    const pressed = new Set();
    (function walk(n) {
      const open = ts.isJsxElement(n) ? n.openingElement : ts.isJsxSelfClosingElement(n) ? n : null, kind = open?.tagName.getText(here.source) ?? "";
      if (open && (/button$|^a$|Link$|Item$|Trigger$/i.test(kind) || attribute(open, "onClick"))) { const words = (ts.isJsxElement(n) && wordsIn(n)) || written(attribute(open, "aria-label")) || written(attribute(open, "title")); if (words) { pressed.add(words); return; } }
      ts.forEachChild(n, walk);
    })(given);
    return pressed;
  }
  // The buttons that may be shown to some alone, asked in a way that isn't
  // read: by a helper, a gate, or in the part that holds them
  function doubted() {
    const found = new Set(), asks = (n) => MAY_ASK.test(wordsOf(n.getText(here.source))), tagOf = (n) => (ts.isJsxElement(n) ? n.openingElement : n).tagName.getText(here.source), uses = new Map(), buttons = [];
    (function walk(n) {
      if (ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n)) { const tag = tagOf(n); if (/^[A-Z]/.test(tag)) (uses.get(tag) ?? uses.set(tag, []).get(tag)).push(n); for (const words of /button$|^a$|Link$|Item$|Trigger$/i.test(tag) || attribute(ts.isJsxElement(n) ? n.openingElement : n, "onClick") ? pressedIn(n) : []) buttons.push([words, n]); }
      ts.forEachChild(n, walk);
    })(here.source);
    const doubt = (node, depth = 0) => {
      let at = node, name = null;
      for (; at.parent; at = at.parent) {
        const up = at.parent;
        if (ts.isBinaryExpression(up) && up.right === at && up.operatorToken.kind === K.AmpersandAmpersandToken && asks(up.left)) return true;
        if (ts.isConditionalExpression(up) && up.condition !== at && asks(up.condition)) return true;
        if (ts.isJsxElement(up) && up !== node && (GATE.test(tagOf(up)) || /Only$|Permission|Restrict|Allowed/.test(tagOf(up)))) return true;
        if (ts.isBlock(up) && up.statements.some((s) => ts.isIfStatement(s) && s.pos < at.pos && ts.isReturnStatement(lastOf(s.thenStatement) ?? s) && asks(s.expression))) return true;
        if (ts.isFunctionLike(up)) { const of = around(at).at(-1); if (of && /^[A-Z]/.test(of)) { name = of; break; } }
      }
      return !!name && depth < 3 && (uses.get(name) ?? []).some((n) => doubt(n, depth + 1));
    };
    for (const [words, node] of buttons) if (!found.has(words) && doubt(node)) found.add(words);
    return found;
  }
  const inEffect = (node) => { for (let at = node.parent; at; at = at.parent) if (ts.isCallExpression(at) && /(?:^|\.)use(?:Layout)?Effect$/.test(at.expression.getText(here.source))) return true; return false; };
  // Who isn't signed in is sent to sign in
  const where = (node) => { const of = around(node); return of.find((name) => /^[A-Z]/.test(name)) ?? of.at(-1) ?? null; };
  const pressed = (node) => { const inner = around(node), last = inner.at(-1); return inner.length > 1 && /^[a-z]/.test(last) && !/^(?:use|get|load|fetch|init|check|require|ensure|verify|run|main)(?=[A-Z]|$)/.test(last) && /^[A-Z]/.test(inner[0]) && !inEffect(node); };
  function signIn(node) {
    const no = ts.isPrefixUnaryExpression(node) && node.operator === K.ExclamationToken, of = squash((no ? node.operand : node.left).getText(here.source)).replace(/[?!]/g, ""), at = joined(node), { parent } = at;
    if (no ? !SIGNED.test(wordsOf(of)) : !(/["']unauthenticated["']/.test(node.right.getText(here.source)) || (/^(?:null|undefined)$/.test(node.right.getText(here.source)) && SIGNED.test(wordsOf(of))))) return;
    if (!ts.isIfStatement(parent) || parent.expression !== at || !where(node)) return;
    // Refused in other words: asked all the same
    if (!TO_SIGN_IN.test(parent.thenStatement.getText(here.source))) { if ((refuses(node) || parent.elseStatement) && tells(node) && pressed(node)) { add(node, "signin press", `${handler(around(node).at(-1))} asks to sign in first`, "yes", "limit", { cut: "signin", sided: true, none: "no", as: "signin", subject: of }); return; } if (refuses(node)) for (const how of ["signin", "signin press"]) unread.add(`${around(node).join(" > ")}|${how}`); return; }
    // What a click does, and not the page
    const last = around(node).at(-1);
    if (pressed(node)) { add(node, "signin press", `${handler(last)} asks to sign in first`, "yes", "limit", { cut: "signin", sided: true, none: "no", as: "signin", subject: of }); return; }
    add(node, "signin", `${wordsOf(where(node).replace(/^(?:handle|on)(?=[A-Z])/, ""))} sign-in`, "needed", "limit", { cut: "signin", sided: true, none: "not needed", as: "signin", subject: of });
  }
  // if (!name.trim()) { toast.error("Name is required"); return; }
  function mustGive(node, asks = node.operand) {
    const of = squash(asks.getText(here.source)).replace(/\?\./g, ".").replace(/\.trim\(\)$|\.length$/, ""), words = subjectOf(of);
    // Not to be left empty, by a check of its own
    if (/^[\w.]+$/.test(of) && /\.trim\(\)$/.test(asks.getText(here.source)) && refuses(node)) softly.add(words);
    if (!/^[\w.]+$/.test(of) || !/[a-z]{3}/.test(words) || /\b(?:user|session|auth\w*|data|res|response|result|ok|id|client|token|ref|context|key|config|env|error|is|has|can|supabase|loading|mounted|open|ready|valid|success|current|profile)\b/.test(words) || (here.constants.has(rootIn(of)) && !/\.trim\(\)|\.get\(/.test(here.constants.get(rootIn(of)).getText(here.source))) || !refuses(node)) return;
    softly.add(words);
    if (!tells(node)) return;
    add(node, `given ${of}`, words, "required", "field", { cut: `required ${words}`, sided: true, none: "optional", as: "given", subject: of });
  }
  // const DAYS_SHOWN = 60, const FREE_CREDITS = 5: a number with a name of its
  // own, told where nothing it is held against tells it
  function named(node) {
    if (!ts.isIdentifier(node.name) || !(node.parent.flags & ts.NodeFlags.Const) || node.parent.parent.parent !== here.source || !here.constants.has(node.name.text)) return;
    const loud = /^[A-Z][A-Z\d]*(?:_[A-Z\d]+)+$/.test(node.name.text), words = wordsOf(node.name.text), value = code.valueOf(here, node.initializer)?.value;
    if (typeof value !== "number" || !/ /.test(words) || !(loud || COUNTS.test(words)) || LOOKS.test(words) || (unmet(words) && !/\b(?:days|weeks|months|years)\b/.test(words))) return;
    const { name, text } = measured(words, value, null, words, ts.isBinaryExpression(bare(node.initializer)));
    add(node, `const ${node.name.text}`, name, text, "limit", { at: { here, node: node.initializer }, cut: String(value), named: true });
  }
  // const GENDERS = ["Woman", "Man"] and [{ value: "ca", label: "Canada" }]:
  // what somebody picks from, where each is written as it is read
  function offered(node) {
    const list = bare(node.initializer);
    if (!ts.isIdentifier(node.name) || !(node.parent.flags & ts.NodeFlags.Const) || !list || !ts.isArrayLiteralExpression(list) || list.elements.length < 2 || list.elements.length > 400) return;
    const name = wordsOf(node.name.text), plain = list.elements.every((e) => ts.isStringLiteralLike(e));
    if (/\b(?:columns?|headers?|cols|tabs?|steps?|nav|menu|links?|routes?|stop ?words|domains|keywords|fonts|colou?rs|features|faqs?|testimonials|mocks?|demo|seeds?|prompts?|examples?|messages|cards|classes|keys)\b/.test(name)) return;
    const all = list.elements.map((e) => {
      e = bare(e);
      if (ts.isStringLiteralLike(e)) return plain && !/\b(?:options?|choices|types?|categories|genders?|sizes|levels|roles|countries|languages|status(?:es)?|reasons|sources|topics|departments|years|ethnicities|majors|schools)\b/.test(name) ? null : e.text;
      if (!ts.isObjectLiteralExpression(e)) return null;
      const of = (re) => { const p = e.properties.find((x) => ts.isPropertyAssignment(x) && re.test(x.name.getText(here.source).replace(/["']/g, ""))); return p ? code.valueOf(here, p.initializer)?.value : null; };
      return typeof of(/^(?:value|code)$/) === "string" ? of(/^(?:label|name|title|text)$/) : null;
    });
    if (!all.every((v) => typeof v === "string" && v.trim() && v.length <= 80)) return;
    const words = name.replace(/ (?:options?|choices|list|data|items|types?|values)$/, "").replace(/ies$/, "y").replace(/([^s])s$/, "$1");
    add(node, `list ${node.name.text}`, `${words} choices`, all.join(", "), "field", { at: { here, node: list }, cut: [...all].sort().join("\n"), list: all });
  }
  // const SHOW_BETA = false, where something is shown by it
  function flag(node) {
    const text = node.getText(here.source), name = ts.isIdentifier(node) ? node.text : node.name.text;
    if (!/^[A-Z][A-Z\d_]+$/.test(name) && !/^(?:show|enable|allow|feature)[A-Z]/.test(name) && !/^(?:FLAGS|FEATURES|flags|features)\./.test(text)) return;
    if (/debug|\bdev\b|\blog\b|mock|\btest\b|\bprod/.test(wordsOf(name))) return;
    const { parent } = joined(node), asks = (ts.isBinaryExpression(node.parent) && [K.AmpersandAmpersandToken, K.BarBarToken].includes(node.parent.operatorToken.kind)) || ts.isPrefixUnaryExpression(node.parent) || ((ts.isIfStatement(parent) || ts.isConditionalExpression(parent)) && (parent.expression ?? parent.condition) === joined(node));
    const of = asks && code.valueOf(here, node);
    if (typeof of?.value === "boolean") add(node, `flag ${text}`, wordsOf(name), of.value ? "on" : "off", "limit", { at: of.at });
  }
  // if (!confirm("Delete it?")) return
  function confirms(node) {
    if (!/^(?:window\.)?confirm$/.test(node.expression.getText(here.source)) || /function\s+confirm\b|\bconfirm\s*[,=}]/.test(here.source.text)) return;
    const of = around(node).at(-1);
    if (of) add(node, "confirm", `${wordsOf(of.replace(/^(?:handle|on)(?=[A-Z])/, ""))} asks first`, "yes", "limit", { sided: true, none: "no", as: "confirm", cut: "confirm" });
  }
  // <AlertDialogAction onClick={handleDelete}> asks before it does it
  function confirmed(tag) {
    if (!/^(?:AlertDialogAction|Popconfirm|ConfirmDialog|ConfirmButton|ConfirmModal|DeleteConfirmation\w*)$/.test(tag.tagName.getText(here.source))) return;
    const does = ["onClick", "onConfirm"].map((name) => attribute(tag, name)).find(Boolean), name = does && doneBy(does);
    if (name) add(tag, "confirm", `${handler(name)} asks first`, "yes", "limit", { sided: true, none: "no", as: "confirm", cut: "confirm", needs: name });
  }
  // onClick={handleArchive}, onClick={() => handleArchive(id)}
  function doneBy(attr) {
    let of = attr.initializer && ts.isJsxExpression(attr.initializer) ? bare(attr.initializer.expression) : null;
    if (of && ts.isArrowFunction(of) && !ts.isBlock(of.body)) of = bare(of.body);
    while (of && (ts.isVoidExpression(of) || ts.isAwaitExpression(of))) of = bare(of.expression);
    if (of && ts.isCallExpression(of)) of = /^handleSubmit$/.test(of.expression.getText(here.source)) && of.arguments[0] ? bare(of.arguments[0]) : bare(of.expression);
    return of && ts.isIdentifier(of) && !/^set[A-Z]/.test(of.text) ? of.text : null;
  }
  // What a button does, by the function it calls
  function does(tag, element) {
    const attr = attribute(tag, "onClick") ?? attribute(tag, "onSubmit"), name = attr && doneBy(attr), words = element && wordsIn(element);
    if (name && words && /button/i.test(tag.tagName.getText(here.source))) add(tag, `does ${words}`, `button “${short(words)}” does`, handler(name), "link", { at: { here, node: attr }, match: { k: "button", x: words }, does: name });
    else if (!name && !attr && words && idle(tag)) add(tag, `link ${words}`, `button “${short(words)}” leads to`, "nowhere", "link", { match: { k: "button", x: words } }), add(tag, `does ${words}`, `button “${short(words)}” does`, "nothing", "link", { match: { k: "button", x: words } });
    // Off until something is agreed to
    const off = attribute(tag, "disabled") ?? attribute(tag, "isDisabled"), wants = off?.initializer && ts.isJsxExpression(off.initializer) && off.initializer.expression ? wantedBy(off.initializer.expression) : { names: new Set(), vague: false }, until = [...wants.names];
    const paidFor = wants.names.has("a paid plan");
    // Held back by something else as well: that it is for those who pay is
    // told by itself
    if (words && paidFor && wants.vague) add(tag, `plan ${words}`, `“${short(words)}” works for`, "people who pay", "limit", { at: { here, node: off }, cut: "paid", sided: true, none: "everyone", as: "plan", subject: "", present: words });
    if (words && /button/i.test(tag.tagName.getText(here.source))) add(tag, `off ${words}`, `button “${short(words)}” is off until`, until.length ? until.join(" and ") : "never", "limit", { at: { here, node: off ?? tag }, off: true, cut: [...until].sort().join("\n"), vague: wants.vague });
  }
  // A button nothing is asked of: in no form, no link and no trigger round it
  function idle(tag) {
    if (!/^(?:button|Button)$/.test(tag.tagName.getText(here.source)) || tag.attributes.properties.some((p) => ts.isJsxSpreadAttribute(p) || /^(?:on[A-Z]\w*|asChild|href|to|as|form\w*|disabled|component|render)$/.test(p.name.getText(here.source)))) return false;
    // One that is all of its part sends the form it is put in, elsewhere
    if (attribute(tag, "type") && !ts.isJsxElement((ts.isJsxOpeningElement(tag) ? tag.parent : tag).parent)) return false;
    for (let at = (ts.isJsxOpeningElement(tag) ? tag.parent : tag).parent; at; at = at.parent) if (ts.isJsxElement(at) && /^(?:form|a)$|Form$|Link$|Trigger$|Close$|Action$|Cancel$/.test(at.openingElement.tagName.getText(here.source))) return false;
    return true;
  }
  // disabled={!name.trim() || !agreed}: what it waits for. vague: something
  // only the running app knows as well
  function wantedBy(node) {
    const names = new Set(), IDLE = /\b(?:loading|saving|pending|submitting|busy|deleting|sending|uploading|processing|fetching|creating|updating|disabled|mutating|in flight|working)\b/;
    let vague = false;
    const name = (of) => { const words = wordsOf(of.replace(/\?\./g, ".").replace(/\.trim\(\)$|\.length$/g, "").replace(/^(?:form|values|formData|data|state)\./, "")).replace(/^(?:is|has) /, ""); if (IDLE.test(words)) return; if (/(?:^| )valid$/.test(words) && !/^in/.test(words)) { names.add("the form is valid"); return; } if (/^(?:super )?(?:admin|owner|staff|moderator|editor)$/.test(words)) return; if (PAID.test(of.split(".").at(-1))) names.add("a paid plan"); else if (/^[a-z][a-z\d ]*$/.test(words) && !/\b(?:valid|ready|enabled|can|allowed|mounted|user|session|complete|changed|dirty|open)\b/.test(words)) names.add(words); else vague = true; };
    (function ask(n, no, depth) {
      n = bare(n);
      if (ts.isPrefixUnaryExpression(n) && n.operator === K.ExclamationToken) { ask(n.operand, !no, depth); return; }
      if (ts.isBinaryExpression(n) && [K.BarBarToken, K.AmpersandAmpersandToken].includes(n.operatorToken.kind)) { if ((n.operatorToken.kind === K.BarBarToken) !== no) { ask(n.left, no, depth); ask(n.right, no, depth); } else vague = true; return; }
      const text = squash(n.getText(here.source));
      if (no && ts.isIdentifier(n) && PAID.test(n.text)) { names.add("a paid plan"); return; }
      if (ts.isIdentifier(n) && here.constants.has(n.text) && depth < 3) { const from = bare(here.constants.get(n.text)); if (from && (ts.isBinaryExpression(from) || ts.isPrefixUnaryExpression(from)) || (from && ts.isIdentifier(from))) { ask(from, no, depth + 1); return; } if (from && [K.TrueKeyword, K.FalseKeyword].includes(from.kind)) return; }
      if (ts.isBinaryExpression(n)) {
        const [a, b] = [n.left, n.right].map((x) => squash(x.getText(here.source))), empty = /^(?:0|""|''|null|undefined)$/.test(b), unlike = isUnlike(n), like = [K.EqualsEqualsEqualsToken, K.EqualsEqualsToken].includes(n.operatorToken.kind);
        if (empty && ((like && !no) || ((unlike || (n.operatorToken.kind === K.GreaterThanToken && b === "0")) && no)) && /^[\w.?]+(?:\.trim\(\))?(?:\.length)?$/.test(a)) { name(a); return; }
        vague = true; return;
      }
      if (IDLE.test(wordsOf(text))) return;
      if (no && /^[\w.?]+(?:\.trim\(\))?$/.test(text)) name(text); else vague = true;
    })(node, false, 0);
    return { names, vague };
  }
  // toast.success("Saved"), setError("Too long"): what somebody is told, which
  // no picture shows
  function says(node) {
    const text = node.expression.getText(here.source), kind = /^(?:(?:sonner)?toast(?:\.(?:success|error|info|warning|message))?|alert|window\.alert|set\w*(?:Error|Message))$/.exec(text)?.[0], from = around(node).at(-1);
    if (!kind || !from || !node.arguments[0]) return;
    const given = bare(node.arguments[0]), more = ts.isObjectLiteralExpression(given) ? given.properties : ts.isObjectLiteralExpression(bare(node.arguments[1]) ?? given) ? bare(node.arguments[1]).properties : [], under = more.find((p) => ts.isPropertyAssignment(p) && p.name.getText(here.source) === "description")?.initializer;
    const of = ts.isObjectLiteralExpression(given) ? ["title", "description"].map((name) => given.properties.find((p) => ts.isPropertyAssignment(p) && p.name.getText(here.source) === name)?.initializer).find(Boolean) : given, words = of && code.valueOf(here, of);
    // One of several it may say, or one the server words: not to be told apart
    const catches = (() => { for (let at = node.parent; at; at = at.parent) { if (ts.isCatchClause(at)) return true; if (ts.isFunctionLike(at)) return false; } return false; })();
    if (typeof words?.value !== "string" && catches) { add(node, `says ${kind} failed`, `${handler(from)} says`, "", "field", { at: { here, node }, cut: "", vague: true, quiet: true, sided: false }); return; }
    if (typeof words?.value !== "string" || !/[a-z]{2}/i.test(words.value) || words.value.length > 160) return;
    // "Error" over "Your card was declined": both are read
    const also = under && under !== of ? code.valueOf(here, under)?.value : null, all = typeof also === "string" && also ? `${words.value.replace(/[.:]$/, "")}: ${also}` : words.value;
    // What it says where it fails is not what it says where it works
    let failed = false, some = "";
    for (let at = node.parent; at && !failed; at = at.parent) if (ts.isIfStatement(at)) some = " some"; else failed = ts.isCatchClause(at) || (ts.isCallExpression(at) && ts.isPropertyAccessExpression(at.expression) && at.expression.name.text === "catch");
    add(node, `says ${kind}${failed ? ` failed${some}` : ""}`, `${handler(from).replace(/^use /, "")} says`, `“${all.length > 80 ? `${all.slice(0, 79).trimEnd()}…` : all}”`, "field", { at: words.at, cut: all });
  }
  // errors.name = "Enter your name"
  function faulted(node) {
    const to = /^(?:new|next|form|field)?_?[eE]rr(?:or)?s?\.(\w+)$/.exec(node.left.getText(here.source))?.[1], words = to && node.operatorToken.kind === K.EqualsToken && code.valueOf(here, node.right)?.value;
    if (typeof words === "string" && /[a-z]{2}/i.test(words) && words.length <= 160) add(node, `fault ${to}`, `${wordsOf(to)} says`, `“${words}”`, "field", { at: { here, node: node.right }, cut: words });
  }
  // z.string().email("Enter a valid email"): what it says where it isn't.
  // One with a number in it is told by its limit
  function saysOf(node) {
    const { expression: call } = node;
    if (!ts.isPropertyAccessExpression(call) || !/^(?:min|max|email|url|nonempty|regex|length|required|refine|matches)$/.test(call.name.text) || !node.arguments.length) return;
    let at = call.expression, up = node;
    while (ts.isCallExpression(at) || ts.isPropertyAccessExpression(at)) at = at.expression;
    if (!/^(?:z|yup|Yup)$/.test(at.getText(here.source))) return;
    while (up.parent && !ts.isPropertyAssignment(up)) { if (ts.isStatement(up)) return; up = up.parent; }
    const last = bare(node.arguments.at(-1)), of = ts.isObjectLiteralExpression(last) ? last.properties.find((p) => ts.isPropertyAssignment(p) && /^(?:message|error)$/.test(p.name.getText(here.source)))?.initializer : last, words = of && ts.isStringLiteralLike(of) ? of.text : null;
    if (words && ts.isPropertyAssignment(up) && /\s|^[A-Z]/.test(words) && !/\d/.test(words) && words.length <= 160) add(node, `message ${up.name.getText(here.source)} ${call.name.text}`, `${wordsOf(up.name.getText(here.source).replace(/["']/g, ""))} says`, `“${words}”`, "field", { at: { here, node: of }, cut: words });
  }
  // useState("newest") kept as sort: what a page starts with
  const STARTS = /^(?:sort(?: ?(?:by|order|key|field|dir|direction))?|order(?: by)?|filter(?: by)?|(?:active |current |selected )?tab|view(?: mode)?|page size|per page|rows per page|status(?: filter)?|yearly|annual|is yearly|is annual|billing(?: period| cycle| interval)?|period|date range|range|layout)$/;
  function starts(node) {
    if (!ts.isVariableDeclaration(node) || !node.initializer) return;
    const from = bare(node.initializer), name = ts.isArrayBindingPattern(node.name) ? node.name.elements[0]?.name?.getText(here.source) : ts.isIdentifier(node.name) ? node.name.text : null, words = name && wordsOf(name);
    if (!words || !STARTS.test(words)) return;
    let of = null;
    if (ts.isCallExpression(from) && /^(?:React\.)?useState$/.test(from.expression.getText(here.source)) && from.arguments[0]) of = from.arguments[0];
    // searchParams.get("tab") ?? "overview"
    else if (ts.isBinaryExpression(from) && [K.QuestionQuestionToken, K.BarBarToken].includes(from.operatorToken.kind) && /arams\b.*(?:\.get\(|\.\w+$)/i.test(from.left.getText(here.source))) of = from.right;
    const value = of && code.valueOf(here, of);
    if (!value || !["string", "number", "boolean"].includes(typeof value.value) || value.value === "" || String(value.value).length > 40) return;
    add(node, `starts ${words}`, `${words.replace(/^is /, "")} starts as`, typeof value.value === "boolean" ? (value.value ? "on" : "off") : typeof value.value === "number" ? number(value.value) : value.value, "limit", { at: value.at });
  }
  // projects.sort((a, b) => b.price - a.price), .filter((p) => p.status === "active"), .slice(0, 5)
  function listed(node) {
    const { expression: call } = node;
    if (!ts.isPropertyAccessExpression(call) || !/^(?:sort|toSorted|filter|slice)$/.test(call.name.text)) return;
    let of = call.expression;
    while (ts.isCallExpression(of) && ts.isPropertyAccessExpression(of.expression)) of = of.expression.expression;
    if (ts.isArrayLiteralExpression(of) && of.elements.length === 1 && ts.isSpreadElement(of.elements[0])) of = of.elements[0].expression;
    of = bare(of); if (ts.isBinaryExpression(of)) of = bare(of.left);
    const words = ts.isIdentifier(of) || ts.isPropertyAccessExpression(of) ? wordsOf((ts.isIdentifier(of) ? of : of.name).text) : null, how = call.name.text;
    if (!words || !/[a-z]{3}/.test(words) || !/s$|data|list/.test(words) || !around(node).some((name) => /^(?:[A-Z]|use)/.test(name))) return;
    if (how === "slice") { const [from, to] = node.arguments.map((n) => code.valueOf(here, n)?.value); if (from === 0 && typeof to === "number" && to > 0 && ts.isNumericLiteral(node.arguments[1])) add(node, `first ${words}`, `${words} shown`, `first ${number(to)}`, "limit"); return; }
    const by = bare(node.arguments[0]), given = by && ts.isArrowFunction(by) && !ts.isBlock(by.body) ? bare(by.body) : null, [one, two] = by?.parameters?.map((p) => p.name.getText(here.source)) ?? [];
    if (!given || !one) return;
    if (how === "filter") {
      if (!ts.isBinaryExpression(given) || ![K.EqualsEqualsEqualsToken, K.ExclamationEqualsEqualsToken, K.EqualsEqualsToken, K.ExclamationEqualsToken].includes(given.operatorToken.kind)) return;
      const key = squash(given.left.getText(here.source)).replace(/\?/g, ""), value = code.valueOf(here, given.right)?.value;
      if (key.startsWith(`${one}.`) && typeof value === "string" && value && value.length < 40) add(node, `kept ${words}`, `${words} kept`, `${wordsOf(key.slice(one.length + 1))} ${isUnlike(given) ? "not " : ""}${value}`, "limit");
      return;
    }
    const text = squash(given.getText(here.source)).replace(/new Date\(([\w.?]+)\)(?:\.getTime\(\))?|Number\(([\w.?]+)\)/g, "$1$2").replace(/\?/g, ""), pair = /^\+?([\w.]+) - \+?([\w.]+)$/.exec(text) ?? /^([\w.]+)\.localeCompare\(([\w.]+)\)$/.exec(text);
    if (!pair || !two) return;
    const [, p, q] = pair, up = p.startsWith(`${one}.`) && q.startsWith(`${two}.`), down = p.startsWith(`${two}.`) && q.startsWith(`${one}.`), key = p.split(".").slice(1).join(".");
    if ((up || down) && key === q.split(".").slice(1).join(".")) { const field = wordsOf(key), ends = /localeCompare/.test(text) ? ["A to Z", "Z to A"] : /\b(?:at|date|time|day|created|updated)$/.test(field) ? ["oldest first", "newest first"] : ["lowest first", "highest first"]; add(node, `sorted ${words}`, `${words} sorted by`, `${field}, ${ends[up ? 0 : 1]}`, "limit"); }
  }
  // if (!profile.onboarded) return <Navigate to="/onboarding" />
  function held(node) {
    if (!ts.isIfStatement(node)) return;
    const last = lastOf(node.thenStatement), given = last && (ts.isReturnStatement(last) ? bare(last.expression) : ts.isExpressionStatement(last) ? bare(last.expression) : null);
    if (!given) return;
    let to = null;
    if (ts.isJsxSelfClosingElement(given) && /^(?:Navigate|Redirect)$/.test(given.tagName.getText(here.source))) { const attr = attribute(given, "to") ?? attribute(given, "href"); to = attr && address(attr)?.value; }
    else if (ts.isCallExpression(given) && Object.hasOwn(GOES, given.expression.getText(here.source)) && given.arguments[0]) to = code.addressOf(here, given.arguments[0])?.value;
    const from = around(node).find((name) => /^[A-Z]/.test(name)), test = bare(node.expression), no = ts.isPrefixUnaryExpression(test) && test.operator === K.ExclamationToken, of = no ? bare(test.operand) : test;
    if (!from || !leads(to) || TO_SIGN_IN.test(to) || !(ts.isIdentifier(of) || ts.isPropertyAccessExpression(of)) || !(around(node).length === 1 || inEffect(node))) return;
    const name = (ts.isIdentifier(of) ? of : of.name).text, words = wordsOf(name).replace(/^(?:is|has) | at$/g, "");
    if (PAID.test(name) || /^(?:is|can)_?(?:Super_?Admin|Admin|Owner|Staff|Moderator|Editor)$/i.test(name) || /\b(?:error|data|loading|result|id|item|post|project)\b/.test(words)) return;
    const signed = SIGNED.test(wordsOf(name));
    if (signed && no) return;
    add(node, `held ${to}`, `${wordsOf(from)} sends people to ${to}`, no ? `until ${words}` : signed ? "once signed in" : `once ${words}`, "limit", { sided: true, none: "never", as: "held", subject: "", cut: to });
  }
  // .refine((d) => d.password === d.confirmPassword), d.end >= d.start
  function agrees(node) {
    const { expression: call } = node, by = bare(node.arguments[0]), given = by && ts.isArrowFunction(by) && !ts.isBlock(by.body) ? bare(by.body) : null;
    if (!ts.isPropertyAccessExpression(call) || call.name.text !== "refine" || !given || !ts.isBinaryExpression(given)) return;
    const of = [given.left, given.right].map((n) => /^(?:new Date\()?([\w$]+)\??\.(\w+)\)?$/.exec(squash(n.getText(here.source)))), root = by.parameters[0]?.name.getText(here.source);
    if (of.some((x) => !x || x[1] !== root) || of[0][2] === of[1][2]) return;
    const [a, b] = of.map((x) => wordsOf(x[2])), kind = given.operatorToken.kind, order = { [K.GreaterThanToken]: [a, b, "more than"], [K.GreaterThanEqualsToken]: [a, b, "no less than"], [K.LessThanToken]: [b, a, "more than"], [K.LessThanEqualsToken]: [b, a, "no less than"] }[kind];
    if ([K.EqualsEqualsEqualsToken, K.EqualsEqualsToken].includes(kind)) { const [one, other] = /confirm|repeat|again|verify/i.test(a) ? [b, a] : [a, b]; add(node, `same ${[a, b].sort().join(" ")}`, `${one} must match ${other}`, "yes", "field", { sided: true, none: "no", as: "same", subject: "" }); }
    else if (order) add(node, `order ${[a, b].sort().join(" ")}`, `${order[0]} must be ${/\b(?:start|end|date|at|from|to|until|day|time)\b/.test(`${a} ${b}`) ? (order[2] === "more than" ? "after" : "no earlier than") : order[2]} ${order[1]}`, "yes", "field", { sided: true, none: "no", as: "same", subject: "" });
  }
  // user.email === "ana@acme.com"
  function letIn(node, one, other) {
    const of = squash(one.getText(here.source)).replace(/\?\./g, "."), value = code.valueOf(here, other)?.value;
    if (/(?:user|session|profile)\.(?:\w+\.)*email$/i.test(of) && typeof value === "string" && value.includes("@")) add(node, `emails ${of}`, "address let in", "1 address", "limit", { cut: value, other: "1 other address", unshown: true, sided: refuses(node), none: "any" });
  }
  // if (!/^\S+@\S+$/.test(email)) return setError("…"), and one that has to
  // be the same as another
  function matches(node) {
    const { expression: call } = node;
    if (!ts.isPropertyAccessExpression(call) || call.name.text !== "test" || node.arguments.length !== 1 || !ts.isPrefixUnaryExpression(node.parent) || !refuses(node)) return;
    const pattern = code.valueOf(here, call.expression), of = squash(node.arguments[0].getText(here.source)).replace(/\.trim\(\)$/, ""), words = subjectOf(of);
    if (pattern?.pattern && /^[\w.]+$/.test(of) && /[a-z]{2}/.test(words)) add(node, `pattern ${of}`, `${words} pattern`, pattern.value, "field", { at: pattern.at, plain: false, sided: true, as: "pattern", subject: of });
  }
  function exactly(node) {
    const [a, b] = [node.left, node.right].map((n) => squash(n.getText(here.source)));
    if (/^""$|^''$/.test(b) && !isNot(node)) { mustGive(node, node.left); return; }
    if (b === "0" && !isNot(node) && /\.length$/.test(a)) { mustGive(node, node.left); return; }
    if (!isNot(node) || !refuses(node)) return;
    const size = code.valueOf(here, node.right);
    if (/\.length$/.test(a) && typeof size?.value === "number" && size.value > 1) { const words = subjectOf(a); if (!/\(/.test(words)) add(node, `length ${a}`, words, number(size.value), "limit", { at: size.at, sided: true, as: "length", subject: a }); return; }
    if (/^[\w.]+$/.test(a) && /^[\w.]+$/.test(b) && [a, b].some((x) => /confirm|repeat|again|verify/i.test(x)) && tells(node)) { const [one, other] = [a, b].map(subjectOf); add(node, `same ${[a, b].sort().join(" ")}`, `${one} must match ${other}`, "yes", "field", { sided: true, none: "no", as: "same", subject: a }); }
  }
  // Where a query asks only for one's own, nobody else's is let in
  function ownOnly(node) {
    const near = (name) => /^(?:insert|create\w*|upsert|values|track|set|identify)$/.test(name);
    let key = null, value = null;
    if (ts.isPropertyAssignment(node)) [key, value] = [node.name.getText(here.source).replace(/["']/g, ""), node.initializer];
    else if (ts.isCallExpression(node) && node.arguments.length === 2 && /(?:^|\.)eq$/.test(node.expression.getText(here.source))) [key, value] = [node.arguments[0].getText(here.source).replace(/["']/g, "").split(".").at(-1), node.arguments[1]];
    if (!key || !WHOSE.test(key) || !MYSELF.test(squash(value.getText(here.source)).replace(/[?!]/g, ""))) return;
    for (let at = node.parent; at && !ts.isFunctionLike(at); at = at.parent) if ((ts.isCallExpression(at) && near(ts.isPropertyAccessExpression(at.expression) ? at.expression.name.text : at.expression.getText(here.source))) || (ts.isPropertyAssignment(at) && at.name.getText(here.source) === "data")) return;
    unread.add(`${around(node).join(" > ")}|whose `);
  }
  // useDropzone({ maxFiles: 3, maxSize: 5 * MB })
  function dropped(node) {
    if (!/^use(?:Dropzone|FileUpload|FilePicker|Upload)$/.test(node.expression.getText(here.source))) return;
    const of = bare(node.arguments[0]);
    if (of && ts.isObjectLiteralExpression(of)) for (const p of of.properties) if (ts.isPropertyAssignment(p) && /^(?:min|max)(?:Size|Files|Length)$|^maxFileSize$/.test(p.name.getText(here.source))) { const value = code.valueOf(here, p.initializer), name = p.name.getText(here.source); if (typeof value?.value === "number") add(node, `dropped ${name}`, wordsOf(name), /Size$/.test(name) ? inBytes(value.value) : number(value.value), "limit", { at: value.at, cut: value.value }); }
  }
  // TAX_RATE in a sum, PAGE_SIZE handed to a call
  function amount(node) {
    const { parent } = node, words = wordsOf(node.text);
    if (!AMOUNT.test(words) || unmet(words) || DRAWN.test(words)) return;
    const sum = ts.isBinaryExpression(parent) && [K.PlusToken, K.MinusToken, K.AsteriskToken, K.SlashToken].includes(parent.operatorToken.kind);
    if (!sum && !(ts.isCallExpression(parent) && parent.arguments.includes(node))) return;
    // In a comparison it is that one's limit
    for (let at = parent; at && !ts.isStatement(at) && !ts.isFunctionLike(at); at = at.parent) if (ts.isBinaryExpression(at) && ORDERED.has(at.operatorToken.kind)) return;
    const of = code.valueOf(here, node);
    if (typeof of?.value !== "number") return;
    const share = SHARE.test(words) && of.value > 0 && of.value < 1, { name, text } = share ? { name: words, text: `${number(of.value * 100)}%` } : measured(words, of.value, null, words);
    add(node, `amount ${node.text}`, name, text, "limit", { at: of.at, cut: of.value });
  }
  // setQuantity((q) => Math.min(q + 1, 10))
  function capped(node) {
    const how = /^Math\.(min|max)$/.exec(node.expression.getText(here.source))?.[1];
    if (!how || node.arguments.length !== 2) return;
    let up = node.parent;
    while (up && !(ts.isCallExpression(up) && ts.isIdentifier(up.expression) && /^set[A-Z]/.test(up.expression.text))) { if (ts.isBlock(up)) return; up = up.parent; }
    const of = node.arguments.map((n) => code.valueOf(here, n)).filter((v) => typeof v?.value === "number"), words = up && wordsOf(up.expression.text.slice(3));
    if (of.length !== 1 || !words || UNMET.test(words) || (how === "max" && of[0].value <= 1)) return;
    add(node, `cap ${words} ${how}`, `${words} ${how === "min" ? "max" : "min"}`, number(of[0].value), "limit", { at: of[0].at });
  }
  // The routes a guard stands round, by their paths, or the part it holds
  const slashed = (path) => `/${path.replace(/^\/+/, "")}`;
  const pathOf = (tag) => { const of = tag.attributes.properties.find((p) => ts.isJsxAttribute(p) && p.name.getText(here.source) === "path"), to = of?.initializer && (ts.isStringLiteral(of.initializer) ? of.initializer.text : code.valueOf(here, of.initializer.expression)?.value); return typeof to === "string" ? slashed(to) : null; };
  function guards(tag) {
    const own = ts.isJsxSelfClosingElement(tag) ? tag : tag.parent;
    for (let at = own.parent, below = own; at; below = at, at = at.parent) {
      const open = ts.isJsxElement(at) ? at.openingElement : ts.isJsxSelfClosingElement(at) ? at : null;
      if (open && /Route$/.test(open.tagName.getText(here.source))) {
        const path = pathOf(open);
        if (path) return [path];
        const paths = [];
        (function walk(n) { if (n === below) return; if (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) { const to = pathOf(n); if (to) paths.push(to); } ts.forEachChild(n, walk); })(at);
        return paths.slice(0, 30);
      }
      // { path: "/admin", element: <Guard>…</Guard> }
      if (ts.isObjectLiteralExpression(at)) { const to = at.properties.find((p) => ts.isPropertyAssignment(p) && p.name.getText(here.source) === "path"), of = to && code.valueOf(here, to.initializer)?.value; return typeof of === "string" ? [slashed(of)] : []; }
    }
    const held = [];
    (function walk(n) { const open = ts.isJsxElement(n) ? n.openingElement : ts.isJsxSelfClosingElement(n) ? n : null; if (open && n !== own && /^[A-Z]/.test(open.tagName.getText(here.source))) { held.push(open.tagName.getText(here.source)); return; } ts.forEachChild(n, walk); })(own);
    return held.slice(0, 1);
  }
  const called = (at) => (at.startsWith("/") ? at : wordsOf(at));
  const textsIn = (node) => { const list = bare(node), one = code.valueOf(here, list); return typeof one?.value !== "string" ? (list && ts.isPropertyAccessExpression(list) && ts.isIdentifier(list.expression) && /^[A-Z]/.test(list.expression.text) ? [list.name.text] : []) : one.at.node && ts.isArrayLiteralExpression(one.at.node) ? one.value.split(", ") : [one.value]; };
  function equality(node) {
    if (![K.EqualsEqualsEqualsToken, K.EqualsEqualsToken, K.ExclamationEqualsEqualsToken, K.ExclamationEqualsToken].includes(node.operatorToken.kind)) return;
    whose(node);
    signIn(node);
    exactly(node);
    letIn(node, node.left, node.right);
    for (const [one, other] of [[node.left, node.right], [node.right, node.left]]) if (ts.isIdentifier(bare(one)) || ts.isPropertyAccessExpression(bare(one))) who(node, squash(one.getText(here.source)), textsIn(other));
  }
  function asksWho(node) {
    const call = node.expression, name = ts.isIdentifier(call) ? call.text : ts.isPropertyAccessExpression(call) ? call.name.text : "";
    if (name === "includes" && ts.isPropertyAccessExpression(call) && node.arguments.length === 1) {
      const given = squash(node.arguments[0].getText(here.source)).replace(/\?\./g, "."), list = code.valueOf(here, call.expression), many = typeof list?.value === "string" ? list.value.split(", ") : [];
      // ["image/png", "image/jpeg"].includes(file.type)
      if (/\btype$/i.test(given) && many.length && many.every((v) => /^[\w-]+\/[\w.+*-]+$/.test(v))) add(node, `types ${given}`, `${subjectOf(given)}s`, many.join(", "), "limit", { at: list.at, cut: [...many].sort().join("\n") });
      // Whose addresses are let in: how many, and never which
      else if (/\bemail$/i.test(given) && many.length && many.every((v) => /@/.test(v))) add(node, `emails ${given}`, wordsOf(call.expression.getText(here.source)), `${many.length} ${many.length === 1 ? "address" : "addresses"}`, "limit", { cut: [...many].sort().join("\n"), other: `${many.length} other ${many.length === 1 ? "address" : "addresses"}`, unshown: true });
      // Either way round: user.roles.includes("admin")
      who(node, squash(node.arguments[0].getText(here.source)), textsIn(call.expression));
      who(node, squash(call.expression.getText(here.source)), textsIn(node.arguments[0]));
    } else if (ASKS_WHO.test(name) || (name === "can" && node.arguments.length)) asked(node, name, /permission|^can$/i.test(name) ? "permission checked" : "role checked", node.arguments.flatMap(textsIn));
  }
  // <RequireRole role="admin">, never role="button" of a plain tag
  function gate(tag) {
    const kind = tag.tagName.getText(here.source);
    if (/^[a-z]/.test(kind)) return;
    let role = false;
    // <AdminRoute>, <ProtectedRoute adminOnly>
    const staff = FOR_STAFF.exec(kind), only = GATE.test(kind) ? tag.attributes.properties.find((p) => ts.isJsxAttribute(p) && /^(?:admin|owner|staff)Only$|^requires?(?:Admin|Owner|Staff)$/.test(p.name.getText(here.source)) && !/false/.test(p.initializer?.getText(here.source) ?? "")) : null;
    // Round buttons, and no page: who they are shown to
    const own = ts.isJsxSelfClosingElement(tag) ? null : tag.parent, round = own && !guards(tag).some((one) => one.startsWith("/")) ? pressedIn(own) : new Set();
    if (staff || only) { role = true; const value = wordsOf(staff ? staff[1] ?? staff[2] : only.name.getText(here.source).replace(/Only$|^requires?/g, "")); if (round.size) show(tag, round, null, [value]); else for (const one of guards(tag)) asked(tag, `gate role ${one}`, `${called(one)} role checked`, [value], { needs: one, lone: true }); }
    for (const p of tag.attributes.properties) if (ts.isJsxAttribute(p) && p.initializer) {
      const name = p.name.getText(here.source);
      if (!GIVES_WHO.test(name) && !(GATE.test(kind) && /^(?:role|permission)$/.test(name))) continue;
      role = true;
      const at = guards(tag), values = textsIn(ts.isStringLiteral(p.initializer) ? p.initializer : p.initializer.expression), words = `${wordsOf(name).replace(/^(?:allowed|required?) /, "")} checked`;
      if (round.size && !/permission/i.test(name) && values.length) { show(tag, round, null, values); continue; }
      for (const one of at.length ? at : [null]) asked(tag, `gate ${/permission/i.test(name) ? "permission" : "role"} ${one ?? kind}`, one ? `${called(one)} ${words}` : words, values, { needs: one, lone: true });
    }
    if (SIGNS_IN.test(kind) || role) for (const one of guards(tag)) {
      if (role) unread.add(`${around(tag).join(" > ")}|signin ${one}`);
      else add(tag, `signin ${one}`, `${called(one)} sign-in`, "needed", "limit", { cut: "signin", sided: true, none: "not needed", as: "signin", needs: one, subject: one });
    }
  }
  function measured(called, value, unit, about, sum = false) {
    let name = called;
    // MAX_UPLOAD_MB * 1024 * 1024 is in bytes, and TRIAL_DAYS * 86400000 no days
    if (sum && !unit) {
      const [named, its] = NAMED_UNITS.find(([of]) => of.test(name) && name.replace(of, "")) ?? [];
      const by = { days: [864e5, 86400], hours: [36e5, 3600], minutes: [6e4, 60] }[its]?.find((n) => value >= n && Number.isInteger(value / n * 10));
      if (named) return { name: name.replace(named, ""), text: /B$/.test(its) ? inBytes(value) : by ? `${number(value / by)} ${its}` : number(value) };
    }
    for (const [named, its] of NAMED_UNITS) if (named.test(name) && name.replace(named, "")) { name = name.replace(named, ""); unit ??= its; break; }
    if (unit) return { name, text: unit === "%" ? `${number(value)}%` : `${number(value)} ${value === 1 ? unit.replace(/s$/, "") : unit}` };
    const bytes = BYTES.test(name) || (value >= 1000 && SIZED.test(about) && OF_FILE.test(about));
    return { name: name.replace(BYTES, ""), text: bytes ? inBytes(value) : number(value) };
  }

  // Whether a file's own constant is only ever read as a type: typeof Row
  const onlyTypes = new Map();
  function typesAlone(name) {
    if (!onlyTypes.has(name)) onlyTypes.set(name, (() => {
      let typed = 0, used = 0;
      (function walk(n) { if (ts.isIdentifier(n) && n.text === name && !ts.isVariableDeclaration(n.parent) && !(ts.isPropertyAccessExpression(n.parent) && n.parent.name === n) && !ts.isTypeAliasDeclaration(n.parent) && !ts.isTypeReferenceNode(n.parent)) { if (ts.isTypeQueryNode(n.parent)) typed++; else used++; } ts.forEachChild(n, walk); })(here.source);
      return typed > 0 && !used;
    })());
    return onlyTypes.get(name);
  }
  // notes: z.string(), with no limit of its own: "none", for the version that
  // gives it one, whether it has to be given, and what it may be. The whole
  // chain is written there, so none is certain
  const HAS = { max: /^(?:max|lt|lte|length|negative|nonpositive)$/, min: /^(?:min|gt|gte|length|nonempty|positive|nonnegative)$/ };
  function schemaField(node) {
    // const Row = z.object({ … }), used for its type alone: nobody is asked
    let top = node; while (top.parent && !ts.isSourceFile(top.parent)) top = top.parent;
    if (ts.isVariableStatement(top) && !top.modifiers?.length) { const name = top.declarationList.declarations[0].name; if (ts.isIdentifier(name) && typesAlone(name.text)) return; }
    // .output(z.object({ … })): what it answers with, which nobody gives
    for (let up = node.parent; up; up = up.parent) if ((ts.isCallExpression(up) && ts.isPropertyAccessExpression(up.expression) && /^(?:output|returns)$/.test(up.expression.name.text) && up.arguments.some((arg) => arg.pos <= node.pos && arg.end >= node.end)) || (ts.isPropertyAssignment(up) && up.name.getText(here.source) === "output") || (ts.isVariableDeclaration(up) && /(?:output|response|result)(?:_?schema)?$/i.test(up.name.getText(here.source)))) return;
    // z.object({ notes: noteText, ...shared }): fields asked for, written elsewhere
    const all = node.arguments[0] && bare(node.arguments[0]);
    if (/^(?:z|yup|Yup)\.(?:object|strictObject|looseObject)$|\.(?:extend|shape)$/.test(node.expression.getText(here.source)) && all && ts.isObjectLiteralExpression(all)) {
      const path = [], scope = around(all).join(" > ");
      for (let up = node; up; up = up.parent) if (ts.isPropertyAssignment(up) || ts.isVariableDeclaration(up)) path.unshift(up.name.getText(here.source));
      for (const p of all.properties) {
        if (ts.isPropertyAssignment(p) && /^(?:z|yup|Yup)\b/.test(p.initializer.getText(here.source))) continue;
        unread.add(ts.isSpreadAssignment(p) ? `${scope}|${path[0]} *` : `${scope}|${[...path, p.name.getText(here.source)].join(".")} required`);
      }
    }
    if (ts.isPropertyAccessExpression(node.parent) || !ts.isPropertyAssignment(node.parent)) return;
    const calls = [];
    let at = node, first = null;
    while (ts.isCallExpression(at) && ts.isPropertyAccessExpression(at.expression)) { calls.push(at.expression.name.text); first = at; at = at.expression.expression; }
    if (!ts.isIdentifier(at) || !/^(?:z|yup|Yup)$/.test(at.text) || !first || /^(?:is|then|otherwise)$/.test(node.parent.name.getText(here.source))) return;
    // What yup asks for need not be given, unless it says so
    const loose = at.text !== "z";
    if (!filledIn(node)) {
      // DATABASE_URL: z.string().optional(), of the app's own settings
      const key = node.parent.name.getText(here.source).replace(/["']/g, "");
      if (/^[A-Z][A-Z\d_]+$/.test(key) && !calls.some((name) => /^(?:pipe|transform|and|or|preprocess|catch)$/.test(name))) add(node, `setting ${key}`, `App setting ${key}`, calls.some((name) => /^(?:optional|nullish|default)$/.test(name)) ? "optional" : "required", "field", { at: { here, node }, cut: `${calls.some((name) => /^(?:optional|nullish|default)$/.test(name)) ? "optional" : "required"} ${key}`, sided: true, none: "not asked for", as: "asked", ...(rootNamed(node) ? { needs: rootNamed(node) } : {}) });
      return;
    }
    const path = [], words = wordsOf(node.parent.name.getText(here.source).replace(/["']/g, "")), about = calls.at(-1);
    for (let up = node.parent; up; up = up.parent) if (ts.isPropertyAssignment(up) || ts.isVariableDeclaration(up)) path.unshift(up.name.getText(here.source));
    const place = { at: { here, node } }, given = (loose ? !calls.includes("required") : calls.some((name) => /^(?:optional|nullish|default)$/.test(name))) ? "optional" : "required";
    // One more field of a schema that was there: it is asked for now
    if (!calls.some((name) => /^(?:pipe|transform|and|or|preprocess|catch)$/.test(name))) add(node, `${path.join(".")} required`, words, given, "field", { ...place, cut: `${given} ${words}`, sided: true, none: "not asked for", as: "asked", needs: path[0] });
    else unread.add(`${around(node).join(" > ")}|${path.join(".")} required`);
    if (about === "boolean" || about === "literal") { const only = about === "literal" ? code.valueOf(here, first.arguments[0])?.value : null; if (about === "boolean" || only === true) add(node, `${path.join(".")} ticked`, `${words} must be ticked`, only === true ? "yes" : "no", "field", place); }
    for (let up = node; ts.isCallExpression(up); up = up.expression.expression) if (up.expression.name?.text === "default" && up.arguments[0]) { const of = code.valueOf(here, up.arguments[0]); if (of && String(of.value).trim() && String(of.value).length <= 60) add(node, `${path.join(".")} default`, `${words} default`, typeof of.value === "number" ? number(of.value) : String(of.value), "field", { at: of.at }); }
    if (about === "number") { const bound = calls.find((name) => /^(?:positive|nonnegative)$/.test(name)); if (bound) add(node, `${path.join(".")} min`, `${words} min`, bound === "positive" ? "more than 0" : "0", "limit", place); }
    if (about === "string" && calls.includes("nonempty")) add(node, `${path.join(".")} min`, `${words} min length`, "1", "limit", place);
    if (about === "enum") {
      const given = code.valueOf(here, first.arguments[0]);
      if (typeof given?.value === "string") add(node, `${path.join(".")} choices`, `${words} choices`, given.value, "field", { at: given.at, cut: given.value.split(", ").sort().join("\n") });
      return;
    }
    // z.string().email() and z.email() ask the same
    if ((about === "string" || FORMATS.test(about)) && !/^(?:date|time)$/.test(about)) {
      const format = calls.find((name) => FORMATS.test(name)), regex = [];
      for (let up = node; ts.isCallExpression(up); up = up.expression.expression) if (up.expression.name?.text === "regex" && up.arguments[0]) regex.unshift(code.valueOf(here, up.arguments[0])?.value ?? null);
      add(node, `${path.join(".")} format`, `${words} format`, format ?? "any", "field", place);
      if (!regex.includes(null)) add(node, `${path.join(".")} pattern`, `${words} pattern`, regex.length ? regex.join(" and ") : "none", "field", { ...place, plain: false });
    }
    if (!["string", "number", "array"].includes(about) || unmetField(words) || calls.some((name) => /^(?:pipe|transform|and|or)$/.test(name))) return;
    for (const rule of ["min", "max"]) if (!calls.some((name) => HAS[rule].test(name))) add(node, `${path.join(".")} ${rule}`, `${words} ${rule}${{ string: " length", array: " items" }[about] ?? ""}`, "none", "limit", place);
  }
  const rootNamed = (node) => { let name = null; for (let up = node.parent; up; up = up.parent) if (ts.isVariableDeclaration(up) && ts.isIdentifier(up.name)) name = up.name.text; return name; };
  // Not what the app's settings or a model's tool are made of
  // extract({ system, schema: draftSchema }), zodResponseFormat(draftSchema),
  // { system, parse: (input) => draftSchema.parse(input) }: the shape an AI
  // model answers in, which nobody fills in
  const answered = new Map();
  function modelAnswers(name) {
    if (!answered.has(name)) answered.set(name, (() => {
      let found = false;
      const named = (n) => { let is = false; (function walk(at) { if (is) return; if (ts.isIdentifier(at) && at.text === name) is = true; else ts.forEachChild(at, walk); })(n); return is; };
      (function walk(n) {
        if (found) return;
        if (ts.isCallExpression(n) && /(?:^|\.)(?:zod(?:Response|Text|Output)Format|betaZod\w+|withStructuredOutput)$/.test(n.expression.getText(here.source)) && n.arguments.some(named)) found = true;
        else if (ts.isObjectLiteralExpression(n)) { const key = (p) => p.name?.getText(here.source) ?? "", all = n.properties; if (all.some((p) => /^(?:system(?:Prompt|Instruction)?|prompt|messages|instructions)$/.test(key(p))) && all.some((p) => /^(?:schema|(?:response|output|zod|result)_?(?:schema|format)|output|parse|validate)$/i.test(key(p)) && named(p))) found = true; }
        if (!found) ts.forEachChild(n, walk);
      })(here.source);
      return found;
    })());
    return answered.get(name);
  }
  function filledIn(node) {
    for (let at = node.parent; at; at = at.parent) {
      if (ts.isPropertyAssignment(at) && /^["']?[A-Z][A-Z\d_]+["']?$/.test(at.name.getText(here.source))) return false;
      if (ts.isCallExpression(at) && /(?:^|\.)(?:createEnv|tool|defineTool|registerTool|generateObject|streamObject)$/.test(at.expression.getText(here.source))) return false;
      if (ts.isVariableDeclaration(at)) { const name = at.name.getText(here.source); return !/^env|env$|env(?:Schema|Vars)|response/i.test(name) && !modelAnswers(name); }
    }
    return true;
  }
  // z.string().max(10): the thing is the property it is given to
  function validator(node) {
    const { expression: call } = node;
    if (!ts.isPropertyAccessExpression(call) || !Object.hasOwn(VALIDATORS, call.name.text) || !node.arguments.length) return;
    const calls = [];
    for (let at = call.expression; at; at = ts.isCallExpression(at) ? at.expression : ts.isPropertyAccessExpression(at) ? at.expression : null) if (ts.isPropertyAccessExpression(at)) calls.push(at.name.text);
    const about = calls.filter((name) => ABOUT.test(name)).at(0), given = about && code.valueOf(here, node.arguments[0]);
    if (typeof given?.value !== "number") return;
    let at = node;
    while (at.parent && !ts.isPropertyAssignment(at.parent) && !ts.isVariableDeclaration(at.parent) && !ts.isFunctionLike(at.parent)) at = at.parent;
    const holder = at.parent && !ts.isFunctionLike(at.parent) ? at.parent.name.getText(here.source).replace(/["']/g, "") : null;
    if (!holder) return;
    const rule = VALIDATORS[call.name.text], path = [];
    for (let up = at.parent; up; up = up.parent) if (ts.isPropertyAssignment(up) || ts.isVariableDeclaration(up)) path.unshift(up.name.getText(here.source));
    const words = wordsOf(holder), length = about === "string" && !/length/.test(rule) ? " length" : "", of = about === "array" ? " items" : "";
    const { name, text } = measured(`${words} ${rule}${length}${of}`, given.value, null, `${words} ${given.name ? wordsOf(given.name) : ""}`);
    if (!unmetField(words)) add(node, `${path.join(".")} ${rule}`, name, text, "limit", { at: given.at });
  }

  // <input maxLength={10}>, register("name", { maxLength: 10 })
  const attribute = (tag, name) => tag.attributes.properties.find((p) => ts.isJsxAttribute(p) && p.name.getText(here.source) === name);
  const given = (attr) => (!attr ? null : !attr.initializer ? { value: true, at: { here, node: attr } } : ts.isStringLiteral(attr.initializer) ? { value: attr.initializer.text, at: { here, node: attr.initializer } } : code.valueOf(here, attr.initializer.expression));
  const written = (attr) => { const of = given(attr)?.value; return typeof of === "string" ? squash(of) : null; };
  const wordsIn = (node) => squash(node.children?.map((c) => (ts.isJsxText(c) ? c.text : ts.isJsxElement(c) ? wordsIn(c) : ts.isJsxExpression(c) && c.expression && ts.isStringLiteral(c.expression) ? c.expression.text : ts.isJsxExpression(c) ? keyed(c.expression) : ts.isJsxSelfClosingElement(c) ? written(attribute(c, "primary")) ?? "" : "")).join(" ") ?? "");
  // {t("nav.sign_up")}: no words, but a key that says which
  const keyed = (n) => (n && ts.isCallExpression(n) && /^(?:t|i18n\.t|\$t|translate|intl\.formatMessage)$/.test(n.expression.getText(here.source)) && n.arguments[0] && ts.isStringLiteralLike(n.arguments[0]) && /^[\w.:-]+$/.test(n.arguments[0].text) ? wordsOf(n.arguments[0].text.split(/[.:]/).at(-1)) : "");
  const labels = new Map();
  (function walk(node) {
    if (ts.isJsxElement(node) && /^(?:label|.*Label)$/.test(node.openingElement.tagName.getText(here.source))) {
      const name = written(attribute(node.openingElement, "htmlFor")), words = wordsIn(node);
      if (name && words) labels.set(name, words);
    }
    ts.forEachChild(node, walk);
  })(here.source);
  function labelOf(tag) {
    const id = written(attribute(tag, "id")), name = written(attribute(tag, "name")), own = written(attribute(tag, "label")) ?? written(attribute(tag, "aria-label"));
    let round = null;
    for (let at = tag.parent; at && !ts.isFunctionLike(at) && !round; at = at.parent) if (ts.isJsxElement(at) && /^(?:label|.*Label)$/.test(at.openingElement.tagName.getText(here.source))) round = wordsIn(at);
    const label = own ?? labels.get(id) ?? labels.get(name) ?? round, plain = name ?? id;
    if (!plain && !label) {
      // <FormField name="bio">, a label beside it, what it holds, its hint
      let held = null, beside = null;
      for (let at = tag.parent; at && !held; at = at.parent) { const open = ts.isJsxElement(at) ? at.openingElement : ts.isJsxSelfClosingElement(at) ? at : null; if (open && /^(?:FormField|Controller|Field)$/.test(open.tagName.getText(here.source))) held = written(attribute(open, "name")); }
      const own = ts.isJsxSelfClosingElement(tag) ? tag : tag.parent, box = own.parent;
      if (ts.isJsxElement(box)) { const near = box.children.filter((c) => ts.isJsxElement(c) && /^(?:label|.*Label)$/.test(c.openingElement.tagName.getText(here.source))), fields = box.children.filter((c) => FIELD_TAG.test((ts.isJsxElement(c) ? c.openingElement : ts.isJsxSelfClosingElement(c) ? c : null)?.tagName.getText(here.source) ?? "")); if (near.length === 1 && fields.length === 1) beside = wordsIn(near[0]).replace(/[\s:*]+$/, ""); }
      const value = attribute(tag, "value")?.initializer, of = value && ts.isJsxExpression(value) && value.expression && /^[\w.]+$/.test(value.expression.getText(here.source)) ? subjectOf(value.expression.getText(here.source)) : null, hint = written(attribute(tag, "placeholder")), words = beside || (held ? wordsOf(held) : null) || of || hint;
      return { key: held ?? of ?? words, words, shown: false };
    }
    // Only a label a person reads names the field on the page
    return { key: plain ?? label, words: label ? label.replace(/[\s:*]+$/, "") : plain ? wordsOf(plain) : written(attribute(tag, "placeholder")), shown: !!label };
  }
  const ruleText = (rule, value) => (value === null ? "none" : rule === "accept" ? String(value).split(/\s*,\s*/).join(", ") : typeof value === "number" ? number(value) : typeof value === "string" && /^\d+$/.test(value) ? value : String(value));
  // rules(rule): its value, null where it has none, undefined where only the
  // running app knows. placeOf(rule): where it is written
  function field(node, label, rules, placeOf, by = null) {
    if (!label.key || !label.words) return;
    const match = label.shown ? { k: "field", l: label.words } : null;
    for (const [rule, words] of Object.entries(FIELD_RULES)) {
      const of = rules(rule);
      if (of === undefined) continue;
      const more = { at: placeOf(rule), match, plain: rule !== "pattern", by, gone: of === null };
      if (rule === "required") add(node, `${label.key} ${rule}`, label.words, of === null || of === false ? "optional" : "required", "field", more);
      else {
        const size = /Size$/.test(rule) && typeof of === "number" ? inBytes(of) : null;
        add(node, `${label.key} ${rule}`, `${label.words} ${words}`, size ?? ruleText(rule, of), "field", { ...more, ...(rule === "accept" && typeof of === "string" ? { cut: of.split(/\s*,\s*/).sort().join("\n") } : {}) });
      }
    }
  }
  function jsxField(tag) {
    const name = tag.tagName.getText(here.source);
    if (!FIELD_TAG.test(name) || /^(?:submit|button|reset|hidden|image)$/.test(written(attribute(tag, "type")) ?? "")) return;
    // What is spread on it may hold any of them
    const open = tag.attributes.properties.some((p) => ts.isJsxSpreadAttribute(p));
    field(tag, labelOf(tag), (rule) => { const attr = attribute(tag, rule); return attr ? given(attr)?.value : open ? undefined : null; },
      (rule) => { const attr = attribute(tag, rule); return attr ? given(attr)?.at ?? { here, node: attr } : { here, node: tag }; }, name);
    // What it takes: anything, or an email address
    const type = attribute(tag, "type"), label = labelOf(tag), of = type ? written(type) : open ? null : "text";
    if (/input$/i.test(name) && of && label.key && label.words && !/^(?:checkbox|radio|file|range|color|password)$/.test(of)) add(tag, `${label.key} type`, `${label.words} format`, TYPED.test(of) ? of : "any", "field", { at: { here, node: type ?? tag }, match: label.shown ? { k: "field", l: label.words } : null, by: name, gone: !type });
  }
  // A form a schema checks says none of it where its fields are
  const resolved = /\bresolver\s*[:,}]|\w+Resolver\s*\(/.test(here.source.text);
  function registered(node) {
    if (!ts.isIdentifier(node.expression) || node.expression.text !== "register" || !node.arguments[0] || !ts.isStringLiteral(node.arguments[0])) return;
    const name = node.arguments[0].text, options = bare(node.arguments[1]);
    if (options && !ts.isObjectLiteralExpression(options)) return;
    const option = (rule) => {
      const one = options?.properties.find((p) => p.name?.getText(here.source) === rule);
      if (!one) return null;
      const initial = bare(one.initializer), value = initial && ts.isObjectLiteralExpression(initial) ? initial.properties.find((p) => p.name?.getText(here.source) === "value")?.initializer : initial;
      return { one, value };
    };
    // A name in the code is no label on the page
    field(node, { key: name, words: wordsOf(name), shown: false }, (rule) => {
      const found = option(rule);
      if (!found) return resolved ? undefined : null;
      const { value } = found;
      // required: "Please give a name"
      const of = value && code.valueOf(here, value)?.value;
      return rule === "required" && typeof of === "string" ? !!of : of;
    }, (rule) => { const { one, value } = option(rule) ?? {}; return (value && code.valueOf(here, value)?.at) ?? { here, node: one ?? node }; });
  }

  // Where a link, button or redirect leads
  const leads = (value) => typeof value === "string" && /^(?:\/(?!\/)|https?:|mailto:|tel:|#)/.test(value);
  const address = (attr) => (!attr?.initializer ? null : ts.isStringLiteral(attr.initializer) ? given(attr) : code.addressOf(here, attr.initializer.expression));
  const short = (words) => (words.length > 40 ? `${words.slice(0, 39).trimEnd()}…` : words);
  function link(tag, element) {
    does(tag, element);
    // <SignIn afterSignInUrl="/dashboard">: where it goes once that is done
    for (const attr of tag.attributes.properties) if (ts.isJsxAttribute(attr) && /^(?:after\w*Url|redirectUrl|redirectTo|callbackUrl|(?:fallback|force)RedirectUrl|(?:signIn|signUp)(?:Fallback|Force)?RedirectUrl)$/.test(attr.name.getText(here.source))) {
      const to = address(attr);
      if (leads(to?.value)) add(tag, `then ${attr.name.getText(here.source)}`, `${wordsOf(tag.tagName.getText(here.source))}, ${wordsOf(attr.name.getText(here.source)).replace(/ url$/, "")}, leads to`, to.value, "link", { at: to.at });
    }
    for (const name of ["href", "to", "action"]) {
      const attr = attribute(tag, name), to = attr && address(attr)?.value;
      if (!leads(to) || (name === "action" && tag.tagName.getText(here.source) !== "form")) continue;
      const kind = tag.tagName.getText(here.source), words = (element && wordsIn(element)) || written(attribute(tag, "aria-label")) || written(attribute(tag, "title"));
      if (kind === "link") return;
      const at = address(attr).at, button = /button/i.test(kind);
      if (/^(?:Navigate|Redirect)$/.test(kind)) { const [where] = around(tag).slice(-1); if (where) add(tag, "redirect tag", `${wordsOf(where)} leads to`, to, "link", { at, match: { page: true } }); }
      else if (words && name === "action") add(tag, `sends ${words}`, `form “${short(words)}” sends to`, to, "link", { at });
      else if (words) add(tag, `link ${words}`, `${button ? "button" : "link"} “${short(words)}” leads to`, to, "link", { at, match: { k: button ? "button" : "link", x: words } });
      return;
    }
  }
  // Where a call sends somebody: from the button it is written on, by its
  // words, from an effect of the page, or from the function it is in
  function goesTo(node, to) {
    let tag = null, effect = false;
    for (let at = node.parent; at; at = at.parent) {
      if (ts.isCallExpression(at) && /(?:^|\.)use(?:Layout)?Effect$/.test(at.expression.getText(here.source))) { effect = true; break; }
      if (ts.isJsxAttribute(at)) { tag = at.parent.parent; break; }
      if (ts.isFunctionLike(at) && !ts.isJsxExpression(at.parent) && !(ts.isCallExpression(at.parent) && /ffect$/.test(at.parent.expression.getText(here.source)))) break;
    }
    if (tag) {
      const words = (ts.isJsxOpeningElement(tag) && wordsIn(tag.parent)) || written(attribute(tag, "aria-label")) || written(attribute(tag, "title")), button = /button/i.test(tag.tagName.getText(here.source));
      if (words) add(node, `link ${words}`, `${button ? "button" : "link"} “${short(words)}” leads to`, to.value, "link", { at: to.at, match: { k: button ? "button" : "link", x: words } });
      return;
    }
    const from = around(node).at(-1);
    if (from && !inJsx(node)) add(node, effect ? "redirect effect" : "redirect", `${wordsOf(from.replace(/^(?:handle|on)(?=[A-Z])/, ""))} leads to`, to.value, "link", { at: to.at, match: { page: true }, ...(effect || /^[A-Z]/.test(from) || TO_SIGN_IN.test(to.value) ? {} : { as: "goes", sided: true, none: "nowhere" }) });
  }
  function redirect(node) {
    const call = node.expression, name = ts.isIdentifier(call) ? call.text : null, text = call.getText(here.source), router = ts.isPropertyAccessExpression(call) && /^(?:push|replace|assign)$/.test(call.name.text) && /(?:router|history|navigation|location)$/i.test(call.expression.getText(here.source));
    if ((name && Object.hasOwn(GOES, name)) || router || /^(?:window\.)?open$/.test(text)) {
      const goes = node.arguments.map((arg) => code.addressOf(here, arg)).find((of) => leads(of?.value));
      if (goes) goesTo(node, goes);
      else if (/^-\d$/.test(node.arguments[0]?.getText(here.source) ?? "")) goesTo(node, { value: "the page before", at: { here, node } });
      // Somewhere only the running app knows
      else unread.add(`${around(node).join(" > ")}|redirect`);
      return;
    }
    if (/(?:router|history|navigation)\.(?:back|goBack)$/i.test(text)) { goesTo(node, { value: "the page before", at: { here, node } }); return; }
    // fetch("/api/leads"), api.post("/leads")
    const verb = /^(?:axios|api|http|client|ky)\.(get|post|put|patch|delete)$/i.exec(text)?.[1] ?? (/^(?:fetch|axios|apiRequest|apiFetch)$/.test(text) ? /method\s*:\s*["'](\w+)/.exec(node.arguments[1]?.getText(here.source) ?? "")?.[1] ?? "get" : null);
    const to = verb && node.arguments[0] && code.addressOf(here, node.arguments[0]), from = around(node).at(-1);
    if (typeof to?.value === "string" && /^\/(?!\/)/.test(to.value) && from) add(node, "asks", `${handler(from)} asks`, to.value.replace(/\?.*$/, ""), "link", { at: to.at, full: `${verb.toUpperCase()} ${to.value.replace(/\?.*$/, "")}`, cut: `${verb.toLowerCase()} ${to.value.replace(/\?.*$/, "").replace(/^\/api(?=\/)/, "")}`, as: "asks", sided: !/^get$/i.test(verb) });
  }
  // location.href = "/a"
  function assigned(node) {
    if (node.operatorToken.kind !== K.EqualsToken || !/^(?:window\.|document\.)?location(?:\.href)?$/.test(node.left.getText(here.source))) return;
    const to = code.addressOf(here, node.right);
    if (leads(to?.value)) goesTo(node, to);
  }
  // { label: "Plans", href: "/pricing" }, and where signing in comes back to
  function places(node) {
    const of = (re) => node.properties.find((p) => ts.isPropertyAssignment(p) && re.test(p.name.getText(here.source)))?.initializer;
    const to = of(/^(?:href|to|url)$/), words = to && code.valueOf(here, of(/^(?:label|title|name|text)$/))?.value, at = to && code.addressOf(here, to);
    if (typeof words === "string" && leads(at?.value)) add(node, `link ${words}`, `link “${short(words)}” leads to`, at.value, "link", { at: at.at, match: { k: "link", x: words } });
    // { title: "Users", roles: ["admin"] }
    const named = code.valueOf(here, of(/^(?:label|title|name|text)$/) ?? node)?.value, only = of(/^(?:roles|allowedRoles|requiredRoles|requiredRole)$/), values = only ? textsIn(only) : [];
    if (typeof named === "string" && named && values.length && !values.some((v) => NOT_WHO.test(v))) show(node, new Set([named]), null, values);
    // return { redirect: { destination: "/login" } }, before the page is made
    const sent = ts.isPropertyAssignment(node.parent) && node.parent.name.getText(here.source) === "redirect" ? of(/^destination$/) : null, there = sent && code.addressOf(here, sent);
    if (leads(there?.value)) goesTo(node, there);
    // { defaultValues: { role: "member" } }
    if (ts.isPropertyAssignment(node.parent) && /^(?:defaultValues|initialValues)$/.test(node.parent.name.getText(here.source))) for (const p of node.properties) {
      const value = ts.isPropertyAssignment(p) ? code.valueOf(here, p.initializer) : null, words = value && wordsOf(p.name.getText(here.source).replace(/["']/g, ""));
      if (!words || !["string", "number", "boolean"].includes(typeof value.value) || value.value === "" || String(value.value).length > 40) continue;
      add(p, `starts ${words}`, `${words.replace(/^is /, "")} starts as`, typeof value.value === "boolean" ? (value.value ? "on" : "off") : typeof value.value === "number" ? number(value.value) : value.value, "limit", { at: value.at });
    }
    const back = of(/^(?:redirectTo|emailRedirectTo|callbackUrl|callbackURL)$/), then = back && code.addressOf(here, back), from = around(node).at(-1);
    if (from && leads(then?.value)) add(node, "comes back", `${wordsOf(from.replace(/^(?:handle|on)(?=[A-Z])/, ""))} leads to`, then.value, "link", { at: then.at, match: { page: true } });
  }

  (function walk(node) {
    if (ts.isBinaryExpression(node) || ts.isConditionalExpression(node)) shownTo(node);
    if (ts.isPropertyAssignment(node) || ts.isCallExpression(node)) ownOnly(node);
    if (ts.isBinaryExpression(node)) { comparison(node); equality(node); assigned(node); faulted(node); }
    else if (ts.isVariableDeclaration(node)) { starts(node); named(node); offered(node); }
    else if (ts.isIfStatement(node)) held(node);
    else if (ts.isCallExpression(node)) { saysOf(node); listed(node); agrees(node); validator(node); schemaField(node); asksWho(node); registered(node); redirect(node); confirms(node); capped(node); says(node); matches(node); dropped(node); }
    else if (ts.isPrefixUnaryExpression(node) && node.operator === K.ExclamationToken) { signIn(node); mustGive(node); }
    else if (ts.isCaseClause(node)) who(node, squash(node.parent.parent.expression.getText(here.source)), textsIn(node.expression));
    else if (ts.isObjectLiteralExpression(node)) places(node);
    else if (ts.isJsxSelfClosingElement(node)) { jsxField(node); gate(node); confirmed(node); link(node, null); }
    else if (ts.isJsxElement(node)) { jsxField(node.openingElement); gate(node.openingElement); confirmed(node.openingElement); link(node.openingElement, node); }
    if (ts.isIdentifier(node) && !(ts.isPropertyAccessExpression(node.parent) && node.parent.name === node)) { flag(node); flagged(node); paid(node); amount(node); }
    else if (ts.isPropertyAccessExpression(node)) { flag(node); flagged(node); paid(node); }
    ts.forEachChild(node, walk);
  })(here.source);
  // For whom a rule holds and what sets it off, told only of one that is said
  let round = null;
  const reader = () => (round ??= roundReader(here.source, { text: (node) => { const all = textsIn(node); return all.length ? all.join(", ") : null; }, route: routeOf(file) }));
  rules.roundOf = (rule) => (rule.around ??= reader().of(rule.node));
  rules.partOf = (rule, i) => { const part = rule.parts[i]; return part.here === here ? reader().part(part.test, part.yes, rule.node) : null; };
  Object.defineProperty(rules, "maybe", { get: () => (rules.doubts ??= doubted()) });
  return rules;
}

// ---- Which rule is which ----
const alike = (a, b) => a.cut === b.cut;
const rootOf = (rule) => /^[A-Za-z_$][\w$]*/.exec(rule.subject ?? "")?.[0] ?? null;
const grouped = (rules, key) => { const by = new Map(); for (const rule of rules) (by.get(key(rule)) ?? by.set(key(rule), []).get(key(rule))).push(rule); return by; };
// What a file's functions are called, and what each hands to which call
function shapeOf(here) {
  const scopes = new Set([""]), calls = new Map(), names = new Set(), paths = new Set(), words = new Set();
  const gives = (scope, name, nodes) => { const of = calls.get(scope) ?? calls.set(scope, new Map()).get(scope), given = of.get(name) ?? of.set(name, new Set()).get(name); for (const arg of nodes) (function inner(at) { if (ts.isFunctionLike(at)) return; if (ts.isIdentifier(at)) given.add(at.text); ts.forEachChild(at, inner); })(arg); };
  (function walk(node) {
    if (ts.isJsxText(node) && node.text.trim()) words.add(squash(node.text));
    if (ts.isIdentifier(node)) names.add(node.text);
    else if (ts.isStringLiteralLike(node) && node.text.length < 200) paths.add(`/${node.text.replace(/^\/+/, "")}`);
    if (ts.isFunctionLike(node) || ts.isClassDeclaration(node)) { const first = node.body ?? node.members?.[0]; if (first) scopes.add(around(ts.isBlock(first) ? first : { parent: node }).join(" > ")); }
    if (ts.isCallExpression(node)) gives(around(node).join(" > "), squash(node.expression.getText(here.source)), node.arguments);
    // <AddButton count={items.length} /> is given it too
    if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && /^[A-Z]/.test(node.tagName.getText(here.source))) gives(around(node).join(" > "), `<${node.tagName.getText(here.source)}`, [node.attributes]);
    ts.forEachChild(node, walk);
  })(here.source);
  return { scopes, calls, names, paths, words, constants: here.constants, text: here.source.text };
}
// Whether one version hands what a rule is about to a call the other doesn't
// make: the rule may live on in there
function handed(rule, mine, other) {
  const root = rootOf(rule), of = other.calls.get(rule.scope), had = mine.calls.get(rule.scope);
  // await verifyStaff(), which one version alone calls, may ask it in there
  if ([...of ?? []].some(([name]) => !had?.has(name) && /^(?:await )?(?:verify|ensure|assert|check|require|guard|authori[sz]e|validate|enforce|must)(?:[A-Z_]|$)/.test(name) && !mine.names.has(name))) return true;
  return [...of ?? []].some(([name, given]) => given.has(root) && !TELLS.test(name) && !had?.get(name)?.has(root));
}

// before, after: { text(file), resolve(from, name) } of each version. Returns
// what reads one file's: [{ file, kind, name, before, after, code, match?,
// plain? }], in the order they stand in the code. code: the lines that hold
// it in each version (snippetOf), of one that came or went the one side's;
// match: what it is on each page. A file takes some milliseconds. Once every
// file is read, .settled(rules) leaves out those that only moved between them
export function rulesReader(before, after) {
  const [was, now] = [codeOf(before), codeOf(after)], came = [], went = [];
  // What one is the same by in another file: a role or a limit asked of
  // something else there is the same, and so is the way to sign in
  const familyOf = (rule) => rule.as ?? (rule.all ? "who" : rule.op ? "limit" : null);
  const nameOf = (rule) => `${familyOf(rule) ?? rule.name}\n${rule.cut}`;
  // Whether the part a rule left holds the one it is in now, or is in it: only
  // then has it moved, and not gone from one while another got one like it
  // A limit moves to any helper; who may, only to one it calls
  const tied = (shape, a, b, rule) => { const [x, y] = [a, b].map((scope) => scope.split(" > ")[0]); return x === y || !x || !y || (!!rule.op && ![x, y].every((name) => /^[A-Z]/.test(name))) || [[x, y], [y, x]].some(([one, other]) => [...shape.calls].some(([scope, of]) => scope.split(" > ")[0] === one && (of.has(other) || of.has(`<${other}`)))); };
  const routed = (rule) => !!rule.needs?.startsWith?.("/");
  const imports = (file) => { const here = now.at(file); return here ? [...[...here.imports.values()].map((x) => x.from), ...here.passed.map((x) => x.from), ...[...here.shown.values()].map((x) => x.from)].map((from) => after.resolve(file, from)).filter(Boolean) : []; };
  // The same of two files: one brings in the other, by one between them too,
  // or stands round every page
  const near = (a, b) => { if (a === b) return true; if ([a, b].some((file) => /(?:^|\/)(?:middleware|proxy|_?layout|_app|App|__root|root|\+layout\S*|routes?|main)\.[cm]?[jt]sx?$|(?:^|\/)(?:api|server|actions|functions|middleware|guards?)\//.test(file))) return true; for (const [x, y] of [[a, b], [b, a]]) { const first = imports(x); if (first.includes(y) || first.some((file) => imports(file).includes(y))) return true; } return false; };
  function read(file) {
    const A = rulesIn(was, file), B = rulesIn(now, file), pairs = new Map();
    // The same rule asked twice is one, and one that is as it was is no news
    const once = (rules) => [...new Map(rules.map((rule) => [`${rule.key}\n${rule.cut}`, rule])).values()];
    let left = once(A), right = once(B);
    const drop = (a, b) => { if (a) left = left.filter((x) => x !== a); if (b) right = right.filter((x) => x !== b); };
    const pair = (a, b) => {
      drop(a, b);
      // What it told is told still, elsewhere in the same: another was added
      if (/^says /.test(a.what) && a.cut !== b.cut) { const [had, has] = [was, now].map((of) => of.at(file)?.source.text ?? ""); if (has.includes(a.cut) || had.includes(b.cut)) return; }
      // Another part than before, which may ask for it inside
      if (a.by !== b.by && ((a.gone && /^[A-Z]/.test(a.by ?? "")) || (b.gone && /^[A-Z]/.test(b.by ?? "")))) return;
      // Both functions are there in both: another is called, and none renamed
      if (a.does && b.does && !(was.at(file)?.source.text.includes(b.does) && now.at(file)?.source.text.includes(a.does))) return;
      // Asked for another way than by the field itself
      if (/ required$/.test(a.what) && a.value !== b.value) { const asks = (a.value === "required" ? B : A).softly, name = b.name.toLowerCase(), key = b.what.replace(/ required$/, "").toLowerCase(); if ([...asks].some((w) => w === name || wordsOf(key) === w || new RegExp(`\\b${w}\\b`).test(name))) return; }
      // Waits for something only the running app knows, or is asked for a
      // permission where it was a role: not to be told apart
      if (a.vague || b.vague || (a.all && b.all && /permission/.test(a.what + a.name) !== /permission/.test(b.what + b.name))) return;
      if (!alike(a, b) && !(a.quiet && b.quiet)) pairs.set(b, a);
    };
    // The least and the most of a thing, each of which stops somebody, are two
    const apart = (a, b) => a.op && b.op && a.op[0] !== b.op[0] && a.sided && b.sided;
    const both = (key, may = () => true) => {
      const as = grouped(left, key), bs = grouped(right, key);
      for (const [k, list] of as) { const [a, ...others] = list, [b, ...more] = bs.get(k) ?? []; if (b && !others.length && !more.length && may(a, b)) pair(a, b); }
    };
    // Asked in as many places as before, in their order, and one alone is
    // another: that one, though the rest ask what it asked
    const asks = grouped(B, (rule) => rule.key);
    for (const [key, as] of grouped(A, (rule) => rule.key)) {
      const bs = asks.get(key) ?? [], other = as.length > 1 && as.length === bs.length && as.every((a, i) => a.op && a.op === bs[i].op) ? as.flatMap((a, i) => (alike(a, bs[i]) ? [] : [[a, bs[i]]])) : [];
      if (other.length !== 1) continue;
      const b = right.find((x) => x.key === key && x.cut === other[0][1].cut);
      left = left.filter((x) => x.key !== key); right = right.filter((x) => x.key !== key);
      pair(other[0][0], b);
    }
    for (const a of left) { const b = right.find((x) => x.key === a.key && alike(a, x)); if (b) drop(a, b); }
    both((rule) => rule.key, (a, b) => !apart(a, b));
    // Two limits of one thing: the least it may be, and the most
    both((rule) => `${rule.key}\n${rule.op ? rule.op[0] : ""}`);
    // Two that can't be told apart: neither is said
    for (const [a, b] of left.flatMap((x) => right.filter((y) => y.key === x.key && apart(x, y)).map((y) => [x, y]))) a.worded = b.worded = true;
    for (const key of left.map((rule) => rule.key)) if (right.some((rule) => rule.key === key && !rule.worded)) { left = left.filter((rule) => rule.key !== key); right = right.filter((rule) => rule.key !== key); }
    if (left.length || right.length) {
      const [mine, its] = [was.at(file), now.at(file)].map((here) => here && shapeOf(here));
      if (mine && its) {
        // Moved within the file as it is
        for (const a of left) { const b = right.find((x) => x.what === a.what && alike(a, x) && (!familyOf(a) || tied(its, a.scope, x.scope, a) || !its.scopes.has(a.scope))); if (b) drop(a, b); }
        // In a function called something else now
        both((rule) => rule.what, (a, b) => !its.scopes.has(a.scope) && !mine.scopes.has(b.scope));
        // Of a thing called something else now
        const renamed = (a, b) => rootOf(a) && rootOf(b) && !its.names.has(rootOf(a)) && !mine.names.has(rootOf(b));
        both((rule) => `${rule.scope}\n${rule.op ? rule.op[0] : rule.key}\n${rule.op ? rule.subject.slice(rootOf(rule)?.length ?? 0) : ""}`, (a, b) => !!a.op && !!b.op && renamed(a, b));
        // Under one name, of more of a thing or less: form.title for title
        both((rule) => (rule.op ? `${rule.scope}\n${rule.name}\n${rule.op[0]}` : rule.key), (a, b) => !a.worded && !b.worded);
        // In a function of its own now, or no longer
        const inside = (x, y) => x === y || x.startsWith(`${y} > `) || y.startsWith(`${x} > `) || !x || !y;
        both((rule) => `${rule.what}\n${rule.op?.[0] ?? ""}`, (a, b) => !a.worded && !b.worded && familyOf(a) && inside(a.scope, b.scope));
        // The same answer asked another way: of what holds it, or in one place
        for (const a of left) { const b = familyOf(a) && right.find((x) => familyOf(x) === familyOf(a) && alike(a, x) && !(routed(a) && routed(x)) && (tied(its, a.scope, x.scope, a) || !its.scopes.has(a.scope))); if (b) drop(a, b); }
        both((rule) => `${rule.scope}\n${rule.held ?? rule.key}`, (a, b) => !!a.all && !!b.all);
        both((rule) => (rule.all && !rule.needs ? `who\n${rule.scope}` : rule.key), (a, b) => !!a.all && !!b.all);
        for (const [rules, there, own, others, all] of [[left, its, mine, B, went], [right, mine, its, A, came]]) for (const rule of rules) {
          if (!rule.sided || rule.quiet || !there.scopes.has(rule.scope) || others.unread.has(rule.key) || handed(rule, own, there)) continue;
          // A route that is new is no route that was opened up
          if (rule.needs && !there.paths.has(rule.needs) && !there.names.has(rule.needs)) continue;
          // role: "owner" of a query, asked of what it read now: the same
          if (/ checked$/.test(rule.name)) { const text = ((rules === left ? now : was).at(file)?.source.text ?? "").toLowerCase(); if (String(rule.value).toLowerCase().split(", ").every((v) => text.includes(`"${v}"`) || text.includes(`'${v}'`))) continue; }
          if (rule.as === "asked" && others.unread.has(`${rule.scope}|${rule.needs} *`)) continue;
          if (rule.present && !there.words.has(rule.present) && !there.names.has(rule.present) && ![...there.paths].includes(`/${rule.present}`)) continue;
          // Sent elsewhere for the same: its address says so
          if (rule.as === "held" && others.some((x) => x.as === "held" && x.value === rule.value)) continue;
          if (rule.as === "shown" && others.maybe.has(rule.present)) continue;
          // One place asks now what each button asked, or did
          if (rule.all && rule.as !== "shown" && !rule.needs && others.some((x) => x.as === "shown" && x.cut === rule.cut)) continue;
          // A role is asked by its rank there
          if (rule.all && others.ranked) continue;
          // State that is new was never optional
          if (rule.as === "given" && rules === right && !there.names.has(rootOf(rule))) continue;
          // Asked for there too, and no more said of it
          if (rule.as === "given" && others.softly.has(rule.name.toLowerCase())) continue;
          // Asked or gone to by something it calls there
          if (["asks", "goes"].includes(rule.as) && [...there.calls.get(rule.scope)?.keys() ?? []].some((name) => !own.calls.get(rule.scope)?.has(name) && !TELLS.test(name) && (/^(?:\w+\.)?on[A-Z]/.test(name) || !own.names.has(name.split(".").at(-1))))) continue;
          // Said of what is shown by it
          if (rule.all && rule.held && rules.some((x) => x.flags?.includes(rule.held))) continue;
          if (rule.base && (others.unread.has(rule.base) || others.some((x) => x.key === rule.base || x.base === rule.base))) continue;
          // const isAdmin was asked here, and is handed over now
          const held = rule.held && there.names.has(rule.held) ? bare(there.constants.get(rule.held)) : null;
          if (rule.held && there.names.has(rule.held) && ![K.TrueKeyword, K.FalseKeyword].includes(held?.kind)) continue;
          // Its field said so already
          if (rule.as === "given" && [...others, ...rules].some((x) => x.said === "field" && x !== rule && x.value === "required" && x.name === rule.name)) continue;
          // What one version alone has a name for may be the same, asked another way
          const instead = INSTEAD[rule.as ?? (rule.op ? "limit" : "who")];
          if ([...there.names].some((name) => !own.names.has(name) && instead?.test(wordsOf(name)) && !(rule.needs && (SIGNS_IN.test(name) || FOR_STAFF.test(name))) && !(rule.as === "shown"))) continue;
          // What was written another way before may have been the same limit
          if (rule.op && there.names.has(rootOf(rule)) === false && own.names.has(rootOf(rule)) && rules === left) continue;
          // Held against the same still, the other way round: level >= 2, level < 2
          if (rule.op && /^[\w$.]+$/.test(rule.subject ?? "") && [...there.text.matchAll(new RegExp(`(?<![\\w$.])${rule.subject.replace(/[$.]/g, "\\$&")}\\s*([<>]=?)\\s*(\\d+)(?![\\w.])`, "g"))].some(([, op, n]) => String(Number(n) + (/^(?:<|>=)$/.test(op) ? -0.5 : 0.5)) === String(rule.cut))) continue;
          all.push({ file, rule });
        }
      }
    }
    // Every rule only one side has, for what moved to or from another file
    lone.went.push(...left.map((rule) => ({ file, name: nameOf(rule), rule }))); lone.came.push(...right.map((rule) => ({ file, name: nameOf(rule), rule })));

    const changed = [], seen = new Map();
    // For whom and when, the same in both versions, or of the one that has it.
    // What says itself who may or what sets it off says it once
    const settled = (old, rule) => {
      const [x, y] = [old && !ASKS.test(old.name) ? A.roundOf(old) : null, rule && !ASKS.test(rule.name) ? B.roundOf(rule) : null], same = (key) => { const [a, b] = [[old, x], [rule, y]].map(([one, round]) => (one?.row && key === "who" ? (one.of || round?.free ? one.row : null) : round?.[key])); return old && rule ? (a === b ? a : null) : a ?? b; };
      return { who: same("who") ?? null, when: LED.test((rule ?? old).name) ? null : same("when") ?? null };
    };
    // plan === "free" ? 20 : 100 in both: each side is a limit of its own
    const sides = (old, rule) => {
      if (!old?.parts || !rule?.parts) return null;
      const [was, is] = [[A, old], [B, rule]].map(([of, one]) => one.parts.map((part, i) => ({ ...part, who: of.partOf(one, i) })));
      return [...was, ...is].every((part) => part.who) && was.every((part, i) => part.who === is[i].who) && was[0].who !== was[1].who ? was.map((part, i) => [part, is[i]]).filter(([a, b]) => a.said !== b.said) : null;
    };
    const tell = (old, rule) => {
      const each = sides(old, rule);
      if (each?.length && old.over === rule.over && !old.worded && !rule.worded) { for (const [a, b] of each) tell({ ...old, parts: null, of: true, row: a.who, value: a.said, place: a.at }, { ...rule, parts: null, of: true, row: b.who, value: b.said, place: b.at }); return; }
      const { said, name, plain, within } = rule ?? old;
      // Where only the boundary moved, or it too, in words
      const worded = old?.op && rule?.op && old.over !== rule.over, text = (x) => (!x ? (rule ?? old).none ?? "none" : !worded && !x.worded ? x.value : { ">": `more than ${x.value}`, ">=": `${x.value} or more`, "<": `less than ${x.value}`, "<=": `${x.value} or less` }[x.op]);
      const one = { file, kind: said, name, before: text(old), after: text(rule) };
      // Of a long list, what is another in it
      if (old?.list && rule?.list && Math.max(old.list.length, rule.list.length) > 6) {
        const few = (list, other, rest) => { const own = list.filter((v) => !other.includes(v)); return own.length ? `${own.length > 5 ? `${own.slice(0, 4).join(", ")} and ${own.length - 4} more` : own.join(", ")}` : rest; };
        [one.before, one.after] = [few(old.list, rule.list, `${old.list.length} choices`), few(rule.list, old.list, `${rule.list.length} choices`)];
        if (!old.list.some((v) => !rule.list.includes(v))) one.after = `${one.before} and ${one.after}`; else if (!rule.list.some((v) => !old.list.includes(v))) one.before = `${one.after} and ${one.before}`;
      }
      if (one.before === one.after && rule?.other) one.after = rule.other;
      if (one.before === one.after && rule?.full && old?.full) { one.before = old.full; one.after = rule.full; }
      if (one.before === one.after) return;
      const { who, when } = settled(old, rule), thing = who && (rule ?? old).thing, key = JSON.stringify([one, old?.row ?? rule?.row]);
      // Said once, and for nobody in particular where it is so of others too
      if (seen.has(key)) { const had = seen.get(key); if (had.who !== who) delete had.who; if (had.when !== when) delete had.when; return; }
      seen.set(key, one);
      if (who) one.who = who;
      if (when) one.when = when;
      if (thing) one.thing = thing;
      const top = (rule ?? old).node && joined((rule ?? old).node), is = (rule ?? old).all ? "asks" : who ? "holds" : null;
      if (is) Object.defineProperty(one, "chain", { value: { top, is }, enumerable: false });
      one.code = { ...(old ? { before: snippetOf(old.place) } : {}), ...(rule ? { after: snippetOf(rule.place) } : {}) };
      if (old?.match || rule?.match) one.match = { before: old?.match ?? null, after: rule?.match ?? null };
      if (plain === false || old?.plain === false) one.plain = false;
      // Where it is, for the pages that use that part of the file; no part of what is said
      Object.defineProperty(one, "within", { value: within, enumerable: false });
      if (rule?.named) Object.defineProperty(one, "named", { value: true, enumerable: false });
      if (!old || !rule) Object.defineProperty(one, "lone", { value: [old ? "came" : "went", nameOf(old ?? rule), old ?? rule], enumerable: false });
      changed.push(one);
    };
    const news = new Set(came.filter((x) => x.file === file).map((x) => x.rule));
    const last = (rules) => rules.sort((a, b) => !!a.named - !!b.named);
    for (const rule of last(once(B))) if (rule.named && pairs.has(rule) && changed.some((one) => one.name === rule.name || (one.before === pairs.get(rule).value && one.after === rule.value))) continue; else if (pairs.has(rule)) tell(pairs.get(rule), rule); else if (news.has(rule)) tell(null, rule);
    for (const { file: of, rule } of went) if (of === file) tell(rule, null);
    // plan === "free" && notes.length >= 5: who the limit is for, and no
    // check of its own
    for (const one of [...changed]) if (one.chain?.is === "asks" && changed.some((x) => x.chain?.is === "holds" && x.chain.top === one.chain.top)) changed.splice(changed.indexOf(one), 1);
    // Settings that came or went together
    const kept = grouped(changed.filter((one) => /^App setting [A-Z]/.test(one.name)), (one) => `${one.before}\n${one.after}`);
    for (const [first, ...more] of kept.values()) if (more.length) { const all = [first, ...more].map((one) => one.name.slice(12)); first.name = `App settings ${all.length > 3 ? `${all.slice(0, 2).join(", ")} and ${all.length - 2} more` : `${all.slice(0, -1).join(", ")} and ${all.at(-1)}`}`; for (const one of more) changed.splice(changed.indexOf(one), 1); }
    // Buttons shown to others all alike, pages asked for another role, and
    // links that all lead somewhere else
    for (const [ends, least] of [[/ shown to$/, 2], [/ role checked$/, 3], [/ leads to$/, 3]]) {
      const by = grouped(changed.filter((one) => ends.test(one.name)), (one) => `${one.before}\n${one.after}`);
      for (const [first, ...more] of by.values()) if (more.length + 1 >= least) { first.name = `${first.name.replace(ends, "")} and ${more.length} more${ends.source.replace("$", "")}`; for (const key of ["who", "when"]) if (more.some((one) => one[key] !== first[key])) delete first[key]; for (const one of more) changed.splice(changed.indexOf(one), 1); }
    }
    return changed;
  }
  const lone = { came: [], went: [] };
  // A number told where something is held against it isn't told where it is written
  const at = (rule) => `${rule.code?.after?.file} ${rule.code?.after?.line}`;
  read.settled = (rules) => rules.filter((rule) => !(rule.named && rules.some((x) => !x.named && at(x) === at(rule)))).filter((rule) => !rule.lone || !lone[rule.lone[0]].some((x) => x.name === rule.lone[1] && x.file !== rule.file && !(routed(x.rule) && routed(rule.lone[2])) && (near(rule.file, x.file) || (!!x.rule.op && [rule.file, x.file].some((file) => /\.[cm]?[jt]s$/.test(file))))));
  return read;
}
export const rulesBetween = (files, before, after) => { const read = rulesReader(before, after); return read.settled(files.flatMap(read)); };

// The constants a file gives to others that aren't the same in both, for
// whoever uses them has another rule: told from the file alone
// Their names, or null for none
export function constantsChanged(file, before, after) {
  const read = (side) => { const code = codeOf(side), here = code.at(file); return new Map([...here?.constants ?? []].map(([name, node]) => { const given = bare(node); return [name, given && (ts.isObjectLiteralExpression(given) || ts.isEnumDeclaration(given)) ? squash(given.getText(here.source)) : code.valueOf(here, node)?.value]; })); };
  const a = read(before), b = read(after);
  const names = [...b].filter(([name, value]) => value !== undefined && a.get(name) !== value).map(([name]) => name);
  return names.length ? names : null;
}

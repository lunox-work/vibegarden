// What the app's code reads off each thing, whatever its types say: that a
// company has a homeBase with a city, that a person's permissions is a list,
// that a plan's end is a date. Many apps declare no types, or not for all
// they read, and a page that reads a field off one that isn't there stops
// with an error. Names are all it goes by: company.homeBase in one file and
// org.company.homeBase in another both say what a "company" holds.
// Spec: docs/specs/2026-12-17-demo-login-design.md
//
// reads: a map of a thing's name to { key: { t, values, filled } }, t as in
// shapes.mjs. filled: the code sends the person away when the list is empty
import ts from "typescript";
import { snake, unwrap } from "./shapes.mjs";

const K = ts.SyntaxKind;
export const ARRAY = new Set(["map", "filter", "some", "every", "forEach", "find", "findIndex", "reduce", "flatMap", "join", "push", "sort", "flat", "entries", "keys", "toSorted", "toReversed"]);
const TEXT = new Set(["toUpperCase", "toLowerCase", "split", "trim", "charAt", "startsWith", "endsWith", "replace", "replaceAll", "substring", "substr", "padStart", "localeCompare", "match", "charCodeAt", "normalize", "toLocaleUpperCase"]);
const NUMBER = new Set(["toFixed", "toPrecision"]);
const TIME = new Set(["toDate", "toMillis", "toISOString", "getTime", "getFullYear", "toLocaleDateString", "toLocaleTimeString", "getMonth"]);
// Properties of JavaScript's own values, and calls: never a field
export const OWN = new Set(["length", "includes", "indexOf", "slice", "concat", "at", "toString", "toLocaleString", "valueOf", "hasOwnProperty", "then", "catch", "finally", "bind", "call", "apply", "prototype", "constructor", "size", "has", "get", "set", "add", "delete", "clear", "values", "reverse", "splice", "shift", "pop", "unshift", "fill", "lastIndexOf", "message", "stack", "isLoading", "isPending", "isError", "refetch", "mutate", "mutateAsync", "subscribe", "unsubscribe", "seconds", "nanoseconds", "Component", "loader", "action", "ErrorBoundary", "default", "useLoaderData", "getState", "setState"]);
// Names that hold no record of the app's
const NOT = /^(?:window|document|global|math|json|console|react|object|array|number|string|date|promise|process|env|import|meta|module|exports|require|props|e|ev|evt|event|target|current_target|style|styles|css|classes|class_name|location|history|navigator|router|route|navigate|params|search_params|query|query_client|local_storage|session_storage|response|res|req|request|error|err|errors|form|field|fields|register|form_state|context|ctx|ref|refs|theme|colors|icons?|config|supabase|db|firebase|firestore|api|client|http|axios|fetch|trpc|utils|z|zod|state|store|dispatch|action|payload|acc|prev|next|this|self|options|opts|node|element|el|child|children|intl|crypto|url|headers|body|performance|schema|table|column|chart|canvas|toast|i18n|t|cn|clsx|lib|app|status|result|results|snapshot|snap|doc|docs)$/;
const PERSON = /^(?:(?:current|auth|authed|logged_in|signed_in|my|session|db|app|active|existing|found)_)*(?:user|me|profile|account|member|viewer|person|identity|customer|principal)(?:_(?:data|info|doc|profile|record|details|row|session))?$/;
export const personName = (name) => PERSON.test(snake(name));
// A thing by the name its record goes under: companies and currentCompany
// are a company
export const thing = (name) => snake(name).replace(/^(?:current|my|the|active|selected|user|own)_(?=\w)/, "").replace(/_(?:data|info|doc|record|details|row)$/, "").replace(/ies$/, "y").replace(/(ss|us|is)$|s$/, "$1");

const literal = (node) => (node && ts.isStringLiteralLike(node) ? node.text : null);
export const transparent = (node) => ts.isPropertyAccessExpression(node) && /^(?:value|current)$/.test(node.name.text);

// The name a value goes by: user in user, props.user, useUser(), me.value,
// (await getUser()).data
function named(node, aliases) {
  node = unwrap(node);
  if (!node) return null;
  if (transparent(node)) return named(node.expression, aliases);
  if (ts.isPropertyAccessExpression(node)) return /^(?:data|result|payload)$/.test(node.name.text) ? named(node.expression, aliases) ?? node.name.text : node.name.text;
  if (ts.isIdentifier(node)) return aliases.get(node.text) ?? node.text;
  if (ts.isCallExpression(node)) { const fn = unwrap(node.expression), name = ts.isIdentifier(fn) ? fn.text : ts.isPropertyAccessExpression(fn) ? fn.name.text : null, m = /^(?:use|get|fetch|load|read|require|find|select)_?([A-Za-z]\w*)$/.exec(name ?? ""); return m ? m[1] : null; }
  if (ts.isBinaryExpression(node) && [K.QuestionQuestionToken, K.BarBarToken].includes(node.operatorToken.kind)) return named(node.left, aliases);
  if (ts.isElementAccessExpression(node)) { const of = named(node.expression, aliases); return of && !literal(node.argumentExpression) ? of.replace(/ies$/, "y").replace(/([^s])s$/, "$1") : literal(node.argumentExpression); }
  return null;
}

const DATES = /^(?:format\w*|parseISO|dayjs|moment|differenceIn\w+|isBefore|isAfter|isPast|isFuture|isToday|add(?:Days|Weeks|Months)|timeAgo|relativeTime|formatDate\w*)$/;
const ARITHMETIC = new Set([K.MinusToken, K.AsteriskToken, K.SlashToken, K.PercentToken, K.LessThanToken, K.GreaterThanToken, K.LessThanEqualsToken, K.GreaterThanEqualsToken, K.MinusEqualsToken]);
const EQUAL = new Set([K.EqualsEqualsEqualsToken, K.EqualsEqualsToken, K.ExclamationEqualsEqualsToken, K.ExclamationEqualsToken]);
const ofLiteral = (node) => {
  node = unwrap(node);
  if (!node) return null;
  if (ts.isStringLiteralLike(node) || ts.isTemplateExpression(node)) return { t: "string" };
  if (ts.isNumericLiteral(node)) return { t: "number" };
  if (ts.isArrayLiteralExpression(node)) return { t: "array" };
  if (ts.isObjectLiteralExpression(node)) return { t: "object" };
  if (node.kind === K.TrueKeyword || node.kind === K.FalseKeyword) return { t: "boolean" };
  return null;
};

// What a read of a field says it holds, from where it stands; null for a
// call of it, which is no field
export function usage(node) {
  let at = node, up = node.parent;
  while (up && (ts.isParenthesizedExpression(up) || ts.isNonNullExpression(up) || ts.isAsExpression(up) || ts.isAwaitExpression(up) || (ts.isPropertyAccessExpression(up) && transparent(up)))) { at = up; up = up.parent; }
  if (!up) return { t: "unknown" };
  if (ts.isCallExpression(up) && up.expression === at) return null;
  if (ts.isPropertyAccessExpression(up) && up.expression === at) {
    const name = up.name.text;
    if (ARRAY.has(name)) return { t: "array" };
    if (TEXT.has(name)) return { t: "string" };
    if (NUMBER.has(name)) return { t: "number" };
    if (TIME.has(name)) return { t: "date" };
    if (name === "length") {
      const asks = up.parent;
      const empty = (ts.isPrefixUnaryExpression(asks) && asks.operator === K.ExclamationToken) || (ts.isBinaryExpression(asks) && asks.left === up && ts.isNumericLiteral(asks.right) && /^[01]$/.test(asks.right.text));
      return { t: "list", ...(empty ? { filled: true } : {}) };
    }
    if (name === "includes") { const asked = literal(unwrap(up.parent?.arguments?.[0])); return { t: "list", ...(asked ? { asked: [asked] } : {}) }; }
    if (name === "slice" || name === "at" || name === "indexOf" || name === "concat") return { t: "list" };
    if (name === "toLocaleString") return { t: up.parent?.arguments?.length > 1 ? "unknown" : "number" };
    return OWN.has(name) ? { t: "unknown" } : { t: "object" };
  }
  if (ts.isElementAccessExpression(up) && up.expression === at) return literal(up.argumentExpression) ? { t: "object" } : ts.isNumericLiteral(up.argumentExpression) ? { t: "list" } : { t: "unknown" };
  if (ts.isBinaryExpression(up)) {
    const kind = up.operatorToken.kind, other = up.left === at ? up.right : up.left;
    if (EQUAL.has(kind)) { const value = literal(unwrap(other)); return value !== null ? { t: "string", values: value ? [value] : [] } : ofLiteral(other) ?? { t: "unknown" }; }
    if (ARITHMETIC.has(kind)) return { t: "number" };
    if ((kind === K.QuestionQuestionToken || kind === K.BarBarToken) && up.left === at) { const or = ofLiteral(other), on = usage(up); return on && !["unknown", "list"].includes(on.t) ? on : or ?? { t: "unknown" }; }
    return { t: "unknown" };
  }
  if (ts.isNewExpression(up)) return up.expression.getText() === "Date" ? { t: "date" } : { t: "unknown" };
  if (ts.isCallExpression(up)) {
    const fn = up.expression, name = ts.isIdentifier(fn) ? fn.text : ts.isPropertyAccessExpression(fn) ? fn.name.text : "", on = ts.isPropertyAccessExpression(fn) ? fn.expression.getText() : "";
    if (DATES.test(name) && up.arguments[0] === at && !/currency|money|price|number|amount|percent|bytes/i.test(name)) return /^format$/.test(name) && /Number|currency/i.test(on) ? { t: "number" } : { t: "date" };
    if (on === "Math" || name === "Number" || up.arguments[0] === at && /^(?:format|to)(?:Currency|Money|Price|Number|Amount|Percent|Cents)$/i.test(name) || (name === "format" && on)) return { t: "number" };
    if (on === "Object" && /^(?:keys|values|entries)$/.test(name)) return { t: "object" };
    if (on === "Array" && name === "from") return { t: "array" };
    return { t: "unknown" };
  }
  if (ts.isSpreadElement(up) && ts.isArrayLiteralExpression(up.parent)) return { t: "array" };
  if (ts.isForOfStatement(up) && up.expression === at) return { t: "array" };
  return { t: "unknown" };
}

// Two reads of one field: the one that says more, and every value
const SAYS = ["unknown", "list", "boolean", "string", "number", "date", "array", "object"];
export function merged(a, b) {
  if (!a) return b;
  const pick = SAYS.indexOf(b.t) > SAYS.indexOf(a.t) ? b : a, values = [...new Set([...(a.values ?? []), ...(b.values ?? [])])];
  return { ...pick, ...(values.length ? { values } : {}), ...(a.filled || b.filled ? { filled: true } : {}), ...(a.asked || b.asked ? { asked: [...new Set([...(a.asked ?? []), ...(b.asked ?? [])])] } : {}) };
}

// One source file's share. found: { reads, granted }, granted the names of
// permissions the code asks about
export function readReads(source, found) {
  const aliases = new Map();
  (function look(node) {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) { const init = unwrap(node.initializer); if (ts.isPropertyAccessExpression(init) && !OWN.has(init.name.text)) { const of = named(init, aliases); if (of && of !== node.name.text) aliases.set(node.name.text, of); } }
    // const { data: me } = …, const { user: person } = …
    if (ts.isBindingElement(node) && node.propertyName && ts.isIdentifier(node.name) && ts.isIdentifier(node.propertyName) && !/^(?:data|value)$/.test(node.propertyName.text) && node.propertyName.text !== node.name.text) aliases.set(node.name.text, node.propertyName.text);
    // shifts.map((s) => …): s is a shift
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && ARRAY.has(node.expression.name.text)) {
      const fn = unwrap(node.arguments[0]), p = fn && (ts.isArrowFunction(fn) || ts.isFunctionExpression(fn)) ? fn.parameters[0] : null, of = p && ts.isIdentifier(p.name) && p.name.text.length < 3 ? named(node.expression.expression, aliases) : null;
      if (of) aliases.set(p.name.text, of.replace(/ies$/, "y").replace(/([^s])s$/, "$1"));
    }
    ts.forEachChild(node, look);
  })(source);
  const note = (of, key, type) => {
    if (!of || !type || OWN.has(key) || ARRAY.has(key) || TEXT.has(key) || NUMBER.has(key) || TIME.has(key) || !/^[A-Za-z_]\w*$/.test(key)) return;
    const name = snake(of);
    // As the code names it, one or many: payments.items is no payment's
    const raw = found.named.get(name) ?? new Map();
    raw.set(key, merged(raw.get(key), type));
    found.named.set(name, raw);
    if (NOT.test(name) && !personName(name)) return;
    for (const n of new Set([thing(name), ...(personName(name) ? ["$person"] : [])])) {
      const keys = found.reads.get(n) ?? new Map();
      keys.set(key, merged(keys.get(key), type));
      found.reads.set(n, keys);
    }
  };
  (function visit(node) {
    if (ts.isPropertyAccessExpression(node) && (ARRAY.has(node.name.text) || node.name.text === "length") && ts.isIdentifier(unwrap(node.expression))) found.lists.add(snake(unwrap(node.expression).text));
    if (ts.isPropertyAccessExpression(node) && !transparent(node)) note(named(node.expression, aliases), node.name.text, usage(node));
    else if (ts.isElementAccessExpression(node) && literal(node.argumentExpression)) note(named(node.expression, aliases), literal(node.argumentExpression), usage(node));
    // const { role, team } = user
    else if (ts.isVariableDeclaration(node) && ts.isObjectBindingPattern(node.name) && node.initializer) { const of = named(node.initializer, aliases); for (const e of node.name.elements) { const key = e.propertyName ?? e.name; if (ts.isIdentifier(key) && !e.dotDotDotToken) note(of, key.text, (e.initializer && ofLiteral(e.initializer)) ?? { t: "unknown" }); } }
    // can("costs:read"), hasPermission("users.manage"), <Can do="billing:edit">
    else if (ts.isStringLiteralLike(node) && /^[a-z][\w-]*[:.][a-z][\w.:-]*$/.test(node.text) && node.text.length < 40) {
      const call = node.parent, fn = ts.isCallExpression(call) ? (ts.isIdentifier(call.expression) ? call.expression.text : ts.isPropertyAccessExpression(call.expression) ? call.expression.name.text : "") : ts.isPropertyAssignment(call) || ts.isJsxAttribute(call) ? call.name.getText() : "";
      if (/^(?:can|includes|has|allowed|require|needs?|permissions?|scope)|permission|permitted/i.test(fn)) found.granted.add(node.text);
    }
    // hasRole(user, "admin"), requireRole(["owner"])
    if (ts.isCallExpression(node) && /role/i.test(ts.isPropertyAccessExpression(node.expression) ? node.expression.name.text : ts.isIdentifier(node.expression) ? node.expression.text : "")) for (const a of node.arguments.flatMap((a) => (ts.isArrayLiteralExpression(a) ? [...a.elements] : [a]))) { const v = literal(unwrap(a)); if (v && /^[\w: -]{3,30}$/.test(v)) found.bosses.add(v); }
    // <RequireRole role="admin">, <RoleGate allow={["owner"]}>
    if (ts.isJsxAttribute(node) && /^(?:roles?|allow\w*|require\w*|only)$/i.test(node.name.getText()) && /role|guard|gate|protect|require|allow|auth|route|admin/i.test(node.parent.parent.tagName?.getText() ?? "")) { const init = node.initializer && ts.isJsxExpression(node.initializer) ? unwrap(node.initializer.expression) : node.initializer; for (const a of init && ts.isArrayLiteralExpression(init) ? init.elements : [init]) { const v = literal(unwrap(a)); if (v) found.bosses.add(v); } }
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && /^(?:includes|has)$/.test(node.expression.name.text)) { const v = literal(unwrap(node.arguments[0])); if (v && /^[\w: -]{3,30}$/.test(v) && /role|claim|label|group|permission/i.test(node.expression.expression.getText())) found.bosses.add(v); }
    ts.forEachChild(node, visit);
  })(source);
}

// The code of a component file that isn't a script: its <script>, then each
// expression its template reads, as lines of their own
export function scriptOf(text, file) {
  const scripts = [...text.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]);
  const template = text.replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, ""), said = [];
  if (/\.vue$/.test(file)) {
    for (const m of template.matchAll(/\{\{([\s\S]*?)\}\}/g)) said.push(m[1]);
    for (const m of template.matchAll(/\s(?:v-(?:if|else-if|show|model|bind:[\w-]+)|:[\w-]+)="([^"]*)"/g)) said.push(m[1]);
    for (const m of template.matchAll(/\sv-for="\(?\s*(\w+)[^"]*?\s(?:in|of)\s+([^"]+)"/g)) said.push(`${m[2]}.map((${m[1]}) => ${m[1]})`);
  } else {
    for (const m of template.matchAll(/\{#each\s+([^}]+?)\s+as\s+(\w+)[^}]*\}/g)) said.push(`${m[1]}.map((${m[2]}) => ${m[2]})`);
    for (const m of template.matchAll(/\{(?:#if|:else if|@html|#await|#key)?\s*([^#:/@{}][^{}]*)\}/g)) said.push(m[1]);
  }
  return `${scripts.join("\n")}\n${said.map((s) => `;(${s.trim()});`).join("\n")}`;
}

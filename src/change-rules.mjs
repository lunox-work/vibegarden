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
import { capital, squash } from "./util.mjs";

const K = ts.SyntaxKind;
const ORDERED = new Map([[K.GreaterThanToken, ">"], [K.GreaterThanEqualsToken, ">="], [K.LessThanToken, "<"], [K.LessThanEqualsToken, "<="]]);
const FLIPPED = { ">": "<", ">=": "<=", "<": ">", "<=": ">=" };
// Numbers of the screen and of the machine, and not of what a person may do
const UNMET = /cache|\bttl\b|\bstale|expir|elapsed|timeout|\bdelay|interval|debounce|throttle|duration|animat|\bframe|scroll|inner (?:width|height)|client|offset|viewport|screen|breakpoint|window|\bdelta|velocity|progress|\bretr(?:y|ies)|\bindex\b|\bidx\b|perform|\bdate\b|\bnow\b|\btime\b|\bmoved?\b|\bdrag|swipe|\bpointer|\bmouse|\btouch|\bz index|opacity|\bport\b|\bstatus\b/i;
const FIELD_TAG = /^(?:input|textarea|select)$|(?:Input|Textarea|TextArea|TextField|Field|Select|Upload|Uploader|Dropzone|Checkbox|Picker)$/;
const FIELD_RULES = { required: "required", min: "min", max: "max", minLength: "min length", maxLength: "max length", pattern: "pattern", accept: "file types", maxSize: "max size", minSize: "min size", maxFiles: "max files" };
const VALIDATORS = { min: "min", max: "max", minLength: "min length", maxLength: "max length", length: "length", gt: "min", gte: "min", lt: "max", lte: "max", maxSize: "max size", minSize: "min size" };
// What tells one person from another: "role", "user role", never "repo role"
const WHO = /^(?:.*\b(?:user|member|membership|account|profile|session|viewer|person|actor|auth|me|current|my|own|employee|staff|customer|metadata)\b.*\b)?(?:roles?|permissions?|plan|tier|access(?: level)?|user type)$/;
const ASKS_WHO = /^(?:has|is|require|check|assert|ensure|with)[A-Z_]?\w*(?:role|permission)s?$/i, GIVES_WHO = /^(?:allowed|required?)(?:Roles?|Permissions?)$|^(?:roles|permissions?)$/, GATE = /Guard|Require|Protected|Route|Gate|^Can$/;
// Not who somebody is: who says a line of a chat, and what a part of a page is
const NOT_WHO = /^(?:assistant|system|tool|model|button|link|dialog|tab|menu|menuitem|option|checkbox|radio|img|alert|status|presentation|none)$/, CHAT = /\b(?:messages?|msg|chat|turn)\b/;
// Names a limit or a check may live on under
const INSTEAD = { limit: /limit|max|min(?![a-z])|full|exceed|over|too[A-Z]|quota|allow|valid|can[A-Z]/i, who: /admin|owner|member|role|permi|access|allow|auth|can[A-Z]|guard|protect/i };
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
    ts.forEachChild(node, walk);
  })(source);
  for (const name of twice) found.delete(name);
  return found;
}
function parsed(file, text) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, /\.[cm]?ts$/.test(file) ? ts.ScriptKind.TS : ts.ScriptKind.TSX);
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
  return { file, source, constants: declared(source), imports, passed, shown };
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
      const found = meant(here, node.text, depth), of = found && valueOf(found.here, found.node, depth + 1);
      return of ? { ...of, name: node.text } : null;
    }
    // LIMITS.upload, and limits.upload of a module taken whole
    if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression)) {
      const from = here.imports.get(node.expression.text);
      const found = from?.name === "*" ? exported(resolve(here.file, from.from), node.name.text, depth) : meant(here, node.expression.text, depth);
      if (!found) return null;
      if (from?.name === "*") { const of = valueOf(found.here, found.node, depth + 1); return of && { ...of, name: node.name.text }; }
      const object = bare(found.node), one = object && ts.isObjectLiteralExpression(object) ? object.properties.find((p) => ts.isPropertyAssignment(p) && p.name.getText(found.here.source).replace(/["']/g, "") === node.name.text) : null;
      const of = one && valueOf(found.here, one.initializer, depth + 1);
      return of ? { ...of, name: node.name.text } : null;
    }
    return null;
  }
  return { at, valueOf };
}

// ---- What a file limits ----
const MB = 1024 * 1024;
// The unit a constant's name gives, taken out of it
const NAMED_UNITS = [[/ (?:in )?(?:mb|megabytes?)$/, "MB"], [/ (?:in )?(?:kb|kilobytes?)$/, "KB"], [/ (?:in )?(?:gb|gigabytes?)$/, "GB"], [/ (?:in )?percent(?:age)?$/, "%"], [/ (?:in )?days$/, "days"], [/ (?:in )?hours$/, "hours"], [/ (?:in )?(?:minutes|mins)$/, "minutes"]];
const BYTES = / (?:in )?bytes$/, SIZED = /\bsize\b|bytes|byte length/, OF_FILE = /\bfiles?\b|blob|upload|image|photo|picture|video|audio|attachment|document|avatar|body|bytes|bucket/;
const number = (n) => (Math.abs(n) >= 1e4 ? n.toLocaleString("en-US") : String(Math.round(n * 1000) / 1000));
function inBytes(n) {
  for (const [unit, by] of [["GB", 1024 ** 3], ["MB", MB], ["KB", 1024], ["GB", 1e9], ["MB", 1e6], ["KB", 1000]]) if (n >= by && Number.isInteger(n / by * 10)) return `${number(n / by)} ${unit}`;
  return `${number(n)} bytes`;
}
// The component or function a node is in, outermost and innermost: "Upload > onDrop"
function around(node) {
  const names = [];
  for (let at = node.parent; at; at = at.parent) {
    if ((ts.isFunctionDeclaration(at) || ts.isMethodDeclaration(at) || ts.isClassDeclaration(at)) && at.name) names.unshift(at.name.getText());
    else if ((ts.isArrowFunction(at) || ts.isFunctionExpression(at)) && at.parent && (ts.isVariableDeclaration(at.parent) || ts.isPropertyAssignment(at.parent))) names.unshift(at.parent.name.getText());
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
function refuses(node) {
  let at = node;
  while (at.parent && (ts.isParenthesizedExpression(at.parent) || ts.isPrefixUnaryExpression(at.parent) || (ts.isBinaryExpression(at.parent) && [K.AmpersandAmpersandToken, K.BarBarToken].includes(at.parent.operatorToken.kind)))) at = at.parent;
  const { parent } = at;
  if (ts.isJsxExpression(parent)) return ts.isJsxAttribute(parent.parent) && /^(?:disabled|isDisabled|aria-disabled)$/.test(parent.parent.name.getText());
  if (!ts.isIfStatement(parent) || parent.expression !== at) return false;
  const { thenStatement: then } = parent, last = ts.isBlock(then) ? then.statements.at(-1) : then;
  if (!last) return false;
  if (ts.isThrowStatement(last)) return true;
  const given = ts.isReturnStatement(last) && bare(last.expression);
  return ts.isReturnStatement(last) && !(given && (ts.isJsxElement(given) || ts.isJsxSelfClosingElement(given) || ts.isJsxFragment(given)));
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
  const add = (node, what, name, given, said, { at = null, match = null, plain = true, ...more } = {}) => { const scope = around(node).join(" > "); rules.push({ key: `${scope}|${what}`, scope, what, name: capital(name), value: given, said, place: at ?? { here, node }, match, plain, within: unitOf(node), cut: given, ...more }); };

  // file.size > MAX_UPLOAD
  function comparison(node) {
    const sign = ORDERED.get(node.operatorToken.kind);
    if (!sign || inLoop(node)) return;
    const [a, b] = [code.valueOf(here, node.left), code.valueOf(here, node.right)];
    const left = typeof a?.value === "number", right = typeof b?.value === "number";
    // With what only the running app knows: it had a limit all the same
    if (!left && !right) for (const one of [node.left, node.right]) unread.add(`${around(node).join(" > ")}|${squash(one.getText(here.source))}`);
    if (left === right) return;
    const limit = left ? a : b, op = left ? FLIPPED[sign] : sign;
    let of = squash((left ? node.right : node.left).getText(here.source)), unit = null;
    // Divided down to megabytes before it is compared
    const divided = /\s*\/\s*(?:\(?\s*1024\s*(?:\*|\/)\s*1024\s*\)?|1048576|1e6|1_?000_?000)\s*\)?$/.exec(of);
    if (divided) { of = of.slice(0, divided.index).replace(/^\(+/, ""); unit = "MB"; }
    if (of.length > 80 || /^[\d"'`]/.test(of)) return;
    const subject = subjectOf(of), called = limit.name ? wordsOf(limit.name) : null;
    if (UNMET.test(`${subject} ${called ?? ""}`) || /\(|=>|[&|?:]/.test(subject) || !/[a-z]{2}/.test(subject)) return;
    const { name, text } = measured(called ?? `${subject} limit`, limit.value, unit, `${subject} ${called ?? ""}`);
    // > 5 and <= 5 part the same numbers, and so do > 5 and >= 6
    const over = op === ">" || op === "<=";
    add(node, of, name, text, "limit", {
      at: limit.at, plain: !limit.pattern, op, over, cut: Number.isInteger(limit.value) ? limit.value + (over ? 0.5 : -0.5) : `${limit.value}${over ? "+" : "-"}`,
      // A number so small asks whether there is any: no limit, unless it was or became one
      quiet: !called && [-1, 0, 1].includes(limit.value), sided: refuses(node), subject: of,
    });
  }
  // The call round a thing is how it is counted: Number(form.price)
  function subjectOf(of) {
    return wordsOf(of.replace(/\(\)|[?!]/g, "").replace(/^(?:Number|parseInt|parseFloat|String|Math\.\w+)\((.*?)(?:,\s*10)?\)$/, "$1").replace(/\.length$/, (_, at, whole) => (/[^s]s$/.test(whole.slice(0, at)) ? "" : " length")).replace(/^(?:this|props|state|data|values|form|formData|input|e|event)\./, ""));
  }
  // user.role !== "admin", ["admin", "owner"].includes(user.role): all that
  // one function asks of one thing is one rule
  function who(node, of, values) {
    const subject = subjectOf(of);
    if (of.length > 80 || !WHO.test(subject) || CHAT.test(subject) || values.some((v) => NOT_WHO.test(v)) || /\(|=>|[&|?:]/.test(subject)) return;
    // A plan picked on the page, and not the one somebody is on
    if (/^(?:plan|tier)$/.test(subject) && !(ts.isBinaryExpression(node) && refuses(node))) return;
    asked(node, of, `${subject} checked`, values);
  }
  function asked(node, what, name, values) {
    const key = `${around(node).join(" > ")}|who ${what}`, before = rules.find((rule) => rule.key === key), all = [...new Set([...before?.all ?? [], ...values])];
    if (!values.length) { unread.add(key); return; }
    if (before) Object.assign(before, { all, value: all.join(", "), cut: [...all].sort().join("\n") });
    else add(node, `who ${what}`, name, all.join(", "), "limit", { all, cut: [...all].sort().join("\n"), sided: true, subject: what });
  }
  const textsIn = (node) => { const list = bare(node), one = code.valueOf(here, list); return typeof one?.value !== "string" ? (list && ts.isPropertyAccessExpression(list) && ts.isIdentifier(list.expression) && /^[A-Z]/.test(list.expression.text) ? [list.name.text] : []) : one.at.node && ts.isArrayLiteralExpression(one.at.node) ? one.value.split(", ") : [one.value]; };
  function equality(node) {
    if (![K.EqualsEqualsEqualsToken, K.EqualsEqualsToken, K.ExclamationEqualsEqualsToken, K.ExclamationEqualsToken].includes(node.operatorToken.kind)) return;
    for (const [one, other] of [[node.left, node.right], [node.right, node.left]]) if (ts.isIdentifier(bare(one)) || ts.isPropertyAccessExpression(bare(one))) who(node, squash(one.getText(here.source)), textsIn(other));
  }
  function asksWho(node) {
    const call = node.expression, name = ts.isIdentifier(call) ? call.text : ts.isPropertyAccessExpression(call) ? call.name.text : "";
    if (name === "includes" && ts.isPropertyAccessExpression(call) && node.arguments.length === 1) {
      // Either way round: user.roles.includes("admin")
      who(node, squash(node.arguments[0].getText(here.source)), textsIn(call.expression));
      who(node, squash(call.expression.getText(here.source)), textsIn(node.arguments[0]));
    } else if (ASKS_WHO.test(name) || (name === "can" && node.arguments.length)) asked(node, name, /permission|^can$/i.test(name) ? "permission checked" : "role checked", node.arguments.flatMap(textsIn));
  }
  // <RequireRole role="admin">, never role="button" of a plain tag
  function gate(tag) {
    const kind = tag.tagName.getText(here.source);
    if (/^[a-z]/.test(kind)) return;
    for (const p of tag.attributes.properties) if (ts.isJsxAttribute(p) && p.initializer) {
      const name = p.name.getText(here.source);
      if (GIVES_WHO.test(name) || (GATE.test(kind) && /^(?:role|permission)$/.test(name))) asked(tag, `${kind} ${name}`, `${wordsOf(name).replace(/^(?:allowed|required?) /, "")} checked`, textsIn(ts.isStringLiteral(p.initializer) ? p.initializer : p.initializer.expression));
    }
  }
  function measured(called, value, unit, about) {
    let name = called;
    for (const [named, its] of NAMED_UNITS) if (named.test(name) && name.replace(named, "")) { name = name.replace(named, ""); unit ??= its; break; }
    if (unit) return { name, text: unit === "%" ? `${number(value)}%` : `${number(value)} ${value === 1 ? unit.replace(/s$/, "") : unit}` };
    const bytes = BYTES.test(name) || (value >= 1000 && SIZED.test(about) && OF_FILE.test(about));
    return { name: name.replace(BYTES, ""), text: bytes ? inBytes(value) : number(value) };
  }

  // notes: z.string(), with no limit of its own: "none", for the version that
  // gives it one, whether it has to be given, and what it may be. The whole
  // chain is written there, so none is certain
  const HAS = { max: /^(?:max|lt|lte|length|negative|nonpositive)$/, min: /^(?:min|gt|gte|length|nonempty|positive|nonnegative)$/ };
  function schemaField(node) {
    if (ts.isPropertyAccessExpression(node.parent) || !ts.isPropertyAssignment(node.parent)) return;
    const calls = [];
    let at = node, first = null;
    while (ts.isCallExpression(at) && ts.isPropertyAccessExpression(at.expression)) { calls.push(at.expression.name.text); first = at; at = at.expression.expression; }
    if (!ts.isIdentifier(at) || at.text !== "z" || !first) return;
    const path = [], words = wordsOf(node.parent.name.getText(here.source).replace(/["']/g, "")), about = calls.at(-1);
    for (let up = node.parent; up; up = up.parent) if (ts.isPropertyAssignment(up) || ts.isVariableDeclaration(up)) path.unshift(up.name.getText(here.source));
    const place = { at: { here, node } };
    if (!calls.some((name) => /^(?:pipe|transform|and|or|preprocess|catch)$/.test(name))) add(node, `${path.join(".")} required`, words, calls.some((name) => /^(?:optional|nullish|default)$/.test(name)) ? "optional" : "required", "field", place);
    if (about === "enum") {
      const given = code.valueOf(here, first.arguments[0]);
      if (typeof given?.value === "string") add(node, `${path.join(".")} choices`, `${words} choices`, given.value, "field", { at: given.at });
      return;
    }
    if (!["string", "number", "array"].includes(about) || UNMET.test(words) || calls.some((name) => /^(?:pipe|transform|and|or)$/.test(name))) return;
    for (const rule of ["min", "max"]) if (!calls.some((name) => HAS[rule].test(name))) add(node, `${path.join(".")} ${rule}`, `${words} ${rule}${{ string: " length", array: " items" }[about] ?? ""}`, "none", "limit", place);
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
    if (!UNMET.test(words)) add(node, `${path.join(".")} ${rule}`, name, text, "limit", { at: given.at });
  }

  // <input maxLength={10}>, register("name", { maxLength: 10 })
  const attribute = (tag, name) => tag.attributes.properties.find((p) => ts.isJsxAttribute(p) && p.name.getText(here.source) === name);
  const given = (attr) => (!attr ? null : !attr.initializer ? { value: true, at: { here, node: attr } } : ts.isStringLiteral(attr.initializer) ? { value: attr.initializer.text, at: { here, node: attr.initializer } } : code.valueOf(here, attr.initializer.expression));
  const written = (attr) => { const of = given(attr)?.value; return typeof of === "string" ? squash(of) : null; };
  const wordsIn = (node) => squash(node.children?.map((c) => (ts.isJsxText(c) ? c.text : ts.isJsxElement(c) ? wordsIn(c) : ts.isJsxExpression(c) && c.expression && ts.isStringLiteral(c.expression) ? c.expression.text : "")).join(" ") ?? "");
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
    // Only a label a person reads names the field on the page
    return { key: plain ?? label, words: label ? label.replace(/[\s:*]+$/, "") : plain ? wordsOf(plain) : written(attribute(tag, "placeholder")), shown: !!label };
  }
  const ruleText = (rule, value) => (value === null ? "none" : rule === "accept" ? String(value).split(/\s*,\s*/).join(", ") : typeof value === "number" ? number(value) : typeof value === "string" && /^\d+$/.test(value) ? value : String(value));
  // rules(rule): its value, null where it has none, undefined where only the
  // running app knows. placeOf(rule): where it is written
  function field(node, label, rules, placeOf) {
    if (!label.key || !label.words) return;
    const match = label.shown ? { k: "field", l: label.words } : null;
    for (const [rule, words] of Object.entries(FIELD_RULES)) {
      const of = rules(rule);
      if (of === undefined) continue;
      const more = { at: placeOf(rule), match, plain: rule !== "pattern" };
      if (rule === "required") add(node, `${label.key} ${rule}`, label.words, of === null || of === false ? "optional" : "required", "field", more);
      else {
        const size = /Size$/.test(rule) && typeof of === "number" ? inBytes(of) : null;
        add(node, `${label.key} ${rule}`, `${label.words} ${words}`, size ?? ruleText(rule, of), "field", more);
      }
    }
  }
  function jsxField(tag) {
    const name = tag.tagName.getText(here.source);
    if (!FIELD_TAG.test(name) || /^(?:submit|button|reset|hidden|image)$/.test(written(attribute(tag, "type")) ?? "")) return;
    // What is spread on it may hold any of them
    const open = tag.attributes.properties.some((p) => ts.isJsxSpreadAttribute(p));
    field(tag, labelOf(tag), (rule) => { const attr = attribute(tag, rule); return attr ? given(attr)?.value : open ? undefined : null; },
      (rule) => { const attr = attribute(tag, rule); return attr ? given(attr)?.at ?? { here, node: attr } : { here, node: tag }; });
  }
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
      if (!found) return null;
      const { value } = found;
      // required: "Please give a name"
      const of = value && code.valueOf(here, value)?.value;
      return rule === "required" && typeof of === "string" ? !!of : of;
    }, (rule) => { const { one, value } = option(rule) ?? {}; return (value && code.valueOf(here, value)?.at) ?? { here, node: one ?? node }; });
  }

  // Where a link, button or redirect leads
  const leads = (value) => typeof value === "string" && /^(?:\/(?!\/)|https?:|mailto:|tel:|#)/.test(value);
  function link(tag, element) {
    for (const name of ["href", "to", "action"]) {
      const attr = attribute(tag, name), to = attr && given(attr)?.value;
      if (!leads(to) || (name === "action" && tag.tagName.getText(here.source) !== "form")) continue;
      const kind = tag.tagName.getText(here.source), words = (element && wordsIn(element)) || written(attribute(tag, "aria-label")) || written(attribute(tag, "title"));
      if (kind === "link") return;
      const at = given(attr).at, button = /button/i.test(kind);
      if (/^(?:Navigate|Redirect)$/.test(kind)) { const [where] = around(tag).slice(-1); if (where) add(tag, "redirect", `${wordsOf(where)} leads to`, to, "link", { at, match: { page: true } }); }
      else if (words) add(tag, `link ${words}`, `${button ? "button" : "link"} “${words.length > 40 ? `${words.slice(0, 39).trimEnd()}…` : words}” leads to`, to, "link", { at, match: { k: button ? "button" : "link", x: words } });
      return;
    }
  }
  function redirect(node) {
    const call = node.expression, name = ts.isIdentifier(call) ? call.text : null, router = ts.isPropertyAccessExpression(call) && /^(?:push|replace|assign)$/.test(call.name.text) && /(?:router|history|navigation|location)$/i.test(call.expression.getText(here.source));
    if (!(name && Object.hasOwn(GOES, name)) && !router) return;
    const goes = node.arguments.map((arg) => code.valueOf(here, arg)).find((of) => leads(of?.value)), where = around(node).at(-1);
    if (goes && where && !inJsx(node)) add(node, "redirect", `${wordsOf(where.replace(/^(?:handle|on)(?=[A-Z])/, ""))} leads to`, goes.value, "link", { at: goes.at, match: { page: true } });
  }

  (function walk(node) {
    if (ts.isBinaryExpression(node)) { comparison(node); equality(node); }
    else if (ts.isCallExpression(node)) { validator(node); schemaField(node); asksWho(node); registered(node); redirect(node); }
    else if (ts.isJsxSelfClosingElement(node)) { jsxField(node); gate(node); link(node, null); }
    else if (ts.isJsxElement(node)) { jsxField(node.openingElement); gate(node.openingElement); link(node.openingElement, node); }
    ts.forEachChild(node, walk);
  })(here.source);
  return rules;
}

// ---- Which rule is which ----
const alike = (a, b) => a.cut === b.cut;
const rootOf = (rule) => /^[A-Za-z_$][\w$]*/.exec(rule.subject ?? "")?.[0] ?? null;
const grouped = (rules, key) => { const by = new Map(); for (const rule of rules) (by.get(key(rule)) ?? by.set(key(rule), []).get(key(rule))).push(rule); return by; };
// What a file's functions are called, and what each hands to which call
function shapeOf(here) {
  const scopes = new Set([""]), calls = new Map(), names = new Set();
  (function walk(node) {
    if (ts.isIdentifier(node)) names.add(node.text);
    if (ts.isFunctionLike(node) || ts.isClassDeclaration(node)) { const first = node.body ?? node.members?.[0]; if (first) scopes.add(around(ts.isBlock(first) ? first : { parent: node }).join(" > ")); }
    if (ts.isCallExpression(node)) {
      const scope = around(node).join(" > "), of = calls.get(scope) ?? calls.set(scope, new Map()).get(scope), name = squash(node.expression.getText(here.source));
      const given = of.get(name) ?? of.set(name, new Set()).get(name);
      for (const arg of node.arguments) (function inner(at) { if (ts.isFunctionLike(at)) return; if (ts.isIdentifier(at)) given.add(at.text); ts.forEachChild(at, inner); })(arg);
    }
    ts.forEachChild(node, walk);
  })(here.source);
  return { scopes, calls, names };
}
// Whether one version hands what a rule is about to a call the other doesn't
// make: the rule may live on in there
function handed(rule, mine, other) {
  const root = rootOf(rule), of = other.calls.get(rule.scope), had = mine.calls.get(rule.scope);
  return [...of ?? []].some(([name, given]) => given.has(root) && !had?.get(name)?.has(root));
}

// before, after: { text(file), resolve(from, name) } of each version. Returns
// what reads one file's: [{ file, kind, name, before, after, code, match?,
// plain? }], in the order they stand in the code. code: the lines that hold
// it in each version (snippetOf), of one that came or went the one side's;
// match: what it is on each page. A file takes some milliseconds. Once every
// file is read, .settled(rules) leaves out those that only moved between them
export function rulesReader(before, after) {
  const [was, now] = [codeOf(before), codeOf(after)], came = [], went = [];
  const nameOf = (rule) => `${rule.name}\n${rule.cut}`;
  function read(file) {
    const A = rulesIn(was, file), B = rulesIn(now, file), pairs = new Map();
    // The same rule asked twice is one, and one that is as it was is no news
    const once = (rules) => [...new Map(rules.map((rule) => [`${rule.key}\n${rule.cut}`, rule])).values()];
    let left = once(A), right = once(B);
    const drop = (a, b) => { if (a) left = left.filter((x) => x !== a); if (b) right = right.filter((x) => x !== b); };
    const pair = (a, b) => { drop(a, b); if (!alike(a, b) && !(a.quiet && b.quiet)) pairs.set(b, a); };
    const both = (key, may = () => true) => {
      const as = grouped(left, key), bs = grouped(right, key);
      for (const [k, list] of as) { const [a, ...others] = list, [b, ...more] = bs.get(k) ?? []; if (b && !others.length && !more.length && may(a, b)) pair(a, b); }
    };
    for (const a of left) { const b = right.find((x) => x.key === a.key && alike(a, x)); if (b) drop(a, b); }
    both((rule) => rule.key);
    // Two limits of one thing: the least it may be, and the most
    both((rule) => `${rule.key}\n${rule.op ? rule.op[0] : ""}`);
    // Two that can't be told apart: neither is said
    for (const key of left.map((rule) => rule.key)) if (right.some((rule) => rule.key === key)) { left = left.filter((rule) => rule.key !== key); right = right.filter((rule) => rule.key !== key); }
    if (left.length || right.length) {
      const [mine, its] = [was.at(file), now.at(file)].map((here) => here && shapeOf(here));
      if (mine && its) {
        // Moved within the file as it is
        for (const a of left) { const b = right.find((x) => x.what === a.what && alike(a, x)); if (b) drop(a, b); }
        // In a function called something else now
        both((rule) => rule.what, (a, b) => !its.scopes.has(a.scope) && !mine.scopes.has(b.scope));
        // Of a thing called something else now
        const renamed = (a, b) => rootOf(a) && rootOf(b) && !its.names.has(rootOf(a)) && !mine.names.has(rootOf(b));
        both((rule) => `${rule.scope}\n${rule.op ? rule.op[0] : rule.key}\n${rule.op ? rule.subject.slice(rootOf(rule)?.length ?? 0) : ""}`, (a, b) => !!a.op && !!b.op && renamed(a, b));
        for (const [rules, there, own, others, all] of [[left, its, mine, B, went], [right, mine, its, A, came]]) for (const rule of rules) {
          if (!rule.sided || rule.quiet || !there.scopes.has(rule.scope) || others.unread.has(rule.key) || handed(rule, own, there)) continue;
          // What one version alone has a name for may be the same, asked another way
          const instead = INSTEAD[rule.op ? "limit" : "who"];
          if ([...there.names].some((name) => !own.names.has(name) && instead.test(name))) continue;
          // What was written another way before may have been the same limit
          if (rule.op && there.names.has(rootOf(rule)) === false && own.names.has(rootOf(rule)) && rules === left) continue;
          all.push({ file, rule });
        }
      }
    }
    // Every rule only one side has, for what moved to or from another file
    lone.went.push(...left.map(nameOf)); lone.came.push(...right.map(nameOf));

    const changed = [], seen = new Set();
    const tell = (old, rule) => {
      const { said, name, plain, within } = rule ?? old;
      // Where only the boundary moved, or it too, in words
      const worded = old?.op && rule?.op && old.over !== rule.over, text = (x) => (!x ? "none" : !worded ? x.value : { ">": `more than ${x.value}`, ">=": `${x.value} or more`, "<": `less than ${x.value}`, "<=": `${x.value} or less` }[x.op]);
      const one = { file, kind: said, name, before: text(old), after: text(rule) }, key = JSON.stringify(one);
      if (seen.has(key)) return;
      seen.add(key);
      one.code = { ...(old ? { before: snippetOf(old.place) } : {}), ...(rule ? { after: snippetOf(rule.place) } : {}) };
      if (old?.match || rule?.match) one.match = { before: old?.match ?? null, after: rule?.match ?? null };
      if (plain === false || old?.plain === false) one.plain = false;
      // Where it is, for the pages that use that part of the file; no part of what is said
      Object.defineProperty(one, "within", { value: within, enumerable: false });
      if (!old || !rule) Object.defineProperty(one, "lone", { value: [old ? "came" : "went", nameOf(old ?? rule)], enumerable: false });
      changed.push(one);
    };
    const news = new Set(came.filter((x) => x.file === file).map((x) => x.rule));
    for (const rule of once(B)) if (pairs.has(rule)) tell(pairs.get(rule), rule); else if (news.has(rule)) tell(null, rule);
    for (const { file: of, rule } of went) if (of === file) tell(rule, null);
    return changed;
  }
  const lone = { came: [], went: [] };
  read.settled = (rules) => rules.filter((rule) => !rule.lone || !lone[rule.lone[0]].includes(rule.lone[1]));
  return read;
}
export const rulesBetween = (files, before, after) => { const read = rulesReader(before, after); return read.settled(files.flatMap(read)); };

// The constants a file gives to others that aren't the same in both, for
// whoever uses them has another rule: told from the file alone
export function constantsChanged(file, before, after) {
  const read = (side) => { const code = codeOf(side), here = code.at(file); return new Map([...here?.constants ?? []].map(([name, node]) => { const given = bare(node); return [name, given && ts.isObjectLiteralExpression(given) ? squash(given.getText(here.source)) : code.valueOf(here, node)?.value]; })); };
  const a = read(before), b = read(after);
  return [...b].some(([name, value]) => value !== undefined && a.has(name) && a.get(name) !== value) || [...b].some(([name, value]) => value !== undefined && !a.has(name));
}

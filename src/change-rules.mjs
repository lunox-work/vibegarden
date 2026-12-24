// The rules of an app a change made another: a limit, what a form's field
// accepts, where a link leads. Read from the code of both versions with the
// TypeScript parser, for a page often doesn't print them, and said as from
// the code: no browser saw one. Nothing here reads git or opens a page.
//
// A rule is told by where it is used, not by the constant that holds it, so
// a constant renamed or moved is the same rule, and a number nobody meets (a
// cache's age, an animation's length) is none. Two that can't be told apart
// are left out: a wrong before and after is worse than none.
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
  const add = (node, what, name, given, said, { at = null, match = null, plain = true } = {}) => rules.push({ key: `${around(node).join(" > ")}|${what}`, name: capital(name), value: given, said, place: at ?? { here, node }, match, plain, within: unitOf(node) });

  // file.size > MAX_UPLOAD
  function comparison(node) {
    const sign = ORDERED.get(node.operatorToken.kind);
    if (!sign || inLoop(node)) return;
    const [a, b] = [code.valueOf(here, node.left), code.valueOf(here, node.right)];
    const left = typeof a?.value === "number", right = typeof b?.value === "number";
    if (left === right) return;
    const limit = left ? a : b, op = left ? FLIPPED[sign] : sign;
    let of = squash((left ? node.right : node.left).getText(here.source)), unit = null;
    // Divided down to megabytes before it is compared
    const divided = /\s*\/\s*(?:\(?\s*1024\s*(?:\*|\/)\s*1024\s*\)?|1048576|1e6|1_?000_?000)\s*\)?$/.exec(of);
    if (divided) { of = of.slice(0, divided.index).replace(/^\(+/, ""); unit = "MB"; }
    if (of.length > 80 || /^[\d"'`]/.test(of)) return;
    // The call round a thing is how it is counted: Number(form.price)
    const subject = wordsOf(of.replace(/\(\)|[?!]/g, "").replace(/^(?:Number|parseInt|parseFloat|String|Math\.\w+)\((.*?)(?:,\s*10)?\)$/, "$1").replace(/\.length$/, (_, at, whole) => (/[^s]s$/.test(whole.slice(0, at)) ? "" : " length")).replace(/^(?:this|props|state|data|values|form|formData|input|e|event)\./, ""));
    const called = limit.name ? wordsOf(limit.name) : null;
    if (UNMET.test(`${subject} ${called ?? ""}`) || /\(|=>|[&|?:]/.test(subject) || !/[a-z]{2}/.test(subject)) return;
    // A number so small that it asks whether there is any
    if (!called && [-1, 0, 1].includes(limit.value)) return;
    const { name, text } = measured(called ?? `${subject} limit`, limit.value, unit, `${subject} ${called ?? ""}`);
    add(node, `${of} ${op}`, name, text, "limit", { at: limit.at, plain: !limit.pattern });
  }
  function measured(called, value, unit, about) {
    let name = called;
    for (const [named, its] of NAMED_UNITS) if (named.test(name) && name.replace(named, "")) { name = name.replace(named, ""); unit ??= its; break; }
    if (unit) return { name, text: unit === "%" ? `${number(value)}%` : `${number(value)} ${value === 1 ? unit.replace(/s$/, "") : unit}` };
    const bytes = BYTES.test(name) || (value >= 1000 && SIZED.test(about) && OF_FILE.test(about));
    return { name: name.replace(BYTES, ""), text: bytes ? inBytes(value) : number(value) };
  }

  // notes: z.string(), with no limit of its own: "none", for the version that
  // gives it one. The whole chain is written there, so none is certain
  function unlimited(node) {
    if (ts.isPropertyAccessExpression(node.parent) || !ts.isPropertyAssignment(node.parent)) return;
    const calls = [];
    let at = node;
    while (ts.isCallExpression(at) && ts.isPropertyAccessExpression(at.expression)) { calls.push(at.expression.name.text); at = at.expression.expression; }
    if (!ts.isIdentifier(at) || at.text !== "z" || !["string", "number"].includes(calls.at(-1)) || calls.some((name) => /^(?:max|lt|lte|length|pipe|transform|and|or)$/.test(name))) return;
    const path = [], words = wordsOf(node.parent.name.getText(here.source).replace(/["']/g, ""));
    for (let up = node.parent; up; up = up.parent) if (ts.isPropertyAssignment(up) || ts.isVariableDeclaration(up)) path.unshift(up.name.getText(here.source));
    if (!UNMET.test(words)) add(node, `${path.join(".")} max`, `${words} max${calls.at(-1) === "string" ? " length" : ""}`, "none", "limit", { at: { here, node } });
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
    if (ts.isBinaryExpression(node)) comparison(node);
    else if (ts.isCallExpression(node)) { validator(node); unlimited(node); registered(node); redirect(node); }
    else if (ts.isJsxSelfClosingElement(node)) { jsxField(node); link(node, null); }
    else if (ts.isJsxElement(node)) { jsxField(node.openingElement); link(node.openingElement, node); }
    ts.forEachChild(node, walk);
  })(here.source);
  return rules;
}

// One of each key: the same limit asked twice is one, and two that differ
// under one key can't be told apart
function byKey(rules) {
  const found = new Map();
  for (const rule of rules) {
    const was = found.get(rule.key);
    found.set(rule.key, was === undefined ? rule : was && was.value === rule.value ? was : null);
  }
  return found;
}

// before, after: { text(file), resolve(from, name) } of each version. Returns
// what reads one file's: [{ file, kind, name, before, after, code, match?,
// plain? }], in the order they stand in the code. code: the lines that hold
// it in each version (snippetOf); match: what it is on each page. A file
// takes some milliseconds
export function rulesReader(before, after) {
  const [was, now] = [codeOf(before), codeOf(after)];
  return (file) => {
    const a = byKey(rulesIn(was, file)), b = byKey(rulesIn(now, file)), seen = new Set(), changed = [];
    for (const [key, rule] of b) {
      const old = a.get(key);
      if (!old || !rule || old.value === rule.value) continue;
      const one = { file, kind: rule.said, name: rule.name, before: old.value, after: rule.value };
      const said = JSON.stringify(one);
      if (seen.has(said)) continue;
      seen.add(said);
      one.code = { before: snippetOf(old.place), after: snippetOf(rule.place) };
      if (old.match || rule.match) one.match = { before: old.match, after: rule.match };
      if (!old.plain || !rule.plain) one.plain = false;
      // Where it is, for the pages that use that part of the file; no part of what is said
      Object.defineProperty(one, "within", { value: rule.within, enumerable: false });
      changed.push(one);
    }
    return changed;
  };
}
export const rulesBetween = (files, before, after) => files.flatMap(rulesReader(before, after));

// The constants a file gives to others that aren't the same in both, for
// whoever uses them has another rule: told from the file alone
export function constantsChanged(file, before, after) {
  const read = (side) => { const code = codeOf(side), here = code.at(file); return new Map([...here?.constants ?? []].map(([name, node]) => { const given = bare(node); return [name, given && ts.isObjectLiteralExpression(given) ? squash(given.getText(here.source)) : code.valueOf(here, node)?.value]; })); };
  const a = read(before), b = read(after);
  return [...b].some(([name, value]) => value !== undefined && a.has(name) && a.get(name) !== value) || [...b].some(([name, value]) => value !== undefined && !a.has(name));
}

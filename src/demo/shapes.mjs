// What the app itself says its data looks like, for a demo login
// (src/demo/account.mjs): its tables with their columns, its TypeScript
// types, and the values its code compares a field with. Read from the code
// alone, in a fixed order, so the same code always gives the same shapes.
// Spec: docs/specs/2026-12-17-demo-login-design.md
//
// A type is { t, nullable, values, of, keys, table }: t is "string",
// "number", "boolean", "date", "json", "array" (of), "object" (keys),
// "function", "user" or "session" (a sign-in library's own), or "unknown"
import ts from "typescript";
import { readReads, scriptOf } from "./reads.mjs";

const K = ts.SyntaxKind;
const MAX_DEPTH = 6;
export const camel = (s) => s.replace(/[_-]+([a-z0-9])/gi, (_, c) => c.toUpperCase());
export const snake = (s) => s.replace(/([a-z0-9])([A-Z])/g, "$1_$2").replace(/-/g, "_").toLowerCase();
const nameOf = (node) => (!node ? null : ts.isIdentifier(node) || ts.isStringLiteralLike(node) || ts.isNumericLiteral(node) || ts.isPrivateIdentifier(node) ? node.text : null);
export const unwrap = (node) => {
  while (node && (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isNonNullExpression(node) || ts.isTypeAssertionExpression(node) || ts.isAwaitExpression(node))) node = node.expression;
  return node;
};
const strings = (node) => {
  node = unwrap(node);
  if (!node || !ts.isArrayLiteralExpression(node)) return null;
  const out = node.elements.map((e) => unwrap(e)).filter((e) => ts.isStringLiteralLike(e)).map((e) => e.text);
  return out.length && out.length === node.elements.length ? out : null;
};

// ---- SQL ----
const sqlType = (raw, enums) => {
  const type = raw.trim().toLowerCase().replace(/^public\./, "").replace(/"/g, "");
  if (/\[\]\s*$/.test(type)) return { t: "array", of: sqlType(type.replace(/\[\]\s*$/, ""), enums) };
  const bare = type.replace(/\s*\(.*$/, "").trim();
  if (enums.has(bare)) return { t: "string", values: enums.get(bare) };
  if (/^bool/.test(bare)) return { t: "boolean" };
  if (/^(?:smallint|integer|int\d?|bigint|bigserial|serial|numeric|decimal|real|double|float)/.test(bare)) return { t: "number" };
  if (/^(?:timestamp|date|datetime)/.test(bare)) return { t: "date" };
  if (/^jsonb?/.test(bare)) return { t: "json" };
  return { t: "string" };
};
// Split at commas that stand outside any bracket or quote
export function topLevel(text, by = ",") {
  const out = [];
  let depth = 0, quote = null, from = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) { if (c === quote) quote = null; continue; }
    if (c === "'" || c === '"') quote = c;
    else if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") depth--;
    else if (c === by && depth === 0) { out.push(text.slice(from, i)); from = i + 1; }
  }
  out.push(text.slice(from));
  return out.map((s) => s.trim()).filter(Boolean);
}
const balanced = (text, at) => {
  let depth = 0, quote = null;
  for (let i = at; i < text.length; i++) {
    const c = text[i];
    if (quote) { if (c === quote) quote = null; continue; }
    if (c === "'") quote = c;
    else if (c === "(") depth++;
    else if (c === ")" && --depth === 0) return text.slice(at + 1, i);
  }
  return "";
};
const inValues = (text) => { const m = /\bin\s*\(([^)]*)\)/i.exec(text) ?? /any\s*\(\s*array\s*\[([^\]]*)\]/i.exec(text); return m ? [...m[1].matchAll(/'([^']*)'/g)].map((x) => x[1]) : null; };
function sqlColumn(text, enums) {
  const m = /^"?([a-z_][\w$]*)"?\s+("?[a-z_][\w."]*"?(?:\s+(?:with(?:out)?\s+time\s+zone|varying|precision))?(?:\s*\([^)]*\))?(?:\s*\[\])*)([\s\S]*)$/i.exec(text.trim());
  if (!m || /^(?:primary|foreign|unique|check|constraint|exclude|like)$/i.test(m[1])) return null;
  const rest = m[3], type = sqlType(m[2], enums), values = /\bcheck\b/i.test(rest) ? inValues(rest) : null;
  const ref = /\breferences\s+(?:"?(\w+)"?\.)?"?(\w+)"?/i.exec(rest);
  return [m[1], { ...type, ...(values?.length ? { values } : {}), ...(/\bnot\s+null\b|\bprimary\s+key\b/i.test(rest) ? {} : { nullable: true }), ...(/\bunique\b|\bprimary\s+key\b/i.test(rest) ? { unique: true } : {}), ...(/\bdefault\s+'([^']+)'/i.test(rest) ? { starts: /\bdefault\s+'([^']+)'/i.exec(rest)[1] } : {}), ...(ref ? { ref: ref[1] === "auth" ? "auth.users" : ref[2] } : {}) }];
}
// Tables and enums in the app's SQL, its migrations in their order
function readSql(texts, shapes) {
  for (const raw of texts) {
    const text = raw.replace(/--[^\n]*/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
    for (const m of text.matchAll(/create\s+type\s+(?:"?public"?\.)?"?(\w+)"?\s+as\s+enum\s*\(([^)]*)\)/gi)) shapes.enums.set(m[1].toLowerCase(), [...m[2].matchAll(/'([^']*)'/g)].map((x) => x[1]));
    for (const m of text.matchAll(/alter\s+type\s+(?:"?public"?\.)?"?(\w+)"?\s+add\s+value\s+(?:if\s+not\s+exists\s+)?'([^']*)'/gi)) { const e = shapes.enums.get(m[1].toLowerCase()); if (e && !e.includes(m[2])) e.push(m[2]); }
    for (const m of text.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?(?:"?(\w+)"?\.)?"?(\w+)"?\s*\(/gi)) {
      if (m[1] && m[1].toLowerCase() !== "public") continue;
      const columns = {};
      for (const part of topLevel(balanced(text, m.index + m[0].length - 1))) {
        const c = sqlColumn(part, shapes.enums);
        if (c) columns[c[0]] = c[1];
        else {
          const check = /check\s*\(\s*\(?"?(\w+)"?/i.exec(part), values = check && inValues(part);
          if (values?.length && columns[check[1]]) columns[check[1]].values = values;
        }
      }
      if (Object.keys(columns).length) shapes.tables.set(m[2], { columns: { ...(shapes.tables.get(m[2])?.columns ?? {}), ...columns } });
    }
    for (const m of text.matchAll(/alter\s+table\s+(?:only\s+)?(?:if\s+exists\s+)?(?:"?public"?\.)?"?(\w+)"?([^;]*);/gi)) {
      const table = shapes.tables.get(m[1]);
      if (!table) continue;
      for (const part of topLevel(m[2])) {
        const add = /^add\s+(?:column\s+)?(?:if\s+not\s+exists\s+)?([\s\S]*)$/i.exec(part), c = add && sqlColumn(add[1], shapes.enums);
        if (c) table.columns[c[0]] = c[1];
        const drop = /^drop\s+column\s+(?:if\s+exists\s+)?"?(\w+)"?/i.exec(part);
        if (drop) delete table.columns[drop[1]];
      }
    }
  }
}

// ---- Prisma ----
function readPrisma(text, shapes) {
  for (const m of text.matchAll(/^\s*enum\s+(\w+)\s*\{([^}]*)\}/gm)) shapes.enums.set(m[1].toLowerCase(), m[2].split("\n").map((l) => l.replace(/\/\/.*/, "").trim().split(/\s+/)[0]).filter((v) => /^\w+$/.test(v)));
  const kinds = { String: "string", Boolean: "boolean", Int: "number", BigInt: "number", Float: "number", Decimal: "number", DateTime: "date", Json: "json", Bytes: "string" };
  for (const m of text.matchAll(/^\s*model\s+(\w+)\s*\{([^}]*)\}/gm)) {
    const columns = {};
    for (const line of m[2].split("\n")) {
      const f = /^\s*(\w+)\s+(\w+)(\[\])?(\?)?/.exec(line);
      if (!f) continue;
      const values = shapes.enums.get(f[2].toLowerCase()), t = values ? "string" : kinds[f[2]];
      // A relation to another model is no column of this one
      if (!t) continue;
      columns[f[1]] = f[3] ? { t: "array", of: { t } } : { t, ...(values ? { values } : {}), ...(f[4] ? { nullable: true } : {}), ...(/@default\("?(\w+)"?\)/.test(line) && t === "string" ? { starts: /@default\("?(\w+)"?\)/.exec(line)[1] } : {}) };
    }
    shapes.models.set(m[1], { columns });
  }
}

// ---- Drizzle: export const users = pgTable("users", { email: text("email") }) ----
function drizzleColumns(node, shapes) {
  const columns = {};
  for (const p of node.properties) {
    if (!ts.isPropertyAssignment(p) || !nameOf(p.name)) continue;
    let call = unwrap(p.initializer), nullable = true, array = false, values = null, kind = null, starts = null;
    while (call && ts.isCallExpression(call)) {
      const fn = call.expression;
      if (ts.isPropertyAccessExpression(fn)) {
        if (/^(?:notNull|primaryKey)$/.test(fn.name.text)) nullable = false;
        if (fn.name.text === "array") array = true;
        if (/^(?:default|\$default)$/.test(fn.name.text) && call.arguments[0] && ts.isStringLiteralLike(call.arguments[0])) starts = call.arguments[0].text;
        call = fn.expression;
        continue;
      }
      kind = nameOf(fn);
      for (const a of call.arguments) if (ts.isObjectLiteralExpression(a)) for (const q of a.properties) {
        if (!ts.isPropertyAssignment(q)) continue;
        if (nameOf(q.name) === "enum") values = strings(q.initializer);
        if (nameOf(q.name) === "mode" && nameOf(unwrap(q.initializer)) === "boolean") kind = "boolean";
        if (nameOf(q.name) === "mode" && /^timestamp/.test(nameOf(unwrap(q.initializer)) ?? "")) kind = "timestamp";
      }
      break;
    }
    if (!kind) continue;
    values ??= shapes.drizzleEnums.get(kind) ?? null;
    const t = /^bool/i.test(kind) ? "boolean" : /^(?:timestamp|date|datetime)$/i.test(kind) ? "date" : /^json/i.test(kind) ? "json" : /^(?:integer|int|serial|bigserial|smallint|bigint|real|numeric|decimal|double|float|mediumint|tinyint)/i.test(kind) ? "number" : "string";
    const type = { t, ...(values ? { values } : {}), ...(starts ? { starts } : {}) };
    columns[nameOf(p.name)] = { ...(array ? { t: "array", of: type } : type), ...(nullable ? { nullable: true } : {}) };
  }
  return columns;
}

// ---- TypeScript ----
const FIELD = /^(?:[a-z_$][\w$]*)$/i;
function fieldOf(node) {
  node = unwrap(node);
  if (!node) return null;
  // profile?.role, role, and (user.role ?? "").toLowerCase()
  if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && /^(?:toLowerCase|toUpperCase|trim|toString)$/.test(node.expression.name.text)) return fieldOf(node.expression.expression);
  if (ts.isBinaryExpression(node) && (node.operatorToken.kind === K.QuestionQuestionToken || node.operatorToken.kind === K.BarBarToken)) return fieldOf(node.left);
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  if (ts.isElementAccessExpression(node) && node.argumentExpression && ts.isStringLiteralLike(node.argumentExpression)) return node.argumentExpression.text;
  return ts.isIdentifier(node) && FIELD.test(node.text) ? node.text : null;
}
const EQUALS = new Set([K.EqualsEqualsEqualsToken, K.EqualsEqualsToken, K.ExclamationEqualsEqualsToken, K.ExclamationEqualsToken]);

// One source file's share: its named types, its constants, its Drizzle
// tables, and what its fields are compared with
function readSource(source, shapes) {
  const compare = (field, value) => {
    if (!field || value === "") return;
    const key = snake(field), set = shapes.compared.get(key) ?? new Set();
    set.add(value);
    shapes.compared.set(key, set);
  };
  (function visit(node) {
    if ((ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) && !shapes.types.has(node.name.text)) shapes.types.set(node.name.text, { node, source });
    else if (ts.isEnumDeclaration(node) && !shapes.types.has(node.name.text)) shapes.types.set(node.name.text, { node, source });
    else if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      const init = unwrap(node.initializer), name = node.name.text;
      if (ts.isStringLiteralLike(init)) { if (!shapes.constants.has(name)) shapes.constants.set(name, init.text); }
      else if (ts.isCallExpression(init)) {
        const fn = nameOf(init.expression) ?? (ts.isPropertyAccessExpression(init.expression) ? init.expression.name.text : null);
        if (fn === "object" && ts.isPropertyAccessExpression(init.expression) && init.arguments[0] && ts.isObjectLiteralExpression(unwrap(init.arguments[0]))) shapes.zod.set(name, unwrap(init.arguments[0]));
        else if (/^z(?:od)?\./.test(init.expression.getText(source))) shapes.zodOnes.set(name, init);
        if (/^(?:pg|mysql|sqlite)Enum$|^enum$/.test(fn ?? "") && strings(init.arguments[1])) shapes.drizzleEnums.set(name, strings(init.arguments[1]));
        else if (/^(?:pg|mysql|sqlite)Table$|^table$|^createTable$/.test(fn ?? "") && init.arguments[1] && ts.isObjectLiteralExpression(unwrap(init.arguments[1]))) shapes.drizzle.push([name, nameOf(init.arguments[0]), unwrap(init.arguments[1])]);
      } else if (ts.isNewExpression(init) && nameOf(init.expression) === "Set" && init.arguments?.[0] && ts.isArrayLiteralExpression(unwrap(init.arguments[0]))) { if (!shapes.values.has(name)) shapes.values.set(name, unwrap(init.arguments[0])); }
      else if (!shapes.values.has(name) && (ts.isArrayLiteralExpression(init) || ts.isObjectLiteralExpression(init))) shapes.values.set(name, init);
    } else if (ts.isPropertyAssignment(node) && nameOf(node.name)) {
      let call = unwrap(node.initializer);
      while (call && ts.isCallExpression(call) && ts.isPropertyAccessExpression(call.expression)) call = unwrap(call.expression.expression);
      if (call && ts.isCallExpression(call) && nameOf(call.expression) === "defineTable" && call.arguments[0] && ts.isObjectLiteralExpression(unwrap(call.arguments[0]))) shapes.tables.set(nameOf(node.name), { columns: convexKeys(unwrap(call.arguments[0])) });
    } else if (ts.isBinaryExpression(node) && EQUALS.has(node.operatorToken.kind)) {
      const a = unwrap(node.left), b = unwrap(node.right);
      if (ts.isStringLiteralLike(b)) compare(fieldOf(a), b.text);
      else if (ts.isStringLiteralLike(a)) compare(fieldOf(b), a.text);
    } else if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && /^(?:includes|has)$/.test(node.expression.name.text) && node.arguments.length === 1) {
      for (const v of strings(node.expression.expression) ?? []) compare(fieldOf(node.arguments[0]), v);
      // ACTIVE_STATUSES.includes(subscription.status): the list may be in
      // another file, so it is looked up once all are read
      const list = unwrap(node.expression.expression), field = fieldOf(node.arguments[0]);
      if (list && ts.isIdentifier(list) && field) shapes.listed.push(() => { for (const v of strings(shapes.values.get(list.text)) ?? []) compare(field, v); });
    } else if (ts.isSwitchStatement(node)) {
      for (const c of node.caseBlock.clauses) if (ts.isCaseClause(c) && ts.isStringLiteralLike(unwrap(c.expression))) compare(fieldOf(node.expression), unwrap(c.expression).text);
    }
    // A claim an app's tokens carry under an address of its own
    // `${NAMESPACE}/roles`, with NAMESPACE a text of the app's own
    if (ts.isTemplateExpression(node) && !node.head.text && node.templateSpans.length === 1 && ts.isIdentifier(node.templateSpans[0].expression) && /^\/(?:[\w-]+\/)*(?:(?:app_|user_)?roles?|permissions|(?:app|user)_metadata)$/.test(node.templateSpans[0].literal.text)) shapes.spaces.push([node.templateSpans[0].expression.text, node.templateSpans[0].literal.text]);
    if (ts.isStringLiteralLike(node) && /^https?:\/\/[\w.-]+\/(?:[\w-]+\/)*(?:(?:app_|user_)?roles?|permissions|(?:app|user)_metadata)$/.test(node.text)) shapes.namespaces.add(node.text);
    // What a new record starts with: role: "player", position: joining ? "a" : "b"
    if (ts.isPropertyAssignment(node) && nameOf(node.name) && ts.isObjectLiteralExpression(node.parent)) {
      const v = unwrap(node.initializer), first = v && ts.isConditionalExpression(v) ? [unwrap(v.whenTrue), unwrap(v.whenFalse)] : [v], said = first.filter((x) => x && ts.isStringLiteralLike(x) && x.text).map((x) => x.text);
      let saves = null;
      for (let up = node.parent.parent, i = 0; up && i < 4 && !saves; up = up.parent, i++) if (ts.isCallExpression(up)) saves = nameOf(up.expression) ?? (ts.isPropertyAccessExpression(up.expression) ? up.expression.name.text : "");
      if (said.length && /^(?:setDoc|addDoc|set|insert|upsert|create\w*|add\w*|values|signUp|register\w*|post)$/.test(saves ?? "")) for (const x of said) { const key = snake(nameOf(node.name)), list = shapes.starts.get(key) ?? []; if (!list.includes(x)) list.push(x); shapes.starts.set(key, list); }
    }
    ts.forEachChild(node, visit);
  })(source);
  readReads(source, shapes);
}

const FUNCTIONS = /^(?:Function|Dispatch|SetStateAction|MouseEventHandler|EventHandler|VoidFunction)$/;
const LIBRARY_USER = /^(?:User|AuthUser|SupabaseUser|FirebaseUser|UserRecord|UserResource|SupabaseAuthUser)$/;
const LIBRARY_SESSION = /^(?:Session|AuthSession|SupabaseSession)$/;

// A type node in shapes' terms. Names are looked up among the app's own
// types first, so the app's User is its own and not the library's
export function typeOf(node, shapes, depth = 0, seen = new Set()) {
  const unknown = { t: "unknown" };
  if (!node || depth > MAX_DEPTH) return unknown;
  const go = (n) => typeOf(n, shapes, depth + 1, seen);
  if (ts.isParenthesizedTypeNode(node)) return typeOf(node.type, shapes, depth, seen);
  if (ts.isTypeOperatorNode(node)) return go(node.type);
  if (ts.isFunctionTypeNode(node) || ts.isConstructorTypeNode(node)) return { t: "function" };
  if (ts.isArrayTypeNode(node)) return { t: "array", of: go(node.elementType) };
  if (ts.isTupleTypeNode(node)) return { t: "array", of: unknown };
  if (node.kind === K.StringKeyword || ts.isTemplateLiteralTypeNode(node)) return { t: "string" };
  if (node.kind === K.NumberKeyword || node.kind === K.BigIntKeyword) return { t: "number" };
  if (node.kind === K.BooleanKeyword) return { t: "boolean" };
  if (node.kind === K.VoidKeyword || node.kind === K.UndefinedKeyword) return { t: "unknown", nullable: true };
  if (ts.isLiteralTypeNode(node)) {
    const l = node.literal;
    if (l.kind === K.NullKeyword) return { t: "unknown", nullable: true };
    if (l.kind === K.TrueKeyword || l.kind === K.FalseKeyword) return { t: "boolean" };
    if (ts.isStringLiteralLike(l)) return { t: "string", values: [l.text] };
    if (ts.isNumericLiteral(l)) return { t: "number" };
    return unknown;
  }
  if (ts.isUnionTypeNode(node)) {
    const arms = node.types.map((n) => typeOf(n, shapes, depth, seen)), real = arms.filter((a) => !(a.t === "unknown" && a.nullable));
    const nullable = real.length < arms.length || real.some((a) => a.nullable);
    const texts = real.filter((a) => a.t === "string"), values = [...new Set(texts.flatMap((a) => a.values ?? []))];
    // The arm that says most: an object, then whatever is first
    const pick = real.find((a) => ["user", "session", "object"].includes(a.t)) ?? (values.length ? { t: "string", values } : real.find((a) => a.t !== "unknown") ?? real[0]) ?? unknown;
    return { ...pick, ...(nullable ? { nullable: true } : {}) };
  }
  if (ts.isIntersectionTypeNode(node)) {
    const arms = node.types.map((n) => typeOf(n, shapes, depth, seen));
    const keys = Object.assign({}, ...arms.map((a) => a.keys ?? {})), base = arms.find((a) => a.t === "user" || a.t === "session");
    return base ? { ...base, keys } : Object.keys(keys).length ? { t: "object", keys } : arms[0] ?? unknown;
  }
  if (ts.isTypeLiteralNode(node)) return { t: "object", keys: membersOf(node.members, shapes, depth, seen) };
  if (ts.isIndexedAccessTypeNode(node)) {
    const text = node.getText().replace(/\s+/g, "");
    const table = /\["Tables"\]\["(\w+)"\]|\['Tables'\]\['(\w+)'\]/.exec(text), key = ts.isLiteralTypeNode(node.indexType) ? nameOf(node.indexType.literal) : null;
    if (table && (key === "Row" || key === "Insert" || key === "Update" || key === (table[1] ?? table[2]))) return tableType(table[1] ?? table[2], shapes);
    const enumName = /\["Enums"\]\["(\w+)"\]$|\['Enums'\]\['(\w+)'\]$/.exec(text);
    if (enumName) return { t: "string", values: shapes.enums.get((enumName[1] ?? enumName[2]).toLowerCase()) ?? [] };
    const held = typeOf(node.objectType, shapes, depth + 1, seen);
    if (node.indexType.kind === K.NumberKeyword) return held.of ?? unknown;
    return (key && held.keys?.[key]) || unknown;
  }
  if (ts.isTypeQueryNode(node)) {
    const name = node.exprName.getText(), table = /^(\w+)\.\$infer(?:Select|Insert)$/.exec(name);
    if (table && shapes.byVariable.has(table[1])) return { t: "object", keys: shapes.byVariable.get(table[1]).columns, table: table[1] };
    return constantType(name, shapes) ?? unknown;
  }
  if (ts.isTypeReferenceNode(node) || ts.isExpressionWithTypeArguments(node)) {
    const full = (node.typeName ?? node.expression).getText(), name = full.split(".").at(-1), args = node.typeArguments ?? [];
    if (/^(?:Array|ReadonlyArray|Set|ReadonlySet)$/.test(name)) return { t: "array", of: go(args[0]) };
    if (/^(?:Promise|Awaited|Partial|Required|Readonly|NonNullable|Pick|Omit|Ref|MutableRefObject)$/.test(name)) return args[0] ? typeOf(args[0], shapes, depth + 1, seen) : unknown;
    if (name === "Record" && args[1]) {
      // One for each value its key allows
      const key = go(args[0]), value = go(args[1]);
      return key.values?.length && value.t !== "unknown" ? { t: "object", keys: Object.fromEntries(key.values.map((v) => [v, value])) } : { t: "json" };
    }
    if (name === "Record" || name === "Map" || name === "Json") return { t: "json" };
    if (name === "Date" || name === "Timestamp") return { t: "date" };
    if (FUNCTIONS.test(name)) return { t: "function" };
    if (/^(?:ReactNode|ReactElement|Element)$/.test(name)) return { t: "unknown", nullable: true };
    if (/^(?:Tables|TablesInsert|TablesUpdate|Doc)$/.test(name) && args[0] && ts.isLiteralTypeNode(args[0])) return tableType(nameOf(args[0].literal), shapes);
    if (name === "Enums" && args[0] && ts.isLiteralTypeNode(args[0])) return { t: "string", values: shapes.enums.get(nameOf(args[0].literal)?.toLowerCase()) ?? [] };
    if (/^Infer(?:Select|Insert)Model$/.test(name) && args[0]) return typeOf(ts.isTypeQueryNode(args[0]) && shapes.byVariable.has(args[0].exprName.getText()) ? null : args[0], shapes, depth + 1, seen).keys ? typeOf(args[0], shapes, depth + 1, seen) : { t: "object", keys: shapes.byVariable.get(args[0].exprName?.getText())?.columns ?? {} };
    if (/^(?:infer|TypeOf)$/.test(name) && args[0] && ts.isTypeQueryNode(args[0])) return zodType(args[0].exprName.getText(), shapes) ?? unknown;
    if (shapes.generics?.has(name)) return shapes.generics.get(name);
    const own = shapes.types.get(name);
    if (own && !seen.has(own.node)) {
      // Envelope<T>: its T is what it is given here
      const params = own.node.typeParameters ?? [], before = shapes.generics, given = params.map((p, i) => [p.name.text, args[i] ?? p.default ? typeOf(args[i] ?? p.default, shapes, depth + 1, seen) : unknown]);
      if (given.length) shapes.generics = new Map([...(before ?? []), ...given]);
      try { return namedType(own.node, shapes, depth + 1, new Set([...seen, own.node])); } finally { shapes.generics = before; }
    }
    if (shapes.models.has(name)) return { t: "object", keys: shapes.models.get(name).columns, table: name };
    if (LIBRARY_USER.test(name)) return { t: "user" };
    if (LIBRARY_SESSION.test(name)) return { t: "session" };
    return unknown;
  }
  return unknown;
}
function membersOf(members, shapes, depth, seen) {
  const keys = {};
  for (const m of members) {
    const key = nameOf(m.name);
    if (!key) continue;
    if (ts.isMethodSignature(m)) keys[key] = { t: "function" };
    else if (ts.isPropertySignature(m)) { const type = typeOf(m.type, shapes, depth + 1, seen); keys[key] = m.questionToken ? { ...type, nullable: true } : type; }
  }
  return keys;
}
function namedType(node, shapes, depth, seen) {
  if (ts.isTypeAliasDeclaration(node)) return typeOf(node.type, shapes, depth, seen);
  if (ts.isEnumDeclaration(node)) { const values = node.members.map((m) => (m.initializer && ts.isStringLiteralLike(m.initializer) ? m.initializer.text : null)).filter(Boolean); return values.length ? { t: "string", values } : { t: "number" }; }
  const held = (node.heritageClauses ?? []).flatMap((h) => h.types.map((x) => typeOf(x, shapes, depth, seen)));
  const keys = Object.assign({}, ...held.map((h) => h.keys ?? {}), membersOf(node.members, shapes, depth, seen));
  const base = held.find((h) => h.t === "user" || h.t === "session");
  return base ? { ...base, keys } : { t: "object", keys };
}
const tableType = (name, shapes) => ({ t: "object", keys: shapes.tables.get(name)?.columns ?? {}, table: name });
function constantType(name, shapes) {
  const init = shapes.values.get(name);
  const list = strings(init);
  if (list) return { t: "array", of: { t: "string", values: list } };
  return null;
}
// z.object({ role: z.enum(["admin", "user"]), name: z.string().optional() })
function zodKeys(object, shapes) {
  const keys = {};
  for (const p of object.properties) {
    // accessLevel, for a schema of that name
    if (ts.isShorthandPropertyAssignment(p)) { keys[p.name.text] = zodType(p.name.text, shapes) ?? { t: "unknown" }; continue; }
    if (!ts.isPropertyAssignment(p) || !nameOf(p.name)) continue;
    let call = unwrap(p.initializer), nullable = false, type = { t: "unknown" }, min = null, starts = null;
    while (call && ts.isCallExpression(call) && ts.isPropertyAccessExpression(call.expression)) {
      const { name, expression } = call.expression;
      if (/^(?:optional|nullable|nullish)$/.test(name.text)) nullable = true;
      if (name.text === "positive" || name.text === "nonempty") min = Math.max(min ?? 0, 1);
      if (/^(?:min|gte|gt)$/.test(name.text) && call.arguments[0] && ts.isNumericLiteral(call.arguments[0])) min = Math.max(min ?? 0, Number(call.arguments[0].text) + (name.text === "gt" ? 1 : 0));
      if (name.text === "default" && call.arguments[0] && ts.isStringLiteralLike(call.arguments[0])) starts = call.arguments[0].text;
      if (ts.isIdentifier(expression) || (ts.isPropertyAccessExpression(expression) && expression.name.text === "coerce")) {
        const arg = unwrap(call.arguments[0]);
        type = name.text === "enum" || name.text === "nativeEnum" ? { t: "string", values: strings(arg) ?? (arg && ts.isIdentifier(arg) ? strings(shapes.values.get(arg.text)) : null) ?? [] }
          : name.text === "literal" && arg && ts.isStringLiteralLike(arg) ? { t: "string", values: [arg.text] } : name.text === "instanceof" ? { t: "date" }
          : name.text === "array" && arg ? { t: "array", of: zodOne(arg, shapes) } : name.text === "object" && arg && ts.isObjectLiteralExpression(arg) ? { t: "object", keys: zodKeys(arg, shapes) }
          : { t: ({ string: "string", email: "string", uuid: "string", url: "string", number: "number", int: "number", boolean: "boolean", date: "date", array: "array", record: "json" })[name.text] ?? "unknown" };
      }
      call = expression;
    }
    // Another schema by its name: team: teamSchema
    if (call && ts.isIdentifier(call)) type = zodType(call.text, shapes) ?? type;
    keys[nameOf(p.name)] = { ...type, ...(nullable ? { nullable: true } : {}), ...(min !== null ? { min } : {}), ...(starts ? { starts } : {}) };
  }
  return keys;
}
export const zodOne = (node, shapes) => zodKeys({ properties: [ts.factory.createPropertyAssignment("of", node)] }, shapes).of ?? { t: "unknown" };
// Convex: neighbours: defineTable({ standing: v.union(v.literal("new"), …) })
function convexOne(node) {
  node = unwrap(node);
  if (!node || !ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return { t: "unknown" };
  const kind = node.expression.name.text, arg = unwrap(node.arguments[0]);
  if (kind === "optional") return { ...convexOne(arg), nullable: true };
  if (kind === "union") { const arms = node.arguments.map(convexOne), real = arms.filter((a) => a.t !== "null"), values = real.flatMap((a) => a.values ?? []); return { ...(values.length ? { t: "string", values } : real[0] ?? { t: "unknown" }), ...(real.length < arms.length ? { nullable: true } : {}) }; }
  if (kind === "literal") return arg && ts.isStringLiteralLike(arg) ? { t: "string", values: [arg.text] } : { t: "unknown" };
  if (kind === "array") return { t: "array", of: convexOne(arg) };
  if (kind === "object" && arg && ts.isObjectLiteralExpression(arg)) return { t: "object", keys: convexKeys(arg) };
  return { t: ({ string: "string", id: "string", number: "number", float64: "number", int64: "number", boolean: "boolean", null: "null", record: "json", any: "json" })[kind] ?? "unknown" };
}
const convexKeys = (object) => Object.fromEntries(object.properties.filter((p) => ts.isPropertyAssignment(p) && nameOf(p.name)).map((p) => [nameOf(p.name), convexOne(p.initializer)]));
function zodType(name, shapes) {
  const call = shapes.zod.get(name), one = shapes.zodOnes.get(name);
  if (call) return { t: "object", keys: zodKeys(call, shapes) };
  if (!one || shapes.reading?.has(name)) return null;
  shapes.reading = new Set([...(shapes.reading ?? []), name]);
  try { return zodOne(one, shapes); } finally { shapes.reading.delete(name); }
}

// A type by its name in the app's code, or null
export function namedShape(name, shapes) {
  const own = shapes.types.get(name);
  if (own) return namedType(own.node, shapes, 0, new Set([own.node]));
  if (shapes.models.has(name)) return { t: "object", keys: shapes.models.get(name).columns };
  return zodType(name, shapes);
}
function jsonKeys(schema, shapes) {
  const one = (p) => (p?.type === "array" ? { t: "array", of: one(p.items) } : p?.type === "object" ? { t: "object", keys: jsonKeys(p, shapes) } : p?.enum?.every((v) => typeof v === "string") ? { t: "string", values: p.enum } : { t: /^date/.test(p?.format ?? "") ? "date" : ({ string: "string", number: "number", integer: "number", boolean: "boolean" })[p?.type] ?? "unknown" });
  for (const [name, p] of Object.entries(schema.properties ?? {})) if (typeof p?.default === "string") shapes.starts.set(snake(name), [...(shapes.starts.get(snake(name)) ?? []), p.default]);
  return Object.fromEntries(Object.entries(schema.properties ?? {}).map(([name, p]) => [name, one(p)]));
}
// Every field by its name, wherever a type declares it: one that names its
// values first
function readFields(shapes) {
  const fields = new Map();
  const take = (keys, depth = 0) => { for (const [name, type] of Object.entries(keys ?? {})) { const key = snake(name), held = fields.get(key); if (type.t !== "unknown" && type.t !== "function" && (!held || (!held.values?.length && type.values?.length))) fields.set(key, type); if (type.keys && depth < 3) take(type.keys, depth + 1); if (type.of?.keys && depth < 3) take(type.of.keys, depth + 1); } };
  for (const held of [shapes.tables, shapes.models, shapes.byVariable]) for (const t of held.values()) take(t.columns);
  for (const name of shapes.zod.keys()) take(zodType(name, shapes)?.keys);
  for (const [name, { node }] of shapes.types) if (name !== "Database" && !/Props$/.test(name) && !ts.isEnumDeclaration(node)) take(namedShape(name, shapes)?.keys);
  return fields;
}

// Supabase's generated types: Database → public → Tables → Row
function readDatabase(shapes) {
  const found = shapes.types.get("Database");
  if (!found) return;
  const member = (node, key) => { const list = node && (ts.isInterfaceDeclaration(node) || ts.isTypeLiteralNode(node) ? node.members : null); return list?.find((m) => nameOf(m.name) === key)?.type ?? null; };
  const root = ts.isInterfaceDeclaration(found.node) ? found.node : found.node.type, open = member(root, "public");
  if (!open) return;
  for (const m of member(open, "Enums")?.members ?? []) { const t = typeOf(m.type, shapes); if (t.values?.length) shapes.enums.set(nameOf(m.name).toLowerCase(), t.values); }
  for (const kind of ["Tables", "Views"]) for (const m of member(open, kind)?.members ?? []) {
    const row = member(m.type, "Row"), relations = [];
    if (!row) continue;
    const list = member(m.type, "Relationships");
    for (const e of list && ts.isTupleTypeNode(list) ? list.elements : []) {
      const text = (key) => { const t = member(e, key); return t && ts.isLiteralTypeNode(t) ? nameOf(t.literal) : t && ts.isTupleTypeNode(t) ? nameOf(t.elements[0]?.literal) : null; };
      if (text("referencedRelation")) relations.push({ column: text("columns"), table: text("referencedRelation") });
    }
    const columns = typeOf(row, shapes).keys ?? {}, sql = shapes.tables.get(nameOf(m.name))?.columns ?? {};
    // The migrations know a text column's allowed values; the types don't
    for (const [key, c] of Object.entries(columns)) if (!c.values && sql[key]?.values) c.values = sql[key].values; else if (c.t === "string" && sql[key]?.t === "date") c.t = "date";
    for (const [key, c] of Object.entries(columns)) if (sql[key]?.unique) c.unique = true;
    shapes.tables.set(nameOf(m.name), { columns, relations });
  }
  for (const m of member(open, "Functions")?.members ?? []) {
    const returns = member(m.type, "Returns");
    shapes.functions.set(nameOf(m.name), returns ? typeOf(returns, shapes) : { t: "unknown" });
  }
}

export async function readShapes(ctx, sources) {
  const shapes = { tables: new Map(), enums: new Map(), models: new Map(), functions: new Map(), types: new Map(), constants: new Map(), values: new Map(), compared: new Map(), listed: [], drizzle: [], drizzleEnums: new Map(), byVariable: new Map(), zod: new Map(), zodOnes: new Map(), starts: new Map(), reads: new Map(), granted: new Set(), namespaces: new Set(), spaces: [], bosses: new Set(), components: [], fields: new Map(), named: new Map(), lists: new Set() };
  const files = ctx.files ?? [];
  const sql = files.filter((f) => /\.sql$/.test(f) && !/(?:^|\/)(?:seed|test|tests)(?:\/|\.)/.test(f));
  readSql((await Promise.all(sql.map((f) => ctx.read(f)))).filter(Boolean), shapes);
  // Base44's entities, each a JSON schema: { name, properties: { … } }
  for (const f of files.filter((x) => /(?:^|\/)entities\/[\w-]+\.jsonc?$/.test(x))) { try { const held = JSON.parse((await ctx.read(f)) ?? ""); if (held?.properties) shapes.tables.set(held.name ?? f.split("/").at(-1).replace(/\.\w+$/, ""), { columns: jsonKeys(held, shapes) }); } catch { /* not a schema */ } }
  for (const f of files.filter((x) => /\.prisma$/.test(x))) readPrisma((await ctx.read(f)) ?? "", shapes);
  for (const file of sources) { const source = await ctx.parse(file); if (source) readSource(source, shapes); }
  for (const file of files.filter((f) => /\.(?:vue|svelte)$/.test(f))) {
    const text = await ctx.read(file);
    if (!text) continue;
    const source = ts.createSourceFile(`${file}.ts`, scriptOf(text, file), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    shapes.components.push(source);
    readSource(source, shapes);
  }
  for (const compare of shapes.listed) compare();
  for (const [variable, table, node] of shapes.drizzle) {
    const columns = drizzleColumns(node, shapes);
    shapes.byVariable.set(variable, { columns });
    if (table && !shapes.tables.has(table)) shapes.tables.set(table, { columns });
  }
  readDatabase(shapes);
  for (const [name, end] of shapes.spaces) { const start = shapes.constants.get(name); if (/^https?:\/\//.test(start ?? "")) shapes.namespaces.add(start + end); }
  shapes.fields = readFields(shapes);
  // A schema's own default comes before a value some code starts a record with
  for (const columns of [...shapes.tables.values(), ...shapes.models.values(), ...shapes.byVariable.values()].map((t) => t.columns)) for (const [name, c] of Object.entries(columns)) if (c.starts) shapes.starts.set(snake(name), [c.starts, ...(shapes.starts.get(snake(name)) ?? []).filter((v) => v !== c.starts)]);
  return shapes;
}

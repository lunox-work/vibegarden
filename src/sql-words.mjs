// The fixed words a migration's lines are said in (src/change-sql.mjs): who a
// policy lets do what, and a check's plain limit. A condition is said only
// where every piece of it is in these tables; anything else is null, and the
// line opens on its SQL instead. Nothing is guessed.
// Spec: docs/specs/2026-12-18-sql-changes-design.md

const WHAT = { select: "who can read", insert: "who can add", update: "who can change", delete: "who can delete", all: "who can read and change" };
const WHO = { authenticated: "signed-in people", anon: "visitors", public: "everyone" };

const names = (list) => (list ?? []).map((n) => n.String?.sval);
// A cast says nothing of its own: 'admin'::app_role is 'admin'
const bare = (node) => (node?.TypeCast ? bare(node.TypeCast.arg) : node);
// (select auth.uid()) is auth.uid(), asked once for all rows
const once = (node) => { const said = bare(node), select = said?.SubLink?.subLinkType === "EXPR_SUBLINK" ? said.SubLink.subselect?.SelectStmt : null; return select && select.targetList?.length === 1 && !select.fromClause && !select.whereClause ? select.targetList[0].ResTarget?.val : node; };
const isUid = (node) => { node = once(node); const call = bare(node)?.FuncCall; return !!call && names(call.funcname).join(".") === "auth.uid" && !call.args?.length; };
const columnOf = (node) => { const fields = names(bare(node)?.ColumnRef?.fields); return fields.length === 1 && fields[0] ? fields[0] : null; };
const constOf = (node) => bare(node)?.A_Const ?? null;
const conjuncts = (node) => (bare(node)?.BoolExpr?.boolop === "AND_EXPR" ? bare(node).BoolExpr.args.flatMap(conjuncts) : [bare(node)]);
const equal = (node) => (node?.A_Expr?.kind === "AEXPR_OP" && names(node.A_Expr.name).join() === "=" ? [node.A_Expr.lexpr, node.A_Expr.rexpr] : null);
// (storage.foldername(name))[1], the first folder a file is in
const isFolder = (node) => { const at = bare(node)?.A_Indirection; return names(at?.arg?.FuncCall?.funcname).at(-1) === "foldername" && at.indirection?.length === 1 && at.indirection[0].A_Indices?.uidx?.A_Const?.ival?.ival === 1; };
// exists (select … from user_roles where user_id = auth.uid() and role =
// 'admin'): whom a row of another table lets in, or null
function byRow(select) {
  const from = select?.fromClause?.length === 1 ? select.fromClause[0].RangeVar : null;
  if (!from || !select.whereClause || select.groupClause || select.havingClause) return null;
  const fields = (node) => names(bare(node)?.ColumnRef?.fields), pairs = conjuncts(select.whereClause).map(equal);
  if (!pairs.every(Boolean)) return null;
  const mine = pairs.filter(([a, b]) => (isUid(a) && fields(b).length) || (isUid(b) && fields(a).length)), rest = pairs.filter((pair) => !mine.includes(pair));
  if (mine.length !== 1 || rest.length !== 1) return null;
  const [a, b] = rest[0], role = constOf(b)?.sval?.sval ?? constOf(a)?.sval?.sval;
  if (role !== undefined) return /(?:^|_)role$/.test(fields(a).at(-1) ?? fields(b).at(-1) ?? "") && /^[a-z][a-z_]*$/i.test(role) ? [`${role.replace(/_/g, " ").toLowerCase()}s`] : null;
  return fields(a).length && fields(b).length ? [`those linked to them in ${tableName(from.relname)}`] : null;
}

// One piece of a condition, in words, or null
function which(node) {
  node = bare(node);
  const c = constOf(node);
  if (c?.boolval) return c.boolval.boolval ? ["all of them"] : ["nobody"];
  const expr = node?.A_Expr;
  if (expr && expr.kind === "AEXPR_OP" && names(expr.name).join() === "=") {
    if ((isUid(expr.lexpr) && columnOf(expr.rexpr)) || (isUid(expr.rexpr) && columnOf(expr.lexpr))) return ["their own"];
    if ((isUid(expr.lexpr) && isFolder(expr.rexpr)) || (isUid(expr.rexpr) && isFolder(expr.lexpr))) return ["their own folder"];
    const role = names(bare(once(expr.lexpr))?.FuncCall?.funcname).join(".") === "auth.role" ? constOf(expr.rexpr)?.sval?.sval : null;
    if (role === "authenticated") return ["all of them, once signed in"];
    // published = true, status = 'live': those it is so of
    const column = columnOf(expr.lexpr), held = constOf(expr.rexpr);
    if (column && held?.boolval) return [`those ${held.boolval.boolval ? "" : "not "}${column.replace(/^is_/, "").replace(/_/g, " ")}`];
    if (column && /^[\w -]{1,40}$/.test(held?.sval?.sval ?? "")) return [`those with ${column.replace(/_/g, " ")} “${held.sval.sval}”`];
    return null;
  }
  const test = node?.NullTest;
  if (test?.nulltesttype === "IS_NOT_NULL" && isUid(test.arg)) return ["all of them, once signed in"];
  const call = node?.FuncCall;
  if (call && names(call.funcname).at(-1) === "has_role" && call.args?.length === 2 && isUid(call.args[0])) {
    const role = constOf(call.args[1])?.sval?.sval;
    return role && /^[a-z][a-z_]*$/i.test(role) ? [`${role.replace(/_/g, " ").toLowerCase()}s`] : null;
  }
  // is_admin(), by the name it was given
  if (call && !call.args?.length && /^is_[a-z_]+$/.test(names(call.funcname).at(-1) ?? "")) return [`whoever ${names(call.funcname).at(-1)} lets in`];
  if (node?.SubLink?.subLinkType === "EXISTS_SUBLINK") return byRow(node.SubLink.subselect?.SelectStmt);
  const bool = node?.BoolExpr;
  // Their own, and of those only the published
  if (bool?.boolop === "AND_EXPR") {
    const parts = bool.args.map(which), first = parts.findIndex((part) => /^their own/.test(part?.[0] ?? ""));
    if (first < 0 || !parts.every((part, i) => part?.length === 1 && (i === first || /^those (?!linked)/.test(part[0])))) return null;
    return [`${parts[first][0]}, only ${parts.filter((part, i) => i !== first).map((part) => part[0].replace(/^those /, "")).join(", ")}`];
  }
  if (bool?.boolop === "OR_EXPR") {
    const parts = bool.args.map(which);
    return parts.every(Boolean) ? [...new Set(parts.flat())].sort((a, b) => a.startsWith("those ") - b.startsWith("those ")) : null;
  }
  return null;
}

// Whom a policy is for: one role in the table, or none (everyone)
function whom(roles = []) {
  if (!roles.length) return WHO.public;
  // Visitors and signed-in people are everyone there is
  if (roles.length > 1) return roles.length === 2 && ["anon", "authenticated"].every((name) => roles.some((r) => r.RoleSpec?.rolename === name)) ? WHO.public : null;
  const spec = roles[0].RoleSpec;
  if (spec?.roletype === "ROLESPEC_PUBLIC") return WHO.public;
  return Object.hasOwn(WHO, spec?.rolename) ? WHO[spec.rolename] : null;
}

// stmt: a CreatePolicyStmt. { what: "who can read", value: "signed-in
// people: their own" }, value null where it can't be said for certain
export function policyWords(stmt) {
  const what = WHAT[stmt.cmd_name ?? "all"] ?? null;
  if (!what) return null;
  // A restrictive one lets nobody in: it narrows what the others allow
  if (stmt.permissive !== true) return { what, value: null };
  const conditions = [stmt.qual, stmt.with_check].filter(Boolean);
  if (conditions.length === 2 && JSON.stringify(strip(conditions[0])) !== JSON.stringify(strip(conditions[1]))) return { what, value: null };
  // Files are kept in one table for all buckets: the bucket is what it is of
  let of = conditions[0], bucket = null;
  if (stmt.table?.schemaname === "storage" && stmt.table.relname === "objects" && of) {
    const all = conjuncts(of), at = all.findIndex((one) => { const pair = equal(one); return pair && columnOf(pair[0]) === "bucket_id" && constOf(pair[1])?.sval; });
    if (at >= 0) { bucket = constOf(equal(all[at])[1]).sval.sval; const rest = all.filter((one, i) => i !== at); of = rest.length > 1 ? { BoolExpr: { boolop: "AND_EXPR", args: rest } } : rest[0] ?? { A_Const: { boolval: { boolval: true } } }; }
  }
  const who = whom(stmt.roles), said = conditions.length ? which(of) : null;
  return { ...(bucket ? { bucket } : {}), what, value: who && said ? `${who}: ${said.map((part) => (who === WHO.authenticated ? part.replace(", once signed in", "") : part)).join(" and ")}` : null };
}
// A node without where it is written, to compare two
function strip(node) {
  if (Array.isArray(node)) return node.map(strip);
  if (!node || typeof node !== "object") return node;
  return Object.fromEntries(Object.entries(node).filter(([k]) => k !== "location").map(([k, v]) => [k, strip(v)]));
}

// A check's limit: char_length(name) <= 80 is { column: "name", name: "max
// length", value: "80" }. < and > are null: the limit they say is one off
export function checkLimit(expr) {
  const e = bare(expr)?.A_Expr;
  // status IN ('open', 'done'), as it is written and as PostgreSQL writes it
  if (e && ["AEXPR_IN", "AEXPR_OP_ANY"].includes(e.kind) && names(e.name).join() === "=") {
    const column = columnOf(e.lexpr), items = bare(e.rexpr)?.List?.items ?? bare(e.rexpr)?.A_ArrayExpr?.elements ?? [];
    const values = items.map((item) => { const c = constOf(item); return c?.sval?.sval ?? (c?.ival ? String(c.ival.ival ?? 0) : null); });
    return column && values.length && values.every((v) => v !== null) ? { column, name: "allowed values", value: values.join(", ") } : null;
  }
  if (!e || e.kind !== "AEXPR_OP") return null;
  let op = names(e.name).join(), [side, limit] = [e.lexpr, e.rexpr];
  if (!["<=", ">="].includes(op)) return null;
  if (constOf(side)) { [side, limit] = [limit, side]; op = op === "<=" ? ">=" : "<="; }
  const n = constOf(limit), value = n?.ival ? String(n.ival.ival ?? 0) : n?.fval ? String(n.fval.fval) : null;
  if (value === null) return null;
  const call = bare(side)?.FuncCall, measured = call && ["char_length", "length", "character_length"].includes(names(call.funcname).at(-1)) && call.args?.length === 1;
  const column = measured ? columnOf(call.args[0]) : columnOf(side);
  if (!column) return null;
  return { column, name: `${op === "<=" ? "max" : "min"}${measured ? " length" : ""}`, value };
}

// Whom something is given to, in words where the table has them
export const roleWords = (spec) => (spec?.roletype === "ROLESPEC_PUBLIC" ? WHO.public : Object.hasOwn(WHO, spec?.rolename) ? WHO[spec.rolename] : spec?.rolename === "service_role" ? "the app’s server" : spec?.rolename ? `“${spec.rolename}”` : null);

// When a scheduled job runs, for the plain ones; anything else as written
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
export function cronWords(text) {
  const said = String(text).trim(), parts = said.split(/\s+/);
  if (parts.length !== 5) return said;
  const [min, hour, date, month, day] = parts, n = (v) => /^\d{1,2}$/.test(v), at = `${hour.padStart(2, "0")}:${min.padStart(2, "0")} UTC`;
  if (month !== "*") return said;
  if (date === "*" && day === "*") {
    if (min === "*" && hour === "*") return "every minute";
    const step = /^\*\/(\d+)$/.exec(min)?.[1], hours = /^\*\/(\d+)$/.exec(hour)?.[1];
    // Only a step that divides the hour or the day comes round evenly
    if (step && hour === "*" && 60 % step === 0) return step === "1" ? "every minute" : `every ${step} minutes`;
    if (n(min) && hour === "*") return "every hour";
    if (n(min) && hours && 24 % hours === 0) return hours === "1" ? "every hour" : `every ${hours} hours`;
    if (n(min) && n(hour)) return `every day at ${at}`;
    if (n(min) && /^\d{1,2}(,\d{1,2})+$/.test(hour)) return `every day at ${hour.split(",").map((h) => `${h.padStart(2, "0")}:${min.padStart(2, "0")}`).join(" and ")} UTC`;
    return said;
  }
  if (!n(min) || !n(hour)) return said;
  if (date === "*" && /^[0-7]$/.test(day)) return `every ${DAYS[day]} at ${at}`;
  if (date === "*" && day === "1-5") return `Monday to Friday at ${at}`;
  return day === "*" && n(date) ? `on day ${date} of every month at ${at}` : said;
}

// A column's kind of value, said; a type not here as it is named
const KINDS = { int2: "whole number", int4: "whole number", int8: "whole number", numeric: "number", float4: "number", float8: "number", real: "number", bool: "yes or no", boolean: "yes or no", text: "text", varchar: "text", bpchar: "text", timestamp: "date and time", timestamptz: "date and time", datetime: "date and time", json: "structured data", jsonb: "structured data", uuid: "id" };
export const kindWords = (type) => (Object.hasOwn(KINDS, type) ? KINDS[type] : type);

// A table's or type's name, said: user_roles is "User roles"
export function tableName(name) {
  const words = String(name).replace(/([a-z\d])([A-Z])/g, "$1 $2").replace(/[_\-.]+/g, " ").trim().toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

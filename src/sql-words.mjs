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
const isUid = (node) => { const call = bare(node)?.FuncCall; return !!call && names(call.funcname).join(".") === "auth.uid" && !call.args?.length; };
const columnOf = (node) => { const fields = names(bare(node)?.ColumnRef?.fields); return fields.length === 1 && fields[0] ? fields[0] : null; };
const constOf = (node) => bare(node)?.A_Const ?? null;

// One piece of a condition, in words, or null
function which(node) {
  node = bare(node);
  const c = constOf(node);
  if (c?.boolval) return c.boolval.boolval ? ["all of them"] : ["nobody"];
  const expr = node?.A_Expr;
  if (expr && expr.kind === "AEXPR_OP" && names(expr.name).join() === "=") {
    if ((isUid(expr.lexpr) && columnOf(expr.rexpr)) || (isUid(expr.rexpr) && columnOf(expr.lexpr))) return ["their own"];
    return null;
  }
  const call = node?.FuncCall;
  if (call && names(call.funcname).at(-1) === "has_role" && call.args?.length === 2 && isUid(call.args[0])) {
    const role = constOf(call.args[1])?.sval?.sval;
    return role && /^[a-z][a-z_]*$/i.test(role) ? [`${role.replace(/_/g, " ").toLowerCase()}s`] : null;
  }
  const bool = node?.BoolExpr;
  if (bool?.boolop === "OR_EXPR") {
    const parts = bool.args.map(which);
    return parts.every(Boolean) ? [...new Set(parts.flat())] : null;
  }
  return null;
}

// Whom a policy is for: one role in the table, or none (everyone)
function whom(roles = []) {
  if (!roles.length) return WHO.public;
  if (roles.length > 1) return null;
  const spec = roles[0].RoleSpec;
  if (spec?.roletype === "ROLESPEC_PUBLIC") return WHO.public;
  return Object.hasOwn(WHO, spec?.rolename) ? WHO[spec.rolename] : null;
}

// stmt: a CreatePolicyStmt. { what: "who can read", value: "signed-in
// people: their own" }, value null where it can't be said for certain
export function policyWords(stmt) {
  const what = WHAT[stmt.cmd_name ?? "all"] ?? null;
  if (!what) return null;
  const conditions = [stmt.qual, stmt.with_check].filter(Boolean);
  if (conditions.length === 2 && JSON.stringify(strip(conditions[0])) !== JSON.stringify(strip(conditions[1]))) return { what, value: null };
  const who = whom(stmt.roles), said = conditions.length ? which(conditions[0]) : null;
  return { what, value: who && said ? `${who}: ${said.join(" and ")}` : null };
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

// A table's or type's name, said: user_roles is "User roles"
export function tableName(name) {
  const words = String(name).replace(/([a-z\d])([A-Z])/g, "$1 $2").replace(/[_\-.]+/g, " ").trim().toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

// What a change's migrations do, a line for each new statement that decides
// something a person meets: who a policy lets read or change, a column made
// required, a check's limit, a new table, an enum's new value, a function, a
// file bucket. Before is the newest earlier statement that made the same
// thing, found by its name; where none is, a line has only its After. A
// statement that is neither said nor skipped stays a gap, with its file and
// line. Pure: the statements come from src/sql-read.mjs, the files from
// src/change-code.mjs.
// Spec: docs/specs/2026-12-18-sql-changes-design.md
import { checkLimit, cronWords, kindWords, policyWords, roleWords, tableName } from "./sql-words.mjs";
import { squash } from "./util.mjs";

// The files read, relative to the app: any .sql in a folder of migrations
// (Supabase's, Prisma's, Drizzle's, or the app's own), and a database set up
// from one file. A file that undoes another, and one of sample rows, is none
const MIGRATION = /(?:^|\/)(?:migrations|drizzle)\/(?:[^/]+\/)*[^/]+\.sql$|(?:^|\/)(?:supabase|db|database|sql|migrate)\/(?:\d[\w.-]*|V\d[\w.-]*__[\w.-]*)\.sql$|(?:^|\/)schema\.sql$/i;
const NOT_ONE = /(?:^|\/)node_modules\/|(?:^|\/)(?:down|seeds?)(?:\/|\.sql$)|[._-](?:down|seed)\.sql$/i;
export const isMigration = (path) => MIGRATION.test(path) && !NOT_ONE.test(path);
// The folder of migrations a file is in: Before is looked for in the same one
const toolOf = (path) => /^(.*?(?:^|\/)(?:migrations|drizzle|supabase|db|database|sql|migrate))\//i.exec(path)?.[1] ?? path;

// Nothing a person meets: said by no line, and no gap
const SKIPPED = new Set(["CommentStmt", "VariableSetStmt", "CreateExtensionStmt", "VacuumStmt", "TransactionStmt", "NotifyStmt", "AlterRoleSetStmt", "AlterOwnerStmt", "CreateSchemaStmt"]);
const NOT_READ = "Statement not read";

const svals = (list) => (list ?? []).map((n) => n.String?.sval);
const last = (list) => svals(list).at(-1);
const constOf = (node) => (node?.TypeCast ? constOf(node.TypeCast.arg) : node?.A_Const ?? null);
const valueOf = (c) => (c?.sval ? c.sval.sval : c?.boolval ? !!c.boolval.boolval : c?.ival ? c.ival.ival ?? 0 : undefined);
const codeOf = ({ file, s }) => ({ file, line: s.line, text: s.text });
const cmdsOf = (st) => (st.cmds ?? []).map((c) => c.AlterTableCmd);
const relOf = (st) => st.relation?.relname ?? st.table?.relname;
const typeOf = (def) => last(def?.typeName?.names) ?? null;
const hasOwn = (def, type) => (def?.constraints ?? []).some((c) => c.Constraint?.contype === type);
const isRequired = (def) => hasOwn(def, "CONSTR_NOTNULL") || hasOwn(def, "CONSTR_PRIMARY");
// A new column nobody can leave out: it takes no empty value and has none of its own
const mustFill = (def) => hasOwn(def, "CONSTR_NOTNULL") && !["CONSTR_DEFAULT", "CONSTR_GENERATED", "CONSTR_IDENTITY"].some((type) => hasOwn(def, type));
// What Postgres names a check written without a name
const checkName = (table, column) => `${table}_${column}_check`;

// ---- Look back by name ----
// Walks the statements before this one, newest first: found(item) says
// { value } for the one that made the thing, true where the thing was
// removed there, and undefined to go on. Only in the folder of the
// statement looking back (history.tool)
function lookBack(history, end, found) {
  for (let i = end - 1; i >= 0; i--) {
    if (history[i].tool !== history.tool) continue;
    const said = found(history[i], i);
    if (said === true) return null;
    if (said) return said;
  }
  return null;
}
const droppedHere = (st, type, name, table) => st.removeType === type && (st.objects ?? []).some((o) => {
  const parts = o.List ? svals(o.List.items) : svals(o.ObjectWithArgs?.objname);
  return parts.at(-1) === name && (table === undefined || parts.at(-2) === table);
});
const tableDropped = (s, table) => s.node === "DropStmt" && droppedHere(s.stmt, "OBJECT_TABLE", table);

// A policy, by table and name: its CreatePolicyStmt, with what any later
// ALTER POLICY changed
function policyAt(history, end, table, name) {
  return lookBack(history, end, (item, i) => {
    const { node, stmt: st } = item.s;
    if (node === "DropStmt" && (droppedHere(st, "OBJECT_POLICY", name, table) || droppedHere(st, "OBJECT_TABLE", table))) return true;
    if (st.policy_name !== name || st.table?.relname !== table) return undefined;
    if (node === "CreatePolicyStmt") return { st, item };
    if (node === "AlterPolicyStmt") {
      const earlier = policyAt(history, i, table, name);
      return earlier && { st: altered(earlier.st, st), item };
    }
    return undefined;
  });
}
const altered = (policy, change) => ({ ...policy, ...Object.fromEntries(["roles", "qual", "with_check"].filter((k) => change[k]).map((k) => [k, change[k]])) });

// A column, by table and name
function columnAt(history, end, table, column) {
  return lookBack(history, end, (item) => {
    const { node, stmt: st } = item.s;
    if (tableDropped(item.s, table)) return true;
    if (relOf(st) !== table) return undefined;
    if (node === "CreateStmt" && (st.tableElts ?? []).some((e) => e.ColumnDef?.colname === column)) return { item };
    if (node === "AlterTableStmt") for (const c of cmdsOf(st).reverse()) {
      if (c.subtype === "AT_DropColumn" && c.name === column) return true;
      if (c.subtype === "AT_AddColumn" && c.def?.ColumnDef?.colname === column) return { item };
    }
    return undefined;
  });
}

// A constraint, by table and name: { check: its expression, or null where it is another kind }
function constraintAt(history, end, table, name) {
  const own = (c, column) => (c.conname ?? (c.contype === "CONSTR_CHECK" && column ? checkName(table, column) : null)) === name;
  const of = (c) => ({ check: c.contype === "CONSTR_CHECK" ? c.raw_expr : null });
  return lookBack(history, end, (item) => {
    const { node, stmt: st } = item.s;
    if (tableDropped(item.s, table)) return true;
    if (relOf(st) !== table) return undefined;
    if (node === "CreateStmt") for (const e of st.tableElts ?? []) {
      if (e.Constraint && own(e.Constraint, checkLimit(e.Constraint.raw_expr)?.column)) return { ...of(e.Constraint), item };
      for (const c of e.ColumnDef?.constraints ?? []) if (own(c.Constraint, e.ColumnDef.colname)) return { ...of(c.Constraint), item };
    }
    if (node === "AlterTableStmt") for (const c of cmdsOf(st).reverse()) {
      if (c.subtype === "AT_DropConstraint" && c.name === name) return true;
      const def = c.def?.Constraint;
      if (c.subtype === "AT_AddConstraint" && def && own(def, checkLimit(def.raw_expr)?.column)) return { ...of(def), item };
    }
    return undefined;
  });
}

// A foreign key, by table and name: its columns, and what it does to a row
// whose other one is deleted
const ACTS = { a: "not allowed", r: "not allowed", c: "deleted too", n: "left empty", d: "set to its default" };
const actOf = (def) => (Object.hasOwn(ACTS, def.fk_del_action) ? def.fk_del_action : "a");
function linkAt(history, end, table, name) {
  const of = (c, column, item) => { const keys = column ? [column] : svals(c.fk_attrs); return c.contype === "CONSTR_FOREIGN" && (c.conname ?? `${table}_${keys.join("_")}_fkey`) === name ? { keys, act: actOf(c), to: c.pktable?.relname, item } : null; };
  return lookBack(history, end, (item) => {
    const { node, stmt: st } = item.s;
    if (tableDropped(item.s, table)) return true;
    if (relOf(st) !== table) return undefined;
    const inside = (def) => (def?.constraints ?? []).map((c) => of(c.Constraint, def.colname, item)).find(Boolean);
    if (node === "CreateStmt") return (st.tableElts ?? []).map((e) => (e.Constraint ? of(e.Constraint, null, item) : inside(e.ColumnDef))).find(Boolean) ?? undefined;
    if (node === "AlterTableStmt") for (const c of cmdsOf(st).reverse()) {
      if (c.subtype === "AT_DropConstraint" && c.name === name) return true;
      const found = c.def?.Constraint ? of(c.def.Constraint, null, item) : inside(c.def?.ColumnDef);
      if (found) return found;
    }
    return undefined;
  });
}

// A table's columns before a statement: name → { required, type }, or null
// where nothing earlier makes it. Each earlier statement on it, oldest first
function columnsAt(history, end, table) {
  let columns = null;
  for (const { s, tool } of history.slice(0, end)) {
    if (tool !== history.tool) continue;
    if (tableDropped(s, table)) { columns = null; continue; }
    if (s.node === "RenameStmt" && relOf(s.stmt) === table && s.stmt.renameType === "OBJECT_COLUMN" && columns?.has(s.stmt.subname)) {
      columns = new Map([...columns].map(([name, of]) => [name === s.stmt.subname ? s.stmt.newname : name, of]));
    }
    if (relOf(s.stmt) !== table) continue;
    if (s.node === "CreateStmt" && (!columns || s.rebuilt || !s.stmt.if_not_exists)) columns = columnsOf(s.stmt);
    if (s.node === "AlterTableStmt" && columns) for (const c of cmdsOf(s.stmt)) {
      const def = c.def?.ColumnDef;
      if (c.subtype === "AT_AddColumn") columns.set(def.colname, { required: isRequired(def), type: typeOf(def) });
      if (c.subtype === "AT_DropColumn") columns.delete(c.name);
      if (["AT_SetNotNull", "AT_DropNotNull"].includes(c.subtype) && columns.has(c.name)) columns.set(c.name, { ...columns.get(c.name), required: c.subtype === "AT_SetNotNull" });
      if (c.subtype === "AT_AlterColumnType" && columns.has(c.name)) columns.set(c.name, { ...columns.get(c.name), type: typeOf(def) });
    }
  }
  return columns;
}
function columnsOf(st) {
  const columns = new Map(), primary = new Set();
  for (const e of st.tableElts ?? []) if (e.Constraint?.contype === "CONSTR_PRIMARY") for (const key of svals(e.Constraint.keys)) primary.add(key);
  for (const { ColumnDef: def } of st.tableElts ?? []) if (def) columns.set(def.colname, { required: isRequired(def) || primary.has(def.colname), type: typeOf(def) });
  return columns;
}
// What a column is given when it is left empty: { expr, item }, expr null where nothing is
function defaultAt(history, end, table, column) {
  const own = (def, item) => { const c = (def?.constraints ?? []).find((x) => x.Constraint?.contype === "CONSTR_DEFAULT"); return def?.colname === column ? { expr: c?.Constraint.raw_expr ?? null, item } : null; };
  return lookBack(history, end, (item) => {
    const { node, stmt: st } = item.s;
    if (tableDropped(item.s, table)) return true;
    if (relOf(st) !== table) return undefined;
    if (node === "CreateStmt") return (st.tableElts ?? []).map((e) => own(e.ColumnDef, item)).find(Boolean) ?? undefined;
    if (node === "AlterTableStmt") for (const c of cmdsOf(st).reverse()) {
      if (c.subtype === "AT_ColumnDefault" && c.name === column) return { expr: c.def ?? null, item };
      const found = c.subtype === "AT_AddColumn" ? own(c.def?.ColumnDef, item) : null;
      if (found) return found;
    }
    return undefined;
  });
}
// In words: a value written out, the time it is, or null for anything else
function defaultSaid(expr) {
  if (!expr) return "none";
  const c = constOf(expr), given = c?.fval ? c.fval.fval : valueOf(c), call = last((expr.TypeCast?.arg ?? expr).FuncCall?.funcname);
  if (c?.isnull) return "none";
  if (given !== undefined) return typeof given === "boolean" ? (given ? "yes" : "no") : given === "" ? "empty text" : String(given).length <= 60 ? String(given) : null;
  if (/^now$|^timezone$/.test(call ?? "") || expr.SQLValueFunction) return "the time it is";
  return /^(?:gen_random_uuid|uuid_generate_v4)$/.test(call ?? "") ? "a new id" : null;
}
// What keeps two rows from being the same, a constraint or an index, by name
function uniqueAt(history, end, table, name) {
  const of = (c, column, made, item) => { const keys = column ? [column] : svals(c.keys); return c.contype === "CONSTR_UNIQUE" && (c.conname ?? `${made}_${keys.join("_")}_key`) === name ? { table: made, keys, item } : null; };
  return lookBack(history, end, (item) => {
    const { node, stmt: st } = item.s, made = relOf(st);
    if (table && tableDropped(item.s, table)) return true;
    if (node === "DropStmt" && droppedHere(st, "OBJECT_INDEX", name)) return true;
    if (table && made !== table) return undefined;
    if (node === "IndexStmt" && st.unique && (st.idxname ?? "") === name && !st.whereClause) return { table: made, keys: (st.indexParams ?? []).map((p) => p.IndexElem?.name).filter(Boolean), item };
    const inside = (def) => (def?.constraints ?? []).map((c) => of(c.Constraint, def.colname, made, item)).find(Boolean);
    if (node === "CreateStmt") return (st.tableElts ?? []).map((e) => (e.Constraint ? of(e.Constraint, null, made, item) : inside(e.ColumnDef))).find(Boolean) ?? undefined;
    if (node === "AlterTableStmt") for (const c of cmdsOf(st).reverse()) {
      if (c.subtype === "AT_DropConstraint" && c.name === name) return true;
      const found = c.def?.Constraint ? of(c.def.Constraint, null, made, item) : inside(c.def?.ColumnDef);
      if (found) return found;
    }
    return undefined;
  });
}
const triggerAt = (history, end, table, name) => lookBack(history, end, (item) => {
  const { node, stmt: st } = item.s;
  if (tableDropped(item.s, table) || (node === "DropStmt" && droppedHere(st, "OBJECT_TRIGGER", name, table))) return true;
  return node === "CreateTrigStmt" && st.trigname === name && relOf(st) === table ? { item } : undefined;
});
const viewAt = (history, end, name) => lookBack(history, end, (item) => {
  if (item.s.node === "DropStmt" && droppedHere(item.s.stmt, "OBJECT_VIEW", name)) return true;
  return item.s.node === "ViewStmt" && item.s.stmt.view?.relname === name ? { item } : undefined;
});

// SQLite can't alter a column, so its tools make a new table, copy the rows,
// drop the old one and give the new one its name. The four are one change of
// that table: a CreateStmt under the old name, marked rebuilt, in the place
// of the last, and the rest left out
function rebuiltTables(statements) {
  const out = [...statements];
  for (const [r, s] of statements.entries()) {
    if (s.node !== "RenameStmt" || s.stmt.renameType !== "OBJECT_TABLE") continue;
    const from = relOf(s.stmt), to = s.stmt.newname;
    const made = statements.findIndex((x, i) => i < r && x.node === "CreateStmt" && relOf(x.stmt) === from);
    const gone = statements.findIndex((x, i) => i < r && i > made && x.node === "DropStmt" && droppedHere(x.stmt, "OBJECT_TABLE", to) && x.stmt.objects.length === 1);
    if (made < 0 || gone < 0) continue;
    const create = statements[made];
    out[r] = { ...create, rebuilt: true, stmt: { ...create.stmt, relation: { ...create.stmt.relation, relname: to } } };
    out[made] = out[gone] = null;
    for (let i = made; i < r; i++) if (out[i]?.node === "InsertStmt" && relOf(out[i].stmt) === from) out[i] = null;
  }
  return out.filter(Boolean);
}

// A list of values made again to lose one: the new one under another name,
// each column given it, the old one dropped. And a column's own value taken
// off on the way and put back
function remadeTypes(statements) {
  const nameOf = (list) => last(list?.List?.items ?? list), moves = statements.filter((s) => s.node === "RenameStmt" && s.stmt.renameType === "OBJECT_TYPE").map((s) => ({ s, from: nameOf(s.stmt.object), to: s.stmt.newname }));
  const made = new Map(statements.filter((s) => s.node === "CreateEnumStmt").map((s) => [last(s.stmt.typeName), s])), temps = new Map(), out = [];
  for (const [name] of made) {
    const on = moves.find((m) => m.from === name), off = moves.find((m) => m.to !== name && m.from === (on?.to ?? name) && m.s !== on);
    if (on && off) { temps.set(name, on.to); temps.set(off.to, on.to); temps.set(on.to, on.to); }
    else if (on && statements.indexOf(on.s) < statements.indexOf(made.get(name))) { temps.set(on.to, name); temps.set(name, name); }
  }
  const given = new Set(statements.flatMap((s, i) => (s.node === "AlterTableStmt" ? cmdsOf(s.stmt).filter((c) => c.subtype === "AT_ColumnDefault" && c.def).map((c) => `${relOf(s.stmt)}\n${c.name}\n${i}`) : [])).map((key) => key));
  const later = (table, column, i) => [...given].some((key) => { const [t, c, at] = key.split("\n"); return t === table && c === column && Number(at) > i; });
  for (const [i, s] of statements.entries()) {
    if (moves.some((m) => m.s === s && temps.has(m.from))) continue;
    if (s.node === "DropStmt" && s.stmt.removeType === "OBJECT_TYPE" && (s.stmt.objects ?? []).every((o) => temps.has(last(o.TypeName?.names)))) continue;
    if (s.node === "CreateEnumStmt" && temps.has(last(s.stmt.typeName))) { out.push({ ...s, stmt: { ...s.stmt, typeName: [{ String: { sval: temps.get(last(s.stmt.typeName)) } }] } }); continue; }
    if (s.node === "AlterTableStmt" && s.stmt.cmds?.length) {
      const cmds = s.stmt.cmds.filter(({ AlterTableCmd: c }) => !(c.subtype === "AT_AlterColumnType" && temps.has(typeOf(c.def?.ColumnDef))) && !(c.subtype === "AT_ColumnDefault" && !c.def && later(relOf(s.stmt), c.name, i)));
      if (!cmds.length) continue;
      if (cmds.length < s.stmt.cmds.length) { out.push({ ...s, stmt: { ...s.stmt, cmds } }); continue; }
    }
    out.push(s);
  }
  return out;
}
// The values a type allows before a statement, or null
function enumAt(history, end, name) {
  let values = null;
  for (const { s, tool } of history.slice(0, end)) {
    if (tool !== history.tool || last(s.stmt.typeName) !== name) continue;
    if (s.node === "CreateEnumStmt") values = svals(s.stmt.vals);
    if (s.node === "AlterEnumStmt" && values) values = s.stmt.oldVal ? values.map((v) => (v === s.stmt.oldVal ? s.stmt.newVal : v)) : [...values, s.stmt.newVal];
  }
  return values;
}
// Whether a table's access rules are on: "AT_EnableRowSecurity" where they are
const rulesAt = (history, end, table) => lookBack(history, end, ({ s }) => {
  if (tableDropped(s, table)) return true;
  if (s.node !== "AlterTableStmt" || relOf(s.stmt) !== table) return undefined;
  const set = cmdsOf(s.stmt).filter((c) => /^AT_(?:Enable|Disable)RowSecurity$/.test(c.subtype)).at(-1)?.subtype;
  return set ? { set } : undefined;
});
const jobAt = (history, end, name) => lookBack(history, end, (item) => {
  if (item.s.node !== "SelectStmt") return undefined;
  if (unscheduled(item.s.stmt) === name) return true;
  const job = scheduled(item.s.stmt);
  return job?.name === name ? { when: job.when, item } : undefined;
});
// A function's own code, without notes, layout and how it looks things up;
// and whose permissions it runs with
function functionCode(st) {
  const options = (st.options ?? []).map((o) => o.DefElem), body = svals(options.find((o) => o.defname === "as")?.arg?.List?.items).join("\n");
  const plain = (x) => JSON.stringify(x, (key, value) => (/location$/.test(key) ? undefined : value));
  return { said: `${squash(body.replace(/^\s*--.*$/gm, ""))}\n${plain([st.parameters, st.returnType])}\n${options.filter((o) => !["as", "set", "security"].includes(o.defname)).map((o) => plain([o.defname, o.arg])).sort().join()}`, definer: !!options.find((o) => o.defname === "security")?.arg?.Boolean?.boolval };
}
// 5242880, or 5 * 1024 * 1024
const numberOf = (node) => { const e = node?.A_Expr, v = valueOf(constOf(node)); if (e && last(e.name) === "*") { const [a, b] = [numberOf(e.lexpr), numberOf(e.rexpr)]; return a && b ? a * b : null; } return typeof v === "number" ? v : null; };
const sizeOf = (n) => { for (const [unit, of] of [["GB", 2 ** 30], ["MB", 2 ** 20], ["KB", 2 ** 10]]) if (n >= of) return `${Number((n / of).toFixed(1))} ${unit}`; return `${n} bytes`; };

const functionAt = (history, end, name) => lookBack(history, end, (item) => {
  const { node, stmt: st } = item.s;
  if (node === "DropStmt" && droppedHere(st, "OBJECT_FUNCTION", name)) return true;
  return node === "CreateFunctionStmt" && last(st.funcname) === name ? { item } : undefined;
});
const tableAt = (history, end, table) => lookBack(history, end, (item) => {
  if (tableDropped(item.s, table)) return true;
  return item.s.node === "CreateStmt" && relOf(item.s.stmt) === table ? { item } : undefined;
});

const both = (words) => [...new Set(words)].join(", ").replace(/, ([^,]*)$/, " and $1");
const quoted = (names) => both(names.map((name) => `“${name}”`));
const PRIVILEGES = { select: "read", insert: "add", update: "change", delete: "delete", execute: "run it" };
// "Users: runs handle_new_user when a row is added"
const EVENTS = [[4, "added"], [16, "changed"], [8, "deleted"]];
function triggerWords(st) {
  const when = EVENTS.filter(([bit]) => st.events & bit).map(([, word]) => word);
  return `${tableName(relOf(st))}: runs ${last(st.funcname)}${when.length ? ` when a row is ${when.join(" or ")}` : ""}`;
}
// select cron.schedule('name', '0 9 * * *', …), pg_cron's own call
function unscheduled(st) {
  const ends = st.targetList?.length === 1 ? st.targetList[0].ResTarget?.val?.FuncCall : null;
  return ends && svals(ends.funcname).join(".") === "cron.unschedule" ? valueOf(constOf(ends.args?.[0])) ?? null : undefined;
}
function scheduled(st) {
  const call = st.targetList?.length === 1 ? st.targetList[0].ResTarget?.val?.FuncCall : null;
  if (!call || svals(call.funcname).join(".") !== "cron.schedule") return null;
  const [name, when] = (call.args ?? []).map((arg) => valueOf(constOf(arg)));
  return call.args.length === 3 && typeof name === "string" && typeof when === "string" ? { name, when: cronWords(when) } : null;
}

// added: [{ file, statements } or { file, unread: { line, text } }], the
// change's new statements in file order. older: [{ file, statements }], the
// migrations of the version before it, in file order
export function sqlLines({ added, older }) {
  const history = older.flatMap(({ file, statements = [] }) => remadeTypes(rebuiltTables(statements)).map((s) => ({ file, s, tool: toolOf(file) })));
  const out = [], drops = [];
  const mine = added.flatMap((entry) => entry.statements ?? []), madeHere = new Set(mine.filter((s) => s.node === "CreateStmt").map((s) => relOf(s.stmt)));
  // Policies the change drops, wherever in it: several made one are one line
  const going = mine.filter((s) => s.node === "DropStmt" && s.stmt.removeType === "OBJECT_POLICY").flatMap((s) => (s.stmt.objects ?? []).map((o) => svals(o.List?.items))).map((parts) => ({ table: parts.at(-2), name: parts.at(-1) })), joined = new Set();
  const plainly = (expr) => JSON.stringify(expr, (key, value) => (key === "location" ? undefined : value));
  // A policy that asks the same functions, which this change makes in another schema
  const madeFns = new Set(mine.filter((s) => s.node === "CreateFunctionStmt").map((s) => last(s.stmt.funcname)));
  const unplaced = (st) => JSON.stringify(st, (key, value) => (key === "location" ? undefined : key === "funcname" && madeFns.has(last(value)) ? last(value) : value));
  const sameButMoved = (was, st) => unplaced(was) === unplaced(st);
  const terms = (expr) => (expr?.BoolExpr?.boolop === "OR_EXPR" ? expr.BoolExpr.args.flatMap(terms) : expr ? [expr] : []);
  // Whether one lets in all that another does: the same people, for the same thing
  const covers = (now, was) => (now.cmd_name ?? "all") === (was.cmd_name ?? "all") && plainly(now.roles) === plainly(was.roles) && ["qual", "with_check"].every((k) => { const has = terms(now[k]).map(plainly); return !was[k] === !now[k] && terms(was[k]).every((t) => has.includes(plainly(t))); });
  function joins(st, at) {
    const table = st.table.relname, defs = going.filter((d) => d.table === table && d.name !== st.policy_name).map((d) => ({ ...d, def: policyAt(history, at, table, d.name) ?? drops.find((x) => x.kind === "policy" && x.table === table && x.name === d.name)?.def })).filter((d) => d.def && covers(st, d.def.st));
    if (defs.length < 2) return null;
    for (const d of defs) { joined.add(`${table}\n${d.name}`); takeDrop("policy", (x) => x.table === table && x.name === d.name); }
    const all = (k) => { const args = [...new Map(defs.flatMap((d) => terms(d.def.st[k])).map((t) => [plainly(t), t])).values()]; return args.length > 1 ? { BoolExpr: { boolop: "OR_EXPR", args } } : args[0]; };
    const was = { ...defs[0].def.st, ...Object.fromEntries(["qual", "with_check"].filter((k) => st[k]).map((k) => [k, all(k)])) };
    return { was, item: defs[0].def.item, same: covers(was, st) };
  }

  function line(item, name, { before = null, after = null, was = null, plain = true, on = null } = {}) {
    return {
      kind: "sql", file: item.file, name, before, after,
      code: { ...(was ? { before: codeOf(was) } : {}), after: codeOf(item) },
      ...(plain === false ? { plain } : {}),
      ...(on ? { on } : {}),
    };
  }
  const notRead = (item) => ({ kind: "sql-unread", file: item.file, name: NOT_READ, code: { after: codeOf(item) } });

  // A policy before and after, either side possibly missing
  function policyLine(item, table, was, now, wasItem) {
    const [b, a] = [was && policyWords(was), now && policyWords(now)], bucket = b && a && b.bucket !== a.bucket ? null : (a ?? b)?.bucket;
    const T = bucket ? `Files in “${bucket}”` : (now ?? was)?.table?.schemaname === "storage" && table === "objects" ? "Files" : tableName(table), on = bucket ? `bucket:${bucket}` : `table:${table}`;
    const what = (a ?? b)?.what, named = (now ?? was)?.policy_name;
    // One made or taken away whole is told by the name it was given
    const unsure = (verb = was && now ? `${what} changed` : now ? `new rule for ${what}, “${named}”` : `rule for ${what} removed, “${named}”`) => line(item, `${T}: ${verb}`, { was: wasItem, plain: false, on });
    if (!what) return unsure("access rule changed");
    if (b && a) {
      if (b.what !== a.what || b.bucket !== a.bucket) return unsure("access rule changed");
      if (!b.value || !a.value) return unsure();
      if (b.value === a.value) return null;
      return line(item, `${T}: ${what}`, { before: b.value, after: a.value, was: wasItem, on });
    }
    const value = (a ?? b).value;
    if (!value) return unsure();
    return line(item, `${T}: ${what}`, { before: b ? value : null, after: a ? value : null, was: wasItem, on });
  }
  // A check's limit before and after
  function checkLine(item, table, was, now, wasItem, name) {
    const T = tableName(table), on = `table:${table}`;
    const [b, a] = [was && checkLimit(was), now && checkLimit(now)];
    const limit = a ?? b;
    if (limit && (!was || b) && (!now || a) && (!b || !a || (b.column === a.column && b.name === a.name))) {
      if (b && a && b.value === a.value) return null;
      return line(item, `${T}: ${limit.column}, ${limit.name}`, { before: b?.value ?? null, after: a?.value ?? null, was: wasItem, on });
    }
    const verb = was && now ? "check changed" : now ? `new check “${name}”` : `check “${name}” removed`;
    return line(item, `${T}: ${verb}`, { was: wasItem, plain: false, on });
  }
  // Two kinds said alike (text and varchar) open on the SQL instead
  function kindLine(item, table, column, was, now, wasItem = null) {
    const name = `${tableName(table)}: “${column}”, kind of value`, on = `table:${table}`, [b, a] = [was && kindWords(was), now && kindWords(now)];
    return a && a !== b ? line(item, name, { before: b, after: a, was: wasItem, on }) : line(item, `${name}: changed`, { was: wasItem, plain: false, on });
  }
  // A table's columns before and after, where one statement gives them all
  function columnLines(item, table, was, now) {
    const T = tableName(table), on = `table:${table}`, before = out.length;
    for (const [name, { required, type }] of now) {
      const old = was.get(name);
      if (!old) out.push(line(item, `${T}: new column “${name}”`, { on }));
      else {
        if (old.required !== required) out.push(line(item, `${T}: “${name}”`, { before: old.required ? "required" : "optional", after: required ? "required" : "optional", on }));
        if (old.type !== type && old.type && type) out.push(kindLine(item, table, name, old.type, type));
      }
    }
    for (const name of was.keys()) if (!now.has(name)) out.push(line(item, `${T}: column “${name}” removed`, { on }));
    if (out.length === before) out.push(line(item, `${T}: changed`, { was: tableAt(history, history.length, table)?.item, plain: false, on }));
  }
  // A drop waits in its place for a statement later in the change that
  // makes the same thing again: then the two are one line, there
  function dropped(drop) { drops.push({ ...drop, slot: out.length }); out.push(null); }
  function takeDrop(kind, matches) {
    const drop = drops.find((d) => !d.used && d.kind === kind && matches(d));
    if (drop) drop.used = true;
    return drop ?? null;
  }

  function say(item, at) {
    const { node, stmt: st } = item.s;
    if (SKIPPED.has(node)) return;
    const T = (name) => tableName(name);
    switch (node) {
      // Only one that keeps two rows from being the same is met by anybody
      case "IndexStmt": {
        const table = relOf(st), keys = (st.indexParams ?? []).map((p) => p.IndexElem?.name);
        if (!st.unique || !keys.length || madeHere.has(table)) return;
        if (!st.whereClause && keys.every(Boolean) && takeDrop("unique", (d) => d.table === table && String([...d.keys].sort()) === String([...keys].sort()))) return;
        out.push(line(item, `${T(table)}: ${keys.every(Boolean) ? quoted(keys) : "one more thing"}: no two rows the same${st.whereClause ? ", for some rows" : ""}`, { on: `table:${table}`, ...(st.whereClause || !keys.every(Boolean) ? { plain: false } : {}) }));
        return;
      }
      case "CreatePolicyStmt": {
        const table = st.table.relname, cmd = st.cmd_name ?? "all";
        const one = joins(st, at);
        if (one) { if (!one.same) out.push(policyLine(item, table, one.was, st, one.item)); return; }
        const drop = takeDrop("policy", (d) => d.table === table && d.name === st.policy_name)
          ?? takeDrop("policy", (d) => d.table === table && d.def && (d.def.st.cmd_name ?? "all") === cmd);
        // None dropped, and one of its name there: its migration was edited
        const def = drop?.def ?? (drop ? null : policyAt(history, at, table, st.policy_name));
        if (def && sameButMoved(def.st, st)) return;
        out.push(policyLine(item, table, def?.st ?? null, st, def?.item ?? null));
        return;
      }
      case "AlterPolicyStmt": {
        const table = st.table.relname, def = policyAt(history, at, table, st.policy_name);
        out.push(def ? policyLine(item, table, def.st, altered(def.st, st), def.item) : line(item, `${T(table)}: access rule “${st.policy_name}” changed`, { plain: false, on: `table:${table}` }));
        return;
      }
      case "AlterTableStmt": {
        const table = relOf(st), on = `table:${table}`;
        // A view asked as whoever opens it, not as who made it
        const asks = st.objtype === "OBJECT_VIEW" && cmdsOf(st).length === 1 && ["AT_SetRelOptions", "AT_ResetRelOptions"].includes(cmdsOf(st)[0].subtype) ? cmdsOf(st)[0].def?.List?.items?.map((o) => o.DefElem) : null;
        if (asks?.length === 1 && asks[0].defname === "security_invoker") {
          const holds = cmdsOf(st)[0].subtype === "AT_SetRelOptions" && !/^(?:off|false|0|no)$/i.test(asks[0].arg?.String?.sval ?? asks[0].arg?.TypeName?.names?.at(-1)?.String?.sval ?? String(asks[0].arg?.Boolean?.boolval ?? "on"));
          out.push(line(item, `View ${table}: ${holds ? "shows each person only what the access rules let them read" : "shows everything, whatever the access rules say"}`, { on }));
          return;
        }
        let unread = st.objtype !== "OBJECT_TABLE";
        for (const c of unread ? [] : cmdsOf(st)) {
          const column = c.name ?? c.def?.ColumnDef?.colname;
          if (/^AT_(?:Enable|Disable)RowSecurity$/.test(c.subtype) && rulesAt(history, at, table)?.set === c.subtype) continue;
          if (c.subtype === "AT_AddColumn" && c.missing_ok && columnAt(history, at, table, column)) continue;
          if (c.subtype === "AT_SetNotNull" && columnsAt(history, at, table)?.get(column)?.required) continue;
          if (c.subtype === "AT_ReplicaIdentity") continue;
          if (c.subtype === "AT_ForceRowSecurity" || c.subtype === "AT_NoForceRowSecurity") out.push(line(item, `${T(table)}: access rules ${c.subtype === "AT_ForceRowSecurity" ? "hold for its owner too" : "no longer hold for its owner"}`, { on }));
          else if (c.subtype === "AT_EnableRowSecurity" || c.subtype === "AT_DisableRowSecurity") out.push(line(item, `${T(table)}: access rules turned ${c.subtype === "AT_EnableRowSecurity" ? "on" : "off"}`, { on }));
          else if (c.subtype === "AT_AddColumn") out.push(line(item, `${T(table)}: new column “${column}”${mustFill(c.def?.ColumnDef) ? ", required" : ""}`, { on }));
          else if (c.subtype === "AT_DropColumn") out.push(line(item, `${T(table)}: column “${column}” removed`, { was: columnAt(history, at, table, column)?.item, on }));
          else if (c.subtype === "AT_SetNotNull" || c.subtype === "AT_DropNotNull") {
            const required = c.subtype === "AT_SetNotNull";
            out.push(line(item, `${T(table)}: “${column}”`, { before: required ? "optional" : "required", after: required ? "required" : "optional", was: columnAt(history, at, table, column)?.item, on }));
          } else if (c.subtype === "AT_AddConstraint" && c.def?.Constraint?.contype === "CONSTR_CHECK") {
            const def = c.def.Constraint, limit = checkLimit(def.raw_expr), name = def.conname ?? (limit ? checkName(table, limit.column) : "check");
            const drop = takeDrop("check", (d) => d.table === table && d.name === name)
              ?? (limit ? takeDrop("check", (d) => d.table === table && d.limit?.column === limit.column && d.limit.name === limit.name) : null);
            out.push(checkLine(item, table, drop?.check ?? null, def.raw_expr, drop?.wasItem ?? null, name));
          } else if (c.subtype === "AT_DropConstraint") {
            const def = constraintAt(history, at, table, c.name);
            const link = linkAt(history, at, table, c.name);
            if (link) { dropped({ kind: "link", table, name: c.name, keys: link.keys, act: link.act, to: link.to, wasItem: link.item, item }); continue; }
            const only = uniqueAt(history, at, table, c.name);
            if (only) { dropped({ kind: "unique", table, name: c.name, keys: only.keys, wasItem: only.item, item }); continue; }
            if (def && !def.check) { unread = true; continue; }
            dropped({ kind: "check", table, name: c.name, check: def?.check ?? null, limit: def?.check ? checkLimit(def.check) : null, wasItem: def?.item ?? null, item, known: !!def });
          } else if (c.subtype === "AT_AddConstraint" && c.def?.Constraint?.contype === "CONSTR_UNIQUE") {
            const keys = svals(c.def.Constraint.keys);
            if (keys.length) { if (!takeDrop("unique", (d) => d.table === table && String([...d.keys].sort()) === String([...keys].sort()))) out.push(line(item, `${T(table)}: ${quoted(keys)}: no two rows the same`, { on })); }
            else unread = true;
          } else if (c.subtype === "AT_AddConstraint" && c.def?.Constraint?.contype === "CONSTR_FOREIGN") {
            if (madeHere.has(table)) continue;
            const def = c.def.Constraint, keys = svals(def.fk_attrs), old = takeDrop("link", (d) => d.table === table && String(d.keys) === String(keys));
            // Made again: what differs is what happens to its rows
            if (old) { if (old.to && old.to !== def.pktable.relname) out.push(line(item, `${T(table)}: ${quoted(keys)} must be in`, { before: T(old.to), after: T(def.pktable.relname), was: old.wasItem, on })); if (old.act !== actOf(def)) out.push(line(item, `${T(table)}, when its ${T(def.pktable.relname)} row is deleted`, { before: ACTS[old.act], after: ACTS[actOf(def)], was: old.wasItem, on })); continue; }
            out.push(line(item, `${T(table)}: ${quoted(keys)} must be in ${T(def.pktable.relname)}`, { on }));
          } else if (c.subtype === "AT_ColumnDefault") {
            const old = defaultAt(history, at, table, column), [b, a] = [old ? defaultSaid(old.expr) : "none", defaultSaid(c.def ?? null)], was = old?.item ?? columnAt(history, at, table, column)?.item;
            if (old && a !== null && a === b) continue;
            out.push(a !== null && b !== null && (old || c.def) ? line(item, `${T(table)}: “${column}”, value when left empty`, { before: b, after: a, was, on }) : line(item, `${T(table)}: “${column}”, value when left empty: changed`, { was, plain: false, on }));
          }
          else if (c.subtype === "AT_AlterColumnType") {
            out.push(kindLine(item, table, column, columnsAt(history, at, table)?.get(column)?.type ?? null, typeOf(c.def?.ColumnDef), columnAt(history, at, table, column)?.item));
          } else if (c.subtype !== "AT_ValidateConstraint" && c.subtype !== "AT_ChangeOwner") unread = true;
        }
        if (unread) out.push(notRead(item));
        return;
      }
      case "CreateStmt": {
        const table = relOf(st), was = tableAt(history, at, table);
        if (!was) out.push(line(item, `${T(table)}: new table`, { on: `table:${table}` }));
        // Made again in the place of the old one, or edited where it stands
        else if (item.s.rebuilt || was.item.file === item.file) {
          const columns = columnsAt(history, at, table);
          if (columns) columnLines(item, table, columns, columnsOf(st));
        }
        return;
      }
      case "DropStmt": {
        const named = (st.objects ?? []).map((o) => (o.List ? svals(o.List.items) : svals(o.ObjectWithArgs?.objname)));
        if (st.removeType === "OBJECT_INDEX") {
          for (const parts of named) { const only = uniqueAt(history, at, null, parts.at(-1)); if (only) dropped({ kind: "unique", table: only.table, name: parts.at(-1), keys: only.keys, wasItem: only.item, item }); }
          return;
        }
        if (st.removeType === "OBJECT_POLICY") {
          for (const parts of named) {
            const [table, name] = parts.slice(-2), def = policyAt(history, at, table, name);
            // "if exists", of one no migration made
            if (!def && st.missing_ok && tableAt(history, at, table)) continue;
            dropped({ kind: "policy", table, name, def, item });
          }
          return;
        }
        if (st.removeType === "OBJECT_FUNCTION") {
          for (const parts of named) { const def = functionAt(history, at, parts.at(-1)); if (def || !st.missing_ok) dropped({ kind: "function", name: parts.at(-1), def, item }); }
          return;
        }
        if (st.removeType === "OBJECT_TABLE") {
          for (const parts of named) {
            const was = tableAt(history, at, parts.at(-1));
            if (!was && st.missing_ok && history.some((h) => h.s.node === "CreateStmt")) continue;
            out.push(line(item, `${T(parts.at(-1))}: table removed`, { was: was?.item, on: `table:${parts.at(-1)}` }));
          }
          return;
        }
        if (st.removeType === "OBJECT_TRIGGER") {
          for (const parts of named) {
            const [table, name] = parts.slice(-2);
            dropped({ kind: "trigger", table, name, def: triggerAt(history, at, table, name), item });
          }
          return;
        }
        if (st.removeType === "OBJECT_VIEW") {
          for (const parts of named) { const def = viewAt(history, at, parts.at(-1)); if (def || !st.missing_ok) dropped({ kind: "view", name: parts.at(-1), def, item }); }
          return;
        }
        out.push(notRead(item));
        return;
      }
      case "CreateTrigStmt": {
        const table = relOf(st), drop = takeDrop("trigger", (d) => d.table === table && d.name === st.trigname), was = drop?.def ?? triggerAt(history, at, table, st.trigname);
        if (was && squash(was.item.s.text) === squash(item.s.text)) return;
        out.push(line(item, triggerWords(st), { was: was?.item, ...(was ? { plain: false } : {}), on: `table:${table}` }));
        return;
      }
      case "ViewStmt": {
        const name = st.view.relname, was = takeDrop("view", (d) => d.name === name)?.def ?? viewAt(history, at, name);
        const shows = (s) => plainly([s.view.schemaname, s.aliases, s.query, s.options]).replace(/"(?:arg|list)_\w+":-?\d+,?/g, "");
        if (was && shows(was.item.s.stmt) === shows(st)) return;
        out.push(line(item, `View ${name}: ${was ? "changed" : "new"}`, { was: was?.item, plain: false, on: `table:${name}` }));
        return;
      }
      case "RenameStmt": {
        const table = relOf(st), on = `table:${table}`;
        if (st.renameType === "OBJECT_TABLE") out.push(line(item, `${T(table)}: table renamed “${st.newname}”`, { on: `table:${st.newname}` }));
        else if (st.renameType === "OBJECT_COLUMN") out.push(line(item, `${T(table)}: column “${st.subname}” renamed “${st.newname}”`, { on }));
        else out.push(notRead(item));
        return;
      }
      case "GrantStmt": {
        const who = (st.grantees ?? []).map((g) => roleWords(g.RoleSpec)), verbs = (st.privileges ?? []).map((p) => { const verb = PRIVILEGES[p.AccessPriv?.priv_name], cols = svals(p.AccessPriv?.cols); return verb && cols.length ? `${verb} ${quoted(cols)}` : verb; });
        const kind = { OBJECT_TABLE: "table", OBJECT_FUNCTION: "function" }[st.objtype];
        const objects = (st.objects ?? []).map((o) => o.RangeVar?.relname ?? last(o.ObjectWithArgs?.objname));
        if (!kind || st.targtype !== "ACL_TARGET_OBJECT" || !who.length || !who.every(Boolean) || !verbs.every(Boolean) || !objects.length || !objects.every(Boolean)) { out.push(notRead(item)); return; }
        const may = kind === "function" ? "run it" : verbs.length ? both(verbs) : "do everything";
        for (const name of objects) out.push(line(item, `${kind === "function" ? `Function ${name}` : T(name)}: permission to ${may} ${st.is_grant ? "given to" : "taken from"} ${both(who)}`, { on: `${kind}:${name}` }));
        return;
      }
      case "CreateEnumStmt": {
        const had = enumAt(history, at, last(st.typeName)), has = svals(st.vals);
        if (had && String(had) === String(has)) return;
        out.push(line(item, `${T(last(st.typeName))}, allowed values`, { before: had?.join(", ") ?? null, after: has.join(", ") }));
        return;
      }
      case "UpdateStmt":
      case "DeleteStmt": {
        const table = relOf(st);
        // Whose files anybody may open
        const open = table === "buckets" && node === "UpdateStmt" ? valueOf(constOf((st.targetList ?? []).find((t) => t.ResTarget?.name === "public")?.ResTarget?.val)) : undefined;
        if (typeof open === "boolean") {
          const where = st.whereClause?.A_Expr, id = where?.lexpr?.ColumnRef ? valueOf(constOf(where.rexpr)) : null;
          out.push(line(item, `${typeof id === "string" ? `File bucket “${id}”` : "File buckets"}: now ${open ? "public" : "private"}`, { on: typeof id === "string" ? `bucket:${id}` : `table:${table}` }));
          return;
        }
        if (table === "buckets" && st.relation.schemaname === "storage" && node === "UpdateStmt") {
          const where = st.whereClause?.A_Expr, id = where?.lexpr?.ColumnRef ? valueOf(constOf(where.rexpr)) : null, called = typeof id === "string" ? `File bucket “${id}”` : "File buckets", on = typeof id === "string" ? `bucket:${id}` : `table:${table}`;
          const said = (st.targetList ?? []).map(({ ResTarget: t }) => {
            const none = !!constOf(t.val)?.isnull, kinds = (t.val?.A_ArrayExpr ?? t.val?.TypeCast?.arg?.A_ArrayExpr)?.elements?.map((e) => valueOf(constOf(e)));
            if (t.name === "file_size_limit") { const n = none ? null : numberOf(t.val); return none || n ? line(item, `${called}: largest file`, { after: none ? "no limit" : sizeOf(n), on }) : null; }
            if (t.name === "allowed_mime_types") return none || kinds?.every((k) => typeof k === "string") ? line(item, `${called}: kinds of file allowed`, { after: none ? "any" : kinds.join(", "), on }) : null;
            return null;
          });
          if (said.length && said.every(Boolean)) { out.push(...said); return; }
        }
        out.push(line(item, `${T(table)}: rows ${node === "UpdateStmt" ? "changed" : "deleted"}`, { on: `table:${table}` }));
        return;
      }
      case "SelectStmt": {
        // SELECT 1, a migration with nothing to do, changes nothing
        if (!st.fromClause && !st.intoClause && st.targetList?.length && st.targetList.every((t) => t.ResTarget?.val?.A_Const)) return;
        const ends = unscheduled(st);
        if (ends !== undefined) { if (typeof ends === "string") dropped({ kind: "job", name: ends, def: jobAt(history, at, ends), item }); else out.push(line(item, "Scheduled job removed")); return; }
        const job = scheduled(st), runs = st.targetList?.length === 1 && !st.fromClause ? last(st.targetList[0].ResTarget?.val?.FuncCall?.funcname) : null;
        const had = job ? takeDrop("job", (d) => d.name === job.name)?.def ?? jobAt(history, at, job.name) : null;
        if (had && squash(had.item.s.text) === squash(item.s.text)) return;
        out.push(job ? had?.when === job.when ? line(item, `Scheduled job “${job.name}”: does something else`, { was: had.item, plain: false }) : line(item, `Scheduled job “${job.name}”`, { before: had?.when ?? null, after: job.when, was: had?.item }) : runs ? line(item, `Runs ${runs} once`) : notRead(item));
        return;
      }
      case "AlterPublicationStmt": {
        const tables = (st.pubobjects ?? []).map((o) => o.PublicationObjSpec?.pubtable?.relation?.relname);
        if (st.pubname !== "supabase_realtime" || !tables.length || !tables.every(Boolean) || !["AP_AddObjects", "AP_DropObjects"].includes(st.action)) { out.push(notRead(item)); return; }
        for (const table of tables) out.push(line(item, `${T(table)}: live updates turned ${st.action === "AP_AddObjects" ? "on" : "off"}`, { on: `table:${table}` }));
        return;
      }
      case "CreateFunctionStmt": {
        const name = last(st.funcname), on = `function:${name}`;
        const was = takeDrop("function", (d) => d.name === name)?.def ?? functionAt(history, at, name);
        const [b, a] = [was && functionCode(was.item.s.stmt), functionCode(st)];
        if (b && b.definer !== a.definer) out.push(line(item, `Function ${name}: runs with ${a.definer ? "its maker’s permissions" : "the permissions of whoever calls it"}`, { was: was.item, on }));
        if (b?.said === a.said) return;
        out.push(line(item, `Function ${name}: ${was ? "changed" : "new"}`, { was: was?.item, plain: false, on }));
        return;
      }
      // alter function … set search_path = '': how it is looked up, not what it does
      case "AlterFunctionStmt": {
        const set = (st.actions ?? []).map((a) => a.DefElem), name = last(st.func?.objname);
        if (set.length && set.every((d) => d?.defname === "set")) return;
        const definer = set.length === 1 && set[0]?.defname === "security" ? set[0].arg?.Boolean?.boolval ?? set[0].arg?.boolval ?? false : null;
        out.push(name && definer !== null ? line(item, `Function ${name}: runs with ${definer ? "its maker’s permissions" : "the permissions of whoever calls it"}`, { on: `function:${name}` }) : notRead(item));
        return;
      }
      case "AlterEnumStmt": {
        if (st.newVal && st.oldVal) { out.push(line(item, `${T(last(st.typeName))}: value “${st.oldVal}” renamed “${st.newVal}”`)); return; }
        if (enumAt(history, at, last(st.typeName))?.includes(st.newVal)) return;
        out.push(st.newVal ? line(item, `${T(last(st.typeName))}: new value “${st.newVal}”`) : notRead(item));
        return;
      }
      case "InsertStmt": {
        const rows = st.selectStmt?.SelectStmt?.valuesLists;
        if (st.relation?.schemaname !== "storage" || st.relation.relname !== "buckets") { out.push(line(item, `${T(relOf(st))}: rows added`, { on: `table:${relOf(st)}` })); return; }
        if (!rows?.length) { out.push(notRead(item)); return; }
        const cols = (st.cols ?? []).map((c) => c.ResTarget?.name);
        const said = rows.map((row) => {
          const values = Object.fromEntries((row.List?.items ?? []).map((v, i) => [cols[i], valueOf(constOf(v))]));
          const id = values.id ?? values.name;
          if (typeof id !== "string") return null;
          const open = values.public === true ? ", public" : values.public === false ? ", private" : "";
          return line(item, `New file bucket “${id}”${open}`, { on: `bucket:${id}` });
        });
        out.push(...(said.every(Boolean) ? said : [notRead(item)]));
        return;
      }
      default:
        out.push(notRead(item));
    }
  }

  for (const entry of added) {
    if (entry.unread) { out.push({ kind: "sql-unread", file: entry.file, name: NOT_READ, code: { after: { file: entry.file, ...entry.unread } } }); continue; }
    for (const s of remadeTypes(rebuiltTables(entry.statements ?? []))) {
      const item = { file: entry.file, s, tool: toolOf(entry.file) };
      history.tool = item.tool;
      say(item, history.length);
      history.push(item);
    }
  }
  // What was dropped and not made again
  for (const d of drops) {
    if (d.used) continue;
    // Another rule of the change lets the same people in
    if (d.kind === "policy" && joined.has(`${d.table}\n${d.name}`)) continue;
    if (d.kind === "unique") { if (d.keys.length) out[d.slot] = line(d.item, `${tableName(d.table)}: ${quoted(d.keys)}: two rows may be the same now`, { was: d.wasItem, on: `table:${d.table}` }); continue; }
    if (d.kind === "link") { out[d.slot] = line(d.item, `${tableName(d.table)}: ${quoted(d.keys)} no longer has to be in another table`, { was: d.wasItem, on: `table:${d.table}` }); continue; }
    if (d.kind === "job") { out[d.slot] = line(d.item, `Scheduled job “${d.name}” removed`, { was: d.def?.item }); continue; }
    if (d.kind === "policy") out[d.slot] = d.def ? policyLine(d.item, d.table, d.def.st, null, d.def.item) : line(d.item, `${tableName(d.table)}: access rule “${d.name}” removed`, { on: `table:${d.table}` });
    else if (d.kind === "check") out[d.slot] = d.known ? checkLine(d.item, d.table, d.check, null, d.wasItem, d.name) : line(d.item, `${tableName(d.table)}: constraint “${d.name}” removed`, { on: `table:${d.table}` });
    else if (d.kind === "trigger") { if (d.def) out[d.slot] = line(d.item, `${tableName(d.table)}: automatic step “${d.name}” removed`, { was: d.def.item, on: `table:${d.table}` }); }
    else if (d.kind === "view") out[d.slot] = line(d.item, `View ${d.name}: removed`, { was: d.def?.item, on: `table:${d.name}` });
    else out[d.slot] = line(d.item, `Function ${d.name}: removed`, { was: d.def?.item, plain: false, on: `function:${d.name}` });
  }
  // Added and taken back by the same change: neither is so in the end
  const ends = new Map(), undone = new Set();
  for (const l of out) {
    const of = l && /^(.+): (no two rows the same|two rows may be the same now)$/.exec(l.name);
    if (!of) continue;
    const had = ends.get(of[1]);
    if (had && !had.name.endsWith(of[2])) { undone.add(had).add(l); ends.delete(of[1]); } else ends.set(of[1], l);
  }
  // Who may run a function made here: taken from everyone, then given to some
  const made = new Set(out.map((l) => /^(Function .+): new$/.exec(l?.name)?.[1]).filter(Boolean)), given = new Set(out.map((l) => /^(Function .+): permission to run it given to/.exec(l?.name)?.[1]).filter(Boolean));
  for (const l of out) { const of = /^(Function .+): permission to run it taken from/.exec(l?.name)?.[1]; if (made.has(of) && given.has(of)) undone.add(l); }
  // Rows moved in many steps are said once: the same words, with no values
  // A function written again and again by the same change is the last of them
  const fns = new Map();
  for (const l of out) { const of = l && !undone.has(l) && /^(Function .+): (new|changed)$/.exec(l.name); if (!of) continue; const had = fns.get(of[1]); if (had) { undone.add(had); l.name = had.name; if (l.code && !had.code?.before) delete l.code.before; else if (l.code && had.code?.before) l.code.before = had.code.before; } fns.set(of[1], l); }
  const told = new Set(), twice = new Map();
  return out.filter((l) => {
    if (undone.has(l)) return false;
    // The same done by a second folder's copy of the migration
    if (l && !/: rows (?:added|changed|deleted)$/.test(l.name) && l.kind === "sql") { const key = [l.name, l.before, l.after, l.code?.after?.text ?? l.code?.before?.text].join("\n"), first = twice.get(key); if (first && first !== l.file) return false; twice.set(key, l.file); }
    if (!l || l.kind !== "sql" || l.before !== null || l.after !== null || !/: rows (?:added|changed|deleted)$/.test(l.name)) return !!l;
    const key = `${l.file}\n${l.name}`, first = !told.has(key);
    told.add(key);
    return first;
  });
}

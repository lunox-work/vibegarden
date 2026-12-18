// What a change's migrations do, a line for each new statement that decides
// something a person meets: who a policy lets read or change, a column made
// required, a check's limit, a new table, an enum's new value, a function, a
// file bucket. Before is the newest earlier statement that made the same
// thing, found by its name; where none is, a line has only its After. A
// statement that is neither said nor skipped stays a gap, with its file and
// line. Pure: the statements come from src/sql-read.mjs, the files from
// src/change-code.mjs.
// Spec: docs/specs/2026-12-18-sql-changes-design.md
import { checkLimit, policyWords, tableName } from "./sql-words.mjs";

// The folders read, relative to the app. Only Supabase's are tied to pages
export const MIGRATIONS = [/^supabase\/migrations\/[^/]+\.sql$/, /^prisma\/migrations\/.+\/migration\.sql$/, /^drizzle\/[^/]+\.sql$/];
export const isMigration = (path) => MIGRATIONS.some((re) => re.test(path));
const isSupabase = (path) => MIGRATIONS[0].test(path);
// Which of the three a file is in: Before is looked for in the same one
const toolOf = (path) => MIGRATIONS.findIndex((re) => re.test(path));

// Nothing a person meets: said by no line, and no gap
const SKIPPED = new Set(["IndexStmt", "CommentStmt", "VariableSetStmt", "CreateExtensionStmt", "VacuumStmt", "TransactionStmt"]);
export const NOT_READ = "Statement not read";

const svals = (list) => (list ?? []).map((n) => n.String?.sval);
const last = (list) => svals(list).at(-1);
const constOf = (node) => (node?.TypeCast ? constOf(node.TypeCast.arg) : node?.A_Const ?? null);
const valueOf = (c) => (c?.sval ? c.sval.sval : c?.boolval ? !!c.boolval.boolval : c?.ival ? c.ival.ival ?? 0 : undefined);
const folded = (text) => text.replace(/\s+/g, " ").trim();
const codeOf = ({ file, s }) => ({ file, line: s.line, text: s.text });
const cmdsOf = (st) => (st.cmds ?? []).map((c) => c.AlterTableCmd);
const relOf = (st) => st.relation?.relname ?? st.table?.relname;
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

const functionAt = (history, end, name) => lookBack(history, end, (item) => {
  const { node, stmt: st } = item.s;
  if (node === "DropStmt" && droppedHere(st, "OBJECT_FUNCTION", name)) return true;
  return node === "CreateFunctionStmt" && last(st.funcname) === name ? { item } : undefined;
});
const tableAt = (history, end, table) => lookBack(history, end, (item) => {
  if (tableDropped(item.s, table)) return true;
  return item.s.node === "CreateStmt" && relOf(item.s.stmt) === table ? { item } : undefined;
});

// added: [{ file, statements } or { file, unread: { line, text } }], the
// change's new statements in file order. older: [{ file, statements }], the
// migrations of the version before it, in file order
export function sqlLines({ added, older }) {
  const history = older.flatMap(({ file, statements = [] }) => statements.map((s) => ({ file, s, tool: toolOf(file) })));
  const out = [], drops = [];

  function line(item, name, { before = null, after = null, was = null, plain = true, on = null } = {}) {
    return {
      kind: "sql", file: item.file, name, before, after,
      code: { ...(was ? { before: codeOf(was) } : {}), after: codeOf(item) },
      ...(plain === false ? { plain } : {}),
      ...(on && isSupabase(item.file) ? { on } : {}),
    };
  }
  const notRead = (item) => ({ kind: "sql-unread", file: item.file, name: NOT_READ, code: { after: codeOf(item) } });

  // A policy before and after, either side possibly missing
  function policyLine(item, table, was, now, wasItem) {
    const T = tableName(table), on = `table:${table}`;
    const [b, a] = [was && policyWords(was), now && policyWords(now)];
    const what = (a ?? b)?.what;
    const unsure = (verb = `${what} changed`) => line(item, `${T}: ${verb}`, { was: wasItem, plain: false, on });
    if (!what) return unsure("access rule changed");
    if (b && a) {
      if (b.what !== a.what) return unsure("access rule changed");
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
      case "CreatePolicyStmt": {
        const table = st.table.relname, cmd = st.cmd_name ?? "all";
        const drop = takeDrop("policy", (d) => d.table === table && d.name === st.policy_name)
          ?? takeDrop("policy", (d) => d.table === table && d.def && (d.def.st.cmd_name ?? "all") === cmd);
        out.push(policyLine(item, table, drop?.def?.st ?? null, st, drop?.def?.item ?? null));
        return;
      }
      case "AlterPolicyStmt": {
        const table = st.table.relname, def = policyAt(history, at, table, st.policy_name);
        out.push(def ? policyLine(item, table, def.st, altered(def.st, st), def.item) : line(item, `${T(table)}: access rule “${st.policy_name}” changed`, { plain: false, on: `table:${table}` }));
        return;
      }
      case "AlterTableStmt": {
        const table = relOf(st), on = `table:${table}`;
        let unread = st.objtype !== "OBJECT_TABLE";
        for (const c of unread ? [] : cmdsOf(st)) {
          const column = c.name ?? c.def?.ColumnDef?.colname;
          if (c.subtype === "AT_EnableRowSecurity" || c.subtype === "AT_DisableRowSecurity") out.push(line(item, `${T(table)}: access rules turned ${c.subtype === "AT_EnableRowSecurity" ? "on" : "off"}`, { on }));
          else if (c.subtype === "AT_AddColumn") out.push(line(item, `${T(table)}: new column “${column}”`, { on }));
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
            if (def && !def.check) { unread = true; continue; }
            dropped({ kind: "check", table, name: c.name, check: def?.check ?? null, limit: def?.check ? checkLimit(def.check) : null, wasItem: def?.item ?? null, item, known: !!def });
          } else unread = true;
        }
        if (unread) out.push(notRead(item));
        return;
      }
      case "CreateStmt": {
        const table = relOf(st);
        if (!tableAt(history, at, table)) out.push(line(item, `${T(table)}: new table`, { on: `table:${table}` }));
        return;
      }
      case "DropStmt": {
        const named = (st.objects ?? []).map((o) => (o.List ? svals(o.List.items) : svals(o.ObjectWithArgs?.objname)));
        if (st.removeType === "OBJECT_INDEX") return;
        if (st.removeType === "OBJECT_POLICY") {
          for (const parts of named) {
            const [table, name] = parts.slice(-2);
            dropped({ kind: "policy", table, name, def: policyAt(history, at, table, name), item });
          }
          return;
        }
        if (st.removeType === "OBJECT_FUNCTION") {
          for (const parts of named) dropped({ kind: "function", name: parts.at(-1), def: functionAt(history, at, parts.at(-1)), item });
          return;
        }
        if (st.removeType === "OBJECT_TABLE") {
          for (const parts of named) out.push(line(item, `${T(parts.at(-1))}: table removed`, { was: tableAt(history, at, parts.at(-1))?.item, on: `table:${parts.at(-1)}` }));
          return;
        }
        out.push(notRead(item));
        return;
      }
      case "CreateFunctionStmt": {
        const name = last(st.funcname), on = `function:${name}`;
        const was = takeDrop("function", (d) => d.name === name)?.def ?? functionAt(history, at, name);
        if (was && folded(was.item.s.text) === folded(item.s.text)) return;
        out.push(line(item, `Function ${name}: ${was ? "changed" : "new"}`, { was: was?.item, plain: false, on }));
        return;
      }
      case "AlterEnumStmt": {
        out.push(st.newVal && !st.oldVal ? line(item, `${T(last(st.typeName))}: new value “${st.newVal}”`) : notRead(item));
        return;
      }
      case "InsertStmt": {
        const rows = st.selectStmt?.SelectStmt?.valuesLists;
        if (st.relation?.schemaname !== "storage" || st.relation.relname !== "buckets" || !rows?.length) { out.push(notRead(item)); return; }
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
    for (const s of entry.statements ?? []) {
      const item = { file: entry.file, s, tool: toolOf(entry.file) };
      history.tool = item.tool;
      say(item, history.length);
      history.push(item);
    }
  }
  // What was dropped and not made again
  for (const d of drops) {
    if (d.used) continue;
    if (d.kind === "policy") out[d.slot] = d.def ? policyLine(d.item, d.table, d.def.st, null, d.def.item) : line(d.item, `${tableName(d.table)}: access rule “${d.name}” removed`, { on: `table:${d.table}` });
    else if (d.kind === "check") out[d.slot] = d.known ? checkLine(d.item, d.table, d.check, null, d.wasItem, d.name) : line(d.item, `${tableName(d.table)}: constraint “${d.name}” removed`, { on: `table:${d.table}` });
    else out[d.slot] = line(d.item, `Function ${d.name}: removed`, { was: d.def?.item, plain: false, on: `function:${d.name}` });
  }
  return out.filter(Boolean);
}

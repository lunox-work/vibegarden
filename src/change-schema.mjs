// What an edit to the tables an app writes in code (Prisma's schema,
// Drizzle's tables) does, where no migration of the change says it: a table,
// a column or an allowed value that is new or gone, and a column made
// required. In the words a migration's line has.
// Pure. Spec: docs/specs/2026-12-23-backend-changes-design.md
import ts from "typescript";
import { tableOf, unitsIn } from "./code-reach.mjs";
import { tableName } from "./sql-words.mjs";
import { squash } from "./util.mjs";

// Both read as { tables: name → { line, fields: name → { line, required,
// said } }, rest }: rest, what of the file isn't a table's column
function prismaIn(text) {
  const tables = new Map(), rest = [], models = new Set([...text.matchAll(/^\s*model\s+(\w+)\s*\{/gm)].map((m) => m[1]));
  let block = null;
  for (const [i, whole] of text.split("\n").entries()) {
    const line = squash(whole.replace(/\/\/.*$/, "")), opens = /^(model|enum)\s+(\w+)\s*\{$/.exec(line);
    if (!line) continue;
    if (opens) { block = { kind: opens[1], line: i, name: opens[2], fields: new Map() }; tables.set(opens[2], block); continue; }
    if (!block) { rest.push(line); continue; }
    if (line === "}") { block = null; continue; }
    const mapped = /^@@map\(\s*(?:name:\s*)?"([^"]+)"/.exec(line)?.[1];
    if (mapped) { block.table = mapped; continue; }
    // An index is nothing a person meets
    if (/^@@index\b/.test(line)) continue;
    const [name, type] = block.kind === "enum" ? [line.split(" ")[0], ""] : /^(\w+)\s+(\S+)/.exec(line)?.slice(1) ?? [];
    if (!name) { rest.push(`${block.name} ${line}`); continue; }
    // project Project @relation(…): the way to another table, and no column
    if (models.has(type.replace(/\W+$/, ""))) continue;
    block.fields.set(name, { line: i, required: !/[?\]]$/.test(type), said: line.replace(type, type.replace(/\?$/, "")), as: /@map\("([^"]+)"\)/.exec(line)?.[1] ?? name });
  }
  return { tables, rest: rest.join("\n") };
}
function drizzleIn(text) {
  const source = ts.createSourceFile("a.ts", text, ts.ScriptTarget.Latest, true), tables = new Map(), rest = [], at = (node) => source.getLineAndCharacterOfPosition(node.getStart(source)).line;
  for (const unit of unitsIn(source)) {
    if (unit.member) continue;
    const table = tableOf(unit, source), call = table && unit.node.declarationList.declarations[0].initializer, columns = call && ts.isCallExpression(call) ? call.arguments[1] : null;
    if (!columns || !ts.isObjectLiteralExpression(columns)) { rest.push(squash(unit.node.getText(source))); continue; }
    const fields = new Map();
    for (const p of columns.properties) {
      if (!ts.isPropertyAssignment(p)) { rest.push(`${table} ${squash(p.getText(source))}`); continue; }
      const said = squash(p.initializer.getText(source)), as = /^\w+\(\s*["'`]([^"'`]+)["'`]/.exec(said)?.[1];
      fields.set(p.name.getText(source), { line: at(p), required: /\.(?:notNull|primaryKey)\(/.test(said), said: said.replace(/\s*\.notNull\(\)/, ""), as: as ?? p.name.getText(source) });
    }
    tables.set(table, { kind: "model", line: at(unit.node), name: table, fields });
    for (const more of call.arguments.slice(2)) rest.push(`${table} ${squash(more.getText(source))}`);
  }
  return { tables, rest: rest.join("\n") };
}

// [{ name, before, after, on, at: { a, b } }], a and b the lines it stands
// on, counted from 0; and whether anything else of the file is another
export function definedLines(file, before, after) {
  const read = file.endsWith(".prisma") ? prismaIn : drizzleIn, [was, now] = [read(before ?? ""), read(after ?? "")], out = [];
  let other = was.rest !== now.rest;
  const say = (block, name, a, b, sides = {}) => out.push({ name, before: null, after: null, ...sides, ...(block.kind === "model" ? { on: `table:${(block.table ?? block.name).toLowerCase()}` } : {}), at: { ...(a === undefined ? {} : { a }), ...(b === undefined ? {} : { b }) } });
  for (const [name, block] of now.tables) {
    const old = was.tables.get(name), T = tableName(block.table ?? name);
    if (!old) { say(block, block.kind === "enum" ? `${T}, allowed values` : `${T}: new table`, undefined, block.line, block.kind === "enum" ? { after: [...block.fields.keys()].join(", ") } : {}); continue; }
    if ((old.table ?? name) !== (block.table ?? name)) other = true;
    for (const [key, field] of block.fields) {
      const had = old.fields.get(key);
      if (!had) say(block, block.kind === "enum" ? `${T}: new value “${key}”` : `${T}: new column “${field.as}”`, undefined, field.line);
      else {
        if (had.required !== field.required) say(block, `${T}: “${field.as}”`, had.line, field.line, { before: had.required ? "required" : "optional", after: field.required ? "required" : "optional" });
        if (had.said !== field.said) other = true;
      }
    }
    for (const [key, field] of old.fields) if (!block.fields.has(key)) say(block, block.kind === "enum" ? `${T}: value “${key}” removed` : `${T}: column “${field.as}” removed`, field.line);
  }
  for (const [name, block] of was.tables) if (!now.tables.has(name)) say(block, `${tableName(block.table ?? name)}: ${block.kind === "enum" ? "allowed values" : "table"} removed`, block.line);
  return { lines: grouped(out), other };
}
// Many columns of one table at once are said as a number
const MANY = 3;
function grouped(lines) {
  const kindOf = (l) => { const m = /^(.+): (?:new column|column) “[^”]+”( removed)?$/.exec(l.name); return m && `${m[1]}: # ${m[2] ? "columns removed" : "new columns"}`; };
  const counts = new Map(), told = new Set();
  for (const l of lines) if (kindOf(l)) counts.set(kindOf(l), (counts.get(kindOf(l)) ?? 0) + 1);
  return lines.flatMap((l) => {
    const kind = kindOf(l);
    if (!(counts.get(kind) > MANY)) return [l];
    if (told.has(kind)) return [];
    told.add(kind);
    return [{ ...l, name: kind.replace("#", counts.get(kind)) }];
  });
}

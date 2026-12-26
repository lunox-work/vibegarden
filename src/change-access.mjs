// Who may read and write what, as Firebase's access rules say it: each thing
// one version lets somebody do and the other doesn't, in words. What a
// condition asks that has no words here is said to be a condition of its
// own, and never left out. Pure: two texts in, lines out.
// Spec: docs/specs/2026-12-23-backend-changes-design.md
import ts from "typescript";
import { parseCode } from "./parse-code.mjs";
import { squash } from "./util.mjs";

const MOST = 8, WAYS = { read: ["get", "list"], write: ["create", "update", "delete"] };
const bare = (node) => { while (node && ts.isParenthesizedExpression(node)) node = node.expression; return node; };
const words = (name) => name.replace(/([a-z\d])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").toLowerCase();
const without = (text) => text.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " ")).replace(/(^|[^:"'])\/\/[^\n]*/g, (c, a) => a + " ".repeat(c.length - a.length));

// { grants: [{ path, way, node, at }], functions } of a rules file, or null
function read(text) {
  const said = without(text), grants = [];
  let i = 0;
  const upTo = (end) => { let depth = 0, quote = null; const from = i; for (; i < said.length; i++) { const c = said[i]; if (quote) { if (c === quote) quote = null; continue; } if (c === "'" || c === '"') quote = c; else if (!depth && c === end) break; else if ("([{".includes(c)) depth++; else if (")]}".includes(c)) { if (!depth) break; depth--; } } return said.slice(from, i); };
  // A path in a condition is no code: get(/databases/$(database)/documents/users/$(uid)).
  const asCode = (of) => { const text = squash(of).replace(/([(,]\s*)((?:\/(?:[\w-]+|\$\((?:[^()]|\([^()]*\))*\)))+)/g, (_, a, path) => `${a}"${path.replace(/"/g, "'")}"`).replace(/\s+is\s+(\w+)/g, ' === "is:$1"'); return bare(parseCode(`(${text})`, false).statements[0]?.expression) ?? null; };
  (function block(path, functions) {
    // A function may be told of below where it is asked
    for (;;) {
      const at = /\s*(?:(match)\s+([^\s]+)\s*\{|(allow)\s+([\w,\s]+?)\s*(:\s*if\b|;|(?=\n))|(function)\s+(\w+)\s*\(([^)]*)\)\s*\{|(service)\s+[\w.]+\s*\{|(\}))/y;
      at.lastIndex = i;
      const m = at.exec(said);
      if (!m) { if (i >= said.length) return; i++; continue; }
      const from = i + m[0].search(/\S/);
      i = at.lastIndex;
      if (m[1]) block(`${path}${m[2]}`, Object.create(functions));
      else if (m[9]) block("", functions);
      else if (m[10]) return;
      else if (m[6]) { const body = upTo("}"); i++; const lets = [...body.matchAll(/\blet\s+(\w+)\s*=\s*([^;]+);/g)].map((l) => [l[1], asCode(l[2])]); functions[m[7]] = { params: m[8].split(",").map((p) => p.trim()).filter(Boolean), lets, node: asCode(/\breturn\b([\s\S]*?);?\s*$/.exec(body)?.[1] ?? "") }; }
      else { const cond = m[5]?.startsWith(":") ? upTo(";") : "true"; i++; for (const way of m[4].split(",").map((w) => w.trim())) for (const each of WAYS[way] ?? [way]) grants.push({ path, way: each, node: asCode(cond), functions, said: squash(cond), from, to: i }); }
    }
  })("", {});
  return grants;
}
// What a condition asks: each way it may hold, as the things asked together
const ME = /^request\.auth\.uid$/, SIGNED = /^request\.auth(?:\.uid)?$/;
function waysOf(node, functions, given = new Map(), depth = 0) {
  node = bare(node);
  const other = [[{ kind: "other" }]], textIn = (n) => { n = bare(n); if (!n) return ""; if (ts.isIdentifier(n) && given.has(n.text)) return given.get(n.text); if (ts.isPropertyAccessExpression(n)) return `${textIn(n.expression)}.${n.name.text}`; if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && functions[n.expression.text] && !n.arguments.length && depth < 6) return textIn(functions[n.expression.text].node); return squash(n.getText()); };
  if (!node || depth > 6) return other;
  if (node.kind === ts.SyntaxKind.TrueKeyword) return [[]];
  if (node.kind === ts.SyntaxKind.FalseKeyword) return [];
  if (ts.isBinaryExpression(node)) {
    const sign = node.operatorToken.getText();
    if (sign === "||") return [...waysOf(node.left, functions, given, depth), ...waysOf(node.right, functions, given, depth)].slice(0, 12);
    if (sign === "&&") { const [a, b] = [node.left, node.right].map((n) => waysOf(n, functions, given, depth)); return a.flatMap((x) => b.map((y) => [...x, ...y])).slice(0, 12); }
    const [a, b] = [textIn(node.left), textIn(node.right)], text = (t) => /^["']([^"']*)["']$/.exec(t)?.[1] ?? null;
    if (/^!==?$/.test(sign) && b === "null" && SIGNED.test(a)) return [[{ kind: "signed" }]];
    if (/^===?$/.test(sign)) {
      const mine = ME.test(a) ? b : ME.test(b) ? a : null;
      if (mine) return [[{ kind: "own" }]];
      const kind = text(b) ?? text(a), of = text(b) !== null ? a : b;
      if (kind?.startsWith("is:")) { const field = /^request\.resource\.data\.([\w.]+)$/.exec(of)?.[1]; return field ? [[{ kind: "checks", of: field }]] : other; }
      if (kind !== null && /(?:\.role|\.token\.\w*role)$/i.test(of)) return [[{ kind: "role", of: kind }]];
      if (/\.token\.(\w+)$/.test(a) && b === "true") return [[{ kind: "role", of: words(/\.(\w+)$/.exec(a)[1]).replace(/^is /, "") }]];
      const field = /^resource\.data\.(\w+)$/.exec(of)?.[1], value = kind ?? (/^(?:true|false|\d+)$/.test(b) ? b : null);
      if (field && value !== null) return [[{ kind: "where", of: `“${words(field)}” is ${kind !== null ? `“${value}”` : value === "true" ? "yes" : value === "false" ? "no" : value}` }]];
    }
    if (sign === "in" && bare(node.right) && ts.isArrayLiteralExpression(bare(node.right)) && /(?:\.role|\.token\.\w*role)$/i.test(a) && !/^request\.resource/.test(a)) { const all = bare(node.right).elements.map((e) => text(e.getText())); if (all.every(Boolean)) return all.map((of) => [{ kind: "role", of }]); }
    if (sign === "in" && ME.test(a) && /^resource\.data\.(\w+)/.test(b)) return [[{ kind: "listed", of: words(/^resource\.data\.(\w+)/.exec(b)[1]) }]];
    const sized = /^request\.resource\.data\.([\w.]+?)(?:\.size\(\))?$/.exec(a)?.[1];
    if (/^[<>]=?$/.test(sign) && sized) return [[{ kind: "checks", of: sized }]];
    return other;
  }
  if (ts.isCallExpression(node)) {
    const fn = ts.isIdentifier(node.expression) ? functions[node.expression.text] : null;
    if (fn) { const next = new Map(fn.params.map((p, i) => [p, textIn(node.arguments[i])])); for (const [name, of] of fn.lets) next.set(name, of ? waysText(of, next) : name); return waysOf(fn.node, functions, next, depth + 1); }
    if (/^request\.resource\.data\.keys\(\)\.has(?:All|Only)$/.test(squash(node.expression.getText())) && node.arguments[0]) return [[...node.arguments[0].getText().matchAll(/["']([^"']+)["']/g)].map((m) => ({ kind: /Only$/.test(node.expression.getText()) ? "takes" : "checks", of: m[1] }))];
    return other;
  }
  if (/\.token\.(\w*(?:admin|staff|owner|moderator)\w*)$/i.test(textIn(node))) return [[{ kind: "role", of: words(/\.(\w+)$/.exec(textIn(node))[1]).replace(/^is /, "") }]];
  return other;
}
const waysText = (node, given) => squash(node.getText()).replace(/\b\w+\b/g, (name) => given.get(name) ?? name);
const list = (all) => (all.length > 3 ? `${all.slice(0, 2).join(", ")} and ${all.length - 2} more` : all.join(", ").replace(/, ([^,]*)$/, " and $1"));
// In words: "anyone", "only their own, checking title and url". plain: without
// what is checked of what is saved
function whoIn(ways, plain = false) {
  if (!ways.length) return "nobody";
  // One that asks nothing lets in all that the others do
  if (ways.some((way) => !way.length)) return "anyone";
  const said = ways.map((way) => {
    const of = (kind) => [...new Set(way.filter((t) => t.kind === kind).map((t) => t.of))], roles = of("role"), own = way.some((t) => t.kind === "own"), listed = of("listed"), checks = of("checks").map((f) => `“${words(f)}”`), where = of("where");
    const who = roles.length ? `${own ? "their own, with" : "only"} the role ${roles.map((r) => `“${r}”`).join(" and ")}` : own ? "only their own" : listed.length ? `only those in its ${list(listed)}` : way.some((t) => t.kind === "signed") ? "anyone signed in" : way.some((t) => t.kind === "other") ? "only those a check of its own lets in" : "anyone", more = !plain && !who.includes("of its own") && way.some((t) => t.kind === "other");
    return { who, more: [...(where.length ? [`where ${list(where)}`] : []), ...(checks.length && !plain ? [`checking ${list(checks)}`] : []), ...(more ? ["if more holds"] : [])].join(", ") };
  });
  const all = [...new Set(said.map((s) => `${s.who}${s.more ? `, ${s.more}` : ""}`))], roles = said.map((s) => /^only the role (“[^”]+”)$/.exec(s.more ? "" : s.who)?.[1]);
  if (roles.every(Boolean)) return `only the role ${[...new Set(roles)].join(" or ")}`;
  const text = all.join(", or ").replace(/, or only /g, ", or ");
  return all.length > 3 || text.length > 110 ? null : text;
}
const placeOf = (path) => { const at = path.replace(/^\/databases\/\{\w+\}\/documents/, "").replace(/^\/b\/\{\w+\}\/o/, ""), names = at.split("/").filter((s) => s && !/^\{/.test(s)); return { at, name: names.length ? words(names.join(" of ").split(" of ").reverse().join(" of ")) : "everything", table: names.at(-1) ?? null }; };
// Each thing somebody may do now that they couldn't, or no longer, or null
// where a version can't be read. [{ name, before, after, table, a, b }]:
// a and b, where each version says it
export function accessLines(before, after) {
  const sides = [before, after].map((text) => (text === null ? null : read(text)));
  if (sides.some((side, i) => side && !side.length && /\ballow\b/.test(without([before, after][i])))) return null;
  // What a wider rule gives is given here too: match /{document=**}
  const wide = (rule, path) => { const m = /^(.*)\/\{\w+=\*\*\}$/.exec(rule); return !!m && path !== rule && path.startsWith(`${m[1]}/`); }, shape = (path) => path.replace(/\{\w+(=\*\*)?\}/g, "{$1}");
  const given = sides.map((side) => { const out = new Map(); for (const g of side ?? []) { const key = `${shape(g.path)} ${g.way}`; (out.get(key) ?? out.set(key, []).get(key)).push(g); } return out; });
  const told = new Map();
  for (const key of new Set([...given[0].keys(), ...given[1].keys()])) {
    const path = (given[1].get(key) ?? given[0].get(key))[0].path, way = key.split(" ").at(-1), [a, b] = sides.map((side) => (side ?? []).filter((g) => g.way === way && (shape(g.path) === shape(path) || wide(g.path, path)))), asked = (all) => [...new Set(all.map((g) => g.said))].sort().join("\n");
    const ways = [a, b].map((all) => all.flatMap((g) => waysOf(g.node, g.functions)));
    let [was, is] = ways.map((all) => whoIn(all));
    // The same people, held to more of what they save, or to less
    const [more, less, wider, tighter] = ["checks", "takes"].flatMap((kind) => { const [x, y] = ways.map((all) => new Set(all.flatMap((one) => one.filter((t) => t.kind === kind).map((t) => words(t.of))))); return kind === "takes" && !(x.size && y.size) ? [[], []] : [[...y].filter((f) => !x.has(f)), [...x].filter((f) => !y.has(f))]; }), people = ways.map((all) => whoIn(all, true));
    const checks = sides[0] && a.length && b.length && people[0] === people[1] && (more.length || less.length || wider.length || tighter.length) ? [...(more.length ? [`now also checks ${list(more.map((f) => `“${f}”`))}`] : []), ...(less.length ? [`no longer checks ${list(less.map((f) => `“${f}”`))}`] : []), ...(wider.filter((f) => !more.includes(f)).length ? [`now also takes ${list(wider.filter((f) => !more.includes(f)).map((f) => `“${f}”`))}`] : []), ...(tighter.length ? [`no longer takes ${list(tighter.map((f) => `“${f}”`))}`] : [])].join(", ") : null;
    if (checks) was = is = checks;
    if (sides[0] && was === is) { if (!checks && was !== null && !/if more holds|of its own/.test(was)) continue; if (asked(a) === asked(b)) continue; }
    const id = `${shape(path)}\n${was}\n${is}`, had = told.get(id);
    if (had) had.ways.push(way); else told.set(id, { path, ways: [way], was: sides[0] ? was : null, is: sides[1] ? is : null, a: a[0], b: b[0], checks, again: !!sides[0] && was === is });
  }
  const out = [];
  for (const { path, ways, was, is, a, b, checks, again } of told.values()) {
    const has = (all) => all.every((w) => ways.includes(w)), can = [...(has(WAYS.read) ? ["read"] : ways.includes("get") ? ["open one of"] : ways.includes("list") ? ["list"] : []), ...(has(WAYS.write) ? ["write"] : ways.filter((w) => WAYS.write.includes(w)).map((w) => ({ update: "change" })[w] ?? w))], { name, table } = placeOf(path);
    if (!can.length) continue;
    const who = `Who may ${can.join(", ").replace(/, ([^,]*)$/, " and $1")} ${name}`;
    if (checks) { out.push({ name: `To ${can.join(" or ")} ${name}: ${checks}`, before: null, after: null, table, a: a && [a.from, a.to], b: b && [b.from, b.to] }); continue; }
    out.push({ name: again || (sides[1] && is === null) ? `${who}: changed` : who, before: again || is === null && sides[1] ? null : was, after: again || is === null && sides[1] ? null : is, table, a: a && [a.from, a.to], b: b && [b.from, b.to] });
  }
  return out.length > MOST ? [...out.slice(0, MOST), { name: `Access rules: ${out.length - MOST} more changed`, before: null, after: null, table: null, a: out[MOST].a, b: out[MOST].b }] : out;
}

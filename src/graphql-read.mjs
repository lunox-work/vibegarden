// A GraphQL document read as far as Vibegarden needs it: which operations it
// holds and the fields each asks for, for the demo login's answers
// (src/demo/graphql.mjs), and whether a request saves, for the guard
// (src/guard.mjs): a query and a mutation go to the same address, so the
// address alone doesn't say.
const TOKEN = /"""[\s\S]*?"""|"(?:\\.|[^"\\\n])*"|\.\.\.|[A-Za-z_]\w*|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|[{}()[\]:=!|&$@]|#[^\n]*|[\s,\uFEFF]+|[\s\S]/g;
const NAME = /^[A-Za-z_]\w*$/;
// { operations: [{ type, name, fields }], fragments }, or null for text that
// is no GraphQL. A field is { name, as, args, fields }, a fragment's place
// { on, fields } or { spread }
export function readQuery(text) {
  const tokens = (text.match(TOKEN) ?? []).filter((t) => !/^(?:#|[\s,\uFEFF]+$)/.test(t));
  let at = 0;
  const wanted = (t) => { if (tokens[at++] !== t) throw new SyntaxError(t); };
  const name = () => { const t = tokens[at++]; if (!NAME.test(t ?? "")) throw new SyntaxError("a name"); return t; };
  // ( … ), whatever is in it, as text
  const skipped = (open, close) => {
    const from = at;
    for (let depth = 0; at < tokens.length;) { const t = tokens[at++]; if (t === open) depth++; else if (t === close && !--depth) return tokens.slice(from + 1, at - 1).join(" "); }
    throw new SyntaxError(close);
  };
  const directives = () => { while (tokens[at] === "@") { at++; name(); if (tokens[at] === "(") skipped("(", ")"); } };
  const fields = (depth = 0) => {
    const list = [];
    if (depth > 40) throw new SyntaxError("too deep");
    wanted("{");
    while (tokens[at] !== "}") {
      if (tokens[at] === "...") {
        at++;
        if (NAME.test(tokens[at] ?? "") && tokens[at] !== "on") { list.push({ spread: name() }); directives(); continue; }
        const on = tokens[at] === "on" ? (at++, name()) : null;
        directives();
        list.push({ on, fields: fields(depth + 1) });
        continue;
      }
      let as = name(), called = as;
      if (tokens[at] === ":") { at++; called = name(); }
      const args = tokens[at] === "(" ? skipped("(", ")") : "";
      directives();
      list.push({ name: called, as, args, fields: tokens[at] === "{" ? fields(depth + 1) : null });
    }
    at++;
    return list;
  };
  const operations = [], fragments = new Map();
  try {
    while (at < tokens.length) {
      if (tokens[at] === "{") { operations.push({ type: "query", name: null, fields: fields() }); continue; }
      const type = name();
      if (type === "fragment") { const called = name(); wanted("on"); const on = name(); directives(); fragments.set(called, { on, fields: fields() }); continue; }
      if (!["query", "mutation", "subscription"].includes(type)) return null;
      const called = NAME.test(tokens[at] ?? "") ? name() : null;
      if (tokens[at] === "(") skipped("(", ")");
      directives();
      operations.push({ type, name: called, fields: fields() });
    }
  } catch { return null; }
  return operations.length ? { operations, fragments } : null;
}

// Whether a request's body holds a GraphQL mutation, by itself or among
// others: as JSON, as the bare text (application/graphql), or in the form an
// upload is sent in. A document that holds several says which one is meant.
// One sent by its hash alone (a persisted query) doesn't say, and is no
// mutation here
const TEXT_IN = /"query"\s*:\s*("(?:\\.|[^"\\])*")/g;
export function savesInGraphql(body) {
  if (typeof body !== "string" || !body.includes("mutation")) return false;
  let sent = null;
  try { sent = [JSON.parse(body)].flat().filter((one) => typeof one?.query === "string"); } catch { /* not JSON */ }
  if (!sent) sent = [{ query: body }, ...[...body.matchAll(TEXT_IN)].flatMap(([, text]) => { try { return [{ query: JSON.parse(text) }]; } catch { return []; } })];
  return sent.some(({ query, operationName }) => {
    const read = readQuery(query);
    // Not one this reads, and it says it is one: it isn't let through
    if (!read) return /(?:^|[\s}])mutation\b[^{}]*\{/.test(query);
    const meant = operationName ? read.operations.filter((o) => o.name === operationName) : [];
    return (meant.length ? meant : read.operations).some((o) => o.type === "mutation");
  });
}

// ---------- A rule from the code, before and after -------------------------------------------------
// Each rule a change made another, in the way that suits it
// (docs/specs/2026-12-17-logic-before-after-design.md): a tag on its field or
// link in both pages where the host found that part for certain
// (src/change-pins.mjs), else two cards with its value; under each, the code
// that holds it in each version, open where its value reads better as code.
// No browser saw a rule, so a tag is a line of a terminal between four
// corners, never an outline, and says where it comes from. Beside them, what a change's migrations do
// (docs/specs/2026-12-18-sql-changes-design.md), read from the SQL and never
// seen by a browser either: their own group, "From the migrations", with no
// tags on the pages; a line with only one side has one card. Last, what else
// changed of the code behind the pages (src/change-backend.mjs): which part,
// opening on its code
const RULES_FROM = "Behind the scenes", RULE_LINES = 5, RULE_PINS_AT_ONCE = 3;
const SQL_FROM = "From the migrations";
const behindFrom = (n) => (n === 1 ? "Logic change" : "Logic changes");
// A group's heading over the pages, by the icon logic has everywhere
function rulesHead(words) {
  const head = el("h3");
  head.innerHTML = LOGIC;
  head.append(words);
  return head;
}
// With more lines than this their code is folded, so the lines are read first
const BEHIND_OPEN = 3;
const isBehindLine = (rule) => rule.kind === "backend";
// What the coding agent wrote of its change (src/change-notes.mjs): its word,
// never seen by a browser, so a group of its own that says whose it is, last
const NOTE_FROM = "From your agent’s note";
const isNoteLine = (rule) => rule.kind === "agent";
const isSqlLine = (rule) => String(rule.kind).startsWith("sql");

// on: the pages it is on, where nothing else says it
function ruleLine({ name, before, after, on = "" }) {
  const line = el("p", "rule-line", `${name}: `), was = el("span", "rule-was", before), now = el("b", null, after);
  line.append(was, " → ", now, on);
  return line;
}

// ---- Two cards ----
// An amount as the rule reader writes it ("10 MB", "1,000", "20%", "3
// days"), in its smallest unit, so two can be drawn to one scale
const RULE_BYTES = { byte: 1, bytes: 1, KB: 1024, MB: 1024 ** 2, GB: 1024 ** 3 };
function ruleAmount(text) {
  const found = /^(-?[\d,]*\.?\d+)\s*(%|[A-Za-z]+)?$/.exec(String(text).trim());
  if (!found) return null;
  const n = Number(found[1].replace(/,/g, "")), unit = found[2] ?? "";
  if (!Number.isFinite(n) || n < 0) return null;
  if (Object.hasOwn(RULE_BYTES, unit)) return { n: n * RULE_BYTES[unit], unit: "bytes" };
  return /^(?:|%|days?|hours?|minutes?)$/.test(unit) ? { n, unit: unit.replace(/s$/, "") } : null;
}
// "×10", "÷4": how many times the one is the other, where that says something
function ruleRatio(a, b) {
  if (!a.n || !b.n || a.n === b.n) return null;
  const r = b.n > a.n ? b.n / a.n : a.n / b.n, said = r >= 10 ? Math.round(r) : Math.round(r * 10) / 10;
  return said === 1 ? null : `${b.n > a.n ? "×" : "÷"}${said}`;
}
// Words, with those the other side hasn't marked
function ruleWords(text, other) {
  const theirs = new Set(String(other).split(/[\s,]+/).filter(Boolean)), out = el("span");
  for (const bit of String(text).split(/([\s,]+)/)) out.append(bit && !/^[\s,]+$/.test(bit) && !theirs.has(bit) ? el("mark", null, bit) : bit);
  return out;
}
const RULE_TOGGLE = new Set(["optional", "required"]);
function ruleCards(rule) {
  const box = el("div", "rule-cards"), sides = [rule.before, rule.after], amounts = sides.map(ruleAmount);
  const scaled = amounts.every(Boolean) && amounts[0].unit === amounts[1].unit && Math.max(amounts[0].n, amounts[1].n) > 0;
  const toggled = sides.every((v) => RULE_TOGGLE.has(v));
  const most = scaled ? Math.max(amounts[0].n, amounts[1].n) : 0;
  for (const [i, label] of ["Before", "After"].entries()) {
    const card = el("figure", "rule-card"), caption = el("figcaption", null, label), value = el("p", "rule-value");
    card.append(caption);
    if (toggled) {
      const on = sides[i] === "required", flip = el("span", "rule-switch");
      flip.dataset.on = String(on);
      value.append(flip, on ? "Required" : "Optional");
    } else if (scaled) value.append(sides[i]);
    else value.append(ruleWords(sides[i], sides[1 - i]));
    card.append(value);
    if (scaled) {
      const bar = el("span", "rule-bar"), fill = el("i");
      fill.style.width = `${Math.max(2, (amounts[i].n / most) * 100)}%`;
      bar.append(fill);
      card.append(bar);
      const ratio = i ? ruleRatio(...amounts) : null;
      if (ratio) caption.append(el("span", "rule-ratio", ratio));
    }
    box.append(card);
  }
  return box;
}

// ---- The code ----
function ruleCode(rule, open) {
  const fold = el("details", "rule-code");
  fold.open = open;
  const sql = isSqlLine(rule), sided = sql || isBehindLine(rule) || isNoteLine(rule);
  fold.append(el("summary", null, sql ? "The SQL" : "The code"));
  const pair = el("div", "rule-code-pair");
  for (const [label, at] of [["Before", rule.code?.before], ["After", rule.code?.after]]) {
    // A line with the sides it has: none before a new thing
    if (!at && (sided || rule.code?.before || rule.code?.after)) continue;
    const side = el("figure", "rule-code-side"), caption = el("figcaption", null, label);
    side.append(caption);
    if (!at) {
      side.append(el("p", "rule-code-none", "This version’s code couldn’t be read."));
      pair.append(side);
      continue;
    }
    const where = el("span", "rule-code-at", `${at.file}, line ${at.line}`);
    where.title = `${at.file}:${at.line}`;
    caption.append(where);
    // A row for each line, so a long one folds under itself with its number
    // beside its start. A line that is another whole is lit whole
    const pre = el("pre"), [from, to] = at.mark ?? [0, 0];
    let start = 0;
    for (const [n, text] of at.text.split("\n").entries()) {
      const number = el("span", "rule-code-n", String(at.line + n)), code = el("code"), a = Math.max(0, from - start), b = Math.min(text.length, to - start);
      number.setAttribute("aria-hidden", "true");
      if (b > a && text.slice(a, b).trim()) code.append(text.slice(0, a), el("mark", a === 0 && b === text.length ? "whole" : null, text.slice(a, b)), text.slice(b));
      else code.append(text);
      code.append("\n");
      pre.append(number, code);
      start += text.length + 1;
    }
    side.append(pre);
    pair.append(side);
  }
  fold.append(pair);
  // One run of lines is shown, the first: that there are more is said
  if (rule.places) fold.append(el("p", "rule-code-none", `${rule.places} more ${rule.places === 1 ? "place" : "places"} changed in this file.`));
  return fold;
}

// ---- What a change's migrations do ----
// "Projects: who can read: a → b", "…: b" with a card Now, "…: removed" with
// a card Before, or the name alone
function sqlLineOf(rule) {
  const { name, before, after } = rule;
  if (before !== null && after !== null) return ruleLine(rule);
  // What it means stands out from the name of the part it is of
  const means = rule.means && name.endsWith(rule.means) ? rule.means : "";
  const line = el("p", "rule-line", after !== null ? `${name}: ` : before !== null ? `${name}: removed` : name.slice(0, name.length - means.length));
  if (means) line.append(el("b", null, means));
  if (after !== null) line.append(el("b", null, after));
  if (rule.on) line.append(rule.on);
  return line;
}
function sqlCards(rule) {
  if (rule.plain === false || (rule.before === null && rule.after === null)) return null;
  if (rule.before !== null && rule.after !== null) return ruleCards(rule);
  const box = el("div", "rule-cards one"), card = el("figure", "rule-card");
  card.append(el("figcaption", null, rule.after !== null ? "Now" : "Before"), el("p", "rule-value", rule.after ?? rule.before));
  box.append(card);
  return box;
}
// open: whether its code is open where the line alone doesn't say what changed
function sqlItem(rule, open = true) {
  const item = el("div", "rule-item");
  item.append(sqlLineOf(rule));
  const cards = sqlCards(rule);
  if (cards) item.append(cards);
  if (rule.code) item.append(ruleCode(rule, open && rule.plain === false));
  return item;
}
// The statements not read, folded into one: each with its file and line
function sqlUnreadItem(list) {
  const item = el("div", "rule-item"), fold = el("details", "rule-code"), pair = el("div", "rule-code-pair");
  fold.append(el("summary", null, `${list.length} ${list.length === 1 ? "statement" : "statements"} not read`));
  for (const rule of list) pair.append(ruleCode({ kind: "sql", code: { after: rule.code?.after } }, true).querySelector(".rule-code-side"));
  for (const side of pair.querySelectorAll("figcaption")) side.firstChild.textContent = "SQL";
  fold.append(pair);
  item.append(fold);
  return item;
}
// Every item of a change's migrations: its lines, then one for those not
// read, then the sentence for a reader that isn't there
// itemOf: how one that was read is drawn
function sqlItems(lines, itemOf = (rule) => sqlItem(rule)) {
  const said = lines.filter((r) => r.kind === "sql"), unread = lines.filter((r) => r.kind === "sql-unread"), missing = lines.find((r) => r.kind === "sql-missing");
  return [
    ...said.map(itemOf),
    ...(unread.length ? [sqlUnreadItem(unread)] : []),
    ...(missing ? [el("p", "rule-line", missing.name)] : []),
  ];
}
// Past five, "3 more", never "1 more" where it would have fitted
function withMore(box, items, words) {
  const most = items.length > RULE_LINES + 1 ? RULE_LINES : items.length;
  box.append(...items.slice(0, most));
  if (most < items.length) {
    const more = el("button", "changed-more", `${items.length - most} ${words}`);
    more.type = "button";
    more.onclick = () => { more.replaceWith(...items.slice(most)); items[most].querySelector("button, summary")?.focus({ preventScroll: true }); };
    box.append(more);
  }
  return box;
}

// ---- Tags on the two pages ----
// windows: { before, after }, as drawSaid has them. A rule pinned on both
// gets four corners and a tag with its value on each; with more than a few,
// a rule's tags show only while its line is pointed at
function drawRulePins(rules, windows) {
  const pinned = rules.flatMap((rule, r) => (rule.pins ? [[rule, r]] : []));
  if (!pinned.length) return;
  for (const side of ["before", "after"]) {
    const page = windows[side]?.querySelector(".changed-surface");
    if (!page) continue;
    const width = parseFloat(page.style.width), height = parseFloat(page.style.height);
    const layer = el("div", `rule-pins${pinned.length <= RULE_PINS_AT_ONCE ? " few" : ""}`);
    layer.setAttribute("aria-hidden", "true");
    for (const [rule, r] of pinned) {
      const [x, y, w, h] = rule.pins[side], pin = el("span", `rule-pin${rule.pins.edge ? " edge" : ""}${y < 0.04 * height ? " low" : ""}`);
      for (const [k, v] of Object.entries({ "--l": x / width, "--t": y / height, "--r": 1 - (x + w) / width, "--b": 1 - (y + h) / height })) pin.style.setProperty(k, `${v * 100}%`);
      const tag = el("span", "rule-tag");
      tag.append(el("b", null, rule[side]), el("span", null, RULES_FROM.toLowerCase()));
      pin.append(tag);
      pin.dataset.rule = String(r);
      layer.append(pin);
    }
    windows[side].append(layer);
  }
}

// Those from the code, from the migrations, from the code behind, and from the agent
const ruleKinds = (all) => ({ rules: all.filter((rule) => !isSqlLine(rule) && !isBehindLine(rule) && !isNoteLine(rule)), lines: all.filter(isSqlLine), behind: all.filter(isBehindLine), noted: all.filter(isNoteLine) });

// ---- Over the two pages of one it is on ----
// frame: the open page, whose windows hold the tags
function rulesPanel(all, frame) {
  const out = document.createDocumentFragment(), { rules, lines, behind, noted } = ruleKinds(all);
  if (rules.length) out.append(codeRulesPanel(rules, frame));
  if (lines.length) {
    const box = el("section", "changed-group changed-rules");
    box.append(rulesHead(SQL_FROM));
    out.append(withMore(box, sqlItems(lines), "more"));
  }
  if (behind.length) {
    const box = el("section", "changed-group changed-rules");
    box.append(rulesHead(behindFrom(behind.length)));
    out.append(withMore(box, behind.map((rule) => sqlItem(rule, behind.length <= BEHIND_OPEN)), "more"));
  }
  if (noted.length) {
    const box = el("section", "changed-group changed-rules agent-note");
    box.append(el("h3", null, NOTE_FROM));
    out.append(withMore(box, noted.map((rule) => sqlItem(rule)), "more"));
  }
  return out;
}
// rules: those from the code alone, whose indexes are their tags'
function codeRulesPanel(rules, frame) {
  const box = el("section", "changed-group changed-rules");
  box.append(rulesHead(RULES_FROM));
  let lit = null, held = null;
  const buttons = [];
  const tags = (r) => frame?.querySelectorAll(`.rule-pin[data-rule="${r}"]`) ?? [];
  const light = (r) => {
    if (lit !== null) for (const tag of [buttons[lit], ...tags(lit)]) tag.classList.remove("lit");
    lit = r;
    if (r !== null) for (const tag of [buttons[r], ...tags(r)]) tag.classList.add("lit");
    frame?.classList.toggle("pinning", r !== null);
  };
  const items = rules.map((rule, r) => {
    const item = el("div", "rule-item");
    if (rule.pins && frame) {
      const button = buttons[r] = el("button", `changed-line rule-line${tags(r).length ? " placed" : ""}`), was = el("span", "rule-was", rule.before), now = el("b", null, rule.after);
      button.type = "button";
      button.append(`${rule.name}: `, was, " → ", now);
      button.setAttribute("aria-label", `${rule.name}: ${rule.before} → ${rule.after}, ${RULES_FROM.toLowerCase()}: show it on the pages`);
      button.onpointerenter = () => light(r);
      button.onpointerleave = () => light(held);
      button.onfocus = () => light(held = r);
      button.onblur = () => light(held = null);
      button.onclick = () => {
        light(held = r);
        const first = [...tags(r)].sort(higher)[0];
        if (first) bringIntoView(frame, first);
      };
      item.append(button);
    } else item.append(ruleLine(rule));
    if (!rule.pins && rule.plain !== false) item.append(ruleCards(rule));
    if (rule.code) item.append(ruleCode(rule, rule.plain === false));
    return item;
  });
  return withMore(box, items, "more rules");
}

// ---- In the card ----
// Its list of logic changes (changes.js): a line each, with the pages it is on
// where the change is on several, under where they were read. A line with code
// opens on it. null: none
// ", on Upload", ", on 12 pages"
function rulePages(c, rule) {
  const on = (rule.pages ?? []).filter((path) => touchedPages(c).includes(path));
  return on.length ? `, on ${on.length > 2 ? `${on.length} pages` : on.map((path) => pageForChange(path)?.label ?? path).join(" and ")}` : "";
}
function logicList(c) {
  const { rules, lines, behind, noted } = ruleKinds(changedRules(c)), several = touchedPages(c).length > 1;
  if (!rules.length && !lines.length && !behind.length && !noted.length) return null;
  const row = (line, rule) => {
    const item = el(rule.code ? "details" : "div", "rule-item logic-row");
    if (several) line.append(rulePages(c, rule));
    if (!rule.code) { item.append(line); return item; }
    const head = el("summary");
    head.append(line);
    // The code itself, without the fold it has over the pages
    item.append(head, ...[...ruleCode(rule, true).children].slice(1));
    return item;
  };
  const box = el("div", "change-logic");
  // A few of each, and the rest when asked for: a first commit has dozens
  const group = (words, items) => { const part = el("div"); part.append(el("p", "eyebrow change-eyebrow", words)); box.append(withMore(part, items, "more")); };
  const sqlRow = (rule) => row(sqlLineOf(rule), rule);
  if (rules.length) group(`Rules, ${RULES_FROM.toLowerCase()}`, rules.map((rule) => row(ruleLine(rule), rule)));
  if (lines.length) group(`Database, ${SQL_FROM.toLowerCase()}`, sqlItems(lines, sqlRow));
  if (behind.length) group(`${behindFrom(behind.length)}, ${RULES_FROM.toLowerCase()}`, behind.map(sqlRow));
  if (noted.length) group(NOTE_FROM, noted.map(sqlRow));
  return box;
}

// ---------- A rule from the code, before and after -------------------------------------------------
// Each rule a change made another, in the way that suits it
// (docs/specs/2026-12-17-logic-before-after-design.md): a tag on its field or
// link in both pages where the host found that part for certain
// (src/change-pins.mjs), and a row that says it. Its code is never shown: the
// garden is for people who don't read code, so the words have to say it.
// No browser saw a rule, so a tag is a line of a terminal between four
// corners, never an outline, and says where it comes from. Beside them, what a change's migrations do
// (docs/specs/2026-12-18-sql-changes-design.md), read from the SQL and never
// seen by a browser either: their own group, "From the migrations", with no
// tags on the pages. Last, what else
// changed of the code behind the pages (src/change-backend.mjs)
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
const isBehindLine = (rule) => rule.kind === "backend";
// What the coding agent wrote of its change (src/change-notes.mjs): its word,
// never seen by a browser, so a group of its own that says whose it is, last
const NOTE_FROM = "From your agent’s note";
const isNoteLine = (rule) => rule.kind === "agent";
const isSqlLine = (rule) => String(rule.kind).startsWith("sql");

// A line in its two parts: what changed, and what it does now. In the card it
// reads as one sentence; over the pages the parts stand side by side
// (.changed-rules), where the marks between them are for a screen reader alone.
// "Tasks: changed, now has …" is so of Tasks; a name with no such part is whole.
// means: the words that stand out; on: the pages it is on, where nothing else says it
// A value that is code (a pattern, plain: false) is never shown: only that it
// is new, changed or gone
function ruleInWords(rule) {
  const { name, before = null, after = null } = rule, none = (value) => value === null || value === "none";
  if (rule.plain !== false || (before === null && after === null)) return rule;
  return { ...rule, name: `${name}: ${none(before) ? "new" : none(after) ? "removed" : "changed"}`, before: null, after: null };
}
const RULE_PART = /^((?:“[^”]*”|[^“:]|:(?! ))+): ([^]+)$/, RULE_STATE = /^(changed|new|removed)(?:, ([^]+))?$/;
function ruleWritten(line, rule) {
  const { name, before = null, after = null, means = "", on = "" } = ruleInWords(rule);
  const valued = before !== null || after !== null, gone = valued ? null : /^([^:]+) (removed)$/.exec(name);
  const [, part, rest] = gone ?? RULE_PART.exec(name) ?? [null, name, ""];
  const [, state, does = ""] = (!valued && RULE_STATE.exec(rest)) || (after === null && before !== null && !rest && ["", "removed"]) || [null, "", rest];
  const head = el("span", "rule-part"), says = el("span", "rule-says"), mark = (text) => el("span", "rule-mark", text);
  head.append(el("span", "rule-name", part));
  if (state) {
    head.append(mark(gone ? " " : ": "));
    // "changed" goes without saying where what it does now is said
    if (state === "changed" && does) head.append(mark("changed, "));
    else says.append(el("span", "rule-state", state), ...(does ? [", "] : []));
  } else if (rest || valued) head.append(mark(": "));
  if (valued && rest) says.append(`${rest}: `);
  if (before !== null && after !== null) {
    says.append(el("span", "rule-was", before), " → ", el("b", null, after));
    const ratio = ruleRatio(before, after);
    if (ratio) says.lastChild.dataset.times = ratio;
  }
  else if (after !== null) says.append(el("b", null, after));
  else if (valued && rest) says.append("removed");
  else if (does && !valued) { const bold = means && does.endsWith(means) ? means : ""; says.append(does.slice(0, does.length - bold.length), ...(bold ? [el("b", null, bold)] : [])); }
  // Its own words begin as a sentence does; a value and an address stay as they are written
  says.classList.toggle("worded", /^[a-z]/.test(rest));
  const whole = !says.childNodes.length;
  if (on) (whole ? head : says).append(el("span", "rule-on", on));
  line.classList.toggle("whole", whole);
  line.append(head, ...(whole ? [] : [says]));
  return line;
}
const ruleLine = ({ name, before, after, plain, on }) => ruleWritten(el("p", "rule-line"), { name, before, after, plain, on });

// ---- Two amounts ----
// An amount as the rule reader writes it ("10 MB", "1,000", "20%", "3
// days"), in its smallest unit, so two can be held against each other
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
function ruleRatio(before, after) {
  const [a, b] = [before, after].map(ruleAmount);
  if (!a?.n || !b?.n || a.unit !== b.unit || a.n === b.n) return null;
  const r = b.n > a.n ? b.n / a.n : a.n / b.n, said = r >= 10 ? Math.round(r) : Math.round(r * 10) / 10;
  return said === 1 ? null : `${b.n > a.n ? "×" : "÷"}${said}`;
}
// ---- What a change's migrations do ----
// "Projects: who can read: a → b", "…: b", "…: removed", or the name alone
const sqlLineOf = (rule) => ruleWritten(el("p", "rule-line"), rule);
function sqlItem(rule) {
  const item = el("div", "rule-item");
  item.append(sqlLineOf(rule));
  // What is gone, where the line says only that it is
  if (rule.plain !== false && rule.before !== null && rule.after === null) item.append(el("p", "rule-before", `Before: ${rule.before}`));
  return item;
}
// The statements not read, counted in one line: a gap is never left out
function sqlUnreadItem(list) {
  const item = el("div", "rule-item");
  item.append(el("p", "rule-line whole", `${list.length} ${list.length === 1 ? "statement" : "statements"} not read`));
  return item;
}
// Every item of a change's migrations: its lines, then one for those not
// read, then the sentence for a reader that isn't there
// itemOf: how one that was read is drawn
function sqlItems(lines, itemOf = sqlItem) {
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
    more.onclick = () => {
      more.replaceWith(...items.slice(most));
      // The keyboard goes on from the first of them
      const first = items[most].querySelector("button") ?? items[most];
      if (first === items[most]) first.tabIndex = -1;
      first.focus({ preventScroll: true });
    };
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
      tag.append(...(rule.plain === false ? [] : [el("b", null, rule[side])]), el("span", null, RULES_FROM.toLowerCase()));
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
    out.append(withMore(box, behind.map(sqlItem), "more"));
  }
  if (noted.length) {
    const box = el("section", "changed-group changed-rules agent-note");
    box.append(el("h3", null, NOTE_FROM));
    out.append(withMore(box, noted.map(sqlItem), "more"));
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
      const button = buttons[r] = el("button", `changed-line rule-line${tags(r).length ? " placed" : ""}`);
      button.type = "button";
      ruleWritten(button, rule);
      button.setAttribute("aria-label", `${button.textContent}, ${RULES_FROM.toLowerCase()}: show it on the pages`);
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
    return item;
  });
  return withMore(box, items, "more rules");
}

// ---- In the card ----
// Its list of logic changes (changes.js): a line each, with the pages it is on
// where the change is on several, under where they were read.
// null: none
// ", on Upload", ", on 12 pages"
function rulePages(c, rule) {
  const on = (rule.pages ?? []).filter((path) => touchedPages(c).includes(path));
  return on.length ? `, on ${on.length > 2 ? `${on.length} pages` : on.map((path) => pageForChange(path)?.label ?? path).join(" and ")}` : "";
}
function logicList(c) {
  const { rules, lines, behind, noted } = ruleKinds(changedRules(c)), several = touchedPages(c).length > 1;
  if (!rules.length && !lines.length && !behind.length && !noted.length) return null;
  const row = (line, rule) => {
    const item = el("div", "rule-item");
    if (several) line.append(rulePages(c, rule));
    item.append(line);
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

// ---------- A rule from the code, before and after -------------------------------------------------
// Each rule a change made another, in the way that suits it
// (docs/specs/2026-12-17-logic-before-after-design.md): a tag on its field or
// link in both pages where the host found that part for certain
// (src/change-pins.mjs), else two cards with its value; under each, the code
// that holds it in each version, open where its value reads better as code.
// No browser saw a rule, so a tag is dashed, never an outline, and says
// where it comes from
const RULES_FROM = "From the code", RULE_LINES = 5, RULE_PINS_AT_ONCE = 3;

function ruleLine({ name, before, after }) {
  const line = el("p", "rule-line", `${name}: `), was = el("span", "rule-was", before), now = el("b", null, after);
  line.append(was, " → ", now);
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
  fold.append(el("summary", null, "The code"));
  const pair = el("div", "rule-code-pair");
  for (const [label, at] of [["Before", rule.code?.before], ["After", rule.code?.after]]) {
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
    const pre = el("pre"), lines = el("span", "rule-code-n"), code = el("code"), [from, to] = at.mark ?? [0, 0];
    lines.setAttribute("aria-hidden", "true");
    lines.textContent = at.text.split("\n").map((_, n) => at.line + n).join("\n");
    code.append(at.text.slice(0, from), el("mark", null, at.text.slice(from, to)), at.text.slice(to));
    pre.append(lines, code);
    side.append(pre);
    pair.append(side);
  }
  fold.append(pair);
  return fold;
}

// ---- Tags on the two pages ----
// windows: { before, after }, as drawSaid has them. A rule pinned on both
// gets a dashed ring and a tag with its value on each; with more than a few,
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

// ---- Over the two pages of one it is on ----
// frame: the open page, whose windows hold the tags
function rulesPanel(rules, frame) {
  const box = el("section", "changed-group changed-rules");
  box.append(el("h3", null, RULES_FROM));
  let lit = null, held = null;
  const tags = (r) => frame?.querySelectorAll(`.rule-pin[data-rule="${r}"]`) ?? [];
  const light = (r) => {
    if (lit !== null) for (const tag of tags(lit)) tag.classList.remove("lit");
    lit = r;
    if (r !== null) for (const tag of tags(r)) tag.classList.add("lit");
    frame?.classList.toggle("pinning", r !== null);
  };
  const items = rules.map((rule, r) => {
    const item = el("div", "rule-item");
    if (rule.pins && frame) {
      const button = el("button", "changed-line rule-line"), was = el("span", "rule-was", rule.before), now = el("b", null, rule.after);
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
  // Never "1 more rules" where it would have fitted
  const most = items.length > RULE_LINES + 1 ? RULE_LINES : items.length;
  box.append(...items.slice(0, most));
  if (most < items.length) {
    const more = el("button", "changed-more", `${items.length - most} more rules`);
    more.type = "button";
    more.onclick = () => { more.replaceWith(...items.slice(most)); items[most].querySelector("button, summary")?.focus({ preventScroll: true }); };
    box.append(more);
  }
  return box;
}

// ---- In the card ----
// The first at rest, all of them opened, with their pages, their cards and
// their code: the card has no pages to pin them on
function rulesInCard(c, open) {
  const rules = changedRules(c);
  if (!rules.length) return null;
  if (!open) {
    const line = ruleLine(rules[0]);
    line.classList.add("change-said");
    line.append(`, ${RULES_FROM.toLowerCase()}`, ...(rules.length > 1 ? [` and ${rules.length - 1} more`] : []));
    return line;
  }
  const box = el("div", "change-said-all");
  box.append(el("p", "eyebrow change-eyebrow", `Rules, ${RULES_FROM.toLowerCase()}`), ...rules.map((rule) => {
    const item = el("div", "rule-item"), line = ruleLine(rule), on = rule.pages.filter((path) => shownPages(c).includes(path));
    line.classList.add("change-said");
    if (on.length && shownPages(c).length > 1) line.append(`, on ${on.length > 2 ? `${on.length} pages` : on.map((path) => pageForChange(path)?.label ?? path).join(" and ")}`);
    item.append(line);
    if (rule.plain !== false) item.append(ruleCards(rule));
    if (rule.code) item.append(ruleCode(rule, rule.plain === false));
    return item;
  }));
  return box;
}

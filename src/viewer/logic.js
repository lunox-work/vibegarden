// Live Changes can open a named example without starting the picture browser.
const logicViews = new Map(), logicChoices = new Map();
const hasLogic = (change) => Boolean(LIVE?.logic && change.logic?.length);

function logicPanel(change) {
  const box = el("section", "logic-panel");
  const title = el("p", "eyebrow change-eyebrow", "Behaviour");
  const output = el("div", "logic-output");
  box.append(title);
  const choices = change.logic;
  const initial = choices.find((item) => item.id === changeLogic) ?? choices.find((item) => item.id === logicChoices.get(change.id)) ?? choices[0];
  const open = (scenario) => {
    logicChoices.set(change.id, scenario.id);
    const key = `${change.id}/${scenario.key}`;
    if (!logicViews.has(key)) logicViews.set(key, { change: change.id, scenario });
    const view = logicViews.get(key);
    view.target = output;
    output.dataset.logicKey = key;
    view.key = key;
    if (view.data || view.busy || view.problem) renderLogic(view);
    else logicRequest(view, "compare");
  };
  if (choices.length > 1) {
    const select = el("select", "logic-select");
    select.setAttribute("aria-label", "Choose a behaviour");
    for (const scenario of choices) {
      const option = el("option", null, scenario.title);
      option.value = scenario.id;
      select.append(option);
    }
    select.value = initial.id;
    select.onchange = () => open(choices.find((item) => item.id === select.value));
    box.append(select);
  } else box.append(el("h3", "logic-name", choices[0].title));
  box.append(output);
  open(initial);
  return box;
}

async function logicRequest(view, action, side = null, choose = null) {
  if (view.busy) return;
  let data;
  const example = choose ?? (action === "compare" ? null : view.data?.example.id);
  const query = new URLSearchParams({ action, change: view.change, scenario: view.scenario.id,
    ...(example ? { case: example } : {}), ...(side ? { side } : {}) });
  view.busy = action;
  view.problem = view.so = null;
  renderLogic(view);
  try {
    const answer = await askInParts(`${LIVE.logic.url}?${query}`, { "X-Vibegarden-Logic": LIVE.logic.token }, (part) => logicPart(view, action, part));
    data = answer.body;
    if (!answer.ok || data.reason) throw new Error(data.reason || "The comparison couldn't open. Try again.");
    if (action === "timeline") view.timeline = data;
    else if (action === "keep") {
      view.data.expected = data.expected;
      view.data.matches = data.matches;
    } else {
      if (view.data?.example.id !== data.example.id || action === "replay") view.timeline = null;
      if (action === "replay" && view.data?.examples.length > 1) {
        data.examples = view.data.examples.map((item) => item.id === data.example.id ? data.examples[0] : item);
        data.counts = { changed: 0, same: 0, unavailable: 0 };
        for (const item of data.examples) data.counts[item.state]++;
      }
      view.data = data;
    }
  } catch {
    view.problem = data?.reason || "The comparison couldn't open. Try again.";
    // Half an answer isn't one
    if (view.checking?.size) view.timeline = view.checking = null;
    if (view.data?.done) view.data = null;
  } finally {
    view.busy = view.so = null;
    renderLogic(view);
  }
}
// What is known so far: the history's rows as they are checked, and the
// first example that no other can take the place of
function logicPart(view, action, part) {
  // A whole history asked for again stays until it is
  if (action === "timeline") { if (!view.timeline || view.checking?.size) { view.timeline = part; renderLogic(view); } return; }
  view.so = `${part.done} of ${part.total}`;
  if (part.example && !view.data) { view.data = part; renderLogic(view); return; }
  if (part.example && action === "compare" && view.data?.example.id === part.example.id) { view.data = part; renderLogic(view); return; }
  const so = view.target.dataset.logicKey === view.key && view.target.querySelector(".logic-so");
  if (so) so.textContent = view.so;
}

function logicButton(view, action, text, side = null) {
  const button = el("button", "history-button logic-button", text);
  button.type = "button";
  button.dataset.logicAction = side ? `${action}-${side}` : action;
  button.setAttribute("aria-disabled", String(Boolean(view.busy)));
  button.onclick = () => logicRequest(view, action, side);
  return button;
}

function logicValue(value, observation) {
  if (!value || value.missing) return "No value returned";
  const raw = value.value;
  const label = observation?.labels && (raw === null || typeof raw !== "object") && Object.hasOwn(observation.labels, String(raw))
    ? observation.labels[String(raw)] : null;
  return label ?? (typeof raw === "string" ? (raw || "Empty text") : JSON.stringify(raw));
}

// One side's outcome as a frame, like a page's: its response status on it,
// the values that differ from the other side large, the rest quiet under
// them (docs/specs/2026-12-17-logic-before-after-design.md). status: the
// status differs, or there is nothing else to show. indices: the values to
// show large; quiet: the rest
function logicSide(outcome, name, observe, { status, indices, quiet = [] }) {
  const side = el("figure", "logic-side"), caption = el("figcaption", "logic-side-name", name);
  side.append(caption);
  if (outcome.state !== "ready") { side.append(el("p", "logic-small", outcome.reason)); return side; }
  const chip = el("span", "logic-status", `Status ${outcome.status}`);
  chip.dataset.band = String(outcome.status).slice(0, 1);
  if (status) chip.dataset.changed = "";
  caption.append(chip);
  const values = (list, cls) => {
    if (!list.length) return;
    const box = el("dl", cls);
    for (const i of list) box.append(el("dt", null, observe[i].title), el("dd", null, logicValue(outcome.values[i], observe[i])));
    side.append(box);
  };
  values(indices, "logic-values");
  values(quiet, "logic-values logic-quiet");
  return side;
}

function logicStatus(data) {
  if (data.state === "changed") return "Behaviour changed";
  if (data.state === "unavailable") return "Comparison incomplete";
  if (data.counts.changed || data.counts.unavailable || data.done) return "This example matched";
  return `Same across ${data.counts.same} ${data.counts.same === 1 ? "example" : "examples"}`;
}

function logicTimeline(data, view) {
  const box = el("section", "logic-timeline"), rows = el("ol", "logic-timeline-rows");
  box.append(el("h4", "logic-side-name", "When it changed"));
  const transitions = data.rows.filter((row) => row.transition).length;
  const ranges = data.rows.filter((row) => row.range).length;
  const checked = data.rows.filter((row) => row.outcome).length;
  const unavailable = data.rows.some((row) => row.outcome && row.outcome.state !== "ready");
  const count = `${data.rows.length} ${data.rows.length === 1 ? "revision" : "revisions"} checked`;
  const found = transitions ? `${plural(transitions, "change")} located` : ranges ? `${plural(ranges, "change")} located to a range` : "No change located";
  if (checked < data.rows.length) box.append(el("p", "logic-small", `${checked} of ${data.rows.length} revisions checked`));
  else box.append(el("p", "logic-small", `${count} · ${found}${unavailable ? " · Some outcomes unavailable" : ""}`));
  if (data.older) box.append(el("p", "logic-small", "Earlier revisions are outside this range."));
  if (data.endsAtBase) box.append(el("p", "logic-small", "This history ends at the prompt’s base commit."));
  const statusVaries = new Set(data.rows.filter((row) => row.outcome?.state === "ready").map((row) => row.outcome.status)).size > 1;
  for (const row of data.rows) {
    const line = el("li", "logic-timeline-row");
    line.dataset.outcome = row.outcome?.state ?? "waiting";
    // One that has come in since the last drawing
    if (view.checking?.has(row.rev) && row.outcome) line.classList.add("logic-in");
    if (row.transition) line.dataset.transition = "";
    const revision = el("span", "logic-revision", row.rev.slice(0, 7));
    revision.title = row.date;
    let title = el("span", "logic-revision-title", row.title);
    if (row.transition && row.id && row.id !== view.change && listedChanges().some((change) => change.id === row.id)) {
      title = el("button", "logic-revision-title logic-jump", row.title);
      title.type = "button";
      title.onclick = () => openChange(row.id, true);
    }
    line.append(revision, title);
    const observe = data.example.observe;
    const outcome = !row.outcome ? "\u00a0" : row.outcome.state !== "ready" ? row.outcome.reason :
      [...(statusVaries || !observe.length ? [`Status ${row.outcome.status}`] : []), ...observe.map((o, i) => `${o.title} ${logicValue(row.outcome.values[i], o)}`)].join(" · ");
    const change = row.transition ? "Changed here" : row.range ? `Changed between ${row.range.from.slice(0, 7)} and ${row.range.to.slice(0, 7)}` : null;
    line.append(el("span", "logic-small logic-timeline-outcome", [change, outcome].filter(Boolean).join(" · ")));
    rows.append(line);
  }
  view.checking = new Set(data.rows.filter((row) => !row.outcome).map((row) => row.rev));
  box.append(rows);
  return box;
}

function renderLogic(view) {
  const box = view.target;
  if (box.dataset.logicKey !== view.key) return;
  const focused = box.contains(document.activeElement) ? document.activeElement.dataset.logicAction : null;
  const choosing = box.querySelector(".logic-choose")?.open ?? false;
  const exploring = box.querySelector(".logic-other")?.open ?? false;
  const { data } = view;
  box.replaceChildren();
  if (data) {
    const observe = data.example.observe;
    const changed = data.state === "changed";
    const status = !observe.length || data.before.status !== data.after.status;
    const differs = (i) => JSON.stringify(data.before.values[i]) !== JSON.stringify(data.after.values[i]);
    const indices = observe.map((_, i) => i).filter((i) => !changed || differs(i)), quiet = changed ? observe.map((_, i) => i).filter((i) => !differs(i)) : [];
    const heading = el("p", "logic-verdict", logicStatus(data)), pair = el("div", "logic-pair");
    heading.dataset.verdict = data.state;
    if (view.shown !== data.example.id) for (const part of [heading, pair]) part.classList.add("logic-in");
    view.shown = data.example.id;
    const example = el("p", "logic-example", data.example.title);
    example.tabIndex = -1;
    pair.append(logicSide(data.before, "Before", observe, { status, indices, quiet }), logicSide(data.after, "After", observe, { status, indices, quiet }));
    box.append(heading, example, pair);
    const { same, unavailable, changed: count } = data.counts;
    if (same + unavailable + count > 1 && (count || unavailable)) {
      box.append(el("p", "logic-small", `${count} changed · ${same} matched${unavailable ? ` · ${unavailable} unavailable` : ""}`));
    }
    const actions = el("div", "logic-actions");
    actions.append(logicButton(view, "replay", "Replay example"), logicButton(view, "timeline", "Find when this changed"));
    if (changed) {
      const choose = el("details", "logic-choose");
      const control = el("summary", "history-button logic-button", "Keep this outcome");
      control.dataset.logicAction = "choose";
      const options = el("div", "logic-keep-options");
      choose.open = choosing;
      options.append(logicButton(view, "keep", "Keep before", "before"), logicButton(view, "keep", "Keep after", "after"));
      choose.append(control, options);
      actions.append(choose);
    }
    box.append(actions);
    if (data.expected) {
      const expected = logicSide(data.expected, "Kept outcome", observe, { status: true, indices: observe.map((_, i) => i) });
      const kept = el("details", "logic-kept");
      const summary = data.matches === true ? "After matches the kept outcome" : data.matches === false ? "After differs from the kept outcome" : "Outcome kept";
      kept.append(el("summary", null, summary), expected);
      box.append(kept);
    }
    if (data.examples.length > 1) {
      const cases = el("details", "logic-other");
      const list = el("ul", "logic-example-list");
      cases.open = exploring;
      for (const item of data.examples.filter((item) => item.state && item.id !== data.example.id)) {
        const row = el("li");
        const state = { changed: "Changed", same: "Matched", unavailable: "Unavailable" }[item.state];
        const button = logicButton(view, "compare", `${item.title} · ${state}`);
        button.dataset.logicAction = `example-${item.id}`;
        button.onclick = () => logicRequest(view, "compare", null, item.id);
        row.append(button);
        list.append(row);
      }
      cases.append(el("summary", null, "Other examples"), list);
      box.append(cases);
    }
    if (view.timeline) box.append(logicTimeline(view.timeline, view));
  } else if (!view.busy) box.append(logicButton(view, "compare", "Compare behaviour"));
  const note = view.busy === "timeline" ? "Checking earlier revisions…" : view.busy === "keep" ? "Keeping this outcome…" : view.busy ? "Comparing the same examples…" : view.problem;
  if (note) {
    const live = el("p", "logic-small logic-progress", note), so = el("span", "logic-so", view.so ?? "");
    live.setAttribute("role", "status");
    // Seen as it counts, and not read out at each step
    so.setAttribute("aria-hidden", "true");
    live.append(" ", so);
    box.append(live);
  }
  if (focused) {
    const target = box.querySelector(`[data-logic-action="${focused}"]`) ?? box.querySelector(".logic-example");
    target?.focus({ preventScroll: true });
  }
}

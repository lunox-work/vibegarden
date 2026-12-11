// ---------- Details ------------------------------------------------------------------------------
// Plain words first: what it is, whether it works, and why not. Tests are
// named by what they check, in a sentence (testName in core.js). Detail
// for a coding agent (kind, source, raw error, ids, where it is in the code,
// what changed) sits on the Agent tab, in words a person reads too
// The behavior open in Details, if any: it has no replay of its own, so the
// main view stays where it was. Behaviours are opened from the end-on view
// and from search; Details has no list of them
let behaviorOpen = null;
const SOURCE_TEXT = { generated: "Written by your agent", user: "Written by you", rubric: "Suggested", repo: "Written in your code" };
// A behavior's result, in the three words: shown by a test that works,
// one that is broken, or by no test that ran
const BEHAVIOR_RESULT = { proven: "passed", failed: "failed", untested: "missing" };
const behaviorText = (b) => RESULT_TEXT[BEHAVIOR_RESULT[b.status]];
const SEEN_TEXT = (b) => (b.unseen ? "You won’t see this happen" : "You’ll see this on screen");

// A row in a list: a leaf glyph, the test in a sentence, a line under it,
// the result
function row(id, glyph, title, sub, status, text) {
  const b = el("button", "sc-row");
  b.type = "button";
  b.dataset.id = id;
  b.append(el("i", "g " + glyph), el("span", null, title));
  if (sub) b.append(el("small", null, sub));
  b.append(el("em", "status " + status, text));
  b.onclick = () => choose(id);
  return b;
}
// Under a pending test's title: never written, or written and not run
const WHY_PENDING = { missing: "Not written yet", "not-run": "Didn’t run" };
const testRow = (l) => row(l.id, l.status, testName(l), WHY_PENDING[l.status], l.status, RESULT_TEXT[l.status]);
// Below the heading, Details is tabs: a page's Tests, a test's Steps, a
// behaviour's Tests that show it, and Agent last on each. Each kind of view
// remembers the tab picked. Agent stays picked only while the same page is
// open
const tabWanted = {};
let tabPage = null;
// tabs: [{ key, title, count, fill(panel) }]
function detailTabs(wrap, view, tabs) {
  const page = selectedPage();
  if (page !== tabPage) { tabPage = page; for (const v in tabWanted) if (tabWanted[v] === "agent") delete tabWanted[v]; }
  const bar = el("div", "tabs");
  bar.setAttribute("role", "tablist");
  bar.setAttribute("aria-label", "Details");
  const buttons = [], panels = [];
  const pick = (key, focus) => {
    tabs.forEach(({ key: k }, i) => {
      const on = k === key;
      buttons[i].setAttribute("aria-selected", String(on));
      buttons[i].tabIndex = on ? 0 : -1;
      panels[i].hidden = !on;
      if (on && focus) buttons[i].focus();
    });
  };
  tabs.forEach(({ key, title, count, fill }, i) => {
    const tab = el("button", "tab");
    tab.type = "button";
    tab.id = `tab-${key}`;
    tab.dataset.tab = key;
    tab.setAttribute("role", "tab");
    tab.setAttribute("aria-controls", `tabpanel-${key}`);
    tab.append(el("span", null, title));
    if (count != null) tab.append(el("span", "tab-count", String(count)));
    tab.onclick = () => { tabWanted[view] = key; pick(key); };
    tab.addEventListener("keydown", (e) => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (!step) return;
      e.preventDefault();
      e.stopPropagation();
      const next = tabs[(i + step + tabs.length) % tabs.length].key;
      tabWanted[view] = next;
      pick(next, true);
    });
    bar.append(tab);
    buttons.push(tab);
    // Marked by data-tab, not a class: "steps" is already the replay's timeline
    const panel = el("div", "tabpanel");
    panel.id = `tabpanel-${key}`;
    panel.dataset.tab = key;
    panel.setAttribute("role", "tabpanel");
    panel.setAttribute("aria-labelledby", tab.id);
    fill(panel);
    panels.push(panel);
  });
  wrap.append(bar, ...panels);
  const wanted = tabWanted[view];
  pick(tabs.some((t) => t.key === wanted) ? wanted : tabs[0].key);
}
// A tab holding a list of rows, or a line saying there are none
const rowsTab = (key, title, items, rowOf, none) => ({
  key, title, count: items.length,
  fill(panel) {
    if (!items.length) { panel.append(el("p", "empty", none)); return; }
    const box = el("div", "sc-list");
    for (const x of items) box.append(rowOf(x));
    panel.append(box);
  },
});

// ---------- The Agent tab ------------------------------------------------------------------------
// What a coding agent needs to fix or add to this, said so a person can
// follow it too: a few facts, where it is in the code as cards, and what
// changed as a timeline with links. Its panel keeps the class "agent":
// tester words (kinds, raw errors, file:line) are allowed only inside it
const PAGE_TYPE_TEXT = { static: "A page that shows information", form: "A form people fill in", list: "A list of things", detail: "One thing, opened from a list" };
// What each kind of test tries, as the agent's suite names it
const KIND_PLAIN = { happy: "The main thing works", empty: "Nothing to show yet", boundary: "Very long or large content", invalid: "Wrong input", failure: "Something fails to load or save", access: "Who is allowed in", recovery: "Getting back on track after a problem" };
const kindPlain = (n) => (!n.kind ? null : n.kind === "custom" ? n.customLabel ?? "Your own check" : KIND_PLAIN[n.kind] ?? kindText(n));
const AGENT_LEAD = { page: "What your coding agent needs to work on this page.", test: "What your coding agent needs to fix or extend this test.", behavior: "What your coding agent needs to check this behaviour." };

// facts: [[label, value, mono?]]; places: evidence; timeline: events
const agentTab = (view, { facts = [], places = [], timeline = [] }) => ({
  key: "agent", title: "Agent",
  fill(box) {
    box.classList.add("agent");
    box.append(el("p", "agent-lead", AGENT_LEAD[view]));
    const dl = el("dl", "facts");
    for (const [k, v, mono] of facts) if (v) dl.append(el("dt", null, k), el("dd", mono ? "mono" : null, v));
    if (dl.childElementCount) box.append(dl);
    if (places.length) {
      box.append(el("h4", "agent-h", "Where it is in the code"));
      const list = el("div", "places");
      for (const ev of places) list.append(placeCard(ev));
      box.append(list);
    }
    if (timeline.length) {
      box.append(el("h4", "agent-h", "What changed"));
      box.append(timelineList(timeline));
    }
  },
});

const ICON = {
  file: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 1.8h5.2L12.6 5v9.2H4z"/><path d="M9 1.8V5.2h3.6"/></svg>',
  browser: '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="1.8" y="2.6" width="12.4" height="10.8" rx="1.6"/><path d="M1.8 5.6h12.4"/></svg>',
};
const iconEl = (name) => { const i = el("span", "place-icon"); i.innerHTML = ICON[name]; return i; };
function linkEl(text, href) {
  const a = el("a", "place-link", text);
  a.href = href;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  return a;
}
// One place: a file as its name, the folder under it and the line, with a
// button that copies "folder/file.tsx:12" for the agent; a page the
// browser opened as its address, with links to open it and to its picture
function placeCard(ev) {
  const card = el("div", "place");
  if (ev.kind === "browser") {
    card.append(iconEl("browser"));
    const body = el("div", "place-body");
    body.append(el("strong", null, "Opened in the browser"));
    let addr = ev.url ?? ev.summary ?? "";
    try { const u = new URL(ev.url); addr = u.host + u.pathname; } catch {}
    body.append(el("small", null, addr));
    const links = el("div", "place-links");
    if (/^https?:\/\//.test(ev.url ?? "")) links.append(linkEl("Open the page", ev.url));
    if (ev.screenshot) links.append(linkEl("See the picture", ev.screenshot));
    if (links.childElementCount) body.append(links);
    card.append(body);
    return card;
  }
  if (!ev.file) { card.append(iconEl("file"), el("div", "place-body", ev.summary ?? "")); return card; }
  const parts = ev.file.split("/"), name = parts.pop(), dir = parts.join("/");
  card.append(iconEl("file"));
  const body = el("div", "place-body");
  const top = el("div", "place-top");
  top.append(el("strong", null, name));
  if (ev.line) top.append(el("span", "place-line", `line ${ev.line}`));
  body.append(top);
  if (dir) body.append(el("small", null, dir + "/"));
  card.append(body, copyButton(() => (ev.line ? `${ev.file}:${ev.line}` : ev.file), "place-copy", "Copy"));
  return card;
}

// What changed, newest first: each event a dot on a line, when it was,
// what happened, and links (a commit, a test, an older recording)
// event: { when, at?, title, sub?, quote?, tone?, links?: [{ text, href } | { text, onclick }] }
function timelineList(events) {
  const ol = el("ol", "tl");
  for (const e of events) {
    const li = el("li", "tl-item" + (e.tone ? " " + e.tone : ""));
    li.append(el("i", "tl-dot"));
    const when = el("span", "tl-when");
    if (e.at) { const text = el("span", "ago", e.when); text.dataset.at = e.at; when.append(text); } else when.textContent = e.when;
    li.append(when, el("strong", "tl-title", e.title));
    if (e.quote) li.append(el("q", "tl-quote", e.quote));
    if (e.sub) li.append(el("p", "tl-sub", e.sub));
    if (e.links?.length) {
      const links = el("div", "tl-links");
      for (const l of e.links) {
        if (l.href) links.append(linkEl(l.text, l.href));
        else { const b = el("button", "tl-link", l.text); b.type = "button"; b.onclick = l.onclick; links.append(b); }
      }
      li.append(links);
    }
    ol.append(li);
  }
  return ol;
}
// The page's code change, as a timeline event
function codeChangeEvent(page) {
  const c = lastChangeOf(page);
  if (!c) return null;
  const more = c.files > 1 ? ` and ${c.files - 1} more ${c.files === 2 ? "file" : "files"}` : "";
  return {
    when: changedText(c), at: c.at, title: c.uncommitted ? "Code changed, not committed yet" : ["Code changed", changeWho(c)].filter(Boolean).join(" "),
    quote: c.subject ?? null, sub: `${c.file}${more}${c.commit ? ` · commit ${c.commit}` : ""}`, tone: "code",
    links: c.url ? [{ text: "See the commit", href: c.url }] : [],
  };
}
// This run, as a timeline event, dated when the garden was made
function runEvent(title, sub, tone) {
  const n = graph.run?.n, at = graph.generatedAt && !Number.isNaN(Date.parse(graph.generatedAt)) ? graph.generatedAt : null;
  return { when: [n ? `Run ${n}` : "This run", at ? new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : null].filter(Boolean).join(" · "), sortAt: at, title, sub, tone };
}
// The change to the code behind the page (behind.js), as a timeline event
function behindChangeEvent(page) {
  const c = behindOf(page);
  if (!c) return null;
  const more = c.files > 1 ? ` and ${c.files - 1} more ${c.files === 2 ? "file" : "files"}` : "";
  return {
    when: changedText(c), at: c.at, title: c.uncommitted ? "Code behind it changed, not committed yet" : ["Code behind it changed", changeWho(c)].filter(Boolean).join(" "),
    quote: c.subject ?? null, sub: [behindUses(c), `${c.file}${more}${c.commit ? ` · commit ${c.commit}` : ""}`].filter(Boolean).join(" "), tone: "code",
    links: c.url ? [{ text: "See the commit", href: c.url }] : [],
  };
}
// Newest first: each code change goes before the run when it is newer, or
// when the run has no date, and after it otherwise
function byTime(events) {
  const list = events.filter(Boolean), code = list.filter((e) => e.tone === "code").sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  if (!code.length) return list;
  const rest = list.filter((e) => e.tone !== "code"), run = rest.find((e) => e.sortAt);
  if (!run) return [...code, ...rest];
  const newer = code.filter((e) => Date.parse(e.at) >= Date.parse(run.sortAt)), older = code.filter((e) => !newer.includes(e));
  return [...newer, ...rest, ...older];
}

const CHANGE_EVENT = { broke: "It broke in this run", fixed: "It was fixed in this run", "check-changed": "What it checks changed", edited: "Its steps were edited" };
const TONE = { passed: "works", failed: "broken", "not-run": "pending", missing: "pending" };
const WAS = { passed: "it worked", failed: "it was broken", "not-run": "it didn’t run", missing: "it wasn’t written yet" };
function testTimeline(node) {
  const page = pageOfNode(node), events = [];
  const now = node.status === "failed" ? publicFailure(node.broken) : node.reason;
  events.push(runEvent(RESULT_TEXT[node.status], node.flaky ? "Failed once, then passed." : now, TONE[node.status]));
  if (shownChange(node)) {
    const before = node.change.before;
    events.push({ when: node.change.run ? `Run ${node.change.run}` : "This run", title: CHANGE_EVENT[node.change.kind] ?? CHANGE_TEXT[node.change.kind], sub: before?.n ? `Compared with run ${before.n}, when ${WAS[before.status] ?? "it didn’t run"}.` : null, tone: node.change.kind === "broke" ? "broken" : node.change.kind === "fixed" ? "works" : null });
  }
  const worked = node.change?.worked ?? node.worked;
  if (lastWorkedButton(node) && worked) events.push({ when: worked.n ? `Run ${worked.n}` : "Earlier", title: "It last worked", tone: "works", links: [{ text: "Play that recording", onclick: () => openReplayVersion(worked) }] });
  if (node.lastRun?.n && node.status === "not-run") events.push({ when: `Run ${node.lastRun.n}`, title: { passed: "It worked", failed: "It was broken" }[node.lastRun.status] ?? "Last tested", tone: TONE[node.lastRun.status] });
  events.push(codeChangeEvent(page), behindChangeEvent(page));
  return byTime(events);
}
function pageTimeline(node, info) {
  const leaves = info?.leaves ?? [];
  const run = runEvent(PAGE_SENTENCE[node.status] ?? node.status, leaves.length ? countText(leaves) : "No tests here yet.", node.status === "observed" ? null : "pending");
  const changed = leaves.filter(shownChange).map((l) => ({
    when: l.change.run ? `Run ${l.change.run}` : "This run", title: `${CHANGE_TEXT[l.change.kind]}: ${testName(l)}`,
    tone: l.change.kind === "broke" ? "broken" : l.change.kind === "fixed" ? "works" : null, links: [{ text: "Open this test", onclick: () => choose(l.id) }],
  }));
  return byTime([run, ...changed, codeChangeEvent(node), behindChangeEvent(node)]);
}

// Up to the page a test or behaviour sits on: the replay jumps back to that
// page's own step
function upTo(wrap, page, text = page.label) {
  const b = el("button", "up");
  b.type = "button";
  b.title = `Back to ${page.label}`;
  b.append(el("span", "chev", "‹"), el("span", null, text));
  b.onclick = () => { tabWanted.page = "tests"; openPage(page.id); };
  wrap.append(b);
}
const head = (wrap, title, status, text) => {
  wrap.append(el("h2", null, title));
  if (text) { const meta = el("div", "meta"); meta.append(el("span", "status " + status, text)); wrap.append(meta); }
};

// What a page's status says, in plain words. An opened page says nothing
// at rest, since that is the normal case
const PAGE_SENTENCE = { observed: "Opened in the browser", "source-only": "Found in the code, never opened", blocked: "Couldn’t get in" };

// What to do about anything pending, in one line under why it is pending:
// a command to run, or what to ask the agent for. Null when nothing is
const signinName = (r) => (r.kind === "context" ? String(r.user ?? "member").toLowerCase() : r.name);
function nextStep(node) {
  const r = graph.roles.find((x) => x.name === node.role) ?? { name: node.role };
  if (node.type === "page") {
    if (node.status === "source-only") return r.status === "source-only" ? "Start your app, then run vibegarden test to open it." : "Nothing the browser clicked led here. Ask your agent for a test that opens it.";
    if (node.status !== "blocked") return null;
    if (r.status === "blocked") return NOT_RUN_NEXT.session(signinName(r));
    if (r.name === "guest") return graph.roles.some((x) => x.name !== "guest" && x.status === "observed") ? "Visitors are sent to sign in here. Choose a signed-in user under Who to see it." : NOT_RUN_NEXT.session("member");
    // A signed-in journey sent to sign in: the page needs another account,
    // or the saved sign-in has run out
    if (node.reason === "Sign-in gate") return `Ask your agent which account can open it, or sign in again with vibegarden signin ${signinName(r)}.`;
    return `Ask your agent why ${r.label ?? roleLabel(r)} can't open ${node.path}.`;
  }
  if (node.status === "missing") return MISSING_NEXT;
  if (node.status !== "not-run") return null;
  return node.notRun === "session" ? NOT_RUN_NEXT.session(signinName(r)) : NOT_RUN_NEXT[node.notRun]?.() ?? null;
}
function nextLine(node, cls = "next") {
  const text = nextStep(node);
  if (!text) return null;
  const p = el("p", cls);
  p.append(el("strong", null, "Next: "), text);
  return p;
}

function renderTest(wrap, node, step) {
  upTo(wrap, pageOfNode(node));
  head(wrap, testName(node), node.status, RESULT_TEXT[node.status]);
  const reason = node.status === "failed" ? publicFailure(node.broken) : node.reason;
  if (node.flaky) wrap.append(el("p", "reason", "Failed once, then passed."));
  if (reason) wrap.append(el("p", "reason " + node.status, node.broken?.step ? `Stopped at step ${node.broken.step}: ${reason}` : reason));
  const next = nextLine(node);
  if (next) wrap.append(next);
  const meta = wrap.querySelector(".meta");
  const change = changeWord(node);
  if (change) meta.append(change);
  if (node.status === "not-run" && node.lastRun?.n) {
    const said = { passed: "It worked.", failed: "It was broken." }[node.lastRun.status];
    wrap.append(el("p", "reason", `Last tested in run ${node.lastRun.n}.${said ? " " + said : ""}`));
  }
  const history = lastWorkedButton(node);
  if (history) wrap.append(history);
  const ask = agentButton(node);
  const copy = canCopyTest(node) ? copyButton(() => promptFor(node)) : null;
  if (!ask && copy) wrap.append(copy);
  if (ask) {
    const actions = el("div", "detail-actions");
    actions.append(ask);
    if (copy) actions.append(copy);
    wrap.append(actions);
  }
  const steps = {
    key: "steps", title: "Steps", count: node.steps.length,
    fill(panel) {
      if (node.steps.length) {
        const ol = el("ol", "plan");
        node.steps.forEach((st, j) => {
          const li = el("li", node.broken?.step === j + 1 ? "broke" : null, st.text);
          if (step?.j === j) li.setAttribute("aria-current", "step");
          ol.append(li);
        });
        panel.append(ol);
      } else if (node.source === "repo") {
        const at = node.evidence?.[0];
        panel.append(el("p", "empty", at ? `Its steps are in your code: ${at.file}, line ${at.line}.` : "Its steps are in your code."));
      } else panel.append(el("p", "empty", "No steps yet."));
      if (node.expect.length) panel.append(el("h3", "sub", "What we checked"), checksList(node, step?.check));
    },
  };
  const page = pageOfNode(node);
  const missing = node.status === "missing";
  detailTabs(wrap, "test", [steps, agentTab("test", {
    facts: [
      ["Its name", missing ? null : node.fullTitle ?? node.label], ["What it tries", kindPlain(node)], ["Written by", SOURCE_TEXT[node.source] ?? node.source],
      ["Changes saved data", missing || node.source === "repo" ? null : node.writes ? "Yes" : "No"],
      ["Why it’s suggested", missing ? ruleOf(node) : null], ["How to add it", missing ? settleOf(node) : null],
      ["Error message", node.broken?.raw ?? (publicFailure(node.broken) !== node.broken?.saw ? node.broken?.saw : null), true], ["Recording problem", node.clipError, true],
      ["On page", `${page.label} · ${node.path}`], ["Test id", node.test, true],
    ],
    places: node.evidence ?? [], timeline: testTimeline(node),
  })]);
}

// During clip playback, move the current-step marker without replacing
// Details or its links while someone is using them.
function markDetailStep(step) {
  if (behaviorOpen) return;
  for (const [selector, current] of [[".plan", step.j], [".checks", step.check]]) {
    const list = $("detail").querySelector(selector);
    if (!list) continue;
    [...list.children].forEach((li, i) => {
      if (i === current) li.setAttribute("aria-current", "step");
      else li.removeAttribute("aria-current");
    });
  }
}

function renderPage(wrap, node, step) {
  const pending = node.status !== "observed";
  head(wrap, node.label, pending ? "missing" : "observed", pending ? "Pending" : null);
  wrap.append(el("p", "reason", PAGE_SENTENCE[node.status] ?? node.status));
  const next = nextLine(node);
  if (next) wrap.append(next);
  const when = whenBlock(node);
  if (when) wrap.append(when);
  wrap.append(trafficPage(node));
  const ask = agentButton(node);
  if (ask) {
    const actions = el("div", "detail-actions");
    actions.append(ask);
    wrap.append(actions);
  }
  const info = model.info.get(node.id), leaves = info?.leaves ?? [];
  const tests = rowsTab("tests", "Tests", leaves, testRow, "No tests are needed here.");
  // A page that needs tests and has none asks for its first few
  if (!leaves.length && node.required?.length) tests.fill = (panel) => panel.append(noTestsCard(node));
  const skipped = Object.entries(node.waived ?? {}).map(([k, why]) => `${KIND_PLAIN[k] ?? k}: ${why}`).join("; ");
  detailTabs(wrap, "page", [
    tests,
    agentTab("page", {
      facts: [
        ["Kind of page", PAGE_TYPE_TEXT[node.pageType] ?? node.pageType], ["Tests it needs", node.required?.map((k) => KIND_PLAIN[k] ?? k).join(" · ")],
        ["Left out on purpose", skipped], ["Address", node.path, true], ["How we got here", step.action + (step.from ? ` on ${step.from.label}` : "")],
        ["Note", node.reason], ["Seen", node.evidence?.find((e) => e.summary)?.summary],
      ],
      places: node.evidence ?? [], timeline: pageTimeline(node, info),
    }),
  ]);
}

// In place of an empty Tests list: a short note and the words that ask an
// agent for a few basic tests, sent for review in a live garden with agent
// actions and copied everywhere
function noTestsCard(page) {
  const card = el("div", "no-tests");
  card.append(el("p", "no-tests-title", "No tests on this page yet"), el("p", "no-tests-line", "Ask your agent for a few basic ones, and this branch grows its first leaves."));
  const actions = el("div", "detail-actions");
  const ask = agentButton(page, "Ask an agent for tests", noTestsRequest(page));
  if (ask) actions.append(ask);
  actions.append(copyButton(() => noTestsPrompt(promptCtx, page)));
  card.append(actions);
  return card;
}

// A behavior, opened from the end-on view or search: what sets it off,
// whether you would see it, and the tests that show it
function renderBehavior(wrap, b) {
  const page = pageOfNode(b), status = BEHAVIOR_RESULT[b.status];
  upTo(wrap, page, `Behaviour on ${page.label}`);
  head(wrap, b.title, status, behaviorText(b));
  wrap.append(el("p", "reason", `${SEEN_TEXT(b)}. It happens when: ${b.trigger[0].toLowerCase()}${b.trigger.slice(1)}.`));
  const linked = b.tests.map((id) => model.byId.get(id)).filter(Boolean);
  if (linked.length && b.status === "untested") wrap.append(el("p", "empty", "None of the tests that show it ran."));
  if (b.status !== "proven") wrap.append(copyButton(() => promptFor(b)));
  detailTabs(wrap, "behavior", [
    rowsTab("shown-by", "Tests that show it", linked, testRow, "No test shows this yet."),
    agentTab("behavior", { facts: [["Behaviour id", b.behavior, true], ["Written by", SOURCE_TEXT[b.source] ?? b.source]], places: b.evidence ?? [] }),
  ]);
}

function renderDetail() {
  renderDetailBody();
  syncXs();
}
function renderDetailBody() {
  const d = $("detail");
  d.textContent = "";
  const wrap = el("div", "detail-body" + (canMorph ? "" : " fade-in"));
  if (behaviorOpen && model.byId.has(behaviorOpen)) {
    renderBehavior(wrap, model.byId.get(behaviorOpen));
    d.append(wrap);
    return;
  }
  const step = replay?.steps[replay.i];
  if (!step) { d.append(el("p", "empty", model?.empty ? "This journey has no pages yet." : "Pick a leaf or a page to watch it.")); return; }
  if (step.node.type === "test") renderTest(wrap, step.node, step); else renderPage(wrap, step.node, step);
  d.append(wrap);
}
// Opening a behavior: its page opens if it is not already, then Details
// shows the behavior while the main view stays where it was
function showBehavior(id) {
  const page = pageOfNode(model.byId.get(id));
  // On a zoomed-in section the tree stays; elsewhere the page's replay opens
  if (mode === "tree" && focused) { if (focused !== page.id) focusSection(page.id); }
  else if (mode !== "replay" || selectedPage() !== page) go(page.id);
  behaviorOpen = id;
  renderDetail();
  if (!isOpen("detailPanel")) openDetails();
}

// ---------- Details ------------------------------------------------------------------------------
// Plain words first: what the page is, whether the browser opened it, when
// its code last changed. Detail for a coding agent (its address, where it
// is in the code, what changed) sits under that, in words a person reads too

// ---------- For the agent ------------------------------------------------------------------------
// What a coding agent needs to work on this page, said so a person can
// follow it too: a few facts, where it is in the code as cards, and what
// changed as a timeline with links. Its box keeps the class "agent":
// tester words (file:line, commits) are allowed only inside it
const AGENT_LEAD = "What your coding agent needs to work on this page.";

// facts: [[label, value, mono?]]; places: evidence; timeline: events
function agentBox({ facts = [], places = [], timeline = [] }) {
  const box = el("div", "agent");
  box.append(el("p", "agent-lead", AGENT_LEAD));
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
  return box;
}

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
// Newest first
const pageTimeline = (node) => [codeChangeEvent(node), behindChangeEvent(node)].filter(Boolean).sort((a, b) => Date.parse(b.at) - Date.parse(a.at));

const head = (wrap, title, status, text) => {
  wrap.append(el("h2", null, title));
  if (text) { const meta = el("div", "meta"); meta.append(el("span", "status " + status, text)); wrap.append(meta); }
};

// What a page's status says, in plain words. An opened page says nothing
// at rest, since that is the normal case
const PAGE_SENTENCE = { observed: "Opened in the browser", "source-only": "Found in the code, never opened", blocked: "Couldn’t get in" };

// What to do about a pending page, in one line under why it is pending: a
// command to run, or what to ask the agent for. Null when nothing is. The
// garden pictures Visitor pages, and a signed-in journey's once its sign-in
// is saved (src/pictures.mjs); a page with a :part in its address is opened
// at the first address a pictured page links to
const signinName = (r) => (r.kind === "context" ? String(r.user ?? "member").toLowerCase() : r.name);
// In a live garden the sign-in is a button beside the line (mend.js), so
// the line names no command
const SIGNIN_NEXT = (name) => (LIVE?.mend ? "Sign in once: the garden then pictures this journey's pages." : `Sign in once with vibegarden signin ${name}: the garden then pictures this journey's pages.`);
function nextStep(node) {
  const r = graph.roles.find((x) => x.name === node.role) ?? { name: node.role };
  // A journey that needs a sign-in: every pending page of it waits for that
  if (node.status !== "observed" && needsSignin(r)) return SIGNIN_NEXT(signinName(r));
  if (node.status !== "observed" && r.signin === "demo") return node.path.includes(":") && !node.reason ? "No page the demo login opened links here yet." : `Sign in as ${journeyUser(r)} to see it: the demo login couldn’t open it.`;
  // Sent to another page: Note, below, says where
  if (node.status === "blocked" && node.reason && node.reason !== "Sign-in gate") return null;
  if (node.status === "source-only") {
    // The picture was tried and failed: Note, below, says why
    if (node.reason) return null;
    if (r.name !== "guest") return SIGNIN_NEXT(signinName(r));
    if (node.path.includes(":")) return "No pictured page links here yet. Ask your agent for a page that does.";
    return "Start your dev server and open /vibegarden: the garden opens this page and takes its picture.";
  }
  if (node.status !== "blocked") return null;
  if (r.name === "guest") return graph.roles.length > 1 ? "Visitors are sent to sign in here. Switch to a signed-in journey to see it." : SIGNIN_NEXT("member");
  // A signed-in journey sent to sign in: the page needs another account,
  // or the saved sign-in has run out
  return LIVE?.mend ? "Ask your agent which account can open it, or sign in again." : `Ask your agent which account can open it, or sign in again with vibegarden signin ${signinName(r)}.`;
}
function nextLine(node, cls = "next") {
  const text = nextStep(node);
  if (!text) return null;
  const p = el("p", cls);
  p.append(el("strong", null, "Next: "), text);
  return p;
}

// The Note as a line over a page's buttons, for a page that went elsewhere
function noteLine(node) {
  if (!node.reason) return null;
  const p = el("p", "mend-lead");
  p.append(el("strong", null, "Note: "), node.reason);
  return p;
}
function mendBlock(lead, mend) {
  const box = el("div", "mend-block");
  if (lead) box.append(lead);
  box.append(mend);
  return box;
}

// How a person gets to a pictured page: from the page that links to it,
// where a visit starts, or only by its address (src/pictures.mjs, reach)
function reachedText(node) {
  if (!pictured(node)) return null;
  if (!node.reach) return "Only by its address: no page links here";
  if (!node.reach.from) return "Where a visit starts";
  const from = graph.nodes.find((n) => n.id === node.reach.from);
  return from ? `From ${from.label}` : null;
}

function renderPage(wrap, node) {
  const pending = node.status !== "observed";
  head(wrap, node.label, pending ? "missing" : "observed", pending ? "Pending" : null);
  wrap.append(el("p", "reason", PAGE_SENTENCE[node.status] ?? node.status));
  // Seen with a demo login (tape.js), said for what it is
  if (sketchOf(node) || demoShot(node)) wrap.append(el("p", "reason sketch-line", DEMO_WORDS.line));
  // What mends it, or signs in for it (mend.js), in one block with the line
  // that says why: Next, or the Note when Next has nothing to add
  const next = nextLine(node), mend = mendActions(node);
  if (mend) wrap.append(mendBlock(next ?? noteLine(node), mend));
  else if (next) wrap.append(next);
  const when = whenBlock(node);
  if (when) wrap.append(when);
  wrap.append(trafficPage(node));
  const ask = agentButton(node);
  if (ask) {
    const actions = el("div", "detail-actions");
    actions.append(ask);
    wrap.append(actions);
  }
  wrap.append(agentBox({
    facts: [["Address", node.path, true], ["Reached", reachedText(node)], ["Note", node.reason], ["Seen", node.evidence?.find((e) => e.summary)?.summary]],
    places: node.evidence ?? [], timeline: pageTimeline(node),
  }));
}

// A new snapshot of the open page redraws it in place, without the fade a
// newly opened page gets
function renderDetail({ fade = true } = {}) {
  const d = $("detail");
  d.textContent = "";
  const step = replay?.steps[replay.i];
  if (!step) { d.append(el("p", "empty", model?.empty ? "This journey has no pages yet." : "Pick a page to open it.")); return; }
  const wrap = el("div", "detail-body" + (canMorph || !fade ? "" : " fade-in"));
  renderPage(wrap, step.node);
  d.append(wrap);
}

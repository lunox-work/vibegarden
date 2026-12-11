// The live garden gives the selected page or leaf to the dev host. The
// browser reviews the host's exact prompt before sending a request.
const agentProviders = { claude: "Claude Code", lovable: "Lovable", replit: "Replit", bolt: "Bolt" };
const agentJobs = new Map();
const agentJobKey = (node) => `vibegarden:agent:${node}`;
function lastAgentJob(node) {
  try { return agentJobs.get(node) ?? sessionStorage.getItem(agentJobKey(node)); }
  catch { return agentJobs.get(node); }
}
function rememberAgentJob(node, id) {
  if (id) agentJobs.set(node, id);
  else agentJobs.delete(node);
  try {
    if (id) sessionStorage.setItem(agentJobKey(node), id);
    else sessionStorage.removeItem(agentJobKey(node));
  } catch {}
}

async function agentCall(action, args = {}) {
  const { url, token } = LIVE.agents;
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Vibegarden-Token": token },
    body: JSON.stringify({ action, ...args }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "Vibegarden couldn't reach the agent.");
  return result;
}

// `request` fills in What should change?, for a button that asks for one thing
function agentButton(node, label = "Ask an agent", request) {
  if (!LIVE?.agents) return null;
  const button = el("button", "copy ask-agent", label);
  button.type = "button";
  button.onclick = () => openAgent(node, button, request);
  return button;
}

function agentLink(label) {
  const link = el("a", "copy", label);
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.hidden = true;
  return link;
}

// `node` is a page or test, or { notes, label, path } from the notes strip
function openAgent(node, from, request) {
  const forNotes = Array.isArray(node.notes), jobKey = forNotes ? "notes" : node.id;
  const dialog = el("dialog", "agent-dialog");
  const title = el("h2", null, "Ask an agent");
  title.id = "agent-dialog-title";
  dialog.setAttribute("aria-labelledby", title.id);
  const heading = el("header", "agent-dialog-head");
  const close = el("button", "copy", "Close");
  close.type = "button";
  close.onclick = () => dialog.close();
  heading.append(title, close);

  const subject = el("p", "agent-subject", `${node.label} · ${node.path}`);
  const form = el("form", "agent-form");
  const provider = el("select");
  for (const [key, name] of Object.entries(agentProviders)) {
    const option = el("option", null, name);
    option.value = key;
    provider.append(option);
  }
  const target = el("input");
  target.type = "text";
  target.maxLength = 500;
  target.spellcheck = false;
  const desired = el("textarea");
  desired.rows = request ? 6 : 3;
  desired.maxLength = 4000;
  desired.required = !forNotes;
  if (request) desired.value = request;
  else if (node.status === "failed") desired.value = "Fix the app so this test passes.";
  const field = (label, control) => {
    const wrap = el("label", "agent-field");
    wrap.append(el("span", null, label), control);
    return wrap;
  };
  const targetField = field("Project URL or ID", target);
  const commands = el("div", "agent-controls");
  const review = el("button", "copy", "Review request");
  review.type = "submit";
  const send = el("button", "copy ask-agent", "Send request");
  send.type = "button";
  send.hidden = true;
  const connect = el("button", "copy", "Connect account");
  connect.type = "button";
  connect.hidden = true;
  const authLink = agentLink("Open sign-in");
  const editor = agentLink("Open project");
  commands.append(review, send, connect, authLink, editor);
  form.append(field("Agent", provider), targetField, ...(forNotes ? [] : [field("What should change?", desired)]), commands);

  const status = el("p", "agent-status");
  status.setAttribute("role", "status");
  const preview = el("textarea", "agent-prompt");
  preview.readOnly = true;
  preview.rows = 7;
  preview.setAttribute("aria-label", "Request for the agent");
  preview.hidden = true;
  const output = el("pre", "agent-output");
  output.hidden = true;
  const diff = el("details", "agent-diff");
  const changes = el("pre", "agent-output");
  diff.append(el("summary", null, "View changes"), changes);
  diff.hidden = true;
  const verifyButton = el("button", "copy", "Run this test");
  verifyButton.type = "button";
  verifyButton.hidden = true;
  const again = el("button", "copy", "New request");
  again.type = "button";
  again.hidden = true;
  dialog.append(heading, subject, form, status, preview, output, diff, verifyButton, again);

  let draft = null, jobId = lastAgentJob(jobKey), polling = null, authPolling = null, authAttempts = 0;
  const usesAccount = () => provider.value === "lovable" || provider.value === "replit";
  const setStatus = (message) => { status.textContent = message; };
  function configure() {
    draft = null;
    targetField.hidden = provider.value === "claude";
    target.required = !targetField.hidden;
    target.placeholder = provider.value === "bolt" ? "https://bolt.new/~/…" : `${agentProviders[provider.value]} editor URL or project ID`;
    connect.hidden = !usesAccount();
    authLink.hidden = editor.hidden = preview.hidden = send.hidden = true;
    clearInterval(authPolling);
  }
  provider.onchange = () => { target.value = ""; setStatus(""); configure(); };
  desired.oninput = target.oninput = () => {
    draft = null;
    preview.hidden = send.hidden = editor.hidden = true;
  };

  async function connectAccount() {
    const selected = provider.value;
    const result = await agentCall("connect", { provider: selected });
    if (!dialog.open || selected !== provider.value) return false;
    authLink.hidden = !result.url;
    if (result.url) authLink.href = result.url;
    if (result.connected) {
      clearInterval(authPolling);
      setStatus(`${agentProviders[selected]} connected.`);
    }
    return !!result.connected;
  }
  connect.onclick = async () => {
    connect.disabled = true;
    try {
      if (await connectAccount() || !dialog.open || authLink.hidden) return;
      setStatus("Finish signing in, then return here.");
      authLink.focus();
    } catch (error) { setStatus(error.message); }
    finally { connect.disabled = false; }
  };
  authLink.onclick = () => {
    authAttempts = 0;
    clearInterval(authPolling);
    authPolling = setInterval(async () => {
      if (++authAttempts > 120) { clearInterval(authPolling); return; }
      try { await connectAccount(); } catch { clearInterval(authPolling); }
    }, 2000);
  };

  form.onsubmit = async (event) => {
    event.preventDefault();
    const selected = provider.value, project = target.value, request = desired.value;
    review.disabled = true;
    try {
      const result = await agentCall("prepare", forNotes ? { notes: node.notes, provider: selected, target: project } : { node: node.id, provider: selected, target: project, request });
      if (!dialog.open || selected !== provider.value || project !== target.value || request !== desired.value) return;
      draft = result;
      preview.value = result.prompt;
      preview.hidden = send.hidden = false;
      send.textContent = selected === "bolt" ? "Copy request" : `Send to ${agentProviders[selected]}`;
      if (selected === "bolt") {
        editor.href = result.target;
        editor.hidden = false;
      }
      const confirmation = result.target ? `Review the request for ${result.target}.` : "Review the request before sending.";
      setStatus(selected === "bolt" ? "Copy the request and open the project in Bolt."
        : result.canVerify ? `${confirmation} Vibegarden will rerun this test after the edit.` : confirmation);
    } catch (error) { setStatus(error.message); }
    finally { review.disabled = false; }
  };

  function report(job) {
    if (!dialog.open) return;
    const running = job.status === "running";
    form.hidden = preview.hidden = true;
    output.textContent = job.summary || job.progress || "";
    output.hidden = !output.textContent;
    diff.hidden = !job.diff;
    changes.textContent = job.diff || "";
    if (job.editor && !dialog.querySelector(".agent-result-link")) {
      const project = agentLink("Open project");
      project.href = job.editor;
      project.classList.add("agent-result-link");
      project.hidden = false;
      dialog.insertBefore(project, verifyButton);
    }
    const check = job.verification;
    const states = { running: "Agent is working…", finished: "Agent finished.", failed: "Agent couldn't finish.", submitted: "Request sent. Follow the update in the project." };
    const results = { running: "Running this test…", passed: "The test works.", failed: "The test is still broken.", "not-run": "The test didn’t run." };
    setStatus(check ? [results[check.status], check.reason].filter(Boolean).join(" ") : states[job.status]);
    verifyButton.hidden = !job.canVerify || job.status !== "finished";
    verifyButton.disabled = check?.status === "running";
    again.hidden = running || check?.status === "running";
    if (!running && check?.status !== "running") clearInterval(polling);
  }

  async function refresh() {
    try { report(await agentCall("status", { id: jobId })); }
    catch (error) {
      clearInterval(polling);
      if (!dialog.open) return;
      rememberAgentJob(jobKey, null);
      jobId = null;
      form.hidden = false;
      setStatus(error.message);
    }
  }

  function follow() {
    clearInterval(polling);
    polling = setInterval(refresh, 1000);
    void refresh();
  }

  send.onclick = async () => {
    if (!draft) return;
    if (provider.value === "bolt") {
      try { await navigator.clipboard.writeText(preview.value); setStatus("Request copied."); }
      catch { preview.focus(); preview.select(); setStatus("Copy the selected request."); }
      return;
    }
    send.disabled = true;
    try {
      const result = await agentCall("start", { id: draft.id });
      jobId = result.id;
      rememberAgentJob(jobKey, jobId);
      follow();
    } catch (error) { setStatus(error.message); }
    finally { send.disabled = false; }
  };
  again.onclick = () => {
    clearInterval(polling);
    rememberAgentJob(jobKey, null);
    jobId = null;
    form.hidden = false;
    output.hidden = diff.hidden = verifyButton.hidden = again.hidden = true;
    dialog.querySelector(".agent-result-link")?.remove();
    setStatus("");
    configure();
    desired.focus();
  };
  verifyButton.onclick = async () => {
    verifyButton.disabled = true;
    setStatus("Running this test…");
    try { report(await agentCall("verify", { id: jobId })); }
    catch (error) { setStatus(error.message); verifyButton.disabled = false; }
  };

  dialog.addEventListener("close", () => {
    clearInterval(polling);
    clearInterval(authPolling);
    dialog.remove();
    from.focus();
  });
  document.body.append(dialog);
  configure();
  dialog.showModal();
  if (jobId) follow();
  else if (forNotes || request) provider.focus();
  else desired.focus();
}

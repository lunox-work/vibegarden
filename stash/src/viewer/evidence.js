// ---------- Evidence: a change's before and after, opened by its address ------------------------
// `vibegarden before` and `after` write one file (the manifest with each
// media file's bytes inside). A live garden opened at /vibegarden/change/<id>
// fetches it from the host and reads it in this browser; nobody picks or
// drops a file. Only names the manifest lists, with a safe name and bytes
// inside, become object URLs. Evidence lives beside the graph, so a live
// snapshot keeps it, and opening again replaces it and frees the old URLs
const EVIDENCE_VERSION = 1;
const SAFE_FILE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,200}\.(?:png|webm|vtt)$/;
const MEDIA_TYPE = { png: "image/png", webm: "video/webm", vtt: "text/vtt" };
// Beyond this a browser tab struggles to hold the file as text and decode
// it. Measured 9 Dec 2026: a Pricing pair 498 KB, a full run's 87
// page pictures 4.9 MB (about 57 KB a picture), so 30 times the largest
const EVIDENCE_MAX_BYTES = 150e6;
const fromBase64 = (data) => {
  if (typeof data !== "string") throw new TypeError("not base64");
  if (Uint8Array.fromBase64) return Uint8Array.fromBase64(data);
  const bin = atob(data), bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
};
const SIDE_TEXT = { before: "Before", after: "After" };
let evidence = null; // { changes: [entry], urls: [string] }
// Which recording a test with evidence opens on: before, after, both (Side
// by side) or current
let pairSide = "before";

const evidenceNodeId = (m) => `test:${m.role}:${m.test?.id}`;
const evidenceFor = (node) => node?.type === "test" ? evidence?.changes.findLast((c) => c.nodeId === node.id) ?? null : null;

// A change's one file → evidence, or the sentences saying why not
async function readEvidence(list) {
  const problems = [], urls = [], changes = [];
  const read = [];
  for (const file of list) {
    if (file.size > EVIDENCE_MAX_BYTES) { problems.push(`${file.name} is too large to open here.`); continue; }
    let m;
    try { m = JSON.parse(await file.text()); } catch { problems.push(`${file.name} isn't a change Vibegarden can read.`); continue; }
    if (m?.vibegarden !== "evidence") { problems.push(`${file.name} isn't a change Vibegarden can read.`); continue; }
    if (m.version !== EVIDENCE_VERSION) { problems.push(`${file.name} is a version ${m.version} change; this Vibegarden reads version ${EVIDENCE_VERSION}. Update Vibegarden to open it.`); continue; }
    if (m.kind !== "change") { problems.push(`${file.name} holds a recording this Vibegarden can't show yet.`); continue; }
    read.push({ file, m });
  }
  for (const { file, m } of read) {
    const inside = m.files && typeof m.files === "object" ? m.files : {};
    const missing = [], damaged = [];
    const url = (name) => {
      if (name == null) return null;
      const safe = typeof name === "string" && SAFE_FILE.test(name);
      let blob = null;
      if (safe && Object.hasOwn(inside, name)) {
        // The type comes from the safe name, never from the file
        try { blob = new Blob([fromBase64(inside[name]?.data)], { type: MEDIA_TYPE[name.split(".").at(-1)] }); }
        catch { damaged.push(name); return null; }
      }
      if (!blob) { missing.push(String(name)); return null; }
      const href = URL.createObjectURL(blob);
      urls.push(href);
      return href;
    };
    const missingSentence = () => [
      damaged.length ? `${file.name} is damaged: ${damaged.slice(0, 3).join(", ")}${damaged.length > 3 ? ", …" : ""} couldn't be read.` : "",
      missing.length ? `${file.name} is missing ${missing.slice(0, 3).join(", ")}${missing.length > 3 ? ", …" : ""}.` : "",
    ].filter(Boolean).join(" ");
    const side = (name, s) => {
      if (!s) return null;
      const video = s.clip ? url(s.clip.video) : null, poster = s.clip ? url(s.clip.poster) : null;
      return {
        imported: true, side: name, status: s.status, revision: s.revision ?? null, complete: !!s.complete, incomplete: s.incomplete ?? [],
        reason: s.incomplete?.length ? s.incomplete.join(" ") : null, broken: s.broken ?? null,
        clip: video ? { video, captions: null, poster } : null,
        steps: (s.steps ?? []).map((step) => ({ text: step.text, at: step.at ?? undefined, ms: step.ms ?? undefined, screenshot: url(step.screenshot) })),
        expect: (s.checks ?? []).map((c) => ({ text: c.text, held: c.held, saw: c.saw ?? undefined, at: c.at ?? undefined, ms: c.ms ?? undefined })),
      };
    };
    const entry = { manifest: m, nodeId: evidenceNodeId(m), name: String(m.name ?? m.id), before: side("before", m.before), after: side("after", m.after), missing };
    if (missing.length || damaged.length) problems.push(missingSentence());
    changes.push(entry);
  }
  return { changes, urls, problems };
}

function closeEvidence() {
  for (const href of evidence?.urls ?? []) URL.revokeObjectURL(href);
  const showing = replay?.worked?.imported;
  evidence = null;
  $("evidenceNote").textContent = "";
  renderEvidence();
  if (showing) openReplayVersion(null);
  else if (replay) renderReplay();
}

async function openEvidence(list, { side = "before" } = {}) {
  const read = await readEvidence(list);
  const note = [...read.problems];
  if (read.changes?.length) {
    for (const href of evidence?.urls ?? []) URL.revokeObjectURL(href);
    evidence = { changes: read.changes, urls: read.urls };
    for (const c of read.changes) if (!graph.nodes.some((n) => n.id === c.nodeId)) note.push(missingTestSentence(c));
    treeNeedsPaint = true;
  } else for (const href of read.urls ?? []) URL.revokeObjectURL(href);
  $("evidenceNote").textContent = note.join(" ");
  renderEvidence();
  const first = read.changes?.find((c) => graph.nodes.some((n) => n.id === c.nodeId));
  const replaced = !!read.changes?.length;
  if (first) openChange(first, side);
  // The old files' addresses are gone: a replay showing one moves to what
  // was opened now, or to this run
  else if (replaced && replay?.worked?.imported) openReplayVersion(importedVersion(replay.target));
  else if (replaced && replay) renderReplay();
}

const missingTestSentence = (c) => `This garden has no test “${c.manifest.test?.label ?? c.manifest.test?.id}” for ${roleLabel({ name: c.manifest.role })}.`;

// Opens a change's test on its before side, or on both when asked and both
// were recorded, switching journeys if needed
function openChange(entry, side = "before") {
  const node = graph.nodes.find((n) => n.id === entry.nodeId);
  if (!node) { $("evidenceNote").textContent = missingTestSentence(entry); return; }
  if (side === "both" && !(entry.before && entry.after)) side = "before";
  pairSide = side === "both" || entry[side] ? side : "after";
  // Its replay already open (on this run, or on files opened earlier) moves
  // to the side asked for
  if (mode === "replay" && replay?.target?.id === node.id) openReplayVersion(importedVersion(node));
  else openTest(node);
}

// The version buildReplay plays for a test with evidence, or null for this run
function importedVersion(node) {
  const entry = evidenceFor(node);
  if (!entry || pairSide === "current") return null;
  if (pairSide === "both") return entry.before && entry.after ? { imported: true, side: "both", status: entry.after.status, before: entry.before, after: entry.after } : entry.after ?? entry.before;
  return entry[pairSide] ?? entry.before ?? entry.after;
}

// The footer: one button per change opened
function renderEvidence() {
  const list = $("evidenceChanges");
  list.textContent = "";
  for (const entry of evidence?.changes ?? []) {
    const b = el("button", "evidence-change", entry.name);
    b.type = "button";
    b.title = `Play ${entry.name}, before and after`;
    b.onclick = () => openChange(entry);
    list.append(b);
  }
  if (evidence) {
    const close = el("button", "evidence-close", "×");
    close.type = "button";
    close.setAttribute("aria-label", "Close the change");
    close.title = "Close the change";
    close.onclick = closeEvidence;
    list.append(close);
  }
  list.hidden = !evidence;
}

// What the after side's page reported that the before side's didn't. It
// never changes Works or Broken
function newProblemSentences(news) {
  if (!news || typeof news !== "object") return [];
  if (!news.known) return ["Can't tell what's new: the before side is incomplete."];
  const errors = Number(news.errors) || 0, requests = Array.isArray(news.requests) ? news.requests.map(String) : [];
  const said = [];
  if (errors) said.push(`After the change the page reported ${errors === 1 ? "1 error" : `${errors} errors`} it didn't before.`);
  if (requests.length) said.push(`${requests.length === 1 ? "1 request fails" : `${requests.length} requests fail`} that didn't fail before: ${requests.slice(0, 3).join(", ")}${requests.length > 3 ? ` and ${requests.length - 3} more` : ""}.`);
  return said.length ? said : ["No new errors in the page."];
}

// The strip over a test with evidence: Before, After and this run
function renderPairStrip() {
  const entry = replay?.target ? evidenceFor(replay.target) : null;
  $("replayPair").hidden = !entry;
  if (!entry) return;
  $("replayHistory").hidden = true;
  const shown = replay.worked?.imported ? replay.worked.side : "current";
  $("pairName").textContent = entry.name;
  const side = replay.worked?.imported ? replay.worked : null;
  const said = side?.side === "both"
    ? ["Before and after the change, side by side.", ...["before", "after"].filter((n) => !side[n].complete).map((n) => `${SIDE_TEXT[n]}: incomplete · ${side[n].incomplete.join(" ")}`)]
    : side
    ? [`${SIDE_TEXT[side.side]} the change${side.revision ? `, app at ${side.revision}` : ""}.`, side.complete ? "" : `Incomplete: ${side.incomplete.join(" ")}`]
    : ["This run, from the garden."];
  if (entry.manifest.drift) said.push(entry.manifest.drift);
  else if (entry.before && entry.after) said.push("Same steps and checks on both sides.");
  if (side?.side === "after" || side?.side === "both") said.push(...newProblemSentences(entry.manifest.newProblems));
  $("pairNote").textContent = said.filter(Boolean).join(" ");
  const ran = replay.target.status === "passed" || replay.target.status === "failed";
  for (const b of $("replayPair").querySelectorAll("button[data-side]")) {
    const which = b.dataset.side;
    b.setAttribute("aria-pressed", String(which === shown));
    b.hidden = which === "current" && !ran;
    b.disabled = which === "both" ? !(entry.before && entry.after) : which !== "current" && !entry[which];
    b.title = b.disabled ? "Not recorded yet" : "";
  }
}
for (const b of $("replayPair").querySelectorAll("button[data-side]")) b.onclick = () => {
  if (b.disabled) return;
  pairSide = b.dataset.side;
  const entry = evidenceFor(replay?.target);
  openReplayVersion(pairSide === "current" ? null : pairSide === "both" ? importedVersion(replay.target) : entry?.[pairSide] ?? null);
};

// A change opened by its address (/vibegarden/change/<id> in a live garden):
// its one file comes from the host and opens Side by side. A garden still
// growing may not have the test yet, so the change waits for the snapshot
// that brings it (live.js)
let linkedChange = null;
async function openLinkedChange() {
  if (!LIVE?.change || !LIVE.changes) return;
  const name = `${LIVE.change}.vibegarden.json`;
  let file;
  try {
    const answer = await fetch(LIVE.changes + name, { cache: "no-store" });
    if (!answer.ok) throw new Error(String(answer.status));
    file = new File([await answer.blob()], name, { type: "application/json" });
  } catch {
    $("evidenceNote").textContent = `No change ${LIVE.change} is recorded for this app.`;
    return;
  }
  await openEvidence([file], { side: "both" });
  const entry = evidence?.changes.find((c) => c.manifest.id === LIVE.change);
  if (entry && !graph.nodes.some((n) => n.id === entry.nodeId)) linkedChange = entry;
}
function retryLinkedChange() {
  if (!linkedChange || !evidence?.changes.includes(linkedChange)) { linkedChange = null; return; }
  if (!graph.nodes.some((n) => n.id === linkedChange.nodeId)) return;
  const entry = linkedChange;
  linkedChange = null;
  $("evidenceNote").textContent = "";
  openChange(entry, "both");
}

// Change words open a test from the summary or sit beside its result.
const CHANGE_TEXT = { "check-changed": "Check changed", broke: "Broke", fixed: "Fixed", edited: "Edited" };
const shownChange = (node) => Object.hasOwn(CHANGE_TEXT, node.change?.kind);
const canCopyTest = (node) => node.status === "failed" || isPending(node) || shownChange(node);

// Beside a result its change reads as a phrase, so a broken test that
// broke says "Broken · new since your last prompt", never "Broken Broke"
const CHANGE_SINCE = { "check-changed": "check changed", broke: "new", fixed: "fixed", edited: "edited" };
function changeWord(node) {
  if (!shownChange(node)) return null;
  const word = el("span", "change-word " + node.change.kind);
  word.append(el("span", "sep", " · "), `${CHANGE_SINCE[node.change.kind]} since your last prompt`);
  return word;
}

function lastWorkedButton(node) {
  const worked = node.change?.worked ?? node.worked;
  if (node.status !== "failed" && node.change?.kind !== "check-changed") return null;
  if (!/^history\/clips\/[\w.-]+\.webm$/i.test(worked?.clip?.video)) return null;
  const button = el("button", "history-button", "Last time it worked");
  button.type = "button";
  button.dataset.history = "worked";
  button.onclick = () => openReplayVersion(worked);
  return button;
}

// Use the same player and timeline for either recording.
function openReplayVersion(worked) {
  if (mode !== "replay" || replay?.target.type !== "test") return;
  replay = buildReplay(replay.target.id, worked);
  behaviorOpen = null;
  renderSteps();
  renderReplay();
  renderDetail();
  const pressed = $("replayPair").hidden ? null : $("replayPair").querySelector('button[aria-pressed="true"]');
  (pressed ?? (worked ? $("currentRun") : $("play"))).focus();
}
$("currentRun").onclick = () => openReplayVersion(null);

// Say what differs, using the recorded plain words rather than raw test code.
// A changed check is judged against the run where it failed, not against the
// clip: the clip may well have the same check as now.
function historySentence(node, worked) {
  if (node.change?.kind === "check-changed") {
    const before = node.change.before?.lines?.checks ?? [], now = node.expect.map((check) => check.text);
    for (let i = 0; i < Math.max(before.length, now.length); i++) {
      if (before[i] === now[i]) continue;
      if (!before[i]) return `Check ${i + 1} is new since last run: “${now[i]}”.`;
      if (!now[i]) return `Last run also checked “${before[i]}”. That check is gone.`;
      return `Last run checked “${before[i]}”. Now it checks “${now[i]}”.`;
    }
  }
  const steps = [worked.lines?.steps ?? worked.steps?.map((step) => step.text) ?? [], node.steps.map((step) => step.text), "Step"];
  const checks = [worked.lines?.checks ?? worked.expect?.map((check) => check.text) ?? [], node.expect.map((check) => check.text), "Check"];
  const pairs = node.change?.kind === "check-changed" ? [checks, steps] : [steps, checks];
  for (const [before, after, noun] of pairs) {
    for (let i = 0; i < Math.max(before.length, after.length); i++) {
      if (before[i] === after[i]) continue;
      if (!before[i]) return `${noun} ${i + 1} now says “${after[i]}”.`;
      if (!after[i]) return `${noun} ${i + 1}, “${before[i]}”, was removed.`;
      return `${noun} ${i + 1} changed from “${before[i]}” to “${after[i]}”.`;
    }
  }
  return worked.n ? `This test worked in run ${worked.n}.` : "This test worked with the same steps and checks.";
}

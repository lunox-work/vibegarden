// ---------- Replay ------------------------------------------------------------------------------
// A page's replay is the way from the root page to it, one step per branch.
// A test's replay starts on its own first step and plays the captures taken
// when it ran, then its verdict
const shotOf = (n) => n.evidence?.find((e) => e.screenshot)?.screenshot ?? null;
// A page captured at several screen sizes. Desktop is the crawl's own
// screenshot, so a report from before sizes reads as it always did
const SIZES = { desktop: "Desktop", tablet: "Tablet", phone: "Phone" };
let screenSize = "desktop";
// Pictures opened from files win over the report's own: they are newer
const sizedOf = (n) => importedPage(n) ?? n.evidence?.find((e) => e.profiles) ?? null;
const hasSizes = (n) => n?.type === "page" && !!sizedOf(n);
// The picture at the chosen size, or why there is none
function sizedShot(n) {
  const ev = sizedOf(n);
  if (!ev) return { shot: shotOf(n) };
  const from = ev.imported ? `From the files you opened${ev.revision ? `, app at ${ev.revision}` : ""}.` : null;
  if (screenSize === "desktop" && !ev.imported) return { shot: shotOf(n) };
  const shot = ev.profiles?.[screenSize];
  if (shot) return { shot, from };
  const why = ev.outcomes?.[screenSize]?.reason;
  return { shot: null, from, note: `No ${SIZES[screenSize].toLowerCase()} picture${why ? `: ${why}.` : ev.imported ? " in the files you opened." : " from this run."}` };
}
const baseOf = (g) => String(g.baseUrl ?? "").replace(/\/$/, "").replace(/^https?:\/\//, "");
let base = baseOf(graph);
const urlOf = (path) => base + (path === "/" && base ? "" : path);
// `worked` is another recording of the same test: the last time it worked,
// or a side of a change opened as evidence (`imported`, its media object
// URLs this page made). Left out, a test with evidence opens on its side
function buildReplay(id, worked) {
  const target = model.byId.get(id), page = pageOfNode(target), steps = [];
  if (target.type === "test") {
    if (worked === undefined) worked = importedVersion(target);
    worked ??= null;
    if (worked?.side === "both") return buildPairReplay(target, page, worked);
    const node = worked ? {
      ...target, status: worked.status ?? "passed", reason: worked.reason ?? null, broken: worked.broken ?? null, flaky: false,
      change: null, worked: null, lastRun: null, clip: worked.clip,
      steps: (worked.steps ?? []).map((step) => ({ ...step, screenshot: worked.imported ? step.screenshot : worked.clip?.poster })),
      expect: worked.expect ?? [],
    } : target;
    const ran = node.status === "passed" || node.status === "failed";
    // The clips sit beside the report. A missing or unusable clip keeps
    // the screenshot replay available.
    const usable = worked?.imported ? /^blob:/.test(node.clip?.video ?? "") : /^(?:history\/)?clips\/[\w.-]+\.webm$/i.test(node.clip?.video);
    const clip = ran && usable ? node.clip : null;
    if (ran) node.steps.forEach((st, j) => {
      if (!clip || Number.isFinite(st.at)) steps.push({ node, page, j, label: st.text, action: st.text, shot: st.screenshot, at: st.at, ms: st.ms, broken: node.broken?.step === j + 1 });
    });
    if (clip) node.expect.forEach((check, j) => {
      if (Number.isFinite(check.at)) steps.push({ node, page, check: j, label: check.text, action: check.text, shot: clip.poster, at: check.at, ms: check.ms, broken: check.held === false });
    });
    if (worked && !worked.imported && !steps.length) steps.push({ node, page, label: "Last time it worked", at: 0, shot: worked.clip.poster });
    steps.push({ node, page, result: true, label: RESULT_TEXT[node.status], action: `${RESULT_TEXT[node.status]}: ${testName(node)}` });
    return { target, worked, steps, i: 0, clip };
  }
  const chain = chainOf(page);
  chain.forEach((n, i) => steps.push({
    node: n.page, page: n.page, from: i ? chain[i - 1].page : null,
    action: !i ? "Opened the app" : n.via ? `Clicked “${n.via}”` : `Went to ${n.page.path} by its address`,
  }));
  return { target, steps, i: steps.length - 1 };
}
const noteOf = (n) => n.status === "blocked" ? "Pending: the browser couldn’t get in." : n.status === "source-only" ? "Pending: found in the code, never opened." : "The browser opened this page but saved no screenshot.";
// Which rule asks for a missing leaf, and how to add it: for the agent
const article = (w) => (/^[aeiou]/.test(w) ? "an" : "a");
function ruleOf(n) {
  const page = pageOfNode(n);
  if (n.kind === "access" && page.required?.length === 1) return "Anyone turned away from this page needs an access test.";
  const type = page.pageType ?? "static";
  return `${type[0].toUpperCase() + type.slice(1)} pages need ${article(n.kind)} ${n.kind} test.`;
}
const settleOf = (n) => `Add one to your test file with "page": "${n.path}" and "kind": "${n.kind}", or waive it there with a reason.`;
// What was checked: a tick for each that held, a cross and what we saw
// for the one that didn't, a dash for those never reached
function checksList(node, current) {
  const ul = el("ul", "checks");
  for (const [i, x] of node.expect.entries()) {
    const li = el("li", x.held === true ? "held" : x.held === false ? "broke" : "unchecked");
    li.append(el("i", null, x.held === true ? "✓" : x.held === false ? "✗" : "–"), el("span", null, x.text));
    if (x.saw) li.append(el("small", null, publicFailure(x)));
    if (i === current) li.setAttribute("aria-current", "step");
    ul.append(li);
  }
  return ul;
}
// The verdict: the label, the result, what we checked, what went wrong in
// a plain sentence, and the words to give the agent as the main button.
// A pending test says why, and offers the same button
function verdictCard(node) {
  const card = el("div", "verdict " + node.status);
  const meta = el("div", "verdict-meta");
  meta.append(el("span", "eyebrow", RESULT_TEXT[node.status]));
  const change = changeWord(node);
  if (change) meta.append(change);
  card.append(meta, el("strong", null, testName(node)));
  if (node.status === "missing" || node.status === "not-run") {
    card.append(el("p", null, node.reason ?? "It didn’t run this time."));
    const next = nextLine(node);
    if (next) card.append(next);
    card.append(copyButton(() => promptFor(node), "primary"));
    return card;
  }
  if (node.flaky) card.append(el("p", "hint", "Failed once, then passed."));
  if (node.expect.length) { card.append(el("h4", null, "What we checked"), checksList(node)); }
  if (node.broken?.step) card.append(el("p", "said", `Stopped at step ${node.broken.step}: ${publicFailure(node.broken)}`));
  // A recording opened as evidence is to watch: the agent's actions are
  // for this run's results
  if (replay?.worked?.imported) return card;
  const history = lastWorkedButton(node);
  if (history || canCopyTest(node)) {
    const actions = el("div", "verdict-actions");
    if (history) actions.append(history);
    if (canCopyTest(node)) actions.append(copyButton(() => promptFor(node), "primary"));
    card.append(actions);
  }
  return card;
}
// One frame of the replay: the capture when there is one, otherwise a
// plain note saying there is none (never a made-up page), or the
// test's verdict
function frameFor(step) {
  if (step.pair) return pairFrame(step);
  const { node, page } = step;
  const f = el("div", `frame ${node.type} ${step.result ? "result " : ""}${node.status}${step.broken ? " broken" : ""}`);
  const sized = node.type === "page" && !step.result ? sizedShot(node) : null;
  if (sized && hasSizes(node)) f.classList.add(`size-${screenSize}`);
  const shot = step.result ? (replay.worked && !replay.worked.imported ? replay.worked.clip.poster : node.steps.map((x) => x.screenshot).filter(Boolean).at(-1) ?? shotOf(page)) : node.type === "test" ? step.shot : sized.shot;
  const sketch = (missing = false) => {
    const empty = el("div", "noshot");
    empty.append(el("code", null, page.path), el("h3", null, page.label));
    const note = sized?.note ?? (missing && hasSizes(node) && screenSize !== "desktop" ? `The ${SIZES[screenSize].toLowerCase()} picture is missing.` : null) ?? (node.type === "page" ? noteOf(node) : !step.result ? "No screenshot was saved for this step." : null);
    if (note) empty.append(el("p", null, note));
    const next = node.type === "page" && !sized?.note ? nextLine(node) : null;
    if (next) empty.append(next);
    return [empty];
  };
  if (shot) {
    // A capture that has gone missing falls back to the sketch
    const img = el("img");
    img.alt = `Capture of ${node.type === "test" && !step.result ? step.label : node.label}`;
    img.onerror = () => img.replaceWith(...sketch(true));
    img.src = shot;
    f.append(img);
    if (node.type === "page" && !step.result) attachParts(f, img, node);
  } else if (!step.result) f.append(...sketch());
  if (sized?.from) f.append(el("p", "frame-note", sized.from));
  if (step.result) f.append(verdictCard(node));
  if (step.broken) {
    const failure = publicFailure(step.check === undefined ? node.broken : node.expect[step.check]);
    if (failure) f.append(el("p", "frame-note broke", `This step failed · ${failure}`));
  }
  // The caption says how the browser got here. A test's step and its
  // verdict already say it in the timeline and Details, so they carry none
  if (node.type === "page") {
    const cap = el("p", "caption");
    cap.append(el("b", null, String(replay.i + 1)), el("span", null, step.action));
    f.append(cap);
  }
  return f;
}
function renderSteps() {
  const ol = $("steps");
  ol.textContent = "";
  replay.steps.forEach((s, i) => {
    const li = el("li"), b = el("button", s.result ? s.node.status : s.node.type === "test" ? (s.broken ? "failed" : "") : s.node.status);
    b.type = "button";
    b.title = s.action;
    const number = el("span", "step-number", String(i + 1));
    number.setAttribute("aria-hidden", "true");
    b.append(number, el("span", "step-label", s.label ?? s.node.label));
    b.onclick = () => goStep(i);
    li.append(b); ol.append(li);
  });
}
function renderReplay() {
  if (!replay) return;
  const t = replay.target;
  $("replayHistory").hidden = !replay.worked || !!replay.worked.imported;
  if (replay.worked && !replay.worked.imported) $("replayHistoryNote").textContent = historySentence(t, replay.worked);
  renderPairStrip();
  $("replayTitle").textContent = t.type === "test" ? testName(t) : t.label;
  if (replay.clip && !replay.clipFailed) {
    if (clipView?.replay !== replay) openClip();
    else seekClip(clipView, replay.i);
  } else {
    closeClip();
    renderSnapshot();
  }
}
function renderSnapshot() {
  $("view").replaceChildren(frameFor(replay.steps[replay.i]));
  markReplayStep();
  armPlay();
}
// Desktop, Tablet and Phone over a page captured at those sizes
function markSizes(s) {
  const show = !clipView && !s.result && hasSizes(s.node);
  $("sizes").hidden = !show;
  if (!show) return;
  for (const b of $("sizes").querySelectorAll("button")) b.setAttribute("aria-pressed", String(b.dataset.size === screenSize));
}
for (const b of $("sizes").querySelectorAll("button")) b.onclick = () => {
  if (screenSize === b.dataset.size || !replay) return;
  screenSize = b.dataset.size;
  if (!clipView) renderSnapshot();
};
function markReplayStep() {
  const s = replay.steps[replay.i], n = replay.steps.length;
  markSizes(s);
  markPoint(s);
  $("stepCount").textContent = `${replay.i + 1} / ${n}`;
  $("url").textContent = urlOf(s.page.path) || s.page.path;
  const ol = $("steps");
  [...ol.children].forEach((li, i) => { li.classList.toggle("past", i < replay.i); li.firstChild.setAttribute("aria-current", String(i === replay.i)); });
  // Keep the current step in view, scrolling the timeline only
  const cur = ol.children[replay.i];
  if (cur) { const x = cur.offsetLeft - ol.clientWidth / 2 + cur.offsetWidth / 2; ol.scrollTo({ left: x, behavior: reduceMotion ? "auto" : "smooth" }); }
  stepEdges();
  followTube();
  $("prev").disabled = replay.i === 0;
  $("next").disabled = replay.i === n - 1;
}
// One video stays mounted for the whole test. The timeline follows its
// clock instead of replacing the frame or starting the screenshot timer.
let clipView = null;
function openClip() {
  closeClip();
  clearTimeout(playTimer);
  $("progress").classList.remove("run");
  const frame = el("div", `frame test clip-frame ${replay.steps[0].node.status}`);
  const picture = el("div", "clip-picture");
  const video = el("video"), caption = el("p", "clip-caption");
  video.preload = "none";
  video.defaultMuted = video.muted = true;
  video.playsInline = true;
  video.setAttribute("aria-label", testName(replay.target));
  if (replay.worked?.imported ? /^blob:/.test(replay.clip.poster ?? "") : /^(?:shots|history\/clips)\/[\w.-]+\.png$/i.test(replay.clip.poster)) video.poster = replay.clip.poster;
  picture.append(video, caption);
  frame.append(picture);
  $("view").replaceChildren(frame);
  const state = { replay, frame, video, caption, current: -1, seek: null, rest: null, verdict: null };
  clipView = state;

  video.addEventListener("loadedmetadata", () => {
    if (clipView !== state) return;
    if (video.videoWidth && video.videoHeight) picture.style.setProperty("--clip-ratio", video.videoWidth / video.videoHeight);
    if (state.seek !== null) seekClip(state, state.seek);
  });
  video.addEventListener("timeupdate", () => {
    if (clipView !== state) return;
    if (Number.isFinite(video.duration) && video.duration > 0) $("progress").style.transform = `scaleX(${video.currentTime / video.duration})`;
    if (playing() && !video.seeking && !video.ended) syncClipCaption(state);
  });
  video.addEventListener("pause", () => {
    if (clipView === state && video.paused && !video.ended) showPlaying(false);
  });
  video.addEventListener("ended", () => {
    if (clipView !== state || !video.ended || !playing()) return;
    syncClipCaption(state);
    finishClip(state);
  });
  video.addEventListener("error", () => {
    if (clipView !== state) return;
    replay.clipFailed = true;
    closeClip();
    renderSnapshot();
  }, { once: true });
  video.src = replay.clip.video;
  showClipStep(state, replay.i);
  if (!replay.steps[replay.i].result) setPlaying(true);
}

function closeClip() {
  if (!clipView) return;
  const state = clipView;
  clipView = null;
  clearTimeout(state.rest);
  state.video.pause();
  state.video.removeAttribute("src");
  state.video.removeAttribute("poster");
  state.video.load();
  state.frame.remove();
  $("progress").style.removeProperty("transform");
  showPlaying(false);
}

function showClipStep(state, i) {
  if (state.current === i) return;
  state.current = replay.i = i;
  const step = replay.steps[i];
  state.caption.hidden = !!step.result;
  state.caption.textContent = step.result ? "" : step.label;
  state.frame.classList.toggle("result", !!step.result);
  state.verdict?.remove();
  state.verdict = step.result ? verdictCard(step.node) : null;
  if (state.verdict) state.frame.append(state.verdict);
  markReplayStep();
  markDetailStep(step);
}

function syncClipCaption(state) {
  const at = Math.round(state.video.currentTime * 1000);
  const i = state.replay.steps.findLastIndex((step) => !step.result && step.at <= at);
  if (i >= 0) showClipStep(state, i);
}

function playClip(state) {
  state.video.play().catch(() => { if (clipView === state && state.video.paused) showPlaying(false); });
}

function seekClip(state, i) {
  clearTimeout(state.rest);
  const step = replay.steps[i], { video } = state;
  if (step.result) {
    showPlaying(false);
    video.pause();
  }
  showClipStep(state, i);
  if (!Number.isFinite(video.duration)) {
    state.seek = i;
    if (playing()) playClip(state);
    return;
  }
  state.seek = null;
  const at = step.result ? video.duration : Math.min(video.duration, step.at / 1000);
  video.currentTime = at;
  if (playing() && at === video.duration) finishClip(state, true);
  else if (playing() && video.paused) playClip(state);
}

// A capture can end just before the last recorded checks. Keep its last
// picture up while those captions finish, then show the verdict.
function finishClip(state, resting = false) {
  clearTimeout(state.rest);
  const i = replay.i, current = replay.steps[i], next = replay.steps[i + 1];
  if (!next) { showPlaying(false); return; }
  if (next.result && !resting) {
    showPlaying(false);
    showClipStep(state, i + 1);
    return;
  }
  const frameEnd = state.video.duration * 1000;
  const delay = next.result ? Math.max(350, current.ms ?? 0) : Math.max(350, next.at - Math.max(current.at ?? 0, frameEnd));
  state.rest = setTimeout(() => {
    if (clipView !== state || !playing()) return;
    showClipStep(state, i + 1);
    finishClip(state, true);
  }, delay);
}

// A timeline wider than its row fades at the edge it runs on past, so a
// label cut by the edge reads as "more this way", not as a broken word
function stepEdges() {
  const ol = $("steps"), max = ol.scrollWidth - ol.clientWidth;
  ol.classList.toggle("more-l", ol.scrollLeft > 1);
  ol.classList.toggle("more-r", ol.scrollLeft < max - 1);
}
$("steps").addEventListener("scroll", stepEdges, { passive: true });
// A test's steps share its node, so a step is chosen by its place
function goStep(i) {
  if (!replay?.steps[i]) return;
  if (!clipView) { choose(replay.steps[i].node.id, { step: i }); return; }
  seekClip(clipView, i);
  if (behaviorOpen) { behaviorOpen = null; renderDetail(); }
}
// Screenshots advance on a timer. Clips use the video's own controls.
const playing = () => app.classList.contains("playing");
function showPlaying(on) {
  app.classList.toggle("playing", on);
  $("play").textContent = on ? "❚❚" : "▶";
  $("play").setAttribute("aria-label", on ? "Pause" : "Play");
}
function setPlaying(on) {
  showPlaying(on);
  if (clipView) {
    const state = clipView;
    clearTimeout(state.rest);
    if (!on) { state.video.pause(); return; }
    if (replay.steps[replay.i].result) seekClip(state, 0);
    else if (state.video.ended) finishClip(state, true);
    else playClip(state);
  } else if (on && replay && replay.i === replay.steps.length - 1) goStep(0);
  else armPlay();
}
function armPlay() {
  clearTimeout(playTimer);
  const bar = $("progress");
  bar.classList.remove("run");
  if (!playing() || !replay) return;
  void bar.offsetWidth;
  bar.style.animationDuration = STEP_MS + "ms";
  bar.classList.add("run");
  playTimer = setTimeout(() => { if (replay.i < replay.steps.length - 1) goStep(replay.i + 1); else setPlaying(false); }, STEP_MS);
}

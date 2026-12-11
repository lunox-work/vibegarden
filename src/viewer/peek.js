// ---------- Peek: a glimpse of what a click opens ------------------------------------------------
// Hovering a page's wood (or its label) on the tree shows a small picture
// of that page beside its label, and under it when the page's code last
// changed (when.js); hovering a lone leaf says it is a test, how it did and
// what it checks, over the test's last picture (the frame its replay ends
// on) when there is one. It is a hint and nothing more: no pointer
// events, hidden from screen readers (the buttons carry their own labels;
// Details says when), only for a pointer that hovers, and only once the
// picture has loaded. A page with a change and no picture shows the change
// alone; anything with neither shows nothing. It waits a moment before
// showing, so sweeping across the tree doesn't flicker
const PEEK_WAIT = 220, PEEK_W = 132, PEEK_MAX_H = 168, PEEK_GAP = 6;
const peekEl = el("div", "peek");
peekEl.setAttribute("aria-hidden", "true");
const peekImg = el("img");
peekImg.alt = "";
peekImg.decoding = "async";
const peekWhen = el("div", "peek-when");
const peekTag = el("div", "peek-tag");
peekEl.append(peekTag, peekImg, peekWhen);
stage.append(peekEl);
const peekReady = new Map(); // src → Promise<boolean>: whether it loaded
let peekLeafUnit = null, peekWant = null, peekTimer = 0;

// The picture a click on this page leads to, at the size the replay will show
const pagePeekShot = (page) => (page.status === "observed" ? sizedShot(page).shot ?? shotOf(page) : null);
// A test's replay ends on its last picture
const testPeekShot = (test) => test.clip?.poster ?? (test.steps ?? []).map((s) => s.screenshot).filter(Boolean).at(-1) ?? null;

function peekLeaf(unit) {
  peekLeafUnit = unit;
  updatePeek();
}
// What the pointer is over now: a lone leaf wins over its page's wood
function peekTarget() {
  if (mode !== "tree" || drag?.moved || pinch) return null;
  if (peekLeafUnit && !peekLeafUnit.cluster) {
    const leaf = peekLeafUnit.leaves[0];
    return { key: "leaf:" + peekLeafUnit.key, src: testPeekShot(leaf), leaf, anchor: () => model.leafEls.get(peekLeafUnit?.key), side: null };
  }
  const n = hotSec;
  if (!n) return null;
  const src = pagePeekShot(n.page), change = lastChangeOf(n.page) ?? behindOf(n.page);
  return src || change ? { key: "page:" + n.page.id + ":" + (change?.at ?? ""), src, page: n.page, anchor: () => n.el?.firstChild, side: n.el?.classList.contains("left") ? "left" : "right" } : null;
}
function loadPeek(src) {
  if (!peekReady.has(src)) {
    const img = new Image();
    img.src = src;
    peekReady.set(src, img.decode().then(() => true, () => false));
  }
  return peekReady.get(src);
}
function updatePeek() {
  const want = peekTarget();
  if (want?.key === peekWant?.key) { if (want) placePeek(); return; }
  peekWant = want;
  clearTimeout(peekTimer);
  if (!want) { peekEl.classList.remove("on"); return; }
  // Already showing another picture: move straight to this one
  const wait = peekEl.classList.contains("on") ? 0 : PEEK_WAIT;
  peekTimer = setTimeout(async () => {
    const ok = want.src ? await loadPeek(want.src) : false;
    if (peekWant !== want) return;
    const dated = peekWhenFill(peekWhen, want.page) | peekBehindFill(peekWhen, want.page);
    peekTagFill(want.leaf);
    if (!ok && !dated && !want.leaf) { peekEl.classList.remove("on"); return; }
    if (ok) peekImg.src = want.src;
    else peekImg.removeAttribute("src");
    peekEl.classList.toggle("bare", !ok);
    peekEl.classList.toggle("dated", dated);
    peekEl.classList.toggle("leafy", Boolean(want.leaf));
    placePeek();
    peekEl.classList.add("on");
  }, wait);
}
// "Test · Works", then what it checks in a sentence
function peekTagFill(leaf) {
  peekTag.textContent = "";
  if (!leaf) return;
  const kind = el("span", "peek-kind");
  kind.append(el("i", "g " + leaf.status), "Test", el("span", "status " + leaf.status, "· " + RESULT_TEXT[leaf.status]));
  peekTag.append(kind, el("span", "peek-what", testName(leaf)));
}
function hidePeek() {
  peekLeafUnit = null;
  peekWant = null;
  clearTimeout(peekTimer);
  peekEl.classList.remove("on");
}
// Beside the label, toward the stem: under it, or over it when there is no
// room below, and always inside the free area
function placePeek() {
  const anchor = peekWant?.anchor();
  if (!anchor || !anchor.isConnected) return;
  const s = stage.getBoundingClientRect(), a = anchor.getBoundingClientRect();
  const ratio = peekImg.naturalWidth ? peekImg.naturalHeight / peekImg.naturalWidth : 0.625;
  peekEl.style.setProperty("--ph", `${Math.min(Math.round(PEEK_W * ratio), PEEK_MAX_H)}px`);
  // Measured, since the change's lines and a page without a picture size it
  const w = peekEl.offsetWidth || PEEK_W, h = peekEl.offsetHeight;
  const ax0 = a.left - s.left, ax1 = a.right - s.left, ay0 = a.top - s.top, ay1 = a.bottom - s.top;
  let x = peekWant.side === "left" ? ax1 - w : peekWant.side === "right" ? ax0 : (ax0 + ax1) / 2 - w / 2;
  let y = ay1 + PEEK_GAP, below = true;
  if (y + h > free.y1 - 8 && ay0 - PEEK_GAP - h > free.y0) { y = ay0 - PEEK_GAP - h; below = false; }
  x = Math.max(free.x0 + 8, Math.min(x, free.x1 - 8 - w));
  peekEl.style.setProperty("--px", `${Math.round(x)}px`);
  peekEl.style.setProperty("--py", `${Math.round(y)}px`);
  peekEl.classList.toggle("above", !below);
}

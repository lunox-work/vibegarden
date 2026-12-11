// ---------- Side by side: one step from each side of a change ------------------------------------
// The same step's picture before and after, next to each other (stacked on a
// phone, Before on top). Show what changed outlines where the two pictures
// differ: it only says where to look. It never changes Works or Broken and is
// never stored or exported. The pictures are object URLs this page made, so
// a canvas can read them
let showChanges = true;
// Tuned 9 Dec 2026 on a test app. Five recordings of the unchanged Pricing page
// are pixel-identical step for step (nothing outlined even at channel 16,
// pixels 0). In the annual savings pair each paid card's new label pushes
// its button down: gap 5 keeps a label and the button it moved as one area,
// so the Yearly step reads "2 areas", and channel 48 leaves out the faint
// card borders that moved with them (at 24 the whole row is one area). A
// pixel differs when a colour channel moves by more than `channel`; a block
// differs when more than `pixels` of its pixels do; blocks up to `gap`
// blocks apart are one area
const COMPARE = { block: 8, channel: 48, pixels: 4, gap: 5 };
const compareCache = new Map(); // "before|after" → { boxes, width, height } | { sizes: true } | { error: true }

// Two RGBA pictures of one size → the rectangles where they differ, in
// pixels, top to bottom
function differingAreas(a, b, width, height, opt = COMPARE) {
  const bw = Math.ceil(width / opt.block), bh = Math.ceil(height / opt.block);
  const count = new Uint32Array(bw * bh);
  for (let y = 0; y < height; y++) {
    const row = y * width * 4, by = Math.floor(y / opt.block) * bw;
    for (let x = 0; x < width; x++) {
      const i = row + x * 4;
      const d = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2]), Math.abs(a[i + 3] - b[i + 3]));
      if (d > opt.channel) count[by + Math.floor(x / opt.block)]++;
    }
  }
  const hot = (k) => count[k] > opt.pixels;
  const seen = new Uint8Array(bw * bh), boxes = [];
  for (let k = 0; k < count.length; k++) {
    if (seen[k] || !hot(k)) continue;
    // Neighbouring blocks, up to `gap` apart, are one area
    const box = { x0: k % bw, y0: Math.floor(k / bw), x1: k % bw, y1: Math.floor(k / bw) };
    const queue = [k];
    seen[k] = 1;
    while (queue.length) {
      const c = queue.pop(), cx = c % bw, cy = Math.floor(c / bw);
      box.x0 = Math.min(box.x0, cx); box.x1 = Math.max(box.x1, cx); box.y0 = Math.min(box.y0, cy); box.y1 = Math.max(box.y1, cy);
      for (let dy = -opt.gap; dy <= opt.gap; dy++) for (let dx = -opt.gap; dx <= opt.gap; dx++) {
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= bw || ny >= bh) continue;
        const n = ny * bw + nx;
        if (!seen[n] && hot(n)) { seen[n] = 1; queue.push(n); }
      }
    }
    boxes.push(box);
  }
  // Areas whose rectangles overlap are one area
  for (let merged = true; merged;) {
    merged = false;
    for (let i = 0; i < boxes.length && !merged; i++) for (let j = i + 1; j < boxes.length; j++) {
      const p = boxes[i], q = boxes[j];
      if (p.x0 <= q.x1 + opt.gap && q.x0 <= p.x1 + opt.gap && p.y0 <= q.y1 + opt.gap && q.y0 <= p.y1 + opt.gap) {
        boxes[i] = { x0: Math.min(p.x0, q.x0), y0: Math.min(p.y0, q.y0), x1: Math.max(p.x1, q.x1), y1: Math.max(p.y1, q.y1) };
        boxes.splice(j, 1);
        merged = true;
        break;
      }
    }
  }
  return boxes
    .map((r) => ({ x: r.x0 * opt.block, y: r.y0 * opt.block, w: Math.min(width, (r.x1 + 1) * opt.block) - r.x0 * opt.block, h: Math.min(height, (r.y1 + 1) * opt.block) - r.y0 * opt.block }))
    .sort((p, q) => p.y - q.y || p.x - q.x);
}

async function pixelsOf(src) {
  const img = new Image();
  img.src = src;
  await img.decode();
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  return { width: canvas.width, height: canvas.height, data: ctx.getImageData(0, 0, canvas.width, canvas.height).data };
}

async function compareShots(before, after) {
  const key = `${before}|${after}`;
  if (compareCache.has(key)) return compareCache.get(key);
  let result;
  try {
    const [a, b] = await Promise.all([pixelsOf(before), pixelsOf(after)]);
    result = a.width !== b.width || a.height !== b.height ? { sizes: true } : { boxes: differingAreas(a.data, b.data, a.width, a.height), width: a.width, height: a.height };
  } catch {
    result = { error: true };
  }
  compareCache.set(key, result);
  return result;
}

const compareSentence = (r) => r.sizes ? "The two pictures are different sizes, so they can't be compared."
  : !r.boxes.length ? "Nothing looks different at this step."
  : `${r.boxes.length} ${r.boxes.length === 1 ? "area looks" : "areas look"} different at this step.`;

// The replay of a change, side by side: one step per frozen step, each with
// both sides' pictures, then both verdicts. Steps match by position, since
// both sides ran the same frozen definition
function buildPairReplay(target, page, both) {
  const nodeOf = (side) => ({
    ...target, status: side.status ?? "passed", reason: side.reason ?? null, broken: side.broken ?? null, flaky: false,
    change: null, worked: null, lastRun: null, clip: null, steps: side.steps ?? [], expect: side.expect ?? [],
  });
  const before = nodeOf(both.before), after = nodeOf(both.after);
  const steps = [], n = Math.max(before.steps.length, after.steps.length);
  for (let j = 0; j < n; j++) {
    const text = (after.steps[j] ?? before.steps[j]).text;
    steps.push({ node: after, page, j, label: text, action: text, pair: { before: before.steps[j]?.screenshot ?? null, after: after.steps[j]?.screenshot ?? null }, broken: after.broken?.step === j + 1 });
  }
  steps.push({ node: after, page, result: true, label: RESULT_TEXT[after.status], action: `${RESULT_TEXT[after.status]}: ${after.label}`, pair: { before, after } });
  return { target, worked: both, steps, i: 0, clip: null };
}

// One frame of Side by side
function pairFrame(step) {
  const both = replay.worked;
  const f = el("div", `frame test pair-frame${step.result ? " result" : ""}`);
  const grid = el("div", "pair-grid"), pictures = {};
  for (const name of ["before", "after"]) {
    const side = both[name];
    const fig = el("figure", "pair-side");
    const cap = el("figcaption");
    cap.append(el("strong", null, SIDE_TEXT[name]));
    if (side.revision) cap.append(el("span", null, `app at ${side.revision}`));
    const pic = el("div", "pair-picture");
    const shot = step.result ? step.pair[name].steps.map((s) => s.screenshot).filter(Boolean).at(-1) : step.pair[name];
    const none = () => el("p", "pair-none", `No picture for this step ${name} the change.`);
    if (shot) {
      const img = el("img");
      img.alt = `${SIDE_TEXT[name]} the change: ${step.label}`;
      img.onerror = () => img.replaceWith(none());
      img.src = shot;
      pic.append(img);
      pictures[name] = { pic, img, shot };
    } else if (!step.result) pic.append(none());
    if (step.result) pic.append(verdictCard(step.pair[name]));
    fig.append(cap, pic);
    grid.append(fig);
  }
  f.append(grid);
  if (step.result) return f;

  const bar = el("div", "compare-bar");
  const toggle = el("button", "compare-toggle", "Show what changed");
  toggle.type = "button";
  toggle.setAttribute("aria-pressed", String(showChanges));
  const note = el("p", "compare-note");
  note.setAttribute("role", "status");
  bar.append(toggle, note);
  f.prepend(bar);
  toggle.onclick = () => {
    showChanges = !showChanges;
    toggle.setAttribute("aria-pressed", String(showChanges));
    paint();
  };
  let result = null;
  const paint = () => {
    for (const { pic } of Object.values(pictures)) pic.querySelector(".pair-marks")?.remove();
    note.textContent = showChanges && result && !result.error ? compareSentence(result) : "";
    if (!showChanges || !result?.boxes?.length) return;
    // Outlines in percentages of the picture, over the image's own box
    for (const { pic, img } of Object.values(pictures)) {
      const marks = el("div", "pair-marks");
      marks.setAttribute("aria-hidden", "true");
      for (const b of result.boxes) {
        const m = el("span", "pair-mark");
        m.style.cssText = `left:${(b.x / result.width) * 100}%;top:${(b.y / result.height) * 100}%;width:${(b.w / result.width) * 100}%;height:${(b.h / result.height) * 100}%`;
        marks.append(m);
      }
      const place = () => {
        // The image keeps its ratio inside its box, top-centred
        const box = pic.getBoundingClientRect(), ratio = result.width / result.height;
        const w = Math.min(box.width, box.height * ratio), h = w / ratio;
        marks.style.cssText = `left:${(box.width - w) / 2}px;top:0;width:${w}px;height:${h}px`;
      };
      pic.append(marks);
      if (img.complete) place(); else img.addEventListener("load", place, { once: true });
      marks.place = place;
    }
  };
  f.relayout = () => { for (const { pic } of Object.values(pictures)) pic.querySelector(".pair-marks")?.place?.(); };
  if (pictures.before && pictures.after) {
    // After paint, so stepping stays quick; a frame gone by then is left alone
    requestAnimationFrame(() => setTimeout(async () => {
      result = await compareShots(pictures.before.shot, pictures.after.shot);
      if (f.isConnected) paint();
    }));
  }
  return f;
}
addEventListener("resize", () => $("view").querySelector(".pair-frame")?.relayout?.());

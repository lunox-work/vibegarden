// ---------- Motion helpers -------------------------------------------------------------------
// Morph: a same-document view transition. The replay frame and the
// sidebar cross-fade; the step title swaps in place. Without support, the
// update simply happens
const canMorph = !!document.startViewTransition && !reduceMotion;
// A choice made while a morph is still waiting to run replaces its update,
// so the last key press wins rather than landing under an older step
let pending = null;
function morph(update) {
  if (!canMorph || document.hidden) return update();
  if (pending) { pending = update; return; }
  pending = update;
  const vt = document.startViewTransition(() => { const run = pending; pending = null; run(); });
  vt.finished.catch(() => {});
  vt.ready.catch(() => {});
}
// Glide: one highlight per list that slides to the current row instead of
// rows lighting up and going dark. Rows that are still unfolding move it
// along with them for a moment
function glide(box, target, { axis = "y", follow = 380 } = {}) {
  if (!box) return;
  let ind = box.querySelector(":scope > .glide");
  if (!ind) { ind = document.createElement("span"); ind.className = "glide " + axis; ind.setAttribute("aria-hidden", "true"); box.prepend(ind); }
  const place = () => {
    if (!target || !target.isConnected || !target.getClientRects().length) { ind.style.opacity = "0"; return; }
    const fresh = ind.style.opacity !== "1";
    if (fresh) ind.style.transition = "none";
    // Measured against the box itself, whatever sits between them
    const b = box.getBoundingClientRect(), t = target.getBoundingClientRect();
    const x = t.left - b.left - box.clientLeft + box.scrollLeft, y = t.top - b.top - box.clientTop + box.scrollTop;
    ind.style.transform = `translate(${x}px,${y}px)`;
    ind.style.width = t.width + "px";
    if (axis === "y") ind.style.height = t.height + "px";
    if (fresh) { void ind.offsetWidth; ind.style.transition = ""; }
    ind.style.opacity = "1";
  };
  place();
  const end = performance.now() + (reduceMotion ? 0 : follow);
  cancelAnimationFrame(ind._raf);
  const tick = () => { place(); if (performance.now() < end) ind._raf = requestAnimationFrame(tick); };
  ind._raf = requestAnimationFrame(tick);
}

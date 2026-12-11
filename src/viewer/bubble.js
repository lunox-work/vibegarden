// The bubble: Vibegarden's way in from the app's own pages. The Vite plugin
// adds <script src="/vibegarden/bubble.js" defer> to the app's HTML while it
// serves (never in a build). A button, bottom right, opens a panel with the
// changes recorded before and after, the broken tests and the counts, read
// from /vibegarden/status.json; a change that finished since this browser
// last looked is announced beside it. It draws inside a shadow root, so the
// app's styles and its own can't touch each other, and sets every piece of
// text with textContent: names and labels come from files an agent wrote.
// While the agent records a side of a change, the button's ring pulses and
// the line beside it says so; the first time it runs in a browser with no
// change recorded yet, it greets once, and the empty panel offers a first
// prompt to copy. It draws nothing in a browser driven by automation (Vibegarden's own runs,
// the app's Playwright or Cypress tests), so it is never in a recording
(() => {
  "use strict";
  const script = document.currentScript;
  if (!script || !window.customElements || customElements.get("vibegarden-bubble")) return;
  const read = (area, key) => { try { return window[area].getItem(key); } catch { return null; } };
  const write = (area, key, value) => { try { window[area].setItem(key, value); } catch {} };
  if (read("localStorage", "vibegarden:bubble") !== "show" && (navigator.webdriver || window.Cypress)) return;
  if (read("sessionStorage", "vibegarden:bubble") === "hidden") return;
  customElements.define("vibegarden-bubble", class extends HTMLElement {});

  const base = new URL(".", script.src), SEEN = "vibegarden:bubble:seen";
  const GREETING = "Vibegarden is set up. Ask your coding agent for a change and it shows up here.";
  const TRY = "Make one small change a visitor can see on the home page, your pick, and show it to me before and after.";
  const changeUrl = (id) => new URL(`change/${encodeURIComponent(id)}`, base).href;
  const testUrl = (id) => `${base.href}#open=${encodeURIComponent(id)}`;
  const host = document.createElement("vibegarden-bubble"), root = host.attachShadow({ mode: "open" });
  root.innerHTML = `<style>
:host{all:initial;position:fixed;right:18px;bottom:18px;z-index:2147483647;font:13px/1.4 ui-sans-serif,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:var(--ink);--paper:#f4f0e6;--panel:#f6f2e8;--ink:#1f2a23;--muted:#5a645b;--line:#cfc8b6;--green:#3f6d4b;--red:#a8604e;--accent:#4d55a7;--hover:#e8e4d6;--moss:#33402f;--on-ink:#f6f1e4;--shade:#1f2a23;--pending:#e1e6d0}
:host([data-theme=night]){--paper:#161e19;--panel:#19221c;--ink:#e3e8de;--muted:#95a197;--line:#2e3a32;--green:#7fbf8e;--red:#e0866f;--accent:#aab4ff;--hover:#25302a;--moss:#c9d4c0;--on-ink:#131a16;--shade:#000;--pending:#3c4a3f}
*{box-sizing:border-box}
button{font:inherit;cursor:pointer}
.b{position:relative;display:grid;place-items:center;width:44px;height:44px;padding:0;border:1px solid var(--line);border-radius:50%;background:var(--paper);color:var(--moss);box-shadow:0 10px 26px -12px color-mix(in srgb,var(--shade) 60%,transparent);transition:transform .16s cubic-bezier(.23,1,.32,1)}
.b:active{transform:scale(.94)}
.b svg{width:21px;height:21px}
.n{position:absolute;top:-5px;right:-5px;min-width:18px;height:18px;padding:0 5px;border-radius:9px;background:var(--red);color:#fff;font-size:11px;font-weight:600;line-height:18px;text-align:center}
.n:empty{display:none}
.b.fresh::after,.b.rec::after{content:"";position:absolute;inset:-5px;border:2px solid var(--accent);border-radius:50%;animation:ring 1.8s ease-out infinite}
.b.rec::after{animation-duration:1.2s}
@keyframes ring{from{opacity:.9;transform:scale(.9)}to{opacity:0;transform:scale(1.3)}}
.say{position:absolute;right:54px;bottom:5px;display:flex;align-items:center;gap:8px;width:max-content;max-width:min(380px,calc(100vw - 90px));min-height:34px;padding:6px 6px 6px 13px;border:1px solid var(--line);border-radius:17px;background:var(--paper);box-shadow:0 10px 26px -12px color-mix(in srgb,var(--shade) 60%,transparent)}
.say.quiet{padding-right:13px}
.say span{display:-webkit-box;min-width:0;overflow:hidden;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow-wrap:anywhere}
.say a{flex:none;color:var(--accent);font-weight:600;text-decoration:none;white-space:nowrap}
.x{width:24px;height:24px;flex:none;padding:0;border:0;border-radius:50%;background:transparent;color:var(--muted);font-size:16px;line-height:1}
.p{position:absolute;right:0;bottom:56px;width:330px;max-height:min(480px,calc(100vh - 96px));overflow:auto;padding:13px 10px 10px;border:1px solid var(--line);border-radius:12px;background:var(--panel);box-shadow:0 26px 54px -26px color-mix(in srgb,var(--shade) 66%,transparent)}
[hidden]{display:none!important}
h2{margin:0 6px 2px;font:400 19px/1.2 Georgia,"Iowan Old Style",serif}
h3{margin:12px 6px 2px;color:var(--muted);font-size:11.5px;font-weight:600}
.c,.e{margin:0 6px 6px;color:var(--muted);font-size:12.5px}
.r{display:grid;grid-template-columns:10px minmax(0,1fr);column-gap:9px;padding:6px;border-radius:6px;color:inherit;text-decoration:none}
.r:hover{background:var(--hover)}
.r b{overflow:hidden;font-weight:500;text-overflow:ellipsis;white-space:nowrap}
.r.s b{display:-webkit-box;white-space:normal;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow-wrap:anywhere}
.r small{grid-column:2;color:var(--muted);font-size:11.5px}
.g{width:10px;height:10px;margin-top:4px;border-radius:50%;background:var(--green)}
.g.failed{background:var(--red)}
.g.pending{border:1px dashed var(--moss);background:var(--pending)}
.more{display:block;margin:2px 6px;color:var(--accent);font-size:12.5px;text-decoration:none}
.try{margin:2px 6px 4px;padding:6px 12px;border:1px solid var(--line);border-radius:999px;background:var(--paper);color:var(--accent);font-size:12.5px;font-weight:600}
.try.done{color:var(--ink)}
textarea{display:block;width:calc(100% - 12px);min-height:70px;margin:6px 6px 2px;padding:8px;border:1px solid var(--line);border-radius:6px;background:var(--paper);color:var(--ink);font:inherit;font-size:12.5px;resize:none}
.f{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:12px;padding:10px 6px 0;border-top:1px solid var(--line)}
.go{padding:7px 14px;border-radius:999px;background:var(--moss);color:var(--on-ink);font-size:12.5px;text-decoration:none}
.h{padding:6px;border:0;background:transparent;color:var(--muted);font-size:12.5px}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
@media(hover:hover){.x:hover,.h:hover,.try:hover{background:var(--hover);color:var(--ink)}}
@media(prefers-reduced-motion:reduce){.b{transition:none}.b.fresh::after,.b.rec::after{animation:none}}
@media(max-width:480px){:host{right:12px;bottom:12px}.p{position:fixed;left:10px;right:10px;bottom:68px;width:auto}
.say{display:grid;grid-template-columns:minmax(0,1fr) auto;column-gap:8px;row-gap:3px;padding-bottom:8px}.say span{grid-row:1}.say .x{grid-row:1;grid-column:2}.say a{grid-row:2;grid-column:1}}
</style><div class="p" id="p" role="dialog" aria-label="Vibegarden" hidden></div><div class="say" hidden><span></span><a></a><button type="button" class="x" aria-label="Dismiss">×</button></div><button type="button" class="b" aria-controls="p" aria-expanded="false" aria-label="Vibegarden" title="Vibegarden"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 15.5C4.5 8.6 8.8 4.3 15.8 4.2c0 7-4.4 11.3-11.3 11.3z"/><path d="M4.5 15.5 11 9"/></svg><span class="n" aria-hidden="true"></span></button>`;
  const $ = (s) => root.querySelector(s), button = $(".b"), panel = $(".p"), say = $(".say");
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  // Day or night as the garden was last set in this browser, else the system's
  const dark = matchMedia("(prefers-color-scheme: dark)");
  const theme = () => { const t = read("localStorage", "vibegarden:theme"); host.dataset.theme = t === "night" || t === "day" ? t : dark.matches ? "night" : "day"; };
  theme();
  addEventListener("storage", (e) => { if (e.key === "vibegarden:theme") theme(); });
  dark.addEventListener?.("change", theme);

  const word = (side) => (side.complete === false ? "incomplete" : side.status === "passed" ? "Works" : side.status === "failed" ? "Broken" : "incomplete");
  const line = (c) => (!c.after ? (c.before.complete === false ? `Before: ${word(c.before)}` : `Before: ${word(c.before)} · waiting for its after side`) : `Before: ${word(c.before)} · After: ${word(c.after)}`);
  const glyph = (c) => (!c.after || c.after.complete === false ? "pending" : c.after.status === "failed" ? "failed" : "");
  const counts = ({ works: w, broken: b, pending: p }) => `${w} work${w === 1 ? "s" : ""} · ${b} broken · ${p} pending`;
  const row = (href, cls, title, sub) => { const a = el("a", "r"); a.href = href; a.append(el("i", "g " + cls), el("b", null, title), el("small", null, sub)); return a; };

  let data = null, filled = null, fresh = null, greet = false, recording = null, tried = "", open = false, seen = read("localStorage", SEEN);
  // A change finished since this browser last looked. The first visit
  // remembers what is there without announcing it, and greets when there is
  // nothing yet: once, since it leaves SEEN set
  function notice() {
    recording = data.recording ?? null;
    const newest = data.changes.filter((c) => c.after?.at).sort((a, b) => (a.after.at < b.after.at ? 1 : -1))[0];
    if (seen === null) { greet = !data.changes.length; seen = newest?.after.at ?? ""; write("localStorage", SEEN, seen); return; }
    if (newest && newest.after.at > seen) { fresh = newest; greet = false; }
  }
  function markSeen() {
    greet = false;
    if (!fresh) return;
    seen = fresh.after.at;
    write("localStorage", SEEN, seen);
    fresh = null;
  }
  // One line beside the button: a recording under way, else a finished
  // change, else the greeting
  function draw() {
    const broken = data?.counts.broken ?? 0;
    $(".n").textContent = broken ? String(broken) : "";
    button.classList.toggle("rec", !!recording);
    button.classList.toggle("fresh", !!fresh && !recording);
    button.setAttribute("aria-label", recording ? "Vibegarden: recording a change" : fresh ? "Vibegarden: a change was recorded" : "Vibegarden");
    const text = recording ? `Recording ${recording.side === "after" ? "after" : "before"} the change: ${recording.name}`
      : fresh ? `Change recorded: ${fresh.name}` : greet ? GREETING : null;
    say.hidden = !text || open;
    if (text) {
      $(".say span").textContent = text;
      const a = $(".say a");
      a.hidden = !fresh || !!recording;
      if (fresh) { a.textContent = "Watch before and after"; a.href = changeUrl(fresh.id); }
      $(".x").hidden = !!recording;
      say.classList.toggle("quiet", !!recording);
    }
    if (open) fill();
  }
  // Copy a prompt to try: the clipboard, else the prompt in a box, selected
  async function copyTry() {
    try {
      if (!navigator.clipboard?.writeText) throw new Error("no clipboard");
      await navigator.clipboard.writeText(TRY);
      tried = "copied";
      setTimeout(() => { if (tried === "copied") { tried = ""; fill(); } }, 2000);
    } catch { tried = "box"; }
    fill();
    if (tried === "box") { const area = panel.querySelector("textarea"); area?.focus(); area?.select(); }
  }
  function fill() {
    const key = JSON.stringify([data, tried]);
    if (key === filled) return;
    filled = key;
    const focused = root.activeElement?.getAttribute("href") ?? root.activeElement?.className;
    panel.textContent = "";
    panel.append(el("h2", null, "Vibegarden"));
    if (data) panel.append(el("p", "c", data.stage ?? counts(data.counts)));
    const changes = data?.changes ?? [], broken = data?.broken ?? [];
    panel.append(el("h3", null, "Changes"));
    if (!changes.length) {
      panel.append(el("p", "e", "No changes recorded yet. Ask your coding agent for a change."));
      const copy = el("button", "try" + (tried === "copied" ? " done" : ""), tried === "copied" ? "Copied" : "Copy a prompt to try");
      copy.type = "button";
      copy.onclick = copyTry;
      panel.append(copy);
      if (tried === "box") {
        const area = el("textarea");
        area.readOnly = true;
        area.value = TRY;
        area.setAttribute("aria-label", "A prompt to try");
        panel.append(area, el("p", "e", `Press ${/Mac/.test(navigator.platform) ? "⌘" : "Ctrl"}+C to copy`));
      }
    }
    for (const c of changes.slice(0, 5)) panel.append(row(changeUrl(c.id), glyph(c), c.name, line(c)));
    if (changes.length > 5) { const a = el("a", "more", "See the rest in the garden"); a.href = base.href; panel.append(a); }
    panel.append(el("h3", null, "Broken"));
    if (!broken.length) panel.append(el("p", "e", "Nothing is broken."));
    // A test is named by its sentence, as in the garden: two lines of it, the whole on hover
    for (const t of broken.slice(0, 5)) {
      const a = row(testUrl(t.node), "failed", t.name, [t.page, t.journey].filter(Boolean).join(" · "));
      a.classList.add("s");
      a.title = t.name;
      panel.append(a);
    }
    if (broken.length > 5) { const a = el("a", "more", `${broken.length - 5} more in the garden`); a.href = base.href; panel.append(a); }
    const foot = el("div", "f"), go = el("a", "go", "Open the garden"), hide = el("button", "h", "Hide");
    go.href = base.href;
    hide.type = "button";
    hide.title = "Hide in this tab";
    hide.onclick = () => { write("sessionStorage", "vibegarden:bubble", "hidden"); clearInterval(timer); host.remove(); };
    foot.append(go, hide);
    panel.append(foot);
    // A refresh while the panel is open keeps the focus where it was
    const again = focused && [...panel.querySelectorAll("a,button")].find((e) => (e.getAttribute("href") ?? e.className) === focused);
    if (again) again.focus();
  }
  function setOpen(next, { back = false } = {}) {
    open = next;
    button.setAttribute("aria-expanded", String(open));
    panel.hidden = !open;
    if (open) { markSeen(); filled = null; draw(); panel.querySelector("a,button")?.focus(); refresh(); }
    else { draw(); if (back) button.focus(); }
  }
  async function refresh() {
    try {
      const answer = await fetch(new URL("status.json", base), { cache: "no-store" });
      if (!answer.ok) return;
      data = await answer.json();
    } catch { return; } // the dev server restarting: keep what we had
    notice();
    draw();
  }

  button.onclick = () => setOpen(!open);
  $(".x").onclick = () => { markSeen(); draw(); };
  $(".say a").onclick = markSeen;
  panel.addEventListener("click", (e) => { if (fresh && e.target.closest?.("a")?.href === changeUrl(fresh.id)) markSeen(); });
  document.addEventListener("pointerdown", (e) => { if (open && !e.composedPath().includes(host)) setOpen(false); }, true);
  document.addEventListener("keydown", (e) => { if (open && e.key === "Escape") setOpen(false, { back: true }); });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") refresh(); });
  // Every 2 s, so a recording shows while it runs; a short one can be missed
  const timer = setInterval(() => { if (document.visibilityState === "visible") refresh(); }, 2000);
  const mount = () => { document.body.append(host); refresh(); };
  if (document.body) mount();
  else addEventListener("DOMContentLoaded", mount, { once: true });
})();

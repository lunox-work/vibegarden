// The parts of a page picture: what is where on the screen the browser just
// saved, and where in the code each part is written when the app says so.
// Taken right after the screenshot, in the same state, so a box is also a
// rectangle of the picture (pictures are taken at scale 1).
// Spec: docs/specs/2026-12-10-point-and-ask-design.md
import { existsSync } from "node:fs";
import { SourceMap } from "node:module";
import { isAbsolute, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { PART_CAP, cleanElements } from "./notes.mjs";

// Runs in the page. Self-contained: Playwright sends its source text, and
// the live frame's proxy puts it in each page it serves (src/host/frame.mjs)
export function collectParts(cap) {
  const vw = innerWidth, vh = innerHeight;
  const CONTROL = new Set(["a", "button", "input", "select", "textarea", "summary", "label"]);
  const CONTROL_ROLE = /^(?:button|link|tab|checkbox|radio|switch|menuitem|option|textbox|searchbox|combobox|slider)$/;
  const STRONG = new Set(["h1", "h2", "h3", "h4", "h5", "h6", "img", "svg", "video", "picture"]);
  const SHAPE = new Set(["header", "nav", "main", "footer", "aside", "form", "section", "article", "dialog", "ul", "ol", "li", "table", "p"]);
  const SHAPE_ROLE = /^(?:heading|img|dialog|alert|navigation|banner|main|contentinfo|form|region|list|listitem|tablist|tabpanel|table)$/;
  const SKIP = new Set(["script", "style", "noscript", "template", "head", "meta", "link", "br", "wbr", "iframe", "slot"]);
  const IMPLICIT = { a: "link", button: "button", h1: "heading", h2: "heading", h3: "heading", h4: "heading", h5: "heading", h6: "heading", img: "img", nav: "navigation", main: "main", form: "form", dialog: "dialog", ul: "list", ol: "list", li: "listitem", select: "combobox", textarea: "textbox", table: "table" };
  const INPUT = { checkbox: "checkbox", radio: "radio", range: "slider", search: "searchbox", button: "button", submit: "button", reset: "button" };
  const squash = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
  const roleOf = (el, tag) => el.getAttribute("role") || (tag === "input" ? INPUT[el.type] ?? "textbox" : tag === "a" && !el.hasAttribute("href") ? null : IMPLICIT[tag] ?? null);
  function nameOf(el, tag) {
    const label = el.getAttribute("aria-label") || el.getAttribute("alt") || el.getAttribute("title") || el.getAttribute("placeholder");
    if (label) return squash(label);
    const by = el.getAttribute("aria-labelledby");
    if (by) { const text = by.split(/\s+/).map((id) => document.getElementById(id)?.innerText ?? "").join(" "); if (squash(text)) return squash(text); }
    if (tag === "input" || tag === "select" || tag === "textarea") {
      const own = el.labels?.[0]?.innerText;
      return squash(own || el.getAttribute("name") || "");
    }
    return squash(el.innerText).slice(0, 120);
  }
  // A container is named by its label, or by its one top heading ("Team"
  // for a card); its run-together text would only blur the parts in it
  function containerName(el) {
    const label = el.getAttribute("aria-label");
    if (label) return squash(label);
    const heads = [...el.querySelectorAll("h1,h2,h3,h4,h5,h6,[role=heading]")].map((h) => ({ h, level: +(h.getAttribute("aria-level") || h.tagName[1]) || 2 }));
    const top = Math.min(...heads.map((x) => x.level));
    const at = heads.filter((x) => x.level === top);
    return at.length === 1 ? squash(at[0].h.innerText).slice(0, 120) : "";
  }
  const ownText = (el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
  const fiberKey = (el) => Object.keys(el).find((k) => k.startsWith("__reactFiber$"));
  const typeName = (type) => (typeof type === "function" ? type.displayName || type.name : type && typeof type === "object" ? type.displayName || typeName(type.render) || typeName(type.type) : null) || null;
  // Where in the code: an attribute an app's tagger wrote, lovable-tagger's
  // record on the node, or React's development source on its fiber
  function sourceOf(el) {
    const lov = el.getAttribute("data-lov-id");
    const m = lov && /^(.+?):(\d+)(?::\d+)?$/.exec(lov);
    if (m) return { file: m[1], line: +m[2], component: el.getAttribute("data-lov-name") || el.getAttribute("data-component-name"), from: "attributes" };
    const path = el.getAttribute("data-component-path") || el.getAttribute("data-component-file");
    if (path) return { file: path, line: +el.getAttribute("data-component-line") || null, component: el.getAttribute("data-component-name"), from: "attributes" };
    const tagged = el[Symbol.for("__jsxSource__")];
    if (tagged?.fileName) return { file: tagged.fileName, line: tagged.lineNumber ?? null, component: null, from: "tagger" };
    const key = fiberKey(el), fiber = key && el[key];
    if (!fiber) return null;
    const component = typeName(fiber._debugOwner?.type);
    const place = placeOf(fiber);
    return place ? { ...place, component, from: "react" } : component ? { component, from: "react" } : null;
  }
  // Where a fiber's element was written: React 18's development source, or
  // React 19's creation stack, whose first frame in the app's own modules
  // is mapped to its source in Node
  function placeOf(fiber) {
    const src = fiber._debugSource;
    if (src?.fileName) return { file: src.fileName, line: src.lineNumber ?? null };
    const frames = String(fiber._debugStack?.stack ?? "").split("\n").slice(1);
    for (const frame of frames) {
      const m = /\(?((?:https?:)\/\/[^\s()]+?):(\d+):(\d+)\)?\s*$/.exec(frame);
      if (!m || /\/node_modules\/|\/\.vite|\/deps\/|\/@vite\/|\/@react-refresh/.test(m[1])) continue;
      if (new URL(m[1]).origin !== location.origin) break;
      return { url: m[1], line: +m[2], col: +m[3] };
    }
    return null;
  }
  // A part that is a whole component, the outermost element its owner
  // renders (a shared Button's <button>), is changed for this part alone
  // where the component is used: the owner's own place, in the component
  // that uses it. Null for any other part
  function useOf(el) {
    const key = fiberKey(el), fiber = key && el[key], owner = fiber?._debugOwner;
    if (!owner || typeof owner.tag !== "number") return null;
    let f = fiber.return;
    for (let i = 0; f && i < 80 && f !== owner && f !== owner.alternate; i++, f = f.return) {
      // Another element, or the root, before the owner: the part sits
      // inside the component (or was handed to it as children)
      if (f.tag === 3 || f.stateNode instanceof Element) return null;
    }
    if (!f || (f !== owner && f !== owner.alternate)) return null;
    const place = placeOf(owner);
    return place ? { ...place, component: typeName(owner._debugOwner?.type) } : null;
  }
  const found = [];
  const index = new Map();
  const walk = (el, depth) => {
    if (found.length > 4000) return;
    const tag = el.tagName.toLowerCase();
    if (SKIP.has(tag)) return;
    const style = getComputedStyle(el);
    if (style.display === "none") return;
    const r = el.getBoundingClientRect();
    const x0 = Math.max(0, r.left), y0 = Math.max(0, r.top), x1 = Math.min(vw, r.right), y1 = Math.min(vh, r.bottom);
    const shown = style.visibility !== "hidden" && +style.opacity !== 0 && r.width >= 4 && r.height >= 4 && x1 - x0 >= 4 && y1 - y0 >= 4;
    if (shown) {
      const role = roleOf(el, tag);
      const source = sourceOf(el);
      const control = CONTROL.has(tag) || CONTROL_ROLE.test(role ?? "");
      // A component's outermost element starts it: its owner differs from
      // its parent's
      const parentSource = el.parentElement && sourceOf(el.parentElement);
      const starts = !!source?.component && source.component !== parentSource?.component;
      const rank = control ? 5 : STRONG.has(tag) || role === "heading" || role === "img" ? 4 : ownText(el) ? 3 : SHAPE.has(tag) || SHAPE_ROLE.test(role ?? "") ? 2 : starts ? 2 : 0;
      if (rank) {
        found.push({ el, order: found.length, rank, depth, box: [Math.round(x0), Math.round(y0), Math.round(x1 - x0), Math.round(y1 - y0)], tag, role, name: rank >= 3 ? nameOf(el, tag) : containerName(el), source, use: useOf(el), starts });
      }
    }
    // A picture's insides and a control's are the picture and the control
    if (tag === "svg" || CONTROL.has(tag)) return;
    for (const child of el.children) walk(child, depth + 1);
  };
  if (document.body) walk(document.body, 0);
  // A wrapper with the same box as a part around it adds nothing: keep the
  // higher kind, the outer one on a tie (it starts the component)
  const byBox = new Map();
  for (const f of found) {
    const k = f.box.join(",");
    const had = byBox.get(k);
    if (!had || f.rank > had.rank || (f.rank === had.rank && f.starts && !had.starts)) byBox.set(k, f);
  }
  let kept = [...byBox.values()];
  const more = Math.max(0, kept.length - cap);
  if (more) kept = kept.sort((a, b) => b.rank - a.rank || a.order - b.order).slice(0, cap);
  kept.sort((a, b) => a.order - b.order);
  kept.forEach((f, i) => index.set(f.el, i));
  const tally = {};
  const items = kept.map((f) => {
    let up = f.el.parentElement, parent;
    while (up && parent === undefined) { parent = index.get(up); up = up.parentElement; }
    const item = { box: f.box, tag: f.tag };
    if (parent !== undefined) item.parent = parent;
    if (f.role) item.role = f.role;
    if (f.name) item.name = f.name;
    if (f.source) {
      if (f.source.url) Object.assign(item, { url: f.source.url, col: f.source.col });
      else if (f.source.file) item.file = f.source.file;
      if (f.source.line) item.line = f.source.line;
      if (f.source.component) item.component = f.source.component;
      tally[f.source.from] = (tally[f.source.from] ?? 0) + 1;
    }
    if (f.use) {
      item.use = f.use.url ? { url: f.use.url, line: f.use.line, col: f.use.col } : { file: f.use.file, line: f.use.line };
      if (f.use.component) item.use.component = f.use.component;
    }
    return item;
  });
  const from = Object.entries(tally).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  return { viewport: [vw, vh], from, more, items };
}

// A source file as a path inside the repository, or null for one outside
// it (a library's own code). Dev servers report absolute paths, file URLs
// or paths from the server's root ("/src/App.tsx", which may be the app's
// folder inside the repository). `root` is the repository, or
// [repository, app folder]
export function codePath(file, root) {
  if (!file || typeof file !== "string") return null;
  const [repo, ...more] = [root].flat().filter(Boolean);
  let path = file.replace(/[?#].*$/, "").replace(/^\/@fs(?=\/)/, "");
  if (/^file:/.test(path)) { try { path = fileURLToPath(path); } catch { return null; } }
  if (/(?:^|[\\/])node_modules[\\/]/.test(path)) return null;
  if (!isAbsolute(path)) return path.replace(/\\/g, "/").replace(/^\.\//, "");
  if (!repo) return null;
  const inside = (abs) => { const rel = relative(repo, abs); return rel && !rel.startsWith("..") && !isAbsolute(rel) ? rel.split(sep).join("/") : null; };
  if (inside(path)) return inside(path);
  // "/src/App.tsx" from the dev server's root
  for (const base of [...more, repo]) if (existsSync(join(base, path))) return inside(join(base, path));
  return null;
}

// Where a React 19 stack frame points, in the module's own source: the dev
// server's module carries an inline source map. One fetch per module a run.
// get(url) gives the module's text, or null; it decides which addresses
// may be read
const sourceMaps = new Map();
async function mapperFor(get, url) {
  if (!sourceMaps.has(url)) {
    if (sourceMaps.size > 400) sourceMaps.clear();
    sourceMaps.set(url, (async () => {
      const text = await get(url);
      const m = text && /\/\/# sourceMappingURL=data:application\/json;(?:charset=[\w-]+;)?base64,([A-Za-z0-9+/=]+)\s*$/.exec(text);
      return m ? new SourceMap(JSON.parse(Buffer.from(m[1], "base64").toString("utf8"))) : null;
    })().catch(() => null));
  }
  const map = await sourceMaps.get(url);
  // A module that couldn't be read is asked again next time
  if (!map) sourceMaps.delete(url);
  return map;
}
async function mapStackSources(get, raw) {
  for (const place of (raw?.items ?? []).flatMap((item) => [item, item.use]).filter(Boolean)) {
    if (!place.url) continue;
    const { url, line, col } = place;
    delete place.url; delete place.col; delete place.line;
    const map = await mapperFor(get, url);
    const entry = map?.findEntry(line - 1, col - 1);
    if (!entry?.originalSource) continue;
    const source = new URL(entry.originalSource, url);
    place.file = source.protocol === "file:" ? fileURLToPath(source) : decodeURIComponent(source.pathname);
    place.line = entry.originalLine + 1;
  }
  return raw;
}

// A collected map with its paths made relative, then cleaned like any map.
// A part's place of use is kept only in the app's own code, and only when
// it says more than the part's own place
export function tidyElements(raw, root) {
  if (!raw?.items) return null;
  const tidy = (place) => {
    delete place.url; delete place.col;
    const file = place.file && codePath(place.file, root);
    if (file) place.file = file;
    else { delete place.file; delete place.line; }
  };
  for (const item of raw.items) {
    tidy(item);
    if (!item.use) continue;
    tidy(item.use);
    if (!item.use.file || (item.use.file === item.file && item.use.line === item.line)) delete item.use;
  }
  return cleanElements(raw);
}

// The parts of what `page` shows now, or null when they can't be read. A
// failure here never costs the picture
export async function recordElements(page, root) {
  try {
    const get = async (url) => { const r = await page.context().request.get(url, { timeout: 5000 }); return r.ok() ? r.text() : null; };
    return await resolveParts(await page.evaluate(collectParts, PART_CAP), root, get);
  } catch {
    return null;
  }
}

// Parts collected elsewhere (the live frame), placed in the code: get(url)
// reads a module, as for mapStackSources
export async function resolveParts(raw, root, get) {
  return tidyElements(await mapStackSources(get, raw), root);
}

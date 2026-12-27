// What a person sees on a page, part by part, taken as it is frozen
// (change-capture.mjs): its words, controls, pictures, boxes with a look of
// their own and landmarks, each with its place and the styles that show. A
// wrapper that only lays things out isn't one, so what stands in it belongs
// to the part round it, and wrapping something changes nothing here.
// change-match.mjs compares two of these.
// Spec: docs/specs/2026-12-16-named-changes-design.md

// Runs in the page, in the same turn as the copy. Self-contained: its source
// text is sent. Returns { styles, parts }: parts in page order, the first the
// page itself, each { k: kind, p: parent, b: [x, y, w, h], s: style, x?: its
// words, n?: its label, id?, i?: a picture's address, l?: a field's <label>,
// t?: words in its line with a style of their own, e?: what ::before and
// ::after draw in it, c?: the column of a table it is in, w?: its whole size
// where the box it scrolls in cuts it, v?: not seen, 1 under something, 2
// scrolled out of the box it is in }. A style's m, where it has any, is what is rarer
export function partsIn({ width, tallest }) {
  const LAND = { HEADER: "header", NAV: "nav", FOOTER: "footer", MAIN: "main", ASIDE: "aside", SECTION: "section", ARTICLE: "article", FORM: "form", DIALOG: "dialog", LI: "item", TABLE: "table", TR: "row" };
  const ROLE = { banner: "header", navigation: "nav", contentinfo: "footer", main: "main", complementary: "aside", region: "section", form: "form", search: "form", dialog: "dialog", alertdialog: "dialog", listitem: "item", table: "table", row: "row", button: "button", tab: "button", switch: "field", checkbox: "field", radio: "field", combobox: "field", textbox: "field", searchbox: "field", slider: "field", link: "link", heading: "heading", img: "picture" };
  const PICTURE = new Set(["IMG", "SVG", "CANVAS", "VIDEO", "PICTURE", "IFRAME"]), FIELD = new Set(["INPUT", "SELECT", "TEXTAREA"]);
  const SKIP = new Set(["SCRIPT", "STYLE", "LINK", "META", "BASE", "OBJECT", "EMBED", "TEMPLATE", "NOSCRIPT", "HEAD", "BR", "WBR", "OPTION", "OPTGROUP", "SOURCE", "TRACK"]);
  // Words set inside a line of others are part of that line
  const INLINE = new Set(["SPAN", "B", "STRONG", "EM", "I", "SMALL", "SUP", "SUB", "MARK", "CODE", "U", "S", "ABBR", "TIME", "KBD", "Q", "CITE", "DEL", "INS", "VAR", "FONT"]);
  // What a web component shows is in a tree of its own, and what the page gave
  // it is drawn in the slot that shows it (window.__vibegardenShadow:
  // change-capture.mjs). kids: what stands in an element as it is drawn. A
  // slot with no box of its own is as if it weren't there
  const shadowOf = window.__vibegardenShadow ?? ((el) => el.shadowRoot), pierced = (window.__vibegardenAll?.(document) ?? [...document.querySelectorAll("*")]).some(shadowOf);
  const slotted = (node) => (node.localName === "slot" && node.assignedNodes().length ? node.assignedNodes() : [...node.childNodes]);
  const kids = (el) => (!pierced ? [...el.childNodes] : (shadowOf(el) ? [...shadowOf(el).childNodes] : slotted(el)).flatMap(function own(node) { return node.localName === "slot" && getComputedStyle(node).display === "contents" ? slotted(node).flatMap(own) : [node]; }));
  // Words as they are drawn, those a component shows among them
  const drawn = (node) => (node.nodeType === 3 ? node.textContent : node.nodeType !== 1 || SKIP.has(node.tagName.toUpperCase()) || getComputedStyle(node).display === "none" ? "" : kids(node).map(drawn).join(getComputedStyle(node).display.startsWith("inline") ? "" : " "));
  const holds = (el) => pierced && (!!shadowOf(el) || el.localName === "slot" || [...el.querySelectorAll("*")].some((one) => one.localName === "slot" || shadowOf(one)));
  const squash = (text) => String(text ?? "").replace(/\s+/g, " ").trim().slice(0, 400);
  // One colour however it is written: oklch(…), color-mix(…), rgb(…)
  const tints = new Map(), brush = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  function tint(colour) {
    if (/^rgb\(/.test(colour) || !brush) return colour;
    if (!tints.has(colour)) {
      const of = /^rgba\((\d+), (\d+), (\d+), ([\d.]+)\)$/.exec(colour);
      if (of) tints.set(colour, `rgba(${of[1]}, ${of[2]}, ${of[3]}, ${Math.round(of[4] * 100) / 100})`);
      else {
        brush.clearRect(0, 0, 1, 1); brush.fillStyle = "#000"; brush.fillStyle = colour; brush.fillRect(0, 0, 1, 1);
        const [r, g, b, a] = brush.getImageData(0, 0, 1, 1).data;
        tints.set(colour, a === 255 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${Math.round(a / 2.55) / 100})`);
      }
    }
    return tints.get(colour);
  }
  const clear = (colour) => /^rgba\(.*, 0\)$|^transparent$|\/ 0\)$/.test(colour);
  // Without the layers nobody sees
  const shadow = (said) => (said === "none" ? "" : said.split(/,(?![^(]*\))/).map((one) => one.trim()).map((one) => { const colour = /^[\w-]+\([^)]*\)/.exec(one)?.[0] ?? ""; return clear(tint(colour)) ? "" : tint(colour) + one.slice(colour.length); }).filter(Boolean).join(", "));
  const px = (value) => Math.round(parseFloat(value) * 10) / 10 || 0;
  const styles = [], numbers = new Map(), parts = [];
  // round: the corners of what cuts it to its own shape. ink: the words' colour,
  // where they are a field's hint and not its value
  // veil: what a wrapper that is no part does to all in it: { o: how faint, filter }
  let veil = { o: 1, filter: "" };
  function styleOf(css, [wide, high] = [px(css.width), px(css.height)], round = 0, ink = css.color) {
    // No corner is rounder than half the shorter side
    const most = Math.min(wide, high) / 2 || Infinity, corner = (v) => Math.min(most, /%/.test(v) ? parseFloat(v) * Math.min(wide, high) / 100 : parseFloat(v) || 0), kinds = [...new Set(["Top", "Right", "Bottom", "Left"].map((s) => (px(css[`border${s}Width`]) ? css[`border${s}Style`] : "none")))].filter((v) => v !== "none" && v !== "solid").join(" ");
    // A picture seen through the words is their colour, and no background
    const through = (css.backgroundClip || css.webkitBackgroundClip) === "text" && css.backgroundImage !== "none";
    const sides = ["Top", "Right", "Bottom", "Left"], border = sides.map((s) => (css[`border${s}Style`] === "none" || clear(css[`border${s}Color`]) ? 0 : px(css[`border${s}Width`])));
    const style = {
      f: css.fontFamily.split(",")[0].replace(/["']/g, "").trim(), z: px(css.fontSize), w: Number(css.fontWeight) || 400, c: through ? css.backgroundImage : tint(ink), u: css.textDecorationLine === "none" ? "" : css.textDecorationLine,
      g: clear(css.backgroundColor) ? "" : tint(css.backgroundColor), i: css.backgroundImage === "none" || through ? "" : css.backgroundImage.replace(/url\(["']?([^"')]*)["']?\)/g, "url($1)").replace(/\b(?:rgba?|hsla?|oklch|oklab|lch|lab|color)\([^()]*\)/g, tint),
      b: border, bc: sides.filter((_, n) => border[n]).map((s) => tint(css[`border${s}Color`])).join(" "), r: Math.max(round, Math.round(["TopLeft", "TopRight", "BottomRight", "BottomLeft"].reduce((sum, c) => sum + corner(css[`border${c}Radius`]), 0) * 2.5) / 10), h: shadow(css.boxShadow),
      ...(kinds ? { bk: kinds } : {}),
      o: Math.round((Number(css.opacity) || 1) * veil.o * 100) / 100, d: sides.map((s) => px(css[`padding${s}`])),
    };
    const cut = css.overflowX !== "visible" && style.r > 0, rare = {
      italic: css.fontStyle === "normal" ? "" : "italic", letters: px(css.letterSpacing), lines: px(css.lineHeight), align: /^(?:start|left|-webkit-auto)$/.test(css.textAlign) ? "" : css.textAlign,
      // One only shifted is told by where it stands
      turn: [css.transform.replace(/^matrix\(1, 0, 0, 1, .*\)$/, ""), css.rotate, css.scale].filter((v) => v && v !== "none").join(" "), filter: [veil.filter, css.filter, css.backdropFilter, css.mixBlendMode].filter((v) => v && v !== "none" && v !== "normal").join(" "),
      outline: css.outlineStyle === "none" || !px(css.outlineWidth) || clear(css.outlineColor) ? "" : `${css.outlineWidth} ${css.outlineStyle} ${css.outlineColor}`,
      under: css.textDecorationLine === "none" || (css.textDecorationStyle === "solid" && css.textDecorationColor === css.color && /^(?:auto|from-font)$/.test(css.textDecorationThickness) && css.textUnderlineOffset === "auto") ? "" : `${css.textDecorationStyle} ${css.textDecorationColor === css.color ? "" : tint(css.textDecorationColor)} ${css.textDecorationThickness} ${css.textUnderlineOffset}`,
      mark: css.display !== "list-item" || (css.listStyleType === "none" && css.listStyleImage === "none") ? "" : `${css.listStyleType} ${css.listStyleImage}`,
      caps: css.textTransform !== "none" ? css.textTransform : /small-caps/.test(css.fontVariantCaps) ? "small-caps" : "",
      glow: css.textShadow === "none" ? "" : css.textShadow, shape: [css.clipPath, css.maskImage].filter((v) => v && v !== "none").join(" "), cut: cut ? 1 : 0,
    };
    for (const key of Object.keys(rare)) if (!rare[key]) delete rare[key];
    if (Object.keys(rare).length) style.m = rare;
    const key = JSON.stringify(style);
    if (!numbers.has(key)) { numbers.set(key, styles.length); styles.push(style); }
    return numbers.get(key);
  }
  function printOf(text) { let n = 5381; for (let i = 0; i < text.length; i++) n = ((n * 33) ^ text.charCodeAt(i)) >>> 0; return n.toString(36); }
  const looks = (css) => !clear(css.backgroundColor) || css.backgroundImage !== "none" || css.boxShadow !== "none"
    || ["Top", "Right", "Bottom", "Left"].some((s) => css[`border${s}Style`] !== "none" && parseFloat(css[`border${s}Width`]) > 0 && !clear(css[`border${s}Color`]));
  const inLine = (el) => INLINE.has(el.tagName) && getComputedStyle(el).display === "inline";
  // An icon written as a word in a font that draws it (Material Symbols'
  // "home"), or as a letter no alphabet has: a word as wide as one letter, in
  // another font than what is round it. Nobody reads that word
  // or drawn by CSS alone in an element with nothing else in it (Font Awesome)
  const drawnBy = (el) => { for (const which of ["::before", "::after"]) { const css = getComputedStyle(el, which), letter = /^"(\p{Co})"/u.exec(css.content)?.[1]; if (letter) return `${css.fontFamily} ${letter}`; } return ""; };
  const icons = new Set([...document.querySelectorAll("body *")].filter((el) => {
    const word = !el.childElementCount && el.textContent.trim();
    if (!word && !el.childElementCount && /^(?:I|SPAN|EM|B)$/.test(el.tagName) && drawnBy(el)) return !looks(getComputedStyle(el));
    if (!word || !el.parentElement || (!/^\p{Co}$/u.test(word) && !/^[a-z][a-z0-9_]{2,}$/.test(word))) return false;
    const css = getComputedStyle(el), size = parseFloat(css.fontSize), range = document.createRange();
    if (css.fontFamily === getComputedStyle(el.parentElement).fontFamily) return false;
    range.selectNodeContents(el);
    return Math.abs(range.getBoundingClientRect().width - size) <= size * 0.12 || /^\p{Co}$/u.test(word);
  }));
  const iconsIn = (el) => (icons.size ? [...icons].filter((one) => one !== el && el.contains(one)) : []);
  // The words of a part itself, with those set inside their line
  function wordsOf(el) {
    let own = false, text = "";
    if (icons.has(el)) return "";
    for (const node of kids(el)) {
      if (icons.has(node)) continue;
      if (node.nodeType === 3) { text += node.textContent; if (node.textContent.trim()) own = true; }
      else if (node.tagName === "BR") text += " ";
      else if (node.nodeType === 1 && inLine(node) && !node.querySelector("*:not(span,b,strong,em,i,small,sup,sub,mark,code,u,s)")) text += holds(node) ? drawn(node) : node.textContent;
      // A link in the line is a part of its own
      else if (node.nodeType === 1 && (holds(node) ? drawn(node) : node.innerText)?.trim() && /^inline/.test(getComputedStyle(node).display)) text += "…";
    }
    return own ? squash(text) : "";
  }
  // Words in the line that don't look like the rest of it
  function runsOf(el, css) {
    const ink = (c) => ((c.backgroundClip || c.webkitBackgroundClip) === "text" && c.backgroundImage !== "none" ? c.backgroundImage : tint(c.color));
    const look = (c, own = true) => [ink(c), Number(c.fontWeight) || 400, c.fontStyle === "normal" ? "" : "italic", c.textDecorationLine === "none" ? "" : c.textDecorationLine, clear(c.backgroundColor) ? "" : tint(c.backgroundColor), px(c.fontSize), own && looks(c) ? px(c.borderTopLeftRadius) : 0, own && px(c.borderTopWidth) && c.borderTopStyle !== "none" && !clear(c.borderTopColor) ? `${c.borderTopWidth} ${c.borderTopStyle} ${tint(c.borderTopColor)}` : ""];
    const own = look(css, false).join(), runs = [];
    for (const node of el.querySelectorAll("*")) {
      const words = squash([...node.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join("")).slice(0, 80);
      if (!words || runs.length >= 20 || !inLine(node)) continue;
      const its = look(getComputedStyle(node));
      if (its.join() !== own) runs.push([words, ...its]);
    }
    return runs;
  }
  // What CSS alone draws in an element
  function shapesOf(el) {
    return ["::before", "::after"].flatMap((which) => {
      const css = getComputedStyle(el, which);
      if (/^(?:none|normal|)$/.test(css.content) || css.display === "none" || css.visibility === "hidden" || Number(css.opacity) === 0) return [];
      const words = squash(/^"(.*)"$/s.exec(css.content)?.[1] ?? ""), w = px(css.width), h = px(css.height), drawn = looks(css) || /^url/.test(css.content);
      if (!words && !(drawn && (w || h || [css.borderTopWidth, css.borderLeftWidth].some((n) => px(n))))) return [];
      return [{ on: which.slice(2), ...(words ? { x: words } : {}), w, h, at: [css.left, css.top].map(px), s: styleOf(css) }];
    });
  }
  const idOf = (el) => {
    const given = el.getAttribute("data-testid") || el.getAttribute("data-test-id") || el.getAttribute("data-test");
    // An id a library numbered is another on the next page
    return given || (el.id && !/[:«»]|\d{2}|^(?:_r_|radix|headlessui|mui|react-)/.test(el.id) ? `#${el.id}` : "");
  };
  // Words for a screen reader alone are no words of a control, but its name
  const spoken = (el) => [...el.querySelectorAll("*")].filter((one) => { if (!one.textContent.trim() || one.closest("svg")) return false; const { width, height } = one.getBoundingClientRect(); return width <= 1 && height <= 1 && getComputedStyle(one).position === "absolute"; });
  function shownIn(el, aside) {
    aside = [...aside, ...iconsIn(el)];
    if (!aside.length) return squash(holds(el) ? drawn(el) : el.innerText);
    const read = (node) => (node.nodeType === 3 ? node.textContent : node.nodeType !== 1 || aside.includes(node) || getComputedStyle(node).display === "none" ? "" : kids(node).map(read).join(getComputedStyle(node).display === "inline" ? "" : " "));
    return squash(read(el));
  }
  // A name nobody wrote: the key of a translation that isn't there ("$t:close", "form.fields.name")
  const KEY = /^\$\S+$|^[\w-]+:[\w.-]+$|^[a-z][\w-]*(?:\.[a-z][\w-]*){2,}$/;
  const labelOf = (el) => { const label = icons.has(el) && !el.getAttribute("aria-label") ? "" : givenTo(el); return KEY.test(label) ? "" : label; };
  const givenTo = (el) => squash(el.getAttribute("aria-label") || el.getAttribute("alt") || el.getAttribute("title")
    || (el.getAttribute("aria-labelledby") ?? "").split(/\s+/).map((id) => (id && el.getRootNode().getElementById(id)?.textContent) || "").join(" ")).slice(0, 80);

  // The words a switch with none of its own stands beside
  function besideIt(el) {
    for (let at = el.parentElement, n = 0; at && n < 5; at = at.parentElement, n++) { const words = (at.innerText ?? "").split("\n").map(squash).find(Boolean); if (words) return at.querySelectorAll("button,input,select").length > 2 ? "" : words.slice(0, 80); }
    return "";
  }

  // Whether something solid lies over all of it: asked of the browser at a few
  // points of its own shape. Below the window, or where it takes no pointer,
  // the browser can't tell, and it counts as seen
  const solid = (el) => {
    const css = getComputedStyle(el);
    if (!/^rgb\(|^(?:color|oklch|oklab|lch|lab)\([^/]*\)$/.test(css.backgroundColor)) return false;
    for (let at = el; at; at = at.parentElement) if (Number(getComputedStyle(at).opacity) < 1) return false;
    return true;
  };
  function covered(el, x0, y0, x1, y1) {
    let hidden = 0;
    // The page's own tree has a component as one element, whatever is in it
    while (pierced && el.getRootNode().host) el = el.getRootNode().host;
    for (const i of [0.1, 0.5, 0.9]) for (const j of [0.1, 0.5, 0.9]) {
      const stack = document.elementsFromPoint(x0 + (x1 - x0) * i - scrollX, y0 + (y1 - y0) * j - scrollY), at = stack.findIndex((one) => el.contains(one));
      if (at < 0) continue;
      if (!stack.slice(0, at).some(solid)) return false;
      hidden++;
    }
    return hidden > 0;
  }

  // clip: what of the page can be seen here, its corners, and whether a box
  // that scrolls cuts it. line: inside words already taken
  const behind = (el) => { for (let at = el, n = 0; at && at !== document.body && n < 4; at = at.parentElement, n++) { const css = getComputedStyle(at); if (css.position === "absolute" && css.pointerEvents === "none" && (at.getAttribute("aria-hidden") === "true" || Number(css.zIndex) < 0)) return true; } return false; };
  const cutsIn = new Map();
  function take(el, parent, clip, line) {
    const tag = el.tagName.toUpperCase();
    if (SKIP.has(tag)) return;
    const css = getComputedStyle(el);
    // A field drawn by what stands round it (a floating label, a tick) is
    // often see-through itself, and is there to be used all the same
    const clearField = Number(css.opacity) === 0 && FIELD.has(tag) && !/^(?:submit|button|reset|hidden|file)$/.test(el.type) && css.pointerEvents !== "none" && el.getAttribute("aria-hidden") !== "true";
    if (css.display === "none" || (Number(css.opacity) === 0 && !clearField)) return;
    // One fixed to the window isn't cut by what it stands in
    if (css.position === "fixed" && !el.offsetParent) clip = [0, 0, width, tallest];
    // Nor one laid over it from a box further out: that box's cut is its own
    else if (css.position === "absolute") clip = cutsIn.get(el.offsetParent) ?? clip;
    const rect = el.getBoundingClientRect(), contents = css.display === "contents";
    const x0 = Math.max(rect.left + scrollX, clip[0]), y0 = Math.max(rect.top + scrollY, clip[1]), x1 = Math.min(rect.right + scrollX, clip[2]), y1 = Math.min(rect.bottom + scrollY, clip[3]);
    // A line of a pixel is seen where it is long; a pixel by a pixel is words for a screen reader
    const across = x1 - x0, down = y1 - y0, seen = !contents && ((across > 1 && down > 1) || (Math.max(across, down) >= 8 && Math.min(across, down) >= 0.5 && looks(css))) && css.visibility !== "hidden" && !/^rect\(0px,? 0px,? 0px,? 0px\)$/.test(css.clip);
    const cuts = !contents && el !== document.body && (css.overflowX !== "visible" || css.overflowY !== "visible");
    // Out of what can be seen of a box that scrolls: there all the same
    // So is what the page's own top cuts off: what stands in the middle of a window too low for it
    const above = !contents && rect.top + scrollY < -1 && rect.bottom + scrollY > -1000 && rect.right + scrollX > 1;
    const off = !seen && !contents && (!!clip[5] || above) && Math.min(rect.width, rect.height) >= 0.5 && Math.max(rect.width, rect.height) > 1 && css.visibility !== "hidden" && (across <= 1 || down <= 1) && outside < 300;
    if (cuts && !seen && !off && css.visibility !== "hidden") return;
    const scrolls = cuts && ((/auto|scroll/.test(css.overflowX) && el.scrollWidth > el.clientWidth + 1) || (/auto|scroll/.test(css.overflowY) && el.scrollHeight > el.clientHeight + 1)
      // One at the side as tall as the window that hides the rest is scrolled by a script
      || (/hidden|clip/.test(css.overflowY) && el.clientHeight > innerHeight / 2 && rect.width < width / 3 && el.scrollHeight > el.clientHeight + 8));
    const within = off ? clip : cuts ? [x0, y0, x1, y1, Math.min(/%/.test(css.borderTopLeftRadius) ? Infinity : parseFloat(css.borderTopLeftRadius) || 0, Math.min(rect.width, rect.height) * (/%/.test(css.borderTopLeftRadius) ? Math.min(50, parseFloat(css.borderTopLeftRadius)) / 100 : 0.5)), scrolls || clip[5]] : clip;
    cutsIn.set(el, within);
    // A row to click is a row of its table still
    const given = tag === "TR" ? "row" : ROLE[el.getAttribute("role")];
    // Words straight in a drawing, in no <text>, are never drawn
    const text = line || tag === "SVG" ? "" : wordsOf(el);
    let kind = null, words = "", whole = false, aside = "";
    // An icon cut out of its own colour by a picture (mask-image)
    const cutOut = !el.childElementCount && !el.textContent.trim() && /url\(/.test(css.maskImage) && !clear(css.backgroundColor);
    const icon = icons.has(el);
    if ((PICTURE.has(tag) && tag !== "PICTURE") || cutOut || icon) { kind = "picture"; whole = true; }
    else if (FIELD.has(tag) && !/^(?:submit|button|reset|hidden)$/.test(el.type)) {
      kind = "field"; whole = true;
      words = tag === "SELECT" ? squash(el.selectedOptions[0]?.textContent) : /^(?:checkbox|radio|range|file|color|password)$/.test(el.type) ? "" : squash(el.value || el.placeholder);
      if (clearField) words = "";
    // A box to tick or a list to choose from, made of a button
    } else if (tag === "BUTTON" && given === "field") { kind = "field"; whole = true; words = /^(?:switch|checkbox|radio)$/.test(el.getAttribute("role")) ? "" : shownIn(el, []);
    } else if (tag === "BUTTON" || tag === "SUMMARY" || tag === "INPUT" || given === "button") kind = "button";
    else if ((tag === "A" && el.hasAttribute("href")) || given === "link") kind = "link";
    else if (/^H[1-6]$/.test(tag) || given === "heading") kind = "heading";
    else if (given || LAND[tag]) kind = given ?? LAND[tag];
    if (["button", "link", "heading"].includes(kind)) {
      // One round a whole card is a box with things in it
      if (kind !== "heading" && el.querySelector("h1,h2,h3,h4,h5,h6,p,li,input,table")) kind = "box";
      else if (tag === "INPUT") words = squash(el.value);
      else { const its = spoken(el); words = shownIn(el, its); if (!words) aside = squash(its.map((one) => one.textContent).join(" ")).slice(0, 80); }
    } else if (text && !words) words = text;
    const held = ["button", "link", "heading"].includes(kind);
    if (!kind && text) kind = "text";
    if (!kind && looks(css) && !(line && inLine(el))) kind = "box";
    // Set in a line of words already taken, or in a button's label
    if (line && kind !== "picture" && kind !== "link") kind = null;
    let at = parent;
    // One that something lies over is kept, and marked: it isn't gone. A
    // field is left: its look is often a shape drawn over it
    const hidden = seen && ["button", "link", "heading", "text", "picture"].includes(kind) && covered(el, x0, y0, x1, y1);
    if (kind && (seen || off)) {
      at = parts.length;
      const label = labelOf(el) || aside, id = idOf(el), part = { k: kind, p: parent, b: (off ? [rect.left + scrollX, rect.top + scrollY, rect.width, rect.height] : [x0, y0, x1 - x0, y1 - y0]).map((n) => Math.round(n * 10) / 10), s: styleOf(css, [rect.width, rect.height], kind === "picture" && clip[4] && x0 - clip[0] < 1 && y0 - clip[1] < 1 && clip[2] - x1 < 1 && clip[3] - y1 < 1 ? clip[4] : 0, kind === "field" && words && !el.value && el.placeholder ? getComputedStyle(el, "::placeholder").color : undefined) };
      if (hidden) part.v = 1;
      // Laid behind the page for its looks (a glow, a pattern): no one's to click or read
      if (kind === "picture" && behind(el)) part.bg = 1;
      if (off) { part.v = 2; outside++; } else if ((clip[5] || above) && (rect.width - across > 1 || rect.height - down > 1)) part.w = [rect.width, rect.height].map(px);
      const cell = parts[parent].k === "row" && el.closest("td,th");
      if (cell) part.c = cell.cellIndex;
      if (words) part.x = words;
      if (label && label !== words) part.n = label;
      else if (!label && !words && (/^(?:switch|checkbox|radio)$/.test(el.getAttribute("role") ?? "") || (tag === "INPUT" && el.type === "checkbox")) && ![...el.labels ?? []].some((one) => one.textContent.trim())) { const near = besideIt(el); if (near) part.n = near; }
      if (id) part.id = id;
      if (tag === "IMG" && el.currentSrc) part.i = /^blob:/.test(el.currentSrc) ? "here" : /^data:/.test(el.currentSrc) ? `here ${el.currentSrc.length} ${printOf(el.currentSrc)}` : el.currentSrc;
      if (cutOut) {
        const { shape, ...rest } = styles[part.s].m ?? {}, style = { ...styles[part.s], c: styles[part.s].g, g: "", i: "" }, key = (Object.keys(rest).length ? style.m = rest : delete style.m, JSON.stringify(style));
        if (!numbers.has(key)) { numbers.set(key, styles.length); styles.push(style); }
        part.s = numbers.get(key);
        part.d = printOf(css.maskImage.replace(/https?:\/\/[^/"')]+|\?[^"')]*/g, ""));
      } else if (kind === "picture" && tag !== "IMG") part.d = printOf(icon ? `${css.fontFamily} ${css.fontVariationSettings} ${el.textContent.trim() || drawnBy(el)}` : tag === "SVG" ? `${[css.fill === "none", css.stroke === "none", css.strokeWidth].join(" ")} ${el.innerHTML}`.replace(/\s(?:id|class|data-[\w-]+)="[^"]*"|url\(["']?#[^)]*\)|href="#[^"]*"/g, "").replace(/\s+/g, " ").slice(0, 20000) : window.__vibegardenDrawn?.get(el) || (el.currentSrc || el.src || "").replace(location.origin, "")); // each version has a port of its own
      // Ticked, chosen or on, or not: what it is set to is no words of it
      const set = tag === "INPUT" ? { checkbox: "ticked", radio: "chosen" }[el.type] : { switch: "on", checkbox: "ticked", radio: "chosen" }[el.getAttribute("role")];
      if (set && (kind === "field" || el.hasAttribute("aria-checked"))) part.q = [set, (tag === "INPUT" ? el.checked : el.getAttribute("aria-checked") === "true") ? 1 : 0];
      // A tab, and a button that stays pressed
      if (!part.q && el.hasAttribute("aria-selected")) part.q = ["chosen", el.getAttribute("aria-selected") === "true" ? 1 : 0];
      if (!part.q && kind === "button" && /^(?:true|false)$/.test(el.getAttribute("aria-pressed") ?? "")) part.q = ["pressed", el.getAttribute("aria-pressed") === "true" ? 1 : 0];
      // A row's own cells: one with two lines in it is still one
      if (tag === "TR") part.cells = el.cells.length;
      if (tag === "INPUT" && el.type === "range") part.q = ["at", el.value];
      // A field's own label, the words a rule from the code names it by
      // (change-pins.mjs); a field set in it says nothing of it
      if (kind === "field" && el.labels?.length) {
        const own = (node) => (node.nodeType === 3 ? node.textContent : node.nodeType === 1 && !FIELD.has(node.tagName) ? [...node.childNodes].map(own).join(" ") : "");
        const words = squash([...new Set([...el.labels].map((one) => squash(own(one))))].join(" ")).slice(0, 80);
        if (words) part.l = words;
      }
      if (words && !whole) { const runs = runsOf(el, css); if (runs.length) part.t = runs; }
      parts.push(part);
    }
    if (whole || hidden || (off && kind)) return;
    const round = veil, fades = !(kind && seen) && (Number(css.opacity) < 1 || css.filter !== "none");
    if (fades) veil = { o: veil.o * Number(css.opacity), filter: [veil.filter, css.filter].filter((v) => v && v !== "none").join(" ") };
    // Of an element that is no part, it is drawn in the part round it
    const shapes = shapesOf(el), into = parts[at];
    if (shapes.length && (into.e?.length ?? 0) < 40) (into.e ??= []).push(...shapes);
    for (const child of kids(el)) if (child.nodeType === 1) take(child, at, within, line || held || (!!text && inLine(child)));
    veil = round;
    // A box with nothing left in it that shows, under another
    if (at !== parent && !parts[at].v && kind !== "field" && parts.slice(at + 1).every((part) => part.v) && covered(el, x0, y0, x1, y1)) parts[at].v = 1;
  }
  let outside = 0;
  const page = document.documentElement, body = document.body;
  parts.push({ k: "page", p: -1, b: [0, 0, width, Math.min(tallest, page.scrollHeight)], s: 0 });
  // The page is as its body, or where that has no colour, as what is behind it
  const own = getComputedStyle(body), root = getComputedStyle(page), bare = clear(own.backgroundColor) && own.backgroundImage === "none";
  parts[0].s = styleOf(own);
  if (bare && looks(root)) { const { g, i } = styles[styleOf(root)]; styles.push({ ...styles[parts[0].s], g, i }); parts[0].s = styles.length - 1; }
  for (const child of body.children) take(child, 0, [0, 0, width, tallest], false);
  return { styles, parts };
}

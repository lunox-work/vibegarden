// What somebody can press and fill in on a page, by the words on it, as facts
// (src/change-facts.mjs): "press Add a guest⇥addGuest", "fill Nickname⇥…".
// What follows the tab is what it does, by which one put in other words is
// known to be the same. And how much of a list is shown at all.
import ts from "typescript";
import { bare, chainOf, nameOf, said, textOf } from "./change-queries.mjs";
import { squash } from "./util.mjs";

const BUTTON = /(?:^|\.)(?:button|\w*Button|\w*MenuItem|\w*DropdownItem|\w*ActionIcon|\w*Fab)$/, FIELD = /(?:^|\.)(?:input|textarea|select|\w*(?:Input|TextField|Textarea|TextArea|Select|Switch|Checkbox|Slider|DatePicker))$/, DOES = /^(?:on(?:Click|Press|Select|Tap|Action)|formAction)$/;
// What every page has one of, and no news in itself
const PLAIN = /^(?:x|×|✕|ok(?:ay)?|cancel|close|back|go back|dismiss|done|menu|next|previous|prev|continue|open(?: menu)?|toggle .*|show (?:more|less)|see (?:more|less)|read more|submit|send|more|less|try again|retry|refresh|reload|cerrar|cancelar|fermer|annuler|schließen|abbrechen|fechar|chiudi|annulla|tutup|batal)$/i;
const BUSY = /load|pending|submitting|saving|sending|busy|progress|creating|deleting|updating|fetching|working|copied/i;
const given = (tag, test) => tag.attributes.properties.find((p) => ts.isJsxAttribute(p) && test.test(p.name.getText()));
const valueOf = (attr) => (attr?.initializer ? (ts.isJsxExpression(attr.initializer) ? attr.initializer.expression : attr.initializer) : null);
// The words on it, each of them where it has one or the other, or none where they are the app's to work out. While it is
// busy it may say something else: {saving ? "Saving…" : "Save"}
export function wordsOn(node) {
  let words = "", sure = true, either = null;
  const put = (text) => { words += ` ${text}`; };
  const say = (n) => {
    n = bare(n);
    if (!n) return;
    const text = textOf(n);
    if (text !== null && text !== undefined) return void put(text);
    if (ts.isConditionalExpression(n)) {
      // {editing ? "Cancel" : <><Pencil /> Edit</>}: the one that isn't on every page
      const [yes, no] = [n.whenTrue, n.whenFalse].map((side) => { const own = { words: "", sure: true }, kept = [words, sure]; words = ""; sure = true; say(side); own.words = squash(words); own.sure = sure; [words, sure] = kept; return own; });
      const idle = (one) => one.sure && one.words && !PLAIN.test(one.words) && !/(?:…|\.\.\.)$/.test(one.words), of = [yes, no].filter(idle), busy = BUSY.test(n.condition.getText());
      if (!yes.words && !no.words) return;
      const one = of.length === 1 ? of[0] : of.length && busy ? (/^!/.test(n.condition.getText()) ? yes : no) : null;
      if (one) put(one.words); else { if (of.length) either = of.map((side) => side.words); sure = false; }
      return;
    }
    if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) return inner(n.right);
    if (n.kind === ts.SyntaxKind.NullKeyword) return;
    if (ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n) || ts.isJsxFragment(n)) return inner(n);
    sure = false;
  };
  function inner(n) {
    n = bare(n);
    if (ts.isJsxText(n)) { if (n.text.trim()) put(squash(n.text)); } else if (ts.isJsxExpression(n)) { if (n.expression) say(n.expression); } else if (ts.isJsxElement(n) || ts.isJsxFragment(n)) n.children.forEach(inner); else if (!ts.isJsxSelfClosingElement(n)) say(n);
  }
  if (ts.isJsxElement(node)) node.children.forEach(inner);
  // <ListItemText primary="Export" />
  if (!words.trim() && ts.isJsxElement(node)) (function walk(n) { const tag = ts.isJsxElement(n) ? n.openingElement : ts.isJsxSelfClosingElement(n) ? n : null, text = tag && n !== node ? textOf(valueOf(given(tag, /^(?:primary|label|text)$/))) : null; if (text) put(text); else ts.forEachChild(n, walk); })(node);
  words = squash(words);
  if (!words || !sure) { const tag = ts.isJsxElement(node) ? node.openingElement : node, label = textOf(valueOf(given(tag, /^(?:aria-label|title|label|tooltip|accessibilityLabel)$/))); return label ? [squash(label)] : !words && either ? either : []; }
  return [words];
}
export const tidy = (words) => (words && words.length <= 40 && /\p{L}{2}/u.test(words) && !/[\t“”]/.test(words) ? words.replace(/[.:…!]+$/, "") : null);
// What it does, in the code's own words
function doneBy(node) {
  let of = bare(node);
  while (of && ts.isArrowFunction(of) && !ts.isBlock(of.body)) of = bare(of.body);
  if (of && ts.isCallExpression(of) && ts.isIdentifier(of.expression) && !/^(?:set[A-Z]|void$)/.test(of.expression.text)) return of.expression.text;
  return of ? squash(of.getText()).slice(0, 160) : "";
}
function pressed(node, tag, out) {
  const type = textOf(valueOf(given(tag, /^type$/))), on = given(tag, DOES);
  let does = on ? doneBy(valueOf(on)) : null;
  if (does === null && (type === "submit" || tag.tagName.getText() === "button")) for (let at = node.parent; at; at = at.parent) if (ts.isJsxElement(at) && /(?:^|\.)[Ff]orm$/.test(at.openingElement.tagName.getText())) { const form = given(at.openingElement, /^(?:onSubmit|action)$/); does = form ? doneBy(valueOf(form)) : ""; break; }
  // One that does nothing yet is there all the same
  if (does === null) { if (tag.tagName.getText() === "button" || /Button$/.test(tag.tagName.getText())) for (const words of wordsOn(node).map(tidy)) if (words) out.add(`unsaid pressed ${words.toLowerCase()}`); return; }
  // onClick={logout}: handed over, and never called here
  if (LEAVES.test(does)) out.add("does sign people out");
  const all = wordsOn(node).map(tidy).filter(Boolean);
  const what = said(does).replace(/^(?:handle|on) /, "");
  // “Delete”, of deleteComment, says of what
  for (const words of all) if (/^(?:delete|remove|edit)$/i.test(words) && /^[A-Za-z]\w*$/.test(does) && new RegExp(`^${words} [a-z]{3}`, "i").test(what)) out.add(`press ${words[0].toUpperCase()}${words.slice(1).toLowerCase()} ${what.split(" ").slice(1).join(" ")}\t${does}`); else if (!PLAIN.test(words)) out.add(`press ${words}\t${does}`);
  if (!all.length) out.add(`unsaid press ${does}`);
}
const LEAVES = /^(?:handle|on)?_?(?:sign|log)_?out(?:Fn|Function|User|Action|Mutation)?$/i;
function filled(node, tag, out) {
  const held = given(tag, /^(?:value|checked|defaultValue|defaultChecked|bind|pressed)$/), on = given(tag, /^on(?:Change|Input|CheckedChange|ValueChange|ChangeText)$/), spread = tag.attributes.properties.find((p) => ts.isJsxSpreadAttribute(p)), type = textOf(valueOf(given(tag, /^type$/)));
  if (given(tag, /^name$/) || /^(?:hidden|submit|button|file)$/.test(type ?? "")) return;
  // {...register("nickname")}
  const by = spread && ts.isCallExpression(bare(spread.expression)) && /register$|getInputProps$|field$/i.test(nameOf(bare(spread.expression).expression)) ? textOf(bare(spread.expression).arguments[0]) : null;
  if (by) { if (/^[a-z][\w.-]*$/i.test(by)) out.add(`field ${said(by.split(".").at(-1))}`); return; }
  if (!held && !on) return;
  const wrote = (test) => textOf(valueOf(given(tag, test))), from = bare(valueOf(held) ?? valueOf(on));
  // value={list.group ?? "none"}: what it falls back on is no name of it
  const it = from && ts.isBinaryExpression(from) && [ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.BarBarToken].includes(from.operatorToken.kind) ? from.left : from;
  fill(it?.getText() ?? "", wrote(/^(?:aria-label|label|title|accessibilityLabel)$/) ?? labelOf(node), wrote(/^placeholder$/), out);
}
// <label>Grouping</label><Select />, <label><Checkbox /> Flagged</label>
function labelOf(node) {
  const isLabel = (n) => n && ts.isJsxElement(n) && /(?:^|\.)(?:label|\w*Label)$/.test(n.openingElement.tagName.getText()), words = (n) => { const of = n.children.filter(ts.isJsxText).map((c) => c.text).join(" "); return squash(of).replace(/[\s*:]+$/, "") || null; };
  let up = node.parent;
  if (isLabel(up)) return words(up);
  for (let at = node, deep = 0; up && ts.isJsxElement(up) && deep < 2; at = up, up = up.parent, deep++) {
    const kids = up.children.filter((c) => !(ts.isJsxText(c) && !c.text.trim())), i = kids.indexOf(at);
    if (i > 0) return isLabel(kids[i - 1]) ? words(kids[i - 1]) : null;
  }
  return null;
}
// By its label; without one by what holds it, for a placeholder may be an
// example of what to write, unless it reads as one sentence
function fill(held, label, placeholder, out) {
  const is = squash(held).slice(0, 120), last = said(/([\p{L}\d_$]+)[^\p{L}\d_$]*$/u.exec(is.replace(/\.toString\(\)$/, ""))?.[1] ?? "").replace(/^(?:is|has|new|input|current) | (?:value|input|text|draft|state)$/g, "");
  const name = /^[a-z][a-z ]{2,24}$/.test(last) && !/^(?:value|input|text|query|val|item|data|state|checked|enabled|to [a-z]+|undefined|null|true|false|event|target)$/.test(last) ? last : null;
  const example = placeholder && (!/^\p{Lu}[\p{L}’']* [\p{Ll}(]/u.test(placeholder) || /[@,/_\d]|^(?:e\.?g|ex|ej|z\.B)\b/i.test(placeholder));
  const words = tidy(label ? squash(label) : placeholder && !example ? squash(placeholder) : name);
  out.add(words ? `fill ${words}\t${is}` : `unsaid fill ${is}`);
}
// posts.slice(0, 50): only the first of a list
function firstOf(node, out) {
  if (!ts.isPropertyAccessExpression(node.expression) || node.expression.name.text !== "slice" || node.arguments.length !== 2 || textOf(node.arguments[0]) !== null || bare(node.arguments[0]).getText() !== "0") return;
  const of = bare(node.expression.expression), what = said(chainOf(of).filter((c) => c.name && !/^(?:filter|sort|toSorted|reverse|map|concat|flat|flatMap)$/.test(c.name)).at(-1)?.name ?? ""), most = bare(node.arguments[1]);
  if (!/[a-z]{3}s$/.test(what) || /(?:ss|us|is|address|chars|digits)$/.test(what)) return;
  if (ts.isNumericLiteral(most)) out.add(`cut ${what}\t${most.text}`); else out.add(`unsaid cut ${what}`);
}
// The same of a Vue, Svelte or Astro file's markup, which is no code: what
// is written out in it, a tag at a time
// {busy ? "Working…" : "Roll back"}, {{ saving ? "Saving" : "Save" }}: what
// it says while nothing is going on
const EITHER = /\{\{?([^{}?]+)\?\s*(["'`])([^"'`{}]*)\2\s*:\s*(["'`])([^"'`{}]*)\4\s*\}?\}/g;
export const idleWords = (inside) => inside.replace(EITHER, (all, when, _a, yes, _b, no) => {
  const of = [yes, no].filter((words) => words.trim() && !/(?:…|\.\.\.)$/.test(words.trim()));
  return of.length === 1 ? of[0] : of.length && BUSY.test(when) ? (/^\s*!/.test(when) ? yes : no) : all;
});
const ATTRS = String.raw`((?:[^>"'{]|"[^"]*"|'[^']*'|\{(?:[^{}]|\{[^{}]*\})*\})*)`;
const TAGS = new RegExp(String.raw`<([A-Za-z][\w.-]*)\b${ATTRS}>`, "g");
export function controlsInMarkup(text, out = new Set()) {
  const page = text.replace(/<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>|<!--[\s\S]*?-->|^---[\s\S]*?^---/gm, "");
  for (const m of page.matchAll(TAGS)) {
    const [all, name, attrs] = m, attr = (test) => { const of = new RegExp(String.raw`(?:^|\s)(?:${test})=(?:"([^"]*)"|'([^']*)'|\{((?:[^{}]|\{[^{}]*\})*)\})`).exec(attrs); return of ? of[1] ?? of[2] ?? of[3] : null; };
    const to = attr("to|href"), named = /(?:^|\s)(?:aria-label|label|title)=(?:"([^"]*)"|'([^']*)'|\{\s*(["'`]?)([^{}]*?)\3\s*\})/.exec(attrs);
    // aria-label={resetLabel}: a name for its words, and not its words
    const own = named ? named[1] ?? named[2] ?? (named[3] ? named[4] : null) : null;
    if (to && /^\/(?!\/)[\w\-/]{2,}$/.test(to) && !/\.\w{2,4}$/.test(to) && !/^link$/.test(name)) out.add(`link ${to}`);
    if (/^(?:button|[\w-]*(?:Button|Btn|-button|-btn|MenuItem|-menu-item))$/.test(name)) {
      const does = attr(String.raw`(?:@|v-on:|on:|on)(?:click|press|select)(?:\.\w+)*`) ?? (attr("type") === "submit" ? "submit" : null);
      const from = m.index + all.length, inside = all.endsWith("/>") ? "" : idleWords(page.slice(from, page.indexOf(`</${name}`, from))), words = tidy(squash(inside.replace(/<[^>]*>/g, " ")));
      // There already, and doing nothing
      if (does === null) { if (words ?? own) out.add(`unsaid pressed ${(words ?? own).toLowerCase()}`); continue; }
      const said = /\{/.test(inside) ? null : words ?? tidy(own), of = squash(does).replace(/^(?:async )?(?:\([^()]*\)|[\w$]+) ?=> ?\{? ?/, "").replace(/^(?:await|void) /, "").replace(/\(.*$/, "").slice(0, 160);
      if (LEAVES.test(of)) out.add("does sign people out");
      if (said && !PLAIN.test(said)) out.add(`press ${said}\t${of}`); else if (!said) out.add(`unsaid press ${of}`);
    } else if (/^(?:input|textarea|select|[\w-]*(?:Input|TextField|Textarea|Select|Switch|Checkbox|Slider|Toggle|DatePicker|-input|-select|-switch|-text-field|-checkbox))$/.test(name)) {
      const held = attr(String.raw`v-model(?:[.:]\w+)*|bind:(?:value|checked|group)`);
      if (held) fill(held, own, attr("placeholder"), out); else if (/\bv-model/.test(attrs)) out.add("unsaid fill"); else if (!/^(?:submit|button|hidden|reset)$/.test(attr("type") ?? "")) out.add(`unsaid fill ${attr("name") ?? attr("placeholder") ?? "held by nothing"}`);
      // <Editor :value="text" @change="…" />: a field of the app's own making
    } else if (/^[A-Z]\w*Editor$|^Editor$|^[a-z][\w-]*-editor$/.test(name)) out.add(`unsaid fill ${name}`);
  }
  return out;
}
export function controlsIn(node, out) {
  if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) {
    const tag = ts.isJsxElement(node) ? node.openingElement : node, name = tag.tagName.getText();
    if (BUTTON.test(name) || (/^(?:span|div|p|li|a)$/.test(name) && ts.isJsxElement(node) && given(tag, /^onClick$/) && node.children.every((c) => !ts.isJsxElement(c)))) pressed(node, tag, out); else if (FIELD.test(name)) filled(node, tag, out); else if (/^[A-Z]/.test(name) && given(tag, /^value$/) && given(tag, /^on(?:Change|Input|ValueChange|ChangeText)$/)) out.add(`unsaid fill ${squash(valueOf(given(tag, /^value$/))?.getText() ?? "").slice(0, 120)}`);
  } else if (ts.isCallExpression(node)) {
    if (ts.isIdentifier(node.expression) && LEAVES.test(node.expression.text)) out.add("does sign people out");
    firstOf(node, out);
  }
}
// One put in other words, or that does otherwise what it did: the same one
export function sameControl(fact, without) {
  const at = fact.indexOf(" "), kind = fact.slice(0, at), [words, does] = fact.slice(at + 1).split("\t");
  if (kind === "cut") return without.has(`unsaid cut ${words}`) || [...without].some((f) => f.startsWith("cut ") && f.split("\t")[1] === does);
  if (kind !== "press" && kind !== "fill") return false;
  if (does && without.has(`unsaid ${kind} ${does}`)) return true;
  if (kind === "press" && without.has(`unsaid pressed ${words.toLowerCase()}`)) return true;
  // One that has a name to be sent by now, or no longer
  if (kind === "fill" && without.has(`field ${said(words)}`)) return true;
  const plain = (text) => text.toLowerCase().replace(/[^\p{L}\d]+/gu, " ").trim();
  return [...without].some((f) => f.startsWith(`${kind} `) && ((of) => plain(of[0]) === plain(words) || (does && of[1] === does))(f.slice(at + 1).split("\t")));
}

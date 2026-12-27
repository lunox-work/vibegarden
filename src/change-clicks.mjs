// What pressing a button, sending a form or filling in a field leads to,
// followed to its end: through the functions of its own part, a hook, a store,
// a context or a mutation, into what the app saves, sends, asks or opens. Both
// versions are followed and only the ends are compared, so what is written
// another way and ends the same says nothing. A name that can't be followed
// says nothing either: no claim is made past it.
// Pure but for the files it is given to read; what is said of it is
// src/change-facts.mjs's ("leads <control>\t<fact>").
// Spec: docs/specs/2026-12-23-backend-changes-design.md
import ts from "typescript";
import { controlsIn, idleWords, tidy, wordsOn } from "./change-controls.mjs";
import { factsIn } from "./change-facts.mjs";
import { bare, chainOf, keyOf, nameOf, said, textOf } from "./change-queries.mjs";
import { parseCode } from "./parse-code.mjs";
import { squash } from "./util.mjs";

const DEEP = 12, MANY = 400;
// The ends of a press: what a person would meet after it
const ENDS = /^(?:does|call|add|change|save|delete|keep|send) /;
// Hands back the function it is given
const SAME = /^(?:useCallback|useEvent|useEffectEvent|useEventCallback|useMemoizedFn|useStableCallback|use(?:Debounce|Throttle)\w*|debounce|throttle|startTransition|cache|markRaw)$/;
const STORES = /^(?:create|createStore|createWithEqualityFn|persist|devtools|immer|subscribeWithSelector|combine|temporal|redux)$/;
const MUTATES = /^(?:useMutation|useSWRMutation|useAction|useOptimisticAction|useStateAction|useServerAction|useAsyncFn|useAsyncCallback|createMutation)$/, STARTS = /^(?:mutate|mutateAsync|trigger|execute|executeAsync|run|runAsync|submit)$/;
const WITH_STATE = /^(?:useActionState|useFormState)$/;
const isFn = (n) => ts.isArrowFunction(n) || ts.isFunctionExpression(n) || ts.isFunctionDeclaration(n) || ts.isMethodDeclaration(n);

// ---- The names each piece of code declares ----
const kept = new WeakMap();
function bind(name, of, path, out) {
  if (ts.isIdentifier(name)) { if (!out.has(name.text)) out.set(name.text, { ...of, path }); return; }
  name.elements.forEach((e, i) => { if (ts.isOmittedExpression(e)) return; bind(e.name, of, e.dotDotDotToken ? path : [...path, ts.isArrayBindingPattern(name) ? i : (e.propertyName ?? e.name).getText()], out); });
}
function namesIn(scope) {
  const had = kept.get(scope);
  if (had) return had;
  const out = new Map();
  kept.set(scope, out);
  if (ts.isFunctionLike(scope)) (scope.parameters ?? []).forEach((p, i) => bind(p.name, { param: i, fn: scope }, [], out));
  for (const s of scope.statements ?? []) {
    if (ts.isVariableStatement(s)) for (const d of s.declarationList.declarations) { if (d.initializer) bind(d.name, { init: d.initializer, from: d }, [], out); } else if (ts.isFunctionDeclaration(s) && s.name) out.set(s.name.text, { fn: s, own: true, path: [] }); else if (ts.isClassDeclaration(s) && s.name) out.set(s.name.text, { cls: s, path: [] });
    else if (ts.isExportAssignment(s)) out.set("default", { init: s.expression, path: [] });
    if (s.modifiers?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword)) out.set("default", ts.isClassDeclaration(s) ? { cls: s, path: [] } : { fn: s, own: true, path: [] });
  }
  return out;
}
const isPart = (fn) => { const name = fn.name?.text ?? (ts.isVariableDeclaration(fn.parent) && ts.isIdentifier(fn.parent.name) ? fn.parent.name.text : ts.isCallExpression(fn.parent) && ts.isVariableDeclaration(fn.parent.parent) ? fn.parent.parent.name.getText() : ""); return /^[A-Z]/.test(name) ? name : null; };
// The part of the page some code is in
function partOf(node) {
  for (let at = node.parent; at; at = at.parent) { if (isFn(at)) { const name = isPart(at); if (name) return name; } if (ts.isClassDeclaration(at) && at.name) return at.name.text; }
  return null;
}
// Where a name is read, and not only written as one
function reads(id) {
  const up = id.parent;
  if (!up || ts.isTypeNode(up) || ts.isParameter(up) || ts.isBindingElement(up) || ts.isImportSpecifier(up) || ts.isJsxAttribute(up) || ts.isJsxClosingElement(up) || ts.isLabeledStatement(up)) return false;
  return !((ts.isPropertyAccessExpression(up) || ts.isPropertyAssignment(up) || ts.isMethodDeclaration(up) || ts.isVariableDeclaration(up) || ts.isFunctionDeclaration(up) || ts.isFunctionExpression(up)) && up.name === id);
}
// A path written out up to what is worked out: `/lists/${id}` is /lists/…
function pathIn(node) {
  node = bare(node);
  if (node && ts.isObjectLiteralExpression(node)) node = bare(node.properties.find((p) => ts.isPropertyAssignment(p) && /^(?:to|pathname|path|href)$/.test(keyOf(p) ?? ""))?.initializer);
  const text = node && ts.isTemplateExpression(node) ? node.head.text + node.templateSpans.map((s) => `…${s.literal.text}`).join("") : textOf(node), path = /^\/(?!\/)[^?#]*/.exec(text ?? "")?.[0];
  return path && path.length <= 60 ? path.replace(/(.)\/$/, "$1") : null;
}
const DIALOG = /\b(?:dialog|modal|sheet|drawer|popup|panel|form|picker|menu|confirm(?:ation)?)$/;
const tidyName = (name) => said(name).replace(/^(?:(?:use|set|is|show|open|toggle) )+/, "").replace(/ (?:open|opened|visible|shown|show|store|state)$/, "").trim();
// toast("Moved", { action: { label: "Undo", onClick } }): offered, and another press
const isOffer = (n) => ts.isPropertyAssignment(n) && keyOf(n) === "action" && ts.isObjectLiteralExpression(bare(n.initializer)) && bare(n.initializer).properties.some((p) => keyOf(p) === "onClick");
const offered = (n) => textOf(bare(n.initializer).properties.find((p) => ts.isPropertyAssignment(p) && keyOf(p) === "label")?.initializer);
const offersIn = new WeakMap();
function offersOf(root) { if (!offersIn.has(root)) { const all = new Set(); (function look(n) { if (isOffer(n)) all.add(n); else ts.forEachChild(n, look); })(root); offersIn.set(root, all.size ? all : null); } return offersIn.get(root); }
// What one call does by itself that a person meets: goes somewhere, asks to be
// sure, opens something
function endsOf(node, out) {
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken && /\blocation(?:\.href)?$/.test(node.left.getText())) { const to = pathIn(node.right); out.add(to ? `go ${to}` : "unsaid go"); return; }
  if (!ts.isCallExpression(node)) return;
  const name = nameOf(node.expression), on = ts.isPropertyAccessExpression(node.expression) ? node.expression.expression.getText() : null, [first] = node.arguments;
  if ((on && /(?:router|navigation|navigator|history|location|nav)$/i.test(on) && /^(?:push|replace|navigate|assign)$/.test(name)) || (!on && /^(?:navigate|goto|navigateTo|setLocation|redirect|permanentRedirect)$/.test(name))) { const to = pathIn(first); out.add(to ? `go ${to}` : "unsaid go"); }
  if ((/^confirm$/.test(name) && (!on || /window|Modal|globalThis/.test(on))) || (name === "alert" && on === "Alert" && node.arguments[2] && ts.isArrayLiteralExpression(bare(node.arguments[2])) && bare(node.arguments[2]).elements.length > 1)) out.add("sure first");
  if (/^(?:saveAs|downloadBlob|downloadFile|exportToCsv|writeFileXLSX)$/i.test(name)) out.add("does download a file");
  // setDeleteDialogOpen(true), loginModal.onOpen()
  const opens = !on && /^set[A-Z]/.test(name) && first && bare(first).kind === ts.SyntaxKind.TrueKeyword ? tidyName(name) : on && /^(?:on)?(?:open|show|launch)$/i.test(name) ? tidyName(on.split(".").at(-1).replace(/\W/g, "")) : null;
  if (opens && DIALOG.test(opens) && / /.test(opens)) out.add(`shows ${opens}`); else if (opens && DIALOG.test(opens)) out.add("unsaid shows");
}

// reach: one version's code (src/code-reach.mjs). auto: a name used that no
// file brings in → the file that gives it, as Nuxt has it, or null. asks: the
// facts of what the app's server does at an address some code sends to
export function clicksReader(reach, { auto = async () => null, asks = async () => [], read = async () => null } = {}) {
  // ---- What a name stands for ----
  // { fn }, { obj }, { run } (a mutation: pressed, all of it runs), { call },
  // { mod }, { cls }, { any }, { prop } (its page's to say), { set }, null
  const top = (here, name) => { const d = namesIn(here.source).get(name); return d ? { ...d, here } : null; };
  async function named(name, at, here) {
    for (; at; at = at.parent) if (ts.isFunctionLike(at) || ts.isBlock(at) || ts.isSourceFile(at) || ts.isCaseClause(at)) { const d = namesIn(at).get(name); if (d) return { ...d, here }; }
    const own = top(here, name);
    if (own) return own;
    const listed = here.shown.get(name);
    if (here.imports.has(name) || listed) { const found = await reach.meant(here, name); if (!found?.here) return null; return found.name === "*" ? { mod: found.here } : top(found.here, found.name); }
    if (here.outside.has(name)) return null;
    const file = await auto(name), there = file && await reach.at(file);
    if (there) return top(there, name) ?? top(there, "default");
    // methods: { save() {} }, of a part written the older way of Vue
    const all = namesIn(here.source).get("default")?.init, methods = all && ts.isObjectLiteralExpression(bare(all)) ? bare(all).properties.find((p) => ts.isPropertyAssignment(p) && keyOf(p) === "methods")?.initializer : null;
    return methods && ts.isObjectLiteralExpression(methods) ? found(await member({ obj: methods, here }, name, 0)) : null;
  }
  const found = (v) => (v ? { value: v, path: [] } : null);
  async function valueOf(d, deep) {
    if (!d || deep > DEEP) return null;
    if (d.mod) return { mod: d.mod };
    let v = null;
    if (d.value) v = d.value;
    else if (d.cls) return { cls: d.cls, here: d.here };
    else if (d.own) return { fn: d.fn, here: d.here };
    else if (d.param !== undefined) return d.param === 0 && isPart(d.fn) ? (d.path.length ? { prop: d.path[0] } : { props: true }) : { given: true };
    else {
      const init = bare(d.init);
      // const [open, setOpen] = useState(false), const [state, send] = useActionState(save)
      if (typeof d.path[0] === "number" && ts.isCallExpression(init)) {
        const name = nameOf(init.expression);
        if (WITH_STATE.test(name)) return d.path[0] === 1 ? value(init.arguments[0], d.here, deep + 1) : { given: true };
        if (name === "useState" || name === "useReducer" || name === "useOptimistic") return { given: true };
        if (name === "useTransition") return { given: true };
      }
      v = await value(init, d.here, deep + 1);
    }
    for (const key of d.path) v = v && await member(v, key, deep + 1);
    return v;
  }
  async function value(node, here, deep = 0) {
    node = bare(node);
    if (!node || deep > DEEP) return null;
    if (isFn(node)) return { fn: node, here };
    if (ts.isObjectLiteralExpression(node)) return { obj: node, here };
    if (ts.isIdentifier(node)) return valueOf(await named(node.text, node.parent, here), deep + 1);
    if (ts.isConditionalExpression(node)) return any(await Promise.all([node.whenTrue, node.whenFalse].map((n) => value(n, here, deep + 1))));
    if (ts.isBinaryExpression(node) && [ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.AmpersandAmpersandToken].includes(node.operatorToken.kind)) return any(await Promise.all((node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ? [node.right] : [node.left, node.right]).map((n) => value(n, here, deep + 1))));
    if (ts.isPropertyAccessExpression(node)) {
      const key = node.name.text;
      if (node.expression.kind === ts.SyntaxKind.ThisKeyword) return ofThis(node, key, here, deep + 1);
      if (node.expression.getText() === "this.props") return { prop: key };
      // save.bind(null, id)
      if (/^(?:bind|call|apply)$/.test(key)) return value(node.expression, here, deep + 1);
      return member(await value(node.expression, here, deep + 1), key, deep + 1);
    }
    if (ts.isCallExpression(node)) return called(node, here, deep + 1);
    return null;
  }
  const any = (all) => { const of = all.filter(Boolean); return of.length > 1 ? { any: of } : of[0] ?? null; };
  function ofThis(node, key, here, deep) {
    for (let at = node.parent; at; at = at.parent) {
      if (ts.isClassLike(at)) { const m = at.members.find((x) => x.name?.getText() === key), of = m && ts.isPropertyDeclaration(m) ? bare(m.initializer) : m; return of && isFn(of) ? { fn: of, here } : null; }
      // An object's own: this.save() of { save() {} }, and of Vue's methods
      if (ts.isObjectLiteralExpression(at)) { const p = at.properties.find((x) => keyOf(x) === key); if (p) return member({ obj: at, here }, key, deep); }
    }
    return null;
  }
  async function member(v, key, deep) {
    if (!v || deep > DEEP) return null;
    if (v.any) return any(await Promise.all(v.any.map((one) => member(one, key, deep + 1))));
    if (v.run) return STARTS.test(key) || typeof key === "number" ? v : { given: true };
    if (v.props) return { prop: key };
    if (v.prop || v.given) return v;
    if (v.mod) { const of = await reach.given(v.mod.file, key); return of?.here ? (of.name === "*" ? { mod: of.here } : valueOf(top(of.here, of.name), deep + 1)) : null; }
    // useStore((s) => ({ add: s.add })): asked of the store
    if (v.pick) { const p = v.pick.properties.find((x) => keyOf(x) === key), init = p && ts.isPropertyAssignment(p) ? bare(p.initializer) : null; return init && ts.isPropertyAccessExpression(init) ? through(init, v.store, deep) : null; }
    if (!v.obj) return null;
    for (const p of v.obj.properties) {
      if (ts.isSpreadAssignment(p)) continue;
      if (keyOf(p) !== key) continue;
      if (ts.isMethodDeclaration(p)) return { fn: p, here: v.here };
      if (ts.isShorthandPropertyAssignment(p)) return valueOf(await named(key, p.parent.parent, v.here), deep + 1);
      if (ts.isPropertyAssignment(p)) return value(p.initializer, v.here, deep + 1);
      return null;
    }
    for (const p of v.obj.properties) if (ts.isSpreadAssignment(p)) { const of = await member(await value(p.expression, v.here, deep + 1), key, deep + 1); if (of) return of; }
    return null;
  }
  // (s) => s.items.add
  async function through(node, store, deep) { const path = []; for (let at = bare(node); ts.isPropertyAccessExpression(at); at = bare(at.expression)) path.unshift(at.name.text); let v = store; for (const key of path) v = await member(v, key, deep + 1); return v; }
  // What a call gives back
  async function called(node, here, deep) {
    if (deep > DEEP) return null;
    let root = node.expression;
    while (ts.isCallExpression(bare(root))) root = bare(root).expression;
    const name = nameOf(root), [first] = node.arguments;
    if (SAME.test(name)) return value(first, here, deep);
    if (name === "useMemo" || name === "computed") { const of = first && bare(first); return of && isFn(of) ? returned(of, here, deep) : null; }
    if (MUTATES.test(name) || chainOf(node).at(-1).name === "useMutation") return { run: node, here };
    if (/^(?:storeToRefs|toRefs|useShallow|reactive|toRef|unref|memo|forwardRef|observer)$/.test(name)) return value(first, here, deep);
    if (STORES.test(name)) { for (const arg of node.arguments) { const of = await value(arg, here, deep + 1), it = of?.fn ? await returned(of.fn, of.here, deep + 1) : of; if (it?.obj) return it; } return null; }
    if (name === "defineStore") {
      const of = bare(node.arguments.at(-1));
      if (of && isFn(of)) return returned(of, here, deep + 1);
      const actions = of && ts.isObjectLiteralExpression(of) ? of.properties.find((p) => keyOf(p) === "actions") : null;
      return actions && ts.isPropertyAssignment(actions) ? value(actions.initializer, here, deep + 1) : null;
    }
    if ((name === "useContext" || name === "use") && first && ts.isIdentifier(bare(first))) return provided(bare(first), here, deep + 1);
    // useStore((s) => s.add): a store's own; useList(): what the hook gives
    const from = ts.isIdentifier(root) ? await named(root.text, root.parent, here) : null;
    if (from?.init && ts.isCallExpression(bare(from.init)) && !from.path.length) {
      let inner = bare(from.init).expression;
      while (ts.isCallExpression(bare(inner))) inner = bare(inner).expression;
      if (STORES.test(nameOf(inner)) || nameOf(inner) === "defineStore") {
        const store = await called(bare(from.init), from.here, deep + 1);
        let pick = first && bare(first);
        if (pick && ts.isCallExpression(pick)) pick = bare(pick.arguments[0]);
        if (!pick || !isFn(pick) || nameOf(inner) === "defineStore") return store;
        const body = ts.isBlock(pick.body) ? bare(pick.body.statements.find(ts.isReturnStatement)?.expression) : bare(pick.body);
        return !body ? null : ts.isPropertyAccessExpression(body) ? through(body, store, deep) : ts.isObjectLiteralExpression(body) ? { pick: body, store } : ts.isIdentifier(body) ? store : null;
      }
    }
    // useStore.getState()
    if (ts.isPropertyAccessExpression(root) && root.name.text === "getState" && ts.isIdentifier(bare(root.expression))) { const store = await named(root.expression.getText(), root.parent, here); if (store?.init && ts.isCallExpression(bare(store.init))) return called(bare(store.init), store.here, deep + 1); }
    const of = from ? await valueOf(from, deep + 1) : ts.isPropertyAccessExpression(root) ? await value(root, here, deep + 1) : null;
    if (of?.fn && /^use[A-Z]/.test(name)) return returned(of.fn, of.here, deep + 1);
    return { call: node, here };
  }
  async function returned(fn, here, deep) {
    if (!fn.body || deep > DEEP) return null;
    if (!ts.isBlock(fn.body)) return value(fn.body, here, deep + 1);
    const all = [];
    (function walk(n) { if (ts.isReturnStatement(n)) { if (n.expression) all.push(n.expression); return; } if (!isFn(n)) ts.forEachChild(n, walk); })(fn.body);
    return any(await Promise.all(all.slice(-4).map((n) => value(n, here, deep + 1))));
  }
  // The value a context's provider hands down, in the file that makes it or
  // that brings it in
  async function provided(id, here, deep) {
    const found = here.imports.has(id.text) ? await reach.meant(here, id.text) : { here, name: id.text };
    if (!found?.here?.source) return null;
    const { here: there, name } = found, own = name === "default" ? null : name;
    let attr = null;
    (function walk(n) {
      if (attr) return;
      if (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) { const tag = n.tagName.getText(); if (own ? tag === own || tag === `${own}.Provider` : /\.Provider$/.test(tag)) attr = n.attributes.properties.find((p) => ts.isJsxAttribute(p) && p.name.getText() === "value"); }
      if (!attr) ts.forEachChild(n, walk);
    })(there.source);
    return attr?.initializer && ts.isJsxExpression(attr.initializer) ? value(attr.initializer.expression, there, deep + 1) : null;
  }

  // ---- Followed to its end ----
  async function follow(v, out, deep = 0) {
    if (!v || deep > DEEP || out.seen.size > MANY) return;
    if (v.any) { for (const one of v.any) await follow(one, out, deep); return; }
    if (v.prop) { out.unknown.add(`prop ${v.prop}`); return; }
    if (v.fn) { if (v.fn.body) await walk(v.fn.body, v.here, out, deep + 1); return; }
    if (v.run) return walk(v.run, v.here, out, deep + 1);
    if (v.call) return walk(v.call, v.here, out, deep + 1);
  }
  async function walk(root, here, out, deep) {
    if (out.seen.has(root)) return;
    out.seen.add(root);
    const offers = offersOf(root);
    for (const f of factsIn(root, offers)) if (ENDS.test(f) && !/Escape key$/.test(f)) out.ends.add(f.startsWith("send ") ? `go ${f.slice(5)}` : f);
    const names = [];
    (function look(n) {
      if (ts.isTypeNode(n)) return;
      if (offers?.has(n)) { const words = offered(n); if (words) out.ends.add(`offers ${words}`); return; }
      endsOf(n, out.ends);
      if (ts.isPropertyAccessExpression(n)) { let at = n; while (ts.isPropertyAccessExpression(at)) at = bare(at.expression); if (ts.isIdentifier(at) || at.kind === ts.SyntaxKind.ThisKeyword) { names.push(n); return; } }
      if (ts.isIdentifier(n) && reads(n)) names.push(n);
      ts.forEachChild(n, look);
    })(root);
    for (const n of names) {
      let at = n;
      while (ts.isPropertyAccessExpression(at)) at = bare(at.expression);
      const v = await value(n, here, deep), asked = ts.isCallExpression(n.parent) && n.parent.expression === n;
      if (v && (v.fn || v.run || v.any || v.prop)) await follow(v, out, deep + 1);
      // An imported call that can't be followed, by its name
      else if (asked && !v && (at.kind === ts.SyntaxKind.ThisKeyword || here.outside.has(at.text) || here.imports.has(at.text))) { if (!/^(?:toast|format|clsx|cn|z|dayjs|moment|console|track|logger|set|get|v4|uuid|nanoid)$/i.test(at.text ?? "")) out.unknown.add(at.text ? nameOf(n) : n.getText()); }
      // const { data, error } = usePayments(): a hook of a package it is from
      // One that nothing declares (it is commented out, say) leads who knows where
      else if (asked && !v && ts.isIdentifier(at)) { const d = await named(at.text, at.parent, here), init = d?.init && bare(d.init); if (!d && !(at.text in globalThis) && !/^(?:alert|confirm|prompt|navigateTo|\$fetch)$/.test(at.text)) out.unknown.add(nameOf(n)); if (init && ts.isCallExpression(init) && /^use[A-Z]/.test(nameOf(init.expression)) && !/^use(?:Router|Navigat\w*|Translation\w*|QueryClient|State|Ref|Form|Toast|Theme)$/.test(nameOf(init.expression))) out.unknown.add(nameOf(n)); }
    }
  }

  // ---- The controls of a file ----
  const NOT = /^on(?:Open|Close|Mouse|Pointer|Key|Focus|Blur|Scroll|Load|Error|Layout|Hover|Touch|Drag|Drop|Animation|Transition|Settled|Success|Resize|Mount|Unmount|Ready|End|Play|Pause|Escape|Interact|Composition|Wheel|Toggle|Dismiss|Cancel|Ended|Time|Content|Text|Refresh|Viewable|Render|View|Init|Move|Region|Map|Exit|Enter)/;
  function sites(source) {
    const out = [];
    (function look(n) {
      if (ts.isJsxAttribute(n) && n.initializer && ts.isJsxExpression(n.initializer) && n.initializer.expression) {
        const on = n.name.getText(), tag = n.parent.parent, name = tag.tagName.getText(), form = /(?:^|\.)[Ff]orm$/.test(name);
        if ((/^on[A-Z]/.test(on) && !NOT.test(on)) || on === "formAction" || (on === "action" && form)) out.push({ attr: n, on, tag, name, form, node: ts.isJsxOpeningElement(tag) ? tag.parent : tag, does: n.initializer.expression });
      }
      // { label: "Settings", onClick: () => navigateTo("/settings") }, of a menu
      if (ts.isObjectLiteralExpression(n) && !(ts.isPropertyAssignment(n.parent) && keyOf(n.parent) === "action")) { const at = (re) => n.properties.find((p) => re.test(keyOf(p) ?? "")), does = at(/^(?:onClick|onSelect|onPress|click|handler|command)$/), label = at(/^(?:label|title|name|text)$/), words = label && ts.isPropertyAssignment(label) ? tidy(textOf(label.initializer)) : null; if (does && words && (ts.isMethodDeclaration(does) || ts.isPropertyAssignment(does))) out.push({ attr: does, on: "item", name: "menu", form: false, kind: "press", words, does: ts.isMethodDeclaration(does) ? does : does.initializer }); }
      ts.forEachChild(n, look);
    })(source);
    return out.map((one) => ({ ...one, ...(one.words ? {} : calledBy(one)), part: partOf(one.attr), at: [one.attr.getStart(), one.attr.getEnd()] }));
  }
  // What a person knows it by: its words, else what it is of
  function calledBy({ node, tag, name, on, form, does }) {
    if (form) {
      let words = null;
      (function look(n) { if (words) return; const t = ts.isJsxElement(n) ? n.openingElement : ts.isJsxSelfClosingElement(n) ? n : null; if (t && t !== tag && /button$|submit/i.test(t.tagName.getText()) && !/type="button"/.test(t.getText())) words = tidy(wordsOn(n)[0]) ?? null; ts.forEachChild(n, look); })(node);
      return { kind: "press", words };
    }
    const facts = new Set();
    controlsIn(node, facts);
    const of = [...facts].find((f) => /^(?:press|fill) /.test(f)), at = of?.slice(of.indexOf(" ") + 1).split("\t")[0];
    if (at) return { kind: of.startsWith("fill ") ? "fill" : "press", words: at };
    const words = /^on(?:Click|Press|Tap)$|^formAction$/.test(on) ? tidy(wordsOn(node)[0]) : null;
    if (words) return { kind: "press", words };
    // <DeleteDialog onConfirm={remove}>: its own name, and what it says happens
    if (/^[A-Z]/.test(name) && !/^on(?:Click|Press|Change|ValueChange|CheckedChange|Submit|Select|Tap)$/.test(on)) return { kind: "press", words: null, own: `${name}.${on}` };
    return { kind: /Change$/.test(on) ? "fill" : "press", words: null, own: /^[A-Za-z_$][\w$.]*$/.test(does.getText()) ? does.getText().split(".").at(-1) : null };
  }
  // The same of a Vue or Svelte file's markup
  const TAG = /<([A-Za-z][\w.-]*)\b((?:[^>"'{]|"[^"]*"|'[^']*'|\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\})*)>/g, ON = /(?:^|\s)(?:@|v-on:|on:|on)(click|press|submit|change|input|update:model-?[vV]alue|confirm|save|delete|select)((?:[.|]\w+)*)=(?:"([^"]*)"|'([^']*)'|\{((?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*)\})/g;
  function sitesInMarkup(text) {
    const out = [], page = text.replace(/<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>|<!--[\s\S]*?-->/g, (all) => all.replace(/[^\n]/g, " "));
    for (const m of page.matchAll(TAG)) for (const e of m[2].matchAll(ON)) {
      const code = (e[3] ?? e[4] ?? e[5] ?? "").trim();
      if (!code) continue;
      const from = m.index + m[0].length, tag = m[1], end = page.indexOf(`</${tag}`, from), inside = m[0].endsWith("/>") || end < 0 ? "" : idleWords(page.slice(from, end)), form = /form$/i.test(tag), button = form ? /<(?:button|\w*Button)\b[^>]*>([\s\S]*?)<\//i.exec(inside)?.[1] ?? "" : inside;
      const words = /\{/.test(button) || (!form && /<(?:div|p|li|h\d|button)\b/.test(button)) ? null : tidy(squash(button.replace(/<[^>]*>/g, " ")));
      const source = parseCode(/^(?:[\w$.]+|\(?[\w$, {}]*\)?\s*=>[\s\S]*|(?:async\s+)?function\b[\s\S]*)$/.test(code) ? `(${code})` : `() => { ${code} }`, false);
      out.push({ on: `on${e[1]}`, name: tag, form, kind: /change|input|update/.test(e[1]) ? "fill" : "press", words, own: words ? null : squash(code).replace(/\(.*$/, "").slice(0, 60), part: null, does: source.statements[0]?.expression, at: [m.index, from], text: code });
    }
    return out;
  }
  // Every control of a file with where it leads: [{ kind, words, own, part,
  // on, at, ends, unknown, also }]. also: what the app's server does for it
  async function of(file) {
    const here = await reach.at(file);
    if (!here) return [];
    const all = /\.(?:vue|svelte)$/.test(file) ? [...sitesInMarkup((await read(file)) ?? ""), ...sites(here.source)] : sites(here.source), out = [];
    for (const one of all.slice(0, 80)) {
      const to = { ends: new Set(), unknown: new Set(), seen: new Set() }, does = one.does && bare(one.does);
      if (!does) continue;
      const v = await value(does, here);
      if (v && (v.fn || v.run || v.any || v.prop)) await follow(v, to); else if (ts.isCallExpression(does)) await walk(does, here, to, 0); else to.unknown.add(squash(does.getText()).slice(0, 60));
      const also = new Set();
      for (const f of to.ends) if (/^call (?:send to|delete through) /.test(f)) for (const g of await asks(f)) also.add(g);
      out.push({ kind: one.kind, words: one.words, own: one.own ?? null, part: one.part, on: `${one.name} ${one.on}`, form: Boolean(one.form), text: squash(does.getText()).slice(0, 200), at: one.at, ends: to.ends, unknown: to.unknown, also, sets: setsPage(does) || [...to.seen].some(setsPage) });
    }
    return out;
  }
  // What each part of a file does by itself as it is opened: its effects, and
  // those of the app's hooks it uses. part → { ends, unknown, also }
  const EFFECT = /^(?:useEffect|useLayoutEffect|useFocusEffect|useIsomorphicLayoutEffect|useMount|onMount|onMounted)$/;
  async function opening(file) {
    const here = await reach.at(file), out = new Map();
    if (!here || /\.(?:vue|svelte)$/.test(file)) return out;
    const parts = [];
    (function look(n) { if (isFn(n)) { const name = isPart(n); if (name && n.body) { parts.push([name, n]); } } ts.forEachChild(n, look); })(here.source);
    for (const [name, fn] of parts.slice(0, 20)) {
      const to = { ends: new Set(), unknown: new Set(), seen: new Set(), also: new Set() }, had = new Set();
      await (async function within(body, there, deep) {
        if (had.has(body) || deep > 3) return;
        had.add(body);
        const calls = [];
        (function look(n) { if (n !== body && isFn(n) && !EFFECT.test(nameOf(n.parent?.expression ?? n))) return; if (ts.isCallExpression(n)) calls.push(n); ts.forEachChild(n, look); })(body);
        for (const call of calls) {
          const by = nameOf(call.expression);
          if (EFFECT.test(by)) {
            const [first, deps] = call.arguments.map(bare), v = first && await value(first, there), mine = { ...to, ends: new Set() };
            if (v) await follow(v, mine);
            // What waits for something else to change saves then, not as it opens
            const once = /mount$|^onMounted$/i.test(by) || (deps && ts.isArrayLiteralExpression(deps) && !deps.elements.length);
            for (const end of mine.ends) to.ends.add(once || !DATA.test(end) ? end : `unsaid ${end}`);
          } else if (/^use[A-Z]/.test(by) && ts.isIdentifier(call.expression)) { const d = await named(by, call, there), v = d && !(d.init && ts.isCallExpression(bare(d.init))) ? await valueOf(d, 0) : null; if (v?.fn?.body) await within(v.fn.body, v.here, deep + 1); }
        }
      })(fn.body, here, 0);
      for (const f of to.ends) if (/^call (?:send to|delete through) /.test(f)) for (const g of await asks(f)) to.also.add(g);
      out.set(name, to);
    }
    return out;
  }
  return { of, opening };
}

// Each control of one version with the same one of the other: by its words in
// its part, by its words, by what it is given to do, then the only one left
export function sameSites(was, is) {
  const pairs = [], a = new Set(was), b = new Set(is), plain = (words) => words.toLowerCase().replace(/[^\p{L}\d]+/gu, " ").trim();
  for (const key of [(s) => s.words && `${s.part}|${s.kind}|${plain(s.words)}`, (s) => s.words && `${s.kind}|${plain(s.words)}`, (s) => `${s.part}|${s.on}|${s.own ?? s.text}`, (s) => `${s.part}|${s.on}`]) {
    const by = (all) => { const out = new Map(); for (const s of all) { const k = key(s); if (k) out.set(k, [...out.get(k) ?? [], s]); } return out; }, [x, y] = [by(a), by(b)];
    // Two that read alike can't be told apart
    for (const [k, mine] of x) if (mine.length === 1 && y.get(k)?.length === 1) { const [one, other] = [mine[0], y.get(k)[0]]; if (one.words && other.words && one.kind === other.kind && plain(one.words) !== plain(other.words) && one.text !== other.text) continue; pairs.push([one, other]); a.delete(one); b.delete(other); }
  }
  return pairs;
}
// setConfirmDeleteId(id), dialog.value = true, open = true: something else on
// the page is there now, and may do the rest. What tells or closes isn't
const OPENS = /confirm|dialog|modal|open|show|sheet|drawer|popup|popover|prompt|todelete|deleteid|deletetarget/i, TELLS = /toast|error|alert|message|notif/i;
function setsPage(node) {
  let is = false;
  const off = (value) => !value || /^(?:false|null|undefined|""|'')$/.test(value.getText()), opens = (name) => OPENS.test(name) && !TELLS.test(name);
  (function walk(n) {
    if (is) return;
    if (ts.isCallExpression(n)) { const name = nameOf(n.expression) ?? ""; is = opens(name) && (/^set[A-Z]/.test(name) ? !off(n.arguments[0]) : /^(?:on)?(?:open|show|confirm)/i.test(name) && name !== "confirm"); }
    else if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.EqualsToken) is = opens(n.left.getText()) && !off(n.right);
    if (!is) ts.forEachChild(n, walk);
  })(node);
  return is;
}
const DATA = /^(?:call|add|change|save|delete|does (?:create|update|delete|remove|add|save|run) )/;
// What one leads to that the other doesn't, by any way: nothing where a name
// that can't be followed came or went with it
export function newEnds(is, was) {
  if ([...was.unknown].some((name) => !is.unknown.has(name))) return [];
  // “Delete” asks on the page now, not in the browser's box: what it did is
  // the next button's
  const asks = was.sets && ![...was.ends].some((f) => DATA.test(f) || f.startsWith("go "));
  const has = (f) => (asks && (DATA.test(f) || f === "sure first")) || was.ends.has(f) || was.also.has(f) || was.ends.has(`unsaid ${f}`) || was.ends.has(`unsaid ${f.split(" ")[0]}`);
  // Its address is another, and what the server does there is the same
  const fresh = [...is.ends].filter((f) => !f.startsWith("unsaid ") && !has(f) && !is.ends.has(`unsaid ${f}`)), told = new Set([...was.ends, ...was.also].filter((f) => DATA.test(f)));
  // What the server did at the address is done all the same
  const still = is.also.size > 0 && [...is.also].every((g) => was.ends.has(g) || was.also.has(g));
  return fresh.filter((f) => !(still && f.startsWith("call ")) && !(DATA.test(f) && told.size && ![...told].every((g) => is.ends.has(g) || is.also.has(g))));
}

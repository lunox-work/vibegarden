import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Face, GitHubMark, Icon, Link, Logo, Marker, Working, askFor, faceOf, go, leave, useLast } from "./parts.jsx";

// What is round every page: where to go, the search over everything, who is here
const PLACES = [["/pulls", "Pull requests"], ["/repositories", "Repositories"]], ROOM = 176, MAC = /Mac|iPhone|iPad/.test(navigator.userAgent), KEY = "narrow";

export function Frame({ me, path, main, children }) {
  const [narrow, fold] = useState(() => localStorage.getItem(KEY) === "1"), [searching, search] = useState(false);
  const pressed = useRef(false), warm = useRef(0);
  const turn = () => fold((was) => { try { localStorage.setItem(KEY, was ? "0" : "1"); } catch {} return !was; });
  const going = (useLast("/pulls") ?? []).filter((p) => !p.done).length, here = (to) => (to === path ? "page" : undefined);
  // The page has its new width at once, and slides to its place as one piece
  useLayoutEffect(() => {
    if (!pressed.current) return;
    pressed.current = false;
    if (innerWidth <= 860 || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const on = main.current, slide = on.animate([{ transform: `translateX(${narrow ? ROOM : -ROOM}px)` }, { transform: "none" }], { duration: 260, easing: "cubic-bezier(.32,.72,0,1)" });
    on.style.zIndex = 7; slide.onfinish = slide.oncancel = () => { on.style.zIndex = ""; };
  }, [narrow]);
  // Names come after a moment, and at once from then on, until the sidebar is left
  const over = (e) => { const nav = e.currentTarget; if (e.target.closest("[data-tip]") && !warm.current) warm.current = setTimeout(() => nav.setAttribute("data-warm", ""), 420); }, left = (e) => { clearTimeout(warm.current); warm.current = 0; e.currentTarget.removeAttribute("data-warm"); };
  useEffect(() => { const on = (e) => { if (e.key.toLowerCase() === "k" && (MAC ? e.metaKey : e.ctrlKey) && !document.querySelector("dialog[open]:not(.palette)")) { e.preventDefault(); search((was) => !was); } }; addEventListener("keydown", on); return () => removeEventListener("keydown", on); }, []);
  // The count beside the name ends when the pull requests do, whichever page is open
  useEffect(() => { if (!going || path === "/pulls") return; const timer = setInterval(() => askFor("/pulls").catch(() => {}), 10_000); return () => clearInterval(timer); }, [going > 0, path]);
  return <div className={narrow ? "app inside narrow" : "app inside"}><nav aria-label="Main" onPointerOver={over} onPointerLeave={left}>
    <div className="top"><Logo to="/pulls" /><button type="button" className="fold" onClick={() => { pressed.current = true; turn(); }} aria-expanded={!narrow} aria-label={narrow ? "Open the sidebar" : "Fold the sidebar"} data-tip={narrow ? "Open the sidebar" : "Fold the sidebar"}><Icon name="sidebar" /></button></div>
    <button type="button" className="find" onClick={() => search(true)} aria-label="Search" aria-keyshortcuts={MAC ? "Meta+K" : "Control+K"} data-tip="Search"><Icon name="search" /><span>Search</span><kbd>{MAC ? "⌘ K" : "Ctrl K"}</kbd></button>
    <div className="places"><Marker on={path} /><ul>{PLACES.map(([to, name]) => <li key={to}><Link to={to} aria-current={here(to)} data-tip={name}><Icon name={to.slice(1)} /><span>{name}</span>{to === "/pulls" && going > 0 && <em><Working />{going}<span className="heard"> being opened</span></em>}</Link></li>)}</ul></div>
    <Who me={me} here={here("/account")} /></nav>
    <main ref={main} tabIndex={-1}><div className="arrive" key={path}>{children}</div></main>
    {searching && <Palette me={me} turn={turn} close={() => search(false)} />}</div>;
}

// Who is here, and what opens over their name
function Who({ me, here }) {
  const [open, set] = useState(false), box = useRef(null), id = useId();
  useEffect(() => {
    if (!open) return;
    const away = (e) => { if (!box.current.contains(e.target)) set(false); }, key = (e) => { if (e.key === "Escape") { set(false); box.current.querySelector(".me").focus(); } };
    addEventListener("pointerdown", away); addEventListener("keydown", key);
    return () => { removeEventListener("pointerdown", away); removeEventListener("keydown", key); };
  }, [open]);
  return <div className="who" ref={box} onBlur={(e) => { if (e.relatedTarget && !box.current.contains(e.relatedTarget)) set(false); }}>
    <button type="button" className="me" aria-current={here} aria-expanded={open} aria-controls={id} aria-label={`${me.user.name}, account`} onClick={() => set(!open)} data-tip={me.user.name}><Face name={me.user.name} src={me.user.image} /><span><b>{me.user.name}</b>{me.github && <small>{me.github}</small>}</span><Icon name="updown" /></button>
    <div className="menu" id={id} inert={!open} data-open={open || undefined}><p>{me.user.email}</p><Link to="/account" onClickCapture={() => set(false)}><Icon name="account" />Account</Link><button type="button" onClick={leave}><Icon name="out" />Sign out</button></div></div>;
}

// Everything there is to go to, by its name
const SOME = 6;
function Palette({ me, turn, close }) {
  const box = useRef(null), [words, say] = useState(""), [at, move] = useState(0), pulls = useLast("/pulls") ?? [], repos = useLast("/repositories?fresh") ?? [], id = useId();
  useEffect(() => { box.current.showModal(); }, []);
  const asked = words.trim().toLowerCase().split(/\s+/).filter(Boolean), fits = (text) => asked.every((word) => text.toLowerCase().includes(word));
  const groups = [
    ["Go to", [...PLACES, ["/account", "Account"]].map(([to, name]) => ({ key: to, name, icon: <Icon name={to.slice(1)} />, run: () => go(to) }))],
    ["Pull requests", pulls.map((p) => ({ key: `${p.repo}#${p.pr}`, name: p.title, more: `${p.repo.split("/")[1]} #${p.pr}`, also: `${p.by} ${p.result?.pages.map((page) => page.name).join(" ") ?? ""}`, icon: <Face name={p.by} src={faceOf(p.by)} />, run: () => go(`/pulls#${p.repo}-${p.pr}`) }))],
    ["Repositories", repos.map((r) => ({ key: r.name, name: r.name, icon: <Icon name="repositories" />, run: () => go(`/repositories?find=${encodeURIComponent(r.name)}`), quiet: true }))],
    ["Do", [{ key: "add", name: "Add repositories", icon: <GitHubMark />, run: () => location.assign(me.install) }, { key: "try", name: "Try an open pull request", icon: <Icon name="pulls" />, run: () => go("/start") }, { key: "fold", name: "Fold or open the sidebar", icon: <Icon name="sidebar" />, run: turn, wide: true }, { key: "out", name: "Sign out", icon: <Icon name="out" />, run: leave }]],
  ].map(([title, list]) => [title, list.filter((x) => (asked.length || !x.quiet) && fits(`${x.name} ${x.more ?? ""} ${x.also ?? ""}`)).slice(0, SOME)]).filter(([, list]) => list.length);
  const all = groups.flatMap(([, list]) => list), on = Math.min(at, all.length - 1), pick = (x) => { box.current.close(); x.run(); };
  useEffect(() => { box.current.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" }); }, [on, words]);
  const key = (e) => { const by = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (by && all.length) { e.preventDefault(); move((on + by + all.length) % all.length); } else if (e.key === "Enter" && all[on] && !e.nativeEvent.isComposing) { e.preventDefault(); pick(all[on]); } };
  return <dialog ref={box} className="palette" aria-label="Search" onClose={close} onClick={(e) => { if (e.target === box.current) box.current.close(); }}>
    <label><Icon name="search" /><input autoFocus role="combobox" aria-expanded="true" aria-controls={id} aria-activedescendant={all[on] ? `${id}-${on}` : undefined} aria-label="Search" placeholder="Search pull requests, repositories…" value={words} onChange={(e) => { say(e.target.value); move(0); }} onKeyDown={key} /><kbd>esc</kbd></label>
    <div role="listbox" id={id} aria-label="Found">{groups.map(([title, list]) => <div key={title} role="group" aria-label={title}><p aria-hidden="true">{title}</p>{list.map((x) => { const i = all.indexOf(x); return <div key={x.key} role="option" id={`${id}-${i}`} className={x.wide ? "wide" : undefined} aria-selected={i === on} onPointerMove={() => { if (i !== on) move(i); }} onClick={() => pick(x)}>{x.icon}<span>{x.name}</span>{x.more && <small>{x.more}</small>}</div>; })}</div>)}{!all.length && <p className="empty">Nothing here has “{words.trim()}” in its name.</p>}</div></dialog>;
}

import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { sideOf, sidesOf } from "../../../scripts/showcase/sides.mjs";
import { ask, signOut } from "./api.js";

// Where somebody is, as the address says
export function go(to) { history.pushState(null, "", to); scrollTo(0, 0); dispatchEvent(new PopStateEvent("popstate")); }
export function usePath() {
  const [path, set] = useState(location.pathname);
  useEffect(() => { const on = () => set(location.pathname); addEventListener("popstate", on); return () => removeEventListener("popstate", on); }, []);
  return path;
}
export function Link({ to, children, ...more }) {
  return <a href={to} onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return; e.preventDefault(); go(to); }} {...more}>{children}</a>;
}

// { value, error, again }. Asked again every `every` ms while it says to
export function useAsked(run, deps, every = () => 0) {
  const [state, set] = useState({ value: null, error: null }), turn = useRef(0);
  const again = useCallback(async () => {
    const mine = ++turn.current;
    try { const value = await run(); if (mine === turn.current) set({ value, error: null }); } catch (error) { if (mine === turn.current) set((s) => ({ ...s, error })); }
  }, deps);
  useEffect(() => { set({ value: null, error: null }); again(); return () => { turn.current++; }; }, [again]);
  const wait = state.value ? every(state.value) : 0;
  useEffect(() => { if (!wait) return; const timer = setInterval(again, wait); return () => clearInterval(timer); }, [wait, again]);
  return { ...state, again };
}

// Off to GitHub to choose repositories: which there were is kept, to tell what
// is new once they are back
export const HAD = "had", LIST = "/repositories?fresh";
export const leaving = () => { const names = (last(LIST) ?? []).map((r) => r.name); if (names.length) sessionStorage.setItem(HAD, JSON.stringify(names)); };
// What an answer said last, in this browser until they sign out: a page shows
// it at once, and what is new comes in its place. Kept as long as it is right
const KEPT = "kept:", kept = new Map(), coming = new Map(), answered = new Map(), JUST = 10_000;
const last = (path) => { if (!kept.has(path)) { try { kept.set(path, JSON.parse(localStorage.getItem(KEPT + path))); } catch { kept.set(path, null); } } return kept.get(path); };
const watching = new Set();
export function keep(path, value) { kept.set(path, value); for (const told of watching) told(); try { localStorage.setItem(KEPT + path, JSON.stringify(value)); } catch {} }
export function forget() { kept.clear(); coming.clear(); answered.clear(); try { for (const key of Object.keys(localStorage)) if (key.startsWith(KEPT)) localStorage.removeItem(key); } catch {} }
const watch = (told) => { watching.add(told); return () => watching.delete(told); };
// What an answer said last, without asking: as it changes, whoever asked
export const useLast = (path) => useSyncExternalStore(watch, () => last(path));
export const leave = async () => { await signOut(); forget(); location.assign("/"); };
// Asked once, however many ask at the same time. While setting up, GitHub is
// asked anew who they are: they have just been there and changed it
export function askFor(path) {
  if (!coming.has(path)) { const asked = ask(path === "/me" && (location.pathname === "/start" || sessionStorage.getItem(HAD)) ? "/me?fresh" : path).then((value) => { if (coming.get(path) === asked) { keep(path, value); answered.set(path, Date.now()); } return value; }).finally(() => { if (coming.get(path) === asked) coming.delete(path); }); coming.set(path, asked); asked.catch(() => {}); }
  return coming.get(path);
}
// A page that shows something doesn't speak of one answer that failed to come,
// only of several. It asks again by itself: where nothing came, as the
// connection is back, and as the page is looked at again
export function useKept(path, every = () => 0) {
  const [state, set] = useState(() => ({ value: last(path), error: null, missed: 0, now: Date.now() - (answered.get(path) ?? 0) < JUST })), here = useRef(true);
  const again = useCallback(() => askFor(path).then((value) => { if (here.current) set({ value, error: null, missed: 0, now: true }); }, (error) => { if (here.current) set((s) => ({ ...s, error, missed: s.missed + 1 })); }), [path]);
  useEffect(() => { here.current = true; if (!state.now) again(); return () => { here.current = false; }; }, [again]);
  useEffect(() => { const back = () => { if (!document.hidden) again(); }; document.addEventListener("visibilitychange", back); addEventListener("online", back); return () => { document.removeEventListener("visibilitychange", back); removeEventListener("online", back); }; }, [again]);
  const wait = state.value ? every(state.value) : state.error && state.error.status !== 401 ? 10_000 : 0;
  useEffect(() => { if (!wait) return; const timer = setInterval(again, wait); return () => clearInterval(timer); }, [wait, again]);
  return { ...state, error: state.value && state.missed < 3 && ![401, 403].includes(state.error?.status) ? null : state.error, again };
}

export function Button({ busy, quiet, children, onClick, ...more }) {
  const [going, set] = useState(false), here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  return <button type="button" className={quiet ? "button quiet" : "button"} disabled={going || busy} onClick={async () => { set(true); try { await onClick(); } finally { if (here.current) set(false); } }} {...more}>{going && <Working />}{children}</button>;
}
// The search over everything, at the top right of each page: in its head, or
// where the window is narrow, in the bar above it. The frame opens it
export const MAC = /Mac|iPhone|iPad/.test(navigator.userAgent);
export const Find = () => <button type="button" className="find" onClick={() => dispatchEvent(new Event("find"))} aria-label="Search" aria-keyshortcuts={MAC ? "Meta+K" : "Control+K"}><Icon name="search" /><span>Search</span><kbd>{MAC ? "⌘ K" : "Ctrl K"}</kbd></button>;
// Dots that take turns: something is being done
export const Working = () => <span className="working" aria-hidden="true">{Array.from({ length: 9 }, (_, i) => <b key={i} />)}</span>;
export const Problem = ({ error, again }) => <div className="problem" role="alert"><p>{error.message}</p>{again && <Button quiet onClick={again}>Try again</Button>}</div>;
// Shaped as what is coming
export const PullsComing = () => <ul className="pulls coming" role="status" aria-label="Loading">{[1, 0, 0].map((large, i) => <li key={i}><article><div className="what"><i className="round" /><div><i /><i /></div></div>{large > 0 && <div className="opening"><i /><i /></div>}</article></li>)}</ul>;
export const RowsComing = () => <ul className="repos coming" role="status" aria-label="Loading">{Array.from({ length: 8 }, (_, i) => <li key={i}><i /><i /></li>)}</ul>;
export const Loading = ({ rows = 3 }) => <div className="loading" role="status" aria-label="Loading">{Array.from({ length: rows }, (_, i) => <i key={i} />)}</div>;

const WORDS = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
export function Ago({ at }) {
  const s = (new Date(at) - Date.now()) / 1000, [n, unit] = Math.abs(s) < 60 ? [0, "minute"] : Math.abs(s) < 3600 ? [s / 60, "minute"] : Math.abs(s) < 86400 ? [s / 3600, "hour"] : [s / 86400, "day"];
  return <time dateTime={new Date(at).toISOString()} title={new Date(at).toLocaleString()}>{n ? WORDS.format(Math.round(n), unit) : "just now"}</time>;
}

// The landing page's own mark
const Tree = () => <svg viewBox="0 0 32 32" aria-hidden="true"><path d="M16 29V11.5M16 21Q16 17.5 9.8 15.6M16 19Q16 16 22.2 15.6" fill="none" stroke="#8f664b" strokeWidth="2.8" strokeLinecap="round" /><circle cx="6.5" cy="13" r="4.4" fill="#539f5e" /><circle cx="25.5" cy="13" r="3.2" fill="none" stroke="#539f5e" strokeWidth="2.2" /><circle cx="16" cy="6" r="4" fill="#3c8a58" /></svg>;
export const Logo = ({ to }) => { const what = <><Tree /><span>vibegarden</span></>; return to ? <Link className="logo" to={to}>{what}</Link> : <span className="logo">{what}</span>; };
// Whoever opened it, as GitHub shows them: their letter until it is there, or where it isn't
export function Face({ name, src, square }) {
  const [broken, set] = useState(false), [there, come] = useState(false);
  return <span className={square ? "face square" : "face"} aria-hidden="true">{name.slice(0, 1).toUpperCase()}{src && !broken && <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" style={there ? undefined : { opacity: 0 }} onLoad={() => come(true)} onError={() => set(true)} />}</span>;
}
export const faceOf = (login) => `https://avatars.githubusercontent.com/${encodeURIComponent(login.replace(/\[bot\]$/, ""))}?s=64`;

// One side of a picture of two, cut out of it
const Side = ({ picture, side, size: [width, height] }) => <img className="side" src={picture} alt="" draggable="false" style={{ width: `${(width / side.w) * 100}%`, left: `${(-side.x / side.w) * 100}%`, top: `${(-side.y / side.h) * 100}%` }} />;
// One mark that goes to whichever of its neighbours is chosen. It is put there
// at first, and where the page changed its width, and slides after that
export function Marker({ on }) {
  const mark = useRef(null);
  const put = (slides) => {
    if (!mark.current) return;
    const { style, parentElement: round } = mark.current, to = round.querySelector("[aria-pressed=true],[aria-current=page]");
    style.transitionDuration = slides && style.opacity === "1" ? "" : "0s"; style.opacity = to ? "1" : "0";
    if (to) { style.transform = `translate(${to.offsetLeft}px,${to.offsetTop}px)`; style.width = `${to.offsetWidth}px`; style.height = `${to.offsetHeight}px`; }
  };
  useLayoutEffect(() => put(true), [on]);
  useEffect(() => { let was = 0; const size = new ResizeObserver(([e]) => { if (was !== (was = e.contentRect.width)) put(false); }); size.observe(mark.current.parentElement); return () => size.disconnect(); }, []);
  return <i ref={mark} className="marker" aria-hidden="true" />;
}
// A picture's sides without the paper they were drawn on, each in a frame of
// the page's own, and dots in their place until it is there
const had = new Set();
export function Panes({ page }) {
  const fresh = useRef(!had.has(page.picture)), [size, measure] = useState(null), sides = size && (page.isNew ? [sideOf(...size)] : sidesOf(...size));
  useEffect(() => { if (size) had.add(page.picture); }, [!!size]);
  if (!size) return <span className="panes coming"><i />{!page.isNew && <i />}<img className="unseen" src={page.picture} loading="lazy" alt={altOf(page)} onLoad={(e) => measure([e.target.naturalWidth, e.target.naturalHeight])} onError={() => measure([0, 0])} /></span>;
  if (!sides || !size[0]) return <img src={page.picture} alt={altOf(page)} />;
  return <span className={fresh.current ? "panes fresh" : "panes"} role="img" aria-label={altOf(page)}>{sides.map((side, i) => <span key={i}>{!page.isNew && <small>{i ? "After" : "Before"}</small>}<span className="pane" style={{ aspectRatio: side.w / side.h }}><Side picture={page.picture} side={side} size={size} /></span></span>)}</span>;
}
// The after laid over the before, as far as the handle: dragged, or by the arrow keys
// The first time, it shows what it does: from all of the before to half
let shown = false;
function Over({ page, size }) {
  const [at, set] = useState(shown ? 50 : 100), [eases, ease] = useState(!shown), [before, after] = sidesOf(...size);
  useEffect(() => { shown = true; const soon = setTimeout(() => set(50), 180); return () => clearTimeout(soon); }, []);
  return <div className={eases ? "over eases" : "over"} style={{ "--at": `${at}%`, "--shape": before.w / before.h }}><Side picture={page.picture} side={before} size={size} /><div><Side picture={page.picture} side={after} size={size} /></div><b>Before</b><b>After</b><i aria-hidden="true" /><input type="range" autoFocus min="0" max="100" step="0.5" value={at} onChange={(e) => { ease(false); set(+e.target.value); }} aria-label="How much of the before is shown" aria-valuetext={`${Math.round(at)}% before`} /></div>;
}
// The pictures at their full size, over the page: those of one pull request,
// and on into the next. How they are compared stays as it was left
const BESIDE = "beside";
export function Large({ pages, at, move, close }) {
  const box = useRef(null), page = pages[at], more = pages.length > 1, [ready, measure] = useState(null), [beside, set] = useState(() => localStorage.getItem(BESIDE) === "1"), size = ready?.size, there = ready?.page ?? page;
  useEffect(() => { box.current.showModal(); }, []);
  useEffect(() => { let here = true; const image = new Image(); image.src = page.picture; image.decode().then(() => { if (here) measure({ page, size: [image.naturalWidth, image.naturalHeight] }); }, () => { if (here) measure({ page, size: [0, 0] }); }); return () => { here = false; }; }, [page.picture]);
  // The next is there before it is asked for
  useEffect(() => { if (ready && pages[at + 1]) new Image().src = pages[at + 1].picture; }, [ready]);
  const lay = (to) => { set(to); try { localStorage.setItem(BESIDE, to ? "1" : "0"); } catch {} }, can = (by) => !!pages[at + by], turn = (by) => { if (can(by)) move(at + by); }, two = !there.isNew && !!size && !!sidesOf(...size);
  // The arrows the slider has no use for
  const key = (e) => { const by = (two && !beside ? { ArrowUp: -1, ArrowDown: 1 } : { ArrowLeft: -1, ArrowRight: 1 })[e.key]; if (by) { e.preventDefault(); turn(by); } }, hint = (way) => (two && !beside ? { "-1": " ↑", 1: " ↓" } : { "-1": " ←", 1: " →" })[way];
  return <dialog ref={box} className="large" aria-label={`${page.name}, ${page.of.title}`} onKeyDown={key} onClose={() => setTimeout(close, 160)} onClick={(e) => { if (e.target === box.current) box.current.close(); }}>
    <header><div><b>{page.name}{page.isNew && <span className="chip">New page</span>}</b><small><Away to={`https://github.com/${page.of.repo}/pull/${page.of.pr}`}>{page.of.title}</Away></small></div>{more && <span className="turns"><button type="button" onClick={() => turn(-1)} aria-disabled={!can(-1)} aria-label="Previous page" data-tip={`Previous${hint(-1)}`}><Icon name="before" /></button><span aria-live="polite">{at + 1} of {pages.length}</span><button type="button" onClick={() => turn(1)} aria-disabled={!can(1)} aria-label="Next page" data-tip={`Next${hint(1)}`}><Icon name="after" /></button></span>}
      {two && <span className="lay" role="group" aria-label="How to compare"><Marker on={beside} /><button type="button" aria-pressed={!beside} onClick={() => lay(false)}>Slide</button><button type="button" aria-pressed={beside} onClick={() => lay(true)}>Side by side</button></span>}<button type="button" className="shut" aria-label="Close" data-tip="Close" onClick={() => box.current.close()}><Icon name="close" /></button></header>
    <div className="shown">{!size ? null : two && !beside ? <Over page={there} size={size} /> : <Panes key={there.picture} page={there} />}</div></dialog>;
}
export const altOf = (page) => `${page.name}, ${page.isNew ? "a new page" : "before and after"}`;

const DRAWN = {
  pulls: <><circle cx="4" cy="3.5" r="1.75" /><circle cx="4" cy="12.5" r="1.75" /><circle cx="12" cy="12.5" r="1.75" /><path d="M4 5.250v5.500M12 10.750V6a2.500 2.500 0 0 0-2.500-2.500H7.500M9.250 1.500l-2 2 2 2" /></>,
  repositories: <path d="M3 12.250V3.500A1.750 1.750 0 0 1 4.750 1.750H13v9H4.500a1.500 1.500 0 0 0 0 3H13v-3" />,
  account: <><circle cx="8" cy="5.500" r="2.750" /><path d="M2.750 14a5.250 5.250 0 0 1 10.500 0" /></>,
  sidebar: <><rect x="2" y="2.500" width="12" height="11" rx="2.250" /><path d="M6 2.500v11" /></>,
  updown: <path d="m5 6 3-3 3 3M5 10l3 3 3-3" />,
  out: <path d="M6 2.500H4A1.500 1.500 0 0 0 2.500 4v8A1.500 1.500 0 0 0 4 13.500h2M10.500 11l3-3-3-3M13.250 8H6.500" />,
  away: <path d="M6.500 3.500H4A1.500 1.500 0 0 0 2.500 5v7A1.500 1.500 0 0 0 4 13.500h7a1.500 1.500 0 0 0 1.500-1.500V9.500M9.500 2.500h4v4M13.250 2.750 7.500 8.500" />,
  before: <path d="m10 3.500-4.500 4.500 4.500 4.500" />,
  after: <path d="m6 3.500 4.500 4.500L6 12.500" />,
  organization: <><path d="M2.500 13.750h11M3.750 13.750V3A1 1 0 0 1 4.750 2h4a1 1 0 0 1 1 1v10.750M9.750 6.500h1.750a1 1 0 0 1 1 1v6.250" /><path d="M6 5h1.500M6 7.750h1.500M6 10.500h1.500" /></>,
  lock: <><rect x="3.250" y="7" width="9.500" height="6.500" rx="1.500" /><path d="M5.250 7V5a2.750 2.750 0 0 1 5.500 0v2" /></>,
  later: <><circle cx="8" cy="8" r="5.750" /><path d="M8 4.750V8l2.250 1.500" /></>,
  plus: <path d="M8 3v10M3 8h10" />,
  close: <path d="m4 4 8 8M12 4l-8 8" />,
  search: <><circle cx="7" cy="7" r="4.500" /><path d="m10.500 10.500 3.250 3.250" /></>,
};
// A way out of the app, in a tab of its own: this one keeps its place
export const Away = ({ to, children, ...more }) => <a href={to} target="_blank" rel="noreferrer" {...more}>{children}<Icon name="away" /><span className="heard"> (opens GitHub in a new tab)</span></a>;
const reach = ({ all, paused, repositories: n }) => (paused ? "Paused on GitHub, so nothing of it is shown" : all ? "All repositories, new ones too" : `${n} chosen ${n === 1 ? "repository" : "repositories"}`);
// An organization's picture is square and a person's round, as on GitHub
const Kind = ({ one }) => <em className="kind"><Icon name={one.kind === "organization" ? "organization" : "account"} />{one.kind === "organization" ? "Organization" : one.mine ? "Your account" : "Personal"}</em>;
// Whose repositories these are, and where that is changed. One that isn't
// known, as of a page kept from before, has its name alone
export const Connection = ({ one, as: Name = "b", more }) => <><Face name={one.name} src={faceOf(one.name)} square={one.kind === "organization"} /><span><span className="who-it-is"><Name>{one.name}</Name>{one.kind && <Kind one={one} />}</span>{one.kind && <small>{reach(one)}{more}</small>}</span>{!one.kind ? null : one.manage ? <a className="button quiet" href={one.manage} onClick={leaving} aria-label={`${one.all || one.paused ? "Manage" : "Add or remove"} on GitHub, ${one.name}`}>{one.all || one.paused ? "Manage" : "Add or remove"}<Icon name="away" /></a> : <small className="theirs">Its owners manage it</small>}</>;
export const Connections = ({ me }) => <ul className="accounts">{(me.connections ?? []).map((one) => <li key={one.name}><Connection one={one} /></li>)}
  <li><a className="another" href={me.install} onClick={leaving}><Icon name="plus" />Add an organization or account</a></li></ul>;
export const Icon = ({ name }) => <svg className="icon" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.400" strokeLinecap="round" strokeLinejoin="round">{DRAWN[name]}</svg>;
export const GoogleMark = () => <svg viewBox="0 0 24 24" aria-hidden="true" className="mark"><path fill="#4285F4" d="M23.5 12.27c0-.85-.08-1.67-.22-2.45H12v4.64h6.45a5.5 5.5 0 0 1-2.39 3.61v3h3.86c2.26-2.08 3.58-5.15 3.58-8.8Z" /><path fill="#34A853" d="M12 24c3.24 0 5.95-1.07 7.93-2.9l-3.86-3c-1.07.72-2.45 1.15-4.07 1.15-3.13 0-5.78-2.11-6.73-4.95H1.28v3.1A12 12 0 0 0 12 24Z" /><path fill="#FBBC05" d="M5.27 14.3a7.2 7.2 0 0 1 0-4.6V6.6H1.28a12 12 0 0 0 0 10.8l3.99-3.1Z" /><path fill="#EA4335" d="M12 4.75c1.76 0 3.34.6 4.59 1.8l3.43-3.43A11.5 11.5 0 0 0 12 0 12 12 0 0 0 1.28 6.6l3.99 3.1C6.22 6.86 8.87 4.75 12 4.75Z" /></svg>;
export const GitHubMark = () => <svg viewBox="0 0 16 16" aria-hidden="true" className="mark"><path fill="currentColor" d="M8 0a8 8 0 0 0-2.53 15.59c.4.07.55-.17.55-.38v-1.34c-2.23.48-2.7-1.07-2.7-1.07-.36-.93-.89-1.17-.89-1.17-.73-.5.05-.49.05-.49.8.06 1.23.83 1.23.83.72 1.22 1.88.87 2.34.66.07-.52.28-.87.5-1.07-1.77-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.6 7.6 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48v2.2c0 .21.15.46.55.38A8 8 0 0 0 8 0Z" /></svg>;

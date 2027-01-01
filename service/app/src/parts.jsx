import { useCallback, useEffect, useRef, useState } from "react";

// Where somebody is, as the address says
export function go(to) { history.pushState(null, "", to); dispatchEvent(new PopStateEvent("popstate")); }
export function usePath() {
  const [path, set] = useState(location.pathname);
  useEffect(() => { const on = () => { set(location.pathname); scrollTo(0, 0); }; addEventListener("popstate", on); return () => removeEventListener("popstate", on); }, []);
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

export function Button({ busy, quiet, children, onClick, ...more }) {
  const [going, set] = useState(false), here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  return <button type="button" className={quiet ? "button quiet" : "button"} disabled={going || busy} onClick={async () => { set(true); try { await onClick(); } finally { if (here.current) set(false); } }} {...more}>{children}</button>;
}
export const Problem = ({ error, again }) => <div className="problem" role="alert"><p>{error.message}</p>{again && <Button quiet onClick={again}>Try again</Button>}</div>;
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
export function Face({ name, src }) {
  const [broken, set] = useState(false);
  return <span className="face" aria-hidden="true">{name.slice(0, 1).toUpperCase()}{src && !broken && <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => set(true)} />}</span>;
}
export const faceOf = (login) => `https://avatars.githubusercontent.com/${encodeURIComponent(login.replace(/\[bot\]$/, ""))}?s=64`;

// The pictures of one pull request at their full size, over the page
export function Large({ pages, at, move, close }) {
  const box = useRef(null), page = pages[at], more = pages.length > 1;
  useEffect(() => { box.current.showModal(); }, []);
  const turn = (by) => move((at + by + pages.length) % pages.length);
  return <dialog ref={box} className="large" aria-label={page.name} onClose={close} onClick={(e) => { if (e.target === box.current) box.current.close(); }} onKeyDown={(e) => { if (more && /^Arrow(?:Left|Right)$/.test(e.key)) turn(e.key === "ArrowLeft" ? -1 : 1); }}>
    <header><b>{page.name}</b>{page.isNew && <span className="chip">New page</span>}{more && <span className="turns"><button type="button" onClick={() => turn(-1)} aria-label="Previous page">‹</button>{at + 1} of {pages.length}<button type="button" onClick={() => turn(1)} aria-label="Next page">›</button></span>}<button type="button" className="shut" onClick={() => box.current.close()}>Close</button></header>
    <div><img src={page.picture} alt={altOf(page)} /></div></dialog>;
}
export const altOf = (page) => `${page.name}, ${page.isNew ? "a new page" : "before and after"}`;

export const GoogleMark = () => <svg viewBox="0 0 24 24" aria-hidden="true" className="mark"><path fill="#4285F4" d="M23.5 12.27c0-.85-.08-1.67-.22-2.45H12v4.64h6.45a5.5 5.5 0 0 1-2.39 3.61v3h3.86c2.26-2.08 3.58-5.15 3.58-8.8Z" /><path fill="#34A853" d="M12 24c3.24 0 5.95-1.07 7.93-2.9l-3.86-3c-1.07.72-2.45 1.15-4.07 1.15-3.13 0-5.78-2.11-6.73-4.95H1.28v3.1A12 12 0 0 0 12 24Z" /><path fill="#FBBC05" d="M5.27 14.3a7.2 7.2 0 0 1 0-4.6V6.6H1.28a12 12 0 0 0 0 10.8l3.99-3.1Z" /><path fill="#EA4335" d="M12 4.75c1.76 0 3.34.6 4.59 1.8l3.43-3.43A11.5 11.5 0 0 0 12 0 12 12 0 0 0 1.28 6.6l3.99 3.1C6.22 6.86 8.87 4.75 12 4.75Z" /></svg>;
export const GitHubMark = () => <svg viewBox="0 0 16 16" aria-hidden="true" className="mark"><path fill="currentColor" d="M8 0a8 8 0 0 0-2.53 15.59c.4.07.55-.17.55-.38v-1.34c-2.23.48-2.7-1.07-2.7-1.07-.36-.93-.89-1.17-.89-1.17-.73-.5.05-.49.05-.49.8.06 1.23.83 1.23.83.72 1.22 1.88.87 2.34.66.07-.52.28-.87.5-1.07-1.77-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.6 7.6 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48v2.2c0 .21.15.46.55.38A8 8 0 0 0 8 0Z" /></svg>;

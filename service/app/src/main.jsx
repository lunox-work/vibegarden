import { StrictMode, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import { Account, Pulls, Repositories, SignIn, Start } from "./pages.jsx";
import { Frame } from "./frame.jsx";
import { Garden } from "./garden.jsx";
import { Logo, Problem, askFor, forget, go, useKept, usePath } from "./parts.jsx";
import "./style.css";
import "./app.css";

const PLACES = { "/pulls": ["Pull requests", Pulls, "/pulls"], "/repositories": ["Repositories", Repositories, "/repositories?fresh"], "/account": ["Account", Account] };
// Back from GitHub, where whoever had begun already changed which repositories
// there are: to those, and not through setting up again
const done = location.pathname === "/start" && new URLSearchParams(location.search).get("setup_action");
const had = JSON.parse(localStorage.getItem("kept:/me") ?? "null")?.repositories;
if (done && (had > 0 || (had === undefined && done === "update"))) history.replaceState(null, "", done === "request" ? "/repositories?asked" : "/repositories");
// Asked beside who it is, not after: the two take a second each
const early = PLACES[location.pathname]?.[2] ?? (location.pathname === "/" ? "/pulls" : null);
// A wait with nothing known yet
const Wait = () => <main className="app wait" role="status" aria-label="Loading"><Logo /><Garden /></main>;
function App() {
  const path = usePath(), { value: who, error, again, now } = useKept("/me"), out = error?.status === 401, me = out ? null : who, main = useRef(null), from = useRef(path);
  const begun = me?.github && me.repositories > 0, place = PLACES[path];
  useEffect(() => { addEventListener("unknown", again); return () => removeEventListener("unknown", again); }, [again]);
  useEffect(() => { if (out) forget(); if (out || me) sessionStorage.removeItem("signing-in"); }, [out, !!me]);
  // Whoever has begun lands on what was found; whoever hasn't, where they were
  useEffect(() => { if (!me || path === "/start" || place || !(now || begun)) return; go(begun ? "/pulls" : "/start"); }, [!!me, begun, now, path]);
  useEffect(() => { document.title = place && me ? `${place[0]} · Vibegarden` : "Vibegarden"; if (from.current !== path) main.current?.focus({ preventScroll: true }); from.current = path; }, [path, !!me]);
  useEffect(() => { if (now && begun) for (const [, , data] of Object.values(PLACES)) if (data && data !== early) askFor(data).catch(() => {}); }, [now, begun]);
  if (out) return <SignIn />;
  if (error && !me) return <main className="app start"><Logo /><section><Problem error={error} again={again} /></section></main>;
  // Nobody known here yet: most likely a visitor, unless Google just sent them back
  if (!me) return path === "/" && !location.search && !sessionStorage.getItem("signing-in") ? <SignIn /> : <Wait />;
  if (path === "/start" || (!begun && path !== "/account")) return now || path === "/start" ? <Start me={me} again={again} /> : <Wait />;
  if (!place) return null;
  const Page = place[1];
  return <Frame me={me} path={path} main={main}><Page me={me} again={again} /></Frame>;
}
if (early && localStorage.getItem("kept:/me")) askFor(early).catch(() => {});
createRoot(document.getElementById("root")).render(<StrictMode><App /></StrictMode>);

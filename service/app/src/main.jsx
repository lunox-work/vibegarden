import { StrictMode, useCallback, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { ask } from "./api.js";
import { Account, Pulls, Repositories, SignIn, Start } from "./pages.jsx";
import { Face, Link, Loading, Logo, Problem, go, useAsked, usePath } from "./parts.jsx";
import "./style.css";

const PLACES = { "/pulls": ["Pull requests", Pulls], "/repositories": ["Repositories", Repositories], "/account": ["Account", Account] };
function App() {
  const path = usePath(), run = useCallback(() => ask("/me?fresh").catch((error) => { if (error.status === 401) return { out: true }; throw error; }), []), { value: me, error, again } = useAsked(run, [run]);
  const ready = me && !me.out, begun = ready && me.github && me.repositories > 0, place = PLACES[path];
  // Whoever has begun lands on what was found; whoever hasn't, where they were
  useEffect(() => { if (!ready || path === "/start" || place) return; go(begun ? "/pulls" : "/start"); }, [ready, begun, path]);
  useEffect(() => { document.title = place && ready ? `${place[0]} · Vibegarden` : "Vibegarden"; }, [path, ready]);
  if (error) return <main className="start"><Logo /><section><Problem error={error} again={again} /></section></main>;
  if (!me) return <main className="start"><Logo /><section><Loading /></section></main>;
  if (me.out) return <SignIn />;
  if (path === "/start" || (!begun && path !== "/account")) return <Start me={me} again={again} />;
  if (!place) return null;
  const Page = place[1];
  const here = (to) => (to === path ? "page" : undefined);
  return <div className="inside"><nav aria-label="Main"><div><Logo to="/pulls" />
    <ul>{Object.entries(PLACES).slice(0, 2).map(([to, [name]]) => <li key={to}><Link to={to} aria-current={here(to)}>{name}</Link></li>)}</ul>
    <Link className="me" to="/account" aria-current={here("/account")} aria-label={`Account, ${me.user.name}`}><span>{me.user.name}</span><Face name={me.user.name} src={me.user.image} /></Link></div></nav><main><Page me={me} again={again} /></main></div>;
}
createRoot(document.getElementById("root")).render(<StrictMode><App /></StrictMode>);

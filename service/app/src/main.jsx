import { StrictMode, useCallback, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { ask } from "./api.js";
import { Account, Pulls, Repositories, SignIn, Start } from "./pages.jsx";
import { Link, Loading, Logo, Problem, go, useAsked, usePath } from "./parts.jsx";
import "./style.css";

const PLACES = { "/repositories": ["Repositories", Repositories], "/pulls": ["Pull requests", Pulls], "/account": ["Account", Account] };
function App() {
  const path = usePath(), run = useCallback(() => ask("/me?fresh").catch((error) => { if (error.status === 401) return { out: true }; throw error; }), []), { value: me, error, again } = useAsked(run, [run]);
  const ready = me && !me.out, begun = ready && me.github && me.repositories > 0, place = PLACES[path];
  // Whoever has begun lands on what was found; whoever hasn't, where they were
  useEffect(() => { if (!ready || path === "/start" || place) return; go(begun ? "/repositories" : "/start"); }, [ready, begun, path]);
  useEffect(() => { document.title = place && ready ? `${place[0]} · Vibegarden` : "Vibegarden"; }, [path, ready]);
  if (error) return <main className="start"><Logo /><section><Problem error={error} again={again} /></section></main>;
  if (!me) return <main className="start"><Logo /><section><Loading /></section></main>;
  if (me.out) return <SignIn />;
  if (path === "/start" || (!begun && path !== "/account")) return <Start me={me} again={again} />;
  if (!place) return null;
  const Page = place[1];
  return <div className="inside"><nav aria-label="Main"><Logo /><ul>{Object.entries(PLACES).map(([to, [name]]) => <li key={to}><Link to={to} aria-current={to === path ? "page" : undefined}>{name}</Link></li>)}</ul><p>{me.user.image && <img src={me.user.image} alt="" referrerPolicy="no-referrer" />}<span>{me.user.name}</span></p></nav><main><Page me={me} again={again} /></main></div>;
}
createRoot(document.getElementById("root")).render(<StrictMode><App /></StrictMode>);

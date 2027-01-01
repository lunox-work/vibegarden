import { useEffect, useState } from "react";
import { ask, connectGitHub, deleteAccount, disconnectGitHub, signIn, signOut } from "./api.js";
import { Ago, Button, GitHubMark, GoogleMark, Link, Loading, Logo, Problem, go, useAsked } from "./parts.jsx";

// A page before and after, drawn: what the whole thing is about, at a glance
const Sketch = () => <div className="sketch" aria-hidden="true">{["Before", "After"].map((name) => <figure key={name}><figcaption>{name}</figcaption><div><b /><i /><i /><span /><em className={name === "After" ? "new" : "none"} /></div></figure>)}</div>;
const REFUSED = { email_not_verified: "Google hasn’t verified this account’s address, so it can’t be used here.", access_denied: "You stopped the sign-in. Nothing was shared." };
const wentWrong = () => { const code = new URLSearchParams(location.search).get("error"); return code ? { message: REFUSED[code] ?? "That didn’t go through. Try again." } : null; };
function useGo(run) {
  const [error, set] = useState(wentWrong);
  return [async () => { set(null); try { await run(); await new Promise((done) => setTimeout(done, 8000)); } catch (e) { set(e); } }, error];
}

export function SignIn() {
  const [start, error] = useGo(signIn);
  return <main className="door"><section><Logo /><h1>See what a pull request changes on your pages</h1><p>Vibegarden opens your app before and after each pull request, and leaves the two beside each other in a comment.</p>{error && <Problem error={error} />}<Button onClick={start}><GoogleMark />Continue with Google</Button></section><Sketch /></main>;
}

const STEPS = ["Connect GitHub", "Choose repositories", "Try one"];
const Steps = ({ at }) => <ol className="steps">{STEPS.map((name, i) => <li key={name} className={i < at ? "done" : i === at ? "now" : ""} aria-current={i === at ? "step" : undefined}>{name}</li>)}</ol>;
export function Start({ me, again }) {
  const at = !me.github ? 0 : !me.repositories ? 1 : 2;
  return <main className="start"><Logo /><Steps at={at} />{at === 0 ? <Connect /> : at === 1 ? <Choose me={me} again={again} /> : <Try />}</main>;
}
function Connect() {
  const [start, error] = useGo(connectGitHub);
  return <section><h1>Connect your GitHub account</h1><p>It tells us which repositories are yours to see here. We can’t write to your code.</p>{error && <Problem error={error} />}<Button onClick={start}><GitHubMark />Connect GitHub</Button></section>;
}
function Choose({ me, again }) {
  // Back from GitHub in another tab: it is looked at again
  useEffect(() => { addEventListener("focus", again); return () => removeEventListener("focus", again); }, [again]);
  const asked = new URLSearchParams(location.search).get("setup_action") === "request";
  return <section><h1>Choose your repositories</h1><p>{asked ? "An owner of the organization has been asked to approve it. This page goes on once they have." : "On GitHub, pick your organization, then all of its repositories or some."}</p><a className="button" href={me.install}><GitHubMark />{asked ? "Open GitHub" : "Choose on GitHub"}</a></section>;
}
function Try() {
  const repos = useAsked(() => ask("/repositories?fresh"), []), can = (repos.value ?? []).filter((r) => r.state === "shown" && r.canChange), [picked, pick] = useState(null), name = picked ?? can[0]?.name;
  const open = useAsked(() => (name ? ask(`/repositories/${name}/open`) : Promise.resolve([])), [name]), [error, fail] = useState(null);
  const show = async (pull) => { fail(null); try { const made = await ask("/show", { method: "POST", body: { repo: name, pr: pull.pr } }); sessionStorage.setItem("asked", JSON.stringify({ ...made, by: pull.by, at: Date.now(), done: false })); go("/pulls"); } catch (e) { fail(e); } };
  if (repos.error) return <section><Problem error={repos.error} again={repos.again} /></section>;
  if (!repos.value) return <section><Loading /></section>;
  if (!can.length) return <section><h1>{repos.value.some((r) => r.state === "closed") ? "Not open to everyone yet" : "You’re set up"}</h1><p>{repos.value.some((r) => r.state === "closed") ? "We’re starting with a few projects. Your repositories are connected and will start by themselves when we open to you." : "New pull requests are shown by themselves."}</p><Link className="button" to="/repositories">Go to your repositories</Link></section>;
  return <section><h1>Try it on an open pull request</h1><p>It takes a few minutes, and leaves a comment on the pull request.</p>
    {can.length > 1 && <label className="field">Repository<select value={name} onChange={(e) => pick(e.target.value)}>{can.map((r) => <option key={r.name}>{r.name}</option>)}</select></label>}
    {(error || open.error) && <Problem error={error ?? open.error} />}
    {!open.value ? !open.error && <Loading /> : open.value.length ? <ul className="choices">{open.value.slice(0, 8).map((p) => <li key={p.pr}><span><b>{p.title}</b><small>#{p.pr} by {p.by}</small></span><Button quiet aria-label={`Show #${p.pr}, ${p.title}`} onClick={() => show(p)}>Show it</Button></li>)}</ul> : <p className="empty">It has no open pull request. The next one is shown by itself.</p>}
    <Link className="later" to="/repositories">Skip</Link></section>;
}

const STATES = { private: "Only public repositories for now", closed: "Not open to everyone yet" };
export function Repositories({ me }) {
  const { value, error, again } = useAsked(() => ask("/repositories?fresh"), []), [said, say] = useState(null), [flipped, flip] = useState({});
  // Back from GitHub, where some were added or taken out in another tab
  useEffect(() => { const back = () => { if (!document.hidden) again(); }; document.addEventListener("visibilitychange", back); return () => document.removeEventListener("visibilitychange", back); }, [again]);
  const change = async (r, on) => { say(null); flip((f) => ({ ...f, [r.name]: on })); try { await ask(`/repositories/${r.name}`, { method: "PUT", body: { on } }); } catch (e) { flip((f) => ({ ...f, [r.name]: !on })); say(e); } };
  return <><header><h1>Repositories</h1><a className="button" href={me.install}>Add repositories</a></header>
    {(error || said) && <Problem error={error ?? said} again={error ? again : null} />}
    {!value ? !error && <Loading /> : !value.length ? <p className="empty">None yet. Add the ones whose pull requests you want shown.</p> : <ul className="repos">{value.map((r) => { const on = flipped[r.name] ?? r.on; return <li key={r.name} className={r.state === "shown" && on ? "" : "off"}>
      <div><h2><a href={`https://github.com/${r.name}`}>{r.name}</a></h2><p>{r.state !== "shown" ? STATES[r.state] : !on ? "Off. New pull requests aren’t shown." : r.last ? <><Link to={`/pulls#${r.last.repo}-${r.last.pr}`}>#{r.last.pr} {r.last.title}</Link>: {r.last.done ? r.last.result?.title : "being opened"}</> : "No pull request shown yet"}</p></div>
      {r.state === "shown" && <label className="switch" title={r.canChange ? undefined : "Only somebody who can push to it can change this"}><input type="checkbox" role="switch" checked={on} disabled={!r.canChange} onChange={(e) => change(r, e.target.checked)} aria-label={`Show pull requests of ${r.name}`} /><i /></label>}
    </li>; })}</ul>}</>;
}

// One asked for a moment ago, until it has begun
const waiting = (list) => { const asked = JSON.parse(sessionStorage.getItem("asked") ?? "null"); if (!asked) return list; if (Date.now() - asked.at > 300_000 || list.some((p) => p.repo === asked.repo && p.pr === asked.pr && p.head === asked.head)) { sessionStorage.removeItem("asked"); return list; } return [asked, ...list]; };
export function Pulls() {
  const { value, error, again } = useAsked(() => ask("/pulls").then(waiting), [], (list) => (list.some((p) => !p.done) ? 5000 : 60_000));
  useEffect(() => { if (value && location.hash) document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView(); }, [!!value]);
  return <><header><h1>Pull requests</h1></header>{error && <Problem error={error} again={again} />}
    {!value ? !error && <Loading /> : !value.length ? <p className="empty">None yet. A pull request is here as soon as it is opened or pushed to. <Link to="/start">Try an open one</Link></p> : <ul className="pulls">{value.map((p) => <li key={`${p.repo}#${p.pr}`} id={`${p.repo}-${p.pr}`}>
      <h2><a href={`https://github.com/${p.repo}/pull/${p.pr}`}>{p.title}</a></h2><p className="of">{p.repo} #{p.pr} by {p.by}, <Ago at={p.ended ?? p.at} /></p>
      {!p.done ? <p className="going"><i className="turning" />Being opened before and after. It takes a few minutes.</p> : <>
        <p className={p.result?.kind === "pages" ? "found" : "nothing"}><b>{p.result?.title}</b>{p.result?.kind !== "pages" && p.result?.summary ? ` ${p.result.summary}` : ""}</p>
        {p.result?.pages.map((page) => <figure key={page.picture}><figcaption>{page.name}{page.isNew ? ", a new page" : ""}</figcaption><a href={page.picture}><img src={page.picture} loading="lazy" alt={`${page.name}, ${page.isNew ? "a new page" : "before and after"}`} /></a></figure>)}
        {p.result?.also.length > 0 && <p className="of">Also different: {p.result.also.slice(0, 8).join(", ")}{p.result.also.length > 8 ? ` and ${p.result.also.length - 8} more` : ""}</p>}</>}
    </li>)}</ul>}</>;
}

export function Account({ me, again }) {
  const [error, set] = useState(null), [sure, ask2] = useState(false), safely = (run) => async () => { set(null); try { await run(); } catch (e) { set(e); } };
  return <><header><h1>Account</h1></header>{error && <Problem error={error} />}
    <ul className="accounts"><li><GoogleMark /><span><b>{me.user.name}</b><small>{me.user.email}</small></span><Button quiet onClick={safely(async () => { await signOut(); location.assign("/"); })}>Sign out</Button></li>
      <li><GitHubMark /><span><b>{me.github ?? "Not connected"}</b><small>{me.github ? "Decides which repositories you see" : "You see no repository without it"}</small></span>{me.github ? <Button quiet onClick={safely(async () => { await disconnectGitHub(); await again(); })}>Disconnect</Button> : <Button onClick={safely(connectGitHub)}>Connect</Button>}</li></ul>
    <section className="end"><h2>Delete your account</h2><p>Takes away your sign-in and your link to GitHub. Comments stay, and repositories stay connected until you remove the app on GitHub.</p>{sure ? <div className="row"><Button className="button danger" onClick={safely(async () => { await deleteAccount(); location.assign("/"); })}>Yes, delete it</Button><Button quiet onClick={async () => ask2(false)}>Keep it</Button></div> : <Button quiet onClick={async () => ask2(true)}>Delete account</Button>}</section></>;
}

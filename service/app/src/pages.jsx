import { useEffect, useMemo, useRef, useState } from "react";
import { ask, connectGitHub, deleteAccount, disconnectGitHub, signIn } from "./api.js";
import { Garden, Plot } from "./garden.jsx";
import { Ago, Away, Button, Connection, Connections, Face, Find, GitHubMark, GoogleMark, HAD, Icon, LIST, Large, leaving, Link, Loading, Logo, Marker, Panes, Problem, PullsComing, RowsComing, Working, altOf, faceOf, forget, go, keep, leave, useAsked, useKept } from "./parts.jsx";

// What a comment looks like, drawn: a made-up app whose prices can now be yearly
const PLANS = [["Solo", "$15", "$12"], ["Team", "$30", "$24"], ["Studio", "$80", "$64"]];
const Plans = ({ after }) => <figure><figcaption>{after ? "After" : "Before"}</figcaption><div className="mini"><p><b>Plans</b>{after && <span className="ringed"><i>Monthly</i><i>Yearly</i></span>}</p><ul>{PLANS.map(([name, was, is]) => <li key={name}><small>{name}</small><b>{after ? is : was}</b><i /><i /></li>)}</ul></div></figure>;
const Scene = () => <div className="scene" aria-hidden="true"><div className="request"><h3>Offer yearly prices <span>#128</span></h3><p>ada wants to merge 3 commits</p></div>
  <div className="comment"><header><Logo /><small>commented just now</small></header><p><b>Pricing</b> looks different.</p><div className="sides"><Plans /><Plans after /></div></div></div>;
const REFUSED = { email_not_verified: "Google hasn’t verified this account’s address, so it can’t be used here.", access_denied: "You stopped the sign-in. Nothing was shared." };
const wentWrong = () => { const code = new URLSearchParams(location.search).get("error"); return code ? { message: REFUSED[code] ?? "That didn’t go through. Try again." } : null; };
function useGo(run) {
  const [error, set] = useState(wentWrong);
  return [async () => { set(null); try { await run(); await new Promise((done) => setTimeout(done, 8000)); } catch (e) { set(e); } }, error];
}

export function SignIn() {
  const [start, error] = useGo(() => { forget(); return signIn(); });
  return <main className="door"><section><Logo /><h1>See what a pull request changes on your pages</h1><p>Vibegarden opens your app before and after each pull request, and puts the two side by side in a comment.</p>{error && <Problem error={error} />}<Button className="button light" onClick={start}><GoogleMark />Continue with Google</Button><small>Next you connect GitHub and choose repositories.</small></section><Scene /></main>;
}

const STEPS = ["Connect GitHub", "Choose repositories", "Try one"];
const Steps = ({ at }) => <ol className="steps">{STEPS.map((name, i) => <li key={name} className={i < at ? "done" : i === at ? "now" : ""} aria-current={i === at ? "step" : undefined}>{name}</li>)}</ol>;
export function Start({ me, again }) {
  const at = !me.github ? 0 : !me.repositories ? 1 : 2;
  return <main className="app start"><Logo to={at === 2 ? "/pulls" : undefined} /><Steps at={at} />{at === 0 ? <Connect /> : at === 1 ? <Choose me={me} again={again} /> : <Try me={me} />}<Garden cheer={at} /></main>;
}
function Connect() {
  const [start, error] = useGo(connectGitHub);
  return <section><h1>Connect your GitHub account</h1><p>It tells us which repositories are yours to see here. You choose which ones Vibegarden looks at in the next step.</p>{error && <Problem error={error} />}<Button onClick={start}><GitHubMark />Connect GitHub</Button></section>;
}
function Choose({ me, again }) {
  // Back from GitHub in another tab: it is looked at again
  useEffect(() => { addEventListener("focus", again); return () => removeEventListener("focus", again); }, [again]);
  const asked = new URLSearchParams(location.search).get("setup_action") === "request";
  return <section><h1>{asked ? "Waiting for an owner" : "Choose your repositories"}</h1><p>{asked ? "An owner of the organization has been asked to approve it. This page goes on once they have." : "On GitHub, pick your organization, then all of its repositories or some."}</p>
    {!asked && (me.connections?.length ? <><p>None of these has a repository you can see yet.</p><Connections me={me} /></> : <p className="as"><Face name={me.github} src={faceOf(me.github)} />Connected to GitHub as <b>{me.github}</b></p>)}
    {!asked && !me.connections?.length && <dl><dt>It can read</dt><dd>your code, to open the app at both versions</dd><dt>It can write</dt><dd>a comment and a check on a pull request</dd><dt>It can’t</dt><dd>change your code, or merge anything</dd></dl>}
    {(asked || !me.connections?.length) && <a className="button" href={me.install}><GitHubMark />{asked ? "Open GitHub" : "Choose on GitHub"}<Icon name="away" /></a>}</section>;
}
const named = (list) => new Intl.ListFormat("en").format(list.map((one) => one.name));
function Try({ me }) {
  const repos = useAsked(() => ask("/repositories?fresh"), []), can = (repos.value ?? []).filter((r) => r.state === "shown" && r.canChange), [picked, pick] = useState(null), name = picked ?? can[0]?.name;
  const open = useAsked(() => (name ? ask(`/repositories/${name}/open`) : Promise.resolve([])), [name]), [error, fail] = useState(null);
  const show = async (pull) => { fail(null); try { const made = await ask("/show", { method: "POST", body: { repo: name, pr: pull.pr } }); sessionStorage.setItem("asked", JSON.stringify({ ...made, by: pull.by, at: Date.now(), done: false })); go("/pulls"); } catch (e) { fail(e); } };
  if (repos.error) return <section><Problem error={repos.error} again={repos.again} /></section>;
  if (!repos.value) return <section><Loading /></section>;
  if (!can.length) return <section><h1>{repos.value.some((r) => r.state === "closed") ? "Not open to everyone yet" : "You’re set up"}</h1><p>{repos.value.some((r) => r.state === "closed") ? "We’re starting with a few projects. Your repositories are connected and will start by themselves when we open to you." : "New pull requests are shown by themselves."}</p><Link className="button" to="/repositories">Go to your repositories</Link></section>;
  return <section>{me.connections?.length > 0 && <p className="as"><Face name={me.connections[0].name} src={faceOf(me.connections[0].name)} /><span><b>{named(me.connections)}</b> {me.connections.length > 1 ? "are" : "is"} connected, with {repos.value.length} {repos.value.length === 1 ? "repository" : "repositories"}</span></p>}<h1>Try it on an open pull request</h1><p>It takes a few minutes, and leaves a comment on the pull request.</p>
    {can.length > 1 && <label className="field">Repository<select value={name} onChange={(e) => pick(e.target.value)}>{can.map((r) => <option key={r.name}>{r.name}</option>)}</select></label>}
    {(error || open.error) && <Problem error={error ?? open.error} />}
    {!open.value ? !open.error && <Loading /> : open.value.length ? <ul className="choices">{open.value.slice(0, 8).map((p) => <li key={p.pr}><Face name={p.by} src={faceOf(p.by)} /><span><b>{p.title}</b><small>#{p.pr} by {p.by}</small></span><Button quiet aria-label={`Show #${p.pr}, ${p.title}`} onClick={() => show(p)}>Show it</Button></li>)}</ul> : <p className="empty">It has no open pull request. The next one is shown by itself.</p>}
    <Link className="later" to="/pulls">Skip</Link></section>;
}

// Past this many there is a search over them
const FEW = 20;
function Repository({ r, on, isNew, change }) {
  const name = r.name.split("/")[1], { last } = r;
  return <li data-off={!on || undefined}><Plot name={r.name} grown={!!last} on={on} busy={on && last && !last.done} /><div><h3><Away to={`https://github.com/${r.name}`}>{name}</Away>{isNew && <span className="chip fresh-one">New</span>}</h3>
    <p>{last ? <Link to={`/pulls#${last.repo}-${last.pr}`}>{last.title}</Link> : r.canChange ? on ? "No pull request yet" : "Off" : "Needs push access to change"}</p>
    {last && <p className="last"><span className={last.done && last.result?.kind === "pages" ? "chip" : "chip plain"}>{last.done ? last.result?.title : <><Working />Being opened</>}</span></p>}</div>
    <label className="switch" title={r.canChange ? undefined : "Only people who can push to it can switch it"}><input type="checkbox" role="switch" checked={on} disabled={!r.canChange} onChange={(e) => change(r, e.target.checked)} aria-label={`Show pull requests of ${r.name}`} /><i /></label></li>;
}
// Those that can't be shown yet: named in a sentence, as there is nothing to do about them here
const WHY = { private: "Private, so not shown yet", closed: "Not shown yet, as we’re starting with a few projects" }, NAMED = 8;
const Later = ({ why, those, added }) => those.length > 0 && <p className="later-on"><Icon name={why === "private" ? "lock" : "later"} /><span>{WHY[why]}: {those.slice(0, NAMED).map((r, i) => <span key={r.name}>{i > 0 && ", "}<b className={added.includes(r.name) ? "new" : undefined}>{r.name.split("/")[1]}{added.includes(r.name) && " (new)"}</b></span>)}{those.length > NAMED && ` and ${those.length - NAMED} more`}.</span></p>;
// The one the search over everything led to
const asked = () => new URLSearchParams(location.search).get("find") ?? "";
const count = (n) => `${n} ${n === 1 ? "repository" : "repositories"}`;
// What came and went while they were at GitHub, said for a while
function useNews(value, now, again) {
  const [news, tell] = useState({ added: [], words: "", shown: false });
  useEffect(() => {
    const had = now && JSON.parse(sessionStorage.getItem(HAD) ?? "null");
    if (!had) return;
    sessionStorage.removeItem(HAD); again();
    const names = value.map((r) => r.name), added = names.filter((name) => !had.includes(name)), gone = had.filter((name) => !names.includes(name)).length;
    if (added.length || gone) tell({ added, words: [added.length && `${count(added.length)} added`, gone && `${count(gone)} taken out`].filter(Boolean).join(", "), shown: true });
  }, [value, now]);
  useEffect(() => { if (!news.shown) return; const timer = setTimeout(() => tell((was) => ({ ...was, shown: false })), 7000); return () => clearTimeout(timer); }, [news.shown]);
  return news;
}
export function Repositories({ me, again: lookAgain }) {
  const { value, error, again, now } = useKept(LIST), news = useNews(value, now, lookAgain), [said, say] = useState(null), [flipped, flip] = useState({}), [words, search] = useState(asked);
  useEffect(() => { const on = () => search(asked()); addEventListener("popstate", on); return () => removeEventListener("popstate", on); }, []);
  const change = async (r, on) => {
    say(null); flip((f) => ({ ...f, [r.name]: on }));
    try { await ask(`/repositories/${r.name}`, { method: "PUT", body: { on } }); keep(LIST, value.map((x) => (x.name === r.name ? { ...x, on } : flipped[x.name] === undefined ? x : { ...x, on: flipped[x.name] }))); } catch (e) { flip((f) => ({ ...f, [r.name]: !on })); say(e); }
  };
  // Where something was shown last comes first. One switched here stays where it is
  const order = useMemo(() => [...(value ?? [])].sort((a, b) => news.added.includes(b.name) - news.added.includes(a.name) || (b.last?.at ?? 0) - (a.last?.at ?? 0) || (b.state === "shown") - (a.state === "shown") || a.name.localeCompare(b.name)), [value, news.added]);
  const isOn = (r) => flipped[r.name] ?? r.on, found = order.filter((r) => r.name.toLowerCase().includes(words.trim().toLowerCase()));
  // Each under the connection it comes by, and the one something was just added to first. A search leaves out those with nothing found
  const ownerOf = (r) => r.name.split("/")[0], known = me.connections ?? [], groups = [...known, ...[...new Set(order.map(ownerOf))].filter((name) => !known.some((one) => one.name === name)).map((name) => ({ name }))]
    .map((one) => ({ one, those: found.filter((r) => ownerOf(r) === one.name) })).filter(({ those }) => those.length || !words.trim()).sort((a, b) => b.those.some((r) => news.added.includes(r.name)) - a.those.some((r) => news.added.includes(r.name)));
  return <><header><h1>Repositories</h1><Find /></header><div className="page repositories"><p className="toast" role="status" data-shown={news.shown || undefined}>{news.words}</p>
    {new URLSearchParams(location.search).has("asked") && <p className="gone">An owner of the organization has been asked to approve it. Its repositories come here once they have.</p>}
    <div className="intro"><p className="lead">New pull requests are shown for every repository that is switched on.</p><a className="button" href={me.install} onClick={leaving}><Icon name="plus" />Add organization or account</a></div>
    {(error || said) && <Problem error={error ?? said} again={error ? again : null} />}
    {(value?.length > FEW || words) && <label className="search"><Icon name="search" /><input type="search" placeholder={`Search ${value?.length ?? 0} repositories`} aria-label="Search repositories" value={words} onChange={(e) => search(e.target.value)} /></label>}
    {!value ? !error && <RowsComing /> : groups.map(({ one, those }) => { const open = those.filter((r) => r.state === "shown"); return <section key={one.name} className="whose" aria-label={one.name}><header><Connection one={one} as="h2" more={open.length > 0 && `. ${open.filter(isOn).length} of ${open.length} switched on`} /></header>
      {open.length > 0 && <ul className="repos">{open.map((r) => <Repository key={r.name} r={r} on={isOn(r)} isNew={news.added.includes(r.name)} change={change} />)}</ul>}
      {Object.keys(WHY).map((why) => <Later key={why} why={why} those={those.filter((r) => r.state === why)} added={news.added} />)}</section>; })}
    {value && !groups.length && <p className="empty">{words.trim() ? `No repository’s name has “${words.trim()}” in it. It may not be among those chosen on GitHub.` : "None yet."}</p>}</div></>;
}

// One asked for a moment ago, until it has begun
const waiting = (list) => { const asked = JSON.parse(sessionStorage.getItem("asked") ?? "null"); if (!asked) return list; if (Date.now() - asked.at > 300_000 || list.some((p) => p.repo === asked.repo && p.pr === asked.pr && p.head === asked.head)) { sessionStorage.removeItem("asked"); return list; } return [asked, ...list]; };
const dayOf = (at) => { const then = new Date(at).toDateString(), ago = (days) => new Date(Date.now() - days * 86_400_000).toDateString(); return then === ago(0) ? "Today" : then === ago(1) ? "Yesterday" : new Date(at).toLocaleDateString("en", { weekday: "long", day: "numeric", month: "long" }); };
function byDay(list) {
  const days = new Map();
  for (const p of list) { const day = dayOf(p.at); days.set(day, [...(days.get(day) ?? []), p]); }
  return [...days];
}
const isQuiet = (p) => p.done && p.result?.kind !== "pages";
// Those with nothing to see, one after another, share a card
const cardsOf = (list) => list.reduce((cards, p) => { const before = cards.at(-1); if (isQuiet(p) && before && isQuiet(before[0])) before.push(p); else cards.push([p]); return cards; }, []);
// Four pages say what a change is like. The others are named, and come after them at full size
const MOST = 4, idOf = (p) => `${p.repo}-${p.pr}`;
const BROKE = ["failed", "late", "ours"];
function Pull({ p, led, enlarge }) {
  const { result } = p, pages = result?.pages ?? [], changed = result?.kind === "pages", broke = BROKE.includes(result?.kind);
  return <article id={idOf(p)} data-led={led || undefined}><div className="what"><Face name={p.by} src={faceOf(p.by)} /><div><h3><Away to={`https://github.com/${p.repo}/pull/${p.pr}`}>{p.title}</Away></h3><p>{p.repo} #{p.pr} by {p.by}, {p.done ? "" : "started "}<Ago at={p.ended ?? p.at} /></p></div><span key={p.done} className={changed ? "chip" : broke ? "chip amber" : "chip plain"}>{p.done ? result?.title : <><Working />Opening both versions</>}</span></div>
    {!p.done && <div className="opening"><i /><i /><p>It takes a few minutes. The pictures come here and to the pull request.</p></div>}
    {p.done && !changed && result?.kind !== "same" && result?.summary && <p className="why">{result.summary}{broke && !result.lines?.length && <span> Nothing was written on the pull request.</span>}</p>}
    {pages.length > 0 && <div className={pages.length > 1 ? "shots several" : "shots"}>{pages.slice(0, MOST).map((page) => <figure key={page.picture}><figcaption>{page.name}{page.isNew && <span className="chip">New page</span>}</figcaption><button type="button" onClick={() => enlarge(page)} aria-label={`Enlarge ${altOf(page)}`}><Panes page={page} /></button></figure>)}
      {pages.length > MOST && <button type="button" className="rest" onClick={() => enlarge(pages[MOST])}><b>{pages.length - MOST} more</b><span>{pages.slice(MOST).map((page) => page.name).join(", ")}</span><Icon name="after" /></button>}</div>}
    {result?.also.length > 0 && <p className="why">Also different: {result.also.slice(0, 8).join(", ")}{result.also.length > 8 ? ` and ${result.also.length - 8} more` : ""}</p>}
    {result?.lines?.length > 0 && <div className="read"><p><b>What it does differently</b>, read from the code by AI. It can be wrong or miss something.</p><ul>{result.lines.map((line) => <li key={line}>{line}</li>)}</ul></div>}</article>;
}
// One that ends while the page is open is said, and in the tab's title where it is behind another
function useEnded(list) {
  const going = useRef(new Set()), [ended, tell] = useState({ said: "", shown: false, times: 0 });
  useEffect(() => {
    const key = (p) => `${p.repo}#${p.pr}`, over = (list ?? []).filter((p) => p.done && going.current.has(key(p)));
    going.current = new Set((list ?? []).filter((p) => !p.done).map(key));
    if (!over.length) return;
    const words = `${over[0].result?.title}: ${over[0].title}`;
    tell((was) => ({ said: words, shown: true, times: was.times + 1 }));
    if (document.hidden) { const title = document.title; document.title = words; document.addEventListener("visibilitychange", () => { document.title = title; }, { once: true }); }
  }, [list]);
  // It goes again once it could be read: not while the page is behind another
  useEffect(() => {
    if (!ended.said) return;
    let timer = 0;
    const wait = () => { clearTimeout(timer); if (!document.hidden) timer = setTimeout(() => tell((was) => (was.shown ? { ...was, shown: false } : { ...was, said: "" })), ended.shown ? 7000 : 300); };
    wait(); document.addEventListener("visibilitychange", wait);
    return () => { clearTimeout(timer); document.removeEventListener("visibilitychange", wait); };
  }, [ended]);
  return ended;
}
// How they stand, over the garden
function Standing({ list, cheer }) {
  const now = list.filter((p) => !p.done), going = now.length, looked = list.filter((p) => p.done), differ = looked.filter(looksDifferent).length, latest = Math.max(...looked.map((p) => new Date(p.ended ?? p.at)));
  return <section className="standing"><Garden cheer={cheer} clear={0.4} /><div>{going ? <><h2 key="going"><Working />Opening {going} pull request{going > 1 && "s"}</h2><p>{now[0].title}{going > 1 && ` and ${going - 1} more`}</p></> : <><h2 key="rest">{looked.length === 1 ? looked[0].result?.title : `Pages look different in ${differ} of the last ${looked.length} pull requests`}</h2><p>Last looked <Ago at={latest} /></p></>}</div></section>;
}
const looksDifferent = (p) => p.done && p.result?.kind === "pages", VIEWS = [["All", () => true], ["Look different", looksDifferent]];
// Whether the list has been seen: it comes in once, and only what is new after that
let been = false;
// The one a link led to, kept at the top while the pictures above it come, until somebody scrolls
function useLed(list, show) {
  const read = () => ({ id: decodeURIComponent(location.hash.slice(1)) }), [led, lead] = useState(read), there = !!led.id && !!list?.some((p) => idOf(p) === led.id);
  useEffect(() => { const on = () => lead(read()); addEventListener("popstate", on); return () => removeEventListener("popstate", on); }, []);
  useEffect(() => {
    if (!there) return;
    show(led.id);
    // The key that chose it in the search is still on its way up, and isn't a hand on the page
    const begun = performance.now(), put = () => document.getElementById(led.id)?.scrollIntoView(), size = new ResizeObserver(put), stop = (e) => { if (e?.timeStamp <= begun) return; size.disconnect(); clearTimeout(timer); for (const what of HANDS) removeEventListener(what, stop); }, timer = setTimeout(() => stop(), 4000);
    put(); size.observe(document.querySelector(".page")); for (const what of HANDS) addEventListener(what, stop, { passive: true });
    return () => stop();
  }, [led, there]);
  return [led.id, there];
}
const HANDS = ["wheel", "touchstart", "keydown", "pointerdown"];
// Which are shown is in the address, so it holds over a reload, and on the way back
const viewed = () => (new URLSearchParams(location.search).get("show") === "different" ? 1 : 0);
export function Pulls() {
  const { value, error, again, now } = useKept("/pulls", (list) => (waiting(list).some((p) => !p.done) ? 5000 : 60_000)), list = useMemo(() => value && waiting(value), [value]), [large, enlarge] = useState(null), { said, shown, times } = useEnded(list), [lively, live] = useState(!been);
  useEffect(() => { been = true; live(true); }, []);
  const [view, set] = useState(viewed), seen = list?.filter(VIEWS[view][1]), see = (i) => { set(i); history.replaceState(null, "", i ? "/pulls?show=different" : "/pulls"); };
  useEffect(() => { const on = () => set(viewed()); addEventListener("popstate", on); return () => removeEventListener("popstate", on); }, []);
  // The view may leave out the one a link led to
  const [led, there] = useLed(list, (id) => { if (!list.filter(VIEWS[view][1]).some((p) => idOf(p) === id)) set(0); }), [, repo, pr] = /^([^/]+\/.+)-(\d+)$/.exec(led) ?? [];
  // At full size one goes on into the next, as they stood when it was opened
  const open = (page) => { const pages = seen.flatMap((p) => (p.result?.pages ?? []).map((own) => ({ ...own, of: p }))); const at = pages.findIndex((own) => own.picture === page.picture); enlarge({ pages, at, from: pages[at].of }); };
  // Back to the one that was looked at last
  const close = () => { const { of } = large.pages[large.at]; enlarge(null); if (of !== large.from) document.getElementById(idOf(of))?.scrollIntoView({ block: "nearest" }); };
  return <><header><h1>Pull requests</h1>{list?.length > 0 && <div className="views" role="group" aria-label="Which to show">{VIEWS.map(([name, which], i) => <button key={name} type="button" aria-pressed={i === view} onClick={() => see(i)}>{name}<span key={list.filter(which).length}>{list.filter(which).length}</span></button>)}<Marker on={`${view} ${VIEWS.map(([, which]) => list.filter(which).length)}`} /></div>}<Find /></header><div className={lively ? "page lively" : "page"}><p className="toast" role="status" data-shown={shown || undefined}>{said}</p>{now && repo && list?.length > 0 && !there && <p className="gone">{repo} #{pr} isn’t among the newest here. <Away to={`https://github.com/${repo}/pull/${pr}`}>See it on GitHub</Away></p>}{error && <Problem error={error} again={again} />}
    {!list ? !error && <PullsComing /> : !list.length ? <div className="none"><div><h2>Nothing yet</h2><p>As soon as a pull request is opened or pushed to, it shows up here and gets a comment like this one.</p><Link className="button" to="/start">Try an open one</Link></div><Scene /></div> : <><Standing list={list} cheer={times} />{!seen.length && <p className="empty">None of them looks different yet.</p>}{byDay(seen).map(([day, those]) => <section key={day} className="day"><h2>{day}</h2><ul className="pulls">{cardsOf(those).map((card) => <li key={`${card[0].repo}#${card[0].pr}`} className={isQuiet(card[0]) ? "quiet" : "changed"}>{card.map((p) => <Pull key={`${p.repo}#${p.pr}`} p={p} led={idOf(p) === led} enlarge={open} />)}</li>)}</ul></section>)}</>}</div>
    {large && <Large {...large} move={(at) => enlarge((l) => ({ ...l, at }))} close={close} />}</>;
}

export function Account({ me, again }) {
  const [error, set] = useState(null), [sure, ask2] = useState(false), safely = (run) => async () => { set(null); try { await run(); } catch (e) { set(e); } };
  return <><header><h1>Account</h1><Find /></header><div className="page account">{error && <Problem error={error} />}
    <ul className="accounts"><li><GoogleMark /><span><b>{me.user.name}</b><small>{me.user.email}</small></span><Button quiet onClick={safely(leave)}>Sign out</Button></li>
      <li><GitHubMark /><span><b>{me.github ?? "GitHub isn’t connected"}</b><small>{me.github ? (me.connections?.length ? `Shows you repositories of ${named(me.connections)}` : "Decides which repositories you see") : "You see no repository without it"}</small></span>{me.github ? <Button quiet onClick={safely(async () => { await disconnectGitHub(); forget(); await again(); })}>Disconnect</Button> : <Button onClick={safely(connectGitHub)}>Connect</Button>}</li></ul>
    <section className="end"><h2>Delete your account</h2><p>Takes away your sign-in and your link to GitHub. Comments stay, and repositories stay connected until you remove the app on GitHub.</p>{sure ? <div className="row"><Button quiet autoFocus onClick={async () => ask2(false)}>Keep it</Button><Button className="button danger" onClick={safely(async () => { await deleteAccount(); forget(); location.assign("/"); })}>Yes, delete it</Button></div> : <Button quiet onClick={async () => ask2(true)}>Delete account</Button>}</section></div></>;
}

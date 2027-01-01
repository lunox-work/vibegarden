// What every host shares: one garden per app, served at /vibegarden.
//
//   /vibegarden/         the viewer, live (renderHtml with an event stream)
//   /vibegarden/events   the snapshots, as server-sent events
//   /vibegarden/media/… the pages' pictures from the output folder, and their parts
//   /vibegarden/status.json   how many pages, or the stage while it grows, for the bubble
//   /vibegarden/bubble.js   the bubble the Vite plugin puts on the app's pages
//   /vibegarden/mend/…  a fallen branch mended: Sign in, Cancel, Try again (mend.mjs)
//   /vibegarden/signin/… this browser's own sign-in, taken with no click (take.mjs),
//                        and the cookies it sends the app's origin, heard (F3)
//   /vibegarden/seen    a page the person opened, from the bubble (seen.mjs)
//   /vibegarden/changes the list of changes: the five the garden shows, those
//                       made since and those a person asked for. With older and newer,
//                       what stands between two of them; a POST with add builds one
//   /vibegarden/shots   the before and after of the agent's last change, as files (shots.mjs)
//
// Dev only, and only to this machine: a request is answered when it comes
// from a loopback address with a Host of localhost, 127.0.0.1 or [::1], so
// an app served on the network (--host) and a page on another site that
// points its own name at 127.0.0.1 (DNS rebinding) get nothing.
//
// Preview mode (an app builder's preview, served from the builder's own
// domain) is opted into in the app's code: any host may read the garden and
// open a before and after (it only reads older versions), nothing else can
// act on it, and the footer says who can see it.
//
// route() reduces a request to a decision; the Node adapter (handleNode) and
// the Web one (handleWeb, for the Next route) turn it into a response
import { BASE } from "./base.mjs";
import { createReadStream, watch } from "node:fs";
import { readFile, realpath, stat } from "node:fs/promises";
import { extname, join, relative, resolve, sep } from "node:path";
import { unheard } from "../source-files.mjs";
import { Readable, pipeline } from "node:stream";
import { createGarden } from "../garden.mjs";
import { launchBrowser } from "../browser.mjs";
import { renderHtml } from "../render.mjs";
import { fontUrl } from "../font.mjs";
import { trafficPath, watchTraffic } from "../traffic/cache.mjs";
import { createAgentActions } from "../agents/actions.mjs";
import { agentResponse } from "./agent-http.mjs";
import { createSend, SEND_HEADER, SEND_MAX } from "./send.mjs";
import { createShots, SHOTS_MAX } from "./shots.mjs";
import { status } from "../status.mjs";
import { devMode, devToolsOn, watchViewer } from "./dev.mjs";
import { createDevTools, DEV_HEADER } from "./dev-tools.mjs";
import { createLogicHistory } from "../logic-history.mjs";
import { NO_LOG, createWorkLog } from "../work-log.mjs";
import { answerNode, answerWeb } from "./parts.mjs";
import { DEMO_WAYS, createVisualHistory } from "../visual-history.mjs";
import { createStops } from "./stops.mjs";
import { createFrameProxy, frameSignin } from "./frame.mjs";
import { createMend, MEND_HEADER } from "./mend.mjs";
import { createTake, TAKE_HEADER, TAKE_MAX } from "./take.mjs";
import { createSeen, SEEN_HEADER, SEEN_MAX } from "./seen.mjs";
import { ALLOW_HEADER, ALLOW_MAX, createAllow } from "./allow.mjs";
import { borrowOff, forgetSignins, savedRoles } from "../signin.mjs";
import { LAST_WAYS, NO_LAST_WAYS, lastWays } from "../signin-ways.mjs";
import { NO_SIGNIN_LOG, SIGNIN_LOG, appNames, createSigninLog, followSaved, signinReport } from "../signin-report.mjs";
import { readAppProfile } from "../app-profile.mjs";
import { devSigninReport } from "../dev-signin.mjs";
import { resolveParts } from "../elements.mjs";

export { BASE };
export const PREVIEW_NOTICE = "Anyone with this preview link can see this garden.";
const MEDIA = /^media\/((?:time\/[0-9a-f]{7,64}\/)?shots\/[\w.-]+)$/;
const TYPES = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif", ".ico": "image/x-icon", ".svg": "image/svg+xml" };
// A picture's parts, beside it (partsFileOf in src/pictures.mjs): fetched
// when a page's Edit page opens, never carried by a snapshot
const PARTS_FILE = /\.parts\.json$/;
const typeOf = (file) => (PARTS_FILE.test(file) ? "application/json; charset=utf-8" : TYPES[extname(file).toLowerCase()]);
// How often every open stream hears from the host, with nothing else to
// say: the viewer tells a quiet garden from one it has lost touch with
const BEAT_MS = 5000;
// What the Dev panel's visual log says of the comparisons made beforehand
// (the changes shown, in every journey) where the work itself says nothing
const PREFETCH_WORDS = {
  going: "Comparing the changes shown, in every journey.",
  ended: "The changes shown are looked at. Any other is compared when it is opened.",
  none: "Nothing under way. A comparison is made when its page is opened.",
};

import { isLoopbackAddress, isLoopbackHost } from "./forward.mjs";
export { isLoopbackAddress, isLoopbackHost };

async function openMedia(out, decision, range) {
  const root = await realpath(out);
  const path = await realpath(join(root, decision.file));
  if (!path.startsWith(root + sep) || !MEDIA.test("media/" + relative(root, path).split(sep).join("/"))) throw new Error("Outside media folder");
  const file = await stat(path);
  if (!file.isFile()) throw new Error("Not a file");
  const { size } = file;
  // A live picture's name carries its pass, and a copied icon's its content,
  // so neither ever changes: kept by the browser, and a tree opened again
  // loads none of them twice
  const kept = /^shots\/(?:live|icon)-[^/]+$/.test(decision.file);
  const headers = { "content-type": decision.contentType, "content-length": size, "cache-control": kept ? "private, max-age=31536000, immutable" : "no-store", "accept-ranges": "bytes" };
  // The app's icon may be a drawing: opened by itself, it runs no script
  if (decision.contentType === TYPES[".svg"]) headers["content-security-policy"] = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox";
  const match = /^bytes=(\d*)-(\d*)$/.exec(range ?? "");
  if (!match || (!match[1] && !match[2])) return { status: 200, headers, path };
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1;
  if (start > end) return { status: 416, headers: { ...headers, "content-range": `bytes */${size}`, "content-length": 0 } };
  return {
    status: 206, path, options: { start, end },
    headers: { ...headers, "content-range": `bytes ${start}-${end}/${size}`, "content-length": end - start + 1 },
  };
}

// appLocation and gardenId live with the other paths
import { gardenId } from "../suite-paths.mjs";
export { appLocation, gardenId } from "../suite-paths.mjs";



// In the footer of a garden in the app's own dev server, on a computer with no
// browser it can take pictures with
const NO_BROWSER_NOTICE = "No pictures yet: run npx vibegarden --no-init once, then restart your dev server";
export function createHost({
  repo, app = null, out, garden = null, batchMs = 50, beatMs = BEAT_MS,
  agentOptions = process.env.VIBEGARDEN_AGENTS === "1" ? {} : null, appUrl, preview = false, openSignin = undefined, signinOpens = undefined,
  // The garden is a proxy in front of the app (startProxy): the person's
  // browser reaches the app through the garden's own origin
  fronts = false,
  // What makes the visual history: another in tests
  visualHistory = createVisualHistory,
} = {}) {
  const working = devMode() && !preview;
  const tooling = devToolsOn() && !preview;
  // A builder's preview runs in the builder's sandbox, which is this machine:
  // the garden pictures Visitor's pages there and compares versions there,
  // with a browser it may install (the sandbox is not the person's
  // computer) or the sandbox's own Chromium. No sign-ins, prompts or logic
  // examples there, and a demo login only in the garden's own browser, the
  // app's server told nothing of it (sketches: "browser" in src/garden.mjs): it holds no
  // account, and shows no more than the app's code and a visitor's data
  const launch = preview ? () => launchBrowser({ installs: true, say: () => {} }) : undefined;
  // How each user was got in as, for its lunox tab and in the output folder
  // (signin-report.mjs), dev tools or not: each finished try is one line of
  // <out>/signin/log.jsonl, with what the app is built on, read once when the
  // first line is written (the tab's own reading, below). The garden's own
  // says when it lets go of a copy of this browser's sign-in
  const signins = out && !preview ? createSigninLog({ file: join(out, SIGNIN_LOG), app: async () => appNames(await profileNow()) }) : NO_SIGNIN_LOG;
  const followSignins = out && !preview ? followSaved(signins, { busy: () => !!garden.picturing }) : null;
  // and the way that last opened each user's pages, tried first next time
  const ways = out && !preview ? lastWays(join(out, LAST_WAYS)) : NO_LAST_WAYS;
  garden ??= createGarden({ repo, app, out, appUrl, timings: tooling, signinLog: signins, lastWays: ways, ...(preview ? { launch, sketches: process.env.VIBEGARDEN_SKETCH !== "0" && "browser", prompts: false, ownEnv: process.env.VIBEGARDEN_OLD_ENV !== "0", logic: false, versionsAhead: false } : {}) });
  // What the work after the tree does, for the Dev panel (work-log.mjs)
  const logs = tooling ? { visual: createWorkLog(), logic: createWorkLog() } : { visual: NO_LOG, logic: NO_LOG };
  if (followSignins) garden.subscribe((s) => followSignins(s.graph, garden.pictures ?? new Map()));
  const visual = out && garden.historyDone ? visualHistory({
    ownEnv: () => garden.allowed?.ownEnv ?? true,
    repo, app, out, history: () => garden.historyDone(), ...(launch ? { launch } : {}),
    // The history in hand, never waited for: the newest changes before the
    // whole of it is read ({ changes, full })
    soFar: () => garden.historySoFar?.() ?? null,
    // The sign-in the garden's own pictures of that user are taken with
    signin: async (who) => {
      const file = (await savedRoles(repo)).find((s) => s.name === who)?.storageState, at = file && await garden.appAddress?.();
      if (!at) return null;
      const { cookies, storage, session, account } = await frameSignin(file, new URL(at).origin);
      return cookies.length || storage.length || session.length ? { cookies, storage, ...(session.length ? { session } : {}), ...(account ? { account } : {}) } : null;
    },
    // And, before that one, the ways its demo login opens pages
    appAt: async () => (await garden.appAddress?.().catch(() => null)) ?? null,
    ways: (who, path, more) => garden.demoWaysFor?.(who, path, more) ?? DEMO_WAYS,
    apart: () => garden.demosApart ?? preview,
    // A copy of the app for the pages compared beforehand: only for a user
    // the person asked a copy for
    copiesAhead: () => garden.comparedAhead?.() ?? [],
    reads: () => garden.state?.settings?.reads ?? [],
    notes: () => garden.state?.settings?.changes !== "deterministic",
    scan: () => garden.state?.scan ?? null,
    push: () => tellCompared(),
    // There is a tree: the newest change is compared beside its pictures
    ready: () => !!garden.graph,
    // A journey's pictures are being taken, or are owed (a pass about to
    // begin, lanes put off while the app isn't answering): a page's own
    // history waits for them, and all of it for the app
    busy: () => !!(garden.lanesPending ?? garden.picturing), away: () => !!garden.appAway, log: logs.visual,
  }) : null;
  // The changes shown (below)
  let stops = null;
  const tellCompared = () => { for (const s of streams) s.write(`data: ${JSON.stringify({ stage: garden.stage, notice: said(), ...appSaid(), ...comparing() })}\n\n`); };
  // Which comparisons the viewer may open (src/viewer/ready.js): what the
  // visual history has looked at so far (the newest changes, in every
  // journey, beforehand, see stops below, and whatever a person opened),
  // and the logic examples' outcomes, and the changes still to be looked at
  // (planned), which the list shows in grey. null where there is no visual
  // history
  const comparisons = () => {
    const known = visual?.comparisons ?? null;
    if (!known) return null;
    const examples = logicEnabled() ? logic.outcomes : null;
    return { ...known, ...(examples ? { logic: examples } : {}) };
  };
  const comparing = () => ({ visual: visual.state, comparisons: comparisons() });
  if (visual) garden.onSignedIn?.(() => { visual.signedIn().catch(() => {}); });
  const logic = !preview && out && garden.historyDone ? createLogicHistory({
    repo, out, history: () => garden.historyDone(), push: () => tellCompared(),
    context: () => ({ app: garden.state?.scan?.app || app, scenarios: garden.state?.settings?.behavior ?? [] }), log: logs.logic,
    only: () => (stops ? new Set(stops.ids) : null),
  }) : null;
  // The logic examples of the changes shown, once the whole history is read and
  // again whenever the list of changes says something else (its key: the
  // changes, the settings' examples, the app)
  let logicSeen = null;
  function logicDue() {
    if (!logic) return;
    const key = garden.changes?.key ? `${garden.changes.key} ${stops?.ids.join() ?? ""}` : null;
    if (!key || !garden.history || key === logicSeen) return;
    logicSeen = key;
    logic.index();
  }
  // The two logs, each saying what is true of its work now: the visual
  // history compares the changes shown, in every journey, the newest beside
  // the tree's pictures; the logic
  // examples run once the whole history is read
  const work = () => {
    const [shown, ran] = [logs.visual.view(), logs.logic.view()];
    const tree = !garden.graph ? "Waiting for the tree." : null;
    shown.status = !visual ? "Not in this garden." : tree ?? (visual.comparisons?.going ? shown.status ?? PREFETCH_WORDS.going
      : !garden.historySoFar?.() ? "Waiting for the history of changes."
        : stops?.done ? PREFETCH_WORDS.ended : PREFETCH_WORDS.none);
    ran.status = !logic ? "Not in this garden." : !logicEnabled() ? "No logic examples: the app's .vibegarden settings name none." : logic.unsupported
      ?? tree ?? (!garden.history ? "Waiting for the history of changes." : null) ?? ran.status ?? "About to begin.";
    return { ...(garden.timelineRows ? { garden: garden.timelineRows } : {}), visual: shown, logic: ran };
  };
  const logicEnabled = () => Boolean(logic && garden.state?.settings?.behavior?.length);
  const agents = agentOptions && !preview ? createAgentActions({ repo, app, out, garden, ...agentOptions }) : null;
  const streams = new Set();
  let notice = preview ? PREVIEW_NOTICE : null;
  // Where the app answers now, as its host says (setApp): on every message
  // of the stream as `app`, so a page left open through a move to another
  // port shows the new address. Left out while no host has said
  let appNow = null;
  const appSaid = () => (appNow ? { app: appNow } : {});
  // The garden's page when the app couldn't be read: why, and what tries again
  const pageFailed = () => (garden.failure ? `Vibegarden couldn't read the app: ${garden.failure.replace(/[.\s]+$/, "")}. Save a file in the app or reload this page to try again.` : TEXT.failed[1]);
  // The line every open page shows in its footer. A start that failed, with
  // no tree to show, says so there: a page that opened on the shell hears
  // why nothing grew. It goes when a graph arrives
  // A garden in the app's own dev server never installs a browser. Without one
  // it has no pictures, and says what brings them; the person's own command
  // (fronts) installs one and says so itself
  const said = () => (!garden.graph && garden.failure ? pageFailed() : notice ?? (garden.noBrowser && !fronts && !preview ? NO_BROWSER_NOTICE : null));
  // The line alone, to every open page: it keeps its tree
  const tell = () => { for (const s of streams) s.write(`data: ${JSON.stringify({ stage: garden.stage, notice: said(), ...appSaid() })}\n\n`); };
  // The garden is asked to start and never waited for: the page and the
  // stream answer at once (page, hello). A start that fails is said on
  // every open stream
  let watched = null;
  const begin = () => {
    const run = garden.start();
    if (run !== watched) { watched = run; Promise.resolve(run).catch(() => { if (!closed) tell(); }); }
  };

  // File events arrive in bursts (a save, a checkout): passed on together
  let batch = new Set(), timer = null;
  function changed(path) {
    // What can't change the garden isn't passed on: judged inside the
    // repository, so the folders it sits in have no say (unheard)
    if (!path || unheard(relative(repo, path).split(sep).join("/"), app)) return;
    batch.add(path);
    timer ??= setTimeout(() => { timer = null; const paths = [...batch]; batch = new Set(); garden.changed(paths).catch(() => {}); }, batchMs);
  }

  // The first snapshot: a page opened before the pages are read waits for them
  function firstGraph() {
    if (garden.graph) return Promise.resolve(garden.graph);
    let unsubscribe;
    // A reset's first snapshot has no graph yet: wait for one that does
    const first = new Promise((done) => { unsubscribe = garden.subscribe((snapshot) => { if (snapshot.graph) done(snapshot.graph); }); });
    // A start that failed is tried again (garden.start)
    return Promise.race([first, garden.start()]).finally(unsubscribe);
  }

  // The first graph, whenever it comes: a start that failed is not tried
  // again from here
  const graphArrives = () => (garden.graph ? Promise.resolve(garden.graph) : new Promise((done) => {
    let off = null;
    off = garden.subscribe((snapshot) => { if (snapshot.graph) { off?.(); done(snapshot.graph); } });
    if (garden.graph) off?.();
  }));

  // The measured traffic is read once the tree says which app it is of. No
  // page waits for it: one drawn before it was read gets it on the stream
  let traffic = null, trafficWatcher = null, closed = false, closing = null;
  // The changes shown, the newest first: which they are, and the order their
  // trees and their before and after are made in (stops.mjs). Only where the
  // garden keeps a history and can compare
  stops = visual ? createStops({
    garden, visual, out,
    behaves: (row) => !!row?.logic?.length && logicEnabled() && row.logic.some((item) => !["same", "unavailable"].includes(logic.outcomes.states[item.key])),
    push: () => { logicDue(); for (const s of streams) s.write(`data: ${JSON.stringify({ stage: garden.stage, notice: said(), ...appSaid(), ...changesFor(s.sent), ...comparing() })}\n\n`); },
  }) : null;
  const changesNow = () => stops?.list() ?? garden.changes ?? null;
  // The examples after the stops, which say whose they are
  garden.subscribe(() => { stops?.due(); logicDue(); });
  begin();
  const trafficReady = out ? (async () => {
    await graphArrives();
    const file = await trafficPath(out, repo, garden.state.scan?.app ?? app);
    if (closed) return;
    trafficWatcher = watchTraffic(file, (summary) => {
      traffic = summary;
      for (const stream of streams) stream.write(`data: ${JSON.stringify({ stage: garden.stage, notice: said(), traffic })}\n\n`);
    });
    await trafficWatcher.ready;
  })().catch(() => {}) : Promise.resolve();
  // Working on Vibegarden itself (dev.mjs): pages carry the viewer code's
  // fingerprint, and a save that changes it tells every open page
  const dev = working ? watchViewer((id) => { for (const s of streams) s.write(`data: ${JSON.stringify({ stage: garden.stage, notice: said(), dev: id })}\n\n`); }) : null;
  // And the Dev panel: its actions (dev-tools.mjs), with every snapshot
  // carrying when each stage began and ended
  // The token too: a restarted host (the lab after an engine edit) has a new
  // one, and a page left open picks it up from the stream it reconnects to,
  // which a page on another site can't read
  const timings = () => (devTools ? { timeline: garden.timeline, devToken: devTools.token } : {});
  // What the app is built on, read once for each reading of its code, and
  // how each of its users was got in as
  let profiled = null;
  // null while the code isn't read
  function profileNow() {
    const scan = garden.state?.scan;
    if (!scan?.ctx || !garden.graph) return null;
    if (profiled?.scan !== scan) profiled = { scan, profile: readAppProfile({ repo, scan }) };
    return profiled.profile.catch((error) => ({ lines: [], people: [], server: false, problem: error.message }));
  }
  async function appProfile() {
    const { graph } = garden, reading = profileNow();
    if (!reading) return { status: "Reading the code…" };
    const profile = await reading;
    const address = await garden.appAddress?.(), frame = address && frames ? await frames.journeys(address) : [];
    // Each user's dev sign-in, by name only, and what to set where none is
    const dev = devSigninReport({ profile, settings: garden.state?.settings ?? {}, graph });
    return { profile, dev, users: signinReport({
      graph, pictures: garden.pictures, log: signins.view(), plan: await garden.standIn?.() ?? null, sketching: process.env.VIBEGARDEN_SKETCH !== "0",
      usable: Object.fromEntries(frame.map((j) => [j.name, j.usable])),
    }) };
  }
  // Every sign-in forgotten: one being made or judged is stopped first, so
  // it isn't saved after all
  async function forget() {
    take?.forget();
    await mend?.forget();
    const n = await forgetSignins(repo);
    await signins.clear();
    await ways.clear();
    followSignins?.clear();
    return n;
  }
  // Every comparison stopped, clear() run, and all of it begun again
  const startAgain = async (clear) => {
    const pages = () => (visual ? visual.clearWith(clear) : clear()), all = () => (logic ? logic.clearWith(pages) : pages());
    try { return await (stops ? stops.clear(all) : all()); } finally {
      // The logic examples start over on the garden that grows next: the
      // same changes as before are to be run all the same
      logicSeen = null;
      for (const log of Object.values(logs)) { log.clear(); log.say(null); }
      // And the changes shown are picked and built again, from nothing: now
      // where the tree stands (a reset of the history alone), else once it has grown
      stops?.due();
    }
  };
  const devTools = tooling && out ? createDevTools({ garden, out, work, app: appProfile, forgetSignins: forget, clearHistoryWith: startAgain }) : null;
  // The live frame's proxy (frame.mjs), started the first time a page asks
  // for it: never in a builder's preview, whose garden isn't on this machine
  const frames = preview ? null : createFrameProxy({ repo, target: () => garden.appAddress?.() ?? null });
  async function frameBody(origin) {
    const app = await garden.appAddress?.();
    if (!app) return JSON.stringify({ port: null });
    const port = await frames.start();
    frames.allowParent(origin);
    return JSON.stringify({ port, journeys: await frames.journeys(app) });
  }
  // Edit page on a live page: the parts the frame read, placed in the code
  // through the app's source maps. A module is read only at the app's own
  // address (a frame's address stands for it); JSON only, so a page on
  // another site can't send this without asking first
  async function partsBody(type, text) {
    if (!/^application\/json\b/i.test(type ?? "")) return { status: 415, body: { ok: false } };
    let raw;
    try { raw = JSON.parse(text).raw; } catch { return { status: 400, body: { ok: false } }; }
    if (!raw || typeof raw !== "object" || !Array.isArray(raw.items)) return { status: 400, body: { ok: false } };
    const app = await garden.appAddress?.();
    if (!app) return { status: 200, body: { ok: true, elements: null } };
    const get = async (url) => {
      const at = frames.appUrlOf(url, app);
      if (!at) return null;
      const answer = await fetch(at, { signal: AbortSignal.timeout(5000) });
      return answer.ok ? answer.text() : null;
    };
    const scanApp = garden.state.scan?.app;
    const elements = await resolveParts(raw, scanApp ? [repo, join(repo, scanApp)] : repo, get);
    return { status: 200, body: { ok: true, elements } };
  }
  const PARTS_MAX = 2 * 1024 * 1024, MEND_MAX = 16 * 1024;
  // A fallen branch mended from the garden (mend.mjs): never in a
  // builder's preview, which has no window to open on this machine
  const mend = preview ? null : createMend({ repo, garden, openSignin, push: () => { for (const s of streams) s.write(`data: ${JSON.stringify({ stage: garden.stage, notice: said(), mend: mend.state })}\n\n`); }, log: signins });
  // This browser's own sign-in (take.mjs): never in a builder's preview,
  // whose visitors aren't the person at this machine
  const take = preview || process.env.VIBEGARDEN_BORROW === "0" ? null : createTake({ repo, garden, opens: signinOpens, log: signins, fronts });
  // The pages the person opens, from the bubble (seen.mjs): never in a
  // builder's preview either
  const seen = preview ? null : createSeen({ garden });
  // What the garden may use of theirs (allow.mjs): never there either
  const allowing = preview || !out || !garden.allowable ? null : createAllow({ garden, again: startAgain, push: () => { for (const s of streams) s.write(`data: ${JSON.stringify({ stage: garden.stage, notice: said(), allow: allowing.state })}\n\n`); } });
  // What the person sends to the Claude Code session they have open
  // (send.mjs): never in a builder's preview, whose visitors aren't them
  const sending = preview || !out ? null : createSend({ repo, out, garden, streams, push: () => { for (const s of streams) s.write(`data: ${JSON.stringify({ stage: garden.stage, notice: said(), send: sending.state })}\n\n`); } });
  // What the coding agent shows of its change in its chat (shots.mjs): never
  // in a builder's preview
  const shooting = preview || !out || !visual?.pictured || !garden.historyNow ? null : createShots({ out, garden, visual });
  // The page's tokens ride on every snapshot too: a dev server restarted
  // under an open page has new ones, and the page picks them up from the
  // stream it reconnects to (which a page on another site can't read), so
  // its Sign in and this browser's sign-in keep working without a reload
  const tokens = () => {
    const t = { ...(take ? { take: take.token } : {}), ...(mend ? { mend: mend.token } : {}), ...(agents ? { agents: agents.token } : {}), ...(sending ? { send: sending.token } : {}), ...(allowing ? { allow: allowing.token } : {}), ...(visual ? { visual: visual.token } : {}), ...(logicEnabled() ? { logic: logic.token } : {}) };
    return Object.keys(t).length ? { tokens: t } : {};
  };
  // The graph is the bulk of a snapshot, and most snapshots in a picture
  // pass only move the page being pictured: it is written out once per
  // graph, and sent on a stream only when that stream doesn't have it yet
  // (the viewer keeps its tree through a snapshot without one)
  const graphText = new WeakMap();
  const textOf = (graph) => {
    if (!graph) return "null";
    let text = graphText.get(graph);
    if (text === undefined) graphText.set(graph, (text = JSON.stringify(graph)));
    return text;
  };
  // The list of changes (changesNow) goes the same way: on a stream as
  // it opens, and again only under a key that stream hasn't had
  const changesFor = (sent) => {
    const changes = changesNow();
    if (!changes || (sent && sent.changes === changes.key)) return {};
    if (sent) sent.changes = changes.key;
    return { changes };
  };
  const eventOf = (s, sent = null) => {
    const rest = JSON.stringify({ seq: s.seq, stage: s.stage, notice: said(), ...appSaid(), picturing: s.picturing ?? null, ...changesFor(sent), ...(traffic ? { traffic } : {}), ...(dev ? { dev: dev.id } : {}), ...(mend?.state ? { mend: mend.state } : {}), ...(visual ? comparing() : {}), ...(sending ? { send: sending.state } : {}), ...tokens(), ...timings() });
    // No graph yet (a start that failed says so with none): the line alone
    if (!s.graph || (sent && sent.has && sent.graph === s.graph)) return `data: ${rest}\n\n`;
    if (sent) { sent.has = true; sent.graph = s.graph; }
    return `data: {"graph":${textOf(s.graph)},${rest.slice(1)}\n\n`;
  };
  // A stream's first message, written as it opens. The garden's own first
  // snapshot comes only with a graph (subscribe), and a page drawn from the
  // shell is waiting to hear what the garden is doing: the stage, the
  // notice, and what a page left open through a restart needs anew
  const hello = (sent = null) => `data: ${JSON.stringify({ stage: garden.stage ?? null, notice: said(), ...appSaid(), ...changesFor(sent), ...(traffic ? { traffic } : {}), ...(dev ? { dev: dev.id } : {}), ...(sending ? { send: sending.state } : {}), ...tokens(), ...timings() })}\n\n`;
  // And every beatMs after, so a stream with nothing to say isn't taken for
  // one that has gone
  let beats = 0;
  const beatOf = () => `data: ${JSON.stringify({ stage: garden.stage ?? null, notice: said(), beat: ++beats })}\n\n`;

  function route({ method, path, host, address }) {
    if (path !== BASE && !path.startsWith(BASE + "/")) return null;
    if (!preview && (!isLoopbackHost(host) || (address !== undefined && !isLoopbackAddress(address)))) return { type: "refused" };
    const rest = path.slice(BASE.length);
    if (agents && rest.replace(/\/$/, "") === "/agent" && method === "POST") return { type: "agent" };
    const callback = agents && method === "GET" && /^\/agent\/callback\/(lovable|replit)\/?$/.exec(rest);
    if (callback) return { type: "agent-callback", provider: callback[1] };
    const devAction = devTools && /^\/dev\/([a-z]+)$/.exec(rest)?.[1];
    if (devAction) return { type: "dev", action: devAction, method };
    if (logic && rest === "/logic") return method === "POST" ? { type: "logic" } : { type: "not-allowed" };
    if (garden.pageHistories && rest === "/history") return method === "GET" ? { type: "history" } : { type: "not-allowed" };
    if (garden.changes && rest === "/changes") return method === "GET" ? { type: "changes" } : stops && method === "POST" ? { type: "change-add" } : { type: "not-allowed" };
    if (garden.treeAt && rest === "/time") return method === "GET" ? { type: "time" } : { type: "not-allowed" };
    if (visual && rest === "/visual") return method === "POST" ? { type: "visual" } : { type: "not-allowed" };
    if (rest === "/parts" && frames) return method === "POST" ? { type: "parts" } : { type: "not-allowed" };
    const mendAction = mend && /^\/mend\/(signin|demo|retry|cancel)$/.exec(rest)?.[1];
    if (mendAction) return { type: "mend", action: mendAction, method };
    const takeAction = take && /^\/signin\/(take|drop)$/.exec(rest)?.[1];
    if (takeAction) return { type: "take", action: takeAction, method };
    if (take && rest === "/signin/heard") return method === "GET" ? { type: "heard" } : { type: "not-allowed" };
    if (seen && rest === "/seen") return method === "POST" ? { type: "seen" } : { type: "not-allowed" };
    if (allowing && rest === "/allow") return method === "POST" ? { type: "allow" } : { type: "not-allowed" };
    if (sending && rest === "/send") return method === "POST" ? { type: "send" } : { type: "not-allowed" };
    if (shooting && rest === "/shots") return method === "POST" ? { type: "shots" } : { type: "not-allowed" };
    if (method !== "GET" && method !== "HEAD") return { type: "not-allowed" };
    if (rest === "" || rest === "/" || rest === "/index.html") return { type: "page" };
    if (rest === "/events" || rest === "/events/") return { type: "events" };
    if (rest === "/status.json") return { type: "status" };
    if (rest === "/bubble.js") return { type: "bubble" };
    if (rest === "/frame" && frames) return { type: "frame" };
    if (out) {
      let decoded;
      try { decoded = decodeURIComponent(rest.slice(1)); } catch { return { type: "missing" }; }
      const file = MEDIA.exec(decoded)?.[1];
      const contentType = file && typeOf(file);
      if (contentType) return { type: "file", file, contentType };
    }
    return { type: "missing" };
  }

  // The port the app itself answers on: a garden on another (the proxy's)
  // can't read what a sign-in that leaves the app brings back there
  const appPort = async () => {
    const at = await Promise.resolve(garden.appAddress?.()).catch(() => null);
    if (!at) return null;
    try { const u = new URL(at); return u.port || (u.protocol === "https:" ? "443" : "80"); } catch { return null; }
  };
  // The graph a page is drawn from, at once: the garden's, else its shell
  // (the app's name, Visitor, no pages) while the code is read, and the
  // stream brings the tree. A start known to have failed is tried again and
  // waited for, so the page says why when it fails again. Only a garden
  // with no shell waits for its first graph
  function pageGraph() {
    if (garden.graph) return garden.graph;
    if (garden.failure) return firstGraph();
    const { shell } = garden;
    if (!shell) return firstGraph();
    begin();
    return shell;
  }
  const page = async () => (await sending?.look(), await allowing?.look().catch(() => {}), renderHtml(await pageGraph(), {
    traffic, live: { events: `${BASE}/events`, media: `${BASE}/media/`, ...appSaid(), ...(preview ? { preview: true } : {}), ...(garden.pageHistories ? { history: `${BASE}/history` } : {}), ...(garden.changes ? { changes: changesNow(), changesUrl: `${BASE}/changes` } : {}), ...(garden.treeAt ? { timeUrl: `${BASE}/time` } : {}), ...(logic ? { logic: { url: `${BASE}/logic`, ...(logicEnabled() ? { token: logic.token } : {}) } } : {}), ...(visual ? { visual: { url: `${BASE}/visual`, token: visual.token, comparisons: comparisons() } } : {}), ...(frames ? { frame: `${BASE}/frame`, parts: `${BASE}/parts` } : {}), ...(agents ? { agents: { url: `${BASE}/agent`, token: agents.token } } : {}), ...(sending ? { send: { url: `${BASE}/send`, token: sending.token, header: SEND_HEADER, cwd: repo, ...sending.state } } : {}), ...(allowing ? { allow: { url: `${BASE}/allow`, token: allowing.token, header: ALLOW_HEADER, ...allowing.state } } : {}), ...(mend ? { mend: { url: `${BASE}/mend/`, token: mend.token, header: MEND_HEADER } } : {}), ...(take ? { take: { url: `${BASE}/signin/`, token: take.token, header: TAKE_HEADER, appPort: await appPort() } } : {}), ...(dev ? { dev: dev.id } : {}), ...(devTools ? { devTools: { url: `${BASE}/dev/`, token: devTools.token, header: DEV_HEADER } } : {}) },
  }));
  // Answers at once, even while the garden is still growing
  // While a sign-in is wanted, where the bubble hands this browser's over:
  // for the first signed-in user, and for another that holds a copy
  // already (take.mjs), unless the person said not to use it
  const statusBody = async () => {
    const aim = take ? garden.borrowAim?.() : null;
    const also = take ? (garden.graph?.roles ?? []).filter((r) => r.borrowed && r.name !== aim?.who && garden.borrowAim?.(r.name)).map((r) => r.name) : [];
    const offer = (aim || also.length) && !(await borrowOff(repo).catch(() => false)) ? { url: `${BASE}/signin/`, header: TAKE_HEADER, token: take.token, ...(also.length ? { also } : {}) } : null;
    // Which app this garden is of (gardenId): never in a builder's preview,
    // where no command on this machine asks
    const of = preview ? {} : { garden: await (id ??= gardenId(repo, app)) };
    return JSON.stringify({ ...status({ graph: garden.graph, stage: garden.stage, signin: aim?.who ?? null, take: offer, seen: seen ? { url: `${BASE}/seen`, header: SEEN_HEADER, token: seen.token } : null }), ...of });
  };
  let id = null;
  const readBubble = () => readFile(new URL("../viewer/bubble.js", import.meta.url), "utf8").then((code) => code.replace("__VIBEGARDEN_FONT__", fontUrl()));
  const bubbleBody = () => (dev ? readBubble() : (bubbleScript ??= readBubble()));
  let bubbleScript = null;
  const agentHeaders = { "referrer-policy": "no-referrer", "x-content-type-options": "nosniff" };
  const TEXT = { failed: [500, "Vibegarden couldn't read the app."], refused: [403, "Vibegarden answers only on this machine, at localhost."], "not-allowed": [405, "Vibegarden only shows the garden here."], missing: [404, "Not found."] };

  // A page of the garden, or the bubble on one of the app's, was asked for
  // at this address: the app answers there, so its pictures can be taken.
  // The garden takes the first address it is given, and an appUrl over all
  const learnApp = (decision, origin) => {
    if (!preview && ["page", "bubble", "events"].includes(decision.type)) garden.appAt?.(origin);
  };
  // The cookies the person's browser sends the app's origin with the
  // garden's own page, its stream, the bubble's status.json and their pings
  // (take.mjs heard): never with bubble.js, which every browser that opens
  // the app's pages asks for, the garden's own among them
  const HEARD = new Set(["page", "events", "status", "heard"]);
  const hear = (decision, origin, header) => {
    if (!take || !HEARD.has(decision.type)) return;
    if (decision.type === "heard" && header(TAKE_HEADER) !== take.token) return;
    take.heard({ cookie: header("cookie") ?? "", site: header("sec-fetch-site") ?? null, origin, agent: header("user-agent") ?? "" });
  };

  // An open page's changes: those of the list that touched it, oldest first
  // (docs/specs/2026-12-24-fixed-five-design.md). The page's own history
  // (page-history.mjs) says its file and whether the oldest of them made it;
  // the commits between are not listed, since nothing compares them ahead
  const historyBody = async (url) => {
    const path = url.searchParams.get("path") ?? "", page = await garden.pageHistories.page(path);
    if (!stops) return JSON.stringify(page);
    const touched = (row) => Object.hasOwn(row.byPage ?? {}, path) || [row.pages, row.pagesBehind].some((list) => list?.includes(path));
    const changes = (stops.list().list ?? []).filter(touched).reverse();
    return JSON.stringify({ ...page, created: !!page?.created && !!changes.length && changes[0].id === page.changes?.[0]?.id, changes });
  };
  // The list of changes, as the stream sends it. A read that failed starts again
  // older and newer: what stands between those two of the list, a line each,
  // or 404 where the list has no such gap by now
  function changesBody(search) {
    if (search?.has("older")) {
      const between = stops?.between(search.get("older"), search.get("newer")) ?? null;
      return { status: between ? 200 : 404, body: JSON.stringify(between ? { list: between } : {}) };
    }
    if (garden.changes?.failed) garden.changesAgain?.();
    return { status: 200, body: JSON.stringify(changesNow() ?? { key: null, list: [], reading: false, failed: null }) };
  }

  // Some of those between (add, once for each), asked for from the garden's own
  // page: the token says so, as for a comparison, since it starts versions of
  // the app. The answer is the list, with them in their places
  function addBody(header, search) {
    if (!visual?.token || header !== visual.token) return { status: 403, body: "{}" };
    return stops.add(...search.getAll("add")) ? changesBody() : { status: 404, body: "{}" };
  }

  // The app as one commit had it (garden.treeAt): its graph with the pictures
  // taken so far, or 404 for a commit this repository doesn't have
  async function timeBody(url) {
    if (url.searchParams.has("want")) stops?.want(url.searchParams.get("at"));
    const graph = await garden.treeAt(url.searchParams.get("at"), { before: url.searchParams.has("before"), stored: url.searchParams.has("stored"), want: url.searchParams.has("want") });
    return graph ? { status: 200, body: JSON.stringify(graph) } : { status: 404, body: "{}" };
  }

  // Node's http: Vite's dev server, the proxy. Returns false when the path
  // isn't Vibegarden's, so the request goes on to the app
  function handleNode(req, res) {
    const url = new URL(req.url, "http://localhost");
    const decision = route({ method: req.method, path: url.pathname, host: req.headers.host, address: req.socket?.remoteAddress });
    if (!decision) return false;
    learnApp(decision, `${req.socket?.encrypted ? "https" : "http"}://${req.headers.host}`);
    hear(decision, `${req.socket?.encrypted ? "https" : "http"}://${req.headers.host}`, (name) => req.headers[name]);
    const send = (status, type, body, headers = {}) => { res.writeHead(status, { "content-type": type, "cache-control": "no-store", ...headers }); res.end(req.method === "HEAD" ? undefined : body); };
    if (TEXT[decision.type]) { const [status, text] = TEXT[decision.type]; send(status, "text/plain; charset=utf-8", text); return true; }
    if (decision.type === "agent" || decision.type === "agent-callback") {
      agentResponse({
        agents, decision, protocol: req.socket.encrypted ? "https:" : "http:", host: req.headers.host,
        search: url.search, header: (name) => req.headers[name], body: req.iterator({ destroyOnReturn: false }),
      }).then(({ status, type, body }) => send(status, type, body, agentHeaders),
        () => send(500, "text/plain; charset=utf-8", "Vibegarden couldn't handle the action.", agentHeaders));
      return true;
    }
    if (decision.type === "logic") {
      answerNode(req, res, (onPart) => logic.respond({ header: req.headers["x-vibegarden-logic"], search: url.searchParams, onPart }));
      return true;
    }
    if (decision.type === "visual") {
      answerNode(req, res, (onPart, gone) => visual.compare({ header: req.headers["x-vibegarden-visual"], search: url.searchParams, graph: garden.graph, onPart, gone }));
      return true;
    }
    if (decision.type === "history") {
      historyBody(url).then((body) => send(200, "application/json; charset=utf-8", body), () => send(500, "application/json; charset=utf-8", "{}"));
      return true;
    }
    if (decision.type === "changes") {
      try { const { status, body } = changesBody(url.searchParams); send(status, "application/json; charset=utf-8", body); }
      catch { send(500, "application/json; charset=utf-8", "{}"); }
      return true;
    }
    if (decision.type === "change-add") {
      try { const { status, body } = addBody(req.headers["x-vibegarden-visual"], url.searchParams); send(status, "application/json; charset=utf-8", body); }
      catch { send(500, "application/json; charset=utf-8", "{}"); }
      return true;
    }
    if (decision.type === "time") {
      timeBody(url).then(({ status, body }) => send(status, "application/json; charset=utf-8", body), () => send(500, "application/json; charset=utf-8", "{}"));
      return true;
    }
    if (decision.type === "dev") {
      devTools.respond({ method: req.method, action: decision.action, header: (name) => req.headers[name] })
        .then(({ status, body }) => send(status, "application/json; charset=utf-8", JSON.stringify(body)), (error) => send(500, "application/json; charset=utf-8", JSON.stringify({ ok: false, message: error.message })));
      return true;
    }
    if (decision.type === "mend") {
      (async () => {
        let size = 0;
        const chunks = [];
        for await (const chunk of req) { size += chunk.length; if (size > MEND_MAX) return { status: 413, body: { ok: false } }; chunks.push(chunk); }
        return mend.respond({ method: req.method, action: decision.action, header: (name) => req.headers[name], text: Buffer.concat(chunks).toString("utf8") });
      })().then(({ status, body }) => send(status, "application/json; charset=utf-8", JSON.stringify(body)), () => send(500, "application/json; charset=utf-8", JSON.stringify({ ok: false })));
      return true;
    }
    if (decision.type === "take") {
      (async () => {
        let size = 0;
        const chunks = [];
        for await (const chunk of req) { size += chunk.length; if (size > TAKE_MAX) return { status: 413, body: { ok: false } }; chunks.push(chunk); }
        return take.respond({ method: req.method, action: decision.action, header: (name) => req.headers[name], origin: `${req.socket?.encrypted ? "https" : "http"}://${req.headers.host}`, text: Buffer.concat(chunks).toString("utf8") });
      })().then(({ status, body }) => send(status, "application/json; charset=utf-8", JSON.stringify(body)), () => send(500, "application/json; charset=utf-8", JSON.stringify({ ok: false })));
      return true;
    }
    if (decision.type === "seen") {
      (async () => {
        let size = 0;
        const chunks = [];
        for await (const chunk of req) { size += chunk.length; if (size > SEEN_MAX) return { status: 413, body: { ok: false } }; chunks.push(chunk); }
        return seen.respond({ method: req.method, header: (name) => req.headers[name], origin: `${req.socket?.encrypted ? "https" : "http"}://${req.headers.host}`, text: Buffer.concat(chunks).toString("utf8") });
      })().then(({ status, body }) => send(status, "application/json; charset=utf-8", JSON.stringify(body)), () => send(500, "application/json; charset=utf-8", JSON.stringify({ ok: false })));
      return true;
    }
    if (decision.type === "allow") {
      (async () => {
        let size = 0;
        const chunks = [];
        for await (const chunk of req) { size += chunk.length; if (size > ALLOW_MAX) return { status: 413, body: { ok: false } }; chunks.push(chunk); }
        return allowing.respond({ method: req.method, header: (name) => req.headers[name], origin: `${req.socket?.encrypted ? "https" : "http"}://${req.headers.host}`, text: Buffer.concat(chunks).toString("utf8") });
      })().then(({ status, body }) => send(status, "application/json; charset=utf-8", JSON.stringify(body)), () => send(500, "application/json; charset=utf-8", JSON.stringify({ ok: false })));
      return true;
    }
    if (decision.type === "send") {
      (async () => {
        let size = 0;
        const chunks = [];
        for await (const chunk of req) { size += chunk.length; if (size > SEND_MAX) return { status: 413, body: { ok: false } }; chunks.push(chunk); }
        return sending.respond({ method: req.method, header: (name) => req.headers[name], origin: `${req.socket?.encrypted ? "https" : "http"}://${req.headers.host}`, text: Buffer.concat(chunks).toString("utf8") });
      })().then(({ status, body }) => send(status, "application/json; charset=utf-8", JSON.stringify(body)), () => send(500, "application/json; charset=utf-8", JSON.stringify({ ok: false })));
      return true;
    }
    if (decision.type === "shots") {
      (async () => {
        let size = 0;
        const chunks = [];
        for await (const chunk of req) { size += chunk.length; if (size > SHOTS_MAX) return { status: 413, body: { ok: false } }; chunks.push(chunk); }
        return shooting.respond({ method: req.method, header: (name) => req.headers[name], text: Buffer.concat(chunks).toString("utf8") });
      })().then(({ status, body }) => send(status, "application/json; charset=utf-8", JSON.stringify(body)), () => send(500, "application/json; charset=utf-8", JSON.stringify({ ok: false })));
      return true;
    }
    if (decision.type === "heard") { res.writeHead(req.headers[TAKE_HEADER] === take.token ? 204 : 403, { "cache-control": "no-store" }); res.end(); return true; }
    if (decision.type === "page") { page().then((html) => send(200, "text/html; charset=utf-8", html), () => send(TEXT.failed[0], "text/plain; charset=utf-8", pageFailed())); return true; }
    if (decision.type === "status") { statusBody().then((body) => send(200, "application/json; charset=utf-8", body), () => send(TEXT.failed[0], "text/plain; charset=utf-8", TEXT.failed[1])); return true; }
    if (decision.type === "parts") {
      (async () => {
        let size = 0;
        const chunks = [];
        for await (const chunk of req) { size += chunk.length; if (size > PARTS_MAX) return { status: 413, body: { ok: false } }; chunks.push(chunk); }
        return partsBody(req.headers["content-type"], Buffer.concat(chunks).toString("utf8"));
      })().then(({ status, body }) => send(status, "application/json; charset=utf-8", JSON.stringify(body)), () => send(500, "application/json; charset=utf-8", JSON.stringify({ ok: false })));
      return true;
    }
    if (decision.type === "frame") { frameBody(`${req.socket?.encrypted ? "https" : "http"}://${req.headers.host}`).then((body) => send(200, "application/json; charset=utf-8", body), () => send(TEXT.failed[0], "text/plain; charset=utf-8", TEXT.failed[1])); return true; }
    if (decision.type === "bubble") { bubbleBody().then((body) => send(200, "text/javascript; charset=utf-8", body), () => send(404, "text/plain; charset=utf-8", TEXT.missing[1])); return true; }
    if (decision.type === "file") {
      openMedia(out, decision, req.headers.range).then(({ status, headers, path, options }) => {
        res.writeHead(status, headers);
        if (req.method === "HEAD" || !path) res.end();
        else pipeline(createReadStream(path, options), res, () => {});
      }, () => send(404, "text/plain; charset=utf-8", TEXT.missing[1]));
      return true;
    }
    // events
    const type = "text/event-stream; charset=utf-8";
    if (req.method === "HEAD") { send(200, type); return true; }
    res.writeHead(200, { "content-type": type, "cache-control": "no-store", connection: "keep-alive", "x-accel-buffering": "no" });
    res.write("retry: 2000\n\n");
    const sent = {};
    if (!garden.graph) res.write(hello(sent));
    const off = garden.subscribe((snapshot) => res.write(eventOf(snapshot, sent)));
    const beat = setInterval(() => res.write(beatOf()), beatMs);
    const stream = {
      sent, write: (text) => res.write(text),
      close: () => { off(); clearInterval(beat); streams.delete(stream); res.end(); },
    };
    streams.add(stream);
    res.once("close", stream.close);
    return true;
  }

  // The Web's Request and Response: the Next route
  async function handleWeb(request, { address } = {}) {
    const url = new URL(request.url);
    const decision = route({ method: request.method, path: url.pathname, host: request.headers.get("host") ?? url.host, address });
    if (!decision) return new Response(TEXT.missing[1], { status: 404 });
    learnApp(decision, `${url.protocol}//${request.headers.get("host") ?? url.host}`);
    hear(decision, `${url.protocol}//${request.headers.get("host") ?? url.host}`, (name) => request.headers.get(name));
    const head = request.method === "HEAD";
    const headers = (type) => ({ "content-type": type, "cache-control": "no-store" });
    const text = ([status, message]) => new Response(head ? null : message, { status, headers: headers("text/plain; charset=utf-8") });
    if (TEXT[decision.type]) return text(TEXT[decision.type]);
    if (decision.type === "agent" || decision.type === "agent-callback") {
      const { status, type, body } = await agentResponse({
        agents, decision, protocol: url.protocol, host: request.headers.get("host") ?? url.host,
        search: url.search, header: (name) => request.headers.get(name), body: request.body,
      });
      return new Response(body, { status, headers: { ...headers(type), ...agentHeaders } });
    }
    if (decision.type === "logic") {
      return answerWeb(request, (onPart) => logic.respond({ header: request.headers.get("x-vibegarden-logic"), search: url.searchParams, onPart }));
    }
    if (decision.type === "visual") {
      return answerWeb(request, (onPart, gone) => visual.compare({ header: request.headers.get("x-vibegarden-visual"), search: url.searchParams, graph: garden.graph, onPart, gone }));
    }
    if (decision.type === "history") {
      const body = await historyBody(url).catch(() => null);
      return new Response(head ? null : body ?? "{}", { status: body ? 200 : 500, headers: headers("application/json; charset=utf-8") });
    }
    if (decision.type === "time") {
      const answer = await timeBody(url).catch(() => ({ status: 500, body: "{}" }));
      return new Response(head ? null : answer.body, { status: answer.status, headers: headers("application/json; charset=utf-8") });
    }
    if (decision.type === "changes" || decision.type === "change-add") {
      let answer;
      try { answer = decision.type === "changes" ? changesBody(url.searchParams) : addBody(request.headers.get("x-vibegarden-visual"), url.searchParams); } catch { answer = { status: 500, body: "{}" }; }
      return new Response(head ? null : answer.body, { status: answer.status, headers: headers("application/json; charset=utf-8") });
    }
    if (decision.type === "dev") {
      const { status, body } = await devTools.respond({ method: request.method, action: decision.action, header: (name) => request.headers.get(name) }).catch((error) => ({ status: 500, body: { ok: false, message: error.message } }));
      return new Response(head ? null : JSON.stringify(body), { status, headers: headers("application/json; charset=utf-8") });
    }
    if (decision.type === "mend") {
      const text = await request.text().catch(() => "");
      const { status, body } = text.length > MEND_MAX ? { status: 413, body: { ok: false } } : await mend.respond({ method: request.method, action: decision.action, header: (name) => request.headers.get(name), text }).catch(() => ({ status: 500, body: { ok: false } }));
      return new Response(JSON.stringify(body), { status, headers: headers("application/json; charset=utf-8") });
    }
    if (decision.type === "take") {
      const text = await request.text().catch(() => "");
      const { status, body } = text.length > TAKE_MAX ? { status: 413, body: { ok: false } } : await take.respond({ method: request.method, action: decision.action, header: (name) => request.headers.get(name), origin: `${url.protocol}//${request.headers.get("host") ?? url.host}`, text }).catch(() => ({ status: 500, body: { ok: false } }));
      return new Response(JSON.stringify(body), { status, headers: headers("application/json; charset=utf-8") });
    }
    if (decision.type === "seen") {
      const text = await request.text().catch(() => "");
      const { status, body } = text.length > SEEN_MAX ? { status: 413, body: { ok: false } } : await seen.respond({ method: request.method, header: (name) => request.headers.get(name), origin: `${url.protocol}//${request.headers.get("host") ?? url.host}`, text }).catch(() => ({ status: 500, body: { ok: false } }));
      return new Response(JSON.stringify(body), { status, headers: headers("application/json; charset=utf-8") });
    }
    if (decision.type === "allow") {
      const text = await request.text().catch(() => "");
      const { status, body } = text.length > ALLOW_MAX ? { status: 413, body: { ok: false } } : await allowing.respond({ method: request.method, header: (name) => request.headers.get(name), origin: `${url.protocol}//${request.headers.get("host") ?? url.host}`, text }).catch(() => ({ status: 500, body: { ok: false } }));
      return new Response(JSON.stringify(body), { status, headers: headers("application/json; charset=utf-8") });
    }
    if (decision.type === "send") {
      const text = await request.text().catch(() => "");
      const { status, body } = text.length > SEND_MAX ? { status: 413, body: { ok: false } } : await sending.respond({ method: request.method, header: (name) => request.headers.get(name), origin: `${url.protocol}//${request.headers.get("host") ?? url.host}`, text }).catch(() => ({ status: 500, body: { ok: false } }));
      return new Response(JSON.stringify(body), { status, headers: headers("application/json; charset=utf-8") });
    }
    if (decision.type === "shots") {
      const text = await request.text().catch(() => "");
      const { status, body } = text.length > SHOTS_MAX ? { status: 413, body: { ok: false } } : await shooting.respond({ method: request.method, header: (name) => request.headers.get(name), text }).catch(() => ({ status: 500, body: { ok: false } }));
      return new Response(JSON.stringify(body), { status, headers: headers("application/json; charset=utf-8") });
    }
    if (decision.type === "heard") return new Response(null, { status: request.headers.get(TAKE_HEADER) === take.token ? 204 : 403, headers: { "cache-control": "no-store" } });
    if (decision.type === "page") {
      try { return new Response(head ? null : await page(), { headers: headers("text/html; charset=utf-8") }); }
      catch { return text([TEXT.failed[0], pageFailed()]); }
    }
    if (decision.type === "status") {
      try { return new Response(head ? null : await statusBody(), { headers: headers("application/json; charset=utf-8") }); }
      catch { return text(TEXT.failed); }
    }
    if (decision.type === "parts") {
      const text = await request.text().catch(() => "");
      const { status, body } = text.length > PARTS_MAX ? { status: 413, body: { ok: false } } : await partsBody(request.headers.get("content-type"), text).catch(() => ({ status: 500, body: { ok: false } }));
      return new Response(JSON.stringify(body), { status, headers: headers("application/json; charset=utf-8") });
    }
    if (decision.type === "frame") {
      try { return new Response(head ? null : await frameBody(`${url.protocol}//${request.headers.get("host") ?? url.host}`), { headers: headers("application/json; charset=utf-8") }); }
      catch { return text(TEXT.failed); }
    }
    if (decision.type === "bubble") {
      try { return new Response(head ? null : await bubbleBody(), { headers: headers("text/javascript; charset=utf-8") }); }
      catch { return text(TEXT.missing); }
    }
    if (decision.type === "file") {
      try {
        const { status, headers, path, options } = await openMedia(out, decision, request.headers.get("range"));
        const body = head || !path ? null : Readable.toWeb(createReadStream(path, options));
        return new Response(body, { status, headers });
      } catch { return text(TEXT.missing); }
    }
    const eventHeaders = { ...headers("text/event-stream; charset=utf-8"), "x-accel-buffering": "no" };
    if (head) return new Response(null, { headers: eventHeaders });
    let cleanup;
    const encoder = new TextEncoder();
    const body = new ReadableStream({
      start(controller) {
        const write = (text) => controller.enqueue(encoder.encode(text));
        write("retry: 2000\n\n");
        const sent = {};
        if (!garden.graph) write(hello(sent));
        const off = garden.subscribe((snapshot) => write(eventOf(snapshot, sent)));
        const beat = setInterval(() => write(beatOf()), beatMs);
        const close = () => { cleanup(); controller.close(); };
        const stream = { sent, write, close };
        cleanup = () => {
          off();
          clearInterval(beat);
          streams.delete(stream);
          request.signal.removeEventListener("abort", close);
        };
        streams.add(stream);
        if (request.signal.aborted) close();
        else request.signal.addEventListener("abort", close, { once: true });
      },
      cancel() { cleanup(); },
    });
    return new Response(body, { headers: eventHeaders });
  }

  // A host's own watcher (the Next route, the proxy): the app's folder,
  // recursively, without dependencies, version control and build output
  let watcher = null;
  function watchFolder(dir) {
    try {
      watcher = watch(dir, { recursive: true }, (event, name) => { if (name) changed(join(dir, name.toString())); });
      watcher.on("error", () => {});
    } catch {}
  }

  // The folders of the packages the app takes in (src/routes/packages.mjs),
  // beside its own: watched from the scan that finds each, till the host closes
  const beside = new Map();
  const offPackages = garden.subscribe(() => {
    for (const dir of garden.state?.scan?.ctx?.packages ?? []) if (!beside.has(dir) && !closed) {
      beside.set(dir, null);
      try {
        const at = join(repo, dir), its = watch(at, { recursive: true }, (event, name) => { if (name) changed(join(at, name.toString())); });
        its.on("error", () => {});
        beside.set(dir, its);
      } catch {}
    }
  });

  return {
    garden, route, handleNode, handleWeb, changed, watchFolder, mend, take, seen,
    // A line every open page shows in its footer ("Your app isn't running at :5173")
    setNotice(text) {
      text = text ?? (preview ? PREVIEW_NOTICE : null);
      if (text === notice) return;
      notice = text;
      // No graph: the page keeps its tree and changes only the line
      tell();
    },
    // Where the app answers now (an origin), said by a host that knows: the
    // proxy as it starts and each time it follows the app to another port,
    // the Vite plugin once its server listens. Every open page hears it
    setApp(origin) {
      origin = origin ? String(origin) : null;
      if (origin === appNow) return;
      appNow = origin;
      tell();
    },
    // Everything is told to stop at once; the promise settles when the work
    // in flight has ended (the history's read, a comparison's old versions
    // and their worktrees, a copy of the app), so a command that exits after
    // it leaves nothing behind. Never rejects
    close() {
      if (closing) return closing;
      closed = true;
      trafficWatcher?.close();
      dev?.close();
      clearTimeout(timer);
      watcher?.close();
      offPackages?.();
      for (const its of beside.values()) its?.close();
      for (const stream of streams) stream.close();
      agents?.close();
      sending?.close();
      const ended = [() => stops?.close(), () => visual?.close(), () => logic?.close?.(), () => garden.close()].map((end) => { try { return Promise.resolve(end()); } catch (error) { return Promise.reject(error); } });
      frames?.close();
      return (closing = Promise.allSettled(ended).then(() => {}));
    },
  };
}

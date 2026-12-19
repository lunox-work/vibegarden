// Tier 2's person at the app's own sign-in: finding its form and typing a
// made-up person into it, as a person would. The form may be at a path the
// app's routes or the home page's links name, on the page a visitor was
// sent to or stopped at, behind a button or a tab that says sign in, or
// only after signing up; a sign-in by mail is finished by the link in the
// mailbox. Nothing here is the garden's: the garden types into no form.
//
//   signinPaths(garden, read, more)   where to look, best first
//   linksOnHome(page, url)            the home page's links that say sign in
//   typeIn(page, url, paths, person, { held })     by a password
//   typeUp(page, url, paths, person, { held })     signing up first
//   typeMagic(page, url, paths, person, { held, mailbox, origins })  by mail
//   holds(kind, state)                whether a browser holds kind's session
// base (an option of each): where the app serves its pages
// (src/app-base.mjs), its paths opened under it and read back to its own
import { setTimeout as delay } from "node:timers/promises";
import { appPath, pageHref } from "../../src/app-base.mjs";

// What a button, a tab or a link that leads to a sign-in says
export const SIGNIN_WORDS = /\b(?:sign ?in|log ?in|login|signin|get started|iniciar sesi[oó]n|inicia sesi[oó]n|entrar|acceder|anmelden|einloggen|se connecter|connexion|accedi|masuk)\b/i;
export const SIGNUP_WORDS = /\b(?:sign ?up|signup|register|create (?:an |your )?account|get started|join(?: now)?|registr(?:ar(?:se)?|ieren|ati|asi)|crear (?:una )?cuenta|cadastr\w*|daftar|inscri\w*)\b/i;
// The usual paths: the commonest, then the rest after the home page and
// the pages a visitor was stopped at
const SIGNIN_PATHS = ["/login", "/signin", "/sign-in", "/auth"], MORE_PATHS = ["/auth/login", "/auth/signin", "/auth/sign-in", "/account/login", "/account/sign-in", "/user/login"];
const SIGNUP_PATHS = ["/signup", "/sign-up", "/register", "/auth/signup", "/auth/sign-up", "/auth/register", "/account/register", "/account/signup", "/join"];
// Paths tried at most, so an app with no form is given up on in time
const MAX_PATHS = 14;
const pathOf = (l) => { try { return new URL(l, "http://x").pathname; } catch { return l; } };

// Where the sign-in form may be, best first: the pages a visitor was sent
// to, the routes whose name says sign in, links the home page has that say
// so (more), the commonest paths, the home page itself and two pages a
// visitor was stopped at (either may show the form in place), then the
// rest of the usual paths
export function signinPaths(garden, read, more = []) {
  const pictures = [...(garden.pictures?.values() ?? [])].filter((p) => p.role === "guest");
  const landed = pictures.filter((p) => p.landed).map((p) => pathOf(p.landed));
  const routes = read.scan.routes.map((r) => r.path).filter((p) => typeof p === "string" && /log-?in|sign-?in|auth|account|session/i.test(p) && !/[:[*]/.test(p) && !/callback|confirm|reset|forgot|sign-?up|register|verify|logout|sign-?out|consent/i.test(p));
  const stopped = pictures.filter((p) => p.status === "gate" || p.status === "redirected").map((p) => p.path).filter((p) => typeof p === "string" && !p.includes(":"));
  return [...new Set([...landed, ...routes, ...more, ...SIGNIN_PATHS, "/", ...stopped.slice(0, 2), ...MORE_PATHS])].slice(0, MAX_PATHS);
}
// Where a sign-up form may be
export function signupPaths(read, more = []) {
  const routes = read.scan.routes.map((r) => r.path).filter((p) => typeof p === "string" && /sign-?up|register|join|create-account/i.test(p) && !/[:[*]/.test(p));
  return [...new Set([...routes, ...more, ...SIGNUP_PATHS])].slice(0, MAX_PATHS);
}

// The paths of the home page's links (and its buttons' own links) whose
// words say sign in, or sign up with up
export async function linksOnHome(page, url, { up = false, base = "" } = {}) {
  await page.goto(pageHref("/", url, base), { waitUntil: "domcontentloaded", timeout: 30000 }).catch(() => {});
  await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {});
  const origin = new URL(url).origin, words = up ? SIGNUP_WORDS : SIGNIN_WORDS;
  const links = await page.$$eval("a[href]", (as) => as.map((a) => ({ href: a.href, text: `${a.textContent ?? ""} ${a.getAttribute("aria-label") ?? ""}`.trim() }))).catch(() => []);
  return [...new Set(links.filter((l) => { try { return new URL(l.href).origin === origin && words.test(l.text); } catch { return false; } }).map((l) => appPath(l.href, base)))].slice(0, 4);
}

// Whether a browser's state (Playwright's storageState, IndexedDB with it)
// holds a session of the library kind
export function holds(kind, state) {
  const cookies = state?.cookies ?? [], origins = state?.origins ?? [];
  const storage = origins.flatMap((o) => o.localStorage ?? []);
  if (kind === "supabase") return cookies.some((c) => /^sb-.+-auth-token(?:\.\d+)?$/.test(c.name) && c.value) || storage.some((e) => /^sb-.+-auth-token$/.test(e.name) || (/"access_token"\s*:/.test(e.value) && /"refresh_token"\s*:/.test(e.value)));
  if (kind === "firebase") return storage.some((e) => /^firebase:authUser:/.test(e.name)) || origins.some((o) => (o.indexedDB ?? []).some((d) => /firebase/i.test(d.name) && (d.stores ?? []).some((s) => (s.records ?? []).some((r) => /stsTokenManager/.test(JSON.stringify(r.value ?? r.valueEncoded ?? ""))))));
  if (kind === "authjs") return cookies.some((c) => /(?:^|[.-])(?:authjs|next-auth)\.session-token(?:\.\d+)?$/.test(c.name) && c.value);
  if (kind === "better-auth") return cookies.some((c) => /(?:^|[._-])session_token$/.test(c.name) && c.value);
  return false;
}
// held(context) for a library: whether the person's context holds its session
export const heldFor = (kind) => async (context) => holds(kind, await context.storageState({ indexedDB: kind === "firebase" }).catch(() => null));
const SUPABASE_HELD = heldFor("supabase");

const visible = async (locator) => (await locator.count()) > 0;
// Waits for any of a page's locators to show, or false
const shows = (locator, ms) => locator.first().waitFor({ state: "visible", timeout: ms }).then(() => true, () => false);
// A button, a tab or a link on the page whose words match, clicked: the
// form behind it. Links to another site are left alone
async function press(page, words) {
  const origin = new URL(page.url()).origin;
  const all = page.locator("button:visible, [role=tab]:visible, [role=button]:visible, a:visible");
  for (let i = 0, n = Math.min(await all.count(), 60); i < n; i++) {
    const el = all.nth(i);
    const text = `${await el.textContent().catch(() => "")} ${await el.getAttribute("aria-label").catch(() => "") ?? ""}`.trim();
    if (!text || text.length > 40 || !words.test(text)) continue;
    const href = await el.getAttribute("href").catch(() => null);
    if (href) { try { if (new URL(href, page.url()).origin !== origin) continue; } catch { continue; } }
    await el.click({ timeout: 5000 }).catch(() => {});
    return true;
  }
  return false;
}
const EMAIL = "input[type=email]:visible, input[name*=email i]:visible, input[id*=email i]:visible, input[autocomplete=email]:visible, input[autocomplete=username]:visible, input[placeholder*=mail i]:visible, input[name*=user i]:visible, input[type=text]:visible";
// The form's own submit button, where Enter did nothing
async function submit(page, field, words) {
  const form = field.locator("xpath=ancestor::form[1]");
  const inForm = (await visible(form)) ? form.locator("button[type=submit]:visible, input[type=submit]:visible, button:not([type]):visible") : null;
  if (inForm && await visible(inForm)) { await inForm.last().click({ timeout: 5000 }).catch(() => {}); return; }
  const buttons = page.locator("button:visible");
  for (let i = 0, n = Math.min(await buttons.count(), 30); i < n; i++) if (words.test(await buttons.nth(i).textContent().catch(() => "") ?? "")) { await buttons.nth(i).click({ timeout: 5000 }).catch(() => {}); return; }
}
// Until held, a few seconds at most
async function until(held, context, ms) {
  for (let end = Date.now() + ms; Date.now() < end; await delay(500)) if (await held(context)) return true;
  return held(context);
}
const go = (page, url, path, base = "") => page.goto(pageHref(path, url, base), { waitUntil: "domcontentloaded", timeout: 30000 }).catch(() => {});

// Types into the app's own sign-in form, as a person would. Returns the
// path it signed in at, or null. go: false types into the page as it is
// (the sign-in window's). first: how long the first page may take to show
// its form (a dev server compiling it)
export async function typeIn(page, url, paths, { email, password }, { go: open = true, held = SUPABASE_HELD, first = 20000, base = "" } = {}) {
  let n = 0;
  for (const path of open ? paths : [null]) {
    if (open) await go(page, url, path, base);
    const field = page.locator("input[type=password]:visible");
    if (!await shows(field, n++ === 0 ? first : 8000)) {
      // A form behind a button or a tab that says sign in
      if (!await press(page, SIGNIN_WORDS) || !await shows(field, 6000)) { if (!open) return null; continue; }
    }
    const user = page.locator(EMAIL).first();
    if (!await visible(user)) continue;
    await user.fill(email).catch(() => {});
    await field.first().fill(password).catch(() => {});
    await field.first().press("Enter").catch(() => {});
    if (await until(held, page.context(), 4000)) return path ?? appPath(page.url(), base);
    await submit(page, field.first(), SIGNIN_WORDS);
    if (await until(held, page.context(), 12000)) return path ?? appPath(page.url(), base);
    return null;
  }
  return null;
}

// The app's own sign-up form, filled as a person would: an email, the same
// password in every password field, a name where it asks for one, and a
// box to tick where one must be. Returns the path it signed up at, or null.
// Whether that also signed the person in is held's to say
export async function typeUp(page, url, paths, { email, password, name = "Corpus Member" }, { held = SUPABASE_HELD, base = "" } = {}) {
  for (const path of paths) {
    await go(page, url, path, base);
    const field = page.locator("input[type=password]:visible");
    if (!await shows(field, 8000) && (!await press(page, SIGNUP_WORDS) || !await shows(field, 6000))) continue;
    // A page with a sign-in and a sign-up side, on its sign-in side
    if ((await field.count()) < 2 && !SIGNUP_WORDS.test(await page.locator("h1, h2, [role=tab][aria-selected=true], button[type=submit]").allTextContents().then((t) => t.join(" ")).catch(() => ""))) await press(page, SIGNUP_WORDS);
    const user = page.locator(EMAIL).first();
    if (!await visible(user)) continue;
    const texts = page.locator("input:visible:not([type]), input[type=text]:visible");
    for (let i = 0, n = Math.min(await texts.count(), 8); i < n; i++) {
      const el = texts.nth(i), said = `${await el.getAttribute("name") ?? ""} ${await el.getAttribute("id") ?? ""} ${await el.getAttribute("placeholder") ?? ""} ${await el.getAttribute("autocomplete") ?? ""}`;
      if (/mail/i.test(said) || await el.inputValue().catch(() => "")) continue;
      if (/user ?name|handle|login/i.test(said)) await el.fill("corpus-member").catch(() => {});
      else if (/name/i.test(said)) await el.fill(name).catch(() => {});
    }
    await page.locator(EMAIL).first().fill(email).catch(() => {});
    for (let i = 0, n = await field.count(); i < n; i++) await field.nth(i).fill(password).catch(() => {});
    const boxes = page.locator("input[type=checkbox][required]:visible");
    for (let i = 0, n = await boxes.count(); i < n; i++) await boxes.nth(i).check({ timeout: 3000 }).catch(() => {});
    const before = page.url();
    await field.last().press("Enter").catch(() => {});
    if (await until(held, page.context(), 4000)) return path;
    if (page.url() === before) await submit(page, field.last(), SIGNUP_WORDS);
    await until(held, page.context(), 10000);
    return path;
  }
  return null;
}

// A sign-in by mail: the email typed into a form that asks for it alone,
// the link in the mailbox opened in the same page (or the code it sends
// typed in). origins: where the link may lead (the app's, its sign-in
// service's). Returns the path it signed in at, or null
export async function typeMagic(page, url, paths, { email }, { held = SUPABASE_HELD, mailbox, origins = [], base = "" } = {}) {
  for (const path of paths) {
    await go(page, url, path, base);
    const user = page.locator("input[type=email]:visible, input[name*=email i]:visible, input[autocomplete=email]:visible, input[placeholder*=mail i]:visible");
    if (!await shows(user, 8000) && (!await press(page, SIGNIN_WORDS) || !await shows(user, 6000))) continue;
    if (await visible(page.locator("input[type=password]:visible"))) continue;
    const since = Date.now();
    await user.first().fill(email).catch(() => {});
    await user.first().press("Enter").catch(() => {});
    let message = await mailbox.wait(email, { since, ms: 6000 });
    if (!message) { await submit(page, user.first(), /send|continue|sign ?in|log ?in|magic|link|code|email/i); message = await mailbox.wait(email, { since, ms: 20000 }); }
    if (!message) return null;
    const link = mailbox.linkFor(message, { origins });
    if (link) await page.goto(link, { waitUntil: "domcontentloaded", timeout: 30000 }).catch(() => {});
    else {
      const code = /\b(\d{6})\b/.exec(message.text)?.[1];
      const box = page.locator("input[autocomplete=one-time-code]:visible, input[name*=code i]:visible, input[name*=otp i]:visible, input[inputmode=numeric]:visible");
      if (!code || !await shows(box, 8000)) return null;
      await box.first().fill(code).catch(() => {});
      await box.first().press("Enter").catch(() => {});
    }
    return await until(held, page.context(), 15000) ? path : null;
  }
  return null;
}

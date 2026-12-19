// Tier 2's person at the app's own sign-in, in a browser, on small apps of
// the test's own: a form at a path only the home page's link names, behind
// a button, sent by its button where Enter does nothing; an account made
// through the sign-up form first; a sign-in by a link from the mailbox; and
// an app that signs in through another provider alone, said as such.
// Spec: docs/specs/2026-12-18-sign-in-that-holds-design.md, F5
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import { launchBrowser } from "../src/browser.mjs";
import { heldBy } from "./corpus/controls.mjs";
import { heldFor, linksOnHome, signinPaths, typeIn, typeMagic, typeUp } from "./corpus/forms.mjs";
import { mailbox } from "./corpus/mailbox.mjs";
import { signInAs } from "./corpus/signin.mjs";

const page = (body) => `<!doctype html><html><head><title>App</title></head><body>${body}</body></html>`;
const PERSON = { email: "member@corpus.test", password: "corpus-made-up-password-1" };

// The app: its pages, and an API that keeps accounts and sends links
async function app(box) {
  const accounts = new Map(), links = new Map();
  const server = createServer((req, res) => {
    let text = "";
    req.on("data", (c) => (text += c));
    req.on("end", () => {
      const url = new URL(req.url, "http://app"), body = text ? JSON.parse(text) : {};
      const html = (b) => { res.writeHead(200, { "content-type": "text/html" }); res.end(page(b)); };
      const json = (status, v, headers = {}) => { res.writeHead(status, { "content-type": "application/json", ...headers }); res.end(JSON.stringify(v)); };
      if (url.pathname === "/") return html(`<h1>Home</h1><a href="/enter">Log in</a> <a href="/join">Get started</a> <a href="https://elsewhere.test/login">Sign in elsewhere</a>`);
      // A form behind a button, its inputs in no form: Enter does nothing,
      // its own button signs in
      if (url.pathname === "/enter") return html(`<button id="show">Sign in with email</button><div id="f" hidden><input type="email" id="e"><input type="password" id="p"><button id="go">Log in</button></div><script>
        show.onclick = () => { f.hidden = false; show.remove(); };
        go.onclick = () => { if (e.value === ${JSON.stringify(PERSON.email)} && p.value === ${JSON.stringify(PERSON.password)}) localStorage.setItem("sb-app-auth-token", JSON.stringify({ access_token: "a", refresh_token: "r" })); };
      </script>`);
      // Sign up first, then sign in: an account the app's server keeps
      if (url.pathname === "/join") return html(`<h1>Create an account</h1><form id="f"><input name="fullName" placeholder="Your name"><input type="email" name="email"><input type="password" name="password"><input type="password" name="confirm"><label><input type="checkbox" required> I agree</label><button type="submit">Sign up</button></form><script>
        f.onsubmit = async (ev) => { ev.preventDefault(); const d = Object.fromEntries(new FormData(f)); if (d.password !== d.confirm || !d.fullName) return; await fetch("/api/sign-up", { method: "POST", body: JSON.stringify(d) }); location.href = "/signin"; };
      </script>`);
      if (url.pathname === "/signin") return html(`<form id="f"><input type="email" name="email"><input type="password" name="password"><button>Sign in</button></form><script>
        f.onsubmit = async (ev) => { ev.preventDefault(); await fetch("/api/sign-in", { method: "POST", body: JSON.stringify(Object.fromEntries(new FormData(f))) }); };
      </script>`);
      if (url.pathname === "/api/sign-up") { accounts.set(body.email, body); return json(200, { ok: true }); }
      if (url.pathname === "/api/sign-in") return accounts.get(body.email)?.password === body.password ? json(200, { ok: true }, { "set-cookie": "better-auth.session_token=s1; Path=/; HttpOnly" }) : json(401, { ok: false });
      // By mail: the email alone, a link back that sets the session
      if (url.pathname === "/magic") return html(`<form id="f"><input type="email" name="email" placeholder="you@example.com"><button>Send me a link</button></form><p id="said"></p><script>
        f.onsubmit = async (ev) => { ev.preventDefault(); await fetch("/api/link", { method: "POST", body: JSON.stringify(Object.fromEntries(new FormData(f))) }); said.textContent = "Check your email"; };
      </script>`);
      if (url.pathname === "/api/link") { const token = `t${links.size + 1}`; links.set(token, body.email); box.deliver(body.email, { subject: "Sign in", text: `<a href="http://${req.headers.host}/api/auth/callback/email?token=${token}">Sign in</a> <img src="http://${req.headers.host}/logo.png">` }); return json(200, { ok: true }); }
      if (url.pathname === "/api/auth/callback/email") { const ok = links.delete(url.searchParams.get("token")); res.writeHead(302, { location: "/", ...(ok ? { "set-cookie": "authjs.session-token=s2; Path=/; HttpOnly" } : {}) }); return res.end(); }
      // Firebase's way: the user in its own IndexedDB, a field undefined
      if (url.pathname === "/firebase") return html(`<h1 id="h">…</h1><script>
        const o = indexedDB.open("firebaseLocalStorageDb", 1);
        o.onupgradeneeded = () => o.result.createObjectStore("firebaseLocalStorage", { keyPath: "fbase_key" });
        o.onsuccess = () => { const tx = o.result.transaction("firebaseLocalStorage", "readwrite"); tx.objectStore("firebaseLocalStorage").put({ fbase_key: "firebase:authUser:k:[DEFAULT]", value: { uid: "u1", displayName: undefined, stsTokenManager: { accessToken: "a.b.c", refreshToken: "r", expirationTime: Date.now() + 180000 } } }); tx.oncomplete = () => { o.result.close(); h.textContent = "Hello"; }; };
      </script>`);
      res.writeHead(404, { "content-type": "text/html" });
      res.end(page("<h1>Not found</h1>"));
    });
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  return { url: `http://127.0.0.1:${server.address().port}`, accounts, close: () => { server.closeAllConnections?.(); server.close(); } };
}

test("the person finds the app's own form and signs in as a person would", async (t) => {
  const box = await mailbox(), served = await app(box), browser = await launchBrowser();
  t.after(async () => { await browser.close(); served.close(); box.close(); });
  const fresh = async () => (await browser.newContext()).newPage();
  const read = { scan: { routes: [{ path: "/" }, { path: "/notes" }] } };

  await t.test("a path only the home page's link names, its form behind a button, its own button pressed where Enter does nothing", async () => {
    const p = await fresh();
    const more = await linksOnHome(p, served.url);
    assert.deepEqual(more, ["/enter", "/join"], "the links on this origin that say log in or get started, not another site's");
    const paths = signinPaths({ pictures: new Map() }, read, more);
    assert.equal(paths[0], "/enter");
    assert.equal(await typeIn(p, served.url, paths, PERSON, { held: heldFor("supabase"), first: 5000 }), "/enter");
  });

  await t.test("an account made through the sign-up form first, then signed in with it", async () => {
    const p = await fresh(), held = heldFor("better-auth");
    assert.equal(await typeIn(p, served.url, ["/signin"], PERSON, { held, first: 5000 }), null, "no account yet");
    assert.equal(await typeUp(p, served.url, ["/signup", "/join"], { ...PERSON, name: "Corpus Member" }, { held }), "/join");
    assert.equal(served.accounts.get(PERSON.email)?.fullName, "Corpus Member", "every field it asks for");
    assert.equal(await typeIn(p, served.url, ["/signin"], PERSON, { held, first: 5000 }), "/signin");
  });

  await t.test("by a link from the mailbox, opened in the person's own page", async () => {
    const p = await fresh();
    assert.equal(await typeMagic(p, served.url, ["/enter", "/magic"], PERSON, { held: heldFor("authjs"), mailbox: box, origins: [served.url] }), "/magic");
    assert.ok((await p.context().cookies()).some((c) => c.name === "authjs.session-token"));
  });

  await t.test("a session kept in IndexedDB, handed over as the garden's page reads it", async () => {
    const p = await fresh();
    await p.goto(`${served.url}/firebase`);
    await p.waitForFunction(() => document.getElementById("h").textContent === "Hello");
    assert.equal(await heldFor("firebase")(p.context()), true);
    const held = await heldBy(p.context(), served.url);
    assert.deepEqual(held.indexedDB.map((d) => d.name), ["firebaseLocalStorageDb"]);
    assert.equal(held.indexedDB[0].stores[0].records[0].value.value.stsTokenManager.accessToken, "a.b.c", "its plain value, as the page reads it");
    assert.deepEqual((await heldBy(await (await browser.newContext()).newPage().then((x) => x.context()), served.url)).indexedDB, [], "a browser with none hands over none");
  });

  await t.test("by signInAs, which picks the way the app has, and says why where it can't", async () => {
    const stand = (kinds, more = {}) => ({ kind: "authjs", kinds: { password: false, mail: false, providers: [], providerOnly: false, ...kinds }, held: heldFor("authjs"), mailbox: box, url: null, ...more });
    const garden = { pictures: new Map() };
    const magic = await signInAs(await fresh(), served.url, stand({ mail: true }), { email: "admin@corpus.test" }, { garden, read, paths: ["/magic"] });
    assert.deepEqual(magic, { at: "/magic", by: "a link by mail" });
    const github = await signInAs(await fresh(), served.url, stand({ providers: ["github"], providerOnly: true }), PERSON, { garden, read });
    assert.equal(github.reason, "no-form");
    assert.match(github.why, /^provider only: it signs in through github alone/);
    const none = await signInAs(await fresh(), served.url, stand({ password: true }, { kind: "authjs", held: heldFor("authjs") }), PERSON, { garden, read, paths: ["/nowhere"] });
    assert.equal(none.reason, "no-form");
  });
});

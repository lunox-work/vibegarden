// Tier 2 of the corpus beyond Supabase: how an app lets a person sign in,
// read from its code; the mailbox a magic link goes to; Supabase's sign-in
// by mail; Firebase's emulator behind a server that keeps what it heard;
// whether a browser holds each library's session; and where to look for a
// form. The forms themselves, in a browser: corpus-forms.test.mjs.
// Spec: docs/specs/2026-12-18-sign-in-that-holds-design.md, F5
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { connect } from "node:net";
import { createServer } from "node:http";
import { test } from "node:test";
import { firebaseEnv, firebaseStandIn, firebaseWrite, FIREBASE_PROJECT } from "./corpus/backends/firebase.mjs";
import { providerOnlyWhy, signinKinds } from "./corpus/backends/kinds.mjs";
import { supabaseStandIn } from "./corpus/backends/supabase.mjs";
import { holds, signinPaths, signupPaths } from "./corpus/forms.mjs";
import { linkFor, linksIn, MAIL_FETCH, mailbox, mailEnv, mailText } from "./corpus/mailbox.mjs";

test("how an app lets a person sign in, from its code: a password, a link by mail, or another provider alone", () => {
  assert.deepEqual(signinKinds(["await supabase.auth.signInWithPassword({ email, password })", "supabase.auth.signInWithOAuth({ provider: 'google' })"]), { password: true, mail: false, providers: ["google"], providerOnly: false, sends: false });
  assert.equal(signinKinds(["signInWithEmailAndPassword(auth, email, password)"]).password, true);
  assert.equal(signinKinds(['import Credentials from "next-auth/providers/credentials"', "providers: [Credentials({ authorize })]"]).password, true);
  assert.equal(signinKinds(["betterAuth({ emailAndPassword: { enabled: true, requireEmailVerification: false } })"]).password, true);
  assert.equal(signinKinds(["betterAuth({ emailAndPassword: { enabled: false } })"]).password, false);
  const magic = signinKinds(['import Resend from "next-auth/providers/resend"', "providers: [Resend({ from })]"]);
  assert.deepEqual([magic.password, magic.mail, magic.sends, magic.providerOnly], [false, true, true, false]);
  assert.equal(signinKinds(["await supabase.auth.signInWithOtp({ email })"]).mail, true);
  assert.equal(signinKinds(["plugins: [magicLink({ sendMagicLink })]", 'import { Resend } from "resend"']).sends, true);
  // Another provider alone: nothing a made-up person can type into
  const github = signinKinds(['import GitHub from "next-auth/providers/github"', "providers: [GitHub]"]);
  assert.deepEqual([github.providerOnly, github.providers], [true, ["github"]]);
  assert.equal(signinKinds(["socialProviders: { google: { clientId } }", "authClient.signIn.social({ provider: 'google' })"]).providerOnly, true);
  assert.equal(signinKinds(["signInWithPopup(auth, new GoogleAuthProvider())"]).providerOnly, true);
  assert.match(providerOnlyWhy(github), /^provider only: it signs in through github alone/);
  // No sign-in read at all is not "provider only"
  assert.equal(signinKinds(["export default function Page() {}"]).providerOnly, false);
});

const smtpSay = (port, lines) => new Promise((done, fail) => {
  const socket = connect(port, "127.0.0.1"), heard = [];
  let buffer = "", next = 0;
  socket.setEncoding("utf8");
  socket.on("data", (c) => {
    buffer += c;
    // Each answer ends with a line whose code has a space after it
    while (/^\d{3} .*\r\n/m.test(buffer)) {
      const at = buffer.search(/^\d{3} .*\r\n/m), end = buffer.indexOf("\r\n", at) + 2;
      heard.push(buffer.slice(0, end).trim());
      buffer = buffer.slice(end);
      if (next < lines.length) socket.write(`${lines[next++]}\r\n`);
      else { socket.end(); done(heard); }
    }
  });
  socket.on("error", fail);
});

test("the mailbox: SMTP as a mail library speaks it, Resend's API, and the link a person would press", async (t) => {
  const box = await mailbox();
  t.after(() => box.close());
  const body = ["From: App <no-reply@app.test>", "To: member@corpus.test", "Subject: Sign in", "Content-Type: text/html; charset=utf-8", "Content-Transfer-Encoding: quoted-printable", "", `<a href=3D"http://127.0.0.1:5999/api/auth/callback/email?token=3Dabc&amp;email=3Dm=`, `ember%40corpus.test">Sign in</a> <img src=3D"http://127.0.0.1:5999/logo.png"> <a href=3D"https://elsewhere.test/unsubscribe">x</a>`, "."];
  const heard = await smtpSay(box.smtp, ["EHLO app", "AUTH LOGIN", "Y29ycHVz", "Y29ycHVz", "MAIL FROM:<no-reply@app.test>", "RCPT TO:<Member@Corpus.test>", "DATA", body.join("\r\n"), "QUIT"]);
  assert.match(heard[0], /^220 /);
  assert.ok(heard.some((h) => /^235 /.test(h)), "any sign-in is taken");
  assert.ok(heard.some((h) => /^354 /.test(h)) && heard.some((h) => /^250 2\.0\.0/.test(h)), "the message is kept");
  const m = await box.wait("member@corpus.test", { ms: 2000 });
  assert.equal(m.subject, "Sign in");
  assert.equal(linkFor(m, { origins: ["http://127.0.0.1:5999"] }), "http://127.0.0.1:5999/api/auth/callback/email?token=abc&email=member%40corpus.test");
  // Resend's API: its SDK, or a fetch, sends here
  const sent = await fetch(`${box.url}/emails`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ from: "a@b.test", to: ["admin@corpus.test"], subject: "Your link", html: '<a href="http://127.0.0.1:5999/verify?token=x">Go</a>' }) });
  assert.equal(sent.status, 200);
  assert.ok((await sent.json()).id);
  assert.equal(linkFor(await box.wait("admin@corpus.test", { ms: 1000 })), "http://127.0.0.1:5999/verify?token=x");
  assert.equal(await box.wait("nobody@corpus.test", { ms: 300 }), null);
  // A stand-in's own message
  box.deliver("x@corpus.test", { subject: "Magic", text: "Follow http://127.0.0.1:1/auth/v1/verify?token=t&type=magiclink" });
  assert.match(linkFor(await box.wait("x@corpus.test", { ms: 500 })), /verify\?token=t/);
});

test("the mailbox's words: decoded as a mail program would, and the app's mail settings pointed at it", () => {
  assert.equal(mailText("a=3Db=\r\nc quoted-printable"), "a=bc quoted-printable");
  assert.deepEqual(linksIn(`Content-Transfer-Encoding: base64\r\n\r\n${Buffer.from("go to https://x.test/a?b=1.").toString("base64")}\r\n`), ["https://x.test/a?b=1"]);
  const env = mailEnv(["EMAIL_SERVER", "SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASSWORD", "EMAIL_FROM", "SMTP_SECURE", "DATABASE_URL"], { smtp: 2525, url: "http://127.0.0.1:9" });
  assert.deepEqual(env, { RESEND_BASE_URL: "http://127.0.0.1:9", VIBEGARDEN_CORPUS_MAILBOX: "http://127.0.0.1:9", EMAIL_SERVER: "smtp://corpus:corpus@127.0.0.1:2525", SMTP_HOST: "127.0.0.1", SMTP_PORT: "2525", SMTP_USER: "corpus", SMTP_PASSWORD: "corpus", SMTP_SECURE: "false" });
});

test("a plain fetch to Resend from the app's server goes to the mailbox, and nothing else changes", async (t) => {
  const box = await mailbox();
  t.after(() => box.close());
  const code = `const r = await fetch("https://api.resend.com/emails", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ to: "member@corpus.test", subject: "Link", text: "http://127.0.0.1:1/x?token=1" }) }); console.log(r.status, globalThis.fetch.corpusMail === true);`;
  const out = await new Promise((done) => { const child = spawn(process.execPath, [MAIL_FETCH, "--input-type=module", "-e", code], { env: { ...process.env, VIBEGARDEN_CORPUS_MAILBOX: box.url } }); let said = ""; child.stdout.on("data", (c) => (said += c)); child.on("close", () => done(said.trim())); });
  assert.equal(out, "200 true");
  assert.equal((await box.wait("member@corpus.test", { ms: 1000 }))?.subject, "Link");
});

test("Supabase's sign-in by mail: a link to the mailbox, verified on to the app with a session, or a code its client trades (PKCE)", async (t) => {
  const box = await mailbox();
  const sb = await supabaseStandIn({ people: [{ email: "member@corpus.test", password: "x", role: null }], mail: (to, m) => box.deliver(to, m) });
  t.after(() => { sb.close(); box.close(); });
  sb.siteUrl = "http://127.0.0.1:5999";
  const post = (path, body) => fetch(`${sb.url}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  // Implicit: the session in the fragment
  assert.equal((await post("/auth/v1/otp?redirect_to=http%3A%2F%2F127.0.0.1%3A5999%2Fdashboard", { email: "member@corpus.test", create_user: true })).status, 200);
  const link = linkFor(await box.wait("member@corpus.test", { ms: 1000 }), { origins: [new URL(sb.url).origin] });
  assert.match(link, /\/auth\/v1\/verify\?token=\w+&type=magiclink&redirect_to=/);
  const opened = await fetch(link, { redirect: "manual" });
  assert.equal(opened.status, 303);
  const to = new URL(opened.headers.get("location"));
  assert.equal(`${to.origin}${to.pathname}`, "http://127.0.0.1:5999/dashboard");
  const fragment = new URLSearchParams(to.hash.slice(1));
  assert.ok(fragment.get("access_token") && fragment.get("refresh_token"));
  assert.equal((await fetch(link, { redirect: "manual" })).headers.get("location").includes("otp_expired"), true, "a link opens once");
  // PKCE: a code back, traded with the verifier
  const verifier = "corpus-verifier-0123456789-0123456789-0123456789";
  const since = Date.now();
  await post("/auth/v1/otp", { email: "new@corpus.test", code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "s256" });
  const second = await fetch(linkFor(await box.wait("new@corpus.test", { since, ms: 1000 })), { redirect: "manual" });
  const code = new URL(second.headers.get("location")).searchParams.get("code");
  assert.ok(code, "to the site's address with a code");
  assert.equal((await post("/auth/v1/token?grant_type=pkce", { auth_code: code, code_verifier: "wrong" })).status, 400);
  const traded = await post("/auth/v1/token?grant_type=pkce", { auth_code: code, code_verifier: verifier });
  assert.equal(traded.status, 200);
  assert.equal((await traded.json()).user.email, "new@corpus.test");
  // The six-digit code, typed in
  const third = Date.now();
  await post("/auth/v1/otp", { email: "member@corpus.test" });
  const six = /code: (\d{6})/.exec((await box.wait("member@corpus.test", { since: third, ms: 1000 })).text)[1];
  assert.equal((await post("/auth/v1/verify", { email: "member@corpus.test", token: six, type: "email" })).status, 200);
  assert.equal((await post("/auth/v1/otp", { email: "nobody@corpus.test", create_user: false })).status, 422);
});

// The emulator's answers as it gives them, on a server of the test's own
async function fakeEmulator() {
  const heard = [];
  const server = createServer((req, res) => {
    let text = "";
    req.on("data", (c) => (text += c));
    req.on("end", () => {
      heard.push({ method: req.method, url: req.url, auth: req.headers.authorization ?? null, text });
      res.writeHead(200, { "content-type": "application/json", "access-control-allow-origin": req.headers.origin ?? "*" });
      if (/accounts:signUp/.test(req.url)) res.end(JSON.stringify({ localId: `id-${heard.length}`, idToken: "x.y.z", refreshToken: "r", expiresIn: "3600" }));
      else if (/securetoken/.test(req.url)) res.end(JSON.stringify({ id_token: "x.y.z", refresh_token: "r2", expires_in: "3600" }));
      else if (/signInWithPassword/.test(req.url)) res.end(JSON.stringify({ idToken: "x.y.z", refreshToken: "r", expiresIn: "3600", registered: true }));
      else res.end("{}");
    });
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  return { url: `http://127.0.0.1:${server.address().port}`, heard, close: () => server.close() };
}

test("Firebase: the made-up people made in the emulator, its sign-in hosts answered here, a session made to seem shorter, and what it heard", async (t) => {
  const emulator = await fakeEmulator();
  const fb = await firebaseStandIn({ emulator, people: [{ email: "member@corpus.test", password: "pw", role: null }, { email: "admin@corpus.test", password: "pw", role: "admin" }] });
  t.after(() => { fb.close(); emulator.close(); });
  assert.equal(emulator.heard.filter((h) => /accounts:signUp/.test(h.url)).length, 2);
  const claims = emulator.heard.find((h) => /accounts:update/.test(h.url));
  assert.equal(claims.auth, "Bearer owner");
  assert.deepEqual(JSON.parse(JSON.parse(claims.text).customAttributes), { role: "admin", admin: true });
  // Routed by host, the path kept
  assert.equal(fb.route(new URL("https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=k")), `${fb.url}/identitytoolkit.googleapis.com`);
  assert.equal(fb.route(new URL("https://securetoken.googleapis.com/v1/token")), `${fb.url}/securetoken.googleapis.com`);
  assert.equal(fb.route(new URL("https://firestore.googleapis.com/v1/x")), null);
  const signIn = () => fetch(`${fb.url}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=k`, { method: "POST", headers: { "content-type": "application/json", "x-corpus-person": "1", "user-agent": "Mozilla/5.0" }, body: "{}" }).then((r) => r.json());
  assert.equal((await signIn()).expiresIn, "3600");
  fb.ttl = 180;
  assert.equal((await signIn()).expiresIn, "180", "the client counts its token's end by expiresIn");
  const renew = await fetch(`${fb.url}/securetoken.googleapis.com/v1/token?key=k`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", "user-agent": "Mozilla/5.0" }, body: "grant_type=refresh_token&refresh_token=r" }).then((r) => r.json());
  assert.equal(renew.expires_in, "180");
  assert.equal(emulator.heard.at(-1).url, "/securetoken.googleapis.com/v1/token?key=k", "the emulator is asked at the same path");
  assert.equal(fb.gardenRefreshes("browser"), 1, "a renewal not from the person");
  assert.equal(fb.heard.filter((h) => h.person).length, 2);
  // Which of what it heard is a write
  assert.equal(firebaseWrite({ method: "POST", path: "/identitytoolkit.googleapis.com/v1/accounts:lookup" }), false);
  assert.equal(firebaseWrite({ method: "POST", path: "/securetoken.googleapis.com/v1/token" }), false);
  assert.equal(firebaseWrite({ method: "POST", path: "/identitytoolkit.googleapis.com/v1/accounts:update" }), true);
  assert.equal(firebaseWrite({ method: "POST", path: "/identitytoolkit.googleapis.com/v1/accounts:signUp" }), true, "an account made from the garden's browser is a write");
  // The app's project, the emulator's; its server's firebase-admin pointed there
  assert.deepEqual(firebaseEnv(["NEXT_PUBLIC_FIREBASE_PROJECT_ID", "VITE_FIREBASE_API_KEY", "VITE_APP_ID", "OPENAI_API_KEY", "FIREBASE_PRIVATE_KEY"], "127.0.0.1:9099"), { FIREBASE_AUTH_EMULATOR_HOST: "127.0.0.1:9099", GCLOUD_PROJECT: FIREBASE_PROJECT, GOOGLE_CLOUD_PROJECT: FIREBASE_PROJECT, NEXT_PUBLIC_FIREBASE_PROJECT_ID: FIREBASE_PROJECT, VITE_FIREBASE_API_KEY: "corpus-api-key", VITE_APP_ID: "1:1:web:corpus" }, "a made-up web config, and no other service's key");
});

test("whether a browser holds each library's session", () => {
  const ls = (name, value) => ({ cookies: [], origins: [{ origin: "http://127.0.0.1:1", localStorage: [{ name, value }] }] });
  const cookie = (name) => ({ cookies: [{ name, value: "v", httpOnly: true }], origins: [] });
  assert.equal(holds("supabase", ls("sb-abc-auth-token", "{}")), true);
  assert.equal(holds("supabase", ls("sb-abc-auth-token-code-verifier", "x")), false, "a PKCE verifier is no session");
  assert.equal(holds("supabase", ls("my-app-auth", '{"access_token":"a","refresh_token":"r"}')), true, "a storage key of the app's own");
  assert.equal(holds("supabase", cookie("sb-abc-auth-token.0")), true);
  const fbState = { cookies: [], origins: [{ origin: "http://127.0.0.1:1", localStorage: [], indexedDB: [{ name: "firebaseLocalStorageDb", version: 1, stores: [{ name: "firebaseLocalStorage", autoIncrement: false, keyPath: "fbase_key", indexes: [], records: [{ value: { fbase_key: "firebase:authUser:k:[DEFAULT]", value: { uid: "u", stsTokenManager: { accessToken: "a" } } } }] }] }] }] };
  assert.equal(holds("firebase", fbState), true);
  assert.equal(holds("firebase", { cookies: [], origins: [{ origin: "x", localStorage: [], indexedDB: [{ name: "firebaseLocalStorageDb", version: 1, stores: [{ name: "firebaseLocalStorage", records: [] }] }] }] }), false);
  assert.equal(holds("authjs", cookie("authjs.session-token")), true);
  assert.equal(holds("authjs", cookie("__Secure-next-auth.session-token.0")), true);
  assert.equal(holds("authjs", cookie("authjs.csrf-token")), false);
  assert.equal(holds("better-auth", cookie("better-auth.session_token")), true);
  assert.equal(holds("better-auth", cookie("better-auth.session_data")), false);
  assert.equal(holds("clerk", cookie("__session")), false);
  // Playwright keeps a value with undefined in it encoded
  assert.equal(holds("firebase", { cookies: [], origins: [{ origin: "x", localStorage: [], indexedDB: [{ name: "firebaseLocalStorageDb", version: 1, stores: [{ name: "firebaseLocalStorage", records: [{ valueEncoded: { o: [{ k: "stsTokenManager", v: {} }] } }] }] }] }] }), true);
});

test("where to look for a form: where a visitor was sent, the routes that say sign in, the home page's links, the usual paths, then the pages a visitor was stopped at", () => {
  const garden = { pictures: new Map([["guest /dashboard", { role: "guest", path: "/dashboard", status: "redirected", landed: "/auth?next=%2Fdashboard" }], ["guest /notes", { role: "guest", path: "/notes", status: "gate" }], ["member /x", { role: "member", path: "/x", landed: "/nope" }]]) };
  const read = { scan: { routes: [{ path: "/auth" }, { path: "/account/sign-in" }, { path: "/auth/callback" }, { path: "/sign-up" }, { path: "/users/:id" }, { path: "/register" }] } };
  const paths = signinPaths(garden, read, ["/enter"]);
  assert.deepEqual(paths.slice(0, 4), ["/auth", "/account/sign-in", "/enter", "/login"]);
  assert.ok(paths.includes("/"), "a form on the home page");
  assert.ok(paths.includes("/dashboard") && paths.includes("/notes"), "a form in place of a page behind the check");
  assert.ok(!paths.includes("/auth/callback") && !paths.includes("/sign-up") && !paths.includes("/nope"));
  assert.ok(paths.length <= 14);
  assert.deepEqual(signupPaths(read).slice(0, 3), ["/sign-up", "/register", "/signup"]);
});

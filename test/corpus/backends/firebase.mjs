// Tier 2's Firebase: the Firebase Auth emulator (firebase-tools, from the
// corpus's own cache: fetch.mjs firebaseTools), with a small server in
// front of it. The app's code never calls connectAuthEmulator, so the
// corpus's browser answers Firebase's own sign-in hosts
// (identitytoolkit.googleapis.com, securetoken.googleapis.com) here, as a
// hosted Supabase project is answered by its stand-in, and the app's
// server, where it checks a token with firebase-admin, is pointed at the
// emulator by FIREBASE_AUTH_EMULATOR_HOST, the variable that library reads.
// The made-up people are created in the emulator, the corpus's own; the
// harness then signs in through the app's own form.
//
// The server in front keeps what it heard (as the Supabase stand-in does),
// and can make a session look shorter-lived than the emulator's hour: the
// client keeps when its token ends from expiresIn (expires_in on a
// renewal), so ttl rewrites that alone, and the copy the garden takes is
// due when the client would renew it.
//
//   const fb = await firebaseStandIn({ emulator: await startEmulator({ bin, home }), people })
//   fb.url, fb.route(url), fb.heard, fb.ttl = 180, fb.gardenRefreshes(), fb.close()
import { createServer } from "node:http";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { keptProcess } from "../../../src/kept-process.mjs";
import { freePort } from "../../../src/util.mjs";
import { fromOf } from "../open.mjs";

export const FIREBASE_HOSTS = /^(?:identitytoolkit|securetoken)\.googleapis\.com$/;
// The emulator's project: one named demo- never reaches Google
export const FIREBASE_PROJECT = "demo-corpus";
const KEY = "corpus-made-up-key";
// How long the emulator may take to say it is ready (a loaded machine has
// taken over a minute)
const READY_MS = 150000;

// The app's settings that name its Firebase project, the emulator's, and
// its server's firebase-admin pointed at the emulator. The rest of the web
// config is made up where the app reads it (a key, an app id): an app given
// none never starts its client, or crashes making it, and the emulator takes
// any. A setting is the config's when Firebase is in its name or it is the
// bare key with only a framework's prefix (VITE_API_KEY, not OPENAI_API_KEY)
const CONFIG = { API_KEY: "corpus-api-key", AUTH_DOMAIN: `${FIREBASE_PROJECT}.firebaseapp.com`, STORAGE_BUCKET: `${FIREBASE_PROJECT}.appspot.com`, MESSAGING_SENDER_ID: "1", SENDER_ID: "1", APP_ID: "1:1:web:corpus", PROJECT_ID: FIREBASE_PROJECT };
const CONFIG_NAME = new RegExp(`^(?:(?:VITE|NEXT_PUBLIC|REACT_APP|EXPO_PUBLIC|PUBLIC)_)?(?:\\w*FIREBASE\\w*?_)?(${Object.keys(CONFIG).join("|")})$`);
export function firebaseEnv(names, emulatorHost) {
  const env = { FIREBASE_AUTH_EMULATOR_HOST: emulatorHost, GCLOUD_PROJECT: FIREBASE_PROJECT, GOOGLE_CLOUD_PROJECT: FIREBASE_PROJECT };
  for (const name of names ?? []) {
    if (/FIREBASE\w*PROJECT_?ID$|^(?:\w+_)?PROJECT_ID$/.test(name)) { env[name] = FIREBASE_PROJECT; continue; }
    const m = CONFIG_NAME.exec(name);
    if (m) env[name] = CONFIG[m[1]];
  }
  return env;
}

// The Auth emulator alone, on ports of its own: { url, host, close }.
// Throws with its last words where it didn't start
export async function startEmulator({ bin, home }) {
  const [auth, hub, logging] = [await freePort(), await freePort(), await freePort()];
  const dir = join(home, "firebase");
  await mkdir(join(dir, "home"), { recursive: true });
  await writeFile(join(dir, "firebase.json"), `${JSON.stringify({ emulators: { auth: { host: "127.0.0.1", port: auth }, hub: { host: "127.0.0.1", port: hub }, logging: { host: "127.0.0.1", port: logging }, ui: { enabled: false }, singleProjectMode: true } })}\n`);
  const env = { PATH: process.env.PATH, HOME: join(dir, "home"), TMPDIR: process.env.TMPDIR ?? "/tmp", CI: "1", NO_UPDATE_NOTIFIER: "1", FIREBASE_CLI_DISABLE_UPDATE_CHECK: "true" };
  const kept = keptProcess(process.execPath, [bin, "emulators:start", "--only", "auth", "--project", FIREBASE_PROJECT], { cwd: dir, env, heard: true });
  let said = "";
  for (const s of [kept.child.stdout, kept.child.stderr]) s?.on("data", (c) => { said = (said + c).slice(-8000); });
  const url = `http://127.0.0.1:${auth}`;
  const close = async () => { kept.end(); await Promise.race([kept.exited, delay(3000)]); };
  for (const end = Date.now() + READY_MS; ;) {
    const stopped = await Promise.race([kept.exited, delay(500, null)]);
    if (stopped) throw new Error(`the Firebase Auth emulator stopped: ${said.trim().split("\n").at(-1) ?? stopped.code}`);
    if (/All emulators ready/.test(said) && await fetch(url).then(() => true, () => false)) return { url, host: `127.0.0.1:${auth}`, close };
    if (Date.now() > end) { await close(); throw new Error(`the Firebase Auth emulator didn't start within ${READY_MS / 1000} s`); }
  }
}

// people: [{ email, password, role }], created in the emulator. ttl: how
// long a session seems to last, in s (the emulator's own is an hour)
export async function firebaseStandIn({ emulator, people = [], ttl = 3600, now = Date.now }) {
  const heard = [], state = { ttl }, ids = new Map();
  const call = async (path, body, headers = {}) => {
    const response = await fetch(`${emulator.url}${path}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
    const value = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(`the emulator said ${response.status}: ${value?.error?.message ?? ""}`);
    return value;
  };
  for (const p of people) {
    const made = await call(`/identitytoolkit.googleapis.com/v1/accounts:signUp?key=${KEY}`, { email: p.email, password: p.password, returnSecureToken: true });
    ids.set(p.email.toLowerCase(), made.localId);
    // Where the app reads a role from the token's claims, as an app's own
    // admin tools set it
    if (p.role) await call(`/identitytoolkit.googleapis.com/v1/projects/${FIREBASE_PROJECT}/accounts:update`, { localId: made.localId, customAttributes: JSON.stringify({ role: p.role, [p.role]: true }) }, { authorization: "Bearer owner" });
  }

  const server = createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", async () => {
      const url = new URL(req.url, "http://stand-in"), text = Buffer.concat(chunks).toString("utf8");
      const headers = Object.fromEntries(Object.entries(req.headers).filter(([k]) => !/^(?:host|connection|content-length|accept-encoding|x-corpus-person)$/i.test(k)));
      let status = 502, back = {}, body = Buffer.alloc(0);
      try {
        const response = await fetch(`${emulator.url}${url.pathname}${url.search}`, { method: req.method, headers, body: ["GET", "HEAD"].includes(req.method) ? undefined : text });
        status = response.status;
        back = Object.fromEntries([...response.headers].filter(([k]) => !/^(?:content-encoding|content-length|transfer-encoding|connection)$/i.test(k)));
        body = Buffer.from(await response.arrayBuffer());
        // A session that seems to end sooner: only what the client counts by
        if (state.ttl < 3600 && status === 200 && /json/.test(back["content-type"] ?? "")) {
          const value = JSON.parse(body.toString("utf8"));
          if ("expiresIn" in value) value.expiresIn = String(state.ttl);
          if ("expires_in" in value) value.expires_in = String(state.ttl);
          body = Buffer.from(JSON.stringify(value));
        }
      } catch (error) { body = Buffer.from(JSON.stringify({ error: { code: 502, message: String(error.message ?? error) } })); back = { "content-type": "application/json" }; }
      const renewal = /\/securetoken\.googleapis\.com\/v1\/token$/.test(url.pathname) && /grant_type=refresh_token|"grant_type"\s*:\s*"refresh_token"/.test(text);
      heard.push({ at: now(), method: req.method, path: url.pathname, grant: renewal ? "refresh_token" : null, status, person: req.headers["x-corpus-person"] === "1", from: fromOf(req.headers), text });
      res.writeHead(status, back);
      res.end(req.method === "HEAD" ? undefined : body);
    });
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const url = `http://127.0.0.1:${server.address().port}`;
  return {
    url, heard,
    // A request to one of Firebase's sign-in hosts goes here, by its host
    route: (u) => (FIREBASE_HOSTS.test(u.hostname) ? `${url}/${u.hostname}` : null),
    get ttl() { return state.ttl; }, set ttl(s) { state.ttl = s; },
    // Firebase keeps no session on its server: a person's sign-out is their
    // browser's. Their tokens are revoked all the same, as the app's own
    // admin tools would on a sign-out everywhere
    async signOut(email) { const id = ids.get(email.toLowerCase()); if (id) await call(`/identitytoolkit.googleapis.com/v1/projects/${FIREBASE_PROJECT}/accounts:update`, { localId: id, validSince: String(Math.floor(now() / 1000)) }, { authorization: "Bearer owner" }).catch(() => {}); },
    gardenRefreshes: (from = null) => heard.filter((h) => h.grant === "refresh_token" && !h.person && (!from || h.from === from)).length,
    close: () => { server.closeAllConnections?.(); server.close(); },
  };
}
// Whether a request the stand-in heard changes something: anything but a
// sign-in, a token's renewal or a read (Firebase's client reads the signed-in
// person by a POST to accounts:lookup)
export const firebaseWrite = (h) => !["GET", "HEAD", "OPTIONS"].includes(h.method) && !/accounts:(?:signInWithPassword|signInWithEmailLink|lookup|createAuthUri)$|\/v1\/token$|recaptchaConfig|getProjectConfig/.test(h.path);
// Whether it was a sign-in, a renewal or a sign-out of the person's own
export const firebaseSignin = (h) => /accounts:(?:signInWithPassword|signInWithEmailLink|signUp)$|\/v1\/token$/.test(h.path);

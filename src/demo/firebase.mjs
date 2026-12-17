// What Firebase answers an app about the demo login (src/demo/answer.mjs):
// Authentication's account and token, and the person's own document in
// Firestore, over the long-lived channel its browser SDK listens on. No
// request reaches a project: a token no server accepts would only be
// refused there.
import { DEMO_EMAIL, DEMO_ID, DEMO_NAME, FUNCTION, demoKeys, demoPerson, demoRow, demoToken, filledIn, isDemo } from "./account.mjs";

const FUTURE_MS = Date.parse("2099-01-01T00:00:00Z"), PAST_MS = Date.parse("2026-01-01T00:00:00Z"), READ = "2026-01-01T00:00:00.000000Z";
const CHANNEL = /\/google\.firestore\.v1\.Firestore\/(Listen|Write)\/channel$/;
export const isFirebase = (url) => /^(?:identitytoolkit|securetoken|firestore)\.googleapis\.com$/.test(url.hostname) || /\/(?:identitytoolkit|securetoken)\.googleapis\.com\//.test(url.pathname) || CHANNEL.test(url.pathname);

const tokenOf = (who, shapes, project = "demo") => demoToken(who, shapes, { iss: `https://securetoken.google.com/${project}`, aud: project, user_id: DEMO_ID, role: who.role, ...(who.admin ? { admin: true } : {}), firebase: { sign_in_provider: "password", identities: { email: [DEMO_EMAIL] } } });
// What the SDK keeps for a signed-in account, less the key and name of the
// app, which its storage key says (src/demo/browser.mjs fills them in)
export function firebaseAccount(who, shapes) {
  return {
    uid: DEMO_ID, email: DEMO_EMAIL, emailVerified: true, displayName: DEMO_NAME, isAnonymous: false, photoURL: null,
    providerData: [{ providerId: "password", uid: DEMO_EMAIL, displayName: DEMO_NAME, email: DEMO_EMAIL, phoneNumber: null, photoURL: null }],
    stsTokenManager: { refreshToken: "vibegarden-demo", accessToken: tokenOf(who, shapes), expirationTime: FUTURE_MS },
    createdAt: String(PAST_MS), lastLoginAt: String(PAST_MS),
  };
}

// A value as Firestore sends it
export function encode(value) {
  if (value === null || value === undefined || value === FUNCTION) return { nullValue: null };
  if (typeof value === "boolean") return { booleanValue: value };
  if (typeof value === "number") return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  if (typeof value === "string") return { stringValue: value };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(encode) } };
  return { mapValue: { fields: fieldsOf(value) } };
}
const fieldsOf = (object) => Object.fromEntries(Object.entries(object).filter(([, v]) => v !== FUNCTION).map(([k, v]) => [k, encode(v)]));
// A field the app calls .toDate() on is a time, not text
const timed = (fields) => Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, /^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(v.stringValue ?? "") && !/^(?:dob|birth)/i.test(k) ? { timestampValue: v.stringValue } : v]));

// The person's own document in a collection (users/<them>), or null
function documentAt(name, who, shapes, named) {
  const parts = name.split("/documents/")[1]?.split("/") ?? [];
  if (parts.length < 2 || parts.length % 2 || !parts.some(isDemo)) return null;
  const collection = parts.at(-2);
  // users/<them>: the person; anything deeper is a record of its own kind,
  // shaped by a type of its name (settings → Settings, UserSettings)
  const shape = parts.length > 2 ? [collection, collection.replace(/s$/, "")].map((n) => n[0].toUpperCase() + n.slice(1)).flatMap((n) => [n, `User${n}`]).map(named).find((s) => s?.keys) : null;
  const theirs = parts.at(-1) === DEMO_ID && (parts.length === 2 || !shape), row = demoRow(collection, who, shapes);
  const held = shape ? filledIn(collection, demoKeys(shape.keys, who, shapes), who, shapes) : theirs ? { ...demoPerson(who, shapes), ...Object.fromEntries(Object.entries(row).filter(([k, v]) => v !== null && k !== "id")) } : { ...row, id: parts.at(-1) };
  return { name, fields: timed(fieldsOf(held)), createTime: READ, updateTime: READ };
}
const filtersOf = (where) => (!where ? [] : where.compositeFilter ? where.compositeFilter.filters.flatMap(filtersOf) : where.fieldFilter ? [where.fieldFilter] : []);
// The documents a query is answered with: the person's own where it asks
// for them in a collection of people, else none
function queried(target, who, shapes, named) {
  const query = target?.structuredQuery, collection = query?.from?.[0]?.collectionId;
  if (!collection || !/user|profile|member|account|customer/i.test(collection)) return [];
  if (!filtersOf(query.where).some((f) => isDemo(f.value?.stringValue))) return [];
  const doc = documentAt(`${target.parent}/${collection}/${DEMO_ID}`, who, shapes, named);
  return doc ? [doc] : [];
}

// One Listen channel, as the SDK's WebChannel speaks it: a first POST opens
// it, each later POST adds what to listen to, and a GET waits for news.
// Each message is numbered; a GET says the last it had (AID)
const framed = (messages) => { const text = JSON.stringify(messages); return `${text.length}\n${text}`; };
const answerText = (body, extra = {}) => ({ status: 200, text: body, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", ...extra } });

export function createFirebase(who, shapes, named) {
  const channels = new Map();
  let made = 0;
  function listen(channel, message) {
    const add = message.addTarget, remove = message.removeTarget;
    if (remove) { channel.queue.push({ targetChange: { targetChangeType: "REMOVE", targetIds: [remove] } }); return; }
    if (!add) return;
    const id = add.targetId, documents = add.documents?.documents;
    channel.queue.push({ targetChange: { targetChangeType: "ADD", targetIds: [id] } });
    for (const doc of documents ? documents.map((name) => documentAt(name, who, shapes, named) ?? { missing: name }) : queried(add.query, who, shapes, named)) {
      channel.queue.push(doc.missing ? { documentDelete: { document: doc.missing, removedTargetIds: [id], readTime: READ } } : { documentChange: { document: doc, targetIds: [id] } });
    }
    channel.queue.push({ targetChange: { targetChangeType: "CURRENT", targetIds: [id], resumeToken: "AA==", readTime: READ } }, { targetChange: { targetChangeType: "NO_CHANGE", targetIds: [], readTime: READ } });
    channel.wake?.();
  }
  async function channelAnswer({ method, url, text }) {
    const kind = CHANNEL.exec(url.pathname)[1], sid = url.searchParams.get("SID"), rid = url.searchParams.get("RID");
    const sent = [...new URLSearchParams(text ?? "")].filter(([k]) => /^req\d+___data__$/.test(k)).map(([, v]) => { try { return JSON.parse(v); } catch { return {}; } });
    if (method === "POST" && !sid) {
      const id = `demo${++made}`, channel = { kind, queue: [], at: 1, wake: null };
      channels.set(id, channel);
      if (kind === "Listen") for (const m of sent) listen(channel, m);
      return answerText(framed([[0, ["c", id, "", 8, 12, 30000]]]), { "x-http-session-id": id, "x-client-wire-protocol": "" });
    }
    const channel = channels.get(sid);
    if (!channel) return { status: 400, text: "Unknown SID", headers: {} };
    if (url.searchParams.get("TYPE") === "terminate") { channels.delete(sid); channel.wake?.(); return answerText(""); }
    if (method === "POST") {
      if (kind === "Listen") for (const m of sent) listen(channel, m);
      return answerText(framed([1, channel.at - 1, 0]));
    }
    if (rid === "rpc") {
      if (!channel.queue.length) await new Promise((done) => { const t = setTimeout(done, 20000); t.unref?.(); channel.wake = () => { clearTimeout(t); done(); }; });
      channel.wake = null;
      const messages = channel.queue.splice(0).map((m) => [channel.at++, [m]]);
      return answerText(framed(messages.length ? messages : [[channel.at++, ["noop"]]]));
    }
    return answerText("");
  }
  return {
    close() { for (const c of channels.values()) c.wake?.(); channels.clear(); },
    async answer(request) {
      const { url, body, text, method } = request, path = url.pathname;
      if (CHANNEL.test(path)) return channelAnswer(request);
      if (/accounts:lookup$/.test(path)) return { status: 200, body: { kind: "identitytoolkit#GetAccountInfoResponse", users: [{ localId: DEMO_ID, email: DEMO_EMAIL, displayName: DEMO_NAME, emailVerified: true, validSince: String(PAST_MS / 1000), lastLoginAt: String(PAST_MS), createdAt: String(PAST_MS), providerUserInfo: [{ providerId: "password", federatedId: DEMO_EMAIL, email: DEMO_EMAIL, rawId: DEMO_EMAIL, displayName: DEMO_NAME }], customAttributes: JSON.stringify({ role: who.role, ...(who.admin ? { admin: true } : {}) }) }] } };
      if (/securetoken/.test(url.host + path) && /\/token$/.test(path)) { const t = tokenOf(who, shapes); return { status: 200, body: { access_token: t, id_token: t, expires_in: "3600", token_type: "Bearer", refresh_token: "vibegarden-demo", user_id: DEMO_ID, project_id: "demo" } }; }
      if (/identitytoolkit/.test(url.host + path)) return method === "GET" ? { forward: true } : { drop: true };
      // Firestore's plain requests (its lite SDK)
      const at = /\/v1\/(projects\/.+?)(?::(\w+))?$/.exec(path);
      if (at?.[2] === "batchGet") return { status: 200, body: (body?.documents ?? []).map((name) => { const doc = documentAt(name, who, shapes, named); return doc ? { found: doc, readTime: READ } : { missing: name, readTime: READ }; }) };
      if (at?.[2] === "runQuery") return { status: 200, body: [...queried({ ...body, parent: at[1] }, who, shapes, named).map((document) => ({ document, readTime: READ })), { readTime: READ }] };
      if (at && method === "GET") { const doc = documentAt(at[1], who, shapes, named); return doc ? { status: 200, body: doc } : { status: 404, body: { error: { code: 404, status: "NOT_FOUND" } } }; }
      return text === undefined && method === "GET" ? { forward: true } : { drop: true };
    },
  };
}

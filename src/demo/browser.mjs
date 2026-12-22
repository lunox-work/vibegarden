// What runs in a demo login's browser before the app does: the session each
// sign-in library keeps in the browser's storage, there when the app looks.
// demoInit is sent to the page as it is, so it uses nothing from outside it
// (src/demo/answer.mjs adds it to the context)

// seeds: { local, session }: the app's own keys, put in place once;
// supabase: the session as text, keys: other keys the app gives its client;
// firebase: the account (src/demo/firebase.mjs); convex: Convex Auth's
// token; soft, mark: the forgiving way (src/pictures.mjs waysOf)
export function demoInit({ origin, seeds, supabase, keys, firebase, convex, soft, mark }) {
  if (location.origin !== origin) return;
  const real = Storage.prototype.getItem;
  // An answer that was made up starts with mark, white space JSON leaves
  // out. In this way a field it hasn't is read as an empty one that can be
  // read further, so a page that expects more than the code says still draws
  if (soft) {
    const parse = JSON.parse, own = Object.prototype, NOT = /^(?:\$\$typeof|toJSON|then|asymmetricMatch|nodeType|tagName|_owner|ref|key|constructor|prototype|message|stack|cause|error\w*|warning\w*|redirect\w*|next\w*|cursor\w*|reason|.*(?:[Ee]rror|[Cc]ursor|[Tt]oken|NextPage|_next|Url|URL))$|^(?:is|has|must|needs?|should|requires?|can|did|was)(?:[A-Z_]|$)|^(?:@@|_)|[Pp]ending$|[Bb]anned|[Bb]locked|[Dd]isabled|[Dd]eleted|[Ee]xpired|[Ss]uspended|[Ll]ocked/;
    const seen = new WeakMap();
    const over = (target) => {
      if (seen.has(target)) return seen.get(target);
      const proxy = new Proxy(target, {
        get(t, key, on) {
          if (typeof key === "symbol" || key in t || key in own || NOT.test(key)) { const v = Reflect.get(t, key, on); return v && typeof v === "object" && Object.isExtensible(v) ? over(v) : v; }
          return nothing();
        },
      });
      seen.set(target, proxy);
      return proxy;
    };
    // An empty list that is also an empty text, a 0 and a thing with no
    // fields, as each is asked of it
    const nothing = () => {
      const text = ["charAt", "split", "toUpperCase", "toLowerCase", "trim", "replace", "replaceAll", "substring", "substr", "startsWith", "endsWith", "padStart", "padEnd", "localeCompare", "match", "charCodeAt", "normalize"];
      return new Proxy([], {
        get(t, key, on) {
          if (key === Symbol.toPrimitive) return (hint) => (hint === "number" ? 0 : "");
          if (key === "toFixed") return (n) => (0).toFixed(n);
          if (key === "toLocaleString" || key === "toString") return () => "";
          if (text.includes(key)) return (...args) => ""[key](...args);
          if (typeof key === "symbol" || key in t || NOT.test(key)) return Reflect.get(t, key, on);
          return nothing();
        },
      });
    };
    JSON.parse = function (text, ...rest) { const v = parse.call(JSON, text, ...rest); return typeof text === "string" && text.startsWith(mark) && v && typeof v === "object" ? over(v) : v; };
    const json = Response.prototype.json;
    Response.prototype.json = async function () { return this.bodyUsed ? json.call(this) : JSON.parse(await this.text()); };
  }
  const answer = (key) => {
    if (supabase && (/^sb-.+-auth-token$|^supabase\.auth\.token$/.test(key) || keys.includes(key))) return supabase;
    if (convex && /^__convexAuth(?:JWT|RefreshToken)/.test(key)) return convex;
    const fire = firebase && /^firebase:authUser:([^:]+):(.+)$/.exec(key);
    return fire ? JSON.stringify({ ...firebase, apiKey: fire[1], appName: fire[2] }) : null;
  };
  // Read when the app has none of its own: what it writes wins
  Storage.prototype.getItem = function (key) {
    const value = real.call(this, key);
    return value === null && this === localStorage ? answer(String(key)) : value;
  };
  for (const [store, entries] of [[localStorage, seeds.local], [sessionStorage, seeds.session]]) {
    for (const [key, value] of Object.entries(entries)) { try { if (real.call(store, key) === null) store.setItem(key, value); } catch {} }
  }
}

// Clerk's screens, as its newer libraries load them: there, and drawing
// nothing, as the parts of the script below do
export function clerkUiScript() {
  return `window.__internal_ClerkUICtor = class { static version = "1.0.0"; };`;
}

// Clerk's script, as the app's page loads it from Clerk: the account signed
// in, its parts drawing nothing. Served in the real one's place, since the
// real one asks Clerk's server for a session
export function clerkScript(account) {
  return `(${function (a) {
    const at = (v) => new Date(v), none = () => {}, later = async () => {};
    const email = { id: "idn_demo", emailAddress: a.email, verification: { status: "verified" }, toString: () => a.email };
    const membership = { id: "orgmem_demo", createdAt: at(a.since), updatedAt: at(a.since), role: a.admin ? "org:admin" : "org:member", permissions: [], publicMetadata: {}, organization: { id: "org_demo", name: "Example", slug: "example", imageUrl: "", publicMetadata: {}, membersCount: 1, createdAt: at(a.since), updatedAt: at(a.since), getMemberships: async () => ({ data: [], total_count: 0 }), getInvitations: async () => ({ data: [], total_count: 0 }) } };
    const user = {
      id: a.id, firstName: a.name, lastName: "Example", fullName: a.name + " Example", username: "someone", imageUrl: "", hasImage: false, primaryEmailAddress: email, primaryEmailAddressId: email.id, emailAddresses: [email], phoneNumbers: [], web3Wallets: [], externalAccounts: [], passkeys: [], enterpriseAccounts: [],
      publicMetadata: a.metadata, unsafeMetadata: a.metadata, organizationMemberships: [membership], createdAt: at(a.since), updatedAt: at(a.since), lastSignInAt: at(a.since), twoFactorEnabled: false, passwordEnabled: true,
      update: async () => user, reload: async () => user, getSessions: async () => [session], getOrganizationMemberships: async () => ({ data: [membership], total_count: 1 }), getOrganizationInvitations: async () => ({ data: [], total_count: 0 }), getOrganizationSuggestions: async () => ({ data: [], total_count: 0 }),
    };
    const session = { id: "sess_demo", status: "active", user, actor: null, tasks: null, currentTask: null, factorVerificationAge: [0, 0], lastActiveOrganizationId: membership.organization.id, lastActiveAt: at(a.since), expireAt: at(a.until), abandonAt: at(a.until), lastActiveToken: { getRawString: () => a.token, jwt: { claims: a.claims, header: {} } }, publicUserData: { firstName: a.name, lastName: "Example", identifier: a.email, imageUrl: "" },
      getToken: async () => a.token, checkAuthorization: (p = {}) => (p.role ? a.admin || !/admin/i.test(p.role) : a.admin || !p.permission), touch: later, end: later, remove: later, reload: async () => session };
    const client = { id: "client_demo", sessions: [session], activeSessions: [session], signedInSessions: [session], lastActiveSessionId: session.id, signIn: { status: null }, signUp: { status: null }, createdAt: at(a.since), updatedAt: at(a.since) };
    const heard = new Set(), watching = new Set(), state = { client, session, user, organization: membership.organization };
    const base = {
      ...state, __internal_lastEmittedResources: state, loaded: false, status: "loading", version: "5.0.0", isSignedIn: true, isStandardBrowser: true, isSatellite: false, instanceType: "development", sdkMetadata: {}, telemetry: { record: none }, billing: {}, apiKeys: {}, __internal_country: null,
      load: async (options) => { base.options = options ?? {}; base.loaded = true; base.status = "ready"; for (const f of watching) f(base.status); for (const f of heard) f(state); },
      addListener: (f) => { heard.add(f); f(state); return () => heard.delete(f); },
      on: (event, f, options) => { if (event !== "status") return; watching.add(f); if (options?.notify || base.loaded) f(base.status); }, off: (event, f) => { watching.delete(f); },
      signOut: later, setActive: later, getOrganization: async () => membership.organization, navigate: async (to) => { if (to) location.assign(to); }, authenticateWithRedirect: later, handleRedirectCallback: later,
    };
    const named = (key) => (/^(?:build|get)\w*Url$/.test(key) ? () => location.origin + "/" : /^(?:mount|unmount|open|close|redirect|__unstable|__internal|__experimental|prefetch|handle|join|create)/.test(key) ? none : undefined);
    window.Clerk = new Proxy(base, { get: (t, key) => (key in t || typeof key !== "string" ? t[key] : named(key)), set: (t, key, v) => { t[key] = v; return true; } });
  }})(${JSON.stringify(account)});`;
}

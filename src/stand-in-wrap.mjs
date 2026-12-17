// Someone made up, signed in: what each sign-in library answers with for a
// request of the garden's own, and the real library for everyone else's.
//
// standInWrap runs in two places, so it holds everything it needs and
// imports nothing: in the app's dev server (src/stand-in-server.mjs), where
// as() is who this one request is for, and as text in the picture browser
// (src/pictures.mjs), where it is who the whole browser is for. The app's
// own imports reach it through a line added as the dev server compiles
// them (src/stand-in-transform.mjs).
//
// as() gives { who, fields } or null; fields are what the app compares to
// decide what a person may see: { role: "admin", persona: "client" }.
// own: what the app's own sign-in functions return, by "<file>#<name>" and
// journey (src/stand-in-own.mjs). dry() is true for any request of the
// garden's: what it would save is answered, never sent.
// Spec: docs/specs/2026-12-17-lunox-tab-design.md

// Each library's imports that are answered for; "default" is its default one
export const STAND_IN_LIBS = {
  "next-auth": ["default", "getServerSession"],
  "next-auth/next": ["default", "getServerSession"],
  "next-auth/jwt": ["getToken"],
  "@auth/sveltekit": ["SvelteKitAuth"],
  "better-auth": ["betterAuth"],
  "better-auth/minimal": ["betterAuth"],
  "better-auth/cookies": ["getSessionCookie"],
  "@supabase/ssr": ["createServerClient", "createBrowserClient"],
  "@supabase/supabase-js": ["createClient"],
  "@clerk/nextjs/server": ["auth", "currentUser", "clerkMiddleware"],
  "@clerk/nextjs": ["ClerkProvider", "useUser", "useAuth", "useSession", "SignedIn", "SignedOut", "UserButton"],
  "@clerk/clerk-react": ["ClerkProvider", "useUser", "useAuth", "useSession", "SignedIn", "SignedOut", "UserButton"],
};

export function standInWrap({ as, dry = () => !!as(), own = {}, database = null }) {
  const ID = "00000000-0000-4000-8000-000000000000", EMAIL = "someone@example.test", NAME = "Someone", LATER = "2100-01-01T00:00:00.000Z", BEFORE = "2026-01-01T00:00:00.000Z";
  const person = (a) => ({ id: ID, email: EMAIL, name: NAME, ...a.fields });
  const missing = (into, from) => { for (const [k, v] of Object.entries(from)) if (into[k] === undefined || into[k] === null) into[k] = v; return into; };
  // obj with some of its members answered otherwise, its methods still its own
  const over = (obj, members) => new Proxy(obj, { get: (t, k) => { if (Object.hasOwn(members, k)) return members[k]; const v = Reflect.get(t, k, t); return typeof v === "function" ? v.bind(t) : v; } });
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

  // ---- Auth.js (next-auth 4 and 5, SvelteKit's)
  // The app's own session callback shapes it, as it would a real one
  async function authSession(a, config) {
    const user = person(a), base = { user: { ...user }, expires: LATER };
    let session = base;
    try { session = (await config?.callbacks?.session?.({ session: { ...base, user: { ...user }, userId: ID }, token: { sub: ID, ...user }, user, trigger: undefined, newSession: undefined })) ?? base; } catch { /* as it was */ }
    session.user = missing(session.user ?? {}, user);
    return session;
  }
  function nextAuth(real) {
    return function NextAuth(...args) {
      const made = real(...args), given = args[0];
      if (!made || typeof made.auth !== "function") return made;
      const config = async (req) => (typeof given === "function" ? given(req) : given);
      const auth = (...call) => {
        const [first] = call;
        // auth((req) => …): a route or middleware of the app's own
        if (typeof first === "function") {
          const wrapped = made.auth(first);
          return async (req, ctx) => { const a = as(); if (!a) return wrapped(req, ctx); req.auth = await authSession(a, await config(req)); return first(req, ctx); };
        }
        const a = as();
        if (!a) return made.auth(...call);
        // Middleware as it is: the app's own rule decides
        if (first?.nextUrl && first.headers) return (async () => {
          const c = await config(first), ok = (await c?.callbacks?.authorized?.({ request: first, auth: await authSession(a, c) })) ?? true;
          if (ok instanceof Response) return ok;
          return ok ? undefined : Response.redirect(new URL(c?.pages?.signIn ?? "/api/auth/signin", first.nextUrl.origin), 307);
        })();
        return config(first).then((c) => authSession(a, c));
      };
      const GET = async (req, ctx) => { const a = as(); return a && /\/session$/.test(new URL(req.url).pathname) ? json(await authSession(a, await config(req))) : made.handlers.GET(req, ctx); };
      return { ...made, auth, ...(made.handlers ? { handlers: { ...made.handlers, GET } } : {}) };
    };
  }

  // ---- Better Auth
  const betterSession = (a) => ({ session: { id: ID, userId: ID, token: "", expiresAt: new Date(LATER), createdAt: new Date(BEFORE), updatedAt: new Date(BEFORE), activeOrganizationId: null }, user: { ...person(a), emailVerified: true, image: null, createdAt: new Date(BEFORE), updatedAt: new Date(BEFORE) } });
  const betterAuth = (real) => (options) => {
    const made = real(options), asked = (args) => !!args[0]?.asResponse;
    return over(made, {
      api: over(made.api, { getSession: async (...args) => { const a = as(); return !a ? made.api.getSession(...args) : asked(args) ? json(betterSession(a)) : betterSession(a); } }),
      handler: async (req) => { const a = as(); return a && /\/get-session$/.test(new URL(req.url).pathname) ? json(betterSession(a)) : made.handler(req); },
    });
  };

  // ---- Supabase
  const supabaseUser = (a) => ({ ...person(a), id: ID, aud: "authenticated", role: "authenticated", app_metadata: { ...a.fields }, user_metadata: { full_name: NAME, name: NAME, ...a.fields }, identities: [], created_at: BEFORE });
  const supabaseSession = (a) => ({ access_token: "", refresh_token: "", token_type: "bearer", expires_in: 3600, expires_at: 4102444800, user: supabaseUser(a) });
  // A request to Supabase answered here: a row about the person themself
  // (profiles?id=eq.<them>, user_roles?user_id=eq.<them>), has_role(…), and
  // anything that would save. null: it goes out, as a visitor's
  function supabaseAnswer(a, { url, method, body, accept = "" }) {
    const u = new URL(url), one = accept.includes("vnd.pgrst.object"), rest = /\/rest\/v1\/(rpc\/)?([\w-]+)$/.exec(u.pathname);
    const said = (rows, status = 200) => ({ status, body: one ? rows[0] ?? null : rows });
    if (/\/auth\/v1\/user$/.test(u.pathname) && a) return { status: 200, body: supabaseUser(a) };
    if (/\/auth\/v1\/(?:token|logout)/.test(u.pathname)) return a ? { status: 200, body: supabaseSession(a) } : null;
    if (!rest) return null;
    let sent = null;
    try { sent = body ? JSON.parse(body) : null; } catch { /* not JSON */ }
    if (rest[1]) {
      if (!/^(?:has|is|can|check)_|^(?:has|is|can)[A-Z]/.test(rest[2])) return method === "GET" || /^(?:get|list|fetch|search|find|count|read|my|current)/i.test(rest[2]) ? null : { status: 200, body: null };
      if (!a) return null;
      const mine = Object.values(a.fields).map(String), asked = [...Object.values(sent ?? {}), ...u.searchParams.values()].filter((v) => typeof v === "string" && v !== ID);
      return { status: 200, body: asked.length ? asked.some((v) => mine.includes(v)) : mine.some((v) => rest[2].toLowerCase().includes(v.toLowerCase())) };
    }
    if (method !== "GET" && method !== "HEAD") return said([sent ?? {}].flat().map((row) => ({ id: ID, ...row })), method === "POST" ? 201 : 200);
    if (!a || ![...u.searchParams].some(([k, v]) => k !== "select" && v === `eq.${ID}`)) return null;
    const about = [...u.searchParams].filter(([k, v]) => k !== "select" && v.startsWith("eq.")), filters = Object.fromEntries(about.map(([k, v]) => [k, v.slice(3)]));
    // Only where each other filter is true of them: user_roles?role=eq.admin
    if (about.some(([k, v]) => a.fields[k] !== undefined && String(a.fields[k]) !== v.slice(3))) return said([]);
    const all = { id: ID, user_id: ID, email: EMAIL, name: NAME, full_name: NAME, display_name: NAME, username: "someone", avatar_url: null, created_at: BEFORE, updated_at: BEFORE, ...a.fields, ...filters };
    const asked = (u.searchParams.get("select") ?? "*").split(/,(?![^(]*\))/).map((s) => s.trim().replace(/^"|"$/g, ""));
    if (asked.includes("*") || asked[0] === "") return said([all]);
    return said([Object.fromEntries(asked.filter((s) => /^[\w:]+(?:\(|$)/.test(s)).map((s) => { const name = s.split(/[:(]/)[0]; return [name, s.includes("(") ? null : all[s.split(":").at(-1)] ?? null]; }))]);
  }
  // fetch for a Supabase client: answered above, else as a visitor
  const supabaseFetch = (real) => async (input, init = {}) => {
    const a = as();
    if (!a && !dry()) return real(input, init);
    const req = typeof input === "string" || input instanceof URL ? null : input, headers = new Headers(init.headers ?? req?.headers), method = (init.method ?? req?.method ?? "GET").toUpperCase();
    const answer = supabaseAnswer(a, { url: String(req?.url ?? input), method, body: typeof init.body === "string" ? init.body : null, accept: headers.get("accept") ?? "" });
    if (answer) return json(answer.body, answer.status);
    if (a && headers.get("apikey")) headers.set("authorization", `Bearer ${headers.get("apikey")}`);
    return real(input, { ...init, headers });
  };
  const supabase = (real) => (url, key, options = {}) => {
    const client = real(url, key, { ...options, global: { ...options.global, fetch: supabaseFetch(options.global?.fetch ?? ((...x) => fetch(...x))) } });
    const when = (name, made) => (...args) => { const a = as(); return a ? made(a, ...args) : client.auth[name](...args); };
    const auth = over(client.auth, {
      getUser: when("getUser", async (a) => ({ data: { user: supabaseUser(a) }, error: null })),
      getSession: when("getSession", async (a) => ({ data: { session: supabaseSession(a) }, error: null })),
      getClaims: when("getClaims", async (a) => ({ data: { claims: { sub: ID, ...supabaseUser(a) }, header: {}, signature: new Uint8Array() }, error: null })),
      refreshSession: when("refreshSession", async (a) => ({ data: { session: supabaseSession(a), user: supabaseUser(a) }, error: null })),
      signOut: when("signOut", async () => ({ error: null })),
      onAuthStateChange: when("onAuthStateChange", (a, heard) => { setTimeout(() => heard("INITIAL_SESSION", supabaseSession(a)), 0); return { data: { subscription: { id: "", callback: heard, unsubscribe() {} } } }; }),
    });
    return over(client, { auth });
  };

  // ---- Clerk
  const clerkUser = (a) => ({ id: ID, firstName: NAME, lastName: null, fullName: NAME, username: "someone", imageUrl: "", hasImage: false, primaryEmailAddress: { emailAddress: EMAIL }, emailAddresses: [{ id: ID, emailAddress: EMAIL }], publicMetadata: { ...a.fields }, unsafeMetadata: {}, privateMetadata: { ...a.fields }, createdAt: Date.parse(BEFORE) });
  const clerkAuth = (a) => {
    const own = (asked) => { const role = asked?.role ?? null; return !role || Object.values(a.fields).some((v) => role === v || role === `org:${v}`); };
    return { userId: ID, sessionId: ID, orgId: null, orgRole: a.fields.role ? `org:${a.fields.role}` : null, orgSlug: null, actor: null, sessionClaims: { sub: ID, metadata: { ...a.fields }, publicMetadata: { ...a.fields }, ...a.fields }, isAuthenticated: true, getToken: async () => null, has: own, redirectToSignIn: () => undefined };
  };
  const clerk = {
    auth: (real) => Object.assign(async (...args) => { const a = as(); return a ? { ...clerkAuth(a), protect: () => clerkAuth(a) } : real(...args); }, { protect: async (...args) => { const a = as(); return a ? clerkAuth(a) : real.protect(...args); } }),
    currentUser: (real) => async (...args) => { const a = as(); return a ? clerkUser(a) : real(...args); },
    clerkMiddleware: (real) => (...args) => {
      const made = real(...args), handler = args.find((x) => typeof x === "function");
      return async (req, event) => { const a = as(); if (!a) return made(req, event); const auth = Object.assign(async () => clerkAuth(a), { protect: async () => clerkAuth(a) }); return handler?.(auth, req, event); };
    },
    ClerkProvider: (real) => (props) => (as() ? props.children : real(props)),
    useUser: (real) => () => { const a = as(); return a ? { isLoaded: true, isSignedIn: true, user: clerkUser(a) } : real(); },
    useAuth: (real) => (...args) => { const a = as(); return a ? { ...clerkAuth(a), isLoaded: true, isSignedIn: true, signOut: async () => {} } : real(...args); },
    useSession: (real) => () => { const a = as(); return a ? { isLoaded: true, isSignedIn: true, session: { id: ID, user: clerkUser(a), status: "active" } } : real(); },
    SignedIn: (real) => (props) => (as() ? props.children : real(props)),
    SignedOut: (real) => (props) => (as() ? null : real(props)),
    UserButton: (real) => (props) => (as() ? null : real(props)),
  };

  // ---- The app's own: what its function is typed to return
  function built(v) {
    if (Array.isArray(v)) return v.map(built);
    if (v && typeof v === "object") {
      if (v.$vibegarden === "function") return () => Promise.resolve(undefined);
      if (v.$vibegarden === "date") return new Date(BEFORE);
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, built(x)]));
    }
    return v;
  }
  // The same object each time, so a hook's value is steady between renders
  const kept = new Map();
  const ownFunction = (key, real) => {
    if (typeof real !== "function") return real;
    return function (...args) {
      const a = as(), said = a && own[key];
      const who = [a?.who, "member"].find((w) => said && Object.hasOwn(said.values, w));
      if (!who) return real.apply(this, args);
      const id = `${key} ${a.who}`;
      if (!kept.has(id)) kept.set(id, built(said.values[who]));
      return said.async ? Promise.resolve(kept.get(id)) : kept.get(id);
    };
  };

  const wraps = {
    "next-auth": { default: nextAuth, getServerSession: (real) => async (...args) => { const a = as(); return a ? authSession(a, args.at(-1)) : real(...args); } },
    "next-auth/jwt": { getToken: (real) => async (...args) => { const a = as(); return a ? { sub: ID, ...person(a) } : real(...args); } },
    "@auth/sveltekit": { SvelteKitAuth: (real) => (config) => { const made = real(config); return { ...made, handle: async (input) => { const a = as(); if (!a) return made.handle(input); const session = async () => authSession(a, typeof config === "function" ? await config(input.event) : config); input.event.locals.auth = session; input.event.locals.getSession = session; return input.resolve(input.event); } }; } },
    "better-auth": { betterAuth },
    "better-auth/cookies": { getSessionCookie: (real) => (...args) => (as() ? "stand-in" : real(...args)) },
    "@supabase/ssr": { createServerClient: supabase, createBrowserClient: supabase },
    "@supabase/supabase-js": { createClient: supabase },
    "@clerk/nextjs/server": clerk, "@clerk/nextjs": clerk, "@clerk/clerk-react": clerk,
  };
  wraps["next-auth/next"] = wraps["next-auth"];
  wraps["better-auth/minimal"] = wraps["better-auth"];
  return {
    // A library's import, or one of the app's own functions ("own:<key>")
    wrap(lib, name, real) {
      try {
        if (lib.startsWith("own:")) return ownFunction(lib.slice(4), real);
        return database?.(lib, name, real) ?? wraps[lib]?.[name]?.(real) ?? real;
      } catch { return real; }
    },
    supabaseAnswer, session: (a) => ({ ...betterSession(a), expires: LATER }), supabaseSession, supabaseUser,
  };
}

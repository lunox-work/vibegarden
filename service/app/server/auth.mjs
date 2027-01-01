// Who somebody is: Google lets them in, and GitHub, once connected, says which
// repositories they may see here. GitHub never lets anybody in by itself.
// Spec: docs/specs/2027-01-01-github-app-design.md
import { betterAuth } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { askGitHub } from "./github.mjs";

export function createAuth({ database, site, secret, google, github, fetch }) {
  return betterAuth({
    database, secret, baseURL: site, trustedOrigins: [site],
    // Back to our own page, which says what went wrong
    onAPIError: { errorURL: `${site}/` },
    socialProviders: {
      google: { ...google, prompt: "select_account", overrideUserInfoOnSignIn: true },
      github: {
        ...github, disableDefaultScope: true, disableSignUp: true,
        // The app asks for no right to read anybody's email, and needs none
        getUserInfo: async ({ accessToken }) => {
          const { json: me } = await askGitHub(accessToken, "user", fetch);
          return { user: { id: String(me.id), name: me.login, email: `${me.id}@github.invalid`, image: me.avatar_url, emailVerified: false }, data: me };
        },
      },
    },
    account: { encryptOAuthTokens: true, accountLinking: { enabled: true, trustedProviders: ["github"], allowDifferentEmails: true, updateUserInfoOnLink: false } },
    // Left with GitHub alone, nobody could get in again: see disconnect, below
    disabledPaths: ["/unlink-account"],
    user: { deleteUser: { enabled: true } },
    session: { cookieCache: { enabled: true, maxAge: 300 }, freshAge: 0 },
    advanced: { useSecureCookies: site.startsWith("https:"), defaultCookieAttributes: { sameSite: "lax", httpOnly: true, path: "/" } },
    hooks: {
      before: createAuthMiddleware(async ({ path, body }) => {
        if (path === "/sign-in/social" && body?.provider !== "google") throw new APIError("FORBIDDEN", { message: "Sign in with Google" });
      }),
    },
    databaseHooks: { user: { create: { before: async (user) => { if (user.emailVerified !== true) throw new APIError("FORBIDDEN", { code: "email_not_verified", message: "Google hasn't verified this address" }); } } } },
  });
}

// Their GitHub: its token, or null where it isn't connected or its right to
// look has ended; and taking the connection away
export function gitHubOf(auth) {
  const find = async (headers) => (await auth.api.listUserAccounts({ headers })).find((a) => a.providerId === "github")?.id;
  const no = (error) => { if (error.statusCode >= 400 && error.statusCode < 500) return null; throw error; };
  return {
    tokenOf: async (headers) => { const accountId = await find(headers); return accountId ? auth.api.getAccessToken({ body: { accountId }, headers }).then((t) => t.accessToken, no) : null; },
    disconnect: async (headers) => { const accountId = await find(headers); if (accountId) await auth.api.unlinkAccount({ body: { accountId }, headers }); },
  };
}

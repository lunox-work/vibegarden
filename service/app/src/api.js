// What the pages ask the app for. A no comes back as an Error with its status
export async function ask(path, { method = "GET", body } = {}) {
  const answer = await fetch(`/api${path}`, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined }).catch(() => { throw new Error(navigator.onLine ? "Vibegarden can’t be reached right now." : "You’re offline."); });
  const said = await answer.json().catch(() => null);
  // Signed out meanwhile, here or elsewhere: whoever shows who is here looks again
  if (answer.status === 401 && !path.startsWith("/me")) dispatchEvent(new Event("unknown"));
  if (!answer.ok) throw Object.assign(new Error(said?.message ?? "Something went wrong. Try again in a moment."), { status: answer.status });
  return said;
}
// Google and GitHub answer with an address to go to
async function leaveFor(path, body) {
  const { url } = await ask(path, { method: "POST", body });
  location.assign(url);
}
// Back where the link led, as one in a pull request leads to what was found
export const signIn = () => { sessionStorage.setItem("signing-in", "1"); return leaveFor("/auth/sign-in/social", { provider: "google", callbackURL: `${location.pathname}${location.hash}`, errorCallbackURL: "/" }); };
export const connectGitHub = () => leaveFor("/auth/link-social", { provider: "github", callbackURL: "/start", errorCallbackURL: "/start" });
export const disconnectGitHub = () => ask("/github", { method: "DELETE" });
export const signOut = () => ask("/auth/sign-out", { method: "POST", body: {} });
export const deleteAccount = () => ask("/auth/delete-user", { method: "POST", body: {} });

// Journeys in the words people read: who is using the app, and the state
// they are in. One module, so the garden, the CLI and the sign-in command
// name a journey the same way.
//
// The viewer inlines this file (see src/render.mjs), so it imports nothing
// and touches no Node API.
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const CONTEXT_STATES = { owner: "Owner", collaborator: "Collaborator" };
const given = (s) => (typeof s === "string" && s.trim() ? s.trim() : null);
const isContext = ({ name, kind }) => kind === "context" || Object.hasOwn(CONTEXT_STATES, name);
// Who: Visitor, Member, or a second kind of account by its name ("Admin");
// a role config's `user` wins. Owner and collaborator are a member's
// relation to a record, so they belong to Member unless the config says
export function roleUser({ name, kind, user } = {}) {
  if (given(user)) return given(user);
  if (name === "guest") return "Visitor";
  return isContext({ name, kind }) || name === "member" || name === "user" ? "Member" : cap(String(name));
}
// The state they are in: Signed out, Signed in, Owner, Collaborator; a role
// config's `label` wins
export function roleState({ name, kind, label } = {}) {
  if (given(label)) return given(label);
  if (name === "guest") return "Signed out";
  return isContext({ name, kind }) ? CONTEXT_STATES[name] ?? cap(String(name)) : "Signed in";
}
// A person's states in reading order: signed out, signed in, then their
// relations to a record, each group as the roles came
export function journeyOrder(roles) {
  const rank = (r) => (r.name === "guest" ? 0 : isContext(r) ? 2 : 1);
  return roles.map((r, i) => [r, i]).sort(([a, i], [b, j]) => rank(a) - rank(b) || i - j).map(([r]) => r);
}
// An area of the app for one kind of account, by its address's first
// part: /admin is an Admin's. Its pages belong to that account's journey
// and are never opened as anyone else (src/pictures.mjs), so a member
// shown the app's "not an admin" screen isn't taken for a page opened.
// Returns the account's role name, or null.
// Spec: docs/specs/2026-12-13-account-areas-design.md
const AREAS = { admin: "admin", administrator: "admin", superadmin: "admin", backoffice: "admin", "back-office": "admin", staff: "staff", moderator: "moderator" };
export function areaOf(path) {
  const first = String(path ?? "").split("/").find(Boolean)?.toLowerCase();
  return (first && Object.hasOwn(AREAS, first) ? AREAS[first] : null);
}
// The journey in a sentence: "Visitor", "Member · Owner", "Admin · Signed in"
export function roleLabel(role = {}) {
  const user = roleUser(role), state = roleState(role);
  return state === "Signed out" ? user : `${user} · ${state}`;
}

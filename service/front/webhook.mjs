// What GitHub tells the app, turned into the messages the queue holds.
// Spec: docs/specs/2027-01-01-github-app-design.md
import { createHmac, timingSafeEqual } from "node:crypto";

export const SETTLES = 30;
const NEW = new Set(["opened", "reopened", "ready_for_review", "synchronize"]), FULL = /^[\w-][\w.-]*\/(?!\.\.?$)[\w.-]+$/;
export function signed(body, signature, secret) {
  if (!secret) return false;
  const ours = Buffer.from(`sha256=${createHmac("sha256", secret).update(body).digest("hex")}`), theirs = Buffer.from(String(signature ?? ""));
  return ours.length === theirs.length && timingSafeEqual(ours, theirs);
}
// → [message, seconds to wait] or null. A push waits, so several in a row are
// one run: the first finds a newer commit there when its turn comes
export function messageOf(event, said) {
  const named = (list) => (list ?? []).map((r) => r.full_name).filter((name) => FULL.test(name));
  if (event === "pull_request" && NEW.has(said.action)) {
    const { pull_request: pull, repository: repo, installation } = said;
    if (pull.draft || pull.user?.type === "Bot" || !FULL.test(repo.full_name) || !installation?.id) return null;
    return [{ type: "start", installation: installation.id, repo: repo.full_name, pr: pull.number, head: pull.head.sha }, SETTLES];
  }
  const gone = event === "installation" && said.action === "deleted" ? named(said.repositories) : event === "installation_repositories" && said.action === "removed" ? named(said.repositories_removed) : [];
  return gone.length ? [{ type: "gone", repos: gone }, 0] : null;
}

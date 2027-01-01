// What the app writes on a pull request: one comment, and one line among its
// checks. found: { kind: "pages", pages, differ }, or { kind, why } of those
// named in checkOf.
// Spec: docs/specs/2027-01-01-github-app-design.md
import { bodyOf } from "../../scripts/showcase/page.mjs";
import { clean } from "../../scripts/showcase/words.mjs";

export const NAME = "Vibegarden";
const short = (head) => head.slice(0, 7), VISITOR = "Pages are opened as a visitor who clicks nothing sees them.";
export function checkOf(found) {
  const n = found.differ?.length, [title, summary, conclusion] = {
    pages: [n === 1 ? "1 page looks different" : `${n} pages look different`, VISITOR, "success"],
    same: ["No page looks different", VISITOR, "success"],
    untouched: ["No page touched", "This pull request changes no page that can be opened.", "neutral"],
    // The engine's reasons end with what follows for a garden, which nobody here has
    failed: ["Couldn’t open the app", clean(found.why).replace(/,? so the garden can[’']t run it/, "").replace(/[^.!?…]$/, "$&.") || "It gave no reason.", "neutral"],
    late: ["Stopped after 15 minutes", "Opening the app at both versions took too long.", "neutral"],
    full: ["Today’s 30 runs are used", "A push tomorrow is shown again.", "neutral"],
    closed: ["Not open to everyone yet", "Nothing of this repository’s code was read.", "neutral"],
    private: ["Only public repositories for now", "Nothing of this repository’s code was read.", "neutral"],
    newer: ["Newer commits came in", "The newest commit is shown instead.", "neutral"],
    ours: ["Couldn’t finish", "Something went wrong on our side, not in this pull request.", "neutral"],
  }[found.kind];
  return { title, summary, conclusion };
}

const last = (head) => `Before and after at ${short(head)}, as a visitor who clicks nothing sees it. A new push updates this comment.`;
// The comment, or null where there is nothing to say. An earlier one is never
// left saying what is no longer so. pictures: where each is, in order
export function commentOn(found, head, { earlier = false, pictures = [] } = {}) {
  const many = found.differ?.length > 1 ? `### ${checkOf(found).title}\n\n` : "";
  if (found.kind === "pages") return many + bodyOf(found, last(head), (i) => pictures[i]);
  return earlier && ["same", "untouched"].includes(found.kind) ? `No page looks different any more.\n\n<sub>${last(head)}</sub>\n` : null;
}
// The check's own page, for whoever comes by way of it: the same pictures, or
// what it means for the pull request that there are none
const MEANS = "Nothing was written on the pull request, and this doesn’t stop it from being merged.";
export function textOn({ kind, ...found }, pictures) {
  if (kind === "pages") return { text: bodyOf(found, "", (i) => pictures[i]).replace(/\n<sub><\/sub>\n$/, "") };
  return ["failed", "late", "ours"].includes(kind) ? { text: `${MEANS} The next push is tried again.` } : {};
}

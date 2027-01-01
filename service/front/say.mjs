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

// What a model read in the code, always under words that say so
const FIRST = 5;
function readIn(lines, title) {
  if (!lines.length) return "";
  const list = (some) => some.map((line) => `- ${line}`).join("\n"), rest = lines.slice(FIRST);
  return `**${title}**, read from the code by AI\n\n${list(lines.slice(0, FIRST))}${rest.length ? `\n\n<details><summary>${rest.length} more</summary>\n\n${list(rest)}\n\n</details>` : ""}`;
}
const UPDATED = "A new push updates this comment.", CAN_BE_WRONG = "The list can be wrong or miss something.";
const last = (head, lines = []) => `Before and after at ${short(head)}, as a visitor who clicks nothing sees it. ${lines.length ? `${CAN_BE_WRONG} ` : ""}${UPDATED}`;
// Why there is no picture over the lines
const NO_PICTURE = { same: "No page looks different.", untouched: "It changes no page that can be opened.", failed: "The app couldn’t be opened, so there are no pictures.", late: "The app took too long to open, so there are no pictures.", ours: "There are no pictures this time: something went wrong on our side." };
// The comment, or null where there is nothing to say. An earlier one is never
// left saying what is no longer so. pictures: where each is, in order; lines:
// what the reader found, as sentences
export function commentOn(found, head, { earlier = false, pictures = [], lines = [] } = {}) {
  const many = found.differ?.length > 1 ? `### ${checkOf(found).title}\n\n` : "";
  if (found.kind === "pages") return many + bodyOf(found, last(head, lines), (i) => pictures[i], readIn(lines, "What it does differently"));
  if (lines.length && NO_PICTURE[found.kind]) return `${readIn(lines, "What this pull request does differently")}\n\n${NO_PICTURE[found.kind]}\n\n<sub>Read at ${short(head)}. ${CAN_BE_WRONG} ${UPDATED}</sub>\n`;
  return earlier && ["same", "untouched"].includes(found.kind) ? `No page looks different any more.\n\n<sub>${last(head)}</sub>\n` : null;
}
// The check's own page, for whoever comes by way of it: the same pictures and
// lines, or what it means for the pull request that there are none
const MEANS = "this doesn’t stop it from being merged.";
export function textOn({ kind, ...found }, pictures, lines = []) {
  const read = readIn(lines, "What it does differently");
  if (kind === "pages") return { text: bodyOf(found, "", (i) => pictures[i], read).replace(/\n<sub><\/sub>\n$/, "") };
  const again = !["failed", "late", "ours"].includes(kind) ? "" : `${read ? `T${MEANS.slice(1)}` : `Nothing was written on the pull request, and ${MEANS}`} The next push is tried again.`;
  return read || again ? { text: [read, again].filter(Boolean).join("\n\n") } : {};
}

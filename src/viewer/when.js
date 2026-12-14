// ---------- When: a page's last change -----------------------------------------------------------
// When a page's code last changed (a page's lastChange, read from git by
// src/last-change.mjs), in words: "Changed 5 min ago", then who made it or
// that it isn't committed yet. Times are worked out against this viewer's
// clock, not the run's, and every shown time is refreshed each half minute,
// so a report opened a week later still reads right. The dot is never green
// or red, which mean works and broken: the accent for a change in the last
// day, pulsing in the last hour, grey after that
const MINUTE = 60e3, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
const agoCount = (n, one) => `${n} ${one}${n === 1 ? "" : "s"} ago`;
function agoText(iso, now = Date.now()) {
  const d = Math.max(0, now - Date.parse(iso));
  if (Number.isNaN(d)) return null;
  if (d < MINUTE) return "just now";
  if (d < HOUR) return `${Math.floor(d / MINUTE)} min ago`;
  if (d < DAY) return agoCount(Math.floor(d / HOUR), "hour");
  const days = Math.floor(d / DAY);
  if (days < 2) return "yesterday";
  if (days < 7) return agoCount(days, "day");
  if (days < 30) return agoCount(Math.floor(days / 7), "week");
  if (days < 365) return agoCount(Math.max(1, Math.floor(days / 30)), "month");
  return "over a year ago";
}
const changedText = (c, now) => `Changed ${agoText(c.at, now)}`;
const changeFresh = (c, now = Date.now()) => { const d = now - Date.parse(c.at); return d < HOUR ? "hour" : d < DAY ? "day" : "older"; };
const changeWho = (c) => (c.uncommitted ? "Not committed yet" : c.by ? `by ${c.by}` : null);
const changeDate = (c) => new Date(c.at).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
const lastChangeOf = (page) => (page?.type === "page" && page.lastChange && !Number.isNaN(Date.parse(page.lastChange.at)) ? page.lastChange : null);

// "Changed 5 min ago" led by its dot, kept current by the refresh below
function agoLine(c, cls) {
  const line = el("span", cls);
  line.dataset.fresh = changeFresh(c);
  const text = el("span", "ago", changedText(c));
  text.dataset.at = c.at;
  line.append(el("i", "when-dot"), text);
  return line;
}

// "In the code: src/pages/Pricing.tsx and 2 more files"; a long path
// breaks after a slash before it breaks inside a name
function codeLine(c) {
  const more = c.files > 1 ? ` and ${c.files - 1} more ${c.files === 2 ? "file" : "files"}` : "";
  const where = el("p", "when-file", "In the code: ");
  const code = el("code");
  c.file.split("/").forEach((part, i, all) => { code.append(part + (i < all.length - 1 ? "/" : "")); if (i < all.length - 1) code.append(el("wbr")); });
  where.append(code);
  if (more) where.append(more);
  return where;
}

// Under a page's heading in Details: when, who, what the commit says, and
// which of the page's files it was; then the same for the code behind it
// (behind.js), in the same card
function whenBlock(page) {
  const c = lastChangeOf(page), behind = behindPart(page);
  if (!c && !behind) return null;
  const box = el("div", "when");
  if (c) {
    box.title = changeDate(c);
    box.append(agoLine(c, "when-line"));
    const who = changeWho(c);
    if (who) box.append(el("p", "when-who", who));
    if (c.subject) box.append(el("q", "when-what", c.subject));
    box.append(codeLine(c));
  }
  if (behind) box.append(behind);
  return box;
}

// Beside the hover picture on the tree: the same line, then who
function peekWhenFill(box, page) {
  box.textContent = "";
  const c = lastChangeOf(page);
  if (!c) return false;
  box.append(agoLine(c, "peek-ago"));
  const who = changeWho(c);
  if (who) box.append(el("span", "peek-who", who));
  return true;
}

setInterval(() => {
  const now = Date.now();
  for (const text of document.querySelectorAll(".ago[data-at]")) {
    const c = { at: text.dataset.at };
    text.textContent = text.dataset.bare != null ? agoText(c.at, now) : text.dataset.lead ? `${text.dataset.lead} ${agoText(c.at, now)}` : changedText(c, now);
    if (text.parentElement) text.parentElement.dataset.fresh = changeFresh(c, now);
  }
}, 30e3);

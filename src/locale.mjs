// A language at the front of an address: an app that sends everyone from
// /dashboard to /en/dashboard (next-intl, i18n routing, a middleware that
// adds the visitor's language) shows the page itself there. The pictures,
// a sign-in's own check (opensWith in src/signin.mjs) and a visitor's
// pictures alike count such a move as the page, never as being sent away;
// a visitor sent from /dashboard to /en/login is still stopped at sign-in.
// Spec: docs/specs/2026-12-18-sign-in-that-holds-design.md (F7)

// en, en-US, pt_BR, zh-Hant, es-419: a language of two letters, with a
// script or a region. Three letters only where the code lists it: too many
// words are one (/new, /art)
const TAG = /^([a-z]{2})(?:[-_]([A-Za-z]{4}))?(?:[-_]([A-Za-z]{2}|\d{3}))?$/;
const LANGUAGES = new Intl.DisplayNames(["en"], { type: "language", fallback: "none" });
// A language's code that is a word apps put in their addresses too
// (/my/orders): a locale only where the code lists it
const WORDS = new Set(["my"]);
// The parameter a locale folder or route is named by: [locale], :lang
export const LOCALE_PARAM = /^:(?:locale|lang|lng|language|languageCode|lang_?code|i18n)\??$/i;

// Whether one part of an address names a language: one the app's code
// lists (listed), or a language tag of a known language
export function isLocale(segment, listed = []) {
  if (!segment) return false;
  if (listed.some((l) => l.toLowerCase() === segment.toLowerCase())) return true;
  const m = TAG.exec(segment);
  if (!m || WORDS.has(m[1])) return false;
  try { return !!LANGUAGES.of(segment.replace(/_/g, "-")); } catch { return false; }
}

// The path without a language at its front: /en/dashboard → /dashboard,
// /en → /. Any other path as it is
export function withoutLocale(path, listed = []) {
  const m = /^\/([^/]+)(\/.*)?$/.exec(path ?? "");
  if (!m || !isLocale(m[1], listed)) return path;
  return (m[2] ?? "").replace(/\/+$/, "") || "/";
}

// Whether an address landed at is the one asked for with a language put
// in front or taken off (/dashboard and /en/dashboard; /en/dashboard and
// /dashboard where the default language has none): the page itself
export function sameUnderLocale(landed, asked, listed = []) {
  if (!landed || !asked || landed === asked) return false;
  const a = withoutLocale(landed, listed), b = withoutLocale(asked, listed);
  return (a !== landed || b !== asked) && a === b;
}

// The locales an app's code lists: next.config's i18n, next-intl's routing
// (defineRouting, createMiddleware), an i18n config's `locales = [...]` or
// `locales: [...]`. Read from the files the scan read (scan.ctx), at most a
// dozen, in the order first found
const LISTS = /\b(?:locales|supportedLocales|languages|supportedLanguages|availableLocales)\s*(?::\s*(?:readonly\s+)?(?:string\[\]\s*=\s*)?|=\s*)\[([^\]]{2,400})\]/g;
const QUOTED = /["'`]([A-Za-z]{2,3}(?:[-_][A-Za-z0-9]{2,4}){0,2})["'`]/g;
const CONFIG = /(?:^|\/)(?:next\.config\.[cm]?[jt]s|i18n[^/]*\.[cm]?[jt]sx?|(?:routing|middleware|proxy|config|locales?|languages?)\.[cm]?[jt]sx?|i18n\/[^/]+\.[cm]?[jt]sx?)$/;
export async function localesInCode(scan) {
  const ctx = scan?.ctx, found = [];
  if (!ctx?.files) return found;
  try {
    for (const file of ctx.files) {
      if (!CONFIG.test(file)) continue;
      const text = await ctx.read(file);
      if (!text) continue;
      for (const [, list] of text.matchAll(LISTS)) for (const [, tag] of list.matchAll(QUOTED)) if (!found.includes(tag) && found.length < 12) found.push(tag);
    }
  } catch { return found; }
  return found;
}

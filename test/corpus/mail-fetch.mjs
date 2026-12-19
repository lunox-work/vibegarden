// Loaded into a tier-2 app's dev server (NODE_OPTIONS=--import, from
// mailbox.mjs): an HTTP mail API the app's server calls by a plain fetch
// (Auth.js's Resend provider, which names api.resend.com itself) is
// answered by the corpus's mailbox on this machine instead
// (VIBEGARDEN_CORPUS_MAILBOX). Every other request goes as it would.
const to = process.env.VIBEGARDEN_CORPUS_MAILBOX;
const HOSTS = new Set(["api.resend.com"]);
if (to && typeof globalThis.fetch === "function" && !globalThis.fetch.corpusMail) {
  const real = globalThis.fetch;
  const mailFetch = function (input, init) {
    let url = null;
    try { url = new URL(typeof input === "string" || input instanceof URL ? input : input.url); } catch {}
    if (url && HOSTS.has(url.hostname)) {
      const local = new URL(`${url.pathname}${url.search}`, to);
      return typeof Request === "function" && input instanceof Request ? real(new Request(local, input), init) : real(local, init);
    }
    return real(input, init);
  };
  mailFetch.corpusMail = true;
  globalThis.fetch = mailFetch;
}

// Tier 2's mailbox: where a tier-2 app's mail goes, on this machine, so the
// harness (the person) can read a magic link and open it in their own
// context. An SMTP server the app's mail settings point at (Nodemailer,
// Auth.js's Email and Nodemailer providers), and an answer for Resend's
// HTTP API (its SDK by RESEND_BASE_URL; a plain fetch to api.resend.com by
// mail-fetch.mjs, loaded into the app's dev server). Nothing is sent on.
//
//   const box = await mailbox()
//   box.env(names)     the app's settings that point its mail here
//   await box.wait(email, { since, ms })   the newest message to email
//   box.linkFor(message, { origins })      the link in it to open
//   box.deliver(to, { subject, text })     a stand-in's own message
//   box.messages, box.close()
import { createServer as createTcp } from "node:net";
import { createServer as createHttp } from "node:http";
import { setTimeout as delay } from "node:timers/promises";

const NAME = "corpus.test";

// A message's text as a person's mail program would show it: quoted-
// printable and base64 parts decoded, HTML's &amp; read as &
export function mailText(raw) {
  let text = String(raw ?? "");
  // base64 parts: the lines after a header that says so
  text = text.replace(/Content-Transfer-Encoding:\s*base64\s*\r?\n(?:[\w-]+:[^\n]*\r?\n)*\r?\n([A-Za-z0-9+/=\r\n]+)/gi, (all, body) => { try { return `${all}\n${Buffer.from(body.replace(/\s+/g, ""), "base64").toString("utf8")}\n`; } catch { return all; } });
  if (/quoted-printable/i.test(text)) text = text.replace(/=\r?\n/g, "").replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
  return text.replace(/&amp;/g, "&").replace(/&#x3D;|&#61;/gi, "=").replace(/&#x2F;|&#47;/gi, "/");
}
// Every address in a message, as written, in order
export const linksIn = (text) => [...new Set([...mailText(text).matchAll(/https?:\/\/[^\s"'<>()\]]+/g)].map((m) => m[0].replace(/[.,;]+$/, "")))];
// The link a person would press: on one of origins (the app's, its sign-in
// service's), not a picture, a style or an unsubscribe, a sign-in's words
// in it first
export function linkFor(message, { origins = [] } = {}) {
  const links = linksIn(message?.text ?? "").filter((l) => !/\.(?:png|jpe?g|gif|svg|webp|css|ico)(?:[?#]|$)|unsubscribe|w3\.org/i.test(l));
  const ours = origins.length ? links.filter((l) => { try { return origins.includes(new URL(l).origin); } catch { return false; } }) : links;
  const words = /token|code=|verify|callback|magic|sign-?in|login|confirm|otp/i;
  return ours.find((l) => words.test(l)) ?? ours[0] ?? null;
}

// The app's settings that send its mail here, for the names its code reads
export function mailEnv(names, { smtp, url }) {
  const env = { RESEND_BASE_URL: url, VIBEGARDEN_CORPUS_MAILBOX: url };
  const server = `smtp://corpus:corpus@127.0.0.1:${smtp}`;
  for (const name of names ?? []) {
    if (!/SMTP|MAIL|EMAIL_SERVER/.test(name)) continue;
    if (/(?:^|_)(?:URL|URI|SERVER)$/.test(name) && /SMTP|EMAIL_SERVER|MAIL/.test(name) && !/FROM|ADDRESS/.test(name)) env[name] = server;
    else if (/HOST$/.test(name)) env[name] = "127.0.0.1";
    else if (/PORT$/.test(name)) env[name] = String(smtp);
    else if (/(?:USER|USERNAME|LOGIN)$/.test(name)) env[name] = "corpus";
    else if (/(?:PASS|PASSWORD)$/.test(name)) env[name] = "corpus";
    else if (/SECURE$|TLS$/.test(name)) env[name] = "false";
  }
  return env;
}
// What loads mail-fetch.mjs into the app's dev server
export const MAIL_FETCH = `--import=${new URL("./mail-fetch.mjs", import.meta.url).href}`;

export async function mailbox({ now = Date.now } = {}) {
  const messages = [];
  const keep = ({ to, from = null, subject = null, text }) => { const m = { at: now(), to: to.map((t) => String(t).replace(/^.*</, "").replace(/>.*$/, "").trim().toLowerCase()), from, subject, text }; messages.push(m); return m; };

  // SMTP, as much as a mail library speaks: no TLS, any sign-in taken
  const smtp = createTcp((socket) => {
    socket.setEncoding("utf8");
    let buffer = "", data = null, rcpt = [], from = null, auth = null;
    const say = (line) => socket.write(`${line}\r\n`);
    say(`220 ${NAME} ESMTP corpus mailbox`);
    socket.on("data", (chunk) => {
      buffer += chunk;
      for (;;) {
        if (data !== null) {
          const end = buffer.indexOf("\r\n.\r\n");
          const start = data === "" && buffer.startsWith(".\r\n") ? 0 : -1;
          if (end < 0 && start < 0) { if (buffer.length > 20e6) socket.destroy(); return; }
          const body = start === 0 ? "" : buffer.slice(0, end);
          buffer = buffer.slice(start === 0 ? 3 : end + 5);
          const subject = /^Subject:\s*(.*)$/im.exec(body)?.[1] ?? null;
          keep({ to: rcpt, from, subject, text: body.replace(/^\.\./gm, ".") });
          data = null; rcpt = []; from = null;
          say("250 2.0.0 kept");
          continue;
        }
        const at = buffer.indexOf("\r\n");
        if (at < 0) return;
        const line = buffer.slice(0, at);
        buffer = buffer.slice(at + 2);
        if (auth) { auth = auth === "user" ? (say("334 UGFzc3dvcmQ6"), "pass") : (say("235 2.7.0 ok"), null); continue; }
        const [verb] = line.split(" ");
        switch (verb.toUpperCase()) {
          case "EHLO": socket.write(`250-${NAME}\r\n250-AUTH PLAIN LOGIN\r\n250-8BITMIME\r\n250-SMTPUTF8\r\n250 SIZE 20000000\r\n`); break;
          case "HELO": say(`250 ${NAME}`); break;
          case "AUTH": if (/^AUTH\s+LOGIN/i.test(line)) { auth = "user"; say("334 VXNlcm5hbWU6"); } else if (/^AUTH\s+PLAIN\s+\S+/i.test(line)) say("235 2.7.0 ok"); else { auth = "pass"; say("334 "); } break;
          case "MAIL": from = /<([^>]*)>/.exec(line)?.[1] ?? null; say("250 2.1.0 ok"); break;
          case "RCPT": rcpt.push(/<([^>]*)>/.exec(line)?.[1] ?? line.slice(8)); say("250 2.1.5 ok"); break;
          case "DATA": data = ""; say("354 end with <CRLF>.<CRLF>"); break;
          case "RSET": rcpt = []; from = null; say("250 ok"); break;
          case "NOOP": say("250 ok"); break;
          case "QUIT": say("221 bye"); socket.end(); return;
          default: say("502 5.5.2 not here");
        }
      }
    });
    socket.on("error", () => {});
  });

  // Resend's API: a message kept, and an id back, as Resend answers
  const http = createHttp((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      let body = {};
      try { body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"); } catch {}
      const send = (status, value) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(value)); };
      const path = new URL(req.url, "http://mailbox").pathname;
      if (req.method === "POST" && /^\/emails(?:\/batch)?$/.test(path)) {
        const list = Array.isArray(body) ? body : [body];
        const ids = list.map((m) => { keep({ to: [].concat(m.to ?? []), from: m.from ?? null, subject: m.subject ?? null, text: `${m.subject ?? ""}\n${m.text ?? ""}\n${m.html ?? ""}` }); return { id: `corpus-${messages.length}` }; });
        return send(200, Array.isArray(body) ? { data: ids } : ids[0]);
      }
      send(404, { name: "not_found", message: "The corpus's mailbox keeps mail only" });
    });
  });

  await Promise.all([new Promise((done) => smtp.listen(0, "127.0.0.1", done)), new Promise((done) => http.listen(0, "127.0.0.1", done))]);
  const port = smtp.address().port, url = `http://127.0.0.1:${http.address().port}`;
  return {
    smtp: port, url, messages,
    // A message the corpus's own stand-in sends (Supabase's link)
    deliver: (to, { subject = null, text = "" } = {}) => keep({ to: [to], subject, text: `${subject ?? ""}\n${text}` }),
    env: (names) => mailEnv(names, { smtp: port, url }),
    // The newest message to email since then, waited for, or null
    async wait(email, { since = 0, ms = 30000 } = {}) {
      const to = email.toLowerCase();
      for (const end = Date.now() + ms; ; await delay(250)) {
        const found = messages.filter((m) => m.at >= since && m.to.includes(to)).at(-1);
        if (found || Date.now() > end) return found ?? null;
      }
    },
    linkFor,
    close: () => { smtp.close(); http.closeAllConnections?.(); http.close(); },
  };
}

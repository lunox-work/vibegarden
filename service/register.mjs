#!/usr/bin/env node
// Registers the GitHub App, once: opens GitHub's own form with everything
// filled in, and keeps the key GitHub answers with where serve.mjs reads it.
// A person signed in as an admin of the organisation presses the button.
//
//   node service/register.mjs [organisation] [the app's name]
//
// Spec: docs/specs/2027-01-01-github-app-design.md
import { randomBytes } from "node:crypto";
import { mkdir, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { CONFIG } from "./serve.mjs";

const HOME = "https://github.com/lunox-work/vibegarden", esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
// Not public: only the account that owns it can install it
export const manifestOf = (name, back) => ({ name, url: HOME, redirect_url: back, public: false, description: "Shows a pull request's pages before and after.", default_permissions: { pull_requests: "write", checks: "write" } });

export function createRegistrar({ org, name, save, fetch = globalThis.fetch, state = randomBytes(16).toString("hex") }) {
  return createServer(async (req, res) => {
    const url = new URL(req.url, "http://127.0.0.1"), back = `http://${req.headers.host}/done`;
    const page = (status, text) => { res.writeHead(status, { "content-type": "text/html; charset=utf-8" }); res.end(`<!doctype html><meta charset="utf-8"><title>${esc(name)}</title><body style="font:18px system-ui;max-width:34em;margin:4em auto">${text}`); };
    if (url.pathname === "/") return page(200, `<p>This registers <b>${esc(name)}</b> under <b>${esc(org)}</b>, for its own repositories only. It may write comments and checks on pull requests, and nothing else.</p><form method="post" action="https://github.com/organizations/${encodeURIComponent(org)}/settings/apps/new?state=${state}"><input type="hidden" name="manifest" value="${esc(JSON.stringify(manifestOf(name, back)))}"><button style="font:inherit;padding:.5em 1em">Continue on GitHub</button></form>`);
    if (url.pathname !== "/done" || url.searchParams.get("state") !== state || !/^[\w-]+$/.test(url.searchParams.get("code") ?? "")) return page(404, "<p>Nothing is here.</p>");
    try {
      const answer = await fetch(`https://api.github.com/app-manifests/${url.searchParams.get("code")}/conversions`, { method: "POST", headers: { accept: "application/vnd.github+json", "user-agent": "vibegarden-app" } });
      if (!answer.ok) throw new Error(`GitHub said ${answer.status}`);
      const made = await answer.json();
      await save({ id: made.id, slug: made.slug, key: made.pem });
      page(200, `<p><b>${esc(made.slug)}</b> is registered. Now <a href="${esc(made.html_url)}/installations/new">choose the repositories it is for</a>.</p>`);
    } catch (error) { page(500, `<p>It wasn't registered: ${esc(error.message)}</p>`); }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [org = "lunox-work", name = "vibegarden-app"] = process.argv.slice(2);
  if (await stat(CONFIG).catch(() => null)) { console.error(`An app is registered already: ${CONFIG}`); process.exit(1); }
  const server = createRegistrar({ org, name, save: async (app) => {
    await mkdir(dirname(CONFIG), { recursive: true, mode: 0o700 });
    await writeFile(CONFIG, `${JSON.stringify({ ...app, pictures: { repo: "lunox-work/vibegarden-pictures", login: "vibegarden-bot" } }, null, 1)}\n`, { mode: 0o600 });
    console.log(`Registered, and its key is in ${CONFIG}. Next: npm run app`);
    setTimeout(() => process.exit(0), 2000);
  } });
  server.listen(0, "127.0.0.1", () => console.log(`Open this in a browser signed in to GitHub as an admin of ${org}:\nhttp://127.0.0.1:${server.address().port}/`));
}

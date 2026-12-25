# Security

## Report a problem

Please report security problems privately, not in a public issue.

Use GitHub's private vulnerability reporting: on the repository's **Security** tab, choose **Report a vulnerability**, or go straight to [the form](https://github.com/lunox-work/vibegarden/security/advisories/new). Say what you found, how to reproduce it, and which version you used (`npx vibegarden --version` or the `vibegarden` version in the app's `package.json`).

We will answer as soon as we can, tell you what we plan to do, and credit you in the advisory if you want.

## Supported versions

Only the latest release on npm ([`vibegarden`](https://www.npmjs.com/package/vibegarden)) gets fixes. Vibegarden is still 0.x: a fix comes in a new release, not in a patch to an older one.

## What Vibegarden promises

These are the promises a report can hold it to:

- **Local only.** The browser Vibegarden opens points only at `localhost`, `127.0.0.1` or `[::1]`. Its own servers listen only on this computer's loopback addresses (`127.0.0.1`, `::1`). It looks at pages and never clicks.
- **The writes guard.** Every browser context that takes a picture sits behind the guard in [`src/guard.mjs`](src/guard.mjs). It stops requests that would save data (anything but `GET`, `HEAD` and `OPTIONS`, unless `settings.reads` names it as a read) to local addresses, to the hosts in `settings.writeHosts`, and to the app's own hosted Supabase. A save to any other host still goes through; the README's Limits says so.
- **Preview mode reads only.** In an app builder's preview (`preview: true`), the garden answers `GET` and `HEAD` from any host and one `POST`, which only opens a before and after, takes no agent requests and never signs in.
- **Sign-ins stay on your computer.** A saved sign-in is kept in `~/.vibegarden/.sessions/`, readable only by you and outside the output folder. A person signs in, never the garden, and the garden never renews a copied sign-in. See [the sign-in rules](docs/sign-in-rules.md).
- **It never runs in a build.** The Vite plugin runs only on the dev server, and the Next.js route answers 404 unless `NODE_ENV` is `development`.

A way around any of these, a write that gets past the guard to a covered host, a garden reachable from another computer outside preview mode, or a secret (a cookie, a token, an environment variable's value) shown or sent anywhere, is a security problem. Please report it as above.

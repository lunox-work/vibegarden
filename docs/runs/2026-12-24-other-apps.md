# Before and after on other apps (2026-12-24)

[Five stops](../specs/2026-12-23-five-stops-design.md) was built and timed on one app. Here it ran on seven public ones, each cloned fresh, set up as its README says and opened as a newcomer would: `init`, the dev server, `/vibegarden`, then every change that said it was ready clicked for its before and after. Every request to an outside host was stopped. A Mac, mostly at loads of 6 to 20 with other work on it, so no time here is a benchmark.

| App | Stack | Before | Now |
|---|---|---|---|
| [slash-admin](https://github.com/d3george/slash-admin) | Vite 6, pnpm, a mock service worker | an old version "showed an error from the dev server" that it doesn't have | compares; its signed-in pages have no data ([known issue](../known-issues.md#history-of-changes)) |
| [free-react-tailwind-admin-dashboard](https://github.com/TailAdmin/free-react-tailwind-admin-dashboard) | Vite 8, Tailwind 4, npm | the same false error, on every change that added or took out an icon | compares |
| [tanstack-start-dashboard](https://github.com/Kiranism/tanstack-start-dashboard) | TanStack Start, Nitro, Vite 8, bun | every page of an old version answered 503 | opens; its dashboard asks for a sign-in on its server, and says so |
| [nellavio](https://github.com/nellavio/nellavio) | Next 16, next-intl, npm | an old version sent every page round in circles | compares |
| [free-nextjs-admin-dashboard](https://github.com/TailAdmin/free-nextjs-admin-dashboard) | Next 16, `[locale]` pages, npm | "The browser has no concrete address for this page", and every old page failed | compares; some commits in the middle of its redesign don't build, and say so |
| A personal site | Vite, made in Lovable | worked | opens in 0.3 to 0.6 s; one change says its commit doesn't compile, and it doesn't |
| A music app | Vite, made in Lovable | worked | every difference it names was checked against the code, and is there |

## What was wrong, and is fixed

- **The dev server's own message was taken for the page.** On Tailwind 4, an icon one version has and the other doesn't leaves the plugin asking for a file that is gone. The server is started again where a switch takes an `.svg` away, and a page that says its server broke is doubted once.
- **Nitro was told 503 meant broken.** It takes connections before the app's own server is up, and it looked for its files in a folder Vite 8 keeps closed. An old version also wrote into the running app's `node_modules/.nitro`.
- **Next was asked at `127.0.0.1`.** next-intl with "as-needed" then sends a page back to itself without end. It is always `localhost` now.
- **Webpack can't read every PostCSS config Turbopack can.** Old Next 16 versions run with `--webpack`, since Turbopack takes no linked packages. A `postcss.config.js` that says `export default` failed every page there; the copy gives it the name webpack reads it by.
- **A page Next was still building was given up.** Four are opened at once and built one after another: three of nellavio's four got two tries of 12 s each, and opened in 3 s a moment later. A page has 40 s to answer now, and 12 s to load after that.
- **Google's fonts were missing from a before and after.** A page may use another site's stylesheet and not read it, so its font rules never reached the frozen copy: TailAdmin's text was measured in Outfit, drawn in a system font, and ran on to second lines. The rules are read from the stylesheet as it arrived.
- **A number that hadn't come yet was named as a change.** A page its server draws is quiet before its app starts and asks for data. nellavio's bell said "2" on one side alone, because the other version was still building that address. What the app asks its own server for is waited for, up to 12 s.
- **A guessed address was dropped after a timeout.** `/en/profile` too slow once left `/:locale/profile` with no address. It is tried once more.
- **The latest change was compared once, before its pages had addresses,** and then said to be ready with nothing to show. It is looked at again as they come, and is being built until then.
- **npm's report of a broken lockfile was cut short,** so the garden never fell back to `package.json`.

## Still open

- **Next is slow to compare on a busy machine.** An old version took 5 to 40 s to start and up to 70 s for its first page at loads over 15. One made beforehand has 180 s now; a click still has 90 s, and can run out the first time ([known issue](../known-issues.md#history-of-changes)). nellavio's latest change, 4 pages for two users, came after about 340 s.
- **The Next dashboard was asked directly, not from a whole garden:** its full runs ended before a change was ready. The one compared ("add date picker on statistics chart") shows the date picker as its only difference.

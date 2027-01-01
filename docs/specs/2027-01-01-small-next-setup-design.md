# A smaller setup on Next.js

Status: built 1 January 2027, not released.

## Why

On Vite, `init` adds one plugin to one config. On Next.js it edits `next.config` twice over (the wrapper and `serverExternalPackages`), writes a route and adds two lines to the root layout, and a `_document` where there is a pages folder. That is more to read, to keep and to take out again. A maintainer who was offered it on 1 January 2027 turned it down for that: "a dependency, a route and a config wrapper that everyone would run".

## What it is

On Next.js, as on Vite, one change to the dev config:

```js
export default process.env.NODE_ENV === "development"
  ? async (...args) => (await import("vibegarden/next/config")).withVibegarden(nextConfig, { bubble: true })(...args)
  : nextConfig;
```

- **No route.** `withVibegarden` already answers `/vibegarden` ahead of Next's router (`answerAhead`), and a static site (`output: "export"`) already runs with no route.
- **No `serverExternalPackages`.** It is there for the route alone: with none, Next has nothing of Vibegarden's to bundle.
- **No layout or `_document` line.** `answerAhead` sees every request of the dev server, so it puts the bubble's line on the app's pages, as the Vite host and the proxy do (`src/host/inject.mjs`).

The route and the layout line stay where the config can't do it: with `--preview`, and where `init` can't wrap the config safely.

## What was tried first

Next.js 14, 15.5.31 and 16.5.3, App Router, a small app each, with the wrapped config alone:

| | Result |
|---|---|
| `/vibegarden`, `bubble.js`, `status.json` with no route | 200 on all three |
| The bubble on a plain page and on a streamed one, in Chromium | there on all three, nothing in the console |
| A page whose policy allows scripts by nonce only | the bubble is there when its line takes the nonce from the page's policy |
| First byte of a page that streams for 1.5 s | 0.01 to 0.05 s, as without the bubble |
| `next build` on 16 | passes, and no built file names Vibegarden |

`injectBubble` as it is can't be used: it holds a page until its end, so the streamed page's first byte went from 0.1 to 1.5 s. The prototype lets each piece through and puts the line before the last `</body>`.

## As built

- **The bubble is asked for.** `init` writes `withVibegarden(nextConfig, { bubble: true })`, and without it the wrapper adds none. So an app set up before, whose layout has the line, or whose person took that line out, sees no change when it updates.
- **`passBubble`** (`src/host/inject.mjs`) lets each piece through, puts the line before the `</body>` that ends the page (after everything where no piece ends so), drops the length the app counted and takes the nonce from the page's policy. A page that carries the line already is left alone. `answerAhead` hands it the app's own requests, and it asks for them uncompressed.
- **`init`** uses the config alone unless it can't wrap the config, the app has a route already, or `--preview` is given. Then it sets up as before. It doesn't move an older setup to the new one: that works, and taking lines out of a layout is a change nobody asked for.
- **Checked** by `test/ahead.test.mjs`, `test/hosts.test.mjs` and `test/cli.test.mjs`, and by `node test/next-ahead.mjs` on real Next.js 14, 15 (webpack and Turbopack) and 16 servers, with a middleware that sends everything to sign in, a policy with a nonce and a page that streams.
- **Not done:** an app with a pages folder alone is still pointed at a bare `vibegarden`, though the config may now be enough there too. A policy that allows scripts by hash alone stops the bubble, as it did in the layout.

## What it doesn't do

The dependency and the wrapper stay, and everyone who runs the dev server still runs them. Where that is the objection, a script (`"garden": "vibegarden --no-init"`) beside the dependency changes no dev config at all, and `npx vibegarden --no-init` changes nothing.

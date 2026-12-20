# Research

Background gathered while designing Vibegarden, 2026-12-04. The decisions it led to are under Decisions in [architecture](architecture.md#decisions).

## Prior work

- **An earlier page-survey prototype** followed same-origin links, stored accessibility snapshots and screenshots, and capped its crawl. It missed button-only, form and signed-in screens, and its tree followed test and folder structure rather than routes and transitions. It was a baseline, not a flow extractor.
- **An earlier replay prototype** had a fitted route graph linked to recorded actions, with nodes and links usable as replay controls. Its graph had a tree parent relation plus cross-links and action evidence, which is the model Vibegarden uses: a directed graph with a tree projection for display.
- **Knowledge-graph tools** label every inferred edge with where it came from. That provenance pattern (every edge says where it came from) carried over.

## Approach

- A user flow revisits pages and has cross-links. The tree is the picture. The first data underneath was a directed graph that kept loops and alternate paths; the loops and cross-links went with the crawl, and the links a pictured page shows came back as reach ([Decisions](architecture.md#decisions)).
- **Static extraction alone** leaves modal, conditional and signed-in states unverified. **Browser crawling alone** misses code-defined routes and hard-to-reach paths. Vibegarden reads the routes from the code and has a browser open each page it names, without crawling, and labels which is which.
- **A prompt-only skill** would make repeatability, deduplication and one-command output fragile. Vibegarden is a small skill around a deterministic CLI and renderer.
- Playwright supports starting local web servers, saved authentication state, separate contexts per role, and traces with DOM snapshots: [web server](https://playwright.dev/docs/test-webserver), [auth](https://playwright.dev/docs/auth), [trace viewer](https://playwright.dev/docs/trace-viewer).
- Authentication, dynamic content, destructive controls and hidden conditional states limit how complete a crawl can be. Real apps often need OAuth clients that no tool can make up. So covering every role needs existing test auth or setup from the user, and otherwise an explicit blocked status.

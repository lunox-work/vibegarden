# Show analytics in the tree

Status: partly built. The file import and the Traffic view were built 8 December 2026 and released in 0.1.0. Provider connections were proposed and not pursued: nothing in `src/` reads a provider.

Since then: as built, an acquisition entry is counted only for an event that carries `entry: true` and a `source`; the manifest also needs `metric` and takes an optional `sample` ([measured traffic](../guide/traffic.md) has the format). The acceptance fixtures named below were not written: `test/traffic.test.mjs` uses the two sample files and one inline fixture, at one width.

Since then (17 December 2026): what this record says of test verdicts, leaf colours tied to tests, the replay and Details is gone. Tests and the replay were set aside on 12 December ([the stash](../../stash/README.md)), and Details was removed on 17 December. Page views show in the Traffic view's list and overlay alone. The PostHog connection and the [setup plan](2026-12-08-analytics-setup-design.md) were not pursued.

Since then (14 December 2026): there is no Sitemap panel. The tree is the sitemap, its pages buttons and found by search, and a journey is picked by its tree in the garden and named in the trail of where you are.

Let a builder see how people reached their app, which pages they visited, and where they went next. The first release imports a file. A read-only PostHog connection comes next and uses the same path through the garden. See the [analytics setup plan](2026-12-08-analytics-setup-design.md) for apps that need tracking or help finding their data.

## What the data can show

| Evidence available | What the garden can show |
| --- | --- |
| Page totals and traffic sources | Page counts and roots for measured sources. A root connects to a specific landing page only when the source and landing page were measured together. |
| Counts of measured page-to-page transitions | Counts on those links, including return trips and loops. |
| Timestamped page views with a session ID and stable order | Consecutive links within a session, recorded entry pages and their sources, and counts derived from those records. |

Every view names its source, date range, and measure. A page view, a session, and a provider's unique visitor count answer different questions. Missing measurements stay unknown. Direct traffic is shown when the source explicitly reports it. All traffic is app-wide until a provider supplies an explicit role mapping. The existing **Who** and **State** controls still select the tree for a test journey. A visible label explains the scope when traffic is shown on that tree.

## Build plan

### 1. Import files and match pages

- Define a versioned import format with a manifest for the provider, application domain, date range and time zone, and the kind of data in the file. Accept ordered page-view events and aggregate rows for pages, sources, or measured transitions. An event needs a timestamp, path, and pseudonymous session ID. A source, stable event ID, and sequence number are optional. Publish one small example of each format.
- Join incoming paths to framework routes with the existing matcher in `src/routes/paths.mjs`. Match an exact path first, then a unique route pattern such as `/projects/:id`. Use the supplied domain to identify the app. Discard query strings and fragments from route paths and retain only explicitly selected attribution fields. Report counts for unmatched or ambiguous paths so users can correct mappings, without adding those paths to the route map.
- Group ordered events within their own provider and session. Deduplicate by a stable event ID when available and retain genuine repeated page views. Count each consecutive move between different route nodes. Count moves between two concrete paths on the same route pattern in a separate total for that route. Skip ambiguous ordering and break the sequence across unmatched pages. For example, a session with `/pricing → unknown → /checkout` leaves that link unmeasured. Count an acquisition entry only when the source reports the landing page or the session start is present. A session already in progress when the window opens can still contribute page views and transitions. Re-importing the same file replaces that snapshot so totals stay stable.
- Keep one source and window active at a time. Stage and validate each refresh before replacing its summary. Cache only the derived counts, route patterns and provenance in the local Vibegarden output folder. Keep input files separate from generated output. Session IDs, full URLs and credentials stay out of browser snapshots, agent prompts and saved reports.

### 2. Draw the measurements on the existing tree

- Make **Traffic** an opt-in control. Draw measured sources at the roots and show page views in a page's Details and on selection. Give measured transitions a distinct overlay on the wood or as cross-links. An analytics-only link can connect two known pages without assigning either page a new parent. Loops and transitions to a different concrete URL on the same route can be listed in Details when they would be hard to read as lines.
- Give roots and links compact labels and a keyboard-accessible list of counts. Put the provider, date window, and measure by the traffic controls. Keep test verdicts and the existing leaf colours tied to local test evidence. Production page views leave browser-observation status and strict test results intact.
- Render from the cached summary on the loopback dev host. The first tree can load immediately, and refreshing traffic updates the overlay without moving the camera or losing selection. Save an offline copy with traffic aggregates only when explicitly requested. An empty window, unsupported metric and failed refresh each have their own message. A failed refresh can show the last successful snapshot with its date.

### 3. Add read-only connections after the file workflow

| Source | First supported use |
| --- | --- |
| **PostHog** | Pull a bounded window of page views including available session, path and attribution fields using a project-scoped read credential. Use batch exports for larger windows. Later, a private replay link can open a recording where one exists. [Query API](https://posthog.com/docs/sql) · [Batch exports](https://posthog.com/docs/data-pipelines/batch-exports) |
| **GA4** | Use the Data API for page and source totals. Add a separate BigQuery import for ordered events when the property has event export enabled. [Data API](https://developers.google.com/analytics/devguides/reporting/data/v1) · [BigQuery export](https://support.google.com/analytics/answer/9358801) |
| **Lovable** | Read native traffic totals and breakdowns through its documented REST API or use an authorized MCP result. A page ranking and a source ranking can be displayed independently. [REST API](https://docs.lovable.dev/api-reference/analytics/get-project-analytics) · [MCP tools](https://docs.lovable.dev/integrations/lovable-mcp-server#analytics) |
| **Amplitude** | Import the event export through the same event format. Add direct credentials and refresh only when needed. [Event Export API](https://amplitude.com/docs/apis/analytics/export) |
| **Replit and Bolt** | Link to their built-in dashboards. Accept a user-provided file that meets the import contract or connect an external tracker already used by the app. A public read API for their native project traffic was unverified in the research. [Replit Project Analytics](https://docs.replit.com/features/publishing/project-analytics) · [Bolt Hosting Analytics](https://support.bolt.new/bolt-cloud/hosting/analytics) |

Fetch on demand from the CLI or local server, with credentials kept there. Show the effective coverage if the provider truncates or samples a result. Keep the last successful summary on rate limits or failed pagination. Real-time polling, merging providers, role attribution and recording playback can follow once the underlying evidence is available.

## Acceptance

- A fixture with one campaign session following `/ → /projects → /projects/42 → /projects` shows one campaign entry on home, two page views on `/projects`, one on `/projects/:id`, and one move in each direction between the two project routes. The return trip is shown as a cross-link. Separate fixtures cover duplicate events, window boundaries, ambiguous ordering, excluded domains and unmatched paths. Importing twice yields identical totals.
- The two sample fixtures exercise session ordering and aggregate attribution. The search-sessions sample uses a demonstration map for the recorded search and result actions. The clickstream sample supplies measured referrer pairs between article pages. Each preview labels the source and the sample limitations. [Fixture provenance](../../test/fixtures/traffic/README.md)
- An aggregate-only input shows just the measures supplied. The baseline test app still opens with the same routes, test results and replay. Check traffic labels and keyboard access at desktop and phone widths, and verify that network failures leave the last summary usable. Use a mocked provider for routine tests.

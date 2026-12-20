# Help builders set up analytics

Status: proposed 8 December 2026, not pursued. No provider is read: `src/` has no reader for any analytics service, and traffic comes only from a file (`vibegarden traffic`, [analytics tree](2026-12-08-analytics-tree-design.md)).

Vibegarden should recognise likely tracking, point the builder to an existing installer, skill, or builder guide, and verify that the resulting data can feed the [tree](2026-12-08-analytics-tree-design.md). The setup feature is a small index with a handoff and a verification step. The provider workflow owns code changes, account setup, and deployment.

## What the builder sees

1. **Look for tracking.** On request, inspect dependencies, SDK initialisation, script tags, tag-manager references, and known environment variable names in the selected app. Show the file location or deployment setting to check. A dependency alone is a hint. Hosting may inject a tracker, so a clean scan says **No tracking found in this repo**. If more than one provider appears, show the matches and let the builder choose which data to read.
2. **Offer the next step.** With existing tracking, lead with **Connect analytics** or **Import a file**. If tracking is absent or unverified, show **Set up analytics** with a short index. Offer built-in analytics for builders who want the host dashboard. Offer PostHog for a new page-journey setup with a direct Vibegarden read path, or GA4 for traffic and campaigns. Keep Amplitude available for builders already using or choosing it.
3. **Hand off to the provider workflow.** On the live tree, show the selected entry and a **Copy for your agent** prompt. Include the app folder, framework or hosting platform, signals already found, destination environment, and the event data the tree needs. The builder runs the chosen workflow in the editor or terminal they already use. The index can also be read from the Vibegarden skill.
4. **Verify capture, then verify access.** In a dev or staging analytics project, confirm an initial page view and one client-side route change arrive once each. For journeys, verify both events carry the same session ID and distinct page paths. For roots, check source and landing-page fields when available. Then confirm the importer can read a known event or aggregate. Label **Tracking detected**, **Receiving data**, and **Ready for the tree** according to what was actually checked. Delayed reports can stay at **Waiting for data** with a way to retry.

## Initial setup index

| When to use it | Existing workflow | What it unlocks |
| --- | --- | --- |
| **PostHog for journeys or product events** | PostHog's own setup for a local checkout. For a builder working entirely in Lovable, use the official PostHog app connector. [Lovable connector](https://docs.lovable.dev/integrations/posthog) | Page views and session-linked events once verified. A separate read connection enables import. |
| **GA4 for acquisition or campaigns** | Google's own tag setup for events, tags and conversions. Lovable also provides a GA4 connector. [Lovable GA4 connector](https://docs.lovable.dev/integrations/google-analytics) | Reports through the GA4 Data API. BigQuery export is an additional setup step when the builder wants ordered events. |
| **Amplitude for an existing or chosen product analytics stack** | Amplitude's own setup for event capture. | Event capture plus a separate export/read path. Installing the MCP connection gives the agent access to the selected analytics project. |
| **Built-in hosting analytics** | Lovable collects visitor analytics on publish. Replit documents enabling Project Analytics and adding events. Bolt documents Hosting Analytics for paid hosting and adding an external snippet. [Lovable](https://docs.lovable.dev/features/analytics) · [Replit](https://docs.replit.com/features/publishing/project-analytics) · [Bolt](https://support.bolt.new/bolt-cloud/hosting/analytics) | Lovable has a documented aggregate read path. Replit and Bolt help users reach their host dashboards. The tree accepts a compatible file or an external source if the builder needs to bring that data in. |

## Build plan

1. **Ship a curated index and agent handoff.** Keep a single maintained list for the skill and the live tree. Each entry needs the publisher, supported environment, what it sets up, source link, and which tree views it supports. Keep installation optional and link to the provider source so it can be reviewed before use.
2. **Add read-only detection.** Inspect only the selected app and report findings with their evidence. Recognise direct SDKs, browser snippets and tag managers separately. A tag manager's presence can prompt a check of its configuration. Credential values stay in the provider or local environment. A deployment setting unavailable from the local checkout stays unverified.
3. **Close the loop with the data reader.** Reuse the importer's read check for **Ready for the tree**. The handoff asks for one page view per navigation and the smallest set of fields needed for the chosen view. Keep development traffic in a separate project or label it explicitly. Save production setup for the builder's normal release workflow, honour the app's existing consent settings, and keep replay and extra event capture optional.

## Acceptance

- An app already using PostHog gets a read-connection path and avoids a second SDK installation. An uninstrumented app gets a relevant setup link and a prompt that names the framework and desired measurements.
- A direct SDK, a tag-manager-only app, and a host-injected tracker each get an honest detection result. An inaccessible property, empty report, or delayed event yields a concrete next check. Repeat the setup flow without duplicating tags or counting the test navigation twice.
- The setup index works in a regular agent session and from the live tree. Opening the index makes no code or account changes. Verification takes place against provider test data or a builder-approved non-production environment and leaves the existing Vibegarden localhost test workflow intact.

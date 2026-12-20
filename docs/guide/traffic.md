# Measured traffic

How people reached your app and moved through it, from a file you export, drawn on the garden. The [README](../../README.md#show-measured-traffic) has the short version; the design is in [analytics in the tree](../specs/2026-12-08-analytics-tree-design.md).

Import a version 1 traffic JSON file into the app's garden:

```sh
vibegarden traffic traffic.json
vibegarden traffic traffic.json --preview
```

| Option | Effect |
|---|---|
| `--app <dir>` | In a monorepo, the app the file is for |
| `--out <dir>` | The output folder, if the app's live host uses a custom one |
| `--preview` | Also write `traffic.html`, an offline page with the traffic on it |

Open **Traffic** on the local dev garden to show measured links and sources. The Counts panel names the provider, date window and measure.

## The file

The file's manifest names the provider, domain, time zone, kind and metric, plus an inclusive start and exclusive end with explicit time offsets, and takes an optional `sample`. Event files contain timestamped page views with session IDs and an optional event ID, sequence, and recorded entry source; an entry is counted for an event that carries `entry: true` and a `source`. Aggregate files supply page totals, source counts, or measured links. Two sample files are in [test/fixtures/traffic](../../test/fixtures/traffic/README.md).

A path is matched to the app's scanned routes: an exact path first, else a single route pattern that matches it. A tie between routes, or a gap in a session's order, breaks the chain of moves there.

## In the garden

The live garden loads one snapshot for the selected app. Its cache, kept outside the checkout, contains derived route counts, route patterns and where the import came from. Traffic describes the whole app and appears alongside the selected journey; its counts and paths stay apart from the pages' own evidence.

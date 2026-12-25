# Behaviour before and after

What a named example did before and after a change, in a local garden. The [README](../../README.md#changes) has the short version; the design is in [behaviour history](../specs/2026-12-16-behavior-history-design.md).

Filter **Changes** by a named behaviour to see the entries that match it. In a local garden, **Behaviour** under an entry shows what the same example did before and after a prompt or commit. **Replay example** runs it again. **Find when this changed** checks the same example on up to twelve Git revisions, with a reason for any version the runner couldn't compare. **Keep this outcome** lets you choose the result to check against on subsequent changes. These results live in the garden's output folder on your machine. Once the pages are ready before and after, the garden runs the examples you configured on every change in the list they match, in the background, so a comparison opens at once.

## Set it up

Opt in with `settings.behavior` in the app's `.vibegarden/tests.json`. The example below expects `api/quote.mjs` to export a `GET(request, { fixture })` that returns a Web `Response` with a JSON `fee` field.

```json
{
  "settings": {
    "behavior": [{
      "id": "delivery-fee",
      "title": "Delivery fee",
      "module": "api/quote.mjs",
      "path": "/api/quote",
      "watch": ["src/delivery"],
      "observe": [{ "title": "Delivery", "pointer": "/fee", "labels": { "0": "Free delivery", "5": "$5 delivery" } }],
      "cases": [{ "id": "basket", "title": "A basket", "query": { "total": 10 }, "fixture": { "fee": 5 } }],
      "vary": { "query": "total", "label": "Basket total", "values": [25, 30, 40] }
    }]
  }
}
```

`watch` names additional app-relative files or folders. `cases` starts with explicit examples and `vary` changes one query field on the first example. The response status is always checked. `observe` selects JSON fields using JSON pointers. Set `source` to `"fixture"` to compare an in-memory field after the handler runs, or `"headers"` to read a response header such as `/location`. A case can supply `body` with a `method` such as `POST`. Use `clock` for a particular UTC instant when the behaviour depends on a date.

## The runner

The runner uses Node.js 25 or later and executes the trusted checkout's self-contained handler with fixture data, a fixed clock, and network and file writes disabled. Handlers that need a framework runtime or a live database need a fixture-backed adapter. The regular garden and visual history continue to work on earlier supported Node versions. Use synthetic fixture data: the runner works without the app's saved sign-in or a live database.

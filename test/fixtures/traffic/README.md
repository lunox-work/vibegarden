# Traffic fixtures

Two small samples, so the traffic tests run offline.

- **Search sessions sample** (`search-sessions.json`). A two-minute window with 20 search-result views and two result visits in 12 sessions. `/search` is a search and `/result/<rank>` a visit to the result at that rank. These are demonstration routes for tracked actions. Session and event IDs are local labels that keep equality.
- **Clickstream sample** (`clickstream.json`). Monthly referrer-pair totals for five article routes. Each page total sums every referrer pair ending at that page. Link rows keep the pairs between the selected articles. Source rows keep referrer categories as readable labels. The empty referrer category is shown as “No referrer reported”.

---
"@checkstack/dashboards-frontend": minor
"@checkstack/dashboards-common": major
"@checkstack/dashboards-backend": minor
---

Dashboards on phones and wall screens show their data without waste and without wrong totals.

- On a phone, text, status, table, log, number and gauge panels are as tall as their content. Charts keep their height.
- Editing on a phone says that moving and resizing needs a wider screen, and the panel editor scrolls as one column.
- A panel that draws only some of its queries names the missing ones in a line below. "No data", "No access" and a failure read differently, and a failure offers "Try again". Visitors of a public dashboard never see the text of a server error.
- Wall screens merge the points of long series instead of skipping them, so totals, averages and maximums stay exact, and a panel says when series, rows or lines were left out.
- Values in gauges, bar gauges and number columns are no longer cut.
- Editing a dashboard uses the same save bar at the bottom as every other editor, with Ctrl or Cmd + S.
- Leaving a dashboard with unsaved changes asks first, also inside the app, and a failed save keeps the draft.
- "New dashboard" marks every field it needs, a search without a match offers to clear it, and ready-made panels, pins and queries have clearer names.

BREAKING CHANGES:

- `reduceSeries` takes `{ series, reducer }` instead of `{ points, reducer }`. Pass the series itself: `reduceSeries({ series, reducer: "sum" })`. A `TimeSeries` can now carry `merged`. New: `mergePoints` and the optional `contentHeight` of a visualization.

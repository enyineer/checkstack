---
"@checkstack/ui": major
"@checkstack/tips-frontend": minor
"@checkstack/cache-frontend": minor
"@checkstack/queue-frontend": minor
"@checkstack/auth-frontend": patch
"@checkstack/dashboards-frontend": patch
"@checkstack/telemetry-frontend": patch
---

A table filter can be a searchable list (`kind: "search"`), and a disabled filter shows its reason next to it. A `FactList` with a wide label column puts the label above its value on a phone. The result diff compares two runs in one sentence. While a tip banner is visible, the light bulbs of single tips stay away. Links inside the app no longer carry the "opens in a new tab" icon.

BREAKING CHANGES:

- `Pagination` requires `noun`, so a total never reads "3 items".
- `TimingChange` is no longer exported, and `diffResultEnvelopes` returns no `timings`.

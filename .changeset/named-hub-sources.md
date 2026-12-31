---
"@checkstack/catalog-backend-api": major
---

A system hub contributor names what it reads and says whether it feeds the
"Used by" list.

BREAKING CHANGES:
- `SystemHubContributor.label` is required. Add the plain words for your source
  as used inside a sentence, for example `label: "cost reports"`.
- `SystemHubContributor.feedsReach` is required. Set `feedsReach: true` when
  `readSituation` returns `downstream` entries, otherwise `feedsReach: false`.

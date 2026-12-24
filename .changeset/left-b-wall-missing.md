---
"@checkstack/triage-frontend": major
"@checkstack/dashboards-frontend": patch
"@checkstack/problems-frontend": patch
---

The dashboard wall says "Some panels could not be loaded" and the triage wall "Some problems may be missing", instead of both speaking of sources. The story of a problem shows a fact once when one request broke two rules.

BREAKING CHANGES:

- `WallFreshness` of `@checkstack/triage-frontend` takes `missing` (the sentence to show, or undefined) instead of the boolean `incomplete`.

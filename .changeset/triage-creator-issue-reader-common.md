---
"@checkstack/triage-common": minor
"@checkstack/triage-backend": major
---

Move the `TriageCreatorIssueReader` type to `@checkstack/triage-common` so the dashboards backend contract package can name it without depending on a backend.

BREAKING CHANGES:
- `TriageCreatorIssueReader` is no longer exported from `@checkstack/triage-backend`. Import it from `@checkstack/triage-common`.

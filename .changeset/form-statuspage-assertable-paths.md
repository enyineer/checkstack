---
"@checkstack/healthcheck-common": minor
"@checkstack/healthcheck-backend": minor
---

Assertion fields must be assertable paths of the collector result: `assertablePathsOf` derives them from the result schema (result fields, and JSON roots a JSONPath may reach below). `validateConfiguration`, and so the editor, the `healthcheck.propose` dry run and the GitOps `Healthcheck` kind, reject any other field with its path and the fix.

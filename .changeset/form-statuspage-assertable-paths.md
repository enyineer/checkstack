---
"@checkstack/healthcheck-common": minor
"@checkstack/healthcheck-backend": minor
---

Rule fields must be assertable fields of the collector: each collector's result contract (`defineCollectorResult`) declares them explicitly, and `validateConfiguration`, and so the editor, the `healthcheck.propose` dry run and the GitOps `Healthcheck` kind, reject any other field, an operator that does not fit the field's kind, or a JSONPath on a field that is not JSON, with the path and the fix.

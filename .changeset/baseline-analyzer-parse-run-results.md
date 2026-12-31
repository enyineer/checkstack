---
"@checkstack/anomaly-backend": patch
---

The baseline analyzer reads stored run results with a schema instead of casting them, field by field, so a run with a malformed field still contributes its other fields.

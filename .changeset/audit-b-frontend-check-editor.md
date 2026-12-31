---
"@checkstack/healthcheck-frontend": patch
"@checkstack/healthcheck-backend": patch
---

Failure thresholds that can never be reached ("7 failed runs of the last 5") cannot be saved anymore, neither for one system nor through the API or GitOps. Stored ones still load and run.

Changes you make to the systems of a check while a save runs stay staged. A new check cannot be changed while it is created.

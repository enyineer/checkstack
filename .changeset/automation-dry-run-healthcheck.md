---
"@checkstack/healthcheck-backend": patch
---

Automation actions of the healthcheck plugin now support a dry run in the editor's "Test this step" panel. It validates the target against live state and reports the exact change or job that would happen, without writing or enqueuing anything.

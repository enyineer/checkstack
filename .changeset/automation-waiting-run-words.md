---
"@checkstack/automation-common": minor
"@checkstack/automation-backend": patch
"@checkstack/automation-frontend": patch
"@checkstack/catalog-frontend": patch
---

A run that waits for the run before it, or was canceled while it waited, is no longer described as started: the run lists show "Not started", the run page says that it has not started, and the assistant's run tools give no start time for it.

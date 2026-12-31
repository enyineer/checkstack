---
"@checkstack/script-packages-backend": patch
---

The security check of script packages looks at the installed versions, not at changes you have not installed yet. A check that got no answer from the registry is shown as failed and keeps the earlier findings, instead of reporting that all problems are gone.

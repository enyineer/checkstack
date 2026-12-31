---
"@checkstack/automation-backend": patch
---

A corrupt resume path error now shows the unexpected segment as JSON, so a missing segment reads `undefined` instead of being stringified silently.

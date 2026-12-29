---
"@checkstack/common": minor
"@checkstack/backend-api": minor
"@checkstack/script-packages-common": minor
"@checkstack/script-packages-backend": patch
---

Emptying a limit on the **Script safety** page removes the limit. Over the API, `setSandboxPolicy` takes `null` for a limit to remove it; a limit you leave out still keeps its value.

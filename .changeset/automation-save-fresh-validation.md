---
"@checkstack/automation-frontend": patch
---

Saving an automation no longer refuses on stale server validation: only fresh field errors and unfilled template placeholders block before the authoritative validation call, so adding a trigger and saving straight away works.

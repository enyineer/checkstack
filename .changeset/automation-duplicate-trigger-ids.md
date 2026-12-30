---
"@checkstack/automation-backend": patch
---

Saving an automation now refuses two triggers with the same id where they would overwrite each other's state: two schedules of one kind, or a trigger with a waiting period, a window or a first or all behavior. An automation that is already stored this way is listed as needing attention.

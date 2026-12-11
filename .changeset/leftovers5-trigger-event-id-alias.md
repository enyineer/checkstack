---
"@checkstack/automation-backend": patch
---

Handle the removed `trigger.eventId` alias in automation definitions: a GitOps sync rewrites it to `trigger.event` with a sync warning, and the editor, the API and the AI dry runs (`automation.propose`, `validateDefinition`) reject it with the path and the fix.

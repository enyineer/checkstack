---
"@checkstack/automation-common": patch
"@checkstack/automation-backend": patch
"@checkstack/automation-frontend": patch
"@checkstack/ai-backend": patch
---

List the problem triggers (Problem opened, escalated, flapping, recovered, closed) on the Outcomes tab of the automation editor's Add trigger dialog, under Problems, instead of under Advanced: events.

A trigger definition can now declare `pickerGroup: "outcomes"` (surfaced as the optional `TriggerInfo.pickerGroup` from `listTriggers`) so its plugin, not the editor, decides that a plain trigger belongs with the outcomes. Such a trigger is offered as a trigger only, never as a condition, and is hidden while a target is picked on the Outcomes tab. The docs search index reflects the updated automation, problems and extending-automation pages.

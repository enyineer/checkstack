---
"@checkstack/ui": minor
"@checkstack/automation-frontend": patch
"@checkstack/automation-backend": patch
"@checkstack/automation-common": minor
---

The automation editor no longer loses edits:

- A save from the YAML mode that is blocked keeps the YAML you wrote, and placeholders you filled in there count as filled in.
- The settings under "Advanced" are saved from the YAML mode too, and Discard goes back to the last saved version.
- What you change while a save runs stays marked as unsaved. A new automation cannot be changed while it is created.
- Clearing the description clears it (`updateAutomation` takes `description: null`).

"Run now" starts the trigger you chose, also when the triggers have no ids.

`useEditorForm`: `markSaved(value)` takes the value that was sent.

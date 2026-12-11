---
"@checkstack/ui": minor
"@checkstack/incident-frontend": patch
"@checkstack/maintenance-frontend": patch
"@checkstack/healthcheck-frontend": patch
"@checkstack/automation-frontend": patch
---

`useUnsavedChangesGuard` returns `markSaved()`. Editors call it after a successful save, so creating an incident opens it without a "Discard changes?" prompt, and scheduling maintenance opens the new window.

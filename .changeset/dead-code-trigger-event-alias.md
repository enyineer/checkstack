---
"@checkstack/automation-backend": major
---

Remove the `trigger.eventId` alias from the automation run scope. Migration 0019 rewrites every stored reference first: saved automation definitions (templates, conditions, scripts), the wait configs of waiting runs, and the scope snapshots of in-flight runs now use `trigger.event`.

BREAKING CHANGES:
- `trigger.eventId` no longer resolves in automation templates, conditions or scripts. Use `trigger.event`. Automations declared in Git are not rewritten by the migration: change them in the repository, or the next sync restores the old reference.

---
"@checkstack/automation-common": minor
"@checkstack/automation-backend": minor
"@checkstack/automation-frontend": patch
---

Add the contracts for outcome triggers and conditions over a target of systems.

- `@checkstack/automation-common`: `TargetSchema` (systems, groups, environments, teams, exclude), `TriggerBehaviorSchema`, `ConditionMatchSchema`; triggers accept optional `target` and `behavior`; a new `outcome` condition variant; `TriggerInfo.outcome` describes outcome triggers. New read procedures `searchTargetOptions` and `previewTarget` find target ids and show which systems a target matches.
- `@checkstack/automation-backend`: new `automationOutcomeExtensionPoint` and `automationTargetProviderExtensionPoint` with their registries (outcomes over an unknown entity kind are dropped with an error log), the pure `resolveTarget` / `matchTargetMembership` resolver, and the `searchTargetOptions` / `previewTarget` handlers. Outcome triggers and outcome conditions are not live yet: a definition that uses a trigger `target` / `behavior` or an `outcome` condition fails validation with a message saying so.
- `@checkstack/automation-frontend`: the condition editor recognises an `outcome` condition instead of treating it as a system state condition.

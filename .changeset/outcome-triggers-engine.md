---
"@checkstack/automation-backend": minor
"@checkstack/automation-common": minor
"@checkstack/catalog-backend": patch
---

Outcome triggers are live in the automation engine.

- Registered outcomes compile in `afterPluginsReady` into entity-driven triggers (`TriggerInfo.outcome` set, `config` = the outcome's params) plus a change deriver that routes both edges of the outcome's entity kind.
- A Stage-2 outcome gate replaces `evaluateConfig` for outcome triggers: anchor, target membership (environment scope, exclusions, run-as readability through the providers' `filterReadable`), edge (`holds` / `matches`) and behaviour.
- `first` / `all` settle a durable latch in the new `automation_target_latches` table under a per-trigger advisory lock, so concurrent member changes fire once; the latch re-arms when the aggregate is no longer met, is dropped when the trigger changes or the automation is disabled / deleted, and the stalled sweeper is the backstop. More than 500 resolved instances fail closed.
- `for:` dwells of outcome triggers re-confirm through the outcome (re-read the instance, or re-evaluate the aggregate).
- New `membershipChanged` on `automationTargetProviderExtensionPoint` and `TargetMembershipChangedSchema` in automation-common: target providers report group / environment / team membership changes and `first` / `all` triggers re-evaluate. catalog-backend now reports them.
- Save-time validation: a target is required on an outcome trigger and rejected elsewhere, `behavior` is rejected on plain triggers, `first` / `all` need a state outcome with `instancesFor`, and only declared target dimensions are accepted.

State and scale: latches are durable Postgres rows read and written under an advisory lock; target membership and aggregates are resolved through the providers and the entity kind's durable `read` on every evaluation, so every pod reaches the same verdict.

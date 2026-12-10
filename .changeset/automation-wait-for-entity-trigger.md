---
"@checkstack/automation-backend": minor
---

Fix `wait_for_trigger` on an entity-driven trigger (for example `maintenance.updated`): the matching entity change now resumes the run (matched by event id and context key, filter respected) instead of the wait only ending by its timeout. Validation now rejects a `wait_for_trigger` on an unknown event or on an outcome id (use `wait_until` with an outcome condition). Export `collectOutcomeSpecs` so plugins can validate templates that use their own outcomes.

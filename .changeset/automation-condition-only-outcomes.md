---
"@checkstack/automation-backend": minor
---

State outcomes can be condition-only (`conditionOnly: true` on `StateOutcomeSpec`): no trigger is compiled for them. The outcome registry rejects a condition-only outcome without a `conditionLabel`, since a state outcome needs a trigger, a condition, or both.

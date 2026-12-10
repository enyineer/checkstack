---
"@checkstack/automation-common": minor
"@checkstack/automation-backend": minor
"@checkstack/ai-common": minor
---

Finish outcome triggers and conditions: save-time target checks, explanations and AI parity.

- Save-time RLAC: `createAutomation`, `updateAutomation`, `validateDefinition` and the AI propose / update dry runs reject every target id the caller cannot read or that does not exist, one issue per id with its path. An update tolerates an id that was deleted after it was saved. GitOps reconcile is trusted and skips the check.
- `validateDefinition` returns non-blocking `warnings`: a target that matches no systems, `first` / `all` or a condition over more than 500 instances, and `all` over a large or volatile group.
- New read procedure `listOutcomes` lists every outcome (including condition-only ones, flagged `conditionOnly`) with its labels, domain, entity kind, shape, target dimensions, params schema, behaviours, `supportsAggregate` and `supportsHeldSince`. `TriggerInfo.outcome` gains `supportsAggregate` and `supportsHeldSince`.
- `searchTargetOptions` takes an optional `ids` list (up to 200) and names those ids as the caller sees them, leaving out unreadable or unknown ones. `previewTarget` dimension explanations carry the visible `names`.
- `checkEvent` explains outcome triggers step by step (target membership with a reason, outcome edge, behaviour with holding / total and the latch state) in a new optional `outcome` block, and takes an optional `member` to build a realistic before / after change from a member's current state and last transition. `explainRun` shows the target, edge and behaviour of an outcome run.
- Waits on an outcome condition are re-checked when target membership changes; team grant changes count as a `teams` membership change.
- AI: `listCapabilities` emits `outcome_trigger` and `outcome_condition` entries with dimensions, behaviours, the condition label and a complete example; `getCapabilitySchema` returns the params schema and example. New "Targets and outcomes" guidance section. The propose card describes outcomes as sentences and appends warnings; the update card diffs each trigger's target and behaviour.
- The template test harness accepts outcomes and target providers, so templates that use outcomes are validated.
- ai-common: capability roles `outcome_trigger` / `outcome_condition` and optional `outcome` and `example` fields on capability entries.

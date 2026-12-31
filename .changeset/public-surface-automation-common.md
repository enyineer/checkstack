---
"@checkstack/automation-common": major
---

@checkstack/automation-common exports only what a plugin uses. The platform itself is unchanged, and nothing changes for the people who run it.

BREAKING CHANGES:

- No longer exported, because no plugin used them: `ChooseActionSchema`, `ConditionGuardActionSchema`, `DelayActionSchema`, `ENTITY_REF_KINDS`, `EXPRESSION_TEMPLATE_DELIMITER_MESSAGE`, `ExpressionIssue`, `NO_SUBJECT_FOR_FIND_KEY_MESSAGE`, `OutcomeConditionPlacement`, `ParallelActionSchema`, `RepeatActionSchema`, `SHELL_ENV_PREFIX`, `SUBJECT_EXCLUSIVE_DIMENSIONS`, `SequenceActionSchema`, `SetSubjectActionSchema`, `StopActionSchema`, `SubjectKeyFindPlacement`, `VariablesActionSchema`, `WaitForTriggerActionSchema`, `WaitUntilActionSchema`, `anyTriggerProvidesSubject`, `appendArrayIndex`, `appendTemplateSegment`, `collectExpressionDelimiterIssues`, `hasAnyTargetId`, `isTemplateIdentifier`, `placeOutcomeConditions`.
- The schemas of the single action kinds are no longer exported one by one. Validate with `ActionSchema`.

Plugin authors: run `checkstack-scripts compat`. It lists every import that needs a change. A plugin never imports `/host`. If you miss a name here, open an issue: a name can be added back without a breaking change.

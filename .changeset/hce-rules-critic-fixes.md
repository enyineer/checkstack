---
"@checkstack/common": minor
"@checkstack/healthcheck-common": minor
"@checkstack/healthcheck-backend": patch
"@checkstack/healthcheck-frontend": minor
"@checkstack/ui": minor
---

Rules read the same everywhere, picks of timings suggest a sensible bound, and new rules no longer show errors right away.

- `ruleSentence`, `ruleSubject`, `readableJsonPath` and `ruleValueText` in `@checkstack/common` are now the one rule-sentence implementation. `describeRule` (editor, review and AI summaries), the pick popover and the result viewer's rules panel all use it. Numbers are never quoted (`Status code is less than 400`). A JSONPath reads as a field (`Field completed in the response body is false`). A multi-value path always says its quantifier.
- A picked measurement (a duration, size, percentage or number with a unit) suggests `is less than` a rounded headroom bound (`Execution time is less than 60 ms` for 22 ms) instead of equality with one reading. New helpers: `suggestMeasuredBound`, `niceCeiling` and `isMeasuredField`. `suggestRuleForValue` now takes `{ value, field }`.
- Run outcomes now record the type of the configured value and the rule's match mode (`valueType`, `match` and `index`, all optional). The result envelope's rule outcomes carry `unit`, `match`, `index` and a typed `value`, so the rules panel shows the rule as it was written.
- The rules panel shows each outcome in one sentence plus what was seen (`Got 200 (number).`), without repeating the rule or saying "mismatch".
- Group members read in their group's terms, both in the rules panel and in the editor's live verdicts:
  - In a None of group, a member that holds shows as Matched / Matches (counts against), and one that does not as Did not match / Does not match. Both are neutral.
  - A miss inside a passing Any of group is not flagged.
- The rule editor keeps a rule or group added after the latest Save or Test attempt neutral until its fields are left or the next attempt. New props: `attemptCount`, and `onShownValidChange`, which drives the issue counts. `onValidChange` still reports every issue.

---
"@checkstack/automation-common": minor
"@checkstack/automation-backend": minor
"@checkstack/automation-frontend": minor
"@checkstack/ai-frontend": minor
"@checkstack/ui": patch
---

Understand and test automations without leaving the editor.

- Run page: a plain-language "What happened" panel (`explainRun`): trigger, filter with actual values, stopping condition, failed steps with a reason and a suggested fix, plus "Explain with the assistant" and "Check this event".
- "Check an event" (`checkEvent`) shows why an event would or would not start an automation, using the last real event or a schema example.
- Variable picker and `{{` completion show example values from the last run (redacted) or from the trigger schema, with a label saying which (`getExampleScope`).
- "Test this step" (`testStep`): preview rendered inputs, dry run (actions declare `dryRun`, surfaced as `supportsDryRun`), or run for real after explicit confirmation. Runs as the automation's service account with operate access.
- `useOpenAssistant()` in `@checkstack/ai-frontend` opens the assistant panel with a prefilled prompt and context; used by the empty state and "Ask the assistant to change this".
- AI parity: the four new procedures declare `meta.ai`, with an "Explaining and testing automations" guidance section.

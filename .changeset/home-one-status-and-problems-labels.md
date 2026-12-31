---
"@checkstack/triage-common": patch
"@checkstack/triage-frontend": patch
"@checkstack/dashboard-frontend": patch
"@checkstack/triage-backend": patch
"@checkstack/ai-frontend": patch
"@checkstack/common": patch
---

Home reads ONE system status everywhere and words the rest of the triage labels with the Problems glossary.

- Home's summary strip and the dashboard's "System health" widget now bucket each system by its resolved STATUS (`groupTone` derives the tone through `resolveSystemStatus`), so a system with a major incident counts as Degraded, never Critical, matching its row badge and the Systems list.
- The triage capabilities read "View problems" and "Acknowledge problems", the issues rule reads "View triage problems and your tasks", `getIssueCount`'s docs say "Count current problems for the navigation badge", the `system.issues` AI description says "current system problems", the triage guidance says "Acknowledge problems", and the assistant's activity label reads "Gathering system problems". Persisted ids (rule ids, capability keys, the `system.issues` tool name) are unchanged.

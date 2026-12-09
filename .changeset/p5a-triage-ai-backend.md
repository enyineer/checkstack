---
"@checkstack/ai-backend": minor
---

BREAKING CHANGES:

- ai-backend no longer builds the `system.issues` tool. It is now the AI projection of `triage.getIssues` (still named `system.issues`, still a core tool) and returns triage's result shape: `groups` per system with `issues` (one per failing check and environment, incident, objective, anomaly, stream event or automation), the acknowledgement and downstream systems, plus `checkedSources`, `inaccessibleSources` and `failedSources`. `systemSignalsExtensionPoint`, `SystemSignalsContributor` and `createGatedSystemSignalsContributor` are deprecated; triage still adapts legacy contributors, but new code should contribute a `TriageIssueSource`.

Also regenerated the docs index for the new triage developer page and the rewritten `system.issues` page.

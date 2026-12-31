## kinds-b leftovers
- queue lag + satellite offline: add ProblemPage render tests with their stories
- automation run-failing close story: keep last failed step (read it from story_latest / evidence) instead of generic "run"
- createInMemoryProblems (problems-backend/testing) must store story; remove report-wrapping in kinds-b tests
- legacy renderers use IdText for definition labels: switch to DefinitionName once test providers exist (add a test provider helper)
- gitops: does an invalid-manifests-only sync open a problem? if it should, story for it
- gitops evidence typeLabel optional: fine for old rows; make writer always set it
## kinds-a leftovers
- telemetry source link -> source editor needs update permission; resolver checks read only. Link to a read view or gate on update.
- anomaly resolver: thrown getAnomalyCounts treated as no access - distinguish error vs denial (never show empty on error)
- slo link label "99.9% over 30 days" lacks objective/system name
- re-shoot tracestream + telemetry screenshots after wording change
- problem list page with stories not checked (headline in list rows?)
- catalog story link resolver: dedupe with hc agent at merge
- testing.ts harness story storage done here (kinds-b noted the gap) - keep kinds-a version at merge
## hc leftovers
- Findings item row: label renders huge and wraps long URLs badly on phone (shared problems-frontend story renderer) - normal body size, break-all/truncate with full value in tooltip
- headline noun "items": use collector's instance noun ("4 of 5 requests", "4 of 5 metrics") - add required instanceNoun to collector definitions
- "Open stream" primary link for stream checks: platform hook for strategies/collectors to contribute links
- catalog system link: add to hc story (catalog namespace exists in kinds-a)
- check remaining hc screenshots
## sweep leftovers
- PluginMetadata.title must be REQUIRED (user: "Do not make them optional") - fix ~700 call sites mechanically (test helper / codemod)
- defineAccessRule.resourceLabel? -> required (R6); review other "deliberately optional" ones in NAME-INVENTORY.md
- grouping not done: automation triggers/templates by owning plugin; resource pickers by resource type
- lint rule only *.tsx; logic files not covered - consider narrower rule for *.logic.ts on definition-id property names
- story renderers: call assertNoDefinitionIdLeak in story render tests (all kinds)
- drop sweep's allowlist comments in hc-owned files at merge (AutoChartGrid.tsx:204, HealthCheckProblemEvidence.tsx:72)
- automationAction/automationTrigger namespace dedupe at merge
- clean dev redis keys under namespace "sweep" (our own leftovers)

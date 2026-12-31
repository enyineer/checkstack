---
"@checkstack/automation-common": minor
"@checkstack/automation-backend": minor
---

Add "this run's system": every automation run now has a subject, the set of systems it is about.

- `entityRef(kind)` / `entityRefArray(kind)` mark the fields of trigger payloads and artifact types that hold a system, group or environment id (`x-entity` metadata, readable from zod and JSON Schema). `extractEntityRefs` reads them.
- A trigger's `providesSubject` (`one` / `many` / `none`) is derived from its payload schema; outcome triggers always provide one. It is served on `TriggerInfo.providesSubject` and in `automation.listCapabilities`.
- The subject is resolved when a run starts, stored on the run (`automation_runs.subject`, a new nullable column; existing runs get none), exposed in scope as `subject.systems` / `subject.system`, on `AutomationRun.subject`, in `explainRun` ("This run's system" / "This run has no system") and in `getExampleScope`.
- Outcome conditions accept `target: { subject: true }`, resolved per run (combined with environments and exclude; snapshots are keyed on the resolved systems). It is rejected on triggers. `ifNoSubject: "fail" | "pass" | "stop"` decides what an empty subject does (default `fail`), so it never passes silently.
- A new `set_subject` step sets the subject from an earlier step's artifact (`from: "{{ artifacts.<id>.<name> }}"`) or a list of ids (`systems`), with `mode: replace | add`; the change is recorded in the step trace. `setRunSubjectFromArtifact` does the same for engine code.
- Validation warns when a condition on this run's system has no trigger providing a subject and no earlier `set_subject` step. `previewTarget` accepts `subjectSystems` and returns `subject: { resolved, summary }`.
- The AI guidance, capability examples and propose summaries prefer `{ subject: true }` over hard-coded systems in conditions.

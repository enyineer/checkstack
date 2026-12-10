---
"@checkstack/automation-common": minor
"@checkstack/automation-backend": minor
---

Artifacts get an identity and a lifecycle, and a run can continue work an earlier run started.

- Every artifact now has a `key` (what it is about): the key the action returned (`ActionResult.artifactKey`), else the run's system when the run is about exactly one, else the run's context key, else none. It is stored in a new nullable `automation_artifacts.key` column (existing rows are backfilled from the run's single subject system, else its context key) and exposed on `AutomationArtifactSchema.key`.
- `closed_at` is now real. An artifact type may declare `closesWhen` in `defineArtifactType` (typed from the owning plugin's `defineEntityType`: `idField` must be a string field of the artifact schema, `isClosed` receives the entity's own state). When that entity reaches a final state, every open artifact tracking it closes: one work-queue consumer per entity kind (one pod per change), one set-based update, a close at record time when the entity already finished, and a boot reconcile for changes missed while no pod was listening. `listArtifactTypes` shows `closesWhen: { entityKind, description }`.
- New `find_artifact` step: `{ id, find_artifact: { type, from: this_automation | any_automation | <automationId>, key?: subject | <template>, state: open | closed | any, latest: true } }` binds the newest match to `artifacts.<id>.<name>` (empty when nothing matches; the step still succeeds). Reading another automation's artifacts needs read access to it for the run-as account, globally or through a team grant. The result records what was searched and what matched, and `explainRun` shows it. It can feed `set_subject` and `close_artifact`.
- New `close_artifact` step closes an artifact of this automation named like any reference (`{{ artifacts.<id>.<name> }}`).
- Validation rejects an unknown `find_artifact.type`, an invalid `from`, a blank `key`, a `find_artifact` without an id and a `close_artifact` that names no earlier producer or finder, and warns when `key: subject` can never see a system.
- New read procedure `automation.listArtifacts({ automationId?, key?, type?, state, limit, cursor })`, team-scoped (`listFilter` on the automation read rule) and exposed to the AI assistant.
- Run retention keeps runs holding an open lifecycle artifact (until it closes) and the newest open artifact per automation, type and key, in addition to the existing context-key rules.
- AI: `automation.listCapabilities` lists `find_artifact` and `close_artifact` (role `step`) with complete examples, and a new guidance section "Continue work across runs" teaches `find_artifact` by subject.

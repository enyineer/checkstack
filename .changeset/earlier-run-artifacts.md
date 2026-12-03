---
"@checkstack/automation-backend": minor
"@checkstack/automation-common": minor
"@checkstack/automation-frontend": patch
"@checkstack/ui": minor
"@checkstack/common": patch
---

Reference what an earlier run produced for the same entity.

When a run has a context key (the entity its trigger is about: a system, an incident, a Jira issue), `artifacts.<actionId>.<name>` is now pre-filled at run start, and in the pre-run conditions gate, with the newest artifact that action produced for the same context key in an earlier run of the automation. In-run results still overwrite it. A lifecycle automation can therefore resolve, in the "issue closed" run, the incident its "issue created" run opened: `{{ artifacts.incident.incident.incidentId }}`, with no search and no hand-copied ids. Runs without a context key are unchanged.

The automation editor's variable scope now also lists producers that are not upstream of the cursor (another `choose` branch), marked "From an earlier run for the same <context>". New `ArtifactStore.findLatestPerAction` (one `DISTINCT ON` query per run start, served by the existing context lookup index). `automationTemplateExtensionPoint` is now exported from `@checkstack/automation-backend` so plugins can contribute templates as documented.

State and scale: the seeded values are read from the shared `automation_artifacts` table at run start, so every pod sees the same earlier-run artifacts.

Editor support for referencing artifacts:

- Every artifact row in the autocomplete and the **fx** picker, down to the leaf fields, names its source step: *From step "Create Incident" in this run*, or *... in an earlier run for the same issue*.
- The inline autocomplete (`TemplateValueInput`) now shows the highlighted item's description below the list, instead of only in a hover tooltip.
- A producing step's card shows its reference (`create → artifacts.open_incident`), and trigger cards show their `id`.
- `DynamicForm` labels a field with its JSON-schema `title` (zod `.meta({ title })`) when present. `JsonSchemaPropertyCore` gained `title`.

New trigger hook `projectPayload(payload, config)`: hook-backed triggers can shape the run's `trigger.payload` per automation after `evaluateConfig` passed. A throw skips the firing.

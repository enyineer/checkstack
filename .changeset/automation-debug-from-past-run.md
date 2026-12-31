---
"@checkstack/automation-common": minor
"@checkstack/automation-backend": minor
"@checkstack/automation-frontend": minor
---

Debug an automation from a past run.

- The automation editor has one **Example data** choice (latest run, a recent run, or the schema example) shared by every test tool: the trigger filter's sample event, **Test this step**, the script test panel (its "Load from run" dropdown is now this shared picker) and the example values in the fx picker and `{{` completion. A sentence next to the picker says where the values come from, and a run that is no longer stored is named plainly and replaced by the schema example.
- A run's page has a **Debug in editor** button, shown to users who may edit the automation, that opens the editor with the run preselected (`?exampleRun=<runId>`). The editor keeps `?exampleRun` in sync with the picker (replacing the history entry; `schema` for the schema example, removed for the latest run).
- `getExampleScope` accepts an optional `runId` (only runs of the same automation; values are redacted exactly like the latest-run example) and returns `runId`, `runStatus`, `missingRunId` and the new `source: "run"`.
- `getRunScopeForReplay` now redacts sensitive-looking keys (token, password, api key, ...) in the trigger payload, artifacts, variables and loop item with the same function as `getExampleScope`, so every test tool shows identical values for a run. A replayed script that needs such a value gets `[redacted]`; type a test value into the sample context instead.
